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
import { anachronism, isVictorian } from "../era.mjs";
import { ruleOn } from "./optional-rules.mjs";
import { t } from "../i18n.mjs";

export const COSTS = { attribute: 5, ability: 2, background: 1, sphere: 7, arete: 4, willpower: 1, quintessence: 0.25, path: 7, ritual: 3 };

/** Creation templates. "mage" is M20 RAW; the other two are labelled Storyteller options in the UI. */
export const TEMPLATES = {
  mage: { get label() { return t("MTA20.Creation.Template.Mage"); }, attr: [7, 5, 3], abil: [13, 9, 5], abilCap: 3, backgrounds: 7, spheres: 6, arete: 1, areteMax: 3,
    willpower: 5, freebies: 15, flawMax: 7, get ref() { return t("MTA20.Creation.Template.MageRef"); } },
  sleeper: { get label() { return t("MTA20.Creation.Template.Sleeper"); }, attr: [6, 4, 3], abil: [11, 7, 4], abilCap: 3,
    backgrounds: 5, spheres: 0, arete: 0, areteMax: 0, willpower: 3, freebies: 21, flawMax: 7, get ref() { return t("MTA20.Creation.Template.SleeperRef"); } },
  sorcerer: { get label() { return t("MTA20.Creation.Template.Sorcerer"); }, attr: [6, 4, 3], abil: [11, 7, 4], abilCap: 3, backgrounds: 5,
    spheres: 0, arete: 0, areteMax: 0, willpower: 5, freebies: 21, flawMax: 7, paths: 5, get ref() { return t("MTA20.Creation.Template.SorcererRef"); } }
};

/** Affinity Spheres by affiliation (M20 pp. 251-252). */
export const AFFINITY = {
  "Akashayana": ["mind", "life"], "Celestial Chorus": ["prime", "forces", "spirit"], "Cult of Ecstasy": ["time", "life", "mind"],
  "Dreamspeakers": ["spirit", "forces", "life", "matter"], "Euthanatos": ["entropy", "life", "spirit"], "Order of Hermes": ["forces"],
  "Society of Ether": ["matter", "forces", "prime"], "Verbenae": ["life", "forces"], "Virtual Adepts": ["correspondence", "forces"],
  "Iteration X": ["forces", "matter", "time"], "New World Order": ["mind", "correspondence"], "Progenitors": ["life", "prime"],
  "Syndicate": ["entropy", "mind", "prime"], "Void Engineers": ["spirit", "correspondence", "forces"],
  "Hollow Ones": null, "Orphans": null, "Disparate / Other": null
};
export const TECHNOCRACY = ["Iteration X", "New World Order", "Progenitors", "Syndicate", "Void Engineers"];

/**
 * The Victorian Age's affiliations (M20 Victorian Age, printed page = PDF page - 1): the Council's eight Traditions
 * (pp. 47-63), the Order of Reason's Conventions (pp. 80-99) and the Crafts (pp. 102-113), each with the Affinity Spheres
 * from its own entry, as a list to choose from; null where the book gives any ("Any", "varies by island", or no line).
 * Some entries name one Sphere first and others after it ("Life; Matter, or Prime"): every one named can be chosen.
 * Names follow the compendium's Victorian factions, so a dropped one and a picked one agree.
 */
export const VICTORIAN_AFFINITY = {
  "Ahl-i-Batin": ["correspondence", "mind"],                         // p. 48 (they can't learn Entropy)
  "Akashayana": ["mind", "life", "forces", "prime"],                  // p. 51 (Forces or Prime more rarely)
  "Chakravanti": ["entropy", "life", "spirit"],                       // p. 53 (the Euthanatoi)
  "Chorus Celestial": ["prime", "forces", "spirit"],                  // p. 55
  "Dream-Speakers": ["spirit", "forces", "life"],                     // p. 57 (the most common; all know some Spirit)
  "Order of Hermes": ["forces", "spirit", "matter"],                  // p. 59
  "Sahajiya": ["time", "mind", "life"],                               // p. 61 (Cultus Ecstasis)
  "Verbenae": ["life", "matter", "prime"],                            // p. 63
  "Order of Reason": null,                                            // pp. 65-99: a Luminary of no one Convention
  "Guild of Analytical Reckoners": ["matter", "time"],                // p. 81
  "Society of Celestial Masters": ["spirit", "correspondence", "time"], // p. 83
  "Hippocratic Circle": ["life", "prime"],                            // p. 85
  "Guild of Electrodyne Engineers": ["matter", "prime", "forces"],    // p. 87 (Ether is Prime)
  "Void Seekers": ["spirit", "correspondence", "prime"],              // p. 89
  "Golden Guild": ["entropy", "mind", "prime"],                       // p. 91
  "Invisible Exchequers": ["entropy", "time", "prime"],               // p. 93
  "Lightkeepers": ["mind", "forces", "prime"],                        // p. 95
  "Brotherhood of Mechanicians": ["matter", "forces", "time"],        // p. 97
  "Skeleton Keys": ["mind", "correspondence"],                        // p. 99
  "Bata'a": ["spirit", "forces", "life"],                             // p. 104
  "Hollow Ones": null,                                                // p. 106: Any
  "Wulong": ["spirit", "forces", "matter", "life"],                   // p. 108 (the most common)
  "Comanche Puha": ["life", "forces", "spirit"],                      // p. 109
  "Kopa Loei": null,                                                  // p. 110: varies by island and duties
  "Ngoma": ["life", "spirit", "forces", "mind", "prime"],             // p. 110
  "Sisters of Hippolyta": ["life", "mind"],                           // p. 111
  "Taftani": ["forces", "matter", "prime", "spirit"],                 // p. 111
  "Independent Technomancers": null,                                  // p. 111: no line
  "Dalou'laoshi": ["forces", "matter", "time"],                       // p. 112
  "Jidai": ["forces", "matter", "prime"],                             // p. 113
  "Zulu Mechanists": ["forces", "matter", "life"]                     // p. 113
};
/** The Order of Reason's Conventions: Technocratic (Enlightenment, the Technocratic Sphere names) like the modern Union. */
export const VICTORIAN_CONVENTIONS = ["Guild of Analytical Reckoners", "Society of Celestial Masters", "Hippocratic Circle", "Guild of Electrodyne Engineers",
  "Void Seekers", "Golden Guild", "Invisible Exchequers", "Lightkeepers", "Brotherhood of Mechanicians", "Skeleton Keys"];
/** Spheres an affiliation can never learn, with the page that says so: the Batini can't use Entropy (M20 Victorian Age p. 48). */
export const FORBIDDEN_SPHERES = { "Ahl-i-Batin": { spheres: ["entropy"], ref: "M20 Victorian Age p. 48" } };
export const forbiddenSpheres = affiliation => FORBIDDEN_SPHERES[affiliation]?.spheres ?? [];
/** The affiliations the era offers, with their Affinity Spheres (null: any). */
export const affinityTable = () => isVictorian() ? VICTORIAN_AFFINITY : AFFINITY;
/** An affiliation's Affinity Spheres in this era (a modern name still works in a Victorian world, and the other way round). */
const affinityOf = name => (isVictorian() && name in VICTORIAN_AFFINITY) ? VICTORIAN_AFFINITY[name] : (name in AFFINITY ? AFFINITY[name] : VICTORIAN_AFFINITY[name]);
/** Is this affiliation Technocratic (the Union, or the Victorian Order of Reason's Conventions)? */
export const isTechnocratic = name => TECHNOCRACY.includes(name) || VICTORIAN_CONVENTIONS.includes(name) || name === "Order of Reason";

export const BACKGROUND_NAMES = ["Allies", "Alternate Identity", "Arcane", "Avatar", "Backup", "Blessing", "Certification", "Chantry", "Contacts",
  "Cult", "Demesne", "Destiny", "Dream", "Enhancement", "Fame", "Familiar", "Influence", "Library", "Mentor", "Node", "Past Lives", "Patron",
  "Rank", "Requisitions", "Resources", "Retainers", "Sanctum", "Secret Weapons", "Spies", "Status", "Totem", "Wonder"];

/** The Backgrounds that cost double the usual points (M20 p. 253, marked "$"). */
export const DOUBLE_BACKGROUNDS = ["enhancement", "sanctum", "totem"];
export const doubleBackground = name => { const n = String(name ?? "").toLowerCase().replace(/\s*\(.*$/, "").split("/")[0].trim().replace(/s$/, ""); return DOUBLE_BACKGROUNDS.includes(n); };

export const ATTR_GROUPS = MTA.attributes;
export const ABIL_GROUPS = MTA.abilities;
const ALL_ATTRS = Object.values(ATTR_GROUPS).flat();
const ALL_ABILS = Object.values(ABIL_GROUPS).flat();
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(n) || 0)));
const sum = a => a.reduce((t, x) => t + x, 0);
/** A message in the user's language; "...One"/"...Other" picked by n. */
const C = (key, data) => t(`MTA20.Creation.${key}`, data);
const Cn = (key, n, data = {}) => C(`${key}${n === 1 ? "One" : "Other"}`, { n, ...data });
/** The four Avatar Essences. */
export const ESSENCES = ["Dynamic", "Pattern", "Primordial", "Questing"];
// What leans a character toward each Essence: words in the concept or Nature, the affinity Sphere, the faction.
const ESSENCE_HINTS = {
  Dynamic: { words: ["maverick", "rebel", "trickster", "bon vivant", "thrill", "gallant", "rogue", "rocker", "hacker", "inventor", "tinker", "mechanic", "racer", "dancer", "musician", "artist", "revolution", "activist", "party", "storm", "fire", "punk", "celebrant", "jester", "innovat", "engineer"],
    spheres: ["forces", "entropy"], factions: ["cult of ecstasy", "virtual adepts", "society of ether", "sons of ether", "hollow ones", "orphan"] },
  Pattern: { words: ["architect", "builder", "traditionalist", "conformist", "director", "judge", "bureaucrat", "autocrat", "perfectionist", "guardian", "protector", "caregiver", "soldier", "officer", "lawyer", "accountant", "teacher", "scholar", "doctor", "craftsman", "mason", "foreman", "administrator", "manager", "priest", "cop", "police"],
    spheres: ["matter", "life", "prime"], factions: ["order of hermes", "hermetic", "celestial chorus", "technocra", "iteration x", "new world order", "progenitor", "syndicate", "void engineer", "order of reason"] },
  Primordial: { words: ["survivor", "monster", "loner", "penitent", "martyr", "child", "shaman", "witch", "hermit", "wild", "hunter", "healer", "midwife", "druid", "medium", "ghost", "spirit", "ancient", "farmer", "gardener", "grave", "undertaker", "animal"],
    spheres: ["spirit", "time"], factions: ["verbena", "dreamspeaker", "euthanatos", "kha'vadi", "bata'a", "nephandi"] },
  Questing: { words: ["visionary", "explorer", "seeker", "pilgrim", "idealist", "crusader", "sage", "curmudgeon", "wanderer", "drifter", "traveler", "trucker", "driver", "detective", "investigator", "journalist", "reporter", "researcher", "student", "monk", "philosopher", "pilot", "sailor", "courier"],
    spheres: ["correspondence", "mind"], factions: ["akashic", "akashayana", "ahl-i-batin", "taftani", "wu lung"] }
};
/**
 * The Essence that fits a mage best: from the Nature and concept first, then the affinity Sphere and the faction. A tie
 * goes the same way every time for the same character (a hash of name, concept and faction), never a fresh roll.
 */
export function fitEssence(spec = {}) {
  const words = `${spec.concept ?? ""} ${spec.demeanor ?? ""}`.toLowerCase();
  const nature = String(spec.nature ?? "").toLowerCase(), faction = `${spec.affiliation ?? ""} ${spec.sect ?? ""}`.toLowerCase();
  const score = Object.fromEntries(ESSENCES.map(e => {
    const h = ESSENCE_HINTS[e];
    let n = 0;
    for (const w of h.words) { if (nature.includes(w)) n += 3; if (words.includes(w)) n += 2; }
    if (h.spheres.includes(spec.affinity)) n += 1;
    if (h.factions.some(f => faction.includes(f))) n += 1;
    return [e, n];
  }));
  const best = Math.max(...Object.values(score));
  const top = ESSENCES.filter(e => score[e] === best);
  let hash = 0;
  for (const ch of `${spec.name ?? ""}|${spec.concept ?? ""}|${spec.affiliation ?? ""}`) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return top[hash % top.length];
}
/** A generated mage always has an Essence: one given that names a real Essence (in any case) is kept, else one that fits. */
export function ensureEssence(spec, names = ESSENCES) {
  if (spec?.kind !== "mage") return spec;
  const given = String(spec.essence ?? "").trim(), all = [...new Set([...names, ...ESSENCES])];
  spec.essence = all.find(e => e.toLowerCase() === given.toLowerCase()) ?? fitEssence(spec);
  return spec;
}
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
  const list = affinityOf(spec.affiliation);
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
  for (const k of ALL_ATTRS) if (spec.attributes[k] < 1 || spec.attributes[k] > 5) errors.push(C("Error.AttributeRange", { trait: MTA.attributeLabels[k] }));
  const groups = Object.keys(ATTR_GROUPS);
  const attrSpent = groups.map(g => sum(ATTR_GROUPS[g].map(k => spec.attributes[k] - 1)));
  const ap = bestPriority(attrSpent, T.attr);
  const attrOver = sum(ap.over);
  add(Cn("Line.Attributes", attrOver, { pools: T.attr.join("/") }), attrOver * COSTS.attribute);
  ap.unused.forEach((u, g) => { if (u) warnings.push(Cn("Warn.UnspentAttribute", u, { group: C(`Group.${groups[g]}`) })); });

  // Abilities (dots above the cap of 3 always come from freebies)
  const abilGroups = Object.keys(ABIL_GROUPS);
  const abilValue = (g) => [...ABIL_GROUPS[g].map(k => spec.abilities[k] ?? 0), ...spec.secondary.filter(s => s.group === g).map(s => s.value)];
  let capOver = 0;
  const abilSpent = abilGroups.map(g => sum(abilValue(g).map(v => { capOver += Math.max(0, v - T.abilCap); return Math.min(v, T.abilCap); })));
  for (const v of [...ALL_ABILS.map(k => spec.abilities[k] ?? 0), ...spec.secondary.map(s => s.value)]) if (v > 5) errors.push(C("Error.AbilityRange"));
  const bp = bestPriority(abilSpent, T.abil);
  const abilOver = sum(bp.over) + capOver;
  add(Cn("Line.Abilities", abilOver, { pools: T.abil.join("/"), cap: T.abilCap }), abilOver * COSTS.ability);
  bp.unused.forEach((u, g) => { if (u) warnings.push(Cn("Warn.UnspentAbility", u, { group: MTA.abilityGroupLabels[abilGroups[g]] })); });

  // Backgrounds (Enhancement, Sanctum and Totem cost double, M20 p. 253: each dot counts as two, from the pool and in freebies)
  const bgTotal = sum(spec.backgrounds.map(b => b.value * (doubleBackground(b.name) ? 2 : 1)));
  add(C("Line.Backgrounds", { pool: T.backgrounds, n: Math.max(0, bgTotal - T.backgrounds) }), Math.max(0, bgTotal - T.backgrounds) * COSTS.background);
  if (bgTotal < T.backgrounds) warnings.push(C("Warn.UnspentBackground", { n: T.backgrounds - bgTotal }));
  for (const b of spec.backgrounds) {
    if (b.value < 0 || b.value > 10) errors.push(C("Error.BackgroundRange", { name: b.name }));
    else if (b.value > 5) warnings.push(C("Warn.BackgroundAbove5", { name: b.name, n: b.value }));
  }

  // Mage Traits
  if (spec.kind === "mage") {
    const spheres = MTA.spheres.map(k => spec.spheres[k] ?? 0);
    const sTotal = sum(spheres);
    if (spec.arete < 1) errors.push(C("Error.AreteMin"));
    if (spec.arete > T.areteMax) errors.push(C("Error.AreteMax", { n: T.areteMax }));
    add(C("Line.Arete", { n: Math.max(0, spec.arete - 1) }), Math.max(0, spec.arete - 1) * COSTS.arete);
    for (const k of forbiddenSpheres(spec.affiliation)) if ((spec.spheres[k] ?? 0) > 0) errors.push(C("Error.SphereForbidden", { affiliation: spec.affiliation, sphere: MTA.sphereLabels[k], ref: FORBIDDEN_SPHERES[spec.affiliation].ref }));
    for (const k of MTA.spheres) if ((spec.spheres[k] ?? 0) > spec.arete) errors.push(C("Error.SphereAboveArete", { sphere: MTA.sphereLabels[k], n: spec.spheres[k], arete: spec.arete }));
    add(C("Line.Spheres", { pool: T.spheres, n: Math.max(0, sTotal - T.spheres) }), Math.max(0, sTotal - T.spheres) * COSTS.sphere);
    if (sTotal < T.spheres) warnings.push(C("Warn.UnspentSphere", { n: T.spheres - sTotal }));
    const aff = affinityOptions(spec);
    if (!spec.affinity || !aff.includes(spec.affinity)) errors.push(affinityOf(spec.affiliation) ? C("Error.ChooseAffinityFrom", { affiliation: spec.affiliation, spheres: aff.map(k => MTA.sphereLabels[k]).join(", ") }) : C("Error.ChooseAffinity"));
    else if ((spec.spheres[spec.affinity] ?? 0) < 1) errors.push(C("Error.AffinityNoDot", { sphere: MTA.sphereLabels[spec.affinity] }));
    const avatar = avatarRating(spec);
    const qExtra = Math.max(0, spec.quintessence - avatar);
    add(C("Line.Quintessence", { avatar, n: qExtra }), Math.ceil(qExtra * COSTS.quintessence));
    if (spec.quintessence > 20) errors.push(C("Error.QuintessenceMax"));
  }
  if (spec.kind === "sorcerer") {
    const phen = spec.phenomena ?? [], rits = spec.rituals ?? [];
    const pTotal = sum(spec.paths.map(p => p.value)) + sum(phen.map(p => p.value));
    add(C("Line.Numina", { pool: T.paths, n: Math.max(0, pTotal - T.paths) }), Math.max(0, pTotal - T.paths) * COSTS.path);
    for (const p of [...spec.paths, ...phen]) if (p.value > 5) errors.push(C("Error.NuminaRange", { name: p.name }));
    if (pTotal < T.paths) warnings.push(C("Warn.UnspentNumina", { n: T.paths - pTotal }));
    if (spec.paths.length && phen.length) warnings.push(C("Warn.HedgeAndPsychic"));
    for (const p of phen) if (p.value > Math.floor(spec.willpower / 2)) warnings.push(C("Warn.PhenomenonAboveHalfWillpower", { name: p.name, n: p.value, half: Math.floor(spec.willpower / 2) }));
    // Each Path dot gives one ritual of a level up to that Path's rating; a ritual needs one of each lower level first (p. 104).
    const free = sum(spec.paths.map(p => p.value));
    add(C("Line.Rituals", { pool: free, n: Math.max(0, rits.length - free) }), Math.max(0, rits.length - free) * COSTS.ritual);
    if (rits.length < free) warnings.push(C("Warn.FreeRituals", { n: free - rits.length }));
    const rating = n => spec.paths.find(p => p.name.toLowerCase() === String(n ?? "").toLowerCase())?.value ?? 0;
    for (const r of rits) {
      if (!rating(r.path)) errors.push(C("Error.RitualNoPath", { name: r.name, path: r.path || "?" }));
      else if (r.level > rating(r.path)) errors.push(C("Error.RitualAbovePath", { name: r.name, level: r.level, path: r.path, n: rating(r.path) }));
      for (let l = 1; l < r.level; l++) if (!rits.some(x => x.level === l)) { warnings.push(C("Warn.RitualLadder", { name: r.name, level: r.level, need: l })); break; }
    }
  }

  // Willpower
  if (spec.willpower > 10) errors.push(C("Error.WillpowerMax"));
  if (spec.willpower < T.willpower) warnings.push(C("Warn.WillpowerBelowBase", { base: T.willpower, n: spec.willpower }));
  add(C("Line.Willpower", { base: T.willpower, n: Math.max(0, spec.willpower - T.willpower) }), Math.max(0, spec.willpower - T.willpower) * COSTS.willpower);

  // Merits and Flaws (an optional rule, M20 p. 642: off, they cost and give nothing)
  const mf = ruleOn("merits-and-flaws");
  const meritCost = mf ? sum(spec.merits.map(m => m.value)) : 0;
  add(C("Line.Merits"), meritCost);
  const flawTotal = mf ? sum(spec.flaws.map(f => f.value)) : 0;
  const flawBonus = Math.min(flawTotal, T.flawMax);
  if (flawTotal > T.flawMax) warnings.push(C("Warn.FlawsCapped", { n: flawTotal, max: T.flawMax }));

  const spent = sum(lines.map(l => l.pts));
  const available = T.freebies + flawBonus;
  if (spent > available) errors.push(C("Error.FreebiesOverspent", { spent, available }));
  else if (spent < available) warnings.push(C("Warn.FreebiesUnspent", { n: available - spent }));
  if (!spec.name?.trim()) warnings.push(C("Warn.NoName"));
  if (spec.kind === "mage" && !String(spec.essence ?? "").trim()) warnings.push(C("Warn.NoEssence"));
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

/** Spirits (M20 pp. 488-489): Willpower, Rage and Gnosis 1-10; Essence is normally their sum. */
export function analyzeSpirit(spec) {
  const s = spec.spirit; const errors = [], warnings = [];
  for (const k of ["willpower", "rage", "gnosis"]) if (s[k] < 1 || s[k] > 10) errors.push(C(`Error.Spirit.${k}`));
  const base = s.willpower + s.rage + s.gnosis;
  if (s.essence !== base) warnings.push(C("Warn.SpiritEssence", { base, n: s.essence }));
  return { ok: !errors.length, errors, warnings, freebies: null, template: { label: C("Template.Spirit") } };
}

/**
 * Bring a spec within the rules: clamp ranges, satisfy the affinity rule, then trim the costliest excess
 * until the freebie budget balances. Returns {spec, fixes[]} without touching the input.
 */
export function repair(input) {
  const spec = foundry.utils.deepClone(input);
  const fixes = [];
  const note = m => fixes.push(m);
  if (spec.kind === "spirit") {
    const s = spec.spirit;
    for (const k of ["willpower", "rage", "gnosis"]) { const v = clamp(s[k], 1, 10); if (v !== s[k]) note(C(`Fix.Spirit.${k}`, { n: v })); s[k] = v; }
    if (!(s.essence > 0)) { s.essence = s.willpower + s.rage + s.gnosis; note(C("Fix.EssenceSet", { n: s.essence })); }
    return { spec, fixes };
  }
  const T = templateFor(spec);
  for (const k of ALL_ATTRS) { const v = clamp(spec.attributes[k], 1, 5); if (v !== spec.attributes[k]) note(C("Fix.AttributeClamped", { trait: MTA.attributeLabels[k], n: v })); spec.attributes[k] = v; }
  for (const k of ALL_ABILS) spec.abilities[k] = clamp(spec.abilities[k] ?? 0, 0, 5);
  spec.secondary = spec.secondary.filter(s => s.name).map(s => ({ ...s, group: ["talent", "skill", "knowledge"].includes(s.group) ? s.group : "skill", value: clamp(s.value, 0, 5) }));
  spec.backgrounds = spec.backgrounds.filter(b => b.name).map(b => ({ ...b, value: clamp(b.value, 1, 5) }));
  spec.merits = spec.merits.filter(m => m.name).map(m => ({ ...m, value: clamp(m.value, 1, 7) }));
  spec.flaws = spec.flaws.filter(m => m.name).map(m => ({ ...m, value: clamp(m.value, 1, 7) }));
  spec.willpower = clamp(spec.willpower, 1, 10);
  if (spec.kind === "mage") {
    { const v = clamp(spec.arete, 1, T.areteMax); if (v !== spec.arete) note(C("Fix.AreteSet", { n: v, max: T.areteMax })); spec.arete = v; }
    for (const k of MTA.spheres) {
      const v = clamp(spec.spheres[k] ?? 0, 0, spec.arete);
      if (v !== (spec.spheres[k] ?? 0)) note(C("Fix.SphereLowered", { sphere: MTA.sphereLabels[k], n: v, arete: spec.arete }));
      spec.spheres[k] = v;
    }
    // Dots in a Sphere the affiliation can never learn go (the Batini and Entropy); the pools below fill back up.
    for (const k of forbiddenSpheres(spec.affiliation)) if (spec.spheres[k]) { spec.spheres[k] = 0; note(C("Fix.SphereForbidden", { sphere: MTA.sphereLabels[k], affiliation: spec.affiliation })); }
    const aff = affinityOptions(spec);
    if (!aff.includes(spec.affinity)) {
      spec.affinity = [...aff].sort((a, b) => (spec.spheres[b] ?? 0) - (spec.spheres[a] ?? 0))[0];
      note(C("Fix.AffinitySet", { sphere: MTA.sphereLabels[spec.affinity] }));
    }
    if ((spec.spheres[spec.affinity] ?? 0) < 1) {
      const donor = MTA.spheres.filter(k => k !== spec.affinity && spec.spheres[k] > 0).sort((a, b) => spec.spheres[b] - spec.spheres[a])[0];
      if (donor) { spec.spheres[donor]--; note(C("Fix.AffinityDotMoved", { sphere: MTA.sphereLabels[donor] })); }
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
    if (spec.rituals.length < before) note(C("Fix.RitualsDropped", { n: before - spec.rituals.length }));
    spec.style = spec.paths.length && spec.phenomena.length ? "both" : spec.phenomena.length ? "psychic" : "hedge";
    if (spec.casting && spec.paths.length && !rating(spec.casting.affinity)) spec.casting.affinity = [...spec.paths].sort((a, b) => b.value - a.value)[0].name;
  }
  if (spec.willpower < T.willpower) { spec.willpower = T.willpower; note(C("Fix.WillpowerRaised", { n: T.willpower })); }
  // Flaws beyond the cap give nothing; drop the smallest extras.
  while (sum(spec.flaws.map(f => f.value)) > T.flawMax) {
    const f = spec.flaws.sort((a, b) => a.value - b.value).shift(); note(C("Fix.FlawDropped", { name: f.name, max: T.flawMax }));
  }

  // Trim until the budget balances, cheapest-to-lose first.
  let guard = 200;
  while (guard-- > 0) {
    const a = analyze(spec);
    if (a.freebies.spent <= a.freebies.available) break;
    if (!trimOne(spec, T)) break;
  }
  const a = analyze(spec);
  if (a.freebies && a.freebies.spent > a.freebies.available) note(C("Fix.CouldNotBalance"));
  if (fixes.length || guard < 199) {
    const trimmed = 199 - guard;
    if (trimmed > 0) note(C("Fix.Trimmed", { n: trimmed, freebies: T.freebies }));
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
    spec.name = C("UnnamedSpirit");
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
  // A mage without an Avatar dot can't use Quintessence at all (M20 p. 304): move one dot into Avatar (the budget stays the same).
  if (kind === "mage" && !spec.backgrounds.some(b => b.name === "Avatar")) {
    const donor = [...spec.backgrounds].sort((a, b) => b.value - a.value)[0];
    if (donor) donor.value--;
    spec.backgrounds = [...spec.backgrounds.filter(b => b.value > 0), { name: "Avatar", value: 1 }];
  }
  if (kind === "mage") {
    spec.affiliation = affiliation || pick(Object.keys(affinityTable()));
    spec.technocratic = technocratic ?? isTechnocratic(spec.affiliation);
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
  if (kind === "mage") { spec.quintessence = avatarRating(spec); ensureEssence(spec); }
  return repair(spec).spec;
}
