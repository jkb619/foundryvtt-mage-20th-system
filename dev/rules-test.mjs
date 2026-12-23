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
globalThis.game = { settings: { get: (ns, k) => SETTINGS[k], set: async () => {}, register: () => {}, registerMenu: () => {} }, user: { isGM: true, targets: new Set() }, i18n: { localize: s => s }, actors: [], messages: [] };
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
test("difficulty above 10: rolled at 10, one more success needed per point", async () => {
  const r = await roll([10, 10], { difficulty: 11 });
  assert.equal(r.difficulty, 10); assert.equal(r.successes, 1);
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
