/**
 * Rules tests: the system's rules maths checked in plain Node, no Foundry needed (seconds to run).
 *
 *   node --test dev/rules-test.mjs
 *
 * Foundry's globals are replaced by a minimal stand-in so the modules load; dice come from a queue of faces.
 * Each test names the M20 page it checks. Add tests here for any new rules maths.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

/* ---------------- a minimal Foundry stand-in ---------------- */
// Foundry's localization, in English, from lang/en.json (so the modules' text reads as it does in the game).
import { readFileSync as readI18n } from "node:fs";
const EN = JSON.parse(readI18n(new URL("../lang/en.json", import.meta.url), "utf8"));
const enText = key => key.split(".").reduce((o, k) => (o && typeof o === "object" ? o[k] : undefined), EN);
const EN_I18N = { lang: "en", translations: EN, has: k => typeof enText(k) === "string",
  localize: k => typeof enText(k) === "string" ? enText(k) : k,
  format: (k, data = {}) => { const s = enText(k); return typeof s === "string" ? s.replace(/{[^}]+}/g, m => data[m.slice(1, -1)]) : k; } };
const stub = () => {
  const fn = function () {};
  return new Proxy(fn, {
    get: (t, k) => k === "prototype" ? {} : k === Symbol.toPrimitive ? () => "" : k === "then" ? undefined : stub(),
    apply: () => stub(), construct: () => stub()
  });
};
const SETTINGS = { era: "modern", paradoxRule: "m20", dividingSuccesses: false, optionalRules: {} };
globalThis.foundry = new Proxy({ utils: { escapeHTML: s => String(s), randomID: () => "x".repeat(16), getProperty: (o, p) => p.split(".").reduce((a, k) => a?.[k], o) } },
  { get: (t, k) => t[k] ?? stub() });
globalThis.game = { settings: { get: (ns, k) => SETTINGS[k], set: async (ns, k, v) => { SETTINGS[k] = v; }, register: () => {}, registerMenu: () => {} }, user: { isGM: true, id: "u1", targets: new Set() }, i18n: EN_I18N, actors: [], messages: [],
  time: { worldTime: 0, set: async t => { game.time.worldTime = t; } }, scenes: { active: null, get: () => null } };
// Document classes the modules extend, chat messages (kept so a test can read what was posted), and a bare DOM template.
globalThis.Actor = class {}; globalThis.Item = class {}; globalThis.Combat = class {};
const POSTED = [];
globalThis.ChatMessage = { implementation: { getSpeaker: () => ({}), getWhisperRecipients: () => [],
  create: async d => { const m = { id: `m${POSTED.length}`, ...d, update: async u => Object.assign(m, u) }; POSTED.push(m); return m; } } };
globalThis.document = { createElement: () => ({ innerHTML: "", content: { querySelector: () => null, querySelectorAll: () => [], firstElementChild: { insertAdjacentHTML() {} } } }) };
globalThis.fromUuidSync = () => null;
/** Run a test body with some world settings changed, then put them back. */
const withSettings = async (o, fn) => { const old = { ...SETTINGS }; Object.assign(SETTINGS, o); try { return await fn(); } finally { for (const k of Object.keys(SETTINGS)) delete SETTINGS[k]; Object.assign(SETTINGS, old); } };
globalThis.Hooks = { on: () => {}, once: () => {}, callAll: () => {} };
globalThis.CONFIG = { Dice: {} };
globalThis.ui = { notifications: { warn: () => {}, info: () => {}, error: () => {} } };
globalThis.canvas = { scene: null, tokens: { controlled: [] } };
let FACES = [];
globalThis.Roll = class { constructor(f) { this.n = Number(String(f).split("d")[0]) || 0; } async evaluate() { this.dice = [{ results: Array.from({ length: this.n }, () => ({ result: FACES.length ? FACES.shift() : 5 })) }]; return this; } };
const roll = (faces, o) => { FACES = [...faces]; return P.evaluatePool({ pool: faces.length, ...o }); };

const { MTA } = await import("../module/config.mjs");
const P = await import("../module/dice/pool.mjs");
const R = await import("../module/dice/rolls.mjs");
const V = await import("../module/dice/vehicles.mjs");
const C = await import("../module/dice/conditions.mjs");
const Chase = await import("../module/apps/chase.mjs");
const Cue = await import("../module/apps/cue-plan.mjs");

/* ---------------- the dice pool (M20 pp. 386-391) ---------------- */
test("successes: dice at or above the difficulty", async () => {
  const r = await roll([8, 6, 5, 2], { difficulty: 6 });
  assert.equal(r.successes, 2); assert.equal(r.outcome, "success");
});
test("each 1 cancels a success (the rule of one)", async () => {
  const r = await roll([8, 7, 1], { difficulty: 6 });
  assert.equal(r.successes, 1);
});
test("no successes and a 1 is a botch", async () => {
  const r = await roll([4, 3, 1], { difficulty: 6 });
  assert.equal(r.botch, true); assert.equal(r.outcome, "botch");
});
test("successes cancelled down to none is a failure, not a botch", async () => {
  const r = await roll([8, 1, 1], { difficulty: 6 });
  assert.equal(r.botch, false); assert.equal(r.outcome, "failure");
});
test("Willpower: one automatic success that prevents a botch", async () => {
  const r = await roll([4, 1], { difficulty: 6, willpower: true });
  assert.equal(r.botch, false); assert.equal(r.successes, 1);
});
test("a specialty makes a 10 count twice", async () => {
  const r = await roll([10, 7], { difficulty: 6, specialty: true });
  assert.equal(r.successes, 3);
});
test("damage and soak rolls ignore 1s", async () => {
  const r = await roll([8, 1, 1], { difficulty: 6, ignoreOnes: true });
  assert.equal(r.successes, 1); assert.equal(r.botch, false);
});
test("difficulty 11: rolled at 10, one extra success needed (Difficulties Above 10)", async () => {
  const r = await roll([10, 10], { difficulty: 11 });
  assert.equal(r.difficulty, 10); assert.equal(r.successes, 1); assert.equal(r.extraNeeded, 1); assert.equal(r.minSuccesses, 2);
  assert.equal((await roll([10, 4], { difficulty: 11 })).outcome, "failure", "one success isn't enough at difficulty 11");
});
test("successes needed: short of it is a failure", async () => {
  const r = await roll([8, 8, 2], { difficulty: 6, needed: 3 });
  assert.equal(r.outcome, "failure");
});

/* ---------------- magick (M20 pp. 501-504, 546-547) ---------------- */
test("casting difficulty: highest Sphere + 3 coincidental, + 4 vulgar, + 5 witnessed", () => {
  assert.equal(R.magickDifficulty({ highest: 3, style: "coincidental" }).diff, 6);
  assert.equal(R.magickDifficulty({ highest: 3, style: "vulgar" }).diff, 7);
  assert.equal(R.magickDifficulty({ highest: 3, style: "witnessed" }).diff, 8);
});
test("modifiers are capped at ±3", () => {
  assert.equal(R.magickDifficulty({ highest: 2, style: "coincidental", mods: 6 }).diff, 8);
});
test("Quintessence: no more than 3 below the base, never below 3", () => {
  assert.equal(R.magickDifficulty({ highest: 4, style: "vulgar", quintessence: 5 }).diff, 5);
  assert.equal(R.magickDifficulty({ highest: 1, style: "coincidental", quintessence: 3 }).diff, 3);
});
test("Paradox: vulgar success 1; vulgar botch 1 + highest; coincidental botch = highest", () => {
  assert.equal(R.paradoxGained({ style: "vulgar", highest: 3, outcome: "success" }), 1);
  assert.equal(R.paradoxGained({ style: "vulgar", highest: 3, outcome: "botch" }), 4);
  assert.equal(R.paradoxGained({ style: "coincidental", highest: 3, outcome: "botch" }), 3);
  assert.equal(R.paradoxGained({ style: "coincidental", highest: 3, outcome: "success" }), 0);
});
test("Base Damage or Duration chart", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(n => MTA.damageOrDuration(n).damage), [0, 2, 6, 8, 10, 12]);
  assert.equal(MTA.damageOrDuration(3).duration, "one day");
});
test("Dividing Successes: 1 per extra target, 1 per 2 health levels, 1 per duration step", () => {
  assert.equal(R.divideCost({ targets: 2, damage: 6, duration: 0 }), 5);
});
test("Successes needed: the largest of feat, Correspondence, Time and the Gauntlet", () => {
  const lv = MTA.spheres.map(k => ({ correspondence: 2, time: 1 })[k] ?? 0);
  assert.equal(R.successesNeeded({ "need.feat": 3, "need.corr": "4", "need.time": 2 }, lv).n, 4);
  assert.equal(R.successesNeeded({ "need.feat": 2, "need.corr": "t6" }, lv).n, 6);
  assert.equal(R.successesNeeded({ "need.feat": 1, gauntlet: true, gauntletRating: 8 }, lv).n, 5);
  // Correspondence's reach only counts when the Effect uses Correspondence.
  assert.equal(R.successesNeeded({ "need.feat": 2, "need.corr": "5" }, MTA.spheres.map(() => 0)).n, 2);
});

/* ---------------- combat (M20 pp. 410-421, 446) ---------------- */
test("damage pool: weapon + Strength + extra successes + called shot", () => {
  const actor = { system: { attributes: { strength: { value: 3 } } } };
  const knife = { name: "Knife", system: { damage: { base: 1, strength: true, type: "lethal" } } };
  assert.equal(R.damagePool(actor, knife, 3, 2).pool, 3 + 1 + 2 + 2);
});
test("conditions add up by kind", () => {
  const c = C.readConditions({ "cond.0.on": true, "cond.0.value": 2, "cond.0.kind": "diff", "cond.0.label": "Rain", "cond.1.on": true, "cond.1.value": -1, "cond.1.kind": "dice", "cond.1.label": "Tired", "cond.2.on": false, "cond.2.value": 3, "cond.2.kind": "diff" });
  assert.equal(c.diff, 2); assert.equal(c.dice, -1);
});
test("cover chart: target and shooter", () => {
  assert.equal(MTA.targetCover.find(c => c.id === "head").diff, 3);
  assert.equal(MTA.shooterCover.find(c => c.id === "moving").diff, 1);
});

/* ---------------- vehicles (M20 pp. 457-462) ---------------- */
test("ramming: Durability + 1 die per 10 mph + mass", () => {
  assert.equal(MTA.ramDice({ durability: 3, cls: "car" }, 50), 9);
  assert.equal(MTA.ramDice({ durability: 4, cls: "truck" }, 50), 12);
});
test("speeds: numbers, multiples of Strength, or not numbers", () => {
  assert.equal(V.speedValue("70"), 70);
  assert.equal(V.speedValue("3x", { system: { attributes: { strength: { value: 3 } } } }), 9);
  assert.equal(V.speedValue("Mach 2"), null);
});
test("the vehicle chart is complete", () => {
  assert.equal(MTA.vehicleChart.length, 50);
  for (const v of MTA.vehicleChart) { assert.ok(v.durability >= 0 && v.structure > 0, v.name); assert.ok(MTA.vehicleClasses[v.cls], v.name); }
});
test("vehicle protection: Durability (+3 for trucks); none for exposed riders", () => {
  assert.equal(V.cover({ cls: "truck", durability: 4 }), 7);
  assert.equal(V.cover({ cls: "cycle", durability: 4, exposed: true }), 0);
});

/* ---------------- Sphere sounds ---------------- */
const Snd = await import("../module/apps/sphere-sound.mjs");
test("Sphere sounds: the lead Sphere's voice; botch and fizzle win; vulgar louder", () => {
  assert.equal(Snd.soundPlan({ spheres: ["mind", "forces"] }).slot, "mind");
  assert.equal(Snd.soundPlan({ spheres: ["mind"], botch: true }).slot, "botch");
  assert.equal(Snd.soundPlan({ spheres: ["mind"], fizzle: true }).slot, "fizzle");
  assert.equal(Snd.soundPlan({ spheres: [] }).slot, "prime");
  assert.ok(Snd.soundPlan({ spheres: ["forces"], style: "vulgar" }).gain > Snd.soundPlan({ spheres: ["forces"], style: "coincidental" }).gain);
  assert.ok(Snd.soundPlan({ spheres: ["forces"], style: "witnessed" }).gain > Snd.soundPlan({ spheres: ["forces"], style: "vulgar" }).gain);
});

test("sorcery sounds: hedge magic drones, psychic powers ring; each Path and power has its own slot and accent", () => {
  const hell = Snd.sorcerySoundPlan({ kind: "path", name: "Hellfire", looks: ["forces", "entropy"] });
  assert.equal(hell.base, "hedge"); assert.equal(hell.slot, "path:hellfire"); assert.equal(hell.accent, "furnace");
  const rite = Snd.sorcerySoundPlan({ kind: "ritual", name: "Conveyance", looks: ["correspondence"] });
  assert.equal(rite.ritual, true); assert.equal(rite.accent, "correspondence"); assert.ok(rite.seconds > hell.seconds);
  const tele = Snd.sorcerySoundPlan({ kind: "psychic", name: "Telepathy", looks: ["mind"] });
  assert.equal(tele.base, "psychic"); assert.equal(tele.slot, "psychic:telepathy"); assert.equal(tele.accent, "mind");
  assert.equal(Snd.sorcerySoundPlan({ kind: "psychic", name: "Telepathy", looks: ["mind"], botch: true }).accent, "botch");
  // Every Path and phenomenon has a look to colour it and give its accent.
  for (const n of [...MTA.sorcerer.pathNames, ...MTA.sorcerer.phenomenonNames]) assert.ok(MTA.sorcerer.looks[n.toLowerCase()], n);
});

/* ---------------- chases ---------------- */
test("chase rolls are keyed without dots (a flag would nest dotted keys)", () => {
  assert.equal(Chase.rollKey("Scene.a.Token.b.Actor.c").includes("."), false);
  assert.notEqual(Chase.rollKey("Actor.x"), Chase.rollKey("Actor.y"));
});
test("a chase leg moves the lead by the difference, at most 2", () => {
  assert.deepEqual(Chase.legOutcome({ lead: 3, quarry: 4, pursuers: 1 }), { shift: 2, lead: 5, done: null });
  assert.equal(Chase.legOutcome({ lead: 1, quarry: 0, pursuers: 3 }).done, "caught");
  assert.equal(Chase.legOutcome({ lead: 5, quarry: 2, pursuers: 1 }).done, "escaped");
  assert.equal(Chase.legOutcome({ lead: 3, quarry: 1, pursuers: 1, last: true }).done, "caught");
});

/* ---------------- cues: when a made cue is out of date ---------------- */
test("cues: a made cue goes out of date when what it was made from changes", () => {
  const voice = { kind: "voice", origin: "ai", text: "Midnight at the Suds.", prompt: "arrival", speaker: "" };
  const made = { ...voice, src: "mta20-cues/a.mp3", madeFrom: Cue.cueSignature(voice) };
  assert.equal(Cue.cueStatus(made), "ready");
  assert.equal(Cue.cueStatus({ ...made, text: "Midnight at the Suds.  " }), "ready", "spacing alone doesn't count");
  assert.equal(Cue.cueStatus({ ...made, text: "Noon at the Suds." }), "stale");
  assert.equal(Cue.cueStatus({ ...made, speaker: "Actor.x" }), "stale", "a new speaker");
  assert.equal(Cue.cueStatus({ ...made, prompt: "something else" }), "ready", "a voice is made from its words, not the description");
  const sfx = { kind: "sound", origin: "ai", prompt: "a door slams", seconds: 4 };
  const sMade = { ...sfx, src: "x.mp3", madeFrom: Cue.cueSignature(sfx) };
  assert.equal(Cue.cueStatus({ ...sMade, seconds: 8 }), "stale", "a new length");
  assert.equal(Cue.cueStatus({ ...sMade, origin: "file", prompt: "changed" }), "ready", "a file cue is never out of date");
  assert.equal(Cue.cueStatus({ kind: "image", origin: "ai", prompt: "x" }), "missing");
});

test("cues: what making one needs, and file kinds", () => {
  assert.deepEqual(Cue.cueNeeds({ kind: "voice", text: "" }), ["voice", "text"], "a voice with no words needs the text AI to write them");
  assert.deepEqual(Cue.cueNeeds({ kind: "voice", text: "Hello." }), ["voice"]);
  assert.deepEqual(Cue.cueNeeds({ kind: "image" }), ["images"]);
  assert.deepEqual(Cue.cueNeeds({ kind: "video" }), ["video"]);
  assert.equal(Cue.cueCantMake({ kind: "sound", prompt: "" }) !== null, true);
  assert.equal(Cue.cueCantMake({ kind: "voice", text: "", prompt: "say hi" }), null);
  assert.equal(Cue.kindOfFile("sounds/dice.wav"), "sound");
  assert.equal(Cue.kindOfFile("clips/a.webm"), "video");
  assert.equal(Cue.kindOfFile("maps/a.webp"), "image");
  assert.match(Cue.cueFileName("The Laundromat!", "mp3"), /^the-laundromat-[a-z0-9]+\.mp3$/);
});

/* ======================================================================================================== */
/*  The rules maths against the book's numbers (M20 printed page numbers). Notes in our own words.          */
/* ======================================================================================================== */
const Cast = await import("../module/dice/cast.mjs");
const Combat = await import("../module/dice/combat.mjs");
const Extras = await import("../module/dice/combat-extras.mjs");
const Nat = await import("../module/dice/natural.mjs");
const Turn = await import("../module/dice/turn.mjs");
const Clock = await import("../module/apps/clock.mjs");
const Trip = await import("../module/apps/timetravel.mjs");
const Opt = await import("../module/rules/optional-rules.mjs");
const { MageData } = await import("../module/data/actor-models.mjs");
const { MtaActor } = await import("../module/documents/documents.mjs");
game.mta20 = { rolls: R };

/** A character's prepared data (health track, wound penalty, effective Arete), as Foundry would derive it. */
function sheet({ bashing = 0, lethal = 0, aggravated = 0, extra = 0, arete = 3, wp = 5, wpNow = wp, paradox = 0, permanent = 0, quint = 0,
  stamina = 2, dex = 3, per = 2, str = 2, athletics = 2, firearms = 3, mook = false, type = "mage", soak = {} } = {}) {
  const sys = Object.create(MageData.prototype);
  const attributes = Object.fromEntries(Object.values(MTA.attributes).flat().map(k => [k, { value: 2, spec: "" }]));
  Object.assign(attributes, { stamina: { value: stamina, spec: "" }, dexterity: { value: dex, spec: "" }, perception: { value: per, spec: "" }, strength: { value: str, spec: "" } });
  const abilities = Object.fromEntries(Object.values(MTA.abilities).flat().map(k => [k, { value: 0, spec: "" }]));
  Object.assign(abilities, { athletics: { value: athletics, spec: "" }, firearms: { value: firearms, spec: "" } });
  Object.assign(sys, { health: { bashing, lethal, aggravated, extra }, attributes, abilities, arete, willpower: { value: wpNow, max: wp },
    spheres: Object.fromEntries(MTA.spheres.map(k => [k, { value: 0, spec: "" }])), wheel: { quintessence: quint, paradox, permanent },
    soak: { lethal: false, aggravated: false, bonus: 0, ...soak } });
  sys.parent = { type, flags: { mta20: { mook } } };
  sys.prepareDerivedData();
  return sys;
}
let actorSeq = 0;
/** An actor around a sheet: items, flags, update. */
function actorOf(sys, { type = "mage", items = [], flags = {} } = {}) {
  const a = { id: `a${++actorSeq}`, uuid: `Actor.t${actorSeq}`, name: `Test ${actorSeq}`, type, system: sys, items, flags, isOwner: false, sheet: null, apps: {},
    statuses: new Set(), getFlag: (ns, k) => flags[k] ?? null, setFlag: async (ns, k, v) => { flags[k] = v; }, unsetFlag: async (ns, k) => { delete flags[k]; },
    update: async () => {}, getActiveTokens: () => [] };
  items.get = id => items.find(i => i.id === id);
  return a;
}
const armour = (name, rating, soaks = "lethal") => ({ type: "armor", name, system: { equipped: true, rating, soaks, penalty: 0 } });

/* ---------------- dice: degrees of success (M20 p. 387) ---------------- */
test("degrees of success: one Marginal up to five or more Phenomenal (p. 387)", async () => {
  const names = [];
  for (let n = 1; n <= 6; n++) names.push((await roll(Array(n).fill(8), { difficulty: 6 })).degree);
  assert.deepEqual(names, ["Marginal", "Moderate", "Complete", "Exceptional", "Phenomenal", "Phenomenal"]);
});

/* ---------------- casting difficulty (M20 pp. 501-503, 537) ---------------- */
test("base casting difficulty for each style and highest Sphere 1 to 5 (p. 502 chart)", () => {
  for (let h = 1; h <= 5; h++) {
    assert.equal(R.magickDifficulty({ highest: h, style: "coincidental" }).base, h + 3);
    assert.equal(R.magickDifficulty({ highest: h, style: "vulgar" }).base, h + 4);
    assert.equal(R.magickDifficulty({ highest: h, style: "witnessed" }).base, h + 5);
  }
});
test("net modifiers stop at -3 as well as +3 (p. 503 notes)", () => {
  const d = R.magickDifficulty({ highest: 4, style: "vulgar", mods: -7 });
  assert.equal(d.capped, -3); assert.equal(d.diff, 5);
});
test("difficulty never below 3, even with every bonus (p. 501)", () => {
  assert.equal(R.magickDifficulty({ highest: 1, style: "coincidental", mods: -3 }).diff, 3);
  assert.equal(R.magickDifficulty({ highest: 1, style: "coincidental", mods: -3, quintessence: 3, boost: 3 }).diff, 3);
});
test("Quintessence: -1 per point, three points at most below the base (p. 537)", () => {
  const at = q => R.magickDifficulty({ highest: 3, style: "vulgar", quintessence: q }).diff;
  assert.deepEqual([0, 1, 2, 3, 4].map(at), [7, 6, 5, 4, 4]);
  assert.equal(R.magickDifficulty({ highest: 3, style: "vulgar" }).usefulQ, 3, "the dialog's hint: three points are worth spending");
});
test("Quintessence can also pay off penalties: +2 in modifiers and 5 points ends 3 below the base (p. 537 example)", () => {
  const d = R.magickDifficulty({ highest: 4, style: "vulgar", mods: 2, quintessence: 5 });
  assert.equal(d.base, 8); assert.equal(d.diff, 5); assert.equal(d.usefulQ, 5);
  assert.equal(R.magickDifficulty({ highest: 4, style: "vulgar", mods: 2, quintessence: 6 }).diff, 5, "a sixth point buys nothing");
});
test("Quintessence spent in a turn: no more than the Avatar rating, nor than the mage holds (p. 332)", () => {
  assert.equal(Cast.usableQuintessence(5, 2, 10), 2, "Avatar 2 spends two points a turn");
  assert.equal(Cast.usableQuintessence(3, 5, 1), 1);
  assert.equal(Cast.usableQuintessence(-2, 5, 5), 0);
});
test("violence enhancing magick: up to -3 from the attack's successes, never below 3 (p. 445 chart)", () => {
  assert.equal(R.magickDifficulty({ highest: 3, style: "coincidental", boost: 2 }).diff, 4);
  assert.equal(R.magickDifficulty({ highest: 3, style: "coincidental", boost: 5 }).diff, 3);
  assert.equal(R.magickDifficulty({ highest: 4, style: "witnessed", quintessence: 3, boost: 3 }).diff, 3, "the floor of 3 still holds");
});
test("violence and Quintessence each have their own -3 maximum (p. 445 chart; Quintessence p. 332)", () => {
  // Highest Sphere 5, witnessed: base 10. Quintessence takes it to 7 at most; the violence bonus a further 3, to 4.
  const at = (quintessence, boost, mods = 0) => R.magickDifficulty({ highest: 5, style: "witnessed", quintessence, boost, mods }).diff;
  assert.equal(at(3, 0), 7);
  assert.equal(at(3, 3), 4, "both at their full -3: six below the base");
  assert.equal(at(5, 5), 4, "neither goes past its own -3");
  assert.equal(at(0, 3), 7, "the violence bonus alone");
  assert.equal(at(5, 3, 2), 4, "Quintessence pays off +2 in penalties, then its -3; violence then its own -3");
});
test("difficulty past 10: one extra success per point over 10 (the worked example in Difficulties Above 10)", async () => {
  const d = R.magickDifficulty({ highest: 5, style: "witnessed", mods: 3 }).diff;
  assert.equal(d, 13);
  // 10 needs 1, 11 needs 2, 12 needs 3, 13 needs 4 (+5 over needs 6). The p. 503 chart note reads one fewer; the system follows the example.
  assert.deepEqual([10, 11, 12, 13].map(x => 1 + P.overTenExtra(x)), [1, 2, 3, 4]);
  for (const [over, least] of [[1, 2], [2, 3], [3, 4], [5, 6]]) {
    assert.equal((await roll(Array(least).fill(10), { difficulty: 10 + over })).outcome, "success", `+${over} with ${least}`);
    if (least > 1) assert.equal((await roll(Array(least - 1).fill(10), { difficulty: 10 + over })).outcome, "failure", `+${over} with ${least - 1}`);
  }
  const r = await roll([10, 10, 10, 10, 2], { difficulty: d });
  assert.equal(r.outcome, "success"); assert.equal(r.successes, 1); assert.equal(r.minSuccesses, 4);
  assert.equal((await roll([10, 10, 10, 10, 10], { difficulty: d })).successes, 2, "successes past the fourth count");
  // An Effect needing 3 successes at difficulty 12 needs 5 in all.
  assert.equal((await roll(Array(5).fill(10), { difficulty: 12, needed: 3 })).outcome, "success", "12 with a 3-success Effect: 5 is enough");
  assert.equal((await roll(Array(4).fill(10), { difficulty: 12, needed: 3 })).outcome, "failure", "12 with a 3-success Effect: 4 is short");
});
test("Thresholds option (ceiling 9): its own description, never stacked on the over-10 count", async () => {
  const OR = await import("../module/rules/optional-rules-data.mjs");
  const all = Object.values(OR).flat().filter(x => x && typeof x === "object");
  const th = all.find(x => x.id === "thresholds");
  assert.ok(th, "the Thresholds option exists");
  // Difficulty 11 against a ceiling of 9 is a threshold of 2: three successes, one per point over the ceiling (as the over-10 count does over 10).
  assert.match(th.mechanics, /each point of difficulty over 9/);
  // The dice code has one over-the-cap count only (over 10); Thresholds adds no second count to rolls.
  const src = (await import("node:fs")).readFileSync(new URL("../module/dice/pool.mjs", import.meta.url), "utf8");
  assert.equal((src.match(/overTenExtra\(/g) || []).length, 2, "one definition, one use in evaluatePool");
  assert.ok(!/threshold/i.test(src.replace(/\/\*[\s\S]*?\*\//g, "")), "no Thresholds maths in the pool");
});

/* ---------------- Arete and the casting pool (M20 pp. 329, 540) ---------------- */
test("permanent Willpower below Arete limits the casting dice (p. 329, Zafira's example)", () => {
  assert.equal(sheet({ arete: 4, wp: 5 }).effectiveArete, 4);
  assert.equal(sheet({ arete: 4, wp: 3, wpNow: 1 }).effectiveArete, 3, "permanent Willpower 3, not the 1 left to spend");
  assert.equal(R.resolveTrait(actorOf(sheet({ arete: 5, wp: 3 })), "arete").value, 3);
});
test("low permanent Willpower also limits the Spheres a casting can use (p. 329, Zafira's example)", () => {
  // Arete 4, permanent Willpower 3: Forces 4 is cast as Forces 3 until Willpower is back to 4.
  const low = sheet({ arete: 4, wp: 3 });
  assert.equal(Cast.willpowerSphereLimit(low), 3);
  assert.equal(Cast.willpowerSphereLimit(sheet({ arete: 4, wp: 5 })), null, "Willpower at or above Arete limits nothing");
  const forces = MTA.spheres.indexOf("forces"), prime = MTA.spheres.indexOf("prime");
  const asked = MTA.spheres.map(k => ({ forces: 4, prime: 2 })[k] ?? 0);
  const { lv, cut } = Cast.limitSpheres(asked, Cast.willpowerSphereLimit(low));
  assert.equal(lv[forces], 3); assert.equal(lv[prime], 2);
  assert.deepEqual(cut, [{ index: forces, from: 4, to: 3 }]);
  // The difficulty follows the Sphere as cast: Forces 3 vulgar is 7, not 8.
  assert.equal(R.magickDifficulty({ highest: Math.max(...lv), style: "vulgar" }).diff, 7);
  assert.deepEqual(Cast.limitSpheres(asked, null).lv, asked, "no limit, no change");
});
test("a ritual has permanent Willpower + Arete rolls at most (p. 540: Willpower 7, Arete 4 is 11)", () => {
  assert.equal(Cast.ritualMaxRolls({ willpower: { max: 7, value: 2 }, arete: 4 }), 11);
});

/* ---------------- successes needed (M20 pp. 502, 504-505) ---------------- */
test("Magickal Feats: suggested successes from simple to godlike (p. 502)", () => {
  assert.deepEqual(MTA.magickFeats.map(f => f.n), [1, 2, 3, 4, 5, 10, 20]);
  assert.equal(R.successesNeeded({ "need.feat": 4 }, MTA.spheres.map(() => 0)).n, 4);
});
test("Correspondence ranges and teleport destinations run 1 to 6 successes (p. 504)", () => {
  assert.deepEqual(MTA.correspondenceRanges.map(r => r.n), [1, 2, 3, 4, 5, 6]);
  assert.equal(MTA.correspondenceRanges[0].range, "line of sight"); assert.equal(MTA.correspondenceRanges[5].range, "anywhere on Earth");
  assert.deepEqual(MTA.teleportDestinations.map(r => r.n), [1, 2, 3, 4, 5, 6]);
});
test("Time Sphere Timelines: a year, 5, 20, 50, 100, 500, then 1,000+ at 10 successes (p. 505)", () => {
  assert.deepEqual(MTA.timeSpans.map(t => t.n), [1, 2, 3, 4, 5, 6, 10]);
  const lv = MTA.spheres.map(k => (k === "time" ? 2 : 0));
  assert.equal(R.successesNeeded({ "need.feat": 1, "need.time": 4 }, lv).n, 4);
  assert.equal(R.successesNeeded({ "need.feat": 1, "need.time": 4 }, MTA.spheres.map(() => 0)).n, 1, "only when the Effect uses Time");
});
test("Gauntlet Ratings: difficulty and successes per place (p. 505)", () => {
  assert.deepEqual(MTA.gauntletAreas.map(g => [g.diff, g.n]), [[3, 1], [5, 2], [6, 3], [7, 4], [8, 5], [9, 5]]);
  for (const g of MTA.gauntletAreas) assert.equal(MTA.gauntletNeed(g.diff), g.n, g.label);
});

/* ---------------- damage and duration (M20 p. 504) ---------------- */
test("Base Damage or Duration: durations, and successes x 2 from six on", () => {
  assert.deepEqual([1, 2, 3, 4, 5].map(n => MTA.damageOrDuration(n).duration), ["one turn", "one scene", "one day", "one story", "six months"]);
  assert.equal(MTA.damageOrDuration(7).damage, 14);
  assert.equal(MTA.damageOrDuration(0), null, "no successes, no Effect");
});
test("dividing successes: extra targets, pairs of damage levels, duration steps (p. 504 optional rule)", () => {
  assert.equal(R.divideCost({ targets: 3 }), 3);
  assert.equal(R.divideCost({ damage: 2 }), 1);
  assert.equal(R.divideCost({ damage: 3 }), 2, "an odd level still costs a whole success");
  assert.equal(R.divideCost({ duration: 2 }), 2, "one scene to one day is two steps from one turn");
});
test("dividing successes: the duration steps run on past six months to the Storyteller's option and permanent (p. 504 chart)", () => {
  // One success a step: scene 1, day 2, story 3, six months 4, Storyteller's option 5, permanent 6.
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(d => R.divideCost({ duration: d })), [1, 2, 3, 4, 5, 6]);
  assert.equal(R.divideCost({ duration: 9 }), 6, "permanent is the last step");
  assert.equal(Cast.DIV_MAX_STEP, 6);
  assert.deepEqual([4, 5, 6].map(Cast.divDurationName), ["Six months", "Storyteller's option", "Permanent, at the Storyteller's option"]);
  assert.equal(R.divideCost({ targets: 1, damage: 2, duration: 6 }), 8);
});
test("dividing successes is an optional rule, off until the Storyteller turns it on", async () => {
  assert.equal(Opt.ruleOn("dividing-successes"), false);
  await withSettings({ dividingSuccesses: true }, () => assert.equal(Opt.ruleOn("dividing-successes"), true));
});

/* ---------------- Paradox (M20 pp. 501-502, 548-550) ---------------- */
test("Paradox chart for highest Sphere 1 to 5: success and botch by style (p. 502)", () => {
  for (let h = 1; h <= 5; h++) {
    const g = (style, outcome) => R.paradoxGained({ style, highest: h, outcome });
    assert.equal(g("coincidental", "success"), 0); assert.equal(g("vulgar", "success"), 1); assert.equal(g("witnessed", "success"), 1);
    assert.equal(g("coincidental", "botch"), h); assert.equal(g("vulgar", "botch"), 1 + h); assert.equal(g("witnessed", "botch"), 2 + 2 * h);
  }
});
test("a failed vulgar Effect still takes its Paradox; a failed coincidental one doesn't (p. 501)", () => {
  assert.equal(R.paradoxGained({ style: "vulgar", highest: 3, outcome: "failure" }), 1);
  assert.equal(R.paradoxGained({ style: "witnessed", highest: 3, outcome: "failure" }), 1);
  assert.equal(R.paradoxGained({ style: "coincidental", highest: 3, outcome: "failure" }), 0);
});
test("optional Revised Paradox: a vulgar success costs a point per dot, +1 witnessed; botches unchanged (p. 550)", async () => {
  await withSettings({ paradoxRule: "revised" }, () => {
    assert.equal(Opt.ruleOn("paradox-revised"), true);
    assert.equal(R.paradoxGained({ style: "vulgar", highest: 4, outcome: "success" }), 4, "the book's Time 4 example");
    assert.equal(R.paradoxGained({ style: "witnessed", highest: 4, outcome: "success" }), 5);
    assert.equal(R.paradoxGained({ style: "coincidental", highest: 4, outcome: "success" }), 0);
    assert.equal(R.paradoxGained({ style: "vulgar", highest: 4, outcome: "botch" }), 5);
    // Our reading: the option speaks only of successes, so a failed vulgar Effect keeps the main rule's 1.
    assert.equal(R.paradoxGained({ style: "vulgar", highest: 4, outcome: "failure" }), 1);
  });
  assert.equal(Opt.ruleOn("paradox-revised"), false);
});
test("rote Paradox text follows the world's Paradox rule", async () => {
  assert.equal(R.roteParadox("vulgar", 3).short, "vulgar · 1 Paradox");
  assert.equal(R.roteParadox("coincidental", 3).short, "coincidental · botch 3 Paradox");
  await withSettings({ paradoxRule: "revised" }, () => assert.equal(R.roteParadox("vulgar", 3).short, "vulgar · 3 Paradox (4 witnessed)"));
});
test("Paradox Backlash Roll chart tiers (p. 549)", () => {
  const s = n => MTA.backlashSummary(n, false);
  assert.match(MTA.backlashSummary(3, true), /harmlessly/);
  assert.match(s(0), /no Paradox discharges/);
  assert.match(s(5), /trivial/); assert.match(s(6), /minor/);
  assert.match(s(10), /bashing/); assert.match(s(11), /lethal/);
  assert.match(s(15), /mild Quiet/); assert.match(s(16), /1 permanent Paradox/);
  assert.match(s(20), /lethal/); assert.match(s(21), /aggravated/); assert.match(s(21), /2 permanent Paradox/);
});
test("countermagick: difficulty 7 by the main text, 8 with the Revised Paradox option (p. 545)", async () => {
  const mage = actorOf(sheet(), { type: "mage" });
  assert.equal(Turn.defencesFor(mage).countermagick.difficulty, 7);
  // The p. 445 summary chart prints 8; p. 545 explains the editions and suggests 7, which the system uses.
  await withSettings({ paradoxRule: "revised" }, () => assert.equal(Turn.defencesFor(mage).countermagick.difficulty, 8));
  assert.equal(Turn.defencesFor(actorOf(sheet(), { type: "mortal" })).countermagick, undefined, "mages only");
});

/* ---------------- Paradox fading, healing and downtime (M20 pp. 320, 331, 406-408, 549) ---------------- */
const HOUR = 3600, DAY = 86400, WEEK = 7 * DAY;
const downtime = (o, seconds, opts) => Clock.downtimeFor(actorOf(sheet(o), opts?.items ? { items: opts.items } : {}), seconds, opts);
test("Healing chart: three lethal levels take 1 + 3 + 7 = 11 days (p. 408 example)", () => {
  assert.equal(downtime({ lethal: 3 }, 11 * DAY - 1).heal.lethal, 2, "a moment short leaves the last level");
  const r = downtime({ lethal: 3 }, 11 * DAY);
  assert.equal(r.heal.lethal, 3); assert.equal(r.progress, 0);
});
test("Healing chart: two more bashing levels (at Wounded and Mauled) add 1 + 3 hours, healed first (p. 408 example)", () => {
  const r = downtime({ lethal: 3, bashing: 2 }, 4 * HOUR);
  assert.deepEqual(r.heal, { bashing: 2, lethal: 0, aggravated: 0 });
  assert.equal(downtime({ lethal: 3, bashing: 2 }, 4 * HOUR + 11 * DAY).heal.lethal, 3);
});
test("Healing chart: each lethal level's time by its row, Bruised to Incapacitated (p. 406)", () => {
  // From a full track the worst level heals first: 5 months, then 3, 2, 1 month, a week, 3 days and a day.
  const months = [150, 90, 60, 30, 7, 3, 1];
  let t = 0;
  months.forEach((d, i) => { t += d * DAY; assert.equal(downtime({ lethal: 7 }, t).heal.lethal, i + 1, `after ${t / DAY} days`); });
});
test("Healing chart: bashing by the hour, 12 for Incapacitated down to 1 for Bruised to Wounded (p. 406)", () => {
  assert.equal(downtime({ bashing: 7 }, 12 * HOUR).heal.bashing, 1);
  assert.equal(downtime({ bashing: 7 }, (12 + 6 + 3) * HOUR).heal.bashing, 3);
  assert.equal(downtime({ bashing: 7 }, (12 + 6 + 3 + 4) * HOUR).heal.bashing, 7);
});
test("aggravated damage heals on the lethal row times (p. 407)", () => {
  assert.equal(downtime({ aggravated: 1 }, DAY).heal.aggravated, 1);
  assert.equal(downtime({ aggravated: 2 }, 3 * DAY).heal.aggravated, 1, "the worse level, Hurt, takes three days");
});
test("time part-way through a level is kept for later", () => {
  const r = downtime({ lethal: 2 }, 2 * DAY);
  assert.equal(r.heal.lethal, 0); assert.equal(r.progress, 2 * DAY);
});
test("without medical care: bashing at Wounded or worse and lethal at Injured or worse don't heal (p. 408)", () => {
  assert.equal(downtime({ bashing: 3 }, 10 * HOUR, { care: false }).heal.bashing, 3, "Injured and better heal alone");
  const b = downtime({ bashing: 4 }, 10 * HOUR, { care: false });
  assert.equal(b.heal.bashing, 0); assert.match(b.blocked, /wounded/);
  assert.equal(downtime({ lethal: 2 }, 4 * DAY, { care: false }).heal.lethal, 2);
  assert.match(downtime({ lethal: 3 }, 30 * DAY, { care: false }).blocked, /injured/);
  assert.equal(downtime({ lethal: 3 }, 30 * DAY).heal.lethal, 3, "with care it heals");
});
test("Willpower: a point per day's sleep, up to the permanent rating (p. 331)", () => {
  assert.equal(downtime({ wp: 6, wpNow: 1 }, 3 * DAY).wp, 3);
  assert.equal(downtime({ wp: 6, wpNow: 4 }, 5 * DAY).wp, 2);
  assert.equal(downtime({ wp: 6, wpNow: 1 }, 20 * HOUR).wp, 0, "not a full day");
});
test("Paradox under 5 fades a point a week; 5 or more doesn't; permanent Paradox stays (p. 549)", () => {
  assert.equal(downtime({ paradox: 4 }, 2 * WEEK).paradox, 2);
  assert.equal(downtime({ paradox: 3 }, 5 * WEEK).paradox, 3);
  assert.equal(downtime({ paradox: 5 }, 5 * WEEK).paradox, 0);
  assert.equal(downtime({ paradox: 3, permanent: 2 }, 5 * WEEK).paradox, 1, "only the point above the permanent two");
  // Fixed: a pool of 6 with 2 permanent is still 6, too many to fade (it used to fade on the 4 above the permanent).
  assert.equal(downtime({ paradox: 6, permanent: 2 }, 5 * WEEK).paradox, 0);
});
const bg = (name, value) => ({ type: "background", name, system: { value } });
test("a Node: 2 Quintessence per dot each week by default, half free and half Tass (p. 320)", async () => {
  const items = [bg("Node", 3), bg("Avatar", 10)];
  const r = downtime({ quint: 0 }, 2 * WEEK, { items });
  assert.equal(r.quint, 6); assert.equal(r.tass, 6);
  assert.equal(downtime({ quint: 0 }, 6 * DAY, { items }).quint, 0, "not a full week");
  await withSettings({ nodeQuintessence: 5 }, () => assert.equal(downtime({}, WEEK, { items }).tass, 7));
});
test("a Node's free Quintessence fills the wheel only up to the Avatar rating, the storage limit (p. 332)", () => {
  const items = [bg("Node", 3), bg("Avatar", 4)];
  assert.equal(Clock.avatarRating({ items }), 4);
  const r = downtime({ quint: 0 }, 2 * WEEK, { items });
  assert.equal(r.quint, 4, "six free points, room for four"); assert.equal(r.tass, 6, "the Tass half is kept whole");
  assert.equal(downtime({ quint: 3 }, WEEK, { items }).quint, 1);
  assert.equal(downtime({ quint: 6 }, WEEK, { items }).quint, 0, "already above the Avatar rating: nothing added, nothing lost");
  assert.equal(downtime({ quint: 0 }, WEEK, { items: [bg("Node", 3)] }).quint, 0, "no Avatar, nowhere to store it");
  // Paradox still takes its boxes on the shared wheel (p. 331): Avatar 10, Paradox 18 leaves room for two.
  const big = [bg("Node", 5), bg("Avatar", 10)];
  assert.equal(downtime({ quint: 0, paradox: 18 }, WEEK, { items: big }).quint, 2);
  // Paradox under 5 that fades in the same downtime frees its boxes first.
  assert.equal(Clock.quintRoom(actorOf(sheet({ quint: 15, paradox: 4 }), { items: [bg("Avatar", 20)] }), 2), 3);
});

/* ---------------- health and wounds (M20 pp. 406-407, 414) ---------------- */
test("Health chart: dice penalty and status at each level (p. 406)", () => {
  const rows = [0, 1, 2, 3, 4, 5, 6].map(n => { const h = sheet({ lethal: n }); return [h.health.status, h.woundPenalty]; });
  assert.deepEqual(rows, [["Healthy", 0], ["Bruised", 0], ["Hurt", -1], ["Injured", -1], ["Wounded", -2], ["Mauled", -2], ["Crippled", -5]]);
  const inc = sheet({ lethal: 7 });
  assert.equal(inc.health.status, "Incapacitated"); assert.equal(inc.health.incapacitated, true);
  assert.equal(sheet({ lethal: 8 }).health.status, "Dead");
});
test("Health chart: movement at each level (p. 406)", () => {
  assert.equal(sheet({ bashing: 2 }).health.move, "");
  assert.equal(sheet({ bashing: 3 }).health.move, "half normal movement");
  assert.equal(sheet({ bashing: 4 }).health.move, "no running");
  assert.match(sheet({ bashing: 5 }).health.move, /3 yards/);
  assert.match(sheet({ bashing: 6 }).health.move, /1 yard/);
  assert.equal(sheet({ bashing: 7 }).health.move, "cannot move");
});
test("the track fills aggravated, then lethal, then bashing from the top", () => {
  const h = sheet({ bashing: 1, lethal: 1, aggravated: 1 }).health;
  assert.deepEqual(h.levels.slice(0, 4).map(l => l.state), ["aggravated", "lethal", "bashing", ""]);
  assert.equal(h.status, "Injured", "three levels filled");
});
test("the recovery note adds up the chart (p. 408 example: 11 days and 4 hours)", () => {
  assert.match(sheet({ lethal: 3, bashing: 2 }).health.healText, /11 days and 4 hours/);
});
test("bashing on a full track turns into lethal; worse damage pushes lesser off (p. 406)", () => {
  const dmg = (h, n, type) => MtaActor.prototype._damageChanges.call({ system: { health: { bashing: 0, lethal: 0, aggravated: 0, max: 7, ...h } } }, n, type);
  assert.deepEqual(dmg({ bashing: 7 }, 1, "bashing"), { "system.health.bashing": 6, "system.health.lethal": 1, "system.health.aggravated": 0 });
  assert.deepEqual(dmg({ bashing: 6, lethal: 1 }, 1, "lethal"), { "system.health.bashing": 5, "system.health.lethal": 2, "system.health.aggravated": 0 });
  assert.deepEqual(dmg({ lethal: 7 }, 1, "aggravated"), { "system.health.bashing": 0, "system.health.lethal": 6, "system.health.aggravated": 1 });
  assert.deepEqual(dmg({}, 3, "bashing"), { "system.health.bashing": 3, "system.health.lethal": 0, "system.health.aggravated": 0 });
});
test("mooks: four health levels, Healthy, Hurt -1, Wounded -2, Crippled -5 (p. 414); a mage is never a mook", () => {
  const m = n => sheet({ lethal: n, mook: true, type: "mortal" });
  assert.equal(m(0).health.max, 4);
  assert.deepEqual([1, 2, 3].map(n => m(n).woundPenalty), [0, -1, -2]);
  assert.equal(m(4).health.status, "Out of the fight");
  assert.equal(sheet({ mook: true, type: "mage" }).health.max, 7);
});
test("the wound penalty goes into a roll's conditions, and not into soak or Arete (p. 406)", () => {
  const a = actorOf(sheet({ lethal: 4 }));
  const w = C.autoConditions(a).find(c => c.id === "wounds");
  assert.equal(w.kind, "dice"); assert.equal(w.value, -2);
  assert.match(w.hint, /Not for soak or Arete/);
});

/* ---------------- combat: attacks, damage and soak (M20 pp. 410-419, 445-448) ---------------- */
const pistol = { name: "Pistol", uuid: "", update: async () => {}, system: { kind: "ranged", attribute: "dexterity", ability: "firearms", difficulty: 6,
  damage: { base: 4, strength: false, type: "lethal" }, clip: 0, ammo: 0, rate: 1 } };
/** Make an attack with the dialog's choices given directly; returns {pool, diff} as rolled. */
async function attack(form, o = {}) {
  FACES = [];
  const a = actorOf(sheet({ dex: 3, firearms: 2, per: 2, ...o }));
  const r = await Combat.rollAttack(a, o.weapon ?? pistol, { form, targets: [] });
  return { pool: r.pool, diff: r.requestedDifficulty };
}
test("attack: Dexterity + Firearms against the weapon's difficulty (p. 445)", async () => {
  assert.deepEqual(await attack({}), { pool: 5, diff: 6 });
});
test("range: point blank 4, out to twice the range 8 (p. 419)", async () => {
  assert.equal((await attack({ range: "short" })).diff, 4);
  assert.equal((await attack({ range: "long" })).diff, 8);
});
test("ranged maneuvers: burst +3 dice +1, full auto and strafing +10 dice +2 (p. 447)", async () => {
  assert.deepEqual(await attack({ mode: "burst" }), { pool: 8, diff: 7 });
  assert.deepEqual(await attack({ mode: "auto" }), { pool: 15, diff: 8 });
  assert.deepEqual(await attack({ mode: "spray" }), { pool: 15, diff: 8 });
});
test("aiming: a die per turn up to Perception, a scope +2 (p. 418)", async () => {
  assert.equal((await attack({ mode: "aim", aimTurns: 5 }, { per: 2 })).pool, 5 + 2);
  assert.equal((await attack({ mode: "aim", aimTurns: 1, scope: true }, { per: 3 })).pool, 5 + 1 + 2);
  // The p. 447 chart says +2 dice per turn; the system follows the main text on p. 418.
});
test("cover chart, target and shooter, added together (p. 419)", async () => {
  assert.deepEqual(MTA.targetCover.map(c => [c.id, c.diff]), [["none", 0], ["flat", 1], ["moving", 1], ["wall", 2], ["head", 3]]);
  assert.deepEqual(MTA.shooterCover.map(c => [c.id, c.diff]), [["none", 0], ["flat", 0], ["moving", 1], ["wall", 1], ["head", 2]]);
  assert.equal((await attack({ coverId: "wall", shooterId: "head" })).diff, 6 + 2 + 2);
});
test("called shots: +1/+2/+3 difficulty, the same number of extra damage dice (p. 418)", async () => {
  for (const n of [1, 2, 3]) assert.equal((await attack({ called: n })).diff, 6 + n);
  const a = actorOf(sheet());
  assert.equal(R.damagePool(a, pistol, 1, 0).pool, 4);
  assert.equal(R.damagePool(a, pistol, 1, 3).pool, 7);
});
test("off-hand +1 difficulty; reloading in the same turn -2 dice (pp. 419-420)", async () => {
  assert.equal((await attack({ offHand: true })).diff, 7);
  const clip = { ...pistol, system: { ...pistol.system, clip: 15, ammo: 0 } };
  assert.equal((await attack({ reload: true }, { weapon: clip })).pool, 3);
});
test("damage: weapon dice + one per attack success after the first; a gun adds no Strength (p. 412)", () => {
  const a = actorOf(sheet({ str: 4 }));
  assert.deepEqual([1, 2, 3, 5].map(s => R.damagePool(a, pistol, s).pool), [4, 5, 6, 8]);
  assert.equal(R.damagePool(a, pistol, 3).type, "lethal");
});
test("soak: everyone soaks bashing with Stamina; armour adds to bashing and lethal (pp. 412-413)", () => {
  const mortal = actorOf(sheet({ stamina: 3, type: "mortal" }), { type: "mortal", items: [armour("Kevlar vest", 3)] });
  assert.equal(R.soakPool(mortal, "bashing"), 6);
  assert.equal(R.soakPool(mortal, "lethal"), 3, "no Stamina against lethal, only the vest");
  assert.equal(R.soakPool(mortal, "aggravated"), 0, "ordinary armour and flesh don't stop aggravated");
});
test("soak: armour rated for bashing only doesn't stop lethal; armour rated for all stops aggravated (p. 413)", () => {
  const a = actorOf(sheet({ stamina: 2 }), { items: [armour("Padding", 2, "bashing"), armour("Warded plate", 4, "aggravated")] });
  assert.equal(R.soakPool(a, "bashing"), 8);
  assert.equal(R.soakPool(a, "lethal"), 4);
  assert.equal(R.soakPool(a, "aggravated"), 4);
});
test("soak: a being that can soak aggravated adds Stamina and ordinary armour (p. 413)", () => {
  const a = actorOf(sheet({ stamina: 3, soak: { lethal: true, aggravated: true } }), { type: "creature", items: [armour("Hide", 2)] });
  assert.equal(R.soakPool(a, "aggravated"), 5);
});
test("soak: a spirit soaks with Willpower (p. 445)", () => {
  const s = { type: "spirit", items: [], system: { willpower: { value: 6, max: 6 }, soak: { bonus: 1 } } };
  assert.equal(R.soakPool(s, "lethal"), 7);
});
test("optional Cinematic Damage: humans soak lethal with Stamina at difficulty 8; never aggravated (p. 412)", async () => {
  const human = actorOf(sheet({ stamina: 3, type: "mortal" }), { type: "mortal" });
  const creature = actorOf(sheet({ stamina: 3, type: "creature" }), { type: "creature" });
  assert.equal(R.soakPool(human, "lethal"), 0);
  await withSettings({ optionalRules: { "cinematic-damage": true } }, () => {
    assert.equal(R.soakPool(human, "lethal"), 3);
    assert.match(R.soakParts(human, "lethal")[0].label, /difficulty 8/);
    assert.equal(R.soakPool(human, "aggravated"), 0);
    assert.equal(R.soakPool(creature, "lethal"), 0, "for humans, not creatures");
  });
});
test("optional weapon length: the shorter weapon loses a die, only with the rule on", async () => {
  const knife = { ...pistol, name: "Knife", system: { ...pistol.system, kind: "melee", ability: "melee", damage: { base: 1, strength: true, type: "lethal" } } };
  assert.equal((await attack({ shorterWeapon: true }, { weapon: knife })).pool, 3);
  await withSettings({ optionalRules: { "weapon-length": true } }, async () =>
    assert.equal((await attack({ shorterWeapon: true }, { weapon: knife })).pool, 2));
});

/* ---------------- maneuvers (M20 pp. 420-424, 447-448) ---------------- */
test("hand-to-hand maneuvers: Traits, difficulty and damage from the chart (p. 448)", () => {
  const m = id => { const x = Extras.MANEUVERS.find(v => v.id === id); return [x.attr, x.abil, x.diff, x.str, x.base, x.type]; };
  assert.deepEqual(m("punch"), ["dexterity", "brawl", 6, true, 0, "bashing"]);
  assert.deepEqual(m("kick"), ["dexterity", "brawl", 7, true, 1, "bashing"]);
  assert.deepEqual(m("grapple"), ["strength", "brawl", 6, false, 0, "bashing"]);
  assert.deepEqual(m("bite"), ["dexterity", "brawl", 5, true, 1, "bashing"]);
  assert.deepEqual(m("claw"), ["dexterity", "brawl", 6, true, 1, "lethal"]);
  assert.deepEqual(m("sweep").slice(0, 3), ["dexterity", "brawl", 8]);
  assert.equal(Extras.MANEUVERS.find(v => v.id === "sweep").noDamage, true, "a sweep knocks down; see the next test");
  // Fixed: a tackle does Strength damage (pp. 422, 448); it used to add a die.
  assert.deepEqual(m("tackle"), ["dexterity", "brawl", 7, true, 0, "bashing"]);
  assert.deepEqual(m("disarm").slice(0, 3), ["dexterity", "melee", 7]);
  assert.deepEqual(m("disarmHand").slice(0, 3), ["dexterity", "brawl", 8]);
  assert.equal(m("disarmHand")[4], -1, "one die fewer bare-handed");
});
test("a sweep does no damage: the target is knocked down (p. 422; chart note on p. 448)", () => {
  const sweep = Extras.MANEUVERS.find(v => v.id === "sweep");
  assert.equal(sweep.effect, "prone"); assert.equal(sweep.diff, 8);
  const w = Extras.maneuverWeapon(sweep);
  assert.equal(w.system.damage.none, true); assert.equal(w.system.damageText, "no damage");
  assert.equal(Extras.maneuverWeapon(Extras.MANEUVERS.find(v => v.id === "punch")).system.damage.none, undefined, "a punch still hurts");
});
test("dirty fighting: Traits, difficulty and damage from the chart, Brawl 3 needed (p. 447)", () => {
  const m = id => { const x = Extras.MANEUVERS.find(v => v.id === id); return [x.attr, x.abil, x.diff, x.base, x.type, !!x.dirty]; };
  assert.deepEqual(m("blinding"), ["dexterity", "subterfuge", 9, 0, "bashing", true]);
  assert.deepEqual(m("bodyslam"), ["dexterity", "brawl", 6, 2, "bashing", true]);
  assert.deepEqual(m("curbstomp"), ["strength", "brawl", 6, 2, "lethal", true]);
  assert.deepEqual(m("haymaker"), ["dexterity", "brawl", 7, 2, "bashing", true]);
  assert.deepEqual(m("headbutt"), ["dexterity", "brawl", 6, 1, "bashing", true]);
  assert.deepEqual(m("lowblow"), ["dexterity", "brawl", 7, 0, "bashing", true]);
  assert.deepEqual(m("pistolwhip"), ["dexterity", "melee", 7, 2, "lethal", true]);
});
test("natural weapons attack at the maneuver's difficulty (p. 448)", () => {
  assert.equal(Nat.naturalAttack("Bite").difficulty, 5);
  assert.equal(Nat.naturalAttack("Claws").difficulty, 6);
  assert.equal(Nat.naturalAttack("Trample").difficulty, 7);
  assert.equal(Nat.naturalAttack("Constrict").first, "attribute.strength");
  assert.deepEqual(Nat.naturalDamage("Strength + 2 lethal", 3), { base: 2, strength: true, type: "lethal" });
  assert.deepEqual(Nat.naturalDamage("Seven dice", 3, "Bite"), { base: 4, strength: true, type: "lethal" });
});
test("combat conditions: several opponents +1 each to +4, flank -1, rear -2, target down or stunned -2 (pp. 417-418, 448)", () => {
  const c = id => C.CONDITION_CATALOGUE.find(x => x.id === id).value;
  assert.deepEqual([c("opponents"), c("opponents3"), c("opponents4")], [2, 3, 4]);
  assert.deepEqual([c("flank"), c("rear"), c("tDown"), c("tStun"), c("blind")], [-1, -2, -2, -2, 2]);
  const foe = { id: "f", name: "Foe", actor: { type: "mortal", statuses: new Set(["stun"]) }, hasStatusEffect: () => false };
  assert.equal(C.autoConditions(actorOf(sheet()), { attack: true, targets: [foe] }).find(x => x.id === "t-stun-f").value, -2);
});

/* ---------------- multiple actions and defence (M20 pp. 388-389, 411, 445) ---------------- */
const act = (a, full, o = {}) => Turn.add(a, { label: `x${full}`, full, exec: async () => null, ...o });
test("multiple actions: the lowest pool, shared between them (p. 389: seven and five dice give five)", () => {
  const a = actorOf(sheet());
  assert.equal(act(a, 7), true); assert.equal(act(a, 5), true);
  const dice = Turn.plan(a).actions.map(x => x.dice);
  assert.equal(dice[0] + dice[1], 5); assert.deepEqual(dice, [3, 2]);
});
test("multiple actions: each needs at least a die; an extra action from Time keeps its full pool (p. 523)", () => {
  const a = actorOf(sheet());
  act(a, 2); act(a, 6);
  assert.equal(act(a, 4), false, "two dice can't cover three actions");
  const t = actorOf(sheet());
  act(t, 4); act(t, 6);
  Turn.setExtra(t, Turn.plan(t).actions[1].id, true);
  assert.deepEqual(Turn.plan(t).actions.map(x => x.dice), [4, 6]);
});
test("only one casting roll a turn (p. 523)", () => {
  const a = actorOf(sheet());
  assert.equal(act(a, 4, { kind: "magick" }), true);
  assert.equal(act(a, 4, { kind: "magick" }), false);
});
test("desperate defence: full dodge pool, then one die fewer per dodge (p. 445)", () => {
  const a = actorOf(sheet({ dex: 3, athletics: 2 }));
  assert.equal(Turn.desperatePool(a), 5);
  Turn.plan(a).dodges = 2;
  assert.equal(Turn.desperatePool(a), 3);
  assert.equal(Turn.desperatePool(actorOf(sheet({ dex: 3, athletics: 2, lethal: 4 }))), 3, "wounds count on a dodge");
});
test("defences: dodge Dexterity + Athletics, block Brawl, parry Melee, at 6; a spirit dodges with Willpower (p. 445)", () => {
  const d = Turn.defencesFor(actorOf(sheet(), { type: "mortal" }));
  assert.deepEqual([d.dodge.second, d.block.second, d.parry.second], ["ability.athletics", "ability.brawl", "ability.melee"]);
  assert.ok([d.dodge, d.block, d.parry].every(x => x.first === "attribute.dexterity" && x.difficulty === 6));
  const s = Turn.defencesFor({ type: "spirit" });
  assert.deepEqual(Object.keys(s), ["dodge"]); assert.equal(s.dodge.first, "willpower");
});

/* ---------------- time travel (M20 pp. 509, 522) ---------------- */
test("time travel back stacks Paradox: two layers per Timelines interval, one per turn rewound (p. 522)", () => {
  const YEAR = 365.25 * DAY;
  assert.deepEqual([0.5, 1, 3, 20, 50, 99, 400, 2000].map(y => MTA.timelineInterval(y * YEAR)), [1, 1, 2, 3, 4, 5, 6, 7]);
  // The book's example: back 50 years is four intervals, eight times the usual Paradox.
  const trip = Trip.travelCast(0, 50 * YEAR);
  assert.deepEqual(trip.back, { kind: "span", interval: 4 });
  const x = Cast.backInTimeParadox(trip.back);
  assert.equal(x.times, 8); assert.match(x.why, /^×8 for going back in time/);
  assert.equal(R.paradoxGained({ style: "vulgar", highest: 5, outcome: "success" }) * x.times, 8, "1 point on a success becomes 8");
  assert.equal(Cast.backInTimeParadox({ kind: "span", interval: 1 }).times, 2, "even under a year back doubles it");
  assert.equal(Cast.backInTimeParadox({ kind: "turns", turns: 3 }).times, 3, "rewinding three turns: three times");
  assert.equal(Cast.backInTimeParadox(null).times, 1);
  assert.equal(Trip.travelCast(10 * DAY, 0).back, undefined, "going forward stacks nothing");
});
test("time travel: Time 5 and vulgar; going back also ticks +3 difficulty (pp. 509, 522)", () => {
  const fwd = Trip.travelCast(10 * DAY, 0), back = Trip.travelCast(0, 10 * DAY);
  assert.deepEqual([fwd.spheres, fwd.style, fwd.mods], [{ time: 5 }, "vulgar", []]);
  assert.deepEqual([back.style, back.mods], ["vulgar", ["backTime"]]);
  // Fixed: the backward modifier used to be only words on the Cast Magick window; now it's ticked and counts.
  const m = MTA.magickModifiers.find(x => x.id === "backTime");
  assert.equal(m.value, 3);
  assert.equal(R.magickDifficulty({ highest: 5, style: "vulgar", mods: m.value }).diff, 12, "Time 5 vulgar backwards: 9 + 3, two more successes");
});
test("time travel: a chronicle can forbid going back; going forward is always allowed", async () => {
  await withSettings({ backwardTravel: "forbidden", timeTrip: {} }, async () => {
    game.time.worldTime = 100 * DAY;
    await assert.rejects(Trip.startTrip({ travellers: ["Actor.a"], dest: 50 * DAY }), /doesn't allow travel back/);
    await Trip.startTrip({ travellers: ["Actor.a"], dest: 150 * DAY });
    assert.equal(game.time.worldTime, 150 * DAY);
    assert.equal(SETTINGS.timeTrip.back, false); assert.equal(SETTINGS.timeTrip.home, 100 * DAY);
  });
  game.time.worldTime = 0;
});
test("time travel: a traveller's personal time follows the time lived, not the calendar", async () => {
  await withSettings({ timeTrip: { travellers: ["Actor.a"], home: 100 * DAY, dest: 10 * DAY } }, () => {
    const a = { uuid: "Actor.a", getFlag: () => 0 }, b = { uuid: "Actor.b", getFlag: () => 0 };
    assert.equal(Clock.personalTime(a, 13 * DAY), 103 * DAY, "three days lived in the past");
    assert.equal(Clock.personalTime(b, 13 * DAY), 100 * DAY, "home time is held for those left behind");
  });
});

/* ---------------- localization (lang/en.json) ---------------- */
test("every MTA20 key the modules and templates use is in lang/en.json", async () => {
  const { readdirSync, statSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const root = fileURLToPath(new URL("..", import.meta.url));
  const files = [join(root, "mta20.mjs")];
  const walk = d => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.(mjs|hbs)$/.test(f)) files.push(p); } };
  walk(join(root, "module")); walk(join(root, "templates"));
  // All the keys in en.json, so a key built at run time (`MTA20.X.${id}`) can be checked by its fixed start.
  const all = []; const flat = (o, p) => { for (const [k, v] of Object.entries(o)) typeof v === "string" ? all.push(`${p}${k}`) : flat(v, `${p}${k}.`); }; flat(EN, "");
  const missing = []; let uses = 0;
  for (const f of files) {
    const src = readI18n(f, "utf8");
    for (const m of src.matchAll(/["'`](MTA20\.[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)*\.?)(["'`]|\$\{)/g)) {
      uses++;
      const key = m[1], v = enText(key.replace(/\.$/, ""));
      const ok = m[2] === "${" ? all.some(k => k.startsWith(key)) : (typeof v === "string" || (v && typeof v === "object"));
      if (!ok) missing.push(`${key} (${f.slice(root.length)})`);
    }
  }
  assert.ok(uses > 3000, `only ${uses} key uses found`);
  assert.deepEqual(missing, []);
  // No empty strings, and every value is a string or a group.
  const empty = all.filter(k => enText(k) === "" && !/Content$/.test(k));
  assert.ok(empty.length < 5, `empty values: ${empty.join(", ")}`);
});

test("every module that checks socket senders imports the guard outside a comment", async () => {
  const fs = await import("node:fs"), path = await import("node:path");
  const root = new URL("../module/", import.meta.url);
  const files = []; const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (p.endsWith(".mjs")) files.push(p); } };
  walk((await import("node:url")).fileURLToPath(root));
  let n = 0;
  for (const f of files) {
    const code = fs.readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    for (const name of ["fromGM", "localSrc"]) if (new RegExp(`\\b${name}\\(`).test(code) && !/socket-guard\.mjs$/.test(f)) {
      n++; assert.match(code, new RegExp(`import\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from\\s*"[^"]*socket-guard\\.mjs"`), `${path.basename(f)} uses ${name} without importing it`);
    }
  }
  assert.ok(n >= 8, `only ${n} uses found`);
});

test("every relative import in the system resolves to a file (static and dynamic import())", async () => {
  const fs = await import("node:fs"), path = await import("node:path"), { fileURLToPath } = await import("node:url");
  const repo = fileURLToPath(new URL("../", import.meta.url));
  const files = [path.join(repo, "mta20.mjs")];
  const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (p.endsWith(".mjs")) files.push(p); } };
  walk(path.join(repo, "module"));
  const broken = []; let n = 0;
  for (const f of files) {
    const code = fs.readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    const specs = [...code.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(["'`])(\.{1,2}\/[^"'`$]+)\1/g)].map(m => m[2]);
    for (const s of specs) { n++; if (!fs.existsSync(path.resolve(path.dirname(f), s))) broken.push(`${path.relative(repo, f)} → ${s}`); }
  }
  assert.ok(n > 300, `only ${n} relative imports found`);
  assert.deepEqual(broken, [], `imports that point at no file:\n${broken.join("\n")}`);
});
