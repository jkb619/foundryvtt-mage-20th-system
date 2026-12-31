/**
 * The whole-chantry generator's rules and tables (no Foundry needed): a cabal, the place they share and who opposes them.
 *
 * Rules, all from M20 and already in rules/chantry.mjs:
 *  - A Chantry's points come from its members' pooled Backgrounds: each dot of a member's Chantry Background is one pool
 *    point (p. 309: "One pool point or membership in a tiny Squat" …). Each member keeps a point or two in Avatar (p. 301).
 *  - The place's size follows the points in its structure (TIERS, p. 309). Where the members' dots don't reach the size
 *    asked for, the rest is the Storyteller's grant (a log "award": the place as the chronicle finds it).
 *  - Backgrounds tied to the Chantry cost a pooled point per dot (p. 309, ADDABLE). The story-only ones (p. 336) are paid
 *    by a Storyteller award of their own, never from the members' pool.
 *  - Technocrats can't pool toward a Chantry (p. 301): the Union assigns them a Construct (p. 308). They get Construct
 *    dots on their sheets and a description, and no Chantry item.
 * The tables are original wording: names here, everything else in lang/en.json (MTA20.ChantryGen.Table).
 */
import * as CH from "./chantry.mjs";

const n = v => Math.trunc(Number(v) || 0);
export const MEMBERS = { min: 1, max: 6 };
export const ENEMIES = { min: 0, max: 3 };
export const MIXES = ["tradition", "mixed", "orphans", "technocrats"];
export const OPPOSITION = ["technocracy", "nephandi", "marauder", "rival", "nightfolk"];

/** Base features: those with a Background (costed, a point per dot) and those that are only described. */
export const FEATURES = [
  { key: "library", bg: "Library" }, { key: "node", bg: "Node" }, { key: "allies", bg: "Allies" }, { key: "retainers", bg: "Retainers" },
  { key: "spies", bg: "Spies" }, { key: "influence", bg: "Influence" }, { key: "backup", bg: "Backup" }, { key: "cult", bg: "Cult" },
  { key: "resources", bg: "Resources" }, { key: "wonder", bg: "Wonder" }, { key: "arcane", bg: "Arcane" }, { key: "familiar", bg: "Familiar" },
  { key: "mentor", bg: "Mentor" }, { key: "patron", bg: "Patron" },
  { key: "wards", bg: null }, { key: "hidden", bg: null }, { key: "lookout", bg: null }
];
/** Sensible defaults: a small library and wards. */
export const DEFAULT_FEATURES = { library: 2, wards: 1 };

/**
 * Move a member's Background dots into Chantry (or Construct): the total stays the same, so the character's creation
 * budget is unchanged. Avatar keeps at least one dot (p. 301); `want` is how many dots to move (at most 5).
 * Returns { backgrounds, dots }.
 */
export function poolBackgrounds(backgrounds = [], want = 3, name = "Chantry") {
  const list = backgrounds.map(b => ({ ...b, value: n(b.value) }));
  const existing = list.find(b => b.name === name);
  let dots = existing ? existing.value : 0;
  const target = Math.max(0, Math.min(5, n(want)));
  // Take from the largest Backgrounds first (Avatar last, and never below 1).
  const donors = () => list.filter(b => b.name !== name && b.value > (b.name === "Avatar" ? 1 : 0))
    .sort((a, b) => (a.name === "Avatar") - (b.name === "Avatar") || b.value - a.value);
  while (dots < target) { const d = donors()[0]; if (!d) break; d.value--; dots++; }
  const out = list.filter(b => b.value > 0 && b.name !== name);
  if (dots > 0) out.push({ name, value: dots });
  return { backgrounds: out, dots };
}

/**
 * The Chantry's log, in order, for members' contributions, a size and features: every entry checked with the
 * Chantry rules (refusal) as the Storyteller would make it. Returns { entries, members, grant, storyGrant, built,
 * totals, problems }. entries are plain { kind, points, what, note, actor } (rules/chantry.mjs entry() fills the rest).
 *   contributions [{ actor, actorName, points }] · tier a TIERS key · features { Library: 2, Node: 1 } (Backgrounds only)
 */
export function planChantry({ contributions = [], tier = "squat", features = {} } = {}) {
  const T = CH.TIERS.find(x => x.key === tier) ?? CH.TIERS[0];
  const feats = Object.entries(features).map(([k, v]) => [CH.addable(k), Math.min(n(v), CH.maxFor(k, true))]).filter(([k, v]) => k && v > 0);
  const paid = feats.filter(([k]) => !CH.storyOnly(k)), story = feats.filter(([k]) => CH.storyOnly(k));
  const members = contributions.reduce((a, c) => a + Math.max(0, n(c.points)), 0);
  const need = T.min + paid.reduce((a, [, v]) => a + v, 0);
  const grant = Math.max(0, need - members);
  const plan = [
    ...contributions.filter(c => n(c.points) > 0).map(c => ({ kind: "award", points: n(c.points), actor: c.actor ?? "", actorName: c.actorName ?? "", note: "members" })),
    ...(grant ? [{ kind: "award", points: grant, note: "grant" }] : []),
    ...story.map(([k, v]) => ({ kind: "award", points: v, what: k, note: "story" })),
    ...(T.min ? [{ kind: "build", points: T.min }] : []),
    ...[...paid, ...story].map(([k, v]) => ({ kind: "raise", points: v, what: k }))
  ];
  const log = [], problems = [];
  for (const p of plan) {
    const r = CH.refusal(log, p.kind, { points: p.points, what: p.what, gm: true });
    if (r) { problems.push({ ...p, refusal: r.key }); continue; }
    log.push(CH.entry(p.kind, { ...p, status: "approved" }));
  }
  const totals = CH.totals(log);
  return { entries: plan, log, members, grant, storyGrant: story.reduce((a, [, v]) => a + v, 0), built: T.min, totals, problems };
}

/** Is a planned Chantry within the rules? (The pool not short, the size as asked, each Background at its rating.) */
export function planLegal(plan, tier, features = {}) {
  const T = plan.totals;
  if (plan.problems.length || T.free < 0) return false;
  if (T.tier.key !== (CH.TIERS.find(x => x.key === tier) ?? CH.TIERS[0]).key) return false;
  for (const [k, v] of Object.entries(features)) { const b = CH.addable(k); if (b && n(v) > 0 && (T.backgrounds[b] ?? 0) !== Math.min(n(v), CH.maxFor(b, true))) return false; }
  return true;
}

/* ---------------- tables (original wording) ---------------- */

export const NAMES = {
  modern: {
    first: ["Ada", "Basil", "Corinne", "Desmond", "Esperanza", "Felix", "Greta", "Hollis", "Imani", "Jonah", "Kestrel", "Lucien", "Marisol", "Nico", "Odette", "Pilar", "Quentin", "Rhea", "Soren", "Tamsin", "Ulric", "Vera", "Wendell", "Ximena", "Yusuf", "Zelda", "Amara", "Bram", "Cleo", "Dov"],
    last: ["Ashdown", "Bellweather", "Castellanos", "Drummond", "Eckhart", "Falconer", "Grieve", "Halloran", "Ishikawa", "Jessop", "Kowalczyk", "Larkspur", "Moreau", "Nakamura", "Oyelaran", "Pryce", "Quill", "Rasmussen", "Silvatti", "Thorne", "Underhill", "Vance", "Whitlock", "Yarrow", "Zamora"]
  },
  victorian: {
    first: ["Adelaide", "Bartholomew", "Cordelia", "Damaris", "Ezekiel", "Florence", "Gideon", "Honoria", "Ignatius", "Jemima", "Lavinia", "Montague", "Nell", "Octavia", "Percival", "Rosalind", "Silas", "Theodora", "Wilhelmina", "Augustus"],
    last: ["Abernathy", "Blackwood", "Carrow", "Dunmore", "Ellery", "Fairweather", "Greaves", "Hawthorne", "Inchbald", "Jarrow", "Kettering", "Lockhart", "Marchbanks", "Northcote", "Pembury", "Ravenscroft", "Stanhope", "Thackery", "Vane", "Winterbourne"]
  }
};

/** Night-Folk without the AI: original archetypes as creature data for the creature template (generator.mjs creatureToSpec).
 *  Their words (concept, attack, power, weakness) are in lang/en.json under MTA20.ChantryGen.NightFolk.<key>. */
export const NIGHT_FOLK = [
  { key: "blood", scale: "threat",
    attributes: { strength: 3, dexterity: 3, stamina: 3, charisma: 3, manipulation: 3, appearance: 2, perception: 3, intelligence: 2, wits: 3 },
    abilities: [{ key: "brawl", value: 3 }, { key: "stealth", value: 3 }, { key: "intimidation", value: 2 }, { key: "subterfuge", value: 3 }, { key: "alertness", value: 2 }],
    willpower: 5, extra_health: 0, soak: { lethal: true, aggravated: false, bonus: 1 },
    attacks: [{ attribute: "strength", ability: "brawl", adds_strength: true, damage_bonus: 1, damage_type: "aggravated", difficulty: 6 }],
    powers: [{ dice: 3, difficulty: 6 }] },
  { key: "beast", scale: "threat",
    attributes: { strength: 4, dexterity: 3, stamina: 4, charisma: 2, manipulation: 1, appearance: 2, perception: 3, intelligence: 2, wits: 3 },
    abilities: [{ key: "brawl", value: 4 }, { key: "athletics", value: 3 }, { key: "survival", value: 3 }, { key: "alertness", value: 3 }],
    willpower: 6, extra_health: 2, soak: { lethal: true, aggravated: false, bonus: 1 },
    attacks: [{ attribute: "strength", ability: "brawl", adds_strength: true, damage_bonus: 1, damage_type: "aggravated", difficulty: 6 }],
    powers: [{ dice: 0, difficulty: 6 }] },
  { key: "dead", scale: "threat",
    attributes: { strength: 1, dexterity: 2, stamina: 2, charisma: 2, manipulation: 3, appearance: 1, perception: 4, intelligence: 3, wits: 3 },
    abilities: [{ key: "intimidation", value: 3 }, { key: "awareness", value: 3 }, { key: "stealth", value: 4 }, { key: "occult", value: 2 }],
    willpower: 7, extra_health: 0, soak: { lethal: false, aggravated: false, bonus: 0 },
    attacks: [{ attribute: "dexterity", ability: "brawl", adds_strength: false, damage_bonus: 2, damage_type: "lethal", difficulty: 7 }],
    powers: [{ dice: 3, difficulty: 7 }] }
];

/** A random pick (rng: a function returning [0, 1)). */
export const pick = (list, rng = Math.random) => list[Math.floor(rng() * list.length)];
/** A name from the era's table. */
export const randomName = (era = "modern", rng = Math.random) => { const L = NAMES[era] ?? NAMES.modern; return `${pick(L.first, rng)} ${pick(L.last, rng)}`; };
