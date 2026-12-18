import { MTA } from "../config.mjs";
import { AFFINITY, TECHNOCRACY, blankSpec, analyze, repair, randomSpec, avatarRating } from "../rules/creation.mjs";
import { createActorFromSpec, listItems } from "../rules/spec-actor.mjs";
import { generateStructured, aiReady, usageInfo, aiConfig, AiError } from "../ai/providers.mjs";
import { AiProgress } from "./progress.mjs";
import { SHARED_RULES, GENERATE_INSTRUCTIONS, generateSchema } from "../ai/knowledge.mjs";
import { roteIndex, libraryPassages, formatPassages } from "../ai/retrieval.mjs";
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
        arete: s.arete, willpower: s.willpower, quintessence: s.quintessence, paths: s.paths.map(p => `${p.name} ${p.value}${p.detail ? ` (${p.detail})` : ""}`).join("; "),
        merits: s.merits.map(m => `${m.name} (${m.value})`).join(", "), flaws: s.flaws.map(m => `${m.name} (${m.value})`).join(", "),
        rotes: s.rotes.map(x => x.name + (x.uuid ? "" : " (new)")).join(", "),
        bgList: s.backgrounds.map(b => ({ name: `${b.name} ${b.value}`, detail: b.detail })),
        mfList: [...s.merits.map(m => ({ name: `${m.name} (Merit, ${m.value})`, detail: m.detail })), ...s.flaws.map(f => ({ name: `${f.name} (Flaw, ${f.value})`, detail: f.detail }))],
        gearList: s.gear.map(g => ({ name: g.type ? `${g.name} (${g.type})` : g.name, detail: g.detail })),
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
      const { spec, fixes, res } = await aiCharacter({ type: this.inputs.type, affiliation: this.inputs.affiliation, description: desc, signal: P.signal, onStep: t => P.set(t) });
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

const KIND_OF = { technocrat: "mage", mage: "mage", sleeper: "sleeper", sorcerer: "sorcerer", spirit: "spirit" };
const TYPE_LINE = { mage: "a Tradition or Disparate mage (M20 mage template)", technocrat: "a Technocratic Union agent (M20 mage template, Technocrat; use Enlightenment and Technocratic Sphere names in text)", sleeper: "a Sleeper using the Sleeper template", sorcerer: "a hedge sorcerer or psychic using the Sorcerer template", spirit: "a spirit (use the spirit fields)" };

/**
 * Generate a rules-checked character spec with the AI. Shared by the Character Generator and the Tarot.
 * type: mage, technocrat, sleeper, sorcerer or spirit. Returns { spec, fixes, res } (res carries usage and cost).
 */
export async function aiCharacter({ type = "mage", affiliation = "", description, signal = null, onStep = () => {} }) {
  const kind = KIND_OF[type] ?? "mage";
  onStep("Gathering compendium lists…");
  const lists = await gatherLists();
  const listsBlock = listsText(lists, kind);
  onStep("Searching rotes…");
  const roteHits = kind === "mage" ? (await roteIndex()).search(description, 12) : [];
  onStep("Searching your PDF library…");
  const lib = await characterPassages({ type, kind, affiliation, description, lists });
  const context = [
    roteHits.length ? `<rote_candidates>\n${roteHits.map(r => `- ${r.name} [${Object.entries(r.spheres).filter(([, v]) => v).map(([k, v]) => `${k} ${v}`).join(", ")}; ${r.style}]: ${r.summary.slice(0, 160)}`).join("\n")}\n</rote_candidates>` : "",
    lib
  ].filter(Boolean).join("\n\n");
  const prompt = `Create ${TYPE_LINE[type] ?? TYPE_LINE.mage}.${affiliation ? ` Affiliation: ${affiliation}.` : ""}\n\nDescription from the Storyteller:\n${description}`;
  onStep(`Waiting for ${aiConfig().model}… a full character often takes one to three minutes.`);
  const res = await generateStructured({ system: [SHARED_RULES, GENERATE_INSTRUCTIONS, listsBlock], context, prompt, schema: generateSchema(namesOf(lists, kind)), name: "character", maxTokens: 16000, signal });
  onStep("Checking the rules…");
  const raw = aiToSpec(res.data, kind, { type, affiliation }, [...roteHits, ...lists.rotes], lists);
  const { spec, fixes } = repair(raw);
  const dropped = pruneRotes(spec);
  if (dropped) fixes.push(`Removed ${dropped} rote(s) needing Spheres above the character's ratings.`);
  return { spec, fixes, res };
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
  const types = ["background", "merit", "flaw", "weapon", "armor", "wonder", "archetype", "essence", "affiliation", "sect", "rote", "power", "concept", "paradigm", "practice", "instrument"];
  const got = Object.fromEntries(await Promise.all(types.map(async t => [t, await listItems(t)])));
  return {
    backgrounds: got.background, merits: got.merit, flaws: got.flaw, weapons: got.weapon, armor: got.armor, wonders: got.wonder,
    archetypes: got.archetype, essences: got.essence, concepts: got.concept, paradigms: got.paradigm, practices: got.practice, instruments: got.instrument, affiliations: got.affiliation, sects: got.sect, rotes: got.rote,
    paths: got.power.filter(p => p.kind === "path" || p.kind === "numina"), charms: got.power.filter(p => p.kind === "charm")
  };
}

/** Names for the schema's enums, limited to what this kind of character uses. */
export function namesOf(lists, kind) {
  const n = l => l.map(x => x.name);
  const out = { archetypes: n(lists.archetypes), essences: n(lists.essences), backgrounds: n(lists.backgrounds), merits: n(lists.merits), flaws: n(lists.flaws),
    weapons: n(lists.weapons), armor: n(lists.armor), wonders: n(lists.wonders) };
  if (kind === "sorcerer") out.paths = n(lists.paths);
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
  if (kind === "sorcerer") parts.push(`Paths and Numina: ${L.paths.map(p => `${p.name} (${p.kind === "numina" ? "Numina" : "Path"})`).sort().join("; ") || "(none installed)"}`);
  if (kind === "spirit") parts.push(`Spirit Charms: ${names(L.charms)}`);
  return parts.join("\n");
}

/** Map the model's JSON onto a creation spec. */
export function aiToSpec(d, kind, form, roteHits, lists = {}) {
  const spec = blankSpec(kind);
  const s = (v) => String(v ?? "").trim();
  Object.assign(spec, { name: s(d.name), concept: s(d.concept), nature: s(d.nature), demeanor: s(d.demeanor), essence: s(d.essence), affiliation: s(form.affiliation || d.affiliation), sect: s(d.sect) });
  fixAffiliation(spec, lists);
  if (kind === "spirit") {
    const sp = d.spirit ?? {};
    spec.spirit = { willpower: sp.willpower, rage: sp.rage, gnosis: sp.gnosis, essence: sp.essence || (sp.willpower + sp.rage + sp.gnosis),
      charms: (sp.charms ?? []).map(c => ({ name: s(c.name), description: s(c.description), type: "power" })) };
    spec.biography = toHtml(d.biography); spec.notes = toHtml(d.storyteller_notes);
    return spec;
  }
  for (const k of Object.keys(spec.attributes)) spec.attributes[k] = Number(d.attributes?.[k]) || 1;
  for (const a of d.abilities ?? []) if (a.key in spec.abilities) { spec.abilities[a.key] = Number(a.value) || 0; if (a.specialty) spec.specs[a.key] = s(a.specialty); }
  spec.secondary = (d.secondary ?? []).map(x => ({ name: s(x.name), group: x.group, value: Number(x.value) || 0, spec: s(x.specialty) })).filter(x => x.value > 0);
  spec.backgrounds = (d.backgrounds ?? []).map(b => ({ name: s(b.name), value: Number(b.value) || 0, detail: s(b.detail) })).filter(b => b.value > 0);
  spec.merits = (d.merits ?? []).map(b => ({ name: s(b.name), value: Number(b.value) || 1, detail: s(b.detail) }));
  spec.flaws = (d.flaws ?? []).map(b => ({ name: s(b.name), value: Number(b.value) || 1, detail: s(b.detail) }));
  spec.willpower = Number(d.willpower) || 0;
  const gear = (list, type) => (list ?? []).map(g => ({ name: s(g.name), detail: s(g.detail), type })).filter(g => g.name);
  spec.gear = [...gear(d.weapons, "weapon"), ...gear(d.armor, "armor"), ...gear(d.wonders, "wonder"), ...gear(d.other_gear, null).map(g => ({ ...g, type: undefined }))];
  spec.focus = { paradigm: s(d.focus?.paradigm), practice: s(d.focus?.practice), instruments: s(d.focus?.instruments) };
  spec.biography = toHtml(d.biography); spec.notes = toHtml(d.storyteller_notes);
  if (kind === "mage") {
    spec.technocratic = TECHNOCRACY.includes(spec.affiliation) || form.type === "technocrat";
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
  if (kind === "sorcerer") spec.paths = (d.paths ?? []).map(p => ({ name: s(p.name), value: Number(p.value) || 1, detail: s(p.detail) })).filter(p => p.name);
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

function toHtml(t) {
  const txt = String(t ?? "").trim();
  if (!txt) return "";
  return txt.split(/\n{2,}/).map(p => `<p>${foundry.utils.escapeHTML(p.trim())}</p>`).join("");
}
