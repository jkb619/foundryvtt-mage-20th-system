/**
 * Character creation rules (M20 pp. 250-257) with a validator and a deterministic repair pass.
 * Shared by the Character Builder, the Character Generator and the random generator.
 *
 * A "spec" is a plain object describing a character before it becomes an Actor:
 * { kind, name, concept, nature, demeanor, essence, affiliation, sect, technocratic, affinity,
 *   attributes{9}, abilities{key:n}, specs{key:text}, secondary[{name,group,value}],
 *   backgrounds[{name,value,uuid?}], merits[{name,value,uuid?}], flaws[{name,value,uuid?}],
 *   spheres{9}, arete, willpower, quintessence, paths[{name,value}], rotes[{name,spheres,uuid?,description?}],
 *   gear[{name,uuid?}], focus{paradigm,practice,instruments}, biography, notes,
 *   spirit{willpower,rage,gnosis,essence,charms[{name,description}]} }
 */
import { MTA } from "../config.mjs";
import { anachronism } from "../era.mjs";

export const COSTS = { attribute: 5, ability: 2, background: 1, sphere: 7, arete: 4, willpower: 1, quintessence: 0.25, path: 7, ritual: 3 };

/** Creation templates. "mage" is M20 RAW; the other two are labelled Storyteller options in the UI. */
export const TEMPLATES = {
  mage: { label: "Mage (M20)", attr: [7, 5, 3], abil: [13, 9, 5], abilCap: 3, backgrounds: 7, spheres: 6, arete: 1, areteMax: 3,
    willpower: 5, freebies: 15, flawMax: 7, ref: "M20 pp. 250-257" },
  sleeper: { label: "Sleeper (WoD 20th mortal template, Storyteller option)", attr: [6, 4, 3], abil: [11, 7, 4], abilCap: 3,
    backgrounds: 5, spheres: 0, arete: 0, areteMax: 0, willpower: 3, freebies: 21, flawMax: 7, ref: "Storyteller option based on the 20th-anniversary mortal rules" },
  sorcerer: { label: "Sorcerer or psychic (M20 Sorcerer)", attr: [6, 4, 3], abil: [11, 7, 4], abilCap: 3, backgrounds: 5,
    spheres: 0, arete: 0, areteMax: 0, willpower: 5, freebies: 21, flawMax: 7, paths: 5, ref: "M20 Sorcerer pp. 103-106" }
};

/** Affinity Spheres by affiliation (M20 pp. 249-250). */
export const AFFINITY = {
  "Akashayana": ["mind", "life"], "Celestial Chorus": ["prime", "forces", "spirit"], "Cult of Ecstasy": ["time", "life", "mind"],
  "Dreamspeakers": ["spirit", "forces", "life", "matter"], "Euthanatos": ["entropy", "life", "spirit"], "Order of Hermes": ["forces"],
  "Society of Ether": ["matter", "forces", "prime"], "Verbenae": ["life", "forces"], "Virtual Adepts": ["correspondence", "forces"],
  "Iteration X": ["forces", "matter", "time"], "New World Order": ["mind", "correspondence"], "Progenitors": ["life", "prime"],
  "Syndicate": ["entropy", "mind", "prime"], "Void Engineers": ["spirit", "correspondence", "forces"],
  "Hollow Ones": null, "Orphans": null, "Disparate / Other": null
};
export const TECHNOCRACY = ["Iteration X", "New World Order", "Progenitors", "Syndicate", "Void Engineers"];

export const BACKGROUND_NAMES = ["Allies", "Alternate Identity", "Arcane", "Avatar", "Backup", "Blessing", "Certification", "Chantry", "Contacts",
  "Cult", "Demesne", "Destiny", "Dream", "Enhancement", "Fame", "Familiar", "Influence", "Library", "Mentor", "Node", "Past Lives", "Patron",
  "Rank", "Requisitions", "Resources", "Retainers", "Sanctum", "Secret Weapons", "Spies", "Status", "Totem", "Wonder"];

export const ATTR_GROUPS = MTA.attributes;
export const ABIL_GROUPS = MTA.abilities;
const ALL_ATTRS = Object.values(ATTR_GROUPS).flat();
const ALL_ABILS = Object.values(ABIL_GROUPS).flat();
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(n) || 0)));
const sum = a => a.reduce((t, x) => t + x, 0);
const PERMS = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];

export function blankSpec(kind = "mage") {
  return {
    kind, name: "", concept: "", nature: "", demeanor: "", essence: "", affiliation: "", sect: "", technocratic: false, affinity: "",
    attributes: Object.fromEntries(ALL_ATTRS.map(k => [k, 1])), abilities: Object.fromEntries(ALL_ABILS.map(k => [k, 0])), specs: {},
    secondary: [], backgrounds: [], merits: [], flaws: [], spheres: Object.fromEntries(MTA.spheres.map(k => [k, 0])),
    arete: kind === "mage" ? 1 : 0, willpower: TEMPLATES[kind]?.willpower ?? 5, quintessence: 0, paths: [], rotes: [], gear: [],
    // Sorcerers (M20 Sorcerer): Paths [{name,value,ability?,detail}], phenomena [{name,value,detail}], rituals [{name,path,level,effect?}].
    phenomena: [], rituals: [], style: "hedge", casting: { attribute: "intelligence", affinity: "" },
    focus: { paradigm: "", practice: "", instruments: "" }, biography: "", notes: "",
    spirit: { willpower: 4, rage: 3, gnosis: 4, essence: 11, charms: [] }
  };
}

export function templateFor(spec) { return TEMPLATES[spec.kind] ?? TEMPLATES.mage; }
export function affinityOptions(spec) {
  // An affiliation dropped from a compendium carries its own affinity list.
  if (Array.isArray(spec.affinityList)) return spec.affinityList.length ? spec.affinityList : MTA.spheres;
  const list = AFFINITY[spec.affiliation];
  return list ?? MTA.spheres;
}
export function avatarRating(spec) {
  return spec.backgrounds.find(b => /^(avatar|genius)\b/i.test(b.name))?.value ?? 0;
}

/** Best assignment of priority pools to three groups: minimises dots that must be bought with freebies. */
function bestPriority(spent, pools) {
  let best = null;
  for (const p of PERMS) {
    const alloc = p.map(i => pools[i]);
    const over = spent.map((s, g) => Math.max(0, s - alloc[g]));
    const unused = spent.map((s, g) => Math.max(0, alloc[g] - s));
    const score = sum(over) * 100 + sum(unused);
    if (!best || score < best.score) best = { alloc, over, unused, score };
  }
  return best;
}

/**
 * Validate a spec against the creation rules.
 * @returns {{ok, errors[], warnings[], freebies:{available, spent, remaining, lines[]}, priorities}}
 */
export function analyze(spec) {
  if (spec.kind === "spirit") return analyzeSpirit(spec);
  const T = templateFor(spec);
  const errors = [], warnings = [], lines = [];
  const add = (label, pts) => { if (pts) lines.push({ label, pts }); };

  // Attributes
  for (const k of ALL_ATTRS) if (spec.attributes[k] < 1 || spec.attributes[k] > 5) errors.push(`${MTA.attributeLabels[k]} must be 1-5 at creation.`);
  const groups = Object.keys(ATTR_GROUPS);
  const attrSpent = groups.map(g => sum(ATTR_GROUPS[g].map(k => spec.attributes[k] - 1)));
  const ap = bestPriority(attrSpent, T.attr);
  const attrOver = sum(ap.over);
  add(`Attributes beyond ${T.attr.join("/")} (${attrOver} dot${attrOver === 1 ? "" : "s"})`, attrOver * COSTS.attribute);
  ap.unused.forEach((u, g) => { if (u) warnings.push(`${u} unspent ${groups[g]} Attribute point${u > 1 ? "s" : ""}.`); });

  // Abilities (dots above the cap of 3 always come from freebies)
  const abilGroups = Object.keys(ABIL_GROUPS);
  const abilValue = (g) => [...ABIL_GROUPS[g].map(k => spec.abilities[k] ?? 0), ...spec.secondary.filter(s => s.group === g).map(s => s.value)];
  let capOver = 0;
  const abilSpent = abilGroups.map(g => sum(abilValue(g).map(v => { capOver += Math.max(0, v - T.abilCap); return Math.min(v, T.abilCap); })));
  for (const v of [...ALL_ABILS.map(k => spec.abilities[k] ?? 0), ...spec.secondary.map(s => s.value)]) if (v > 5) errors.push("No Ability may exceed 5 at creation.");
  const bp = bestPriority(abilSpent, T.abil);
  const abilOver = sum(bp.over) + capOver;
  add(`Abilities beyond ${T.abil.join("/")} or above ${T.abilCap} (${abilOver} dot${abilOver === 1 ? "" : "s"})`, abilOver * COSTS.ability);
  bp.unused.forEach((u, g) => { if (u) warnings.push(`${u} unspent ${MTA.abilityGroupLabels[abilGroups[g]]} point${u > 1 ? "s" : ""}.`); });

  // Backgrounds
  const bgTotal = sum(spec.backgrounds.map(b => b.value));
  add(`Backgrounds beyond ${T.backgrounds} (${Math.max(0, bgTotal - T.backgrounds)})`, Math.max(0, bgTotal - T.backgrounds) * COSTS.background);
  if (bgTotal < T.backgrounds) warnings.push(`${T.backgrounds - bgTotal} unspent Background point(s).`);
  for (const b of spec.backgrounds) {
    if (b.value < 0 || b.value > 10) errors.push(`${b.name}: Backgrounds run 0-10.`);
    else if (b.value > 5) warnings.push(`${b.name} ${b.value}: Background ratings above 5 need Storyteller approval (M20 p. 300).`);
  }

  // Mage Traits
  if (spec.kind === "mage") {
    const spheres = MTA.spheres.map(k => spec.spheres[k] ?? 0);
    const sTotal = sum(spheres);
    if (spec.arete < 1) errors.push("A mage starts with at least Arete 1.");
    if (spec.arete > T.areteMax) errors.push(`Arete cannot exceed ${T.areteMax} at creation (M20 p. 257).`);
    add(`Arete above 1 (${Math.max(0, spec.arete - 1)})`, Math.max(0, spec.arete - 1) * COSTS.arete);
    for (const k of MTA.spheres) if ((spec.spheres[k] ?? 0) > spec.arete) errors.push(`${MTA.sphereLabels[k]} ${spec.spheres[k]} is above Arete ${spec.arete}; no Sphere may exceed Arete.`);
    add(`Spheres beyond ${T.spheres} (${Math.max(0, sTotal - T.spheres)})`, Math.max(0, sTotal - T.spheres) * COSTS.sphere);
    if (sTotal < T.spheres) warnings.push(`${T.spheres - sTotal} unspent Sphere dot(s).`);
    const aff = affinityOptions(spec);
    if (!spec.affinity || !aff.includes(spec.affinity)) errors.push(`Choose an affinity Sphere${AFFINITY[spec.affiliation] ? ` (${spec.affiliation}: ${aff.map(k => MTA.sphereLabels[k]).join(", ")})` : ""}.`);
    else if ((spec.spheres[spec.affinity] ?? 0) < 1) errors.push(`The affinity Sphere (${MTA.sphereLabels[spec.affinity]}) must have at least one dot.`);
    const avatar = avatarRating(spec);
    const qExtra = Math.max(0, spec.quintessence - avatar);
    add(`Quintessence above Avatar ${avatar} (${qExtra})`, Math.ceil(qExtra * COSTS.quintessence));
    if (spec.quintessence > 20) errors.push("Quintessence cannot exceed 20.");
  }
  if (spec.kind === "sorcerer") {
    const phen = spec.phenomena ?? [], rits = spec.rituals ?? [];
    const pTotal = sum(spec.paths.map(p => p.value)) + sum(phen.map(p => p.value));
    add(`Numina beyond ${T.paths} (${Math.max(0, pTotal - T.paths)})`, Math.max(0, pTotal - T.paths) * COSTS.path);
    for (const p of [...spec.paths, ...phen]) if (p.value > 5) errors.push(`${p.name}: Numina run 1-5.`);
    if (pTotal < T.paths) warnings.push(`${T.paths - pTotal} unspent Numina dot(s).`);
    if (spec.paths.length && phen.length) warnings.push("Hedge magic and psychic phenomena together are learned with experience, not at creation (M20 Sorcerer p. 104).");
    for (const p of phen) if (p.value > Math.floor(spec.willpower / 2)) warnings.push(`${p.name} ${p.value} is above half Willpower (${Math.floor(spec.willpower / 2)}): only usable at that level.`);
    // Each Path dot gives one ritual of a level up to that Path's rating; a ritual needs one of each lower level first (p. 104).
    const free = sum(spec.paths.map(p => p.value));
    add(`Rituals beyond ${free} (${Math.max(0, rits.length - free)})`, Math.max(0, rits.length - free) * COSTS.ritual);
    if (rits.length < free) warnings.push(`${free - rits.length} free ritual(s) not chosen yet (one per Path dot).`);
    const rating = n => spec.paths.find(p => p.name.toLowerCase() === String(n ?? "").toLowerCase())?.value ?? 0;
    for (const r of rits) {
      if (!rating(r.path)) errors.push(`${r.name}: its Path (${r.path || "?"}) isn't on the character.`);
      else if (r.level > rating(r.path)) errors.push(`${r.name} is level ${r.level}, above ${r.path} ${rating(r.path)}.`);
      for (let l = 1; l < r.level; l++) if (!rits.some(x => x.level === l)) { warnings.push(`${r.name} (level ${r.level}) needs a level ${l} ritual first (p. 104).`); break; }
    }
  }

  // Willpower
  if (spec.willpower > 10) errors.push("Willpower cannot exceed 10.");
  if (spec.willpower < T.willpower) warnings.push(`Willpower starts at ${T.willpower}; ${spec.willpower} is below the base.`);
  add(`Willpower above ${T.willpower} (${Math.max(0, spec.willpower - T.willpower)})`, Math.max(0, spec.willpower - T.willpower) * COSTS.willpower);

  // Merits and Flaws
  const meritCost = sum(spec.merits.map(m => m.value));
  add("Merits", meritCost);
  const flawTotal = sum(spec.flaws.map(f => f.value));
  const flawBonus = Math.min(flawTotal, T.flawMax);
  if (flawTotal > T.flawMax) warnings.push(`Flaws total ${flawTotal}; only ${T.flawMax} points count as freebies (M20 p. 642).`);

  const spent = sum(lines.map(l => l.pts));
  const available = T.freebies + flawBonus;
  if (spent > available) errors.push(`Freebies overspent: ${spent} of ${available}.`);
  else if (spent < available) warnings.push(`${available - spent} freebie point(s) unspent.`);
  if (!spec.name?.trim()) warnings.push("The character has no name yet.");
  return {
    ok: errors.length === 0, errors: [...new Set(errors)], warnings: [...new Set(warnings)],
    freebies: { base: T.freebies, flawBonus, available, spent, remaining: available - spent, lines },
    priorities: {
      attributes: Object.fromEntries(groups.map((g, i) => [g, { pool: ap.alloc[i], spent: attrSpent[i] }])),
      abilities: Object.fromEntries(abilGroups.map((g, i) => [g, { pool: bp.alloc[i], spent: abilSpent[i] }]))
    },
    template: T
  };
}

/** Spirits (M20 pp. 491-494): Willpower, Rage and Gnosis 1-10; Essence is normally their sum. */
export function analyzeSpirit(spec) {
  const s = spec.spirit; const errors = [], warnings = [];
  for (const k of ["willpower", "rage", "gnosis"]) if (s[k] < 1 || s[k] > 10) errors.push(`${k[0].toUpperCase() + k.slice(1)} must be 1-10.`);
  const base = s.willpower + s.rage + s.gnosis;
  if (s.essence !== base) warnings.push(`Essence is usually Willpower + Rage + Gnosis (${base}); ${s.essence} is a Storyteller adjustment (M20 p. 493).`);
  return { ok: !errors.length, errors, warnings, freebies: null, template: { label: "Spirit (M20 pp. 491-494)" } };
}

/**
 * Bring a spec within the rules: clamp ranges, satisfy the affinity rule, then trim the costliest excess
 * until the freebie budget balances. Returns {spec, fixes[]} without touching the input.
 */
export function repair(input) {
  const spec = foundry.utils.deepClone(input);
  const fixes = [];
  const note = t => fixes.push(t);
  if (spec.kind === "spirit") {
    const s = spec.spirit;
    for (const k of ["willpower", "rage", "gnosis"]) { const v = clamp(s[k], 1, 10); if (v !== s[k]) note(`${k} set to ${v}.`); s[k] = v; }
    if (!(s.essence > 0)) { s.essence = s.willpower + s.rage + s.gnosis; note(`Essence set to ${s.essence}.`); }
    return { spec, fixes };
  }
  const T = templateFor(spec);
  for (const k of ALL_ATTRS) { const v = clamp(spec.attributes[k], 1, 5); if (v !== spec.attributes[k]) note(`${MTA.attributeLabels[k]} clamped to ${v}.`); spec.attributes[k] = v; }
  for (const k of ALL_ABILS) spec.abilities[k] = clamp(spec.abilities[k] ?? 0, 0, 5);
  spec.secondary = spec.secondary.filter(s => s.name).map(s => ({ ...s, group: ["talent", "skill", "knowledge"].includes(s.group) ? s.group : "skill", value: clamp(s.value, 0, 5) }));
  spec.backgrounds = spec.backgrounds.filter(b => b.name).map(b => ({ ...b, value: clamp(b.value, 1, 5) }));
  spec.merits = spec.merits.filter(m => m.name).map(m => ({ ...m, value: clamp(m.value, 1, 7) }));
  spec.flaws = spec.flaws.filter(m => m.name).map(m => ({ ...m, value: clamp(m.value, 1, 7) }));
  spec.willpower = clamp(spec.willpower, 1, 10);
  if (spec.kind === "mage") {
    { const v = clamp(spec.arete, 1, T.areteMax); if (v !== spec.arete) note(`Arete set to ${v} (creation allows 1-${T.areteMax}).`); spec.arete = v; }
    for (const k of MTA.spheres) {
      const v = clamp(spec.spheres[k] ?? 0, 0, spec.arete);
      if (v !== (spec.spheres[k] ?? 0)) note(`${MTA.sphereLabels[k]} lowered to ${v} (cannot exceed Arete ${spec.arete}).`);
      spec.spheres[k] = v;
    }
    const aff = affinityOptions(spec);
    if (!aff.includes(spec.affinity)) {
      spec.affinity = [...aff].sort((a, b) => (spec.spheres[b] ?? 0) - (spec.spheres[a] ?? 0))[0];
      note(`Affinity Sphere set to ${MTA.sphereLabels[spec.affinity]}.`);
    }
    if ((spec.spheres[spec.affinity] ?? 0) < 1) {
      const donor = MTA.spheres.filter(k => k !== spec.affinity && spec.spheres[k] > 0).sort((a, b) => spec.spheres[b] - spec.spheres[a])[0];
      if (donor) { spec.spheres[donor]--; note(`Moved a dot from ${MTA.sphereLabels[donor]} to the affinity Sphere.`); }
      spec.spheres[spec.affinity] = 1;
    }
    spec.quintessence = clamp(spec.quintessence, 0, 20);
    if (!spec.quintessence) spec.quintessence = avatarRating(spec);
  } else {
    spec.arete = 0;
    for (const k of MTA.spheres) spec.spheres[k] = 0;
  }
  if (spec.kind === "sorcerer") {
    spec.paths = spec.paths.filter(p => p.name).map(p => ({ ...p, value: clamp(p.value, 1, 5) }));
    spec.phenomena = (spec.phenomena ?? []).filter(p => p.name).map(p => ({ ...p, value: clamp(p.value, 1, 5) }));
    const rating = n => spec.paths.find(p => p.name.toLowerCase() === String(n ?? "").toLowerCase())?.value ?? 0;
    const before = (spec.rituals ?? []).length;
    spec.rituals = (spec.rituals ?? []).filter(r => r.name && rating(r.path) >= (r.level = clamp(r.level, 1, 5)));
    if (spec.rituals.length < before) note(`Dropped ${before - spec.rituals.length} ritual(s) above their Path's rating.`);
    spec.style = spec.paths.length && spec.phenomena.length ? "both" : spec.phenomena.length ? "psychic" : "hedge";
    if (spec.casting && spec.paths.length && !rating(spec.casting.affinity)) spec.casting.affinity = [...spec.paths].sort((a, b) => b.value - a.value)[0].name;
  }
  if (spec.willpower < T.willpower) { spec.willpower = T.willpower; note(`Willpower raised to the base of ${T.willpower}.`); }
  // Flaws beyond the cap give nothing; drop the smallest extras.
  while (sum(spec.flaws.map(f => f.value)) > T.flawMax) {
    const f = spec.flaws.sort((a, b) => a.value - b.value).shift(); note(`Dropped Flaw "${f.name}" (Flaws cap at ${T.flawMax}).`);
  }

  // Trim until the budget balances, cheapest-to-lose first.
  let guard = 200;
  while (guard-- > 0) {
    const a = analyze(spec);
    if (a.freebies.spent <= a.freebies.available) break;
    if (!trimOne(spec, T)) break;
  }
  const a = analyze(spec);
  if (a.freebies && a.freebies.spent > a.freebies.available) note("Could not balance the freebie budget automatically; adjust it by hand.");
  if (fixes.length || guard < 199) {
    const trimmed = 199 - guard;
    if (trimmed > 0) note(`Trimmed ${trimmed} excess dot(s) or Merit(s) to fit the ${T.freebies}-point freebie budget.`);
  }
  return { spec, fixes };
}

/** Remove one unit of the least-important overspend. Returns false when nothing could be trimmed. */
function trimOne(spec, T) {
  const avatar = avatarRating(spec);
  if (spec.kind === "mage" && spec.quintessence > avatar) { spec.quintessence = Math.max(avatar, spec.quintessence - 4); return true; }
  if (spec.willpower > T.willpower) { spec.willpower--; return true; }
  const bgTotal = sum(spec.backgrounds.map(b => b.value));
  if (bgTotal > T.backgrounds) {
    const b = [...spec.backgrounds].sort((x, y) => y.value - x.value)[0];
    b.value--; if (b.value <= 0) spec.backgrounds.splice(spec.backgrounds.indexOf(b), 1);
    return true;
  }
  // Abilities: lower the highest ability above the cap, else the highest in the most overspent group.
  const allAbil = [...ALL_ABILS.map(k => ({ ref: spec.abilities, key: k, v: spec.abilities[k] })), ...spec.secondary.map(s => ({ ref: s, key: "value", v: s.value }))];
  const capped = allAbil.filter(x => x.v > T.abilCap).sort((a, b) => b.v - a.v)[0];
  if (capped) { capped.ref[capped.key]--; return true; }
  const an = analyze(spec);
  const abilOver = Object.entries(an.priorities.abilities).filter(([, p]) => p.spent > p.pool);
  if (abilOver.length) {
    const g = abilOver[0][0];
    const cand = [...ABIL_GROUPS[g].map(k => ({ ref: spec.abilities, key: k, v: spec.abilities[k] })), ...spec.secondary.filter(s => s.group === g).map(s => ({ ref: s, key: "value", v: s.value }))]
      .filter(x => x.v > 0).sort((a, b) => b.v - a.v)[0];
    if (cand) { cand.ref[cand.key]--; return true; }
  }
  const attrOver = Object.entries(an.priorities.attributes).filter(([, p]) => p.spent > p.pool);
  if (attrOver.length) {
    const g = attrOver[0][0];
    const k = [...ATTR_GROUPS[g]].sort((a, b) => spec.attributes[b] - spec.attributes[a])[0];
    if (spec.attributes[k] > 1) { spec.attributes[k]--; return true; }
  }
  if (spec.kind === "mage") {
    const sTotal = sum(MTA.spheres.map(k => spec.spheres[k]));
    if (sTotal > T.spheres) {
      const k = MTA.spheres.filter(x => spec.spheres[x] > (x === spec.affinity ? 1 : 0)).sort((a, b) => spec.spheres[b] - spec.spheres[a])[0];
      if (k) { spec.spheres[k]--; return true; }
    }
    if (spec.arete > 1) {
      spec.arete--;
      for (const k of MTA.spheres) spec.spheres[k] = Math.min(spec.spheres[k], spec.arete);
      return true;
    }
  }
  if (spec.kind === "sorcerer") {
    const free = sum(spec.paths.map(p => p.value));
    if ((spec.rituals ?? []).length > free) { spec.rituals.sort((a, b) => a.level - b.level).pop(); return true; }
    const all = [...spec.paths, ...(spec.phenomena ?? [])];
    if (sum(all.map(p => p.value)) > T.paths) {
      const p = [...all].sort((a, b) => b.value - a.value)[0]; p.value--;
      if (spec.paths.includes(p)) spec.rituals = (spec.rituals ?? []).filter(r => r.path !== p.name || r.level <= p.value);
      return true;
    }
  }
  // Merits carry story, so they go last.
  if (spec.merits.length) { const m = [...spec.merits].sort((x, y) => y.value - x.value)[0]; spec.merits.splice(spec.merits.indexOf(m), 1); return true; }
  return false;
}

/* ------------------------------------------------------------------ */
/*  Random generation without AI                                       */
/* ------------------------------------------------------------------ */

const pick = a => a[Math.floor(Math.random() * a.length)];
const shuffle = a => a.map(v => [Math.random(), v]).sort((x, y) => x[0] - y[0]).map(x => x[1]);

/** Spread `points` over `keys` (each starting at `start`) without passing `cap`. */
function spread(target, keys, points, cap, start = 0, weights = null) {
  let guard = 500;
  while (points > 0 && guard-- > 0) {
    const k = weights ? weightedPick(keys, weights) : pick(keys);
    if ((target[k] ?? start) < cap) { target[k] = (target[k] ?? start) + 1; points--; }
  }
}
function weightedPick(keys, w) { const t = sum(keys.map(k => w[k] ?? 1)); let r = Math.random() * t; for (const k of keys) { r -= (w[k] ?? 1); if (r <= 0) return k; } return keys.at(-1); }

/** A random sorcerer's Numina: two Paths (3 and 2) or two phenomena; each Path's usual Ability set to its rating. */
function pickSorcery(spec) {
  const S = { ...MTA.sorcerer, pathNames: MTA.sorcerer.pathNames.filter(n => !anachronism(n)), phenomenonNames: MTA.sorcerer.phenomenonNames.filter(n => !anachronism(n)) };
  spec.casting.attribute = pick(["intelligence", "intelligence", "wits", "perception", "charisma", "manipulation", "stamina"]);
  if (Math.random() < 0.7) {
    const a = pick(S.pathNames); let b = pick(S.pathNames); while (b === a) b = pick(S.pathNames);
    spec.paths = [{ name: a, value: 3 }, { name: b, value: 2 }];
    spec.casting.affinity = a; spec.style = "hedge";
    for (const p of spec.paths) {
      const k = S.pathAbility[p.name];
      if (k && k in spec.abilities) { spec.abilities[k] = Math.max(spec.abilities[k], p.value); p.ability = k; }
      else if (p.name === "Oneiromancy") { spec.secondary.push({ name: "Lucid Dreaming", group: "skill", value: p.value }); p.ability = "Lucid Dreaming"; }
    }
  } else {
    const a = pick(S.phenomenonNames); let b = pick(S.phenomenonNames); while (b === a) b = pick(S.phenomenonNames);
    spec.phenomena = [{ name: a, value: 3 }, { name: b, value: 2 }]; spec.style = "psychic"; spec.willpower = 6;
  }
}

export function randomSpec(kind = "mage", { affiliation = "", affinityList = null, technocratic } = {}) {
  if (kind === "spirit") {
    const spec = blankSpec("spirit");
    const s = spec.spirit;
    s.willpower = 2 + Math.floor(Math.random() * 6); s.rage = 1 + Math.floor(Math.random() * 6); s.gnosis = 2 + Math.floor(Math.random() * 7);
    s.essence = s.willpower + s.rage + s.gnosis;
    spec.name = "Unnamed spirit";
    return spec;
  }
  const spec = blankSpec(kind);
  const T = TEMPLATES[kind];
  const groups = shuffle(Object.keys(ATTR_GROUPS));
  groups.forEach((g, i) => spread(spec.attributes, ATTR_GROUPS[g], T.attr[i], 4, 1));
  // Sorcerers pick their Numina first, so each Path's Ability can be raised to its rating (a Path can't be used above it).
  if (kind === "sorcerer") pickSorcery(spec);
  const ag = shuffle(Object.keys(ABIL_GROUPS));
  ag.forEach((g, i) => {
    const seeded = sum(ABIL_GROUPS[g].map(k => spec.abilities[k] ?? 0)) + sum(spec.secondary.filter(x => x.group === g).map(x => x.value));
    spread(spec.abilities, ABIL_GROUPS[g], Math.max(0, T.abil[i] - seeded), 3, 0);
  });
  const bgPool = kind === "mage" ? ["Avatar", "Avatar", "Mentor", "Resources", "Allies", "Contacts", "Library", "Node", "Dream", "Arcane"] : ["Resources", "Allies", "Contacts", "Mentor", "Influence", "Fame", "Retainers"];
  const bgs = {};
  spread(bgs, bgPool.filter((v, i, a) => a.indexOf(v) === i), T.backgrounds, 4, 0);
  spec.backgrounds = Object.entries(bgs).map(([name, value]) => ({ name, value }));
  if (kind === "mage") {
    spec.affiliation = affiliation || pick(Object.keys(AFFINITY));
    spec.technocratic = technocratic ?? TECHNOCRACY.includes(spec.affiliation);
    if (affinityList?.length) spec.affinityList = affinityList;
    spec.arete = pick([1, 2, 2, 3]);
    spec.affinity = pick(affinityOptions(spec));
    spec.spheres[spec.affinity] = 1;
    const w = Object.fromEntries(MTA.spheres.map(k => [k, k === spec.affinity ? 4 : 1]));
    spread(spec.spheres, MTA.spheres, T.spheres - 1, spec.arete, 0, w);
    spec.quintessence = avatarRating(spec);
  }
  // Spend freebies at random on sensible things, then repair to guarantee the budget.
  let free = T.freebies - (spec.arete - (T.arete || 0)) * COSTS.arete;
  let guard = 40;
  while (free > 0 && guard-- > 0) {
    const r = Math.random();
    if (r < 0.3 && free >= 2) { const k = pick(ALL_ABILS); if (spec.abilities[k] < 4) { spec.abilities[k]++; free -= 2; } }
    else if (r < 0.5) { spec.willpower = Math.min(9, spec.willpower + 1); free -= 1; }
    else if (r < 0.75) { const b = pick(spec.backgrounds); if (b && b.value < 5) { b.value++; free -= 1; } }
    else if (r < 0.9 && free >= 5) { const k = pick(ALL_ATTRS); if (spec.attributes[k] < 5) { spec.attributes[k]++; free -= 5; } }
    else if (kind === "mage" && free >= 7) { const k = pick(MTA.spheres); if (spec.spheres[k] < spec.arete) { spec.spheres[k]++; free -= 7; } }
  }
  if (kind === "mage") spec.quintessence = avatarRating(spec);
  return repair(spec).spec;
}
