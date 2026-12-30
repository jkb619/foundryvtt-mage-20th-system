/** Turn a creation spec into an Actor, matching named items to compendium entries where possible. */
import { MTA } from "../config.mjs";
import { isVictorian, anachronism } from "../era.mjs";
import { t } from "../i18n.mjs";
import { libraryBooks, sourceAllowed, bookOfSource, CORE } from "./books.mjs";
/** 0 for the core book's entry, 1 for a supplement's: of two entries with one name ("Alchemy", "Alchemy (Prism of Focus)"), the core one wins. */
const coreFirst = e => (bookOfSource(e.source) === CORE ? 0 : 1);

const isVictorianPack = pack => pack.metadata.packageName === "mta-compendium" && pack.metadata.name.startsWith("vic-");
/** Item types whose lists are period-specific. */
const ERA_TYPES = new Set(["affiliation", "sect", "paradigm", "practice", "instrument", "weapon", "armor", "wonder", "gear"]);

const norm = s => String(s ?? "").toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z0-9]+/g, " ").trim();
let _index = null;

/** Lower is better: this system's packs, then the Mage compendium, then anything else (adventure modules last). */
function packRank(pack) {
  const pkg = pack.metadata.packageName;
  // The Victorian packs: first choice in a Victorian world, a last resort otherwise.
  if (isVictorianPack(pack)) return isVictorian() ? -1 : 3;
  if (pkg === game.system.id) return 0;
  if (pkg === "mta-compendium") return 1;
  return pack.metadata.packageType === "world" ? 2 : 3;
}

/**
 * Index Item compendia for this system: a list of {uuid, name, type, keys, rank}.
 * keys holds the normalised name plus each part of "A / B" names, so "Sanctum" finds "Sanctum / Laboratory".
 */
export async function itemIndex() {
  if (_index) return _index;
  const index = [];
  const packs = game.packs.filter(p => p.documentName === "Item" && (!p.metadata.system || p.metadata.system === game.system.id))
    .sort((a, b) => packRank(a) - packRank(b));
  for (const pack of packs) {
    const idx = await pack.getIndex({ fields: ["type", "system.spheres", "system.value", "system.cost", "system.kind", "system.style", "system.affiliation", "system.path", "system.level", "system.ability", "system.paths", "system.category", "system.affinity", "system.technocratic", "system.source"] });
    for (const e of idx) {
      const full = norm(e.name);
      const parts = e.name.includes("/") ? e.name.split("/").map(norm).filter(Boolean) : [];
      index.push({ uuid: e.uuid ?? `Compendium.${pack.collection}.Item.${e._id}`, name: e.name, type: e.type, kind: e.system?.kind, style: e.system?.style, affiliation: e.system?.affiliation,
        spheres: e.system?.spheres, path: e.system?.path, level: e.system?.level, ability: e.system?.ability, favoured: e.system?.paths, category: e.system?.category, affinityList: e.system?.affinity, technocratic: e.system?.technocratic,
        victorian: isVictorianPack(pack), source: e.system?.source ?? "",
        full, parts, rank: packRank(pack) });
    }
  }
  // Only keep it once Foundry has finished loading, so an early call can't leave an empty index for the session.
  if (game.ready) _index = index;
  return index;
}

/**
 * List compendium entries of one type (for AI prompts and choices), best pack first, one per name.
 * An entry whose name repeats a better one, or one part of it ("Sanctum (...)" after "Sanctum / Laboratory"), is left out.
 */
export async function listItems(type, { kind } = {}) {
  const seen = new Set();
  const out = [];
  // A supplement's entries are offered only with its PDF in the library (the core book's always).
  const books = await libraryBooks();
  const all = (await itemIndex()).filter(e => e.type === type && (!kind || e.kind === kind) && !anachronism(e.name) && sourceAllowed(e.source, books))
    .sort((a, b) => a.rank - b.rank || coreFirst(a) - coreFirst(b));
  // In a Victorian world, period lists (factions, focus, gear) come only from the Victorian packs when they're installed;
  // in a modern world the Victorian packs are left out.
  const victorianOnly = isVictorian() && ERA_TYPES.has(type) && all.some(e => e.victorian);
  for (const e of all) {
    if (victorianOnly ? !e.victorian : (!isVictorian() && e.victorian)) continue;
    if (seen.has(e.full)) continue;
    out.push(e);
    seen.add(e.full);
    for (const p of e.parts) seen.add(p);
  }
  return out;
}

/**
 * Best compendium match for a name: exact name, then one part of an "A / B" name, then a name it starts; better packs win ties.
 * Other modules' packs (adventures and the like) are used only when this system, the Mage compendium and the world have no match.
 */
export async function findItem(type, name) {
  const n = norm(name);
  if (!n) return null;
  const types = type === "gear" ? ["gear", "weapon", "armor", "wonder"] : [type];
  const pool = (await itemIndex()).filter(e => types.includes(e.type));
  const score = e => e.full === n ? 0 : e.parts.includes(n) ? 1 : (e.full.startsWith(n + " ") || n.startsWith(e.full + " ")) ? 2 : 9;
  let best = null, bestScore = 9;
  for (const e of pool) {
    const sc = (e.rank >= 3 ? 100 : 0) + score(e) * 10 + e.rank + coreFirst(e) / 2;
    if (score(e) < 9 && (best === null || sc < bestScore)) { best = e; bestScore = sc; }
  }
  return best;
}

async function itemData(entry, fallback) {
  const uuid = entry.uuid ?? (await findItem(entry.type ?? fallback.type, entry.name))?.uuid;
  if (uuid) {
    const doc = await fromUuid(uuid);
    if (doc) {
      const data = doc.toObject();
      delete data._id; delete data.folder; delete data.sort;
      data._stats = { compendiumSource: uuid };
      return data;
    }
  }
  return { name: entry.name, type: fallback.type, system: fallback.system ?? {} };
}

export async function specToActorData(spec) {
  if (spec.kind === "spirit") {
    const s = spec.spirit;
    return {
      name: spec.name || t("MTA20.SpecActor.NewSpirit"), type: "spirit",
      system: {
        identity: { concept: spec.concept, affiliation: spec.affiliation, sect: spec.sect },
        willpower: { value: s.willpower, max: s.willpower }, rage: { value: s.rage, max: s.rage }, gnosis: { value: s.gnosis, max: s.gnosis },
        essence: { value: s.essence, max: s.essence }, biography: spec.biography, notes: spec.notes
      },
      items: await Promise.all((s.charms ?? []).map(async c => {
        const d = await itemData(c, { type: "power", system: { kind: "charm", description: c.description ? `<p>${foundry.utils.escapeHTML(c.description)}</p>` : "" } });
        if (d._stats && c.description) d.system.detail = c.description;
        return d;
      }))
    };
  }
  if (spec.kind === "creature") return creatureActorData(spec);
  const isMage = spec.kind === "mage";
  const isSorc = spec.kind === "sorcerer";
  const system = {
    identity: { concept: spec.concept, nature: spec.nature, demeanor: spec.demeanor, essence: spec.essence, affiliation: spec.affiliation, sect: spec.sect },
    attributes: Object.fromEntries(Object.entries(spec.attributes).map(([k, v]) => [k, { value: v, spec: spec.specs?.[k] ?? "" }])),
    abilities: Object.fromEntries(Object.entries(spec.abilities).map(([k, v]) => [k, { value: v, spec: spec.specs?.[k] ?? "" }])),
    willpower: { value: spec.willpower, max: spec.willpower },
    biography: spec.biography, notes: spec.notes
  };
  if (isMage) Object.assign(system, {
    arete: spec.arete, technocratic: !!spec.technocratic,
    spheres: Object.fromEntries(MTA.spheres.map(k => [k, { value: spec.spheres[k] ?? 0, spec: spec.specs?.[`sphere.${k}`] ?? "" }])),
    wheel: { quintessence: spec.quintessence, paradox: 0, permanent: 0 }, focus: spec.focus
  });
  if (isSorc) Object.assign(system, {
    style: spec.style || "hedge", quintessence: spec.quintessence ?? 0,
    casting: { attribute: spec.casting?.attribute || "intelligence", affinity: spec.casting?.affinity || spec.paths?.[0]?.name || "" }
  });
  const items = [];
  for (const s of spec.secondary) items.push({ name: s.name, type: "ability", system: { group: s.group, value: s.value, spec: s.spec ?? "" } });
  const withDetail = (d, e) => { if (e.detail) d.system.detail = e.detail; return d; };
  for (const b of spec.backgrounds) { const d = await itemData(b, { type: "background", system: { max: 5 } }); d.system.value = b.value; items.push(withDetail(d, b)); }
  for (const m of spec.merits) { const d = await itemData(m, { type: "merit" }); d.system.value = m.value; items.push(withDetail(d, m)); }
  for (const f of spec.flaws) { const d = await itemData(f, { type: "flaw" }); d.system.value = f.value; items.push(withDetail(d, f)); }
  if (isSorc) {
    // Sorcerers: real Path, Psychic Phenomenon and Ritual items (a name the builder typed may be either kind of Numina).
    for (const p of spec.paths ?? []) {
      const isPhen = !(await findItem("path", p.name)) && !!(await findItem("phenomenon", p.name));
      const d = await itemData({ ...p, type: isPhen ? "phenomenon" : "path" }, { type: isPhen ? "phenomenon" : "path", system: isPhen ? {} : { ability: p.ability || "occult" } });
      d.system.value = p.value; if (p.ability && !isPhen) d.system.ability = p.ability;
      if (!isPhen) d.system.affinity = d.name === system.casting.affinity;
      items.push(withDetail(d, p));
    }
    for (const p of spec.phenomena ?? []) { const d = await itemData({ ...p, type: "phenomenon" }, { type: "phenomenon" }); d.system.value = p.value; items.push(withDetail(d, p)); }
    for (const r of spec.rituals ?? []) {
      const d = await itemData({ ...r, type: "ritual" }, { type: "ritual", system: { path: r.path, level: r.level, boost: "unique", successes: 1, effect: r.effect ?? "" } });
      if (!d._stats) d.system.description = `<p>${foundry.utils.escapeHTML(r.effect ?? "")}</p><p class="mta-ref"><em>${t("MTA20.SpecActor.RitualNote")}</em></p>`;
      items.push(d);
    }
  } else for (const p of spec.paths ?? []) {
    const d = await itemData(p, { type: "power", system: { kind: "path", pool: "Path rating" } });
    d.system.value = p.value; items.push(withDetail(d, p));
  }
  for (const r of spec.rotes ?? []) {
    const d = await itemData(r, { type: "rote", system: { spheres: { ...Object.fromEntries(MTA.spheres.map(k => [k, 0])), ...(r.spheres ?? {}) }, style: r.style ?? "coincidental" } });
    if (!d._stats) {
      // A rote that isn't in any compendium (for example invented by the Character Generator): fill it out and say where it came from.
      const esc = foundry.utils.escapeHTML;
      d.system.description = (r.description ? `<p>${esc(r.description)}</p>` : "") +
        `<p class="mta-ref"><em>${r.invented ? t("MTA20.SpecActor.RoteNoteInvented", { name: spec.name ? esc(spec.name) : t("MTA20.SpecActor.ThisCharacter") }) : t("MTA20.SpecActor.RoteNoteCustom")}</em></p>`;
      d.system.successes = r.successes ?? "";
      d.system.instruments = r.instruments || spec.focus?.instruments || "";
      d.system.practice = spec.focus?.practice ?? "";
      d.system.faction = spec.affiliation ?? "";
    }
    items.push(d);
  }
  for (const g of spec.gear ?? []) {
    const d = await itemData(g, { type: g.type ?? "gear", system: { quantity: 1 } });
    // Weapons and armor from the generator start equipped; compendium items keep their rules text and get the character's note as details.
    if (["weapon", "armor"].includes(d.type) && g.equipped !== false) d.system.equipped = true;
    if (g.detail) d.system.detail = g.detail;
    items.push(d);
  }
  return { name: spec.name || t("MTA20.SpecActor.NewCharacter"), type: isMage ? "mage" : isSorc ? "sorcerer" : "mortal", system, items };
}

/** A generated creature: the "creature" actor type, natural attacks as weapons, powers as rollable Power items. */
async function creatureActorData(spec) {
  const c = spec.creature;
  const esc = foundry.utils.escapeHTML;
  const items = [];
  const withDetail = (d, e) => { if (e.detail) d.system.detail = e.detail; return d; };
  for (const m of spec.merits ?? []) { const d = await itemData(m, { type: "merit" }); d.system.value = m.value; items.push(withDetail(d, m)); }
  for (const f of spec.flaws ?? []) { const d = await itemData(f, { type: "flaw" }); d.system.value = f.value; items.push(withDetail(d, f)); }
  for (const a of c.attacks) items.push({ name: a.name, type: "weapon", system: {
    kind: a.ability === "firearms" ? "ranged" : a.ability === "brawl" ? "brawl" : "melee", attribute: a.attribute, ability: a.ability, difficulty: a.difficulty,
    damage: { base: a.bonus, strength: a.strength, type: a.type }, equipped: true, detail: a.detail, description: a.detail ? `<p>${esc(a.detail)}</p>` : "" } });
  for (const p of c.powers) items.push({ name: p.name, type: "power", system: {
    kind: "power", value: p.dice, difficulty: p.difficulty, cost: p.cost, pool: `${p.dice} dice`, description: p.description ? `<p>${esc(p.description)}</p>` : "" } });
  return {
    name: spec.name || t("MTA20.SpecActor.NewCreature"), type: "creature",
    system: {
      identity: { concept: spec.concept, affiliation: spec.affiliation },
      attributes: Object.fromEntries(Object.entries(spec.attributes).map(([k, v]) => [k, { value: v, spec: "" }])),
      abilities: Object.fromEntries(Object.entries(spec.abilities).map(([k, v]) => [k, { value: v, spec: spec.specs?.[k] ?? "" }])),
      willpower: { value: spec.willpower, max: spec.willpower },
      health: { extra: c.extraHealth },
      soak: { lethal: c.soak.lethal || c.soak.aggravated, aggravated: c.soak.aggravated, bonus: c.soak.bonus },
      scale: c.scale,
      weaknesses: c.weaknesses.map(w => `${w.name}: ${w.effect}`).join("\n"),
      biography: spec.biography, notes: spec.notes
    },
    items
  };
}

/**
 * Fill a random sorcerer from the compendium: real Path names' usual Abilities, its free rituals (one per Path dot,
 * climbing the level ladder), and a society that favours its Paths or phenomena.
 */
export async function fillSorcerer(spec) {
  if (spec.kind !== "sorcerer") return spec;
  const idx = await itemIndex();
  const pick = a => a[Math.floor(Math.random() * a.length)];
  for (const p of spec.paths) {
    const e = idx.find(x => x.type === "path" && x.name.toLowerCase() === p.name.toLowerCase());
    if (e?.ability && !p.ability) p.ability = e.ability;
  }
  if (!spec.rituals?.length) {
    // One free ritual per Path dot, each no higher than its Path; the level ladder counts all of the character's
    // rituals (a level 3 needs a level 1 and a level 2 first, from any Path).
    spec.rituals = [];
    const rating = n => spec.paths.find(p => p.name.toLowerCase() === String(n ?? "").toLowerCase())?.value ?? 0;
    const pool = idx.filter(x => x.type === "ritual" && rating(x.path) >= (x.level ?? 1) && !/^store spell/i.test(x.name));
    const free = spec.paths.reduce((t, p) => t + p.value, 0);
    while (spec.rituals.length < free) {
      const have = new Set(spec.rituals.map(r => r.level));
      const ok = pool.filter(x => !spec.rituals.some(r => r.name === x.name) && Array.from({ length: (x.level ?? 1) - 1 }, (_, i) => i + 1).every(l => have.has(l)));
      if (!ok.length) break;
      // Climb: prefer the lowest level the character doesn't have yet, then any.
      const missing = ok.filter(x => !have.has(x.level ?? 1)).sort((a, b) => (a.level ?? 1) - (b.level ?? 1));
      const r = missing.length ? pick(missing.filter(x => x.level === missing[0].level)) : pick(ok);
      spec.rituals.push({ name: r.name, path: spec.paths.find(p => p.name.toLowerCase() === r.path.toLowerCase()).name, level: r.level ?? 1 });
    }
  }
  if (!spec.affiliation) {
    const names = [...spec.paths, ...(spec.phenomena ?? [])].map(p => p.name.toLowerCase());
    const socs = idx.filter(x => x.type === "society");
    const fits = [];
    for (const s of socs) {
      const doc = await fromUuid(s.uuid);
      const fav = [...(doc?.system.paths ?? []), ...(doc?.system.phenomena ?? [])].map(n => n.toLowerCase());
      if (!doc?.system.antagonist && names.some(n => fav.includes(n))) fits.push(doc.name);
    }
    spec.affiliation = fits.length ? pick(fits) : (spec.phenomena?.length ? "Lone Practitioners" : "");
  }
  return spec;
}

export async function createActorFromSpec(spec, { render = true, voice = false } = {}) {
  const data = await specToActorData(spec);
  const actor = await Actor.implementation.create(data);
  if (render) actor?.sheet.render(true);
  // A voice to go with them, only when the creating window's "Give them a voice" was ticked (paid AI only when asked;
  // Configure AI Assistant → Voice → "Characters the AI creates" says pick or design), in the background.
  if (actor && voice && game.user.isGM) import("../apps/npc-voice.mjs").then(m => m.autoVoice(actor))
    .catch(err => console.warn(`mta20 | voice for ${actor.name}`, err));
  return actor;
}
