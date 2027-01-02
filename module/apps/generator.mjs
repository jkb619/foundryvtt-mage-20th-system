import { MTA } from "../config.mjs";
import { isVictorian } from "../era.mjs";
import { blankSpec, analyze, repair, randomSpec, ensureEssence, avatarRating, isTechnocratic, affinityTable, AFFINITY, VICTORIAN_AFFINITY } from "../rules/creation.mjs";
import { createActorFromSpec, listItems, fillSorcerer, fillRotes } from "../rules/spec-actor.mjs";
import { generateStructured, aiReady, usageInfo, aiConfig, AiError } from "../ai/providers.mjs";
import { voiceOffer } from "../ai/voice-choice.mjs";
import { AiProgress } from "./progress.mjs";
import { SHARED_RULES, GENERATE_INSTRUCTIONS, generateSchema, CREATURE_INSTRUCTIONS, creatureSchema } from "../ai/knowledge.mjs";
import { roteIndex, libraryPassages, formatPassages } from "../ai/retrieval.mjs";
import { CharacterBuilder } from "./builder.mjs";
import { AiSettingsApp } from "../ai/settings.mjs";
import { portraitsReady, paintPortrait, applyPortrait } from "../ai/portrait.mjs";
import { withoutSorcerer } from "../rules/books.mjs";
import { withHouseStyle } from "../advanced.mjs";
import { t } from "../i18n.mjs";
import { techSphereName, ruleOn } from "../rules/optional-rules.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

/** The character types offered (label keys under MTA20.Generator.Type). */
const TYPES = ["mage", "technocrat", "sleeper", "sorcerer", "spirit", "creature"];

export class CharacterGenerator extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ["mta20", "mta-generator"],
    window: { title: "MTA20.Generator.Title", icon: "fa-solid fa-dice-d20", resizable: true },
    position: { width: 820, height: 780 },
    actions: { cancel: CharacterGenerator.#onCancel, ai: CharacterGenerator.#onAi, random: CharacterGenerator.#onRandom, create: CharacterGenerator.#onCreate, portrait: CharacterGenerator.#onPortrait, builder: CharacterGenerator.#onBuilder, settings: () => new AiSettingsApp().render(true) }
  };
  static PARTS = { body: { template: "systems/mta20/templates/apps/generator.hbs", scrollable: [".mta-gen-body"] } };

  inputs = { type: "mage", affiliation: "", description: "", portrait: false, voice: false };   // paid pictures and voices only when ticked
  result = null; busy = false; painting = false; error = "";
  progress = new AiProgress(this);

  async _prepareContext() {
    const affs = ["mage", "technocrat"].includes(this.inputs.type) ? eraFactions(this.inputs.type)
      : this.inputs.type === "sorcerer" ? (await listItems("society")).map(s => s.name).sort() : [];
    const r = this.result;
    let view = null;
    if (r?.spec.kind === "creature") view = creatureView(r.spec);
    else if (r) {
      const s = r.spec;
      view = {
        name: s.name, concept: s.concept, kind: s.kind, isSpirit: s.kind === "spirit", isMage: s.kind === "mage",
        line1: s.kind === "spirit" ? "" : [s.affiliation, s.sect, s.essence && t("MTA20.Generator.View.Essence", { name: s.essence }), s.nature && t("MTA20.Generator.View.Nature", { name: s.nature }), s.demeanor && t("MTA20.Generator.View.Demeanor", { name: s.demeanor })].filter(Boolean).join(" · "),
        attrs: Object.entries(MTA.attributes).map(([g, keys]) => ({ g: t(`MTA20.Creation.Group.${g}`), list: keys.map(k => `${MTA.attributeLabels[k]} ${s.attributes[k]}`).join(", ") })),
        abils: [...Object.values(MTA.abilities).flat().filter(k => s.abilities[k] > 0).map(k => `${MTA.abilityLabels[k]} ${s.abilities[k]}${s.specs[k] ? ` (${s.specs[k]})` : ""}`), ...s.secondary.map(x => `${x.name} ${x.value}`)].join(", "),
        bgs: s.backgrounds.map(b => `${b.name} ${b.value}`).join(", "),
        spheres: MTA.spheres.filter(k => s.spheres[k] > 0).map(k => `${(s.technocratic && techSphereName(k)) || MTA.sphereLabels[k]} ${s.spheres[k]}${k === s.affinity ? "★" : ""}`).join(", "),
        arete: s.arete, willpower: s.willpower, quintessence: s.quintessence, paths: [...s.paths, ...(s.phenomena ?? [])].map(p => `${p.name} ${p.value}${p.name === s.casting?.affinity ? "★" : ""}${p.detail ? ` (${p.detail})` : ""}`).join("; ")
          + ((s.rituals ?? []).length ? ` · ${t("MTA20.Generator.View.Rituals", { list: s.rituals.map(r => `${r.name} (${r.level})`).join(", ") })}` : ""),
        merits: s.merits.map(m => `${m.name} (${m.value})`).join(", "), flaws: s.flaws.map(m => `${m.name} (${m.value})`).join(", "),
        rotes: s.rotes.map(x => x.uuid ? x.name : t("MTA20.Generator.View.NewRote", { name: x.name })).join(", "),
        bgList: s.backgrounds.map(b => ({ name: `${b.name} ${b.value}`, detail: b.detail })),
        mfList: [...s.merits.map(m => ({ name: t("MTA20.Generator.View.Merit", { name: m.name, n: m.value }), detail: m.detail })), ...s.flaws.map(f => ({ name: t("MTA20.Generator.View.Flaw", { name: f.name, n: f.value }), detail: f.detail }))],
        gearList: s.gear.map(g => ({ name: g.type ? `${g.name} (${g.type})` : g.name, detail: g.detail })),
        focus: s.focus, bio: s.biography, notes: s.notes, spirit: s.spirit,
        charms: s.spirit.charms.map(c => c.name).join(", ")
      };
    }
    return {
      form: this.inputs, types: await withoutSorcerer(typeLabels()), isCreatureType: this.inputs.type === "creature", affiliations: Object.fromEntries([["", t("MTA20.Generator.LetItChoose")], ...affs.map(a => [a, a]), ...(this.inputs.affiliation && !affs.includes(this.inputs.affiliation) ? [[this.inputs.affiliation, this.inputs.affiliation]] : [])]), showAff: affs.length > 0,
      aiReady: aiReady(), canPaint: portraitsReady(), voiceOffer: voiceOffer(), painting: this.painting, portrait: r?.portrait ?? null, portraitError: r?.portraitError ?? "",
      busy: this.busy, error: this.error, result: r, view, analysis: r?.analysis, fixes: r?.fixes ?? [], usage: r?.usage ?? null,
      step: this.progress.step
    };
  }

  _onRender() {
    this.element.querySelectorAll("[data-field]").forEach(el => el.addEventListener("change", () => {
      this.inputs[el.dataset.field] = el.type === "checkbox" ? el.checked : el.value;
      if (el.dataset.field === "type") { this.inputs.affiliation = ""; this.render(); }
    }));
  }

  /** "technocrat" is a mage with a Convention. */
  #kind() { return ({ technocrat: "mage", mage: "mage", sleeper: "sleeper", sorcerer: "sorcerer", spirit: "spirit", creature: "creature" })[this.inputs.type]; }

  static async #onRandom() {
    const kind = this.#kind();
    if (kind === "creature") { this.error = t("MTA20.Generator.Error.CreatureNeedsAi"); return this.render(); }
    let aff = this.inputs.affiliation;
    let technocratic = undefined;
    // The era's factions (in a Victorian world its Traditions and Crafts, or the Order of Reason's Conventions), each with its
    // own Affinity Spheres from the rules table.
    if (["mage", "technocrat"].includes(this.inputs.type)) {
      const l = eraFactions(this.inputs.type);
      // Only an empty choice is rolled; a name given (a homebrew faction, a compendium one) is kept as it is. A modern-only
      // faction in a Victorian world is kept too, with a word that the era doesn't have it.
      if (!aff) aff = l[Math.floor(Math.random() * l.length)];
      else if (isVictorian() && aff in AFFINITY && !(aff in VICTORIAN_AFFINITY)) ui.notifications.warn(t("MTA20.Generator.Warn.ModernFaction", { name: aff }));
      technocratic = isTechnocratic(aff) || this.inputs.type === "technocrat";
    }
    const spec = randomSpec(kind, { affiliation: aff, technocratic });
    await fillRotes(spec);
    if (kind === "sorcerer") { await fillSorcerer(spec); if (this.inputs.affiliation) spec.affiliation = this.inputs.affiliation; }
    spec.name ||= t("MTA20.Generator.Unnamed");
    this.error = "";
    this.result = { spec, analysis: analyze(spec), fixes: [], usage: null };
    // A portrait needs only the picture AI: painted for a rolled character too when ticked (paid only when asked).
    if (this.inputs.portrait && portraitsReady()) {
      this.painting = true; await this.render();
      await this.#paint().catch(() => {});
      this.painting = false;
    }
    this.render();
  }

  static async #onAi() {
    const desc = this.element.querySelector("[data-field=description]")?.value?.trim() ?? "";
    this.inputs.description = desc;
    if (!desc) { this.error = t("MTA20.Generator.Error.NoDescription"); return this.render(); }
    if (!aiReady()) { this.error = t("MTA20.Generator.Error.NoAi"); return this.render(); }
    this.busy = true; this.error = "";
    const P = this.progress;
    P.start(t("MTA20.Generator.Step.Lists"));
    await this.render();
    try {
      const { spec, fixes, res } = await aiCharacter({ type: this.inputs.type, affiliation: this.inputs.affiliation, description: desc, signal: P.signal, onStep: t => P.set(t) });
      this.result = { spec, analysis: checkSpec(spec), fixes, usage: { ...usageInfo(res), seconds: P.elapsed } };
      if (this.inputs.portrait && portraitsReady()) {
        P.set(t("MTA20.Generator.Step.Portrait"));
        await this.#paint(P.signal);
      }
    } catch (err) {
      console.error("mta20 | generator", err);
      this.error = err instanceof AiError ? err.message : t("MTA20.Generator.Error.Failed", { message: err.message });
    }
    P.stop();
    this.busy = false;
    this.render();
  }

  static #onCancel() { this.progress.cancel(); }

  /** Paint (or repaint) the result's portrait. A failure is shown but never loses the character. */
  async #paint(signal = null) {
    const r = this.result;
    if (!r) return;
    r.portraitError = "";
    try { r.portrait = (await paintPortrait(r.spec, { signal })).src; }
    catch (err) {
      if (err?.kind === "cancelled") throw err;
      console.error("mta20 | portrait", err);
      r.portraitError = t("MTA20.Generator.Error.PortraitFailed", { message: err.message });
    }
  }

  static async #onPortrait() {
    if (!this.result || this.painting) return;
    this.painting = true; await this.render();
    await this.#paint().catch(() => {});
    this.painting = false; this.render();
  }

  static async #onCreate() {
    if (!this.result) return;
    const actor = await createActorFromSpec(this.result.spec, { voice: !!this.inputs.voice && !!voiceOffer() });
    if (!actor) return;
    ui.notifications.info(t("MTA20.Generator.Info.Created", { name: actor.name }));
    if (this.result.portrait) {
      try { if (!await applyPortrait(actor, this.result.portrait)) ui.notifications.info(t("MTA20.Generator.Info.PortraitSent")); }
      catch (err) { ui.notifications.warn(t("MTA20.Generator.Warn.PortraitNotSaved", { message: err.message })); }
    }
  }

  static #onBuilder() {
    if (!this.result || this.result.spec.kind === "creature") return;
    new CharacterBuilder({ spec: this.result.spec }).render(true);
  }
}

/** The type labels, in the world's era (a Victorian Technocrat is an Order of Reason Luminary). */
function typeLabels() {
  const v = isVictorian();
  return Object.fromEntries(TYPES.map(k => [k, t(v && (k === "mage" || k === "technocrat") ? `MTA20.Generator.TypeVictorian.${k}` : `MTA20.Generator.Type.${k}`)]));
}

/** The Victorian factions for the generator: Traditions and Crafts for mages, the Order of Reason's Guilds for Luminaries. */
/** The era's factions for a mage (Traditions, Crafts, the unaffiliated) or a Technocrat (the Union's Conventions, or the
 *  Victorian Order of Reason's), from the same table the Character Builder uses. */
function eraFactions(type) {
  return Object.keys(affinityTable()).filter(n => type === "technocrat" ? isTechnocratic(n) && n !== "Order of Reason" : !isTechnocratic(n));
}

const KIND_OF = { technocrat: "mage", mage: "mage", sleeper: "sleeper", sorcerer: "sorcerer", spirit: "spirit", creature: "creature" };
const TYPE_LINE_MODERN = { mage: "a Tradition or Disparate mage (M20 mage template)", technocrat: "a Technocratic Union agent (M20 mage template, Technocrat; use Enlightenment and Technocratic Sphere names in text)", sleeper: "a Sleeper using the Sleeper template", sorcerer: "a hedge sorcerer or psychic using the Sorcerer template", spirit: "a spirit (use the spirit fields)" };
const TYPE_LINE = new Proxy(TYPE_LINE_MODERN, { get: (t, k) => !isVictorian() ? t[k]
  : k === "technocrat" ? "an Order of Reason Luminary in the Victorian Age (M20 mage template; a Guild of the Order of Reason; Enlightenment = Arete)"
  : k === "mage" ? "a Victorian-era mage of a Tradition (era name) or a Craft (M20 mage template)" : t[k] });

/**
 * Generate a rules-checked character spec with the AI. Shared by the Character Generator and the Tarot.
 * type: mage, technocrat, sleeper, sorcerer or spirit. Returns { spec, fixes, res } (res carries usage and cost).
 */
export async function aiCharacter({ type = "mage", affiliation = "", description, signal = null, onStep = () => {} }) {
  if (type === "creature") return aiCreature({ description, signal, onStep });
  const kind = KIND_OF[type] ?? "mage";
  onStep(t("MTA20.Generator.Step.Lists"));
  const lists = await gatherLists();
  const listsBlock = listsText(lists, kind);
  onStep(t("MTA20.Generator.Step.Rotes"));
  const roteHits = kind === "mage" ? (await roteIndex()).search(description, 12) : [];
  onStep(t("MTA20.Generator.Step.Library"));
  const lib = await characterPassages({ type, kind, affiliation, description, lists });
  const context = [
    roteHits.length ? `<rote_candidates>\n${roteHits.map(r => `- ${r.name} [${Object.entries(r.spheres).filter(([, v]) => v).map(([k, v]) => `${k} ${v}`).join(", ")}; ${r.style}]: ${r.summary.slice(0, 160)}`).join("\n")}\n</rote_candidates>` : "",
    lib
  ].filter(Boolean).join("\n\n");
  const prompt = `Create ${TYPE_LINE[type] ?? TYPE_LINE.mage}.${affiliation ? ` Affiliation: ${affiliation}.` : ""}\n\nDescription from the Storyteller:\n${description}`;
  onStep(t("MTA20.Generator.Step.WaitingCharacter", { model: aiConfig().model }));
  const res = await generateStructured({ system: withHouseStyle([SHARED_RULES, GENERATE_INSTRUCTIONS, listsBlock], "generators"), context, prompt, schema: generateSchema(namesOf(lists, kind)), name: "character", maxTokens: 16000, signal });
  onStep(t("MTA20.Generator.Step.Checking"));
  const raw = aiToSpec(res.data, kind, { type, affiliation }, [...roteHits, ...lists.rotes], lists);
  const { spec, fixes } = repair(raw);
  const dropped = pruneRotes(spec);
  if (dropped) fixes.push(t("MTA20.Generator.Fix.RotesPruned", { n: dropped }));
  await fillRotes(spec, lists.rotes);
  return { spec, fixes, res };
}

/** Creatures have no point budget, so the rules check only says so. */
function checkSpec(spec) {
  return spec.kind === "creature" ? { ok: true, creature: true, template: { label: t("MTA20.Creation.Template.Creature") }, errors: [], warnings: [] } : analyze(spec);
}

const SCALE_LABEL = { minion: "MTA20.Generator.Scale.minion", threat: "MTA20.Generator.Scale.threat", horror: "MTA20.Generator.Scale.horror" };
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));

/** Generate a creature or monster with the AI: no point budget, scaled to the threat asked for. */
export async function aiCreature({ description, signal = null, onStep = () => {} }) {
  onStep(t("MTA20.Generator.Step.Lists"));
  const lists = await gatherLists();
  const names = l => l.map(x => x.name).sort().join("; ") || "(none installed)";
  const listsBlock = `# Lists available in this world (compendium names; use them exactly)\nMerits and Special Advantages: ${names(lists.merits)}\nFlaws: ${names(lists.flaws)}`;
  onStep(t("MTA20.Generator.Step.Bestiary"));
  const refs = await bestiary(description, 3);
  onStep(t("MTA20.Generator.Step.Library"));
  const n = game.settings.get("mta20", "aiLibraryChunks");
  const lib = n ? formatPassages(await libraryPassages(description.slice(0, 600), { k: n })) : "";
  const context = [refs.length ? `<reference_creatures>\n${refs.join("\n\n")}\n</reference_creatures>` : "", lib].filter(Boolean).join("\n\n");
  onStep(t("MTA20.Generator.Step.Waiting", { model: aiConfig().model }));
  const res = await generateStructured({ system: withHouseStyle([SHARED_RULES, CREATURE_INSTRUCTIONS, listsBlock], "generators"), context, prompt: `Create this creature.\n\nDescription from the Storyteller:\n${description}`,
    schema: creatureSchema({ merits: lists.merits.map(x => x.name), flaws: lists.flaws.map(x => x.name) }), name: "creature", maxTokens: 8000, signal });
  return { spec: creatureToSpec(res.data), fixes: [], res };
}

const plain = h => String(h ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

/**
 * The bestiary creatures (non-mage actors in any compendium) closest to the description, as short stat summaries:
 * matched on name, concept and group, with long words cut to a five-letter stem so "zombie" finds "Zombi".
 */
export async function bestiary(description, k = 3) {
  const stop = new Set(["about", "which", "their", "there", "would", "could", "these", "those", "thing", "something", "creature", "monster", "being"]);
  const words = [...new Set(description.toLowerCase().match(/[a-z]{4,}/g) ?? [])].filter(w => !stop.has(w)).map(w => w.length > 5 ? w.slice(0, 5) : w);
  if (!words.length) return [];
  const hits = [];
  for (const pack of game.packs.filter(p => p.documentName === "Actor")) {
    const index = await pack.getIndex({ fields: ["system.identity.concept", "system.identity.affiliation"] });
    for (const e of index) {
      if (e.type === "mage") continue;
      const text = `${e.name} ${e.system?.identity?.concept ?? ""} ${e.system?.identity?.affiliation ?? ""}`.toLowerCase();
      const score = words.reduce((t, w) => t + (new RegExp(`\\b${w}`).test(text) ? (e.name.toLowerCase().includes(w) ? 2 : 1) : 0), 0);
      if (score) hits.push({ score, uuid: e.uuid });
    }
  }
  hits.sort((a, b) => b.score - a.score);
  const out = [];
  for (const h of hits.slice(0, k)) {
    const a = await fromUuid(h.uuid);
    if (!a) continue;
    const s = a.system;
    const lines = [`## ${a.name}${s.identity?.concept ? ` (${s.identity.concept})` : ""}`];
    if (a.type === "spirit") lines.push(`Spirit: Willpower ${s.willpower.max}, Rage ${s.rage.max}, Gnosis ${s.gnosis.max}, Essence ${s.essence.max}`);
    else {
      lines.push(`Attributes: ${Object.values(MTA.attributes).flat().map(x => `${(MTA.en ?? MTA).attributeLabels[x]} ${s.attributes[x].value}`).join(", ")}`);
      lines.push(`Abilities: ${Object.values(MTA.abilities).flat().filter(x => s.abilities[x].value > 0).map(x => `${(MTA.en ?? MTA).abilityLabels[x]} ${s.abilities[x].value}`).join(", ") || "none"}`);
      lines.push(`Willpower ${s.willpower.max}; extra health levels ${s.health.extra}`);
    }
    for (const i of a.items) if (["power", "merit", "flaw", "weapon", "armor"].includes(i.type)) lines.push(`- ${i.name} (${i.type}): ${plain(i.system.description).slice(0, 220)}`);
    lines.push(plain(s.biography).slice(0, 500));
    out.push(lines.join("\n"));
  }
  return out;
}

/** The model's creature JSON as a spec (kind "creature"), values clamped to what the sheet holds. */
export function creatureToSpec(d) {
  const s = v => String(v ?? "").trim();
  const spec = blankSpec("sleeper");
  Object.assign(spec, { kind: "creature", name: s(d.name), concept: s(d.concept), affiliation: s(d.origin), appearance: s(d.appearance) });
  for (const k of Object.keys(spec.attributes)) spec.attributes[k] = clamp(d.attributes?.[k] ?? 1, 0, 10);
  for (const a of d.abilities ?? []) if (a.key in spec.abilities) { spec.abilities[a.key] = clamp(a.value, 0, 10); if (a.specialty) spec.specs[a.key] = s(a.specialty); }
  spec.willpower = clamp(d.willpower || 3, 1, 10);
  spec.creature = {
    scale: ["minion", "threat", "horror"].includes(d.scale) ? d.scale : "threat",
    extraHealth: clamp(d.extra_health, 0, 20),
    soak: { lethal: !!d.soak?.lethal, aggravated: !!d.soak?.aggravated, bonus: clamp(d.soak?.bonus, 0, 20) },
    attacks: (d.attacks ?? []).filter(a => s(a.name)).map(a => ({ name: s(a.name), attribute: a.attribute === "dexterity" ? "dexterity" : "strength", ability: a.ability || "brawl",
      strength: !!a.adds_strength, bonus: clamp(a.damage_bonus, 0, 30), type: ["bashing", "lethal", "aggravated"].includes(a.damage_type) ? a.damage_type : "lethal",
      difficulty: clamp(a.difficulty || 6, 2, 10), detail: s(a.detail) })),
    powers: (d.powers ?? []).filter(p => s(p.name)).map(p => ({ name: s(p.name), dice: clamp(p.dice, 0, 10), difficulty: clamp(p.difficulty || 6, 2, 10), cost: s(p.cost), description: s(p.description) })),
    weaknesses: (d.weaknesses ?? []).filter(w => s(w.name)).map(w => ({ name: s(w.name), effect: s(w.effect) }))
  };
  spec.merits = (d.merits ?? []).filter(m => s(m.name)).map(m => ({ name: s(m.name), value: clamp(m.value || 1, 0, 20), detail: s(m.detail) }));
  spec.flaws = (d.flaws ?? []).filter(m => s(m.name)).map(m => ({ name: s(m.name), value: clamp(m.value || 1, 0, 20), detail: s(m.detail) }));
  spec.biography = looks(spec.appearance) + toHtml(d.biography);
  spec.notes = toHtml(d.storyteller_notes);
  return spec;
}

function creatureView(s) {
  const c = s.creature;
  const dmgType = ty => ["bashing", "lethal", "aggravated"].includes(ty) ? t(`MTA20.Generator.Damage.${ty}`) : ty;
  const dmg = a => t("MTA20.Generator.View.Damage", { amount: a.strength ? (a.bonus ? t("MTA20.Generator.View.StrPlus", { n: a.bonus }) : t("MTA20.Generator.View.Str")) : a.bonus, type: dmgType(a.type) });
  return {
    isCreature: true, name: s.name, concept: s.concept,
    line1: [SCALE_LABEL[c.scale] && t(SCALE_LABEL[c.scale]), s.affiliation].filter(Boolean).join(" · "),
    attrs: Object.entries(MTA.attributes).map(([g, keys]) => ({ g: t(`MTA20.Creation.Group.${g}`), list: keys.map(k => `${MTA.attributeLabels[k]} ${s.attributes[k]}`).join(", ") })),
    abils: Object.values(MTA.abilities).flat().filter(k => s.abilities[k] > 0).map(k => `${MTA.abilityLabels[k]} ${s.abilities[k]}${s.specs[k] ? ` (${s.specs[k]})` : ""}`).join(", "),
    willpower: s.willpower,
    health: c.extraHealth ? t("MTA20.Generator.View.HealthExtra", { n: 7 + c.extraHealth, extra: c.extraHealth }) : t("MTA20.Generator.View.Health", { n: 7 + c.extraHealth }),
    soak: ["bashing", c.soak.lethal && "lethal", c.soak.aggravated && "aggravated"].filter(Boolean).map(dmgType).join(", ") + (c.soak.bonus ? `, ${t("MTA20.Generator.View.SoakDice", { n: c.soak.bonus })}` : ""),
    attackList: c.attacks.map(a => ({ name: t("MTA20.Generator.View.Attack", { name: a.name, attribute: MTA.attributeLabels[a.attribute], ability: MTA.abilityLabels[a.ability] ?? a.ability, difficulty: a.difficulty, damage: dmg(a) }), detail: a.detail })),
    powerList: c.powers.map(p => ({ name: p.cost && !/^none$/i.test(p.cost) ? t("MTA20.Generator.View.PowerCost", { name: p.name, n: p.dice, difficulty: p.difficulty, cost: p.cost }) : t("MTA20.Generator.View.Power", { name: p.name, n: p.dice, difficulty: p.difficulty }), detail: p.description })),
    weakList: c.weaknesses.map(w => ({ name: w.name, detail: w.effect })),
    mfList: [...s.merits.map(m => ({ name: `${m.name} (${m.value})`, detail: m.detail })), ...s.flaws.map(f => ({ name: t("MTA20.Generator.View.Flaw", { name: f.name, n: f.value }), detail: f.detail }))],
    bio: s.biography, notes: s.notes
  };
}

/** Books that describe the factions in depth. */
const FACTION_BOOKS = /mage[_ ]20th[_ ]anniversary|lore[_ ]of[_ ]the[_ ]traditions|technocracy[_ ]reloaded|book[_ ]of[_ ]the[_ ]fallen/i;
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Library passages for a character: first the pages on any faction named (the chosen affiliation, or a Tradition,
 * Convention, Craft or sect the description mentions), then the best matches for the description itself.
 * Generic words like "character creation" are left out of the search: they only pull in overview pages.
 */
async function characterPassages({ type, kind, affiliation, description, lists }) {
  const n = game.settings.get("mta20", "aiLibraryChunks");
  if (!n) return "";
  const text = description.toLowerCase();
  const names = [...(lists.affiliations ?? []), ...(lists.sects ?? [])].flatMap(e => [e.name, ...(e.parts ?? [])]).filter(x => x && x.length > 3);
  const named = names.filter(x => new RegExp(`\\b${reEsc(x.toLowerCase().replace(/s$/, ""))}`).test(text));
  const factions = [...new Set([affiliation, ...named].filter(Boolean))].slice(0, 2);
  const chosen = [];
  for (const f of factions) {
    const hit = await libraryPassages(f, { k: 1, filter: b => FACTION_BOOKS.test(b), exclude: new Set(chosen.map(h => h.key)) });
    chosen.push(...hit);
  }
  const rest = await libraryPassages(`${affiliation} ${description.slice(0, 600)} ${kind === "mage" ? type : ""}`, { k: n - chosen.length, exclude: new Set(chosen.map(h => h.key)) });
  return formatPassages([...chosen, ...rest]);
}

/** Every compendium list the generator offers, best pack first. */
export async function gatherLists() {
  const types = ["background", "merit", "flaw", "weapon", "armor", "wonder", "archetype", "essence", "affiliation", "sect", "rote", "power", "concept", "paradigm", "practice", "instrument", "path", "phenomenon", "ritual", "society"];
  const got = Object.fromEntries(await Promise.all(types.map(async t => [t, await listItems(t)])));
  return {
    backgrounds: got.background, merits: got.merit, flaws: got.flaw, weapons: got.weapon, armor: got.armor, wonders: got.wonder,
    archetypes: got.archetype, essences: got.essence, concepts: got.concept, paradigms: got.paradigm, practices: got.practice, instruments: got.instrument, affiliations: got.affiliation, sects: got.sect, rotes: got.rote,
    paths: got.path, phenomena: got.phenomenon, rituals: got.ritual.filter(r => !/^store spell/i.test(r.name)), societies: got.society, charms: got.power.filter(p => p.kind === "charm")
  };
}

/** Names for the schema's enums, limited to what this kind of character uses. */
export function namesOf(lists, kind) {
  const n = l => l.map(x => x.name);
  const out = { archetypes: n(lists.archetypes), essences: n(lists.essences), backgrounds: n(lists.backgrounds), merits: n(lists.merits), flaws: n(lists.flaws),
    weapons: n(lists.weapons), armor: n(lists.armor), wonders: n(lists.wonders) };
  if (kind === "mage") out.mage = true;
  if (kind === "sorcerer") Object.assign(out, { sorcerer: true, paths: n(lists.paths), phenomena: n(lists.phenomena), rituals: n(lists.rituals) });
  if (kind === "spirit") out.charms = n(lists.charms);
  return out;
}

/** The lists as prompt text: stable per world and character kind, so it sits in a cached system block. */
export function listsText(L, kind) {
  const names = l => l.map(x => x.name).sort().join("; ") || "(none installed)";
  const parts = [`# Lists available in this world (compendium names; use them exactly)`,
    `Affiliations: ${names(L.affiliations)}`,
    `Sects (with their affiliation): ${L.sects.map(x => `${x.name} (${x.affiliation || "?"})`).sort().join("; ") || "(none installed)"}`,
    `Concepts (pick one, or a more specific variation of one): ${names(L.concepts)}`,
    `Archetypes (use for Nature and Demeanor): ${names(L.archetypes)}`, `Avatar Essences: ${names(L.essences)}`,
    `Backgrounds: ${names(L.backgrounds)}`, `Merits: ${names(L.merits)}`, `Flaws: ${names(L.flaws)}`,
    `Weapons: ${names(L.weapons)}`, `Armor: ${names(L.armor)}`, `Wonders and Devices: ${names(L.wonders)}`];
  if (kind === "mage") parts.push(`Paradigms: ${names(L.paradigms ?? [])}`, `Practices: ${names(L.practices ?? [])}`, `Instruments: ${names(L.instruments ?? [])}`);
  if (kind === "mage") parts.push(`Rotes [Spheres; style]: ${L.rotes.map(r => `${r.name} [${Object.entries(r.spheres ?? {}).filter(([, v]) => v).map(([k, v]) => `${k} ${v}`).join(", ")}; ${r.style ?? "coincidental"}]`).sort().join("; ") || "(none installed)"}`);
  if (kind === "sorcerer") parts.push(
    `Hedge-magic Paths [usual Ability]: ${L.paths.map(p => `${p.name} [${p.ability || "occult"}]`).sort().join("; ") || "(none installed)"}`,
    `Psychic phenomena: ${names(L.phenomena ?? [])}`,
    `Rituals (Path, level): ${(L.rituals ?? []).map(r => `${r.name} (${r.path}, ${r.level})`).sort().join("; ") || "(none installed)"}`,
    `Societies (favoured Paths): ${(L.societies ?? []).map(s => `${s.name}${s.favoured?.length ? ` (${s.favoured.join(", ")})` : ""}`).sort().join("; ") || "(none installed)"}`);
  if (kind === "spirit") parts.push(`Spirit Charms: ${names(L.charms)}`);
  return parts.join("\n");
}

/** Map the model's JSON onto a creation spec. */
export function aiToSpec(d, kind, form, roteHits, lists = {}) {
  const spec = blankSpec(kind);
  const s = (v) => String(v ?? "").trim();
  Object.assign(spec, { name: s(d.name), concept: s(d.concept), nature: s(d.nature), demeanor: s(d.demeanor), essence: s(d.essence), affiliation: s(form.affiliation || d.affiliation), sect: s(d.sect) });
  fixAffiliation(spec, lists);
  if (kind === "mage") ensureEssence(spec, (lists.essences ?? []).map(e => e.name));
  // A faction from the compendium carries its own Affinity Spheres (the Victorian factions especially).
  const affItem = (lists.affiliations ?? []).find(a => a.name.toLowerCase() === spec.affiliation.toLowerCase());
  if (affItem?.affinityList?.length) spec.affinityList = affItem.affinityList;
  if (kind === "spirit") {
    const sp = d.spirit ?? {};
    spec.spirit = { willpower: sp.willpower, rage: sp.rage, gnosis: sp.gnosis, essence: sp.essence || (sp.willpower + sp.rage + sp.gnosis),
      charms: (sp.charms ?? []).map(c => ({ name: s(c.name), description: s(c.description), type: "power" })) };
    spec.appearance = s(d.appearance);
    spec.biography = looks(spec.appearance) + toHtml(d.biography); spec.notes = toHtml(d.storyteller_notes);
    return spec;
  }
  for (const k of Object.keys(spec.attributes)) spec.attributes[k] = Number(d.attributes?.[k]) || 1;
  for (const a of d.abilities ?? []) if (a.key in spec.abilities) { spec.abilities[a.key] = Number(a.value) || 0; if (a.specialty) spec.specs[a.key] = s(a.specialty); }
  spec.secondary = (d.secondary ?? []).map(x => ({ name: s(x.name), group: x.group, value: Number(x.value) || 0, spec: s(x.specialty) })).filter(x => x.value > 0);
  spec.backgrounds = (d.backgrounds ?? []).map(b => ({ name: s(b.name), value: Number(b.value) || 0, detail: s(b.detail) })).filter(b => b.value > 0);
  // Merits and Flaws only while that optional rule is on (M20 p. 642).
  const mf = ruleOn("merits-and-flaws");
  spec.merits = mf ? (d.merits ?? []).map(b => ({ name: s(b.name), value: Number(b.value) || 1, detail: s(b.detail) })) : [];
  spec.flaws = mf ? (d.flaws ?? []).map(b => ({ name: s(b.name), value: Number(b.value) || 1, detail: s(b.detail) })) : [];
  spec.willpower = Number(d.willpower) || 0;
  const gear = (list, type) => (list ?? []).map(g => ({ name: s(g.name), detail: s(g.detail), type })).filter(g => g.name);
  spec.gear = [...gear(d.weapons, "weapon"), ...gear(d.armor, "armor"), ...gear(d.wonders, "wonder"), ...gear(d.other_gear, null).map(g => ({ ...g, type: undefined }))];
  spec.focus = { paradigm: s(d.focus?.paradigm), practice: s(d.focus?.practice), instruments: s(d.focus?.instruments) };
  spec.appearance = s(d.appearance);
  spec.biography = looks(spec.appearance) + toHtml(d.biography); spec.notes = toHtml(d.storyteller_notes);
  if (kind === "mage") {
    spec.technocratic = isTechnocratic(spec.affiliation) || form.type === "technocrat";
    for (const k of MTA.spheres) spec.spheres[k] = Number(d.spheres?.[k]) || 0;
    spec.arete = Number(d.arete) || 1;
    spec.affinity = d.affinity !== "none" ? d.affinity : "";
    spec.quintessence = Number(d.quintessence) || avatarRating(spec);
    const known = new Map();
    for (const r of roteHits) if (r?.name && !known.has(r.name.toLowerCase())) known.set(r.name.toLowerCase(), r);
    spec.rotes = (d.rotes ?? []).map(r => {
      const hit = known.get(s(r.name).toLowerCase());
      return hit ? { name: hit.name, uuid: hit.uuid, spheres: { ...hit.spheres }, style: hit.style ?? "coincidental" }
        : { name: s(r.name), spheres: r.spheres, style: r.style, description: s(r.description), successes: s(r.successes), instruments: s(r.instruments), invented: true };
    });
  }
  if (kind === "sorcerer") {
    const ab = new Map((lists.paths ?? []).map(p => [p.name.toLowerCase(), p.ability]));
    spec.paths = (d.paths ?? []).map(p => ({ name: s(p.name), value: Number(p.value) || 1, detail: s(p.detail), ability: ab.get(s(p.name).toLowerCase()) ?? "" })).filter(p => p.name);
    spec.phenomena = (d.phenomena ?? []).map(p => ({ name: s(p.name), value: Number(p.value) || 1, detail: s(p.detail) })).filter(p => p.name);
    const lv = new Map((lists.rituals ?? []).map(r => [r.name.toLowerCase(), r]));
    spec.rituals = (d.rituals ?? []).map(r => { const k = lv.get(s(r.name).toLowerCase()); return { name: s(r.name), path: k?.path ?? s(r.path), level: k?.level ?? (Number(r.level) || 1) }; }).filter(r => r.name);
    spec.casting = { attribute: d.casting_attribute || "intelligence", affinity: s(d.affinity_path) };
    spec.quintessence = 0;
  }
  return spec;
}

/**
 * Keep affiliation and sect straight: a generic word ("Disparate") with a faction in the sect slot becomes that faction,
 * and a known sect fills in its own affiliation.
 */
function fixAffiliation(spec, lists) {
  const lc = x => String(x ?? "").toLowerCase();
  const affs = new Map((lists.affiliations ?? []).map(a => [lc(a.name), a.name]));
  const sects = new Map((lists.sects ?? []).map(x => [lc(x.name), x]));
  if (!affs.size) return;
  if (!affs.has(lc(spec.affiliation)) && affs.has(lc(spec.sect))) { spec.affiliation = affs.get(lc(spec.sect)); spec.sect = ""; }
  const sect = sects.get(lc(spec.sect));
  if (sect?.affiliation && !affs.has(lc(spec.affiliation))) spec.affiliation = sect.affiliation;
}

/** Rotes the character can't cast (Spheres above their ratings) are dropped after repair. */
export function pruneRotes(spec) {
  const before = spec.rotes.length;
  spec.rotes = spec.rotes.filter(r => MTA.spheres.every(k => (r.spheres?.[k] ?? 0) <= (spec.spheres[k] ?? 0)));
  return before - spec.rotes.length;
}

const looks = a => a ? `<p><b>${t("MTA20.Generator.Appearance")}</b> ${foundry.utils.escapeHTML(a)}</p>` : "";

function toHtml(t) {
  const txt = String(t ?? "").trim();
  if (!txt) return "";
  return txt.split(/\n{2,}/).map(p => `<p>${foundry.utils.escapeHTML(p.trim())}</p>`).join("");
}
