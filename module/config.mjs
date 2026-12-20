/** Static rules data for Mage: The Ascension 20th Anniversary Edition. */
export const MTA = {};

MTA.attributes = {
  physical: ["strength", "dexterity", "stamina"],
  social: ["charisma", "manipulation", "appearance"],
  mental: ["perception", "intelligence", "wits"]
};
MTA.attributeLabels = {
  strength: "Strength", dexterity: "Dexterity", stamina: "Stamina",
  charisma: "Charisma", manipulation: "Manipulation", appearance: "Appearance",
  perception: "Perception", intelligence: "Intelligence", wits: "Wits"
};

/** The primary Abilities printed on the M20 character sheet. */
MTA.abilities = {
  talent: ["alertness", "art", "athletics", "awareness", "brawl", "empathy", "expression", "intimidation", "leadership", "streetwise", "subterfuge"],
  skill: ["craft", "drive", "etiquette", "firearms", "martialarts", "meditation", "melee", "research", "stealth", "survival", "technology"],
  knowledge: ["academics", "computer", "cosmology", "enigmas", "esoterica", "investigation", "law", "medicine", "occult", "politics", "science"]
};
MTA.abilityLabels = {
  alertness: "Alertness", art: "Art", athletics: "Athletics", awareness: "Awareness", brawl: "Brawl",
  empathy: "Empathy", expression: "Expression", intimidation: "Intimidation", leadership: "Leadership",
  streetwise: "Streetwise", subterfuge: "Subterfuge",
  craft: "Crafts", drive: "Drive", etiquette: "Etiquette", firearms: "Firearms", martialarts: "Martial Arts",
  meditation: "Meditation", melee: "Melee", research: "Research", stealth: "Stealth", survival: "Survival",
  technology: "Technology",
  academics: "Academics", computer: "Computer", cosmology: "Cosmology", enigmas: "Enigmas", esoterica: "Esoterica",
  investigation: "Investigation", law: "Law", medicine: "Medicine", occult: "Occult", politics: "Politics", science: "Science"
};
/** The Attribute an Ability is usually rolled with, offered first in the roll dialog (the player can change it). */
MTA.abilityAttribute = {
  alertness: "perception", art: "dexterity", athletics: "dexterity", awareness: "perception", brawl: "dexterity",
  empathy: "perception", expression: "charisma", intimidation: "manipulation", leadership: "charisma",
  streetwise: "manipulation", subterfuge: "manipulation",
  craft: "dexterity", drive: "dexterity", etiquette: "charisma", firearms: "dexterity", martialarts: "dexterity",
  meditation: "wits", melee: "dexterity", research: "intelligence", stealth: "dexterity", survival: "perception",
  technology: "intelligence",
  academics: "intelligence", computer: "intelligence", cosmology: "intelligence", enigmas: "intelligence",
  esoterica: "intelligence", investigation: "perception", law: "intelligence", medicine: "intelligence",
  occult: "intelligence", politics: "intelligence", science: "intelligence"
};
/** For an Ability item that isn't one of the standard ones: the usual Attribute for its group. */
MTA.abilityGroupAttribute = { talent: "wits", skill: "dexterity", knowledge: "intelligence" };
MTA.abilityGroupLabels = { talent: "Talents", skill: "Skills", knowledge: "Knowledges" };

MTA.spheres = ["correspondence", "entropy", "forces", "life", "matter", "mind", "prime", "spirit", "time"];
MTA.sphereLabels = {
  correspondence: "Correspondence", entropy: "Entropy", forces: "Forces", life: "Life", matter: "Matter",
  mind: "Mind", prime: "Prime", spirit: "Spirit", time: "Time"
};
/** Technocratic names for the three Spheres the Union understands differently (M20 p. 517). */
MTA.sphereTechLabels = { correspondence: "Data", prime: "Primal Utility", spirit: "Dimensional Science" };

/** Health chart (M20 p. 406). */
MTA.healthLevels = [
  { key: "bruised", label: "Bruised", penalty: 0 },
  { key: "hurt", label: "Hurt", penalty: -1 },
  { key: "injured", label: "Injured", penalty: -1 },
  { key: "wounded", label: "Wounded", penalty: -2 },
  { key: "mauled", label: "Mauled", penalty: -2 },
  { key: "crippled", label: "Crippled", penalty: -5 },
  { key: "incapacitated", label: "Incapacitated", penalty: null }
];
MTA.damageTypes = { bashing: "Bashing", lethal: "Lethal", aggravated: "Aggravated" };

/** Magick casting (M20 pp. 501-503). */
MTA.castingStyles = {
  coincidental: { label: "Coincidental", base: 3 },
  vulgar: { label: "Vulgar, no witnesses", base: 4 },
  witnessed: { label: "Vulgar, with Sleeper witnesses", base: 5 }
};

/** A selection of the Magickal Difficulty Modifiers chart, as quick toggles (M20 p. 503). */
MTA.magickModifiers = [
  { id: "instrument", label: "Using a specialty or unique instrument", value: -1 },
  { id: "resonance", label: "Resonance suits the Effect", value: -1 },
  { id: "research", label: "Research, preparation or extra time", value: -1 },
  { id: "node", label: "Working at a Node or in a friendly place", value: -1 },
  { id: "noFocus", label: "Working without a needed instrument", value: 1 },
  { id: "distracted", label: "Distracted or under pressure", value: 1 },
  { id: "badResonance", label: "Resonance opposes the Effect", value: 1 },
  { id: "domino", label: "Effect is implausible or far beyond the norm", value: 1 }
];

MTA.wonderKinds = {
  talisman: "Talisman", artifact: "Artifact", charm: "Charm", fetish: "Fetish", periapt: "Periapt",
  matrix: "Matrix", grimoire: "Grimoire", device: "Device", invention: "Invention", other: "Other"
};
/** Creature threat scale: how much of a fight it is for a starting cabal. */
MTA.creatureScales = { minion: "Minion (one of many)", threat: "Threat (a fair fight)", horror: "Horror (run, or plan)" };
MTA.powerKinds = { charm: "Spirit Charm", path: "Sorcerous Path", ritual: "Ritual", numina: "Numina / Psychic Phenomenon", power: "Other Power" };
MTA.armorSoaks = { bashing: "Bashing only", lethal: "Bashing and lethal", aggravated: "All damage (incl. aggravated)" };
MTA.weaponKinds = { brawl: "Brawl", melee: "Melee", thrown: "Thrown", ranged: "Ranged" };
MTA.meritCategories = { physical: "Physical", mental: "Mental", social: "Social", supernatural: "Supernatural", other: "Other" };
/** M20 p. 560: Resonance flavours (outward echoes of deeds) and, for groups that use it, Synergy flavours (cosmic energy flowing in). */
MTA.resonanceKinds = {
  devotional: "Devotional", elemental: "Elemental", stabilizing: "Stabilizing", temperamental: "Temperamental",
  dynamic: "Dynamic (Synergy)", entropic: "Entropic (Synergy)", static: "Static (Synergy)"
};

/** Paradox Backlash Roll chart (M20 p. 549): returns a short summary for the number of successes. */
MTA.backlashSummary = (successes, botch) => {
  if (botch) return "All Paradox points discharge harmlessly.";
  if (successes <= 0) return "No effect, but no Paradox discharges.";
  if (successes <= 5) return "Discharge 1 per success; one bashing die per success and a trivial Paradox Flaw.";
  if (successes <= 10) return "Discharge 1 per success; a bashing Burn (one die per success) or a minor Paradox Flaw.";
  if (successes <= 15) return "Discharge; a lethal Burn, or a significant Flaw, a Paradox spirit or a mild Quiet.";
  if (successes <= 20) return "Discharge; a lethal Burn and 1 permanent Paradox, or two of: severe Flaw, spirit, moderate Quiet, Paradox Realm.";
  return "Discharge; an aggravated Burn and one of: 2 permanent Paradox, a drastic Flaw, a spirit, severe Quiet, a Paradox Realm.";
};

MTA.label = (group, key) => {
  if (group === "attribute") return MTA.attributeLabels[key] ?? key;
  if (group === "ability") return MTA.abilityLabels[key] ?? key;
  if (group === "sphere") return MTA.sphereLabels[key] ?? key;
  return key;
};
