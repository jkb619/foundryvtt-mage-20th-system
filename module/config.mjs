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
/**
 * What each rank of a Sphere lets a mage do, in brief (the system's own summary, for the Cast Magick hover;
 * the core book has the full rules). Each rank includes the ones below it.
 */
MTA.sphereRanks = {
  correspondence: ["Sense space: distances, directions and what lies nearby; spot spatial distortions.",
    "Reach across space: see or hear a distant place, touch something far away, ward a small area.",
    "Step through space: move yourself (or small things) from place to place; open brief gateways.",
    "Move others and be in several places at once; join distant places together.",
    "Reshape space itself: fold, stretch or link places for long periods; affect huge areas."],
  entropy: ["Sense chance and decay: probabilities, flaws, weak points and the age of things.",
    "Nudge luck: tip the odds of events, games and simple machines one way or the other.",
    "Decay or mend objects and orderly systems: rust, break, jam or stabilise things that aren't alive.",
    "Bring decay to living things: sickness, ageing and wasting (or slow them).",
    "Touch the order of thought and spirit: unravel ideas, memories or minds; vast tides of fate."],
  forces: ["Sense energies: light, heat, sound, electricity, magnetism, motion and gravity.",
    "Control small forces already there: dim a light, deflect a blow, nudge a current.",
    "Turn one force into another and create small ones; move objects with kinetic force.",
    "Command great forces: lightning, fire, flight, heavy impacts and wide blasts.",
    "Forces on a massive scale: storms, quakes, cities' worth of power."],
  life: ["Sense life: health, species, injuries and illness in living things.",
    "Change simple life (plants, insects, simple creatures); heal or adjust your own body.",
    "Heal or harm other people and complex creatures; reshape your own body.",
    "Transform other living things, even into new shapes; deep, lasting changes.",
    "Create life and perfect transformations; reshape whole populations of living things."],
  matter: ["Sense matter: what things are made of, their structure and hidden contents.",
    "Shape and change simple materials into similar ones (wood to wood, metal to metal).",
    "Transmute one material into another, reshape freely and combine materials.",
    "Change a material's basic properties (solid, liquid, gas; weight, hardness).",
    "Matter on a grand scale: reshape buildings, landscapes or vast amounts at once."],
  mind: ["Sense minds and moods; perfect self-control and focus; do two things at once.",
    "Read surface thoughts and feelings; send simple messages and impressions.",
    "Telepathy: read deeper thoughts, speak mind to mind, plant illusions.",
    "Control others' minds and actions; travel out of the body.",
    "Rewrite personalities and memories; affect many minds together."],
  prime: ["Sense Quintessence: magick, Nodes, Tass and enchanted things.",
    "Channel Quintessence: fuel Effects, make Tass, fortify Patterns, make magick last.",
    "Make things from nothing (with the right Sphere); drain or charge Quintessence; enchant.",
    "Work with Patterns' raw energy: disenchant, strip magick, empower things permanently.",
    "Create, move or destroy Nodes; Quintessence on a world-changing scale."],
  spirit: ["Sense the spirit world: spirits, the Gauntlet's strength and Umbral echoes.",
    "Touch and talk with spirits; reach across the Gauntlet; strengthen or weaken it a little.",
    "Step into the Umbra; rouse sleeping spirits; pull things across the Gauntlet.",
    "Bind and command spirits; make fetishes; seal or tear the Gauntlet.",
    "Create or destroy spirits; travel the far Umbra; reshape the spirit world itself."],
  time: ["Perfect time sense; feel how time flows and where it is twisted.",
    "Look into the past or future of a place or thing.",
    "Speed up or slow down time for yourself or things; take extra actions.",
    "Stop time for others; set Effects to trigger later; hang time in loops.",
    "Travel through time in limited ways; freeze time widely; deep changes to its flow."]
};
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
