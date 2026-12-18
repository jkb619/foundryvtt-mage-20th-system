import { MTA } from "../config.mjs";
import { AFFINITY, TECHNOCRACY, blankSpec, analyze, repair, randomSpec, avatarRating } from "../rules/creation.mjs";
import { createActorFromSpec, listItems } from "../rules/spec-actor.mjs";
import { generateStructured, aiReady, usageInfo, aiConfig, AiError } from "../ai/providers.mjs";
import { AiProgress } from "./progress.mjs";
import { SHARED_RULES, GENERATE_INSTRUCTIONS, GENERATE_SCHEMA } from "../ai/knowledge.mjs";
import { roteIndex, libraryContext } from "../ai/retrieval.mjs";
import { CharacterBuilder } from "./builder.mjs";
import { AiSettingsApp } from "../ai/settings.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

const TYPES = {
  mage: "Mage (Traditions or Disparates)", technocrat: "Technocrat", sleeper: "Sleeper (mortal)", sorcerer: "Sorcerer or psychic", spirit: "Spirit"
};

export class CharacterGenerator extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ["mta20", "mta-generator"],
    window: { title: "Character Generator", icon: "fa-solid fa-dice-d20", resizable: true },
    position: { width: 820, height: 780 },
    actions: { cancel: CharacterGenerator.#onCancel, ai: CharacterGenerator.#onAi, random: CharacterGenerator.#onRandom, create: CharacterGenerator.#onCreate, builder: CharacterGenerator.#onBuilder, settings: () => new AiSettingsApp().render(true) }
  };
  static PARTS = { body: { template: "systems/mta20/templates/apps/generator.hbs", scrollable: [".mta-gen-body"] } };

  inputs = { type: "mage", affiliation: "", description: "" };
  result = null; busy = false; error = "";
  progress = new AiProgress(this);

  async _prepareContext() {
    const affs = this.inputs.type === "technocrat" ? TECHNOCRACY : this.inputs.type === "mage" ? Object.keys(AFFINITY).filter(a => !TECHNOCRACY.includes(a)) : [];
    const r = this.result;
    let view = null;
    if (r) {
      const s = r.spec;
      view = {
        name: s.name, concept: s.concept, kind: s.kind, isSpirit: s.kind === "spirit", isMage: s.kind === "mage",
        line1: s.kind === "spirit" ? "" : [s.affiliation, s.sect, s.essence && `${s.essence} Essence`, s.nature && `Nature ${s.nature}`, s.demeanor && `Demeanor ${s.demeanor}`].filter(Boolean).join(" · "),
        attrs: Object.entries(MTA.attributes).map(([g, keys]) => ({ g, list: keys.map(k => `${MTA.attributeLabels[k]} ${s.attributes[k]}`).join(", ") })),
        abils: [...Object.values(MTA.abilities).flat().filter(k => s.abilities[k] > 0).map(k => `${MTA.abilityLabels[k]} ${s.abilities[k]}${s.specs[k] ? ` (${s.specs[k]})` : ""}`), ...s.secondary.map(x => `${x.name} ${x.value}`)].join(", "),
        bgs: s.backgrounds.map(b => `${b.name} ${b.value}`).join(", "),
        spheres: MTA.spheres.filter(k => s.spheres[k] > 0).map(k => `${(s.technocratic && MTA.sphereTechLabels[k]) || MTA.sphereLabels[k]} ${s.spheres[k]}${k === s.affinity ? "★" : ""}`).join(", "),
        arete: s.arete, willpower: s.willpower, quintessence: s.quintessence, paths: s.paths.map(p => `${p.name} ${p.value}`).join(", "),
        merits: s.merits.map(m => `${m.name} (${m.value})`).join(", "), flaws: s.flaws.map(m => `${m.name} (${m.value})`).join(", "),
        rotes: s.rotes.map(x => x.name + (x.uuid ? "" : " (new)")).join(", "), gear: s.gear.map(g => g.name).join(", "),
        focus: s.focus, bio: s.biography, notes: s.notes, spirit: s.spirit,
        charms: s.spirit.charms.map(c => c.name).join(", ")
      };
    }
    return {
      form: this.inputs, types: TYPES, affiliations: Object.fromEntries([["", "Let it choose"], ...affs.map(a => [a, a])]), showAff: affs.length > 0,
      aiReady: aiReady(), busy: this.busy, error: this.error, result: r, view, analysis: r?.analysis, fixes: r?.fixes ?? [], usage: r?.usage ?? null,
      step: this.progress.step
    };
  }

  _onRender() {
    this.element.querySelectorAll("[data-field]").forEach(el => el.addEventListener("change", () => {
      this.inputs[el.dataset.field] = el.value;
      if (el.dataset.field === "type") { this.inputs.affiliation = ""; this.render(); }
    }));
  }

  /** "technocrat" is a mage with a Convention. */
  #kind() { return ({ technocrat: "mage", mage: "mage", sleeper: "sleeper", sorcerer: "sorcerer", spirit: "spirit" })[this.inputs.type]; }

  static async #onRandom() {
    const kind = this.#kind();
    let aff = this.inputs.affiliation;
    if (!aff && this.inputs.type === "technocrat") aff = TECHNOCRACY[Math.floor(Math.random() * TECHNOCRACY.length)];
    if (!aff && this.inputs.type === "mage") { const l = Object.keys(AFFINITY).filter(a => !TECHNOCRACY.includes(a)); aff = l[Math.floor(Math.random() * l.length)]; }
    const spec = randomSpec(kind, { affiliation: aff });
    spec.name ||= "Unnamed";
    this.error = "";
    this.result = { spec, analysis: analyze(spec), fixes: [], usage: null };
    this.render();
  }

  static async #onAi() {
    const desc = this.element.querySelector("[data-field=description]")?.value?.trim() ?? "";
    this.inputs.description = desc;
    if (!desc) { this.error = "Write a short description first."; return this.render(); }
    if (!aiReady()) { this.error = "Set up the AI Assistant first (Game Settings → System Settings → Configure AI Assistant), or press Roll Randomly."; return this.render(); }
    this.busy = true; this.error = "";
    const P = this.progress;
    P.start("Gathering compendium lists…");
    await this.render();
    try {
      const kind = this.#kind();
      const listsBlock = await this.#listsBlock();
      P.set("Searching rotes…");
      const roteHits = kind === "mage" ? (await roteIndex()).search(desc, 12) : [];
      P.set("Searching your PDF library…");
      const lib = await libraryContext(`${desc} ${this.inputs.type} character creation`);
      const context = [
        roteHits.length ? `<rote_candidates>\n${roteHits.map(r => `- ${r.name} [${Object.entries(r.spheres).filter(([, v]) => v).map(([k, v]) => `${k} ${v}`).join(", ")}; ${r.style}]: ${r.summary.slice(0, 160)}`).join("\n")}\n</rote_candidates>` : "",
        lib
      ].filter(Boolean).join("\n\n");
      const typeLine = { mage: "a Tradition or Disparate mage (M20 mage template)", technocrat: "a Technocratic Union agent (M20 mage template, Technocrat; use Enlightenment and Technocratic Sphere names in text)", sleeper: "a Sleeper using the Sleeper template", sorcerer: "a hedge sorcerer or psychic using the Sorcerer template", spirit: "a spirit (use the spirit fields)" }[this.inputs.type];
      const prompt = `Create ${typeLine}.${this.inputs.affiliation ? ` Affiliation: ${this.inputs.affiliation}.` : ""}\n\nDescription from the Storyteller:\n${desc}`;
      P.set(`Waiting for ${aiConfig().model}… a full character often takes one to three minutes.`);
      const res = await generateStructured({ system: [SHARED_RULES, GENERATE_INSTRUCTIONS, listsBlock], context, prompt, schema: GENERATE_SCHEMA, name: "character", maxTokens: 16000, signal: P.signal });
      P.set("Checking the rules…");
      const raw = aiToSpec(res.data, kind, this.inputs, roteHits);
      const { spec, fixes } = repair(raw);
      const dropped = pruneRotes(spec);
      if (dropped) fixes.push(`Removed ${dropped} rote(s) needing Spheres above the character's ratings.`);
      this.result = { spec, analysis: analyze(spec), fixes, usage: { ...usageInfo(res), seconds: P.elapsed } };
    } catch (err) {
      console.error("mta20 | generator", err);
      this.error = err instanceof AiError ? err.message : `Generation failed: ${err.message}`;
    }
    P.stop();
    this.busy = false;
    this.render();
  }

  static #onCancel() { this.progress.cancel(); }

  /** Compendium names for Merits, Flaws and gear: stable per world, so it sits in a cached system block. */
  async #listsBlock() {
    const [merits, flaws, weapons, armor, wonders, archetypes, essences, sects] = await Promise.all(["merit", "flaw", "weapon", "armor", "wonder", "archetype", "essence", "sect"].map(t => listItems(t)));
    const names = l => l.map(x => x.name).sort().join("; ") || "(none installed)";
    return `# Lists available in this world (compendium names)\nArchetypes (use for Nature and Demeanor): ${names(archetypes)}\nAvatar Essences: ${names(essences)}\nSects and Methodologies: ${names(sects)}\nMerits: ${names(merits)}\nFlaws: ${names(flaws)}\nWeapons: ${names(weapons)}\nArmor: ${names(armor)}\nWonders and Devices: ${names(wonders)}`;
  }

  static async #onCreate() {
    if (!this.result) return;
    const actor = await createActorFromSpec(this.result.spec);
    if (actor) ui.notifications.info(`${actor.name} created.`);
  }

  static #onBuilder() {
    if (!this.result) return;
    new CharacterBuilder({ spec: this.result.spec }).render(true);
  }
}

/** Map the model's JSON onto a creation spec. */
function aiToSpec(d, kind, form, roteHits) {
  const spec = blankSpec(kind);
  const s = (v) => String(v ?? "").trim();
  Object.assign(spec, { name: s(d.name), concept: s(d.concept), nature: s(d.nature), demeanor: s(d.demeanor), essence: s(d.essence), affiliation: s(form.affiliation || d.affiliation), sect: s(d.sect) });
  if (kind === "spirit") {
    const sp = d.spirit ?? {};
    spec.spirit = { willpower: sp.willpower, rage: sp.rage, gnosis: sp.gnosis, essence: sp.essence || (sp.willpower + sp.rage + sp.gnosis),
      charms: (sp.charms ?? []).map(c => ({ name: s(c.name), description: s(c.description) })) };
    spec.biography = toHtml(d.biography); spec.notes = toHtml(d.storyteller_notes);
    return spec;
  }
  for (const k of Object.keys(spec.attributes)) spec.attributes[k] = Number(d.attributes?.[k]) || 1;
  for (const a of d.abilities ?? []) if (a.key in spec.abilities) { spec.abilities[a.key] = Number(a.value) || 0; if (a.specialty) spec.specs[a.key] = s(a.specialty); }
  spec.secondary = (d.secondary ?? []).map(x => ({ name: s(x.name), group: x.group, value: Number(x.value) || 0, spec: s(x.specialty) })).filter(x => x.value > 0);
  spec.backgrounds = (d.backgrounds ?? []).map(b => ({ name: s(b.name), value: Number(b.value) || 0 })).filter(b => b.value > 0);
  spec.merits = (d.merits ?? []).map(b => ({ name: s(b.name), value: Number(b.value) || 1 }));
  spec.flaws = (d.flaws ?? []).map(b => ({ name: s(b.name), value: Number(b.value) || 1 }));
  spec.willpower = Number(d.willpower) || 0;
  spec.gear = (d.gear ?? []).map(g => ({ name: s(g) })).filter(g => g.name);
  spec.focus = { paradigm: s(d.focus?.paradigm), practice: s(d.focus?.practice), instruments: s(d.focus?.instruments) };
  spec.biography = toHtml(d.biography); spec.notes = toHtml(d.storyteller_notes);
  if (kind === "mage") {
    spec.technocratic = TECHNOCRACY.includes(spec.affiliation) || form.type === "technocrat";
    for (const k of MTA.spheres) spec.spheres[k] = Number(d.spheres?.[k]) || 0;
    spec.arete = Number(d.arete) || 1;
    spec.affinity = d.affinity !== "none" ? d.affinity : "";
    spec.quintessence = Number(d.quintessence) || avatarRating(spec);
    const known = new Map(roteHits.map(r => [r.name.toLowerCase(), r]));
    spec.rotes = (d.rotes ?? []).map(r => {
      const hit = known.get(s(r.name).toLowerCase());
      return hit ? { name: hit.name, uuid: hit.uuid, spheres: hit.spheres, style: hit.style }
        : { name: s(r.name), spheres: r.spheres, style: r.style, description: s(r.description), successes: s(r.successes), instruments: s(r.instruments), invented: true };
    });
  }
  if (kind === "sorcerer") spec.paths = (d.paths ?? []).map(p => ({ name: s(p.name), value: Number(p.value) || 1 })).filter(p => p.name);
  return spec;
}

/** Rotes the character can't cast (Spheres above their ratings) are dropped after repair. */
export function pruneRotes(spec) {
  const before = spec.rotes.length;
  spec.rotes = spec.rotes.filter(r => MTA.spheres.every(k => (r.spheres?.[k] ?? 0) <= (spec.spheres[k] ?? 0)));
  return before - spec.rotes.length;
}

function toHtml(t) {
  const txt = String(t ?? "").trim();
  if (!txt) return "";
  return txt.split(/\n{2,}/).map(p => `<p>${foundry.utils.escapeHTML(p.trim())}</p>`).join("");
}
