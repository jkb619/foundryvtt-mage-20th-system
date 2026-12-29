/** Static rules data for Mage: The Ascension 20th Anniversary Edition. */
import { t } from "./i18n.mjs";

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
  // M20 pp. 518-519: Basic Transmutation (one substance into another) is Matter 2; Alter Form 3; Complex Transmutation 4; Alter Properties 5.
  matter: ["Sense matter: what things are made of, their structure and hidden contents.",
    "Transmute one simple substance into another (lead to gold, wood to stone), keeping its shape and state; with Prime 2, conjure it from nothing.",
    "Reshape materials freely and change their state for a while (steel to fog, water to glass); fuse or tear them apart.",
    "Complex transmutation: radical changes and mixed materials; with other Spheres, conjure complex things.",
    "Substances beyond science: unknown materials, impossible properties, permanent changes of state."],
  mind: ["Sense minds and moods; perfect self-control and focus; do two things at once.",
    "Read surface thoughts and feelings; send simple messages and impressions.",
    "Telepathy: read deeper thoughts, speak mind to mind, plant illusions.",
    "Control others' minds and actions; travel out of the body.",
    "Rewrite personalities and memories; affect many minds together."],
  // M20 pp. 520-521: making Forces, Life or Matter from thin air is Prime 2 (Fuel Pattern); Channel Quintessence is Prime 3.
  prime: ["Sense Quintessence: magick, Nodes, Tass and enchanted things; absorb it into your own Pattern.",
    "Fuel Patterns: make Forces, Life or Matter from nothing (with that Sphere); strengthen things or make attacks aggravated.",
    "Channel Quintessence: draw it from Nodes and Tass; weapons of pure energy; Periapts and temporary Wonders.",
    "Drain or infuse energy: disintegrate objects, make Tass and permanent Wonders, tap Wellsprings.",
    "Draw or give life force; create Nodes; nullify Paradox; Quintessence from anywhere."],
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
/** Technocratic names for the three Spheres the Union understands differently (M20 p. 512). */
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
  { id: "noFocus", label: "Working without your usual instruments", value: 3 },
  { id: "distracted", label: "Distracted or under pressure", value: 1 },
  { id: "badResonance", label: "Resonance opposes the Effect", value: 1 },
  { id: "domino", label: "Domino Effect: a chain of coincidences (+1 per two after the first, p. 539)", value: 1 },
  { id: "outlandish", label: "Outlandish to godlike feat", value: 1 },
  { id: "sympathy", label: "Sympathetic link to the target (hair, blood, a treasured item)", value: -1 },
  { id: "unfamiliar", label: "Working with unfamiliar instruments", value: 2 },
  { id: "unfamiliarUsed", label: "Unfamiliar instruments you've got used to", value: 1 },
  { id: "needless", label: "Using instruments when you don't need to", value: -1 },
  { id: "mythic", label: "Manipulating Mythic Threads / hypernarrative", value: -1 },
  { id: "distant", label: "Distant or hidden target (Correspondence 3 ignores it)", value: 1 },
  { id: "juggling", label: "Juggling other Effects (+1 per two kept up)", value: 1 },
  { id: "avatar", label: "The Effect goes against the mage's Avatar", value: 1 },
  { id: "backTime", label: "Turning time backwards", value: 3 }
];

/* Charts of M20 pp. 502-504: what an Effect needs, and what a roll's successes reach. */
/** Magickal Feats: suggested base successes (the examples are short reminders, not the book's). */
MTA.magickFeats = [
  { n: 1, label: "Simple feat", hint: "a small trick on yourself: sharpen a sense, light a candle" },
  { n: 2, label: "Standard feat", hint: "heal yourself, a small fire, nudge someone's mood" },
  { n: 3, label: "Difficult feat", hint: "a fireball, a big change to yourself, touch another mind" },
  { n: 4, label: "Impressive feat", hint: "regrow a limb, a firestorm, reshape or command someone else" },
  { n: 5, label: "Mighty feat (5 to 10)", hint: "simple life, knock down walls, sway a crowd" },
  { n: 10, label: "Outlandish feat (10 to 20)", hint: "complex life, level a building, call things from beyond" },
  { n: 20, label: "Godlike feat (20+)", hint: "remake your own Pattern, burn a city, hordes and armies" }
];
/** Correspondence Sphere Ranges: successes for a distance, or for the sympathetic link it works through. */
MTA.correspondenceRanges = [
  { n: 1, range: "line of sight", link: "a body sample" },
  { n: 2, range: "a very familiar place", link: "a close possession or companion" },
  { n: 3, range: "a familiar place", link: "a possession or casual friend" },
  { n: 4, range: "a place visited once", link: "a casual acquaintance, or an object used once" },
  { n: 5, range: "a described place", link: "something or someone briefly touched or met" },
  { n: 6, range: "anywhere on Earth", link: "no connection" }
];
/** Teleportation Locations. */
MTA.teleportDestinations = [
  { n: 1, label: "within sight" }, { n: 2, label: "a very familiar place (home, Sanctum)" }, { n: 3, label: "a familiar place, or one just seen" },
  { n: 4, label: "a place visited briefly" }, { n: 5, label: "a place only heard of or seen described" }, { n: 6, label: "totally blind" }
];
/** Time Sphere Timelines (M20 p. 505): how far an Effect looks or reaches through time (not how long it lasts); years: the row's reach. */
MTA.timeSpans = [
  { n: 1, label: "within a year", years: 1 }, { n: 2, label: "five years", years: 5 }, { n: 3, label: "20 years", years: 20 }, { n: 4, label: "50 years", years: 50 },
  { n: 5, label: "100 years", years: 100 }, { n: 6, label: "500 years", years: 500 }, { n: 10, label: "1,000 years or more", years: Infinity }
];
/** The Timelines row (1-7) a span of time reaches: within a year is 1, 50 years 4, 1,000 years or more 7. */
MTA.timelineInterval = seconds => {
  const years = Math.abs(Number(seconds) || 0) / (365.25 * 86400);
  return MTA.timeSpans.findIndex(t => years <= t.years) + 1 || MTA.timeSpans.length;
};
/** The Gauntlet: its difficulty by place, and the successes a crossing needs. */
MTA.gauntletAreas = [
  { diff: 3, n: 1, label: "Node" }, { diff: 5, n: 2, label: "deep wilderness" }, { diff: 6, n: 3, label: "rural countryside" },
  { diff: 7, n: 4, label: "most urban areas" }, { diff: 8, n: 5, label: "downtown" }, { diff: 9, n: 5, label: "a Technocracy lab" }
];
/** Successes a Gauntlet crossing needs, from its rating. */
MTA.gauntletNeed = rating => rating <= 3 ? 1 : rating <= 5 ? 2 : rating <= 6 ? 3 : rating <= 7 ? 4 : 5;
/** Base Damage or Duration: what a roll's successes give (one or the other, not both). */
MTA.damageOrDuration = n => n <= 0 ? null : {
  damage: n === 1 ? 0 : n === 2 ? 2 : n * 2,
  duration: n <= 5 ? t(`MTA20.Config.Duration.Step${n}`) : t("MTA20.Config.Duration.Beyond")
};

/* Combat chart modifiers (M20 pp. 419, 446). */
/** Cover: the target's (harder to hit) and the shooter's own (harder to shoot from). */
MTA.targetCover = [
  { id: "none", diff: 0, label: "In the open" }, { id: "flat", diff: 1, label: "Lying flat (+1)" }, { id: "moving", diff: 1, label: "Moving (+1)" },
  { id: "wall", diff: 2, label: "Behind a wall (+2)" }, { id: "head", diff: 3, label: "Only head exposed (+3)" }
];
MTA.shooterCover = [
  { id: "none", diff: 0, label: "Standing in the open" }, { id: "flat", diff: 0, label: "Lying flat (no penalty)" }, { id: "moving", diff: 1, label: "Moving while firing (+1)" },
  { id: "wall", diff: 1, label: "Firing from behind a wall (+1)" }, { id: "head", diff: 2, label: "Only your head exposed (+2)" }
];

/** Book of Secrets Secondary Abilities (pp. 18-34), with short reminders of what each covers (not the book's text). */
MTA.secondaryAbilities = {
  talent: {
    Cooking: "Making good food from whatever's at hand", Diplomacy: "Smoothing over disputes and keeping the peace",
    Instruction: "Teaching others a skill or idea", Intrigue: "Reading and playing the hidden politics of a group",
    Intuition: "Gut feelings that turn out right", Mimicry: "Copying voices, accents and sounds",
    Negotiation: "Striking deals and haggling", Newspeak: "Corporate and bureaucratic doublespeak",
    Scan: "Taking in a scene at a glance", Scrounging: "Finding what you need among junk and odds and ends",
    Style: "Looking good and setting the tone"
  },
  skill: {
    "Blind Fighting": "Fighting without sight", Climbing: "Getting up walls, cliffs and ropes",
    Disguise: "Changing how you look to pass as someone else", Elusion: "Shaking a tail, slipping away",
    Escapology: "Getting out of bonds, locks and traps", "Fast-Draw": "Getting a weapon into play instantly",
    "Fast-Talk": "Talking your way past someone before they think", "Fencing / Kenjutsu": "Formal swordplay",
    "Fortune-Telling": "Readings that sound right (Technocrats: Assessment Analysis)", Gambling: "Games of chance and reading the table",
    Gunsmith: "Building, fixing and modifying firearms", "Heavy Weapons": "Mounted guns, launchers and other big weapons",
    Hunting: "Tracking and taking game", Hypnotism: "Trance and suggestion without magick",
    "Jury-Rigging": "Makeshift repairs that hold for now", "Microgravity Operations": "Working and moving in free fall",
    Misdirection: "Drawing eyes away from what matters", Networking: "Knowing someone who knows someone",
    Pilot: "Flying aircraft (specialties: helicopters, jets, jetpacks)", "Psychology": "Understanding minds (Technocrats: Psychoanalysis)",
    Security: "Locks, alarms and getting past them", "Speed-Reading": "Taking in text quickly", Swimming: "Moving and surviving in water"
  },
  knowledge: {
    "Conspiracy Theory": "The hidden patterns, real and imagined", "Chantry Politics": "The factions of a Chantry (Technocrats: Construct Politics)",
    "Covert Culture": "Spies, safehouses and tradecraft", "Cultural Savvy": "Getting along in other cultures",
    Helmsman: "Steering ships and boats", History: "The past and its lessons",
    "Power-Brokering": "Who holds power, and the price of it", Propaganda: "Shaping what people believe",
    Theology: "Religions, their doctrines and conflicts", "Unconventional Warfare": "Guerrilla fighting and dirty war",
    Vice: "The underworld of sex, drugs and gambling"
  }
};

/* Vehicles (M20 pp. 458-462). */
/**
 * Vehicle classes: mass = extra dice in a collision; shield = extra protection for the people inside; exposed = the
 * vehicle's Durability doesn't protect its rider; skill = the Ability that drives it; minSkill = dots needed under the
 * optional Minimum Driving Skill rule.
 */
MTA.vehicleClasses = {
  cycle: { label: "Cycle", mass: 0, shield: 0, exposed: true, skill: "drive", minSkill: 3 },
  car: { label: "Car", mass: 1, shield: 0, exposed: false, skill: "drive", minSkill: 1 },
  truck: { label: "Truck", mass: 3, shield: 3, exposed: false, skill: "drive", minSkill: 3 },
  military: { label: "Military vehicle", mass: 5, shield: 0, exposed: false, skill: "drive", minSkill: 3 },
  aircraft: { label: "Aircraft", mass: 0, shield: 0, exposed: false, skill: "pilot", minSkill: 1 },
  boat: { label: "Boat", mass: 0, shield: 0, exposed: false, skill: "helmsman", minSkill: 1 },
  other: { label: "Other", mass: 0, shield: 0, exposed: false, skill: "drive", minSkill: 0 }
};
/** The M20 vehicle charts' numbers (speeds in mph; "3x" means three times the rider's Strength). */
MTA.vehicleChart = [
  ["Unicycle", "cycle", "1x", "3x", 5, 1, 0, 1, 3], ["Mountain bike", "cycle", "3x", "8x", 5, 1, 0, 2, 4], ["Racing bike", "cycle", "4x", "10x", 6, 1, 0, 2, 3],
  ["Dirt bike", "cycle", 50, 80, 9, 1, 0, 4, 4], ["Light motorcycle", "cycle", 75, 130, 8, 1, 0, 2, 3], ["Touring motorcycle", "cycle", 90, 170, 5, 1, 1, 4, 4],
  ["Crotch rocket", "cycle", 100, 200, 7, 1, 0, 2, 3], ["Armed hypercycle", "cycle", 120, 250, 7, 1, 0, 5, 5, "#1"], ["ATV", "cycle", 30, 70, 5, 1, 0, 3, 5],
  ["Jeep", "car", 60, 80, 6, 1, 4, 4, 6, "#2"], ["Compact car", "car", 70, 130, 6, 1, 1, 3, 3], ["Midsize sedan", "car", 70, 120, 5, 1, 3, 3, 4],
  ["Station wagon", "car", 80, 120, 4, 1, 5, 3, 5], ["Sports car", "car", 130, 200, 9, 1, 1, 3, 4], ["Street racer", "car", 70, 240, 8, 1, 1, 4, 4],
  ["Cop car", "car", 80, 200, 7, 1, 3, 5, 5], ["Police interceptor", "car", 100, 250, 8, 1, 3, 5, 5], ["Spy supercar", "car", 100, 250, 10, 1, 1, 6, 5, "#2"],
  ["Limo", "truck", 70, 110, 4, 1, 5, 4, 6], ["Armored limo", "truck", 70, 100, 4, 1, 5, 8, 6, "#2"], ["Stretch car", "truck", 80, 100, 3, 1, 7, 3, 5],
  ["Pickup truck", "truck", 70, 110, 6, 1, 4, 3, 6], ["SUV or van", "truck", 60, 120, 6, 1, 7, 4, 7], ["Armored supervan", "truck", 50, 100, 5, 1, 3, 10, 10],
  ["Off-road truck", "truck", 60, 90, 5, 1, 3, 4, 7], ["Hummer", "truck", 80, 120, 5, 1, 5, 5, 8, "#2"], ["Armored car", "truck", 60, 80, 4, 1, 5, 10, 10],
  ["RV", "truck", 60, 80, 3, 1, 5, 3, 8], ["Bus", "truck", 60, 100, 3, 1, 20, 4, 8], ["Large truck", "truck", 60, 110, 4, 1, 1, 4, 6],
  ["Heavy truck", "truck", 60, 100, 4, 1, 5, 6, 8], ["18-wheeler", "truck", 70, 110, 4, 1, 1, 5, 8],
  ["APC", "military", 30, 60, 4, 2, 11, 12, 15, "#2"], ["Riot tank", "military", 30, 50, 3, 2, 0, 10, 15, "riot"],
  ["Light tank", "military", 20, 30, 2, 4, 0, 18, 18, "light tank", 15], ["Heavy tank", "military", 30, 50, 2, 4, 0, 22, 25, "heavy tank", 20],
  ["Hot air balloon", "aircraft", "wind", "wind", 0, 1, 3, 4, 4], ["Jetpack", "aircraft", 100, 250, 10, 1, 0, 4, 4, "", 0, "jetpack"],
  ["Ornithopter", "aircraft", 120, 200, 10, 1, 0, 4, 2], ["Gyrocopter", "aircraft", 70, 150, 5, 1, 0, 3, 3, "", 0, "gyro"],
  ["News copter", "aircraft", 140, 220, 6, 1, 1, 4, 6], ["Large helicopter", "aircraft", 150, 250, 6, 2, 4, 5, 6],
  ["Attack chopper", "aircraft", 180, 280, 9, 3, 0, 12, 10, "attack chopper"], ["Military utility helicopter", "aircraft", 180, 280, 7, 3, 10, 8, 10, "utility"],
  ["Black helicopter", "aircraft", 200, 400, 10, 2, 0, 13, 13, "black"], ["Small prop plane", "aircraft", 110, 170, 5, 1, 3, 5, 6],
  ["Medium prop plane", "aircraft", 180, 230, 4, 2, 10, 6, 8], ["Large prop plane", "aircraft", 300, 400, 3, 2, 50, 6, 10],
  ["Business jet", "aircraft", 350, 450, 4, 2, 20, 8, 15], ["Fighter jet", "aircraft", "Mach 2", "Mach 2.5", 7, 1, 0, 8, 15, "fighter"]
].map(([name, cls, safe, max, maneuver, crew, passengers, durability, structure, arms = "", sides = 0, special = ""]) => ({
  name, cls, safe: String(safe), max: String(max), maneuver, crew, passengers, durability, sides, structure,
  exposed: special === "jetpack" || special === "gyro" || cls === "cycle",
  skill: special === "jetpack" ? "jetpack" : MTA.vehicleClasses[cls].skill,
  weapons: ({
    "#1": "Any two of: twin .30 cal machine guns (diff 6, 12 dice, rate 5, 800 yd, 100 shots), an oil-slick jet (−6 to pursuers' Drive), a smoke jet (−4 to pursuers' Perception and Drive), six rockets (diff 8, 15 dice, 3,000 yd), a 30 mm cannon (diff 7, 15 dice, rate 8, 1,200 yd)",
    "#2": "Civilian: none. Military: twin .30 cal machine guns, a 30 mm cannon, a .50 cal machine gun (diff 7, 12 dice, rate 5, 1,000 yd), a grenade launcher (diff 6, 400 yd) or a TOW rocket (diff 6, 16 dice, 2,500 yd)",
    riot: "Two grenade launchers (gas), two .30 cal machine guns and a battering ram; can be sealed",
    "light tank": "105 mm cannon (diff 7, 20 dice, 1,200 yd), two .50 cal machine guns, two grenade launchers; can be sealed",
    "heavy tank": "120 mm cannon (diff 7, 30 dice, 2,000 yd), three .50 cal machine guns, four grenade launchers; can be sealed",
    "attack chopper": "30 mm cannon, 16 TOW missiles, 16 rockets",
    utility: "Two .30 cal machine guns, or two 30 mm cannons, or six rockets and two .30 cal machine guns",
    black: "Two .30 cal machine guns, two 30 mm cannons, 12 rockets, 16 TOW missiles; a stealth mode",
    fighter: "20 mm cannon (diff 7, 15 dice, rate 3, 1,000 yd), missiles (diff 8, 15 to 20 dice), smart bombs (diff 6, 40 dice)"
  })[arms] ?? ""
}));
/** Crashes (M20 p. 459): the vehicle's Durability + 1 die per 10 mph + its class's mass, bashing. */
MTA.ramDice = (v, mph) => Math.max(0, (v.durability ?? 0) + Math.floor(Math.max(0, mph) / 10) + (MTA.vehicleClasses[v.cls]?.mass ?? 0));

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
  if (botch) return t("MTA20.Config.Backlash.Botch");
  if (successes <= 0) return t("MTA20.Config.Backlash.None");
  if (successes <= 5) return t("MTA20.Config.Backlash.UpTo5");
  if (successes <= 10) return t("MTA20.Config.Backlash.UpTo10");
  if (successes <= 15) return t("MTA20.Config.Backlash.UpTo15");
  if (successes <= 20) return t("MTA20.Config.Backlash.UpTo20");
  return t("MTA20.Config.Backlash.Over20");
};

/* -------------------------------------------- */
/*  Sorcerers (M20 Sorcerer)                     */
/* -------------------------------------------- */

/**
 * Hedge magic and psychic phenomena for unAwakened sorcerers (M20 Sorcerer). Kept apart from mage magick: sorcerers
 * have no Arete, Spheres or Paradox. Scales are summarised in our own words; numbers follow the book.
 */
MTA.sorcerer = {
  /** The general Aspects (M20 Sorcerer pp. 13-14): what each dot buys. One success per dot. */
  aspects: {
    area: { label: "Area", scale: ["a 1-foot radius", "a 3-foot radius", "a 6-foot radius", "a 12-foot radius", "a 25-foot radius"] },
    damage: { label: "Damage / Healing", scale: ["up to 2 dice", "up to 4 dice", "up to 6 dice", "up to 8 dice", "up to 10 dice"], note: "Lethal; 2 extra successes make it aggravated." },
    distance: { label: "Distance", scale: ["a few feet", "about 20 feet", "up to 100 feet", "up to half a mile", "up to five miles"] },
    duration: { label: "Duration", scale: ["a few minutes", "one scene", "a day or two", "a couple of weeks", "several months"] },
    targets: { label: "Number of Targets", scale: ["one", "two", "up to 10", "up to 50", "hundreds"] },
    metaphysical: { label: "Metaphysical Weight", scale: ["small animals, the least spirits", "large animals, weak spirits and ghosts", "people, most spirits and ghosts, minor angels and demons", "ghouls, Kinfolk, other sorcerers, powerful spirits", "vampires, werewolves, mages, fae, Incarnae and their like"] },
    // Passengers 4 and 5 (p. 13) say "two passengers" and "three passengers"; read, like dot 3, as you plus two or three others.
    passengers: { label: "Passengers", scale: ["yourself, nothing else", "yourself and a little gear", "you and one person", "you and two people", "you and three people"] },
    range: { label: "Range", scale: ["touch", "under 10 feet", "under 25 feet", "about 50 feet", "within 150 feet"] },
    sympathy: { label: "Sympathetic Connection", scale: ["touching them", "their True Name", "part of their body", "a prized possession", "anything they own"] },
    speed: { label: "Travel Speed", scale: ["about three times walking pace", "driving speed", "driving with no limits", "miles in seconds", "instant"] },
    weight: { label: "Weight", scale: ["under an ounce", "a few pounds", "up to 100 pounds", "up to 1,000 pounds", "a car or an elephant"] }
  },
  /** Sleeper witnesses take successes away (M20 Sorcerer p. 15). 11-19 isn't printed: treated like 6-10. */
  witnesses: [{ max: 0, loss: 0, label: "none" }, { max: 1, loss: 1, label: "1" }, { max: 5, loss: 2, label: "2-5" }, { max: 19, loss: 3, label: "6-19" },
    { max: 100, loss: 4, label: "20-100" }, { max: Infinity, loss: 5, label: "more than 100" }],
  /** Hedge magic: Path level + 4; psychic phenomena: level + 3; never below 3 (pp. 8, 12, 54). */
  pathDifficulty: 4, psychicDifficulty: 3, floor: 3,
  /** Character creation (p. 104): Attributes, Abilities (none above 3), Backgrounds, Numina, Willpower, freebies. */
  creation: { attributes: [6, 4, 3], abilities: [11, 7, 4], abilityCap: 3, backgrounds: 5, numina: 5, willpower: 5, freebies: 21 },
  /** Freebie point costs (p. 105). */
  freebies: { attribute: 5, ability: 2, numina: 7, ritual: 3, background: 1, willpower: 1 },
  /** Experience costs (p. 105). */
  xp: { newAbility: 3, newNumina: 7, secondaryNumina: 21, willpower: 1, ability: 2, affinityPath: 6, attribute: 4, numina: 7, background: 3 },
  /** Backgrounds a sorcerer may take (p. 104), plus Artifact (p. 106); by alignment, more. */
  backgrounds: ["Allies", "Alternate Identity", "Arcane", "Cloaking", "Backup", "Blessing", "Certification", "Contacts", "Cult", "Demesne", "Destiny", "Fame",
    "Familiar", "Companion", "Influence", "Library", "Mentor", "Past Lives", "Patron", "Rank", "Resources", "Spies", "Status", "Totem", "Artifact"],
  backgroundsTradition: ["Chantry", "Node", "Retainers", "Sanctum"],
  backgroundsTechnocracy: ["Construct", "Hypercram", "Enhancement", "Node", "Requisitions", "Laboratory", "Secret Weapons"],
  styles: { hedge: "Hedge magic (Paths)", psychic: "Psychic phenomena", both: "Both (Secondary Numina)" },
  /** How each Path or phenomenon looks on the map: the Sphere effects it borrows (first = lead). Unknown names: Prime. */
  looks: {
    "alchemy": ["matter", "life"], "conjuration": ["matter", "forces"], "conveyance": ["correspondence"], "divination": ["time", "correspondence"],
    "ephemera": ["spirit"], "enchantment": ["prime", "matter"], "fascination": ["mind"], "fortune": ["entropy"], "healing": ["life"],
    "hellfire": ["forces", "entropy"], "illusion": ["mind", "forces"], "maelstroms": ["forces", "mind"], "necromancy": ["spirit", "entropy"],
    "necronics": ["forces", "spirit"], "oneiromancy": ["mind", "spirit"], "quintessence manipulation": ["prime"], "shadows": ["entropy", "forces"],
    "shapeshifting": ["life"], "starlight": ["prime", "time"], "summoning, binding, and warding": ["spirit", "correspondence"], "weather control": ["forces"],
    "animal psychics": ["life", "mind"], "anti-psychic": ["entropy", "mind"], "astral projection": ["mind", "spirit"], "biocontrol": ["life"],
    "channeling": ["spirit"], "clairvoyance": ["correspondence"], "cyberkinesis": ["forces", "matter"], "cyberpathy": ["mind", "forces"],
    "ectoplasmic generation": ["spirit", "matter"], "mind shields": ["mind"], "precognition": ["time"], "psychic healing": ["life"],
    "psychic hypnosis": ["mind"], "psychic invisibility": ["mind", "entropy"], "psychic vampirism": ["prime", "entropy"], "psychokinesis": ["forces"],
    "psychometry": ["time", "matter"], "psychoportation": ["correspondence"], "pyrokinesis": ["forces"], "shadow": ["entropy"], "synergy": ["mind", "correspondence"],
    "telepathy": ["mind"]
  },
  pathNames: ["Alchemy", "Conjuration", "Conveyance", "Divination", "Enchantment", "Ephemera", "Fascination", "Fortune", "Healing", "Hellfire", "Illusion",
    "Maelstroms", "Necromancy", "Necronics", "Oneiromancy", "Quintessence Manipulation", "Shadows", "Shapeshifting", "Starlight", "Summoning, Binding, and Warding", "Weather Control"],
  /** Each Path's usual Ability (the compendium's choice; a sorcerer may use another). */
  pathAbility: { Alchemy: "esoterica", Conjuration: "occult", Conveyance: "occult", Divination: "occult", Enchantment: "craft", Ephemera: "cosmology",
    Fascination: "subterfuge", Fortune: "occult", Healing: "medicine", Hellfire: "occult", Illusion: "art", Maelstroms: "art", Necromancy: "occult",
    Necronics: "technology", "Quintessence Manipulation": "meditation", Shadows: "occult", Shapeshifting: "occult", Starlight: "cosmology",
    "Summoning, Binding, and Warding": "occult", "Weather Control": "occult" },
  phenomenonNames: ["Animal Psychics", "Anti-Psychic", "Astral Projection", "Biocontrol", "Channeling", "Clairvoyance", "Cyberkinesis", "Cyberpathy", "Ectoplasmic Generation",
    "Mind Shields", "Precognition", "Psychic Healing", "Psychic Hypnosis", "Psychic Invisibility", "Psychic Vampirism", "Psychokinesis", "Psychometry", "Psychoportation",
    "Pyrokinesis", "Shadow", "Synergy", "Telepathy"],
  ritualBoosts: { rank: "Cast as if the Path were one rank higher", successes: "Bonus successes equal to the Path's Ability", unique: "A unique effect" }
};

MTA.label = (group, key) => {
  if (group === "attribute") return MTA.attributeLabels[key] ?? key;
  if (group === "ability") return MTA.abilityLabels[key] ?? key;
  if (group === "sphere") return MTA.sphereLabels[key] ?? key;
  if (group === "meritCategory") return MTA.meritCategories[key] ?? key;
  return key;
};

/* -------------------------------------------- */
/*  Localization                                 */
/* -------------------------------------------- */

/** The tables whose labels are localized (below), as English deep copies. */
const EN_TABLES = ["attributeLabels", "abilityLabels", "abilityGroupLabels", "sphereLabels", "sphereTechLabels", "sphereRanks", "healthLevels",
  "damageTypes", "castingStyles", "magickModifiers", "magickFeats", "correspondenceRanges", "teleportDestinations", "timeSpans", "gauntletAreas",
  "targetCover", "shooterCover", "secondaryAbilities", "vehicleClasses", "vehicleChart", "wonderKinds", "creatureScales", "powerKinds", "armorSoaks",
  "weaponKinds", "meritCategories", "resonanceKinds", "sorcerer"];
/**
 * MTA.en: the English labels, whatever Foundry's language (the same shape as the tables: MTA.en.attributeLabels,
 * MTA.en.sphereLabels…). For text that goes into AI instructions or context, and for matching AI output or stored
 * text against a label: the AI side stays English.
 */
MTA.en = structuredClone(Object.fromEntries(EN_TABLES.map(k => [k, MTA[k]])));
MTA.en.label = (group, key) => {
  if (group === "attribute") return MTA.en.attributeLabels[key] ?? key;
  if (group === "ability") return MTA.en.abilityLabels[key] ?? key;
  if (group === "sphere") return MTA.en.sphereLabels[key] ?? key;
  return key;
};

/** A key's last part from a name ("Blind Fighting" → "BlindFighting"). */
const slug = s => String(s).replace(/[^A-Za-z0-9]+/g, "");

/**
 * Replace the tables' shown text in place with the text in Foundry's language (called once, at the i18nInit hook;
 * CONFIG.MTA is the same object). Keys, ids and numbers stay as they are, so every consumer keeps working; MTA.en keeps
 * the English. `lookup(key, english)` gives the text for a key (the default: game.i18n; a missing key keeps the English).
 */
export function localizeConfig(lookup = (key, en) => { const s = t(key); return s === key ? en : s; }) {
  const obj = (table, prefix, name = k => k) => { for (const k of Object.keys(table)) if (typeof table[k] === "string") table[k] = lookup(`${prefix}.${name(k)}`, table[k]); };
  const rows = (list, prefix, idOf, fields) => list.forEach((r, i) => {
    for (const [field, suffix] of fields) if (typeof r[field] === "string") r[field] = lookup(`${prefix}.${idOf(r, i)}${suffix}`, r[field]);
  });
  obj(MTA.attributeLabels, "MTA20.Attribute");
  obj(MTA.abilityLabels, "MTA20.Ability");
  obj(MTA.abilityGroupLabels, "MTA20.AbilityGroup");
  obj(MTA.sphereLabels, "MTA20.Sphere");
  obj(MTA.sphereTechLabels, "MTA20.SphereTech");
  for (const [k, ranks] of Object.entries(MTA.sphereRanks)) ranks.forEach((r, i) => { ranks[i] = lookup(`MTA20.SphereRank.${k}.Rank${i + 1}`, r); });
  rows(MTA.healthLevels, "MTA20.Health", r => r.key, [["label", ""]]);
  obj(MTA.damageTypes, "MTA20.Damage");
  for (const [k, v] of Object.entries(MTA.castingStyles)) v.label = lookup(`MTA20.Config.CastingStyle.${k}`, v.label);
  rows(MTA.magickModifiers, "MTA20.Config.MagickModifier", r => r.id, [["label", ""]]);
  rows(MTA.magickFeats, "MTA20.Config.MagickFeat.Feat", r => r.n, [["label", ".Label"], ["hint", ".Hint"]]);
  rows(MTA.correspondenceRanges, "MTA20.Config.Correspondence", r => r.n, [["range", ".Range"], ["link", ".Link"]]);
  rows(MTA.teleportDestinations, "MTA20.Config.Teleport.Destination", r => r.n, [["label", ""]]);
  rows(MTA.timeSpans, "MTA20.Config.TimeSpan.Span", r => r.n, [["label", ""]]);
  rows(MTA.gauntletAreas, "MTA20.Config.GauntletArea.Difficulty", r => r.diff, [["label", ""]]);
  rows(MTA.targetCover, "MTA20.Config.TargetCover", r => r.id, [["label", ""]]);
  rows(MTA.shooterCover, "MTA20.Config.ShooterCover", r => r.id, [["label", ""]]);
  // Secondary Abilities: the names stay English (they become item names and are matched); their reminders are localized.
  for (const [g, list] of Object.entries(MTA.secondaryAbilities)) obj(list, `MTA20.Config.SecondaryAbility.${g}`, slug);
  for (const [k, v] of Object.entries(MTA.vehicleClasses)) v.label = lookup(`MTA20.Config.VehicleClass.${k}`, v.label);
  obj(MTA.wonderKinds, "MTA20.Config.WonderKind");
  obj(MTA.creatureScales, "MTA20.Config.CreatureScale");
  obj(MTA.powerKinds, "MTA20.Config.PowerKind");
  obj(MTA.armorSoaks, "MTA20.Config.ArmorSoak");
  obj(MTA.weaponKinds, "MTA20.Config.WeaponKind");
  obj(MTA.meritCategories, "MTA20.Config.MeritCategory");
  obj(MTA.resonanceKinds, "MTA20.Config.ResonanceKind");
  const S = MTA.sorcerer;
  for (const [k, a] of Object.entries(S.aspects)) {
    a.label = lookup(`MTA20.Config.Sorcerer.Aspect.${k}.Label`, a.label);
    a.scale.forEach((x, i) => { a.scale[i] = lookup(`MTA20.Config.Sorcerer.Aspect.${k}.Scale${i + 1}`, x); });
    if (a.note) a.note = lookup(`MTA20.Config.Sorcerer.Aspect.${k}.Note`, a.note);
  }
  rows(S.witnesses, "MTA20.Config.Sorcerer.Witnesses.Row", (r, i) => i, [["label", ""]]);
  obj(S.styles, "MTA20.Config.Sorcerer.Style");
  obj(S.ritualBoosts, "MTA20.Config.Sorcerer.RitualBoost");
  return MTA;
}
