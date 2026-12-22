import { MTA } from "../config.mjs";
import { generateStructured, aiReady, usageInfo, aiConfig, AiError } from "../ai/providers.mjs";
import { AiProgress } from "./progress.mjs";
import { SHARED_RULES, TRANSLATE_INSTRUCTIONS, TRANSLATE_SCHEMA, PLAN_INSTRUCTIONS, PLAN_SCHEMA } from "../ai/knowledge.mjs";
import { roteIndex, libraryPassages, formatPassages, spherePassages } from "../ai/retrieval.mjs";
import { magickDifficulty, paradoxGained, castMagick } from "../dice/rolls.mjs";
import { AiSettingsApp } from "../ai/settings.mjs";
import { isVictorian, sceneTerritory, TERRITORIES } from "../era.mjs";

/** What each style is called in this world's era. */
const styleNames = () => isVictorian() ? { coincidental: "Elegant", vulgar: "Uncanny", witnessed: "Catastrophic" } : { coincidental: "Coincidental", vulgar: "Vulgar", witnessed: "Vulgar, witnessed" };

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

/** Step 1 of a translation: likely Spheres and search terms. Returns null if it fails (the translation still runs). */
async function planEffect(description, signal) {
  try {
    const res = await generateStructured({ light: true, system: [SHARED_RULES, PLAN_INSTRUCTIONS], prompt: `The player describes this magickal Effect:\n${description}`,
      schema: PLAN_SCHEMA, name: "effect_plan", maxTokens: 1500, signal });
    return { spheres: res.data.spheres ?? [], terms: res.data.search_terms ?? [], res };
  } catch (err) {
    if (err instanceof AiError && err.kind === "cancelled") throw err;
    console.warn("mta20 | translator: Sphere first look failed, searching with the description only", err);
    return null;
  }
}

/**
 * Library passages for an Effect: the core book's own pages on the likely Spheres (highest rank first), then the
 * best matches from the whole library for what the player described. Without a first look, the closest rotes'
 * Spheres stand in for it.
 */
async function effectPassages(description, plan, roteHits) {
  const n = game.settings.get("mta20", "aiLibraryChunks");
  if (!n) return "";
  const spheres = plan?.spheres?.length ? [...plan.spheres].sort((a, b) => b.rank - a.rank).map(x => x.sphere)
    : [...new Set(roteHits.slice(0, 2).flatMap(h => Object.entries(h.spheres).filter(([, v]) => v).sort((a, b) => b[1] - a[1]).map(([k]) => k)))];
  const sphereSlots = Math.min(n - 1, Math.max(2, Math.min(spheres.length, 3)));
  const core = await spherePassages([...new Set(spheres)], sphereSlots);
  const terms = (plan?.terms ?? []).join(" ");
  const rest = await libraryPassages(`${description} ${terms}`, { k: n - core.length, exclude: new Set(core.map(h => h.key)) });
  return formatPassages([...core, ...rest]);
}

/** Usage of two requests added together, for the cost line. */
function addUsage(main, extra) {
  if (!extra?.usage) return main;
  const usage = { ...main.usage };
  for (const k of ["input", "cached", "cacheWrite", "output", "reasoning"]) usage[k] = (usage[k] ?? 0) + (extra.usage[k] ?? 0);
  const cost = main.cost != null && extra.cost != null ? main.cost + extra.cost : null;
  return { ...main, usage, cost };
}

export class EffectTranslator extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ["mta20", "mta-translator"],
    window: { title: "Effect Translator", icon: "fa-solid fa-language", resizable: true },
    position: { width: 760, height: 760 },
    actions: {
      translate: EffectTranslator.#onTranslate, cancel: EffectTranslator.#onCancel, cast: EffectTranslator.#onCast, saveRote: EffectTranslator.#onSave, addRote: EffectTranslator.#onAddRote, altRote: EffectTranslator.#onAltRote,
      chat: EffectTranslator.#onChat, style: EffectTranslator.#onStyle, settings: () => new AiSettingsApp().render(true),
      openRote: EffectTranslator.#onOpenRote, useCast: EffectTranslator.#onUseCast, useAlt: EffectTranslator.#onUseAlt
    }
  };
  static PARTS = { body: { template: "systems/mta20/templates/apps/translator.hbs", scrollable: [".mta-tr-body"] } };

  description = ""; actorId = ""; result = null; busy = false; error = ""; usage = null; similar = [];
  progress = new AiProgress(this);
  styleChoice = null; witnesses = false;

  /**
   * @param {object} [options]  application options
   * @param {object} [pick]  opened from Cast Magick: { actorId, description, onUse(choice) }. The description is
   *   translated at once, and each option (the main answer, or an alternative) can be used to fill in the cast.
   */
  constructor(options = {}, pick = null) {
    super(options);
    const a = pick?.actorId ? game.actors.get(pick.actorId) : (canvas.tokens?.controlled[0]?.actor ?? game.user.character);
    if (a?.type === "mage") this.actorId = a.id;
    this.pick = pick;
    if (pick?.description) this.description = pick.description;
  }

  _onFirstRender(context, options) {
    super._onFirstRender?.(context, options);
    if (this.pick && this.description && aiReady()) EffectTranslator.#onTranslate.call(this);
  }

  /** Fill in Cast Magick with the main answer (in the chosen style). */
  static #onUseCast() {
    const r = this.result;
    if (!r || !this.pick) return;
    const style = this.styleChoice ?? this.#defaultStyle(r);
    this.pick.onUse({ title: r.title, spheres: this.#levels(), style, summary: r.summary, successes: r.successes || r.suggested_successes || "" });
    this.close();
  }

  /** Fill in Cast Magick with an alternative. */
  static #onUseAlt(event, target) {
    const alt = this.result?.alternatives?.[Number(target.dataset.alt)];
    if (!alt || !this.pick) return;
    const d = this.#altRoteData(alt);
    if (!Object.values(d.system.spheres).some(Boolean)) return ui.notifications.warn(`Couldn't tell the Spheres of "${alt.spheres}". Set them in Cast Magick by hand.`);
    this.pick.onUse({ title: d.name, spheres: d.system.spheres, style: d.system.style === "vulgar" ? "vulgar" : "coincidental", summary: alt.note ?? "" });
    this.close();
  }

  get actor() { return game.actors.get(this.actorId) ?? null; }

  async _prepareContext() {
    const mages = game.actors.filter(a => a.type === "mage" && a.isOwner);
    const actor = this.actor;
    const r = this.result;
    let view = null;
    if (r) {
      const levels = Object.fromEntries(MTA.spheres.map(k => [k, 0]));
      for (const x of r.spheres ?? []) if (x.sphere in levels) levels[x.sphere] = Math.max(levels[x.sphere], Math.max(1, Math.min(5, x.rank | 0)));
      const highest = Math.max(0, ...Object.values(levels));
      const style = this.styleChoice ?? this.#defaultStyle(r);
      const d = magickDifficulty({ highest, style, mods: 0, quintessence: 0 });
      const lacking = actor ? MTA.spheres.filter(k => levels[k] > actor.system.spheres[k].value) : [];
      view = {
        ...r, levels, highest, style, styleLabel: styleNames()[style].replace(", witnessed", ""), reason: String(r.style_reason ?? "").replace(/^\s*(catastrophic|uncanny|elegant|coincidental|vulgar)\s*:\s*/i, ""), easyStyle: styleNames().coincidental.toLowerCase(), difficulty: d.diff, extra: Math.max(0, d.diff - 10),
        sphereChips: (r.spheres ?? []).map(x => ({ ...x, label: (actor?.system.technocratic && MTA.sphereTechLabels[x.sphere]) || MTA.sphereLabels[x.sphere],
          known: actor ? actor.system.spheres[x.sphere]?.value ?? 0 : null, short: actor ? (actor.system.spheres[x.sphere]?.value ?? 0) < x.rank : false })),
        formula: (r.spheres ?? []).map(x => `${MTA.sphereLabels[x.sphere]} ${x.rank}`).join(" + "),
        paradoxOk: paradoxGained({ style, highest, outcome: "success" }), paradoxBotch: paradoxGained({ style, highest, outcome: "botch" }),
        pool: actor ? actor.system.effectiveArete : null, lacking: lacking.map(k => `${MTA.sphereLabels[k]} ${levels[k]} (has ${actor.system.spheres[k].value})`).join(", "),
        areteShort: actor ? highest > actor.system.arete : false
      };
      // Each alternative keeps its index (the buttons use it). From Cast Magick, only those the caster can cast are shown.
      const alts = (r.alternatives ?? []).map((alt, i) => {
        const sp = this.#altRoteData(alt).system.spheres;
        const needs = actor ? MTA.spheres.filter(k => (sp[k] ?? 0) > actor.system.spheres[k].value) : [];
        return { ...alt, i, fits: !needs.length };
      });
      const limited = !!(this.pick && actor);
      view.alternatives = limited ? alts.filter(x => x.fits) : alts;
      view.hiddenAlts = limited ? alts.length - view.alternatives.length : 0;
      view.cantCast = limited && lacking.length > 0;
      view.noneFit = view.cantCast && !view.alternatives.length;
    }
    return {
      description: this.description, actorId: this.actorId, mages: Object.fromEntries([["", "No caster (general ruling)"], ...mages.map(a => [a.id, a.name])]),
      actor, aiReady: aiReady(), picking: !!this.pick, busy: this.busy, step: this.progress.step, error: this.error, view, usage: this.usage, similar: this.similar, witnesses: this.witnesses,
      styles: styleNames(), victorian: isVictorian()
    };
  }

  _onRender() {
    this.element.querySelector("select[data-field=actor]")?.addEventListener("change", ev => { this.actorId = ev.target.value; this.render(); });
    this.element.querySelector("textarea[data-field=description]")?.addEventListener("change", ev => { this.description = ev.target.value; });
  }

  static async #onTranslate() {
    this.description = this.element.querySelector("textarea[data-field=description]").value.trim();
    if (!this.description) { this.error = "Describe what the mage wants to do."; return this.render(); }
    if (!aiReady()) { this.error = "Set up the AI Assistant first (Game Settings → System Settings → Configure AI Assistant)."; return this.render(); }
    this.busy = true; this.error = "";
    const P = this.progress;
    P.start("Searching related rotes…");
    await this.render();
    try {
      const rotes = await roteIndex();
      const hits = rotes.search(this.description, 6);
      this.similar = hits.map(h => ({ name: h.name, uuid: h.uuid, spheres: Object.entries(h.spheres).filter(([, v]) => v).map(([k, v]) => `${MTA.sphereLabels[k]} ${v}`).join(", ") }));
      // Step 1: a short request names the likely Spheres and rules terms, so the library search can aim at the right pages.
      P.set("Working out which Spheres apply…");
      const plan = await planEffect(this.description, P.signal);
      P.set("Searching your PDF library…");
      const lib = await effectPassages(this.description, plan, hits);
      const a = this.actor;
      const caster = a ? `<caster>\nName: ${a.name}${a.system.technocratic ? " (Technocrat)" : ""}\nArete: ${a.system.arete}\nSpheres: ${MTA.spheres.map(k => `${MTA.sphereLabels[k]} ${a.system.spheres[k].value}`).join(", ")}\nParadigm: ${a.system.focus.paradigm || "unknown"}\nPractice: ${a.system.focus.practice || "unknown"}\nInstruments: ${a.system.focus.instruments || "unknown"}\n</caster>` : "";
      const examples = hits.length ? `<similar_rotes>\nExisting rotes that may be related (for calibration, not necessarily the answer):\n${hits.map(h => `- ${h.name} [${Object.entries(h.spheres).filter(([, v]) => v).map(([k, v]) => `${k} ${v}`).join(", ")}]: ${h.summary.slice(0, 200)}`).join("\n")}\n</similar_rotes>` : "";
      const context = [caster, examples, lib].filter(Boolean).join("\n\n");
      // From Cast Magick: the caster's Spheres are a hard limit, so the answer and alternatives must fit them.
      const limit = this.pick && a ? `\n\nThis translation is for ${a.name} to cast now. Their Spheres are a hard limit: ${MTA.spheres.map(k => `${MTA.sphereLabels[k]} ${a.system.spheres[k].value}`).join(", ")}. Prefer a main answer within those ranks (a lesser version of the Effect if need be), and give only alternatives they can cast with them. If nothing within their Spheres can achieve the Effect, give the honest answer and say so plainly in feasibility_note.` : "";
      const prompt = `The player describes this magickal Effect:\n${this.description}${limit}${this.#eraNote()}`;
      P.set(`Waiting for ${aiConfig().model}… usually under a minute.`);
      const res = await generateStructured({ system: [SHARED_RULES, TRANSLATE_INSTRUCTIONS], context, prompt, schema: TRANSLATE_SCHEMA, name: "effect", maxTokens: 8000, signal: P.signal });
      this.result = res.data;
      this.styleChoice = null;
      this.usage = { ...usageInfo(addUsage(res, plan?.res)), seconds: P.elapsed };
    } catch (err) {
      console.error("mta20 | translator", err);
      this.error = err instanceof AiError ? err.message : `Translation failed: ${err.message}`;
    }
    P.stop();
    this.busy = false;
    this.render();
  }

  static #onCancel() { this.progress.cancel(); }

  static #onStyle(event, target) { this.styleChoice = target.dataset.style; this.render(); }

  /**
   * The style the answer is cast in unless the user picks one. Modern: vulgar becomes witnessed when the Cast window
   * says there are witnesses. Victorian: witnesses don't matter; the AI starts style_reason with "Catastrophic:" when
   * the Territory makes it so (M20 Victorian Age pp. 130-131, 137-139).
   */
  #defaultStyle(r) {
    if (r?.style !== "vulgar") return "coincidental";
    if (isVictorian()) return /^\s*catastrophic\b/i.test(r.style_reason ?? "") ? "witnessed" : "vulgar";
    return this.witnesses ? "witnessed" : "vulgar";
  }

  /** In a Victorian world: judge by the scene's Territory, and say when it would be Catastrophic. */
  #eraNote() {
    if (!isVictorian()) return "";
    const t = TERRITORIES[sceneTerritory()];
    const where = t?.hint ? `This scene's Territory is ${t.label}: ${t.hint}` : "No Territory is set for this scene; assume the Heartland of Empire unless the description says otherwise.";
    return `\n\nVictorian Age: judge the style by the Territory, not by witnesses. ${where} Use "coincidental" for Elegant and "vulgar" for Uncanny or Catastrophic; if the Effect as described would be Catastrophic, begin style_reason with "Catastrophic:". Write "Elegant", "Uncanny", "Catastrophic" and "the Straits" in your text, never "coincidental", "vulgar" or "Paradox".`;
  }

  #levels() {
    const levels = Object.fromEntries(MTA.spheres.map(k => [k, 0]));
    for (const x of this.result?.spheres ?? []) if (x.sphere in levels) levels[x.sphere] = Math.max(levels[x.sphere], Math.max(1, Math.min(5, x.rank | 0)));
    return levels;
  }

  static async #onCast() {
    const a = this.actor;
    if (!a) return ui.notifications.warn("Choose a caster first.");
    const style = this.styleChoice ?? this.#defaultStyle(this.result);
    return castMagick(a, { preset: { spheres: this.#levels(), style }, effect: this.result.title });
  }

  /**
   * An alternative as a rote: its own name, Sphere levels (from the AI's levels, or read from text such as
   * "Forces 3 / Prime 2" in older results) and style; the description says what it is an alternative to.
   */
  #altRoteData(alt) {
    const r = this.result;
    const esc = foundry.utils.escapeHTML;
    const levels = Object.fromEntries(MTA.spheres.map(k => [k, 0]));
    for (const x of alt.levels ?? []) if (x.sphere in levels) levels[x.sphere] = Math.max(levels[x.sphere], Math.max(1, Math.min(5, x.rank | 0)));
    if (!Object.values(levels).some(Boolean)) {
      const names = MTA.spheres.flatMap(k => [[k, MTA.sphereLabels[k]], ...(MTA.sphereTechLabels[k] ? [[k, MTA.sphereTechLabels[k]]] : [])]);
      for (const [k, label] of names) {
        const m = String(alt.spheres ?? "").match(new RegExp(`${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*(\\d)`, "i"));
        if (m) levels[k] = Math.max(levels[k], Math.min(5, Number(m[1])));
      }
    }
    const style = alt.style === "vulgar" || alt.style === "coincidental" ? alt.style : r.style;
    const name = alt.name || `${r.title} (${alt.spheres})`;
    const desc = `<p>${esc(alt.note)}</p><p><b>Spheres:</b> ${esc(alt.spheres)} · ${styleNames()[style === "vulgar" ? "vulgar" : "coincidental"].toLowerCase()}</p>`
      + `<p class="mta-ref"><em>An alternative to “${esc(r.title)}” from the Effect Translator, for: “${esc(this.description)}”</em></p>`;
    return { name, type: "rote", img: "systems/mta20/assets/icons/rote.svg", system: { spheres: levels, style, instruments: r.focus_suggestions ?? "", description: desc } };
  }

  /** Add an alternative as a rote: on the chosen caster, else in the Rotes folder. */
  static async #onAltRote(event, target) {
    const alt = this.result?.alternatives?.[Number(target.dataset.alt)];
    if (!alt) return;
    const data = this.#altRoteData(alt);
    if (!Object.values(data.system.spheres).some(Boolean)) return ui.notifications.warn(`Couldn't tell the Spheres of "${alt.spheres}". Add it as a rote by hand.`);
    if (target.dataset.to === "actor" && this.actor) {
      await this.actor.createEmbeddedDocuments("Item", [data]);
      return ui.notifications.info(`Saved "${data.name}" as a rote on ${this.actor.name}.`);
    }
    if (!game.user.can("ITEM_CREATE")) return ui.notifications.warn("You don't have permission to create items. Ask the Storyteller, or save it on your character.");
    data.folder = (await rotesFolder())?.id ?? null;
    const it = await Item.implementation.create(data);
    if (it) ui.notifications.info(`Added "${it.name}" to the Rotes folder in the Items sidebar.`);
  }

  #roteData() {
    const r = this.result;
    const esc = foundry.utils.escapeHTML;
    const desc = `<p>${esc(r.summary)}</p>` +
      (r.spheres ?? []).map(x => `<p><b>${MTA.sphereLabels[x.sphere]} ${x.rank}:</b> ${esc(x.purpose)}</p>`).join("") +
      `<p><b>${styleNames()[this.#defaultStyle(r)].replace(", witnessed", "")}:</b> ${esc(String(r.style_reason ?? "").replace(/^\s*(catastrophic|uncanny|elegant|coincidental|vulgar)\s*:\s*/i, ""))}</p>` +
      (r.coincidental_version ? `<p><b>To make it ${styleNames().coincidental.toLowerCase()}:</b> ${esc(r.coincidental_version)}</p>` : "") +
      (r.duration_and_range ? `<p><b>Duration and range:</b> ${esc(r.duration_and_range)}</p>` : "") +
      (r.quintessence_needed ? `<p><b>Quintessence:</b> ${esc(r.quintessence_note)}</p>` : "") +
      (r.rules_notes ? `<p><em>${esc(r.rules_notes)}</em></p>` : "") +
      `<p class="mta-ref"><em>Drafted with the Effect Translator from: “${esc(this.description)}”</em></p>`;
    return { name: r.title, type: "rote", img: "systems/mta20/assets/icons/rote.svg",
      system: { spheres: this.#levels(), style: r.style === "vulgar" && r.coincidental_version ? "either" : r.style, successes: r.successes, instruments: r.focus_suggestions, description: desc } };
  }

  static async #onSave() {
    const data = this.#roteData();
    const a = this.actor;
    if (a) { await a.createEmbeddedDocuments("Item", [data]); ui.notifications.info(`Saved "${data.name}" as a rote on ${a.name}.`); }
    else return EffectTranslator.#onAddRote.call(this);
  }

  /** Add the rote to the world's Items, in the Rotes folder, for anyone to drag onto a character later. */
  static async #onAddRote() {
    if (!game.user.can("ITEM_CREATE")) return ui.notifications.warn("You don't have permission to create items. Ask the Storyteller, or save it on your character.");
    const data = this.#roteData();
    data.folder = (await rotesFolder())?.id ?? null;
    const it = await Item.implementation.create(data);
    if (it) ui.notifications.info(`Added "${it.name}" to the Rotes folder in the Items sidebar.`);
  }

  static async #onChat() {
    const d = this.#roteData();
    return ChatMessage.implementation.create({
      speaker: ChatMessage.implementation.getSpeaker({ actor: this.actor }),
      content: `<div class="mta-card mta-item-card"><header><img src="${d.img}" alt=""/><h3>${foundry.utils.escapeHTML(d.name)}</h3></header><div class="mta-item-desc">${d.system.description}</div></div>`
    });
  }

  static async #onOpenRote(event, target) { (await fromUuid(target.dataset.uuid))?.sheet.render(true); }
}

/** The Items folder rotes are added to (made if missing). */
export async function rotesFolder() {
  return game.folders.find(f => f.type === "Item" && f.name === "Rotes")
    ?? (game.user.can("FOLDER_CREATE") || game.user.isGM ? Folder.implementation.create({ name: "Rotes", type: "Item", color: "#3a1d5e" }) : null);
}
