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
globalThis.Actor = class {}; globalThis.Item = class {}; globalThis.Combat = class {}; globalThis.Combatant = class {};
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

const CSnd = await import("../module/apps/combat-sound.mjs");
test("combat sounds: each weapon's kind of sound", () => {
  assert.equal(CSnd.attackSlot({ kind: "ranged", base: 4 }), "gunfire");
  assert.equal(CSnd.attackSlot({ kind: "ranged", base: 7 }), "heavy");
  assert.equal(CSnd.attackSlot({ kind: "ranged", base: 4, clip: 30 }), "heavy");
  assert.equal(CSnd.attackSlot({ kind: "melee", damageType: "lethal" }), "blade");
  assert.equal(CSnd.attackSlot({ kind: "melee", damageType: "bashing" }), "blunt");
  assert.equal(CSnd.attackSlot({ kind: "melee", doStrike: true }), "unarmed");
  assert.equal(CSnd.attackSlot({ kind: "brawl" }), "unarmed");
  assert.equal(CSnd.attackSlot({ kind: "thrown" }), "thrown");
  assert.ok(CSnd.ON_HIT.includes("sedated") && CSnd.ON_HIT.includes("stun"));
});

test("item sounds: which items can have one, and the Items sidebar button (GM with a key: make; a player who can't edit it: none)", () => {
  for (const ty of ["weapon", "armor", "wonder", "rote", "gear", "power", "ritual", "path", "phenomenon", "tool", "vehicle"]) assert.ok(CSnd.canHaveSound({ type: ty }), ty);
  for (const ty of ["ability", "merit", "archetype", "sphere"]) assert.ok(!CSnd.canHaveSound({ type: ty }), ty);
  const gm = { isGM: true }, player = { isGM: false };
  const gear = (sound = "", owner = false) => ({ type: "gear", name: "Stim Injector", system: { sound }, testUserPermission: () => owner });
  assert.deepEqual(CSnd.sidebarButton(gear(), { user: gm, ai: true }), { has: false, make: true });
  assert.equal(CSnd.sidebarButton(gear(), { user: gm, ai: false }), null);
  assert.deepEqual(CSnd.sidebarButton(gear("sounds/x.ogg"), { user: gm, ai: false }), { has: true, make: false });
  assert.equal(CSnd.sidebarButton(gear("", false), { user: player, ai: true }), null);
  assert.deepEqual(CSnd.sidebarButton(gear("", true), { user: player, ai: true }), { has: false, make: true });
  assert.equal(CSnd.sidebarButton({ type: "merit", system: {} }, { user: gm, ai: true }), null);
  // Syrinscape isn't AI: the Storyteller who controls it gets the button at any tier; a player doesn't.
  assert.deepEqual(CSnd.sidebarButton(gear(), { user: gm, ai: false, syr: true }), { has: false, make: false, syr: true });
  assert.equal(CSnd.sidebarButton(gear("", true), { user: player, ai: false, syr: true }), null);
});

test("item sounds: an AI sound is levelled to about -3 dB peak, never boosted past 30x", () => {
  assert.ok(Math.abs(CSnd.levelGain(0.0115) - 30) < 1e-9);   // -38.8 dB: as loud as it may go
  assert.ok(Math.abs(CSnd.levelGain(0.35) - 2) < 1e-9);
  assert.ok(CSnd.levelGain(1) < 1);
  assert.equal(CSnd.levelGain(0), 1);
});

test("item sounds: a Syrinscape sound effect is matched by the item's name words", () => {
  const fx = [{ id: "e:1", name: "Rifle Shot (single)" }, { id: "e:2", name: "Sword Clash" }, { id: "e:3", name: "Drone Hum" }, { id: "e:4", name: "Assault Rifle Burst" }];
  assert.equal(CSnd.matchSyrinscape({ name: "Assault rifle" }, fx)?.id, "e:4");
  assert.equal(CSnd.matchSyrinscape({ name: "Pursuit Drone" }, fx)?.id, "e:3");
  assert.equal(CSnd.matchSyrinscape({ name: "Stim Injector" }, fx), null);
  assert.equal(CSnd.matchSyrinscape({ name: "Old axe" }, fx), null);
});

test("sounds over the socket: only a Storyteller or the item's owner, delay clamped, at most 5 a second", () => {
  const gm = { id: "g", isGM: true }, owner = { id: "o", isGM: false }, other = { id: "x", isGM: false };
  const item = { testUserPermission: u => u === owner, parent: null };
  const onActor = { testUserPermission: () => false, parent: { testUserPermission: u => u === owner } };
  const find = u => ({ "I.a": item, "A.b.Item.c": onActor })[u] ?? null;
  const send = (sender, m, now = 1000) => CSnd.allowSound(m, sender, { now, find });
  assert.equal(send(other, { action: "item-sound", item: "I.a" }), null);
  assert.deepEqual(send(owner, { action: "item-sound", item: "I.a", delay: 99999 }), { action: "item-sound", delay: 2000, item: "I.a" });
  assert.ok(send(owner, { action: "item-sound", item: "A.b.Item.c" }, 5000));
  assert.ok(send(gm, { action: "item-sound", item: "I.a" }, 9000));
  assert.equal(send(null, { action: "item-sound", item: "I.a" }), null);
  assert.equal(send(other, { action: "combat-sound", slot: "gunfire", weapon: "I.a" }, 20000), null);
  assert.ok(send(other, { action: "combat-sound", slot: "blade" }, 21000));
  assert.equal(send(other, { action: "combat-sound", slot: "nope" }, 22000), null);
  // A sixth sound inside one second from the same sender is ignored.
  const spam = { id: "s", isGM: true };
  const results = [0, 100, 200, 300, 400, 500].map(t => !!send(spam, { action: "combat-sound", slot: "blunt" }, 30000 + t));
  assert.deepEqual(results, [true, true, true, true, true, false]);
  assert.ok(send(spam, { action: "combat-sound", slot: "blunt" }, 31600));
});

const Lint = await import("../module/qa/card-lint.mjs");
test("card lint: contradictions, wrong arithmetic, damage after a full dodge, broken text", () => {
  assert.deepEqual(Lint.lintCard({ text: "Sedative dart pistol: 1 success − Dodge 2 = 0 successes Kaede Lin avoids the attack." }), []);
  assert.ok(Lint.lintCard({ text: "Kaede Lin avoids the attack. Still a hit on Kaede Lin." }).length);
  assert.ok(Lint.lintCard({ text: "Pistol: 3 successes − Dodge 1 = 1 successes" })[0].includes("arithmetic"));
  assert.ok(Lint.lintCard({ html: '<button data-mta-action="damage">', flags: { defence: { left: 0 } } }).length);
  assert.ok(Lint.lintCard({ text: "Hale is stunned by the blow (2 damage ≥ Stamina 3)" }).length);
  assert.ok(Lint.lintCard({ text: "Roll damage (0 lethal)" }).length);
  assert.ok(Lint.lintCard({ text: "MTA20.Combat.Defend.Avoids" }).length);
  assert.ok(Lint.lintCard({ text: "Aurelian Hale Aurelian Hale is sedated by the dart.." }).length >= 2);
  assert.deepEqual(Lint.lintCard({ text: "Dr. Sabine Roux takes 1 bashing damage… Now: Bruised" }), []);
  assert.deepEqual(Lint.lintCard({ text: "Target: Aurelian Hale Aurelian Hale: Abort to dodge" }), []);
  assert.ok(Lint.lintCard({ text: "Coincidental · Paradox gained: 1", flags: { outcome: "success" } }).length);
  assert.deepEqual(Lint.lintCard({ text: "Vulgar · Paradox gained: 1", flags: { outcome: "success" } }), []);
  assert.equal(Lint.lintSequence(["Roux takes 1 bashing damage from Kaede's Bare hands (2 damage, 1 soaked).Now: Bruised", "Roux soaks all 2 bashing damage from Kaede's Bare hands.Now: Bruised"]).length, 1);
  assert.equal(Lint.lintSequence(["Roux takes 1 bashing damage from Kaede's Bare hands (2 damage, 1 soaked).", "Hale soaks all 2 bashing damage from Varn's rifle."]).length, 0);
});

const SRm = await import("../module/dice/status-resist.mjs");
test("status resistance: a weapon's after-effect packs status, trait and difficulty; two-trait specs split", () => {
  assert.equal(SRm.packOnHit({ onHit: "sedated", onHitResist: "attribute.stamina", onHitDiff: 8, onHitDelivery: "injected" }), "sedated|attribute.stamina|8|injected");
  assert.equal(SRm.packOnHit({ onHit: "" }), "");
  assert.deepEqual(SRm.unpackOnHit("sedated|attribute.stamina|8"), { status: "sedated", resist: "attribute.stamina", difficulty: 8, delivery: "" });
  assert.deepEqual(SRm.unpackOnHit("sedated"), { status: "sedated", resist: "", difficulty: 7, delivery: "" });
  assert.deepEqual(SRm.resistParts("attribute.dexterity+ability.athletics"), ["attribute.dexterity", "ability.athletics"]);
  assert.deepEqual(SRm.resistParts(""), []);
  assert.equal(SRm.packOnHit({ onHit: "shock", onHitOn: "wielder" }), "", "a wielder's after-effect isn't the target's");
  assert.equal(SRm.unpackOnHit("sedated|attribute.stamina|7|injected").delivery, "injected");
  const items = list => ({ filter: f => list.filter(f) });
  const mask = { name: "Gas mask", type: "gear", system: { protects: "inhaled", protectBy: 2 } };
  const suit = { name: "Hazmat", type: "armor", system: { equipped: false, protects: "inhaled", protectBy: 3 } };
  assert.deepEqual(SRm.protectionFrom({ items: items([mask, suit]) }, "inhaled"), [{ name: "Gas mask", by: 2 }], "unworn armour doesn't protect");
  assert.deepEqual(SRm.protectionFrom({ items: items([mask]) }, "injected"), []);
});

test("Life healing follows the Base Damage chart's Damage column (M20 p. 504)", async () => {
  const Cm = await import("../module/dice/cast.mjs");
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map(Cm.chartLevels), [0, 2, 6, 8, 10, 12, 14]);
});

const TurnM = await import("../module/dice/turn.mjs");
test("countermagick gadget: a Wonder with its own Arete and Prime 2 counters for whoever carries it", () => {
  const items = list => ({ filter: f => list.filter(f) });
  const nf = { id: "nf", name: "Null-Field", type: "wonder", system: { arete: 3, spheres: { prime: 2 } } };
  const weak = { id: "w", name: "Charm", type: "wonder", system: { arete: 2, spheres: { prime: 1 } } };
  assert.equal(TurnM.counterWonder({ items: items([weak]) }), null);
  assert.equal(TurnM.counterWonder({ items: items([weak, nf]) })?.id, "nf");
  const mortal = { type: "mortal", system: {}, items: items([nf]) };
  assert.equal(TurnM.defencesFor(mortal).countermagick.first, "item.nf");
  assert.equal(TurnM.defencesFor({ type: "mortal", system: {}, items: items([]) }).countermagick, undefined);
  // A mage whose own Arete is as good keeps rolling it.
  assert.equal(TurnM.defencesFor({ type: "mage", system: { effectiveArete: 4 }, items: items([nf]) }).countermagick.first, "arete");
  assert.equal(TurnM.defencesFor({ type: "mage", system: { effectiveArete: 2 }, items: items([nf]) }).countermagick.first, "item.nf");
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
test("defences: dodge Dexterity + Athletics, block Brawl, parry Melee, at 6; a spirit dodges with Willpower (pp. 445, 546)", () => {
  const d = Turn.defencesFor(actorOf(sheet(), { type: "mortal" }));
  assert.deepEqual([d.dodge.second, d.block.second, d.parry.second], ["ability.athletics", "ability.brawl", "ability.melee"]);
  assert.ok([d.dodge, d.block, d.parry].every(x => x.first === "attribute.dexterity" && x.difficulty === 6));
  const s = Turn.defencesFor({ type: "spirit" });
  assert.deepEqual(Object.keys(s), ["dodge", "countermagick"], "a spirit dodges, and counters magick by its nature (p. 546)"); assert.equal(s.dodge.first, "willpower");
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

/* ======================================================================================================== */
/*  M20 Sorcerer (printed page = PDF page - 1). Hedge magic, psychic phenomena, creation and experience.    */
/* ======================================================================================================== */
const So = await import("../module/dice/sorcery.mjs");
const Cr = await import("../module/rules/creation.mjs");
const Exp = await import("../module/rules/experience.mjs");
const { OPTIONAL_RULES } = await import("../module/rules/optional-rules-data.mjs");
const SC = MTA.sorcerer;
const optRule = id => OPTIONAL_RULES.find(r => r.id === id);

/* ---------------- hedge magic: the Path roll (M20 Sorcerer pp. 8, 12-16) ---------------- */
test("Sorcerer: a Path roll is at the spell's level + 4 (M20 Sorcerer p. 12)", () => {
  assert.deepEqual([1, 2, 3, 4, 5].map(level => So.pathDifficulty({ level }).diff), [5, 6, 7, 8, 9]);
  assert.equal(So.pathDifficulty({ level: 2, base: 7 }).diff, 7, "a ritual with its own difficulty keeps it");
});
test("Sorcerer: Numina never bring a difficulty below 3 (M20 Sorcerer p. 8)", () => {
  assert.equal(So.pathDifficulty({ level: 1, quint: 10, mod: -3 }).diff, 3);
  assert.equal(So.phenomenonDifficulty({ level: 1, mod: -5 }), 3);
  assert.equal(SC.floor, 3);
});
test("Sorcerer: the spell's level is its highest Aspect, and every Aspect dot costs a success (M20 Sorcerer p. 13)", () => {
  assert.deepEqual(So.spellCost({ dots: [3, 1, 2] }), { level: 3, cost: 6 });
  assert.deepEqual(So.spellCost({ dots: [0, 2, 0] }), { level: 2, cost: 2 }, "an Aspect left at zero costs nothing");
});
test("Sorcerer: optional Simplified Aspects, one success per Aspect at the Path rating; off by default (M20 Sorcerer p. 14)", async () => {
  // The Cast window sets every Aspect ticked to the usable Path rating, then counts Aspects, not dots.
  assert.deepEqual(So.spellCost({ dots: [4, 4, 4], simple: true }), { level: 4, cost: 3 });
  assert.equal(Opt.ruleOn("hedge-simplified-aspects"), false);
  await withSettings({ sorcSimplifiedAspects: true }, () => assert.equal(Opt.ruleOn("hedge-simplified-aspects"), true));
  assert.equal(optRule("hedge-simplified-aspects").page, "p. 14");
});
test("Sorcerer: rituals keep their level; the three ritual boosts (M20 Sorcerer p. 14)", () => {
  // Bonus successes equal to the Path Ability, once one success is rolled.
  assert.deepEqual(So.spellCost({ dots: [3, 2], ritual: { level: 3, boost: "successes" }, ability: 3 }), { level: 3, cost: 2 });
  assert.equal(So.spellCost({ dots: [1, 1], ritual: { level: 2, boost: "successes" }, ability: 4 }).cost, 1, "at least one success is still needed");
  // A unique effect needs the successes the ritual names, whatever the Aspects.
  assert.deepEqual(So.spellCost({ dots: [], ritual: { level: 4, boost: "unique", successes: 3 } }), { level: 4, cost: 3 });
  // As if one rank higher: the Aspects cost as usual (the Cast window lets them go one dot past the rating).
  assert.deepEqual(So.spellCost({ dots: [4, 1], ritual: { level: 3, boost: "rank" } }), { level: 3, cost: 5 });
  assert.equal(Object.keys(SC.ritualBoosts).join(), "rank,successes,unique");
});
test("Sorcerer: Sleeper witnesses take 1 to 5 successes away (M20 Sorcerer p. 15 chart)", () => {
  const loss = [0, 1, 2, 5, 6, 10, 20, 100, 101, 5000].map(So.witnessLoss);
  assert.deepEqual(loss, [0, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
  // The chart jumps from 6-10 to 20-100; the system counts 11-19 witnesses like 6-10.
  assert.deepEqual([11, 15, 19].map(So.witnessLoss), [3, 3, 3]);
  assert.deepEqual(SC.witnesses.map(w => w.loss), [0, 1, 2, 3, 4, 5], "the Cast window's six choices");
});
test("Sorcerer: Quintessence lowers a Path roll by 1 per two points (M20 Sorcerer p. 15)", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(quint => So.pathDifficulty({ level: 4, quint }).diff), [8, 8, 7, 7, 6, 6]);
});
test("Sorcerer: every two hung spells add +1 difficulty, to Path rolls and to psychic phenomena (M20 Sorcerer p. 15)", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(hung => So.pathDifficulty({ level: 2, hung }).diff), [6, 6, 7, 7, 8, 8]);
  assert.equal(So.phenomenonDifficulty({ level: 2, hung: 2 }), 6);
});
test("Sorcerer: a spell takes a turn per level; fast casting is +1 per turn saved (M20 Sorcerer pp. 12, 15)", () => {
  assert.deepEqual(So.fastCasting(4), { fast: 0, turns: 4 });
  // The book's examples: Conveyance 3 in a single turn is +2, Hellfire 5 is +4.
  assert.deepEqual(So.fastCasting(3, 2), { fast: 2, turns: 1 });
  assert.equal(So.pathDifficulty({ level: 3, fast: So.fastCasting(3, 2).fast }).diff, 9);
  assert.equal(So.pathDifficulty({ level: 5, fast: So.fastCasting(5, 4).fast }).diff, 13);
  // A spell can't be cast in less than a turn: asking to save more turns than there are costs no more.
  assert.deepEqual(So.fastCasting(2, 4), { fast: 1, turns: 1 });
  assert.deepEqual(So.fastCasting(1, 3), { fast: 0, turns: 1 });
});
test("Sorcerer: a casting costs 1 Willpower; Maelstroms 1 per level; hanging it 1 more (M20 Sorcerer pp. 12, 15, 38)", () => {
  assert.equal(So.castingWillpower({ level: 4 }), 1);
  assert.equal(So.castingWillpower({ level: 4, wpPerLevel: true }), 4);
  assert.equal(So.castingWillpower({ level: 2, hang: true }), 2);
  // Our reading of p. 15: hanging a spell is a Willpower point on top of the casting's own.
  assert.equal(So.castingWillpower({ level: 3, wpPerLevel: true, hang: true, extraWp: true }), 5, "the automatic-success point is counted too");
});
test("Sorcerer: the general Aspects and their five steps (M20 Sorcerer pp. 13-14)", () => {
  assert.deepEqual(Object.keys(SC.aspects), ["area", "damage", "distance", "duration", "targets", "metaphysical", "passengers", "range", "sympathy", "speed", "weight"]);
  for (const [k, a] of Object.entries(SC.aspects)) assert.equal(a.scale.length, 5, k);
  assert.deepEqual(SC.aspects.area.scale.map(s => Number(s.match(/\d+/)[0])), [1, 3, 6, 12, 25], "a radius in feet");
  assert.match(SC.aspects.area.scale[0], /radius/);
  assert.deepEqual(SC.aspects.damage.scale.map(s => Number(s.match(/\d+/)[0])), [2, 4, 6, 8, 10], "two lethal dice a dot");
  assert.match(SC.aspects.damage.note, /2 extra successes make it aggravated/);
  assert.match(SC.aspects.range.scale[4], /150 feet/);
  assert.match(SC.aspects.weight.scale[3], /1,000 pounds/);
  assert.equal(SC.aspects.targets.scale[2], "up to 10");
});
test("Sorcerer: the optional complications cite their pages (M20 Sorcerer pp. 14-16)", () => {
  const pages = Object.fromEntries(OPTIONAL_RULES.filter(r => r.book === "M20 Sorcerer").map(r => [r.id, r.page]));
  assert.deepEqual(pages, { "hedge-simplified-aspects": "p. 14", "hedge-countermagic": "pp. 14-15", "hedge-hanging-spells": "p. 15",
    "hedge-witness-penalty": "p. 15", "hedge-quintessence": "p. 15", "hedge-fast-casting": "pp. 15-16", "hedge-teamwork": "p. 16" });
  assert.match(optRule("hedge-countermagic").mechanics, /diff 8/);
  assert.match(optRule("hedge-teamwork").mechanics, /success = -1 difficulty, botch = \+2/);
  assert.match(optRule("hedge-hanging-spells").mechanics, /Every 2 spells held = \+1 difficulty/);
});

/* ---------------- psychic phenomena (M20 Sorcerer pp. 8, 54) ---------------- */
test("Sorcerer: a phenomenon rolls Willpower at the level used + 3 (M20 Sorcerer p. 54)", () => {
  assert.deepEqual([1, 2, 3, 4, 5].map(level => So.phenomenonDifficulty({ level })), [4, 5, 6, 7, 8]);
});
test("Sorcerer: phenomena are capped at half Willpower, rounded down (M20 Sorcerer p. 54)", () => {
  assert.equal(So.phenomenonCap(3, 1), 0, "Willpower 1: no phenomena at all");
  assert.deepEqual([5, 6, 7, 9, 10].map(wp => So.phenomenonCap(5, wp)), [2, 3, 3, 4, 5]);
  assert.equal(So.phenomenonCap(2, 10), 2, "the rating itself is the other limit");
});
test("Sorcerer: the book's 21 Paths and 22 phenomena (M20 Sorcerer p. 3 contents)", () => {
  assert.equal(SC.pathNames.length, 21); assert.equal(new Set(SC.pathNames).size, 21);
  assert.equal(SC.phenomenonNames.length, 22); assert.equal(new Set(SC.phenomenonNames).size, 22);
  assert.ok(SC.pathNames.includes("Summoning, Binding, and Warding") && SC.phenomenonNames.includes("Psychoportation"));
  // Each Path's usual Ability, for random sorcerers; Oneiromancy's is the secondary Lucid Dreaming, added by the generator.
  for (const p of SC.pathNames) assert.ok(p === "Oneiromancy" ? !SC.pathAbility[p] : MTA.abilityLabels[SC.pathAbility[p]], `${p} has a usual Ability`);
});

/* ---------------- creating and advancing sorcerers (M20 Sorcerer pp. 103-106) ---------------- */
/* Mage creation (M20 pp. 249-257; printed page = PDF page - 1): the Character Creation Process chart (p. 249), the
   Freebie Points chart (p. 253), Spheres and Arete (p. 257). */
/** A legal starting mage: 7/5/3 and 13/9/5 spent, 7 Backgrounds (Avatar 3), 6 Spheres with the Affinity, and the 15
 *  freebies spent exactly: Arete 3 (8), Willpower 7 (2), two Ability dots past the pools (4), one Background dot (1). */
function legalMage(over = {}) {
  const s = Cr.blankSpec("mage");
  Object.assign(s, { name: "Test Mage", affiliation: "Verbenae", affinity: "life", arete: 3, willpower: 7, quintessence: 3 });
  Object.assign(s.attributes, { strength: 3, dexterity: 4, stamina: 3, charisma: 3, manipulation: 2, appearance: 3, perception: 2, intelligence: 2, wits: 2 });
  Object.assign(s.abilities, { alertness: 3, athletics: 3, awareness: 3, brawl: 3, empathy: 1, craft: 3, meditation: 3, stealth: 3, occult: 3, medicine: 2, cosmology: 2 });
  s.backgrounds = [{ name: "Avatar", value: 3 }, { name: "Mentor", value: 2 }, { name: "Resources", value: 3 }];
  Object.assign(s.spheres, { life: 3, forces: 2, spirit: 1 });
  return Object.assign(s, over);
}
test("Mage: creation is 7/5/3, 13/9/5 (none above 3), 7 Backgrounds, 6 Spheres, Arete 1 (at most 3), Willpower 5, 15 freebies (M20 p. 249, p. 257)", () => {
  const T = Cr.TEMPLATES.mage;
  assert.deepEqual([T.attr, T.abil, T.abilCap, T.backgrounds, T.spheres, T.arete, T.areteMax, T.willpower, T.freebies, T.flawMax],
    [[7, 5, 3], [13, 9, 5], 3, 7, 6, 1, 3, 5, 15, 7]);
  const b = Cr.blankSpec("mage");
  assert.equal(b.arete, 1); assert.equal(b.willpower, 5);
  assert.ok(Object.values(b.attributes).every(v => v === 1), "each Attribute starts with its one free dot (p. 249)");
});
test("Mage: freebie costs: Attribute 5, Ability 2, Background 1, Sphere 7, Arete 4, Willpower 1, Quintessence 1 per four (M20 p. 253)", () => {
  const C = Cr.COSTS;
  assert.deepEqual([C.attribute, C.ability, C.background, C.sphere, C.arete, C.willpower, C.quintessence], [5, 2, 1, 7, 4, 1, 0.25]);
});
test("Mage creation: a legal mage checks clean with its 15 freebies spent, and the priorities are found by themselves (M20 pp. 249, 253)", () => {
  const a = Cr.analyze(legalMage());
  assert.deepEqual(a.errors, []);
  assert.equal(a.freebies.available, 15); assert.equal(a.freebies.spent, 15); assert.equal(a.freebies.remaining, 0);
  assert.deepEqual(Object.values(a.priorities.attributes).map(x => x.pool), [7, 5, 3], "Physical primary, Social secondary, Mental tertiary");
  assert.deepEqual(Object.values(a.priorities.abilities).map(x => x.pool), [13, 9, 5]);
});
test("Mage creation: dots past the pools cost freebies: an Attribute 5, an Ability 2, and an Ability above 3 always 2 a dot (M20 pp. 249, 253)", () => {
  const base = Cr.analyze(legalMage()).freebies.spent;
  assert.equal(Cr.analyze(legalMage({ attributes: { ...legalMage().attributes, wits: 3 } })).freebies.spent, base + 5);
  assert.equal(Cr.analyze(legalMage({ abilities: { ...legalMage().abilities, law: 1 } })).freebies.spent, base + 2);
  // Occult 4 costs its fourth dot from freebies whatever the pools (no Ability above 3 at this stage).
  const four = legalMage({ abilities: { ...legalMage().abilities, occult: 4 } });
  assert.equal(Cr.analyze(four).freebies.spent, base + 2);
});
test("Mage creation: no Sphere above Arete; the Affinity Sphere must be one of the group's and hold a dot (M20 p. 257)", () => {
  assert.ok(Cr.analyze(legalMage({ arete: 2, willpower: 11 })).errors.length, "Life 3 with Arete 2 is refused");
  assert.ok(Cr.analyze(legalMage({ affinity: "mind" })).errors.length, "a Verbena can't take Mind as affinity");
  assert.ok(Cr.analyze(legalMage({ affinity: "forces", spheres: { ...legalMage().spheres, forces: 0, matter: 2 } })).errors.length, "the Affinity needs a dot");
  assert.deepEqual(Cr.affinityOptions({ affiliation: "Euthanatos" }), ["entropy", "life", "spirit"], "a Chakravanti needs Entropy, Life or Spirit (p. 257)");
  assert.deepEqual(Cr.affinityOptions({ affiliation: "Verbenae" }), ["life", "forces"]);
});
test("Mage creation: Arete starts at 1 and stops at 3; extra dots cost 4 (M20 pp. 253, 257)", () => {
  assert.ok(Cr.analyze(legalMage({ arete: 0, spheres: Object.fromEntries(MTA.spheres.map(k => [k, 0])) })).errors.length, "no mage without Arete");
  assert.ok(Cr.analyze(legalMage({ arete: 4 })).errors.length, "Arete 4 at creation is refused");
  assert.equal(Cr.analyze(legalMage({ arete: 2, spheres: { ...legalMage().spheres, life: 2, forces: 2, spirit: 2 } })).freebies.spent, 15 - 4);
});
test("Mage creation: Quintessence starts at the Avatar rating; more costs 1 freebie per four points (M20 pp. 249, 253)", () => {
  const base = Cr.analyze(legalMage()).freebies.spent;
  assert.equal(Cr.avatarRating(legalMage()), 3);
  assert.equal(Cr.analyze(legalMage({ quintessence: 7 })).freebies.spent, base + 1);
  assert.equal(Cr.analyze(legalMage({ quintessence: 8 })).freebies.spent, base + 2);
});
test("Mage creation: Willpower starts at 5; Flaws give back up to 7 freebies; overspending is an error (M20 pp. 249, 253)", () => {
  const a = Cr.analyze(legalMage({ flaws: [{ name: "Nightmares", value: 1 }, { name: "Dark Secret", value: 9 }] }));
  assert.equal(a.freebies.flawBonus, 7); assert.equal(a.freebies.available, 22);
  assert.ok(Cr.analyze(legalMage({ willpower: 9 })).errors.some(e => /freebie|Freebie/.test(e)), "two more Willpower than the freebies allow");
});
test("Mage creation: a Convention marks the character a Technocrat, with its own Affinity Spheres (M20 pp. 251-252)", () => {
  assert.ok(Cr.TECHNOCRACY.includes("Iteration X") && !Cr.TECHNOCRACY.includes("Verbenae"));
  assert.deepEqual(Cr.affinityOptions({ affiliation: "Iteration X" }), ["forces", "matter", "time"]);
});
test("Sorcerer: creation is 6/4/3, 11/7/4 (none above 3), 5 Backgrounds, 5 Numina, Willpower 5, 21 freebies (M20 Sorcerer pp. 104-105)", () => {
  assert.deepEqual(SC.creation, { attributes: [6, 4, 3], abilities: [11, 7, 4], abilityCap: 3, backgrounds: 5, numina: 5, willpower: 5, freebies: 21 });
  const T = Cr.TEMPLATES.sorcerer;
  assert.deepEqual([T.attr, T.abil, T.abilCap, T.backgrounds, T.paths, T.willpower, T.freebies, T.spheres, T.arete],
    [[6, 4, 3], [11, 7, 4], 3, 5, 5, 5, 21, 0, 0], "the Character Builder's template says the same");
  assert.equal(Cr.blankSpec("sorcerer").willpower, 5);
});
test("Sorcerer: freebie costs: Attribute 5, Ability 2, Path or phenomenon 7, ritual 3, Background 1, Willpower 1 (M20 Sorcerer p. 105)", () => {
  assert.deepEqual(SC.freebies, { attribute: 5, ability: 2, numina: 7, ritual: 3, background: 1, willpower: 1 });
  const C = Cr.COSTS;
  assert.deepEqual([C.attribute, C.ability, C.path, C.ritual, C.background, C.willpower], [5, 2, 7, 3, 1, 1]);
});
test("Sorcerer: experience chart (M20 Sorcerer p. 105)", () => {
  assert.deepEqual(SC.xp, { newAbility: 3, newNumina: 7, secondaryNumina: 21, willpower: 1, ability: 2, affinityPath: 6, attribute: 4, numina: 7, background: 3 });
  // The shared raises a sorcerer pays on the sheet match the chart.
  assert.deepEqual([[ "attribute", 3, 4], ["ability", 0, 1], ["ability", 2, 3], ["willpower", 5, 6], ["background", 2, 3]].map(([k, a, b]) => Exp.costBetween(k, a, b)), [12, 3, 4, 5, 6]);
});
test("Sorcerer: the Backgrounds a sorcerer may take, by alignment, and Artifact (M20 Sorcerer pp. 104, 106)", () => {
  for (const b of ["Allies", "Arcane", "Cloaking", "Familiar", "Companion", "Totem", "Artifact"]) assert.ok(SC.backgrounds.includes(b), b);
  for (const b of ["Avatar", "Dream", "Node", "Wonder"]) assert.ok(!SC.backgrounds.includes(b), `${b} isn't open to every sorcerer`);
  assert.deepEqual(SC.backgroundsTradition, ["Chantry", "Node", "Retainers", "Sanctum"]);
  assert.deepEqual([...SC.backgroundsTechnocracy].sort(), ["Construct", "Enhancement", "Hypercram", "Laboratory", "Node", "Requisitions", "Secret Weapons"]);
});

/** A sorcerer spec with its traits spent as the book allows (6/4/3, 11/7/4, 5 Backgrounds). */
function sorcSpec({ paths = [{ name: "Fortune", value: 3 }, { name: "Alchemy", value: 2 }], phenomena = [], rituals = [], willpower = 5 } = {}) {
  const s = Cr.blankSpec("sorcerer");
  Object.assign(s.attributes, { strength: 4, dexterity: 3, stamina: 2, charisma: 3, manipulation: 2, appearance: 2, intelligence: 3, wits: 2, perception: 1 });
  const ab = Object.values(MTA.abilities);
  const fill = (keys, n) => { for (const k of keys) { const v = Math.min(3, n); s.abilities[k] = v; n -= v; if (!n) break; } };
  fill(ab[0], 11); fill(ab[1], 7); fill(ab[2], 4);
  s.backgrounds = [{ name: "Allies", value: 3 }, { name: "Library", value: 2 }];
  return Object.assign(s, { paths, phenomena, rituals, willpower });
}
const freeRituals = (path, n) => Array.from({ length: n }, (_, i) => ({ name: `${path} rite ${i + 1}`, path, level: i + 1 }));
test("Sorcerer creation: 5 Numina dots and a free ritual per Path dot cost nothing; more cost 7 and 3 (M20 Sorcerer pp. 104-105)", () => {
  const base = Cr.analyze(sorcSpec({ rituals: [...freeRituals("Fortune", 3), ...freeRituals("Alchemy", 2)] }));
  assert.equal(base.freebies.spent, 0, JSON.stringify(base.freebies.lines));
  const more = Cr.analyze(sorcSpec({ paths: [{ name: "Fortune", value: 4 }, { name: "Alchemy", value: 2 }], rituals: [...freeRituals("Fortune", 3), ...freeRituals("Alchemy", 2)] }));
  assert.equal(more.freebies.spent, 7, "a sixth Numina dot");
  const extra = Cr.analyze(sorcSpec({ rituals: [...freeRituals("Fortune", 3), ...freeRituals("Alchemy", 2), { name: "Spare", path: "Alchemy", level: 1 }] }));
  assert.equal(extra.freebies.spent, 3, "a sixth ritual");
});
test("Sorcerer creation: a ritual no higher than its Path, with every lower level first (M20 Sorcerer p. 104)", () => {
  const tooHigh = Cr.analyze(sorcSpec({ rituals: [...freeRituals("Alchemy", 3)] }));
  assert.ok(tooHigh.errors.length, "Alchemy 2 can't have a level 3 ritual");
  const gap = Cr.analyze(sorcSpec({ rituals: [{ name: "Leap", path: "Fortune", level: 3 }] }));
  assert.ok(gap.warnings.some(w => /level 1 ritual first/.test(w)), gap.warnings.join(" | "));
  // Our reading: the ladder is counted over all the sorcerer's rituals, as the book doesn't say per Path.
  const shared = Cr.analyze(sorcSpec({ rituals: [{ name: "A", path: "Alchemy", level: 1 }, { name: "B", path: "Fortune", level: 2 }] }));
  assert.ok(!shared.warnings.some(w => /ritual first/.test(w)));
});
test("Sorcerer creation: one style of Numina; phenomena no higher than half Willpower (M20 Sorcerer pp. 54, 104)", () => {
  const both = Cr.analyze(sorcSpec({ paths: [{ name: "Fortune", value: 3 }], phenomena: [{ name: "Telepathy", value: 2 }], rituals: freeRituals("Fortune", 3) }));
  assert.ok(both.warnings.some(w => /learned with experience, not at creation/.test(w)));
  const psychic = Cr.analyze(sorcSpec({ paths: [], phenomena: [{ name: "Telepathy", value: 3 }, { name: "Precognition", value: 2 }] }));
  assert.ok(psychic.warnings.some(w => /Telepathy/.test(w)), "Telepathy 3 is above half of Willpower 5");
  const willful = Cr.analyze(sorcSpec({ paths: [], phenomena: [{ name: "Telepathy", value: 3 }, { name: "Precognition", value: 2 }], willpower: 6 }));
  assert.ok(!willful.warnings.some(w => /Telepathy/.test(w)), "Willpower 6 allows 3");
});
test("Sorcerer creation: the repair pass trims overspent Numina to the 21 freebies and keeps rituals within their Paths (M20 Sorcerer pp. 104-105)", () => {
  foundry.utils.deepClone ??= o => structuredClone(o);
  // Ten Numina dots: five more than the 5 free, 35 freebies, more than the 21 there are.
  const over = sorcSpec({ paths: [{ name: "Fortune", value: 5 }, { name: "Alchemy", value: 5 }], rituals: [...freeRituals("Fortune", 5), ...freeRituals("Alchemy", 5)] });
  assert.ok(Cr.analyze(over).freebies.remaining < 0);
  const { spec } = Cr.repair(over);
  const after = Cr.analyze(spec);
  assert.ok(after.freebies.remaining >= 0, JSON.stringify(after.freebies));
  assert.equal(spec.paths.reduce((t, p) => t + p.value, 0), 8, "three dots bought at 7 each");
  const rating = n => spec.paths.find(p => p.name === n).value;
  for (const r of spec.rituals) assert.ok(r.level <= rating(r.path), `${r.name} fits ${r.path} ${rating(r.path)}`);
});

/* ======================================================================================================== */
/*  M20 Victorian Age (printed page = PDF page - 1). Elegant, Uncanny, Catastrophic; the Straits; Quiet.     */
/* ======================================================================================================== */
const Era = await import("../module/era.mjs");
/** Run with the world set to the Victorian era and the era's tables applied, then put the tables back. */
async function victorian(fn) {
  const saved = structuredClone({ styles: MTA.castingStyles, en: MTA.en.castingStyles, computer: MTA.abilityLabels.computer, enComputer: MTA.en.abilityLabels.computer });
  const hadDoc = globalThis.document.body;
  globalThis.document.body = { classList: { add() {} } };
  try {
    return await withSettings({ era: "victorian" }, async () => { Era.registerEra(); return fn(); });
  } finally {
    for (const [k, v] of Object.entries(saved.styles)) Object.assign(MTA.castingStyles[k], v);
    for (const [k, v] of Object.entries(saved.en)) Object.assign(MTA.en.castingStyles[k], v);
    MTA.abilityLabels.computer = saved.computer; MTA.en.abilityLabels.computer = saved.enComputer;
    globalThis.document.body = hadDoc;
  }
}
test("Victorian: Elegant highest Sphere + 3, Uncanny + 4, Catastrophic + 5 (M20 Victorian Age p. 130)", async () => {
  await victorian(() => {
    assert.equal(Era.isVictorian(), true);
    const st = MTA.castingStyles;
    assert.deepEqual([st.coincidental.label, st.vulgar.label, st.witnessed.label], ["Elegant", "Uncanny", "Catastrophic"]);
    // p. 130's summary gives Uncanny + 4 and p. 138 uses it; one line on p. 131 says + 3. The system follows + 4.
    assert.deepEqual(["coincidental", "vulgar", "witnessed"].map(style => R.magickDifficulty({ highest: 3, style }).diff), [6, 7, 8]);
  });
  assert.equal(Era.isVictorian(), false);
});
test("Victorian: Finance takes Computer's place; Energy Weapons and Jetpack don't exist (M20 Victorian Age pp. 119-120)", async () => {
  await victorian(() => {
    assert.equal(MTA.abilityLabels.computer, "Finance");
    for (const n of ["Computer", "Energy Weapons", "Jetpack"]) assert.equal(Era.anachronism(n), true, n);
    assert.equal(Era.anachronism("Academics"), false);
  });
  assert.notEqual(MTA.abilityLabels.computer, "Finance");
  assert.equal(Era.anachronism("Jetpack"), false, "a modern world keeps them");
});
test("Victorian creation: the era's affiliations: eight Traditions, ten Order of Reason Conventions (Technocratic) and the Crafts, each with its entry's Affinity Spheres (M20 Victorian Age pp. 47-113)", async () => {
  await victorian(() => {
    const T = Cr.affinityTable();
    assert.equal(T, Cr.VICTORIAN_AFFINITY);
    for (const n of ["Ahl-i-Batin", "Akashayana", "Chakravanti", "Chorus Celestial", "Dream-Speakers", "Order of Hermes", "Sahajiya", "Verbenae"]) assert.ok(n in T, `${n} is a Victorian Tradition`);
    for (const n of ["Society of Ether", "Virtual Adepts", "Iteration X", "Orphans"]) assert.ok(!(n in T), `${n} isn't offered in the Victorian Age`);
    assert.equal(Cr.VICTORIAN_CONVENTIONS.length, 10);
    assert.ok(Cr.VICTORIAN_CONVENTIONS.every(n => n in T && Cr.isTechnocratic(n)), "every Convention is in the list and Technocratic");
    assert.ok(!Cr.isTechnocratic("Verbenae") && Cr.isTechnocratic("Iteration X") && Cr.isTechnocratic("Order of Reason"));
    assert.deepEqual(Cr.affinityOptions({ affiliation: "Verbenae" }), ["life", "matter", "prime"], "Life; Matter, or Prime (p. 63)");
    assert.deepEqual(Cr.affinityOptions({ affiliation: "Guild of Electrodyne Engineers" }), ["matter", "prime", "forces"], "p. 87");
    assert.deepEqual(Cr.affinityOptions({ affiliation: "Hollow Ones" }), MTA.spheres, "Any (p. 106)");
    assert.deepEqual(Cr.affinityOptions({ affiliation: "Kopa Loei" }), MTA.spheres, "varies by island (p. 110)");
    // The first Sphere dot is still one of the affiliation's own (M20 Victorian Age p. 122, as M20 p. 257).
    const s = Cr.blankSpec("mage"); Object.assign(s, { affiliation: "Verbenae", affinity: "forces" }); s.spheres.forces = 1;
    assert.ok(Cr.analyze(s).errors.some(e => /Life|Matter|Prime/.test(e)), "a Victorian Verbena can't take Forces as affinity");
  });
  // Back in a modern world, the modern list (and its Verbenae: Life or Forces).
  assert.equal(Cr.affinityTable(), Cr.AFFINITY);
  assert.deepEqual(Cr.affinityOptions({ affiliation: "Verbenae" }), ["life", "forces"]);
});
test("Victorian creation: the Batini can't learn Entropy: an error in the Rules check, and the repair pass takes the dots away (M20 Victorian Age p. 48)", async () => {
  await victorian(() => {
    const s = Cr.blankSpec("mage");
    Object.assign(s, { name: "Test Batini", affiliation: "Ahl-i-Batin", affinity: "correspondence", arete: 2 });
    Object.assign(s.spheres, { correspondence: 2, mind: 2, entropy: 2 });
    assert.ok(Cr.analyze(s).errors.some(e => /cannot learn Entropy/.test(e) && /p\. 48/.test(e)), "no error for a Batini's Entropy");
    const { spec, fixes } = Cr.repair(s);
    assert.equal(spec.spheres.entropy, 0, "the repair pass left Entropy");
    assert.ok(fixes.some(f => /Entropy removed/.test(f)), `fixes: ${fixes.join(" | ")}`);
    assert.ok(!Cr.analyze(spec).errors.some(e => /cannot learn/.test(e)));
    assert.deepEqual(Cr.forbiddenSpheres("Verbenae"), [], "no other affiliation forbids a Sphere");
  });
});
test("Victorian: the Straits on a success: Elegant 0, Uncanny 1, Catastrophic 2 (M20 Victorian Age pp. 130-131)", async () => {
  await withSettings({ era: "victorian" }, () => {
    for (let h = 1; h <= 5; h++) {
      const g = style => R.paradoxGained({ style, highest: h, outcome: "success" });
      assert.deepEqual([g("coincidental"), g("vulgar"), g("witnessed")], [0, 1, 2]);
    }
  });
});
test("Victorian: the Straits on a botch: Elegant 1, Uncanny 1 + highest, Catastrophic 2 + 2 x highest (M20 Victorian Age pp. 130-131)", async () => {
  await withSettings({ era: "victorian" }, () => {
    for (let h = 1; h <= 5; h++) {
      const g = style => R.paradoxGained({ style, highest: h, outcome: "botch" });
      assert.deepEqual([g("coincidental"), g("vulgar"), g("witnessed")], [1, 1 + h, 2 + 2 * h]);
    }
  });
  // In a modern world an Elegant (coincidental) botch is the highest Sphere instead (M20 p. 502).
  assert.equal(R.paradoxGained({ style: "coincidental", highest: 4, outcome: "botch" }), 4);
});
test("Victorian: a failed (not botched) Uncanny or Catastrophic casting gives 1 Straits; a failed Elegant one 0 (M20 Victorian Age p. 133; M20 p. 501)", async () => {
  // The book numbers successes and botches only; Paradox rules apply to the Straits unless noted (p. 133), and a failed
  // vulgar Effect gains 1 Paradox in M20, so a failed Uncanny or Catastrophic casting gains 1, whatever its highest Sphere.
  await withSettings({ era: "victorian" }, () => {
    for (let h = 1; h <= 5; h++) {
      assert.equal(R.paradoxGained({ style: "vulgar", highest: h, outcome: "failure" }), 1);
      assert.equal(R.paradoxGained({ style: "witnessed", highest: h, outcome: "failure" }), 1);
      assert.equal(R.paradoxGained({ style: "coincidental", highest: h, outcome: "failure" }), 0, "Elegant: nothing on a failure");
    }
  });
  // The same as a modern failed vulgar Effect.
  assert.equal(R.paradoxGained({ style: "vulgar", highest: 3, outcome: "failure" }), 1);
  // The Resonance option covers successes only: a failure keeps its point.
  await withSettings({ era: "victorian", victorianResonance: true }, () => assert.equal(R.paradoxGained({ style: "witnessed", highest: 3, outcome: "failure" }), 1));
});
test("Victorian optional: Resonance instead of the Straits for successful Uncanny or Catastrophic magick; botches unchanged (M20 Victorian Age pp. 133-134)", async () => {
  assert.equal(Opt.ruleOn("va-resonance-instead-of-straits"), false);
  await withSettings({ era: "victorian", victorianResonance: true }, () => {
    assert.equal(Opt.ruleOn("va-resonance-instead-of-straits"), true);
    assert.equal(R.paradoxGained({ style: "vulgar", highest: 3, outcome: "success" }), 0);
    assert.equal(R.paradoxGained({ style: "witnessed", highest: 3, outcome: "success" }), 0);
    assert.equal(R.paradoxGained({ style: "vulgar", highest: 3, outcome: "botch" }), 4);
    assert.equal(R.paradoxGained({ style: "coincidental", highest: 3, outcome: "botch" }), 1);
  });
  // The option is the Victorian era's alone: a modern world with the setting left on still takes its Paradox.
  await withSettings({ victorianResonance: true }, () => assert.equal(R.paradoxGained({ style: "vulgar", highest: 3, outcome: "success" }), 1));
});
test("Victorian optional: Resonance instead of the Straits is 1 dot for Uncanny and for Catastrophic; the card and the rule text say so (M20 Victorian Age p. 133)", async () => {
  await withSettings({ era: "victorian", victorianResonance: true }, () => {
    const dots = (style, outcome) => R.victorianResonanceDots(style, outcome);
    assert.deepEqual([dots("coincidental", "success"), dots("vulgar", "success"), dots("witnessed", "success")], [0, 1, 1]);
    assert.deepEqual([dots("vulgar", "failure"), dots("witnessed", "botch")], [0, 0], "failures and botches give no Resonance");
    assert.match(game.i18n.format("MTA20.Cast.Card.ResonanceOne", { n: dots("witnessed", "success") }), /1 dot of Resonance/);
  });
  await withSettings({ era: "victorian" }, () => assert.equal(R.victorianResonanceDots("witnessed", "success"), 0, "off unless the option is on"));
  assert.equal(enText("MTA20.Cast.Card.ResonanceOther"), undefined, "no 2-dot card text left");
  assert.match(optRule("va-resonance-instead-of-straits").mechanics, /1 dot of fitting Resonance.*\(1 dot for either style\)/);
  assert.match(enText("MTA20.Settings.victorianResonance.Hint"), /1 dot of Resonance/);
});
test("Victorian: rote cards speak of the Straits (M20 Victorian Age pp. 130-131)", async () => {
  await withSettings({ era: "victorian" }, () => {
    assert.equal(R.roteParadox("vulgar", 3).short, "uncanny · 1 Straits");
    assert.equal(R.roteParadox("coincidental", 3).short, "elegant · botch 1");
  });
});
test("Victorian: the five Territories, and a Flux State's d10 chart (M20 Victorian Age pp. 137-139)", () => {
  assert.deepEqual(Object.keys(Era.TERRITORIES), ["", "heartland", "underworld", "edges", "wild", "flux"]);
  const T = Era.TERRITORIES;
  assert.match(T.heartland.hintEn, /highest Sphere \+ 5.*\(pp\. 137-138\)/);
  assert.match(T.flux.hintEn, /doubled.*1-3 Edges of Dominion, 4-6 Heartland of Empire, 7-10 Wild Lands.*\(pp\. 138-139\)/);
  for (const k of ["heartland", "underworld", "edges", "wild", "flux"]) assert.equal(T[k].hint.replace(/\s+/g, " "), T[k].hintEn.replace(/\s+/g, " "), `${k}: English text matches`);
});
test("Victorian optional rules: pages, and Victorian Craft's successes from the vehicle chart (M20 Victorian Age pp. 133-175)", () => {
  const pages = Object.fromEntries(OPTIONAL_RULES.filter(r => r.book === "M20 Victorian Age").map(r => [r.id, r.page]));
  assert.deepEqual(pages, { "va-victorian-resonance": "p. 133", "va-resonance-instead-of-straits": "pp. 133-134", "va-alienism": "p. 159",
    "va-teamwork-2": "p. 161", "va-military-tactics": "p. 163", "va-victorian-craft": "p. 164", "va-submarine-warfare": "p. 164",
    "va-high-noon": "pp. 170-171", "va-true-grit": "p. 170", "va-villain-master-plan-reversals": "pp. 174-175" });
  // p. 164: Durability x Structure successes, an hour each; its two examples are vehicles from the M20 chart.
  const ds = n => { const v = MTA.vehicleChart.find(x => x.name === n); return v.durability * v.structure; };
  assert.equal(ds("Light motorcycle"), 6); assert.equal(ds("Riot tank"), 150);
  assert.match(optRule("va-victorian-craft").mechanics, /10 x 15 = 150/);
  assert.match(optRule("va-teamwork-2").mechanics, /spending 2 of the pooled successes/);
  assert.match(optRule("va-submarine-warfare").mechanics, /Torpedo: difficulty 8, damage 30/);
});

/* ---------------- rules guardrails: the system checks the AI (module/rules/guardrails.mjs) ---------------- */
const GR = await import("../module/rules/guardrails.mjs");
test("guardrails: a casting's difficulty is the system's, with a note when the AI said another (M20 pp. 501-503)", () => {
  const ok = GR.checkMagickDifficulty({ spheres: [{ sphere: "forces", rank: 3 }], style: "vulgar", claimed: 7 });
  assert.equal(ok.diff, 7); assert.equal(ok.differs, false); assert.equal(ok.note, "");
  const w = GR.checkMagickDifficulty({ spheres: [{ sphere: "forces", rank: 3 }, { sphere: "prime", rank: 2 }], style: "witnessed", claimed: 7 });
  assert.equal(w.diff, 8); assert.equal(w.differs, true);
  assert.equal(w.note, "The AI said difficulty 7; by the rules it's 8 (Forces 3, vulgar, witnessed).");
  // The highest Sphere sets it, whatever order the AI listed them in; coincidental is highest + 3.
  assert.equal(GR.checkMagickDifficulty({ spheres: { mind: 1, life: 2 }, style: "coincidental", claimed: 4 }).diff, 5);
  // Modifiers are capped at ±3; no number from the AI means no note.
  const m = GR.checkMagickDifficulty({ spheres: { matter: 2 }, style: "coincidental", mods: 5 });
  assert.equal(m.diff, 8); assert.equal(m.note, ""); assert.match(m.why, /\+3 modifiers/);
});
test("guardrails: Quintessence lowers the recomputed difficulty, at most 3 below the base and never below 3 (M20 p. 502)", () => {
  assert.equal(GR.checkMagickDifficulty({ spheres: { forces: 3 }, style: "vulgar", quintessence: 2 }).diff, 5);
  const most = GR.checkMagickDifficulty({ spheres: { forces: 3 }, style: "vulgar", quintessence: 5, claimed: 2 });
  assert.equal(most.diff, 4);
  assert.equal(most.note, "The AI said difficulty 2; by the rules it's 4 (Forces 3, vulgar, −3 Quintessence (of 5 spent; the rest doesn't count)).");
  const floor = GR.checkMagickDifficulty({ spheres: { forces: 1 }, style: "coincidental", quintessence: 3, claimed: 1 });
  assert.equal(floor.diff, 3); assert.match(floor.note, /by the rules it's 3 \(Forces 1, coincidental, −1 Quintessence/);
});
test("guardrails: over 10, the recomputed casting says it's rolled at 10 with extra successes (M20 p. 503)", () => {
  const r = GR.checkMagickDifficulty({ spheres: { forces: 5 }, style: "witnessed", mods: 3, claimed: 10 });
  assert.equal(r.diff, 13); assert.equal(r.extra, 3);
  assert.equal(r.note, "The AI said difficulty 10; by the rules it's 13 (Forces 5, vulgar, witnessed, +3 modifiers, rolled at 10, needs 3 more successes).");
  const one = GR.checkMagickDifficulty({ spheres: { spirit: 5 }, style: "witnessed", mods: 1 });
  assert.equal(one.extra, 1); assert.match(one.why, /needs 1 more success$/);
});
test("guardrails: a trait roll's difficulty is the standard 6 (8 for Destiny) plus the circumstances named (M20 pp. 312, 386)", () => {
  const r = GR.checkTraitDifficulty({ traits: ["Perception", "Alertness"], modifiers: [{ label: "Heavy rain", value: 1 }], claimed: 9 });
  assert.equal(r.diff, 7); assert.equal(r.note, "The AI said difficulty 9; by the rules it's 7 (standard 6, Heavy rain +1).");
  const none = GR.checkTraitDifficulty({ traits: ["Wits", "Streetwise"], claimed: 8 });
  assert.equal(none.diff, 6); assert.equal(none.note, "The AI said difficulty 8; by the rules it's 6 (standard 6, no circumstances named).");
  assert.equal(GR.checkTraitDifficulty({ traits: ["Dexterity", "Stealth"], modifiers: [{ label: "Darkness", value: 2 }, { label: "Soft carpet", value: -1 }], claimed: 7 }).note, "");
  assert.equal(GR.checkTraitDifficulty({ traits: ["item.abc Destiny"], claimed: 8 }).diff, 8);
  const hard = GR.checkTraitDifficulty({ traits: ["Past Lives"], modifiers: [{ label: "Faded memory", value: 5 }] });
  assert.equal(hard.diff, 11); assert.equal(hard.extra, 1); assert.match(hard.why, /Faded memory \+3, rolled at 10, needs 1 more success/);
  assert.equal(GR.checkTraitDifficulty({ traits: ["Strength"], modifiers: [{ label: "Help", value: -3 }, { label: "Tools", value: -3 }] }).diff, 2);
});
test("guardrails: the Sphere check flags healing without Life, and not with Life 2 (M20 Life ●● / ●●●)", () => {
  const f = GR.effectFitFlags("Heal my friend's gunshot wound", [{ sphere: "prime", rank: 2 }]);
  assert.equal(f.length, 1); assert.equal(f[0].sphere, "life");
  assert.equal(f[0].text, "Healing needs Life; this Effect has none: add Life 2 to heal yourself, Life 3 for others.");
  assert.deepEqual(GR.effectFitFlags("Heal my friend's gunshot wound", [{ sphere: "life", rank: 2 }]), []);
  assert.match(GR.effectFitFlags("Healing touch", { life: 1 })[0].text, /^Healing needs Life 2; this Effect has Life 1/);
});
test("guardrails: the Sphere check flags teleporting at Correspondence 2, not at 3 (M20 Correspondence ●●●)", () => {
  const f = GR.effectFitFlags("I teleport across the city to the Chantry", { correspondence: 2 });
  assert.equal(f.length, 1);
  assert.equal(f[0].text, "Teleporting needs Correspondence 3; this Effect has Correspondence 2: Correspondence 3 moves yourself, Correspondence 4 moves others.");
  assert.deepEqual(GR.effectFitFlags("I teleport across the city to the Chantry", { correspondence: 3 }), []);
});
test("guardrails: the Sphere check flags a spirit summoning without Spirit, and binding below Spirit 4 (M20 Spirit ●● / ●●●●)", () => {
  const f = GR.effectFitFlags("Summon a fire spirit to guard the door", { forces: 2 });
  assert.equal(f.length, 1); assert.equal(f[0].sphere, "spirit"); assert.match(f[0].text, /^Calling or speaking with spirits needs Spirit; this Effect has none/);
  assert.deepEqual(GR.effectFitFlags("Summon a fire spirit to guard the door", { spirit: 2 }), []);
  const bind = GR.effectFitFlags("Summon the spirit and bind the spirit into the knife", { spirit: 2 });
  assert.equal(bind.length, 1); assert.equal(bind[0].rank, 4);
});
test("guardrails: the Sphere check's other cases (Mind, Matter, Forces, Time, Prime), and no false alarms on plain words", () => {
  const sp = (text, spheres) => GR.effectFitFlags(text, spheres).map(f => `${f.sphere} ${f.rank}`);
  assert.deepEqual(sp("Read the guard's mind", {}), ["mind 2"]);
  assert.deepEqual(sp("Control his mind and make him open the gate", { mind: 3 }), ["mind 4"]);
  assert.deepEqual(sp("Transmute the lead pipe into gold", { prime: 2 }), ["matter 2"]);
  assert.deepEqual(sp("Hurl a bolt of lightning at the van", { entropy: 2 }), ["forces 2"]);
  assert.deepEqual(sp("Look into the past of this room", { mind: 2 }), ["time 2"]);
  assert.deepEqual(sp("Conjure a sword out of thin air", { matter: 2 }), ["prime 2"]);
  // Words that only look like a need.
  assert.deepEqual(sp("Make the guard forget us, and the fire door's lock simply gives.", { mind: 3, matter: 2 }), []);
  assert.deepEqual(sp("Lift his spirits with a joke and look past the guard", { mind: 2 }), []);
  assert.deepEqual(sp("A health check on the cabal", {}), []);
  assert.deepEqual(sp("Heal the rift in the Gauntlet", { spirit: 3 }), []);
  assert.deepEqual(sp("Ward the door against the creature that breathes fire", { correspondence: 4, life: 2 }), []);
  // Only flags: the Spheres given are not changed.
  const spheres = [{ sphere: "prime", rank: 2 }]; GR.effectFitFlags("heal me", spheres); assert.deepEqual(spheres, [{ sphere: "prime", rank: 2 }]);
});
test("guardrails: a ruling with a source shows it; one without is a Judgement call; the Storyteller's calls are theirs", () => {
  const cited = { question: "Vulgar difficulty", ruling: "Highest Sphere + 4.", source: "M20 p. 501" };
  assert.deepEqual(GR.rulingLabel(cited), { kind: "cited", label: "Source: M20 p. 501", source: "M20 p. 501" });
  assert.match(GR.rulingHtml(cited), /Source: M20 p\. 501/); assert.doesNotMatch(GR.rulingHtml(cited), /Judgement call/);
  const bare = { question: "Does rain wash out chalk?", ruling: "Within a scene.", source: "" };
  assert.equal(GR.rulingLabel(bare).kind, "judgement"); assert.equal(GR.rulingLabel(bare).label, "Judgement call");
  assert.match(GR.rulingHtml(bare), /Judgement call/);
  // Coincidental or vulgar, witnesses, plausibility: the Storyteller's call, even with a page given.
  assert.equal(GR.rulingLabel({ question: "Is this coincidental?", ruling: "Yes.", source: "M20 p. 529" }).kind, "storyteller");
  assert.equal(GR.rulingLabel({ question: "Do the cameras count as witnesses?", ruling: "No.", source: "" }).kind, "storyteller");
  assert.equal(GR.rulingLabel({ question: "Lock trick", ruling: "Locks fail.", source: "", storyteller_call: true }).label, "Storyteller's call");
  assert.match(GR.rulingHtml({ question: "Lock trick", ruling: "Locks fail.", storyteller_call: true }), /The AI's view:.*Storyteller's call/s);
  assert.equal(GR.difficultySource("").label, "Judgement call"); assert.equal(GR.difficultySource("Mage Reference: Combat").label, "Source: Mage Reference: Combat");
  // Escaped for the card.
  assert.doesNotMatch(GR.rulingHtml({ ruling: "<img src=x onerror=alert(1)>", source: "" }), /<img/);
});
test("guardrails: Victorian worlds name the styles Elegant, Uncanny and Catastrophic in the note (M20 Victorian Age p. 130)", async () => {
  await withSettings({ era: "victorian" }, () => {
    assert.match(GR.checkMagickDifficulty({ spheres: { forces: 2 }, style: "vulgar", claimed: 5 }).note, /by the rules it's 6 \(Forces 2, Uncanny\)/);
  });
});

/* ---------------- the nine Sorcerer and Victorian rulings (M20 Sorcerer pp. 13-15, 105; M20 Victorian Age pp. 133-138) ---------------- */
const Cond = await import("../module/dice/conditions.mjs");
/** A sorcerer with Paths, rituals and phenomena as items; update() writes into its data, as Foundry would. */
function sorcererOf({ quint = 0, hung = [], paths = [{ name: "Fortune", value: 3 }], rituals = [], phenomena = [], xp = 0, affinity = "" } = {}) {
  const sys = { attributes: { intelligence: { value: 3 } }, abilities: { occult: { value: 3 } }, casting: { attribute: "intelligence", affinity }, style: "hedge",
    willpower: { value: 5, max: 5 }, quintessence: quint, hung: [...hung], woundPenalty: 0, experience: { total: xp, spent: 0, log: "" } };
  const item = (type, d, i) => ({ id: `${type}${i}`, type, name: d.name, system: type === "path"
    ? { value: d.value, ability: "occult", spells: true, aspects: [], special: [], levels: [], failure: "", wpPerLevel: false, known: [], affinity: false }
    : type === "ritual" ? { path: d.path ?? "Fortune", level: d.level, boost: d.boost ?? "unique", successes: d.successes ?? 1, difficulty: 0, effect: "", time: "" }
    : { value: d.value, levels: [] }, update: async () => {} });
  const items = [...paths.map((d, i) => item("path", d, i)), ...rituals.map((d, i) => item("ritual", d, i)), ...phenomena.map((d, i) => item("phenomenon", d, i))];
  const a = actorOf(sys, { type: "sorcerer", items });
  a.update = async u => { for (const [k, v] of Object.entries(u)) { const ks = k.split("."); let o = a; for (const p of ks.slice(0, -1)) o = o[p]; o[ks.at(-1)] = v; } };
  for (const i of items) i.parent = a;
  return a;
}
/** Run with the Cast window answered by `form` (the fields a player would set), noting warnings; dice from `faces`. */
async function casting(form, faces, fn) {
  const warned = [], was = foundry.applications, warn = ui.notifications.warn;
  let shown = null;
  foundry.applications = {
    api: { DialogV2: { wait: async o => { shown = o; return form ? o.buttons[0].callback(null, { form }) : null; } } },
    ux: { FormDataExtended: class { constructor(f) { this.object = f; } } },
    handlebars: { renderTemplate: async () => "<div class=\"mta-card\"></div>" }
  };
  ui.notifications.warn = m => { warned.push(m); };
  FACES = [...faces];
  const posted = POSTED.length;
  try { const r = await fn(); return { r, warned, shown, posted: POSTED.slice(posted) }; }
  finally { foundry.applications = was; if (was === undefined) delete foundry.applications; ui.notifications.warn = warn; FACES = []; }
}
const SIX_TENS = [10, 10, 10, 10, 10, 10];

test("Ruling 3: hung spells weigh on all the sorcerer's rolls: Path rolls, phenomena, and every trait roll and attack through the Conditions box (M20 Sorcerer p. 15)", () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(Cond.hungSpellPenalty), [0, 0, 1, 1, 2, 2]);
  // The shared place an actor's roll difficulty is set: the Conditions box rows (dice/conditions.mjs autoConditions).
  const three = sorcererOf({ hung: [{ id: "h1" }, { id: "h2" }, { id: "h3" }] });
  const row = Cond.autoConditions(three).find(c => c.id === "hung");
  assert.ok(row, "the trait roll and attack windows list the hung spells");
  assert.deepEqual([row.kind, row.value, row.page], ["diff", 1, "M20 Sorcerer p. 15"]);
  assert.match(row.label, /Hung spells: 3 held/);
  assert.ok(Cond.autoConditions(three, { attack: true }).some(c => c.id === "hung"), "attacks too");
  // Rolls that skip the Conditions box (resisting magick, aborting to a defence) still carry it.
  assert.deepEqual(Cond.alwaysConditions(three).map(c => c.value), [1]);
  assert.deepEqual(Cond.alwaysConditions(sorcererOf({ hung: [{ id: "h1" }] })), [], "one hung spell: no penalty yet");
  assert.deepEqual(Cond.alwaysConditions(actorOf({ attributes: {} })), [], "a mage has no hung spells");
  // Path rolls and phenomena use the same number.
  assert.equal(So.pathDifficulty({ level: 2, hung: 4 }).diff, 6 + Cond.hungSpellPenalty(4));
  assert.equal(So.phenomenonDifficulty({ level: 2, hung: 4 }), 5 + Cond.hungSpellPenalty(4));
});

test("Ruling 4: hanging needs at least 1 Quintessence or Tass and spends it; without it the casting is refused before anything is paid (M20 Sorcerer p. 15)", async () => {
  assert.deepEqual(So.hangQuintessence({ held: 0, hang: true }), { ok: false, spend: 0, forDifficulty: 0 });
  assert.deepEqual(So.hangQuintessence({ held: 1, hang: true }), { ok: true, spend: 1, forDifficulty: 0 });
  assert.deepEqual(So.hangQuintessence({ held: 3, spent: 3, hang: true }), { ok: true, spend: 3, forDifficulty: 2 }, "one point is kept back to hang it");
  assert.deepEqual(So.hangQuintessence({ held: 3, spent: 2 }), { ok: true, spend: 2, forDifficulty: 2 }, "not hanging: no extra point");
  // No Quintessence: refused with a clear message; no Willpower spent, nothing rolled.
  const broke = sorcererOf({ quint: 0 });
  const no = await casting({ "aspect.area": 1, hang: true, quint: 0, witnesses: 0 }, SIX_TENS, () => So.castPath(broke, broke.items[0]));
  assert.equal(no.r, null);
  assert.deepEqual(no.warned, [`${broke.name} has no Quintessence or Tass: hanging a spell or ritual needs at least 1 point, and spends it (M20 Sorcerer p. 15).`]);
  assert.equal(broke.system.willpower.value, 5); assert.equal(no.posted.length, 0);
  // With 3: 2 against the difficulty and 1 to hang it, all spent; 2 Willpower (casting + hanging).
  const rich = sorcererOf({ quint: 3 });
  const yes = await casting({ "aspect.area": 1, hang: true, quint: 3, witnesses: 0 }, SIX_TENS, () => So.castPath(rich, rich.items[0]));
  assert.equal(yes.r.outcome, "success");
  assert.equal(rich.system.quintessence, 0); assert.equal(rich.system.willpower.value, 3);
  assert.equal(yes.r.requestedDifficulty, 4, "level 1 + 4, -1 for the two points against the difficulty");
  assert.equal(rich.system.hung.length, 1);
});

test("Ruling 4: rituals can be hung like spells, at the same cost, and do what they do when released (M20 Sorcerer p. 15)", async () => {
  const s = sorcererOf({ quint: 1, rituals: [{ name: "Luck Charm", level: 2, boost: "successes" }] });
  const rite = s.items.find(i => i.type === "ritual");
  const c = await casting({ "aspect.area": 1, hang: true, quint: 0, witnesses: 0 }, SIX_TENS, () => So.castRitual(s, rite));
  assert.match(c.shown.content, /name="hang"/, "the ritual's Cast window offers Hang it");
  assert.equal(c.r.outcome, "success");
  assert.equal(s.system.quintessence, 0, "1 Quintessence or Tass spent"); assert.equal(s.system.willpower.value, 3, "1 Willpower + 1 to hang it");
  assert.deepEqual(s.system.hung.map(h => [h.name, h.ritual, h.level]), [["Luck Charm", rite.id, 2]]);
  // The hung ritual weighs on rolls like a hung spell; released, it takes effect.
  await casting(null, [], () => So.releaseHung(s, s.system.hung[0].id));
  assert.equal(s.system.hung.length, 0);
  // A Store Spell (or anything else) cast into an object is never hung: the window offers it for spells and rituals, not for stored spells.
  assert.doesNotMatch((await casting(null, [], () => So.castPath(sorcererOf(), sorcererOf().items[0], { store: { object: "Ring" } }))).shown.content, /name="hang"/);
});

test("Ruling 5: Simplified Aspects (optional, off by default) apply to rituals in the Cast window too, at the rating (+1 for a one-rank-higher ritual) (M20 Sorcerer p. 14)", async () => {
  const s = () => sorcererOf({ rituals: [{ name: "Fortune's Reach", level: 3, boost: "rank" }] });
  // Off: the dots as chosen, a success each.
  const off = s(); const offR = await casting({ "aspect.area": 2, "aspect.range": 1, witnesses: 0 }, SIX_TENS, () => So.castRitual(off, off.items[1]));
  assert.equal(offR.r.needed, 3);
  assert.doesNotMatch(offR.shown.content, /Simplified/);
  await withSettings({ sorcSimplifiedAspects: true }, async () => {
    const on = s(); const onR = await casting({ "aspect.area": true, "aspect.range": true, witnesses: 0 }, SIX_TENS, () => So.castRitual(on, on.items[1]));
    assert.match(onR.shown.content, /Simplified: 1 success each/, "the ritual's window ticks Aspects");
    assert.equal(onR.r.needed, 2, "two Aspects, one success each");
    // Path 3, a ritual that works one rank higher: each Aspect at 4.
    assert.deepEqual(onR.posted.at(-1).flags.mta20.sorcery.aspects, { Area: 4, Range: 4 });
  });
});

test("Ruling 6: a sorcerer's experience on the sheet follows the chart: Path ×7 (Affinity ×6), phenomenon ×7, new Numina 7, Secondary Numina 21, a new ritual its level (M20 Sorcerer p. 105)", async () => {
  // Path and phenomenon raises.
  assert.deepEqual([1, 2, 3, 4].map(c => Exp.costBetween("path", c, c + 1)), [7, 14, 21, 28]);
  assert.deepEqual([1, 2, 3, 4].map(c => Exp.costBetween("path", c, c + 1, { affinity: true })), [6, 12, 18, 24]);
  assert.deepEqual([1, 2, 3, 4].map(c => Exp.costBetween("phenomenon", c, c + 1)), [7, 14, 21, 28]);
  assert.equal(Exp.costBetween("path", 0, 1), 7, "a new Path"); assert.equal(Exp.costBetween("phenomenon", 0, 1, { secondary: true }), 21, "Secondary Numina");
  assert.equal(Exp.costBetween("path", 3, 2), -14, "lowering gives the points back");
  // On the sheet: what a sorcerer who pays with experience is charged.
  const s = sorcererOf({ xp: 100, affinity: "Fortune", paths: [{ name: "Fortune", value: 2 }, { name: "Alchemy", value: 2 }] });
  const [fortune, alchemy] = s.items;
  assert.equal(Exp.itemUpdateCost(fortune, { system: { value: 3 } }), 12, "the Affinity Path, 2 → 3: ×6");
  assert.equal(Exp.itemUpdateCost(alchemy, { system: { value: 3 } }), 14, "another Path: ×7");
  assert.equal(Exp.itemCost(s, { type: "path", name: "Weather Control", system: { value: 1 } }), 7, "a new Path of the sorcerer's own kind");
  assert.equal(Exp.itemCost(s, { type: "phenomenon", name: "Telepathy", system: { value: 1 } }), 21, "the first phenomenon of a hedge wizard: Secondary Numina");
  const both = sorcererOf({ xp: 100, phenomena: [{ name: "Telepathy", value: 1 }] });
  assert.equal(Exp.itemCost(both, { type: "phenomenon", name: "Precognition", system: { value: 1 } }), 7, "once the second kind is open, a new one is 7");
  assert.equal(Exp.itemUpdateCost(both.items.find(i => i.type === "phenomenon"), { system: { value: 2 } }), 7, "phenomenon 1 → 2: ×7");
  // A new ritual costs its level; changing the level pays the difference.
  assert.deepEqual([1, 3, 5].map(level => Exp.itemCost(s, { type: "ritual", name: "R", system: { level } })), [1, 3, 5]);
  const r = sorcererOf({ xp: 100, rituals: [{ name: "R", level: 2 }] }).items.find(i => i.type === "ritual");
  assert.equal(Exp.itemUpdateCost(r, { system: { level: 4 } }), 2);
  // The other rows: Attribute ×4, Ability ×2 (new 3), Willpower ×1 (current rating).
  assert.deepEqual([Exp.costBetween("attribute", 2, 3), Exp.costBetween("ability", 0, 1), Exp.costBetween("ability", 2, 3), Exp.costBetween("willpower", 5, 6)], [8, 3, 4, 5]);
  // Backgrounds follow the world's setting (off: the Storyteller raises them, free).
  const bg = { type: "background", name: "Library", system: { value: 2 } };
  assert.equal(Exp.itemCost(s, bg), 0);
  await withSettings({ xpBackgrounds: true }, () => assert.equal(Exp.itemCost(s, bg), 3 + 3));
  // Free while the character is being made (no experience awarded yet), and a mage's Spheres are unchanged.
  assert.equal(Exp.itemCost(sorcererOf(), { type: "path", name: "Fortune", system: { value: 1 } }), 0);
  assert.equal(Exp.costBetween("sphere", 2, 3), 16);
});

test("Ruling 7: a ritual more than one level above its Path is refused; a one-rank-higher ritual may be one level above, its Aspects to the Path + 1 (M20 Sorcerer p. 14)", async () => {
  const can = (level, boost) => So.ritualCastable({ level, rating: 3, boost });
  assert.deepEqual([can(3, "unique"), can(4, "rank"), can(4, "unique"), can(5, "rank"), can(5, "successes")].map(x => x.why || "ok"), ["ok", "ok", "above", "farAbove", "farAbove"]);
  const s = sorcererOf({ rituals: [{ name: "Far Rite", level: 5, boost: "rank" }, { name: "Near Rite", level: 4, boost: "rank" }] });
  const far = await casting({ witnesses: 0 }, SIX_TENS, () => So.castRitual(s, s.items[1]));
  assert.equal(far.shown, null, "no Cast window"); assert.equal(far.posted.length, 0);
  assert.deepEqual(far.warned, [`Far Rite is level 5, more than one level above ${s.name}'s Fortune (3): it can't be performed. Even a ritual that works as if one rank higher reaches only one level past the Path (M20 Sorcerer p. 14).`]);
  const near = await casting({ "aspect.area": 4, witnesses: 0 }, SIX_TENS, () => So.castRitual(s, s.items[2]));
  assert.match(near.shown.content, /<option value="4">4:/, "Aspects go to 4 (Path 3 + 1)");
  assert.doesNotMatch(near.shown.content, /<option value="5">5:/);
  assert.equal(near.r.outcome, "success");
});

test("Ruling 8: Passengers 4 and 5 (\"two passengers\", \"three passengers\") are you plus two or three people, as the system reads them (M20 Sorcerer p. 13)", () => {
  const p = SC.aspects.passengers.scale;
  assert.deepEqual(p.slice(2), ["you and one person", "you and two people", "you and three people"]);
  // What the code does with it: the dots are the spell's level and cost, like any Aspect.
  assert.deepEqual(So.spellCost({ dots: [5] }), { level: 5, cost: 5 });
});

test("Ruling 9: Thresholds at 9+ and the Heartland's +5 for overt daylight workings are hints only and change no difficulty (M20 p. 387; M20 Victorian Age pp. 137-138)", async () => {
  // Thresholds is a "by hand" optional rule: turning it on changes no number.
  assert.equal(Opt.AUTOMATED.has("thresholds"), false);
  const before = ["coincidental", "vulgar", "witnessed"].map(style => R.magickDifficulty({ highest: 5, style, mods: 1 }).diff);
  await withSettings({ optionalRules: { thresholds: true } }, () => {
    assert.equal(Opt.ruleOn("thresholds"), true);
    assert.deepEqual(["coincidental", "vulgar", "witnessed"].map(style => R.magickDifficulty({ highest: 5, style, mods: 1 }).diff), before);
    assert.deepEqual([9, 10, 11].map(P.overTenExtra), [0, 0, 1], "only the core rule's over-10 successes");
  });
  // The Heartland: the Cast window shows its hint; the difficulty is the style's, as everywhere.
  await victorian(async () => {
    const plain = ["coincidental", "vulgar", "witnessed"].map(style => R.magickDifficulty({ highest: 3, style }).diff);
    const was = canvas.scene;
    canvas.scene = { getFlag: (ns, k) => k === "territory" ? "heartland" : null };
    try {
      assert.equal(Era.sceneTerritory(), "heartland");
      assert.match(Era.TERRITORIES.heartland.hintEn, /highest Sphere \+ 5/);
      assert.deepEqual(["coincidental", "vulgar", "witnessed"].map(style => R.magickDifficulty({ highest: 3, style }).diff), plain);
      assert.deepEqual(plain, [6, 7, 8]);
    } finally { canvas.scene = was; }
  });
});

test("Prime and Matter ladders agree with the book: making things from nothing is Prime 2; transmuting one material into another is Matter 2 (M20 pp. 518, 520)", async () => {
  const sr = MTA.en?.sphereRanks ?? MTA.sphereRanks;
  assert.match(sr.prime[1], /from nothing/); assert.doesNotMatch(sr.prime[2], /from nothing/);
  assert.match(sr.prime[2], /^Channel Quintessence/);
  assert.match(sr.matter[1], /^Transmute one simple substance into another/); assert.doesNotMatch(sr.matter[2], /Transmute/);
  for (const k of ["prime", "matter"]) sr[k].forEach((r, i) => assert.equal(enText(`MTA20.SphereRank.${k}.Rank${i + 1}`), r, `${k} ${i + 1}: en.json says the same`));
  // The AI's shared rules and the guardrail say the same.
  const { readFileSync } = await import("node:fs");
  assert.match(readFileSync(new URL("../module/ai/knowledge.mjs", import.meta.url), "utf8"), /from nothing needs Prime \(Quintessence\) at rank 2.*Matter 2/);
  assert.deepEqual(GR.effectFitFlags("Conjure a sword out of thin air", { matter: 2, prime: 2 }), []);
  assert.deepEqual(GR.effectFitFlags("Transmute the lead pipe into gold", { matter: 2 }), []);
  assert.deepEqual(GR.effectFitFlags("Conjure a sword out of thin air", { matter: 2, prime: 1 }).map(f => `${f.sphere} ${f.rank}`), ["prime 2"]);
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

/* ---------------- accessibility (templates, module/a11y.mjs) ---------------- */
test("Accessibility: every icon-only button or link in the templates has an aria-label, every <img> has alt, and every label key is in en.json", async () => {
  const fs = await import("node:fs"), path = await import("node:path"), { fileURLToPath } = await import("node:url");
  const repo = fileURLToPath(new URL("../", import.meta.url));
  const files = []; const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (p.endsWith(".hbs")) files.push(p); } };
  walk(path.join(repo, "templates"));
  const missing = [], noAlt = [], badKey = []; let controls = 0;
  const has = k => k.split(".").reduce((o, p) => o?.[p], EN) !== undefined;
  for (const f of files) {
    const s = fs.readFileSync(f, "utf8"), rel = path.relative(repo, f);
    for (const m of s.matchAll(/<(a|button)\b([^>]*)>\s*(?:<i\b[^>]*><\/i>|<img\b[^>]*>)\s*<\/\1>/g)) { controls++; if (!/aria-label=/.test(m[2])) missing.push(`${rel}: ${m[0].slice(0, 100)}`); }
    for (const m of s.matchAll(/<img\b[^>]*>/g)) if (!/\balt=/.test(m[0])) noAlt.push(`${rel}: ${m[0].slice(0, 100)}`);
    for (const m of s.matchAll(/aria-label="\{\{localize ['"]([^'"]+)['"][^}]*\}\}"/g)) if (!has(m[1])) badKey.push(`${rel}: ${m[1]}`);
  }
  assert.ok(controls > 80, `only ${controls} icon-only controls found`);
  assert.deepEqual(missing, [], `icon-only controls with no aria-label:\n${missing.join("\n")}`);
  assert.deepEqual(noAlt, [], `images with no alt:\n${noAlt.join("\n")}`);
  assert.deepEqual(badKey, [], `aria-label keys missing from en.json:\n${badKey.join("\n")}`);
});

test("Accessibility: the dot readout and the a11y keys are in en.json", () => {
  for (const k of ["DotValue", "DieHit", "DieOne", "DieTen", "DieMiss", "DieAuto", "Dice", "WheelBox", "WheelQuint", "WheelParadox", "WheelEmpty", "AddRow", "OpenReference"])
    assert.ok(EN.MTA20.A11y?.[k], `MTA20.A11y.${k}`);
  assert.match(EN.MTA20.A11y.DotValue, /\{label\}.*\{value\}.*\{max\}/);
});

/* ---------------- help (module/help/pages.mjs, module/help/help.mjs): the pages can't go stale ---------------- */
const HelpP = await import("../module/help/pages.mjs");
const HelpH = await import("../module/help/help.mjs");
const { TIERS: HelpTiers } = await import("../module/tiers.mjs");
/** The system's own code, as { rel ("apps/chase.mjs"), code (comments removed) }, mta20.mjs as "../mta20.mjs". */
const helpSources = await (async () => {
  const fs = await import("node:fs"), path = await import("node:path"), { fileURLToPath } = await import("node:url");
  const repo = fileURLToPath(new URL("../", import.meta.url)), mod = path.join(repo, "module"), out = [];
  const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (p.endsWith(".mjs")) out.push(p); } };
  walk(mod); out.push(path.join(repo, "mta20.mjs"));
  return out.map(f => ({ rel: path.relative(mod, f).replace(/\\/g, "/"), code: fs.readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "") }));
})();
/** The [[kind:value]] marks in every text of every page. */
const helpMarks = () => {
  const out = [];
  for (const [id, p] of Object.entries(HelpP.PAGES)) {
    const texts = [p.purpose, ...(p.steps ?? []), ...(p.sections ?? []).flatMap(s => [s.text, ...(s.list ?? [])])].filter(Boolean);
    for (const s of texts) for (const m of s.matchAll(/\[\[(page|cmd|setting):([^\]|]+)(?:\|[^\]]+)?\]\]/g)) out.push({ id, kind: m[1], value: m[2] });
  }
  return out;
};
const allowsAt = tier => f => HelpTiers[tier]?.shows[f] !== false;

test("Help: every page has a title, a group, what it's for, and links, marks and commands that resolve", () => {
  const P = HelpP.PAGES, bad = [];
  const cmds = new Set(HelpP.COMMANDS.map(c => c.cmd));
  for (const [id, p] of Object.entries(P)) {
    if (!p.title || !p.purpose || !HelpP.GROUPS.includes(p.group)) bad.push(`${id}: title, purpose or group`);
    if (!p.steps?.length && !p.sections?.length) bad.push(`${id}: no steps`);
    for (const l of p.links ?? []) if (!P[l]) bad.push(`${id} links to ${l}`);
    for (const c of p.commands ?? []) if (!cmds.has(c)) bad.push(`${id} names ${c}, which isn't in COMMANDS`);
    if (p.tier && !["ai", "cogm", "stt", "autoHandouts"].includes(p.tier)) bad.push(`${id}: tier ${p.tier}`);
  }
  for (const m of helpMarks()) {
    if (m.kind === "page" && !P[m.value]) bad.push(`${m.id}: [[page:${m.value}]]`);
    if (m.kind === "cmd" && !cmds.has(m.value)) bad.push(`${m.id}: [[cmd:${m.value}]]`);
  }
  for (const c of HelpP.COMMANDS) if (!P[c.page]) bad.push(`${c.cmd} points at ${c.page}`);
  for (const id of [...HelpP.TIPS, ...HelpP.PLAYER_START]) if (!P[id]) bad.push(`tip or start page ${id}`);
  assert.deepEqual(bad, []);
  assert.ok(Object.keys(P).length >= 50, `only ${Object.keys(P).length} pages`);
});

test("Help: every setting a page names (its list and [[setting:]] marks) is registered by the system", () => {
  const keys = new Set();
  for (const { code } of helpSources) {
    for (const m of code.matchAll(/register(?:Menu)?\(\s*"mta20",\s*"(\w+)"/g)) keys.add(m[1]);
    for (const m of code.matchAll(/\breg\(\s*"(\w+)"/g)) keys.add(m[1]);
  }
  assert.ok(keys.size > 60, `only ${keys.size} settings found in the code`);
  const named = [...Object.entries(HelpP.PAGES).flatMap(([id, p]) => (p.settings ?? []).map(k => [id, k])),
    ...helpMarks().filter(m => m.kind === "setting").map(m => [m.id, m.value])];
  const missing = named.filter(([, k]) => !keys.has(k)).map(([id, k]) => `${id}: ${k}`);
  assert.deepEqual(missing, [], "pages name settings the system doesn't register");
  // Each named setting has a name and a plain explanation in English (or is named where it's shown).
  const S = EN.MTA20.Settings;
  const unnamed = [...new Set(named.map(([, k]) => k))].filter(k => !(S[k]?.Name) && !["aiAutoHandouts", "aiVoiceAuto", "voiceLearn"].includes(k));
  assert.deepEqual(unnamed, [], "named settings without a Name in en.json");
  const noHint = [...new Set(named.map(([, k]) => k))].filter(k => S[k]?.Name && !S[k]?.Hint);
  assert.deepEqual(noHint, [], "named settings without a Hint in en.json");
});

test("Help: every chat command the help names is handled by a chatMessage hook", () => {
  const res = [];
  for (const { code } of helpSources) for (const m of code.matchAll(/\/\^\\\/((?:\\.|[^/\n])*)\/([a-z]*)/g)) { try { res.push(new RegExp(`^\\/${m[1]}`, m[2])); } catch { /* not a command */ } }
  assert.ok(res.length >= 15, `only ${res.length} command patterns found`);
  const unhandled = HelpP.COMMANDS.map(c => c.cmd).filter(c => !res.some(r => r.test(`${c} x`)));
  assert.deepEqual(unhandled, [], "commands in the help that nothing handles");
});

test("Help: every window class in module/ has a page, and every file that opens a dialog or picture window", () => {
  const classes = [], files = [];
  for (const { rel, code } of helpSources) {
    for (const m of code.matchAll(/class\s+(\w+)\s+extends\s+([^{]+)\{/g)) if (/ApplicationV2|SheetV2|HandlebarsApplicationMixin|DialogV2/.test(m[2])) classes.push(m[1]);
    if (/DialogV2\(\)\.|DialogV2\.(wait|prompt|confirm|input|query)\b|new\s+(foundry\.applications\.api\.)?DialogV2\(|ImagePopout\(|\bformDialog\(\{/.test(code) && !rel.startsWith("help/")) files.push(rel);
  }
  assert.ok(classes.length >= 35 && files.length >= 35, `${classes.length} classes, ${files.length} dialog files`);
  assert.deepEqual(classes.filter(c => !HelpP.PAGES[HelpP.CLASS_PAGES[c]]), [], "window classes with no help page (add them to CLASS_PAGES)");
  assert.deepEqual(files.filter(f => !HelpP.PAGES[HelpP.FILE_PAGES[f]]), [], "files that open dialogs with no help page (add them to FILE_PAGES)");
  const rels = new Set(helpSources.map(s => s.rel));
  assert.deepEqual(Object.keys(HelpP.FILE_PAGES).filter(f => !rels.has(f)), [], "FILE_PAGES names files that don't exist");
  // A dialog made by a shared helper takes the page of the file that called it.
  assert.equal(HelpH.pageFromStack("at w (http://x/systems/mta20/module/dice/helpers.mjs:18:3)\n    at async castMagick (http://x/systems/mta20/module/dice/cast.mjs:479:9)"), "casting");
  assert.equal(HelpH.pageFromStack("at w (http://x/systems/mta20/module/dice/helpers.mjs:18:3)"), "rolling");
  assert.equal(HelpH.pageFromStack("at confirm (http://x/systems/mta20/module/apps/chase.mjs:459:9)"), "chase");
});

test("Help: /help filters by tier and by role", () => {
  const cmds = o => HelpH.commandsFor(o).map(c => c.cmd), pages = o => HelpH.pagesFor(o).map(([id]) => id);
  const gmBasic = { isGM: true, allows: allowsAt("basic") }, gmFull = { isGM: true, allows: allowsAt("full") }, gmAssisted = { isGM: true, allows: allowsAt("assisted") };
  const player = { isGM: false, allows: allowsAt("full") };
  // Basic: no AI page or command at all.
  assert.ok(!cmds(gmBasic).includes("/cogm") && !cmds(gmBasic).includes("/cost"));
  assert.ok(pages(gmBasic).every(id => !HelpP.PAGES[id].tier), "an AI page is listed in Basic");
  assert.ok(pages(gmBasic).includes("chase") && pages(gmBasic).includes("chronicle") && pages(gmBasic).includes("handouts"));
  // AI-assisted: the AI tools, not the co-GM or speech to chat.
  assert.ok(pages(gmAssisted).includes("generator") && !pages(gmAssisted).includes("cogm") && !pages(gmAssisted).includes("speech"));
  assert.ok(cmds(gmFull).includes("/cogm") && pages(gmFull).includes("cogm") && pages(gmFull).includes("speech"));
  // Players: no Storyteller pages or commands; the player guide is there.
  assert.ok(!cmds(player).includes("/chase") && !cmds(player).includes("/st") && cmds(player).includes("/rule") && cmds(player).includes("/help"));
  assert.ok(pages(player).includes("player-guide") && !pages(player).includes("hub") && !pages(player).includes("chase"));
  assert.ok(pages(player).every(id => !HelpP.PAGES[id].gm));
});

test("Help: the search finds the page for the words; a feature's name opens it outright", () => {
  const gm = { isGM: true, allows: allowsAt("full") };
  assert.equal(HelpH.searchPages("how do I run a chase with cars?", gm)[0]?.id, "chase");
  assert.equal(HelpH.searchPages("cast vulgar magick paradox", gm)[0]?.id, "casting");
  assert.equal(HelpH.searchPages("make a handout for the players", gm)[0]?.id, "handouts");
  assert.equal(HelpH.exactPage("chase", gm), "chase");
  assert.equal(HelpH.exactPage("/chronicle", gm), "chronicle");
  assert.equal(HelpH.exactPage("the clock", gm), "clock");
  assert.equal(HelpH.exactPage("chase", { isGM: false, allows: allowsAt("full") }), null, "a player's /help chase opened a Storyteller page");
  assert.equal(HelpH.exactPage("cogm", { isGM: true, allows: allowsAt("basic") }), null, "Basic opened the co-GM");
  assert.deepEqual(HelpH.searchPages("", gm), []);
});

test("Help: tips, first steps and the help window's text are in en.json", () => {
  const H = EN.MTA20.Help;
  assert.deepEqual(HelpP.TIPS.filter(id => !H.Tip?.[id]), [], "tips without text");
  assert.deepEqual(HelpH.FIRST_STEPS.filter(s => !H.Steps?.[s.id]?.Label || !H.Steps?.[s.id]?.Hint), [], "first steps without text");
  assert.deepEqual(HelpP.GROUPS.filter(g => !H.Group?.[g]), [], "index groups without names");
  assert.ok(EN.MTA20.Settings.helpTips?.Name && EN.MTA20.Settings.helpTips?.Hint);
  assert.ok(HelpP.TIPS.length <= 12, "too many tips: keep them to the main windows");
});

/* ---------------- Chantry construction (M20 pp. 301-302, 308-309) ---------------- */
const Ch = await import("../module/rules/chantry.mjs");
const chLog = (...e) => e.map((x, i) => Ch.entry(x.kind, { id: `e${i}`, ...x }));

test("Chantry: the place's size follows the points in its structure (M20 p. 309)", () => {
  const at = p => Ch.tierFor(p).key;
  assert.deepEqual([0, 9, 10, 20, 21, 30, 31, 70, 71, 100, 101, 400].map(at),
    ["none", "none", "squat", "squat", "sanctuary", "sanctuary", "chantry", "chantry", "stronghold", "stronghold", "power", "power"]);
  // A member's own Chantry rating: 1 for a Squat … 5 for a Power Center.
  assert.deepEqual(["squat", "sanctuary", "chantry", "stronghold", "power"].map(k => Ch.TIERS.find(t => t.key === k).dots), [1, 2, 3, 4, 5]);
  assert.equal(Ch.tierFor(25).toNext, 6);
  assert.equal(Ch.tierFor(150).next, null);
});

test("Chantry: experience buys pooled points at the world's rate (3 by default, a new Background dot, p. 336)", () => {
  assert.equal(Ch.DEFAULT_RATE, 3);
  assert.equal(Ch.xpFor(10), 30);
  assert.equal(Ch.xpFor(10, 1), 10);
  assert.equal(Ch.xpFor(-4, 3), 0);
});

test("Chantry: gifts count only once approved; refused and undone ones don't; spending comes out of the pool", () => {
  const log = chLog(
    { kind: "give", actor: "a", actorName: "Ann", points: 10, xp: 30, status: "approved" },
    { kind: "give", actor: "b", actorName: "Bo", points: 6, xp: 18 },                        // pending
    { kind: "give", actor: "b", actorName: "Bo", points: 4, xp: 12, status: "refused" },
    { kind: "award", points: 5 },
    { kind: "build", points: 9 },
    { kind: "raise", what: "library", points: 2 },
    { kind: "raise", what: "Library", points: 1, status: "undone" });
  const T = Ch.totals(log);
  assert.equal(T.given, 15); assert.equal(T.pending, 6); assert.equal(T.pendingXp, 18);
  assert.equal(T.built, 9); assert.deepEqual(T.backgrounds, { Library: 2 });
  assert.equal(T.spent, 11); assert.equal(T.free, 4);
  assert.equal(T.tier.key, "none");
  assert.deepEqual(T.byActor.a, { name: "Ann", points: 10, xp: 30, pending: 0 });
  assert.equal(T.byActor.b.pending, 6); assert.equal(T.byActor.b.points, 0);
});

test("Chantry: a member who leaves takes their points; the pool can come up short (p. 309)", () => {
  const log = chLog({ kind: "give", actor: "a", points: 12, status: "approved" }, { kind: "build", points: 12 }, { kind: "lost", actor: "a", points: 12 });
  const T = Ch.totals(log);
  assert.equal(T.given, 0); assert.equal(T.free, -12); assert.equal(T.tier.key, "squat");
});

test("Chantry: what members may do (no experience, no member, Technocrats, an empty pool, story-only Backgrounds)", () => {
  const log = chLog({ kind: "give", points: 5, status: "approved" });
  assert.equal(Ch.refusal(log, "give", { points: 2, xpLeft: 6, rate: 3, member: true }), null);
  assert.equal(Ch.refusal(log, "give", { points: 3, xpLeft: 6, rate: 3, member: true }).key, "NoXp");
  assert.equal(Ch.refusal(log, "give", { points: 1, xpLeft: 6, member: false }).key, "NotMember");
  assert.equal(Ch.refusal(log, "give", { points: 1, xpLeft: 6, member: true, technocratic: true }).key, "Technocrat", "Technocrats can't pool toward a Chantry (p. 301)");
  assert.equal(Ch.refusal(log, "give", { points: 0, xpLeft: 6, member: true }).key, "NoPoints");
  assert.equal(Ch.refusal(log, "build", { points: 5 }), null);
  assert.equal(Ch.refusal(log, "build", { points: 6 }).key, "NoPool");
  assert.equal(Ch.refusal(log, "build", { points: -1 }).key, "StOnly");
  assert.equal(Ch.refusal(log, "raise", { what: "Library", points: 1 }), null);
  assert.equal(Ch.refusal(log, "raise", { what: "Node", points: 1 }).key, "StoryOnly", "Node is story-only (p. 336)");
  assert.equal(Ch.refusal(log, "raise", { what: "Node", points: 1, gm: true }), null);
  assert.equal(Ch.refusal(log, "raise", { what: "Sanctum", points: 1, gm: true }).key, "NotAddable", "Sanctum isn't on the Chantry's list (p. 309)");
  assert.equal(Ch.refusal(log, "raise", { what: "Library", points: -1 }).key, "StOnly");
  assert.equal(Ch.refusal(log, "raise", { what: "Library", points: -1, gm: true }).key, "NotBuilt");
});

test("Chantry: Backgrounds stop at 5, or 10 for the Storyteller where p. 301 allows it", () => {
  const log = chLog({ kind: "award", points: 20 }, { kind: "raise", what: "Library", points: 5 }, { kind: "raise", what: "Cult", points: 5 });
  assert.equal(Ch.refusal(log, "raise", { what: "Library", points: 1 }).key, "TooHigh");
  assert.equal(Ch.refusal(log, "raise", { what: "Library", points: 1, gm: true }), null);
  assert.equal(Ch.maxFor("Mentor", true), 5);
  assert.deepEqual(Ch.ADDABLE.filter(Ch.storyOnly), ["Arcane", "Familiar", "Mentor", "Node", "Patron", "Resources", "Wonder"]);
});

test("Chantry: undo and refunds: a pending gift is refused for its experience; an approved one can't be undone once spent", () => {
  const log = chLog(
    { kind: "give", actor: "a", points: 4, xp: 12 },
    { kind: "give", actor: "b", points: 10, xp: 30, status: "approved" },
    { kind: "build", points: 10 });
  assert.equal(Ch.undoRefusal(log, "e0"), null);
  assert.equal(Ch.refundFor(log[0]), 12);
  assert.equal(Ch.undoRefusal(log, "e1").key, "Spent", "undoing a spent gift would leave the pool owing");
  assert.equal(Ch.undoRefusal(log, "e2"), null, "undoing the building frees the points");
  const after = log.map(e => e.id === "e2" ? { ...e, status: "undone" } : e);
  assert.equal(Ch.undoRefusal(after, "e1"), null);
  assert.equal(Ch.refundFor(after[1]), 30);
  assert.equal(Ch.undoRefusal(after, "e2").key, "AlreadyUndone");
  assert.equal(Ch.refundFor({ kind: "award", points: 5, status: "approved" }), 0);
});

test("Chantry: the rules text, the sheet's strings and the help page are in place", () => {
  const C = EN.MTA20.Chantry;
  for (const t of Ch.TIERS) assert.ok(C.Tier[t.key] && C.TierHint[t.key], `tier ${t.key} has no text`);
  for (const k of ["give", "award", "lost", "build", "raise"]) assert.ok(C.Log[k], `log ${k}`);
  for (const k of ["NoPoints", "NotMember", "NotYours", "Technocrat", "NoXp", "NoPool", "NotBuilt", "StOnly", "StoryOnly", "NotAddable", "TooHigh", "AlreadyUndone", "Spent", "Unknown"]) assert.ok(C.Refuse[k], `refusal ${k}`);
  assert.ok(EN.TYPES.Item.chantry && EN.MTA20.Settings.chantryXpRate.Choices["3"]);
  assert.equal(HelpP.CLASS_PAGES.ChantrySheet, "chantry");
  assert.ok(HelpP.PAGES.chantry && !HelpP.PAGES.chantry.gm && !HelpP.PAGES.chantry.tier, "the Chantry page is for players too, at any tier");
});

/* ---------------- Environmental hazards (M20 pp. 437-441; charts pp. 454-455) ---------------- */
const HZ = await import("../module/dice/combat-extras.mjs");
test("Hazards: fire is 1/2/3 aggravated levels by size, resisted by Stamina at the heat's difficulty 3/5/7/8/9/10; flame-resistant protection halves it (M20 pp. 437, 454)", () => {
  assert.deepEqual(HZ.FIRE_SIZE, { torch: 1, bonfire: 2, inferno: 3 });
  assert.deepEqual(HZ.FIRE_HEAT, { candle: 3, campfire: 5, bunsen: 7, electrical: 8, chemical: 9, lava: 10 });
  const p = HZ.hazardPlan({ kind: "fire", size: "inferno", heat: "chemical" });
  assert.deepEqual([p.mode, p.levels, p.type, p.stamina, p.soak], ["stamina", 3, "aggravated", 9, false]);
  assert.equal(HZ.hazardPlan({ kind: "fire", size: "bonfire", heat: "campfire", resistant: true }).levels, 1);
});
test("Hazards: electrocution is 2/4/6/8 levels suffered (no soak), with a stun; bashing from a battery unit, lethal from mains (M20 pp. 438-439, 454)", () => {
  assert.deepEqual(HZ.SHOCK, { minor: 2, major: 4, severe: 6, fatal: 8 });
  const p = HZ.hazardPlan({ kind: "shock", source: "severe" });
  assert.deepEqual([p.mode, p.levels, p.type, p.soak, p.stun], ["levels", 6, "lethal", false, true]);
  // A small battery-powered unit (a Taser, a car battery) does bashing; an unlimited source lethal (p. 438).
  assert.equal(HZ.hazardPlan({ kind: "shock", source: "minor", power: "battery" }).type, "bashing");
});
test("Hazards: a fall is 1 die of bashing per full 10 feet, lethal past 100, 10 dice at most, aggravated onto something sharp, armour half unless made for impact (M20 p. 440)", () => {
  const f = o => HZ.hazardPlan({ kind: "fall", ...o });
  assert.deepEqual([f({ feet: 35 }).pool, f({ feet: 35 }).type, f({ feet: 35 }).armorHalf], [3, "bashing", true]);
  assert.deepEqual([f({ feet: 100 }).pool, f({ feet: 100 }).type], [10, "bashing"]);
  assert.deepEqual([f({ feet: 250 }).pool, f({ feet: 250 }).type], [10, "lethal"]);
  assert.equal(f({ feet: 40, sharp: true }).type, "aggravated");
  assert.equal(f({ feet: 40, impact: true }).armorHalf, false);
  assert.equal(HZ.hazardPlan({ kind: "ram", speed: 40 }).pool, 4, "ramming: 1 die per 10 feet of speed");
});
test("Hazards: explosives from the chart: Blast Power, lethal unless noted (concussion bashing; Molotov, gasoline, gas tank aggravated); a ball of fire rolls at 4 (M20 pp. 438, 455)", () => {
  const e = o => HZ.hazardPlan({ kind: "explosive", ...o });
  assert.deepEqual([e({ explosive: "fragmentation" }).pool, e({ explosive: "fragmentation" }).type, e({ explosive: "fragmentation" }).dodge], [12, "lethal", 6]);
  assert.equal(e({ explosive: "concussion" }).type, "bashing");
  assert.deepEqual([e({ explosive: "molotov" }).pool, e({ explosive: "molotov" }).type], [8, "aggravated"]);
  assert.equal(e({ explosive: "dynamite", amount: 2 }).pool, 12, "6 dice a stick");
  assert.equal(e({ explosive: "ied", dice: 12 }).pool, 12); assert.equal(e({ explosive: "ied", dice: 40 }).pool, 15, "capped at the chart's range");
  assert.equal(e({ explosive: "truckbomb" }).pool, 30);
  // The damage roll: difficulty 6 for a concussion blast, 4 for a ball of fire (p. 438).
  assert.deepEqual([e({ explosive: "fragmentation" }).difficulty, e({ explosive: "molotov" }).difficulty, e({ explosive: "gastank" }).difficulty, e({ explosive: "gasoline" }).difficulty], [6, 4, 4, 4]);
});
test("Hazards: suffocation is 1 level a turn, automatic and unsoaked; bashing, or lethal for drowning (M20 p. 441)", () => {
  const p = HZ.hazardPlan({ kind: "suffocation", turns: 3 });
  assert.deepEqual([p.mode, p.levels, p.type, p.soak], ["levels", 3, "bashing", false]);
  assert.equal(HZ.hazardPlan({ kind: "suffocation", turns: 1, drowning: true }).type, "lethal");
});

/* ---------------- rules audit 2026-12-28: book gating and corrections (each cites its page) ---------------- */
const Bk = await import("../module/rules/books.mjs");

test("supplement content follows its book: core always, a supplement only with its PDF", () => {
  assert.equal(Bk.bookOfSource("M20 p. 312"), Bk.CORE ?? "M20 core");
  assert.equal(Bk.bookOfSource("Book of Secrets p. 45"), "Book of Secrets");
  const none = new Set();
  assert.equal(Bk.sourceAllowed("M20 p. 312", none), true);
  assert.equal(Bk.sourceAllowed("Book of Secrets p. 45", none), false);
  assert.equal(Bk.sourceAllowed("Book of Secrets p. 45", new Set(["Book of Secrets"])), true);
});

test("Enhancement, Sanctum and Totem cost double at creation (M20 p. 253) and Enhancement/Sanctum double under XP", () => {
  assert.equal(Cr.doubleBackground("Enhancement"), true);
  assert.equal(Cr.doubleBackground("Sanctum (the loft)"), true);
  assert.equal(Cr.doubleBackground("Totem"), true);
  assert.equal(Cr.doubleBackground("Allies"), false);
  assert.equal(Exp.costBetween("background", 1, 2), 3, "current rating × 3");
  assert.equal(Exp.costBetween("background", 1, 2, { double: true }), 6);
});

test("Backgrounds the story alone raises are refused under experience (M20 p. 336)", () => {
  for (const n of ["Avatar", "Destiny", "Mentor", "Node"]) assert.equal(Exp.xpStoryOnly(n), true, n);
  assert.equal(Exp.xpStoryOnly("Allies"), false);
});

test("Chantry: only the p. 301 list (and Contacts, p. 309) goes above five", () => {
  assert.deepEqual([...Ch.OVER_FIVE].sort(), ["Allies", "Backup", "Contacts", "Influence", "Library", "Node", "Requisitions", "Resources", "Spies"]);
  assert.equal(Ch.maxFor("Cult", true), 5);
  assert.equal(Ch.maxFor("Library", true), 10);
});

test("Requisitions roll at difficulty 7 (M20 p. 302); Destiny 8; others 6", () => {
  assert.equal(GR.standardTraitDifficulty(["Requisitions"]).diff, 7);
  assert.equal(GR.standardTraitDifficulty(["Destiny"]).diff, 8);
  assert.equal(GR.standardTraitDifficulty(["Allies"]).diff, 6);
});

test("countermagick as a defence: Arete at 7 (M20 p. 545)", () => {
  assert.equal(Turn.DEFENCES.countermagick.difficulty, 7);
});

test("magick modifiers follow the p. 503 chart: unfamiliar +2, then +1; needless and mythic −1; outlandish +1", () => {
  const v = id => MTA.magickModifiers.find(m => m.id === id)?.value;
  assert.equal(v("unfamiliar"), 2);
  assert.equal(v("unfamiliarUsed"), 1);
  assert.equal(v("needless"), -1);
  assert.equal(v("mythic"), -1);
  assert.equal(v("outlandish"), 1);
});

test("Technocratic Sphere names and Merits & Flaws: optional rules, on by default, switchable (Merits & Flaws optional, M20 p. 642)", () => {
  const before = { ...SETTINGS };
  delete SETTINGS.techSphereNames; delete SETTINGS.meritsFlaws;
  assert.equal(Opt.ruleOn("technocratic-spheres"), true);
  assert.equal(Opt.ruleOn("merits-and-flaws"), true);
  assert.equal(Opt.techSphereName("spirit"), MTA.sphereTechLabels.spirit);
  SETTINGS.techSphereNames = false; SETTINGS.meritsFlaws = false;
  assert.equal(Opt.techSphereName("spirit"), undefined);
  assert.equal(Opt.ruleOn("merits-and-flaws"), false);
  for (const k of Object.keys(SETTINGS)) delete SETTINGS[k];
  Object.assign(SETTINGS, before);
});

test("Sorcerer complications are optional rules, on by default (Sorcerer pp. 13-15)", () => {
  for (const id of ["hedge-witness-penalty", "hedge-hanging-spells", "hedge-quintessence", "hedge-fast-casting"]) assert.equal(Opt.ruleOn(id), true, id);
});

test("audit page cites: HDYDT pp. 16, 96, 102; VA pp. 170-171", () => {
  const page = id => OPTIONAL_RULES.find(r => r.id === id)?.page;
  assert.equal(page("hdydt-bit-of-spirit"), "p. 16");
  assert.equal(page("hdydt-resonance-wards"), "p. 96");
  assert.equal(page("hdydt-paradigm-ward-lockout"), "p. 102");
  assert.equal(page("va-high-noon"), "pp. 170-171");
});

test("every supplement has a has<Book>() helper and, where its PDF has page headers, a text signature", async () => {
  const helpers = Object.entries(Bk).filter(([k, v]) => /^has[A-Z]/.test(k) && k !== "hasBook" && typeof v === "function");
  assert.equal(helpers.length, Bk.BOOK_LIST.length, `helpers ${helpers.length}, books ${Bk.BOOK_LIST.length}`);
  const noHeader = ["M20 Sorcerer", "M20 Victorian Age", "Book of Secrets", "How Do You DO That?", "Gods & Monsters",   // BOOK_PDF's own
    "The Nine Spheres", "Paradigm Explored: Wyrd and Weft", "Never-Real Worlds", "Storyteller's Screen Reincarnated"];
  for (const [b, , , sig] of Bk.BOOK_LIST) {
    if (noHeader.includes(b)) { assert.equal(sig, undefined, b); continue; }
    assert.ok(sig?.text?.global && sig.min >= 6, `${b}: a global signature with a threshold`);
  }
  // A header is counted; a citation in another book ("see Faces of Magick, p. 40") is not.
  const fom = Bk.BOOK_LIST.find(b => b[0] === "Faces of Magick")[3];
  assert.ok(("Faces of Magick 12 ".repeat(10)).match(fom.text).length >= fom.min);
  assert.equal(("see Faces of Magick, p. 40. ".repeat(10)).match(fom.text), null);
  Bk.BOOKS.override = new Set(["Faces of Magick"]);
  try { assert.equal(await Bk.hasFacesOfMagick(), true); assert.equal(await Bk.hasPrismOfFocus(), false); } finally { Bk.BOOKS.override = null; }
});

test("core rules only keeps the six rules on by default (the user's choice): Technocratic names, Merits & Flaws, the Sorcerer complications", () => {
  assert.deepEqual([...Opt.KEPT_BY_CORE].sort(), ["hedge-fast-casting", "hedge-hanging-spells", "hedge-quintessence", "hedge-witness-penalty", "merits-and-flaws", "technocratic-spheres"]);
});

/* ---------------- audit C: the core book's remaining rules (each cites its page) ---------------- */
const Fam = await import("../module/rules/familiar.mjs");
const SRx = await import("../module/dice/status-resist.mjs");

test("starvation and thirst (M20 pp. 435-436): bashing a day without food, lethal without water; difficulty 6 then +1 a day", () => {
  const food = HZ.hazardPlan({ kind: "privation", need: "food", day: 1 }), water = HZ.hazardPlan({ kind: "privation", need: "water", day: 3, wp: true });
  assert.equal(food.type, "bashing"); assert.equal(food.difficulty, 6); assert.equal(food.perDot, 3); assert.equal(food.soak, false);
  assert.equal(water.type, "lethal"); assert.equal(water.difficulty, 8); assert.equal(water.perDot, 1);
  assert.equal(water.willpower, false, "Willpower never puts off thirst");
  assert.equal(HZ.hazardPlan({ kind: "privation", need: "food", day: 2, wp: true }).willpower, true);
});

test("harsh weather (M20 p. 435): bashing resisted by Stamina (gear ±3); deadly lethal and radiation aggravated, unrolled", () => {
  const h = HZ.hazardPlan({ kind: "weather", severity: "harsh", intervals: 2, gear: 5, diff: 6 });
  assert.equal(h.type, "bashing"); assert.equal(h.roll, true); assert.equal(h.gear, 3, "gear adds 1-3 dice at most"); assert.equal(h.intervals, 2); assert.equal(h.soak, false);
  assert.equal(HZ.hazardPlan({ kind: "weather", severity: "deadly" }).type, "lethal");
  assert.equal(HZ.hazardPlan({ kind: "weather", severity: "deadly" }).roll, false);
  assert.equal(HZ.hazardPlan({ kind: "weather", severity: "radiation" }).type, "aggravated");
});

test("toxins (M20 pp. 441-442, chart p. 442 with p. 456's extras): rating levels, chart difficulty, threshold 3 at rating 7", () => {
  assert.deepEqual(HZ.TOXIN_DIFF, { 1: 6, 2: 7, 3: 7, 4: 8, 5: 8, 6: 9, 7: 9 });
  const c = HZ.hazardPlan({ kind: "toxin", toxin: "cyanide" });
  assert.equal(c.levels, 7); assert.equal(c.difficulty, 9); assert.equal(c.needed, 4, "a threshold of 3 removes three successes (p. 388)"); assert.equal(c.type, "lethal"); assert.equal(c.drug, true);
  assert.equal(HZ.hazardPlan({ kind: "toxin", toxin: "tearGas" }).levels, 3, "p. 442 wins where the two charts differ (the user's choice)");
  assert.equal(HZ.hazardPlan({ kind: "toxin", toxin: "tearGas" }).delivery, "inhaled", "a cloud: a gas mask helps");
  assert.equal(HZ.hazardPlan({ kind: "toxin", toxin: "cocaine" }).levels, 1, "p. 456's Cocaine is kept");
  assert.equal(HZ.hazardPlan({ kind: "toxin", toxin: "chlorineGas" }).levels, 5, "p. 456's Chlorine Gas is kept");
  assert.equal(HZ.hazardPlan({ kind: "toxin", toxin: "thc" }).levels, 1, "p. 442's THC is kept");
  assert.equal(HZ.hazardPlan({ kind: "toxin", toxin: "severeFlu", severe: true }).type, "lethal");
  assert.equal(HZ.hazardPlan({ kind: "toxin", toxin: "influenza" }).drug, false, "a disease, not a drug (no overdose)");
  assert.deepEqual(SRx.unpackHarm("7|lethal|1"), { levels: 7, type: "lethal", drug: true });
});

test("Familiar (M20 pp. 315-316): five Paradox a dot, one cleared a week, bursting past capacity; death costs 2 Quintessence a dot", () => {
  assert.deepEqual(Fam.absorbPlan(3, 15, 4), { held: 7, burst: 0 });
  assert.deepEqual(Fam.absorbPlan(12, 15, 4), { held: 0, burst: 16 }, "past capacity, the whole amount explodes");
  assert.equal(Fam.familiarCap({ system: { value: 3 } }), 15);
  assert.deepEqual(Fam.weeklyPlan(2, 3, 5), { cleared: 2, feed: 15 });
  assert.deepEqual(Fam.deathPlan(3, 2), { willpower: 1, quintessence: 2, paradox: 4 }, "the book's own example: 6 owed, 2 held, 4 Paradox");
});

test("Night-Folk countermagick (M20 p. 546): Wits + Occult capped by Willpower or True Faith, difficulty 7; spirits roll Willpower", () => {
  const vamp = Turn.nightFolkCounter({ type: "creature", system: { willpower: { max: 6 } } });
  assert.equal(vamp.first, "attribute.wits"); assert.equal(vamp.second, "ability.occult"); assert.equal(vamp.cap, 6); assert.equal(vamp.difficulty, 7);
  assert.equal(Turn.nightFolkCounter({ type: "mortal", system: { faith: 3, willpower: { max: 7 } } }).cap, 3, "the faithful: True Faith");
  assert.equal(Turn.nightFolkCounter({ type: "mortal", system: { faith: 0 } }), null, "a mortal without True Faith can't");
  assert.equal(Turn.nightFolkCounter({ type: "spirit", system: { willpower: { max: 5 } } }).first, "willpower");
  assert.equal(Turn.nightFolkCounter({ type: "sorcerer", system: { willpower: { max: 4 } } }).cap, 4, "hedge wizards: Willpower");
});

test("healing aggravated damage costs a Quintessence a level (M20 pp. 407, 409), capped by what the healer has", () => {
  assert.deepEqual(Cast.aggravatedHealCost(4, 3, 10), { levels: 3, cost: 3, short: 0 });
  assert.deepEqual(Cast.aggravatedHealCost(4, 4, 2), { levels: 2, cost: 2, short: 2 });
});

test("Martial Arts maneuvers follow the p. 449 chart; Do techniques (pp. 428-430) roll Do", () => {
  const m = id => HZ.MANEUVERS.find(x => x.id === id);
  const chart = { maDeathStrike: [5, 2, "lethal"], maElbowKnee: [5, 1, "bashing"], maFlyingKick: [7, 2, "bashing"], maHardStrike: [5, 1, "bashing"], maSoftStrike: [6, 1, "bashing"],
    maNerveStrike: [7, 3, "bashing"], maSnapKick: [5, 1, "bashing"], maSpinningKick: [6, 3, "bashing"], maThunderKick: [7, 3, "bashing"], maVitalStrike: [7, 0, "lethal"],
    maWitheringGrasp: [7, 0, "bashing"], maThrowHard: [7, 0, "bashing"], maThrowSoft: [6, 0, "bashing"], maDisarm: [7, 0, "bashing"], maDragonTail: [8, 0, "bashing"] };
  for (const [id, [diff, base, type]] of Object.entries(chart)) {
    assert.equal(m(id).diff, diff, `${id} difficulty`); assert.equal(m(id).base, base, `${id} damage`); assert.equal(m(id).type, type, `${id} type`); assert.equal(m(id).abil, "martialarts");
  }
  assert.equal(m("maDeathStrike").ma, 3); assert.equal(m("maNerveStrike").resistDiff, 8);
  assert.equal(m("maSnakeStepSoft").diff, 5); assert.equal(m("maSnakeStepHard").diff, 6);
  assert.equal(m("doHurricaneThrow").diff, 8); assert.equal(m("doHurricaneThrow").base, 3); assert.equal(m("doTyphoonKick").base, 5); assert.equal(m("doArrowCatch").diff, 9);
  assert.ok(HZ.MANEUVERS.filter(x => x.doTech).every(x => x.abil === "do"));
});

test("Night-Folk countermagick (M20 p. 546): difficulty 7 or the caster's Arete, the higher; the cap by Gnosis/Rage, Glamour, True Faith or Willpower", () => {
  assert.equal(Turn.nightFolkDifficulty(3), 7, "an amateur's Arete: 7");
  assert.equal(Turn.nightFolkDifficulty(8), 8, "a powerful caster's Arete counts");
  assert.equal(Turn.nightFolkDifficulty(0), 7);
  assert.equal(Turn.nightFolkCap({ type: "creature", system: { gnosis: { value: 4, max: 4 }, rage: { value: 3, max: 3 }, willpower: { max: 6 } } }), 4, "the book's werewolf: Gnosis 4, Rage 3 → 4");
  assert.equal(Turn.nightFolkCap({ type: "creature", system: { glamour: 5, willpower: { max: 3 } } }), 5, "fae: Glamour");
  assert.equal(Turn.nightFolkCap({ type: "creature", system: { willpower: { max: 6 } } }), 6, "vampires and the rest: Willpower");
  assert.equal(Turn.nightFolkCap({ type: "mortal", system: { faith: 2, willpower: { max: 7 } } }), 2, "the faithful: True Faith");
  assert.equal(Turn.nightFolkCap({ type: "spirit", system: { gnosis: { max: 9 }, rage: { max: 9 }, willpower: { max: 5 } } }), 5, "spirits: Willpower, not Gnosis or Rage");
  assert.equal(Turn.nightFolkCounter({ type: "spirit", system: { willpower: { max: 5 } } }).spiritRuling, true, "a spirit's Willpower roll is marked as a ruling");
});

test("the rulings sheet: every ruling cites its page; it rides with the AI's shared rules and the co-GM's prompt", async () => {
  const { RULINGS } = await import("../module/ai/rulings.mjs");
  const { SHARED_RULES } = await import("../module/ai/knowledge.mjs");
  const lines = RULINGS.split("\n").filter(l => l.startsWith("- "));
  assert.ok(lines.length >= 15 && lines.length <= 32, `${lines.length} rulings`);
  for (const l of lines) assert.ok(/\bpp?\. \d/.test(l) || /PDF is in the Storyteller's library/.test(l), `no page: ${l.slice(0, 60)}`);
  assert.ok(SHARED_RULES.includes(RULINGS), "the shared rules carry the rulings");
  const cogm = readI18n(new URL("../module/apps/cogm.mjs", import.meta.url), "utf8");
  assert.match(cogm, /\[SYSTEM, RULINGS, sceneLine\(\)\]/, "the co-GM's prompt carries the rulings");
  assert.match(RULINGS, /difficulty 7 \(M20 p\. 545\)/);
  assert.match(RULINGS, /p\. 442 over p\. 456/);
});

test("Create Actor's chooser: the Builder for characters and spirits, the Generator always, the Tarot only with the AI and the deck", async () => {
  const CC = await import("../module/apps/create-chooser.mjs");
  assert.deepEqual(CC.methodsFor("mage", { ai: false, deck: true }), { builder: true, generator: true, tarot: false, blank: true, chantry: false }, "no AI: no Tarot");
  assert.deepEqual(CC.methodsFor("mage", { ai: true, deck: false }), { builder: true, generator: true, tarot: false, blank: true, chantry: false }, "no deck: no Tarot");
  assert.equal(CC.methodsFor("mortal", { ai: true, deck: true }).tarot, true);
  assert.equal(CC.methodsFor("creature", { ai: true, deck: true }).builder, false, "the Builder makes no creatures");
  assert.equal(CC.KIND.mortal, "sleeper");
});
test("Create Actor's chooser: Chantry (cabal and base) offers only the chantry generator", async () => {
  const CC = await import("../module/apps/create-chooser.mjs");
  assert.deepEqual(CC.methodsFor(CC.CHANTRY, { ai: true, deck: true }), { builder: false, generator: false, tarot: false, blank: false, chantry: true });
});

test("Chantry generator: members pool Chantry dots, keeping Avatar and their Background total (M20 pp. 301, 309)", async () => {
  const G = await import("../module/rules/chantry-gen.mjs");
  const r = G.poolBackgrounds([{ name: "Avatar", value: 3 }, { name: "Resources", value: 2 }, { name: "Contacts", value: 2 }], 5);
  assert.equal(r.dots, 5);
  assert.equal(r.backgrounds.reduce((a, b) => a + b.value, 0), 7, "the creation budget is unchanged");
  assert.ok(r.backgrounds.find(b => b.name === "Avatar").value >= 1, "a point or two in Avatar (p. 301)");
  const thin = G.poolBackgrounds([{ name: "Avatar", value: 1 }], 4);
  assert.equal(thin.dots, 0, "Avatar never goes below one");
  assert.ok(G.poolBackgrounds([{ name: "Avatar", value: 2 }, { name: "Allies", value: 9 }], 9).dots <= 5, "at most five dots");
});

test("Chantry generator: the plan is a legal Chantry log at every size, story-only Backgrounds from the Storyteller (pp. 309, 336)", async () => {
  const G = await import("../module/rules/chantry-gen.mjs");
  const Ch = await import("../module/rules/chantry.mjs");
  const members = [{ actor: "a", points: 4 }, { actor: "b", points: 3 }, { actor: "c", points: 5 }];
  for (const tier of ["squat", "sanctuary", "chantry", "stronghold", "power"]) {
    const f = { Library: 2, Node: 2, Allies: 1 };
    const p = G.planChantry({ contributions: members, tier, features: f });
    assert.ok(G.planLegal(p, tier, f), `${tier}: legal`);
    assert.equal(p.totals.tier.key, tier);
    assert.equal(p.totals.free, 0, `${tier}: nothing left over or owed`);
    assert.equal(p.members, 12);
    assert.equal(p.storyGrant, 2, "Node is story-only: a Storyteller award of its own");
    assert.equal(p.grant, Math.max(0, Ch.TIERS.find(x => x.key === tier).min + 3 - 12), `${tier}: the Storyteller grants only what the members lack`);
    // Replayed as the Storyteller would enter it, every entry is accepted.
    const log = [];
    for (const e of p.log) { assert.equal(Ch.refusal(log, e.kind, { points: e.points, what: e.what, gm: true }), null, `${tier}: ${e.kind} ${e.what}`); log.push(e); }
  }
  const rich = G.planChantry({ contributions: [{ actor: "a", points: 5 }, { actor: "b", points: 5 }, { actor: "c", points: 5 }], tier: "squat", features: {} });
  assert.equal(rich.grant, 0); assert.equal(rich.totals.free, 5, "more dots than the Squat needs stay in the pool");
});

test("Chantry generator: lang tables and Night-Folk words exist; no dotted keys", async () => {
  const G = await import("../module/rules/chantry-gen.mjs");
  const T = EN.MTA20.ChantryGen.Table;
  for (const k of ["Hook", "ChantryName", "NameWord"]) assert.ok(Object.keys(T[k]).length >= 5, k);
  for (const e of ["modern", "victorian"]) { assert.ok(Object.keys(T.Form[e]).length && Object.keys(T.Location[e]).length && Object.keys(T.ConstructForm[e]).length, e); assert.ok(G.NAMES[e].first.length >= 10); }
  for (const o of G.OPPOSITION) { assert.ok(Object.keys(T.Agenda[o]).length >= 3, o); assert.ok(EN.MTA20.ChantryGen.Enemy[o], o); }
  for (const a of G.NIGHT_FOLK) for (const w of ["concept", "attack", "power", "powerText", "weakness", "weaknessText"]) assert.ok(EN.MTA20.ChantryGen.NightFolk[a.key][w], `${a.key}.${w}`);
  for (const f of G.FEATURES) assert.ok(EN.MTA20.ChantryGen.Feature[f.key], f.key);
  const dotted = []; const walk = (o, p) => { for (const k in o) { if (k.includes(".")) dotted.push(p + k); if (o[k] && typeof o[k] === "object") walk(o[k], `${p}${k}/`); } };
  walk(EN.MTA20.ChantryGen, ""); assert.deepEqual(dotted, []);
});

test("A random mage always has at least one Avatar dot (M20 p. 304: without it, no Quintessence)", async () => {
  const C = await import("../module/rules/creation.mjs");
  for (let i = 0; i < 200; i++) {
    const s = C.randomSpec("mage", { affiliation: "Order of Hermes" });
    assert.ok((s.backgrounds.find(b => b.name === "Avatar")?.value ?? 0) >= 1, JSON.stringify(s.backgrounds));
    assert.ok(C.analyze(s).ok, "still within the creation rules");
  }
});

test("Run with the AI Game Master: a long adventure is read in parts that fit the model, split at journal breaks, nothing lost", async () => {
  const R = await import("../module/apps/run-adventure.mjs");
  const journal = i => `## Journal ${i}\n${"Words in a paragraph. ".repeat(400)}\n\n${"More words. ".repeat(300)}`;
  const text = Array.from({ length: 12 }, (_, i) => journal(i)).join("\n\n");
  const parts = R.chunks(text, 20000);
  assert.ok(parts.length > 1 && parts.every(p => p.length <= 20000), "each part fits");
  assert.ok(parts.slice(1).every(p => p.startsWith("## Journal") || p.length < 20000), "parts start at a journal where they can");
  assert.equal(parts.join("").replace(/\s+/g, ""), text.replace(/\s+/g, ""), "nothing is lost");
  assert.deepEqual(R.chunks("short", 100), ["short"]);
  assert.deepEqual(R.chunks("", 100), []);
  for (const k of ["Menu", "BibleName", "Offer", "OfferButton", "Ready", "Drafted"]) assert.ok(EN.MTA20.RunAdventure[k], k);
});

test("Floor plans: overlaps trimmed, a misplaced door moved, every room reachable, a way in; walls meet exactly (no leaks)", async () => {
  const F = await import("../module/rules/floorplan.mjs");
  const raw = { width_cells: 12, height_cells: 8, kind: "interior", time_of_day: "dusk",
    rooms: [{ name: "Hall", rects: [{ x: 0, y: 0, w: 6, h: 8 }] }, { name: "Study", rects: [{ x: 4, y: 0, w: 4, h: 4 }] }, { name: "Vault", rects: [{ x: 8, y: 4, w: 4, h: 4 }] }, { name: "Kitchen", rects: [{ x: 6, y: 4, w: 2, h: 4 }] }],
    doors: [{ a: "Hall", b: "Study", x: 5, y: 1 }, { a: "Study", b: "Vault", x: 7, y: 3, kind: "secret" }], windows: [{ room: "Hall", x: 0, y: 4 }, { room: "Vault", x: 99, y: 99 }],
    lights: [{ room: "Hall", type: "fireplace", x: 40, y: 40 }] };
  const p = F.normalizePlan(raw);
  const keys = p.fixes.map(f => f.key);
  assert.ok(keys.includes("Overlap") && keys.includes("DoorMoved") && keys.includes("WayIn") && keys.includes("Unreachable"), keys.join(","));
  // No two rooms share a cell; every room is reachable from outside through doors.
  const all = p.rooms.flatMap(r => [...r.cells]); assert.equal(new Set(all).size, all.length);
  const reached = new Set([-1]); let grew = true;
  while (grew) { grew = false; for (const d of p.doors) for (const [x, y] of [[d.a, d.b], [d.b, d.a]]) if (reached.has(x) && !reached.has(y)) { reached.add(y); grew = true; } }
  assert.equal(reached.size, p.rooms.length + 1, "every room reachable");
  // Doors sit between the rooms they join; windows on outside walls; lights inside their rooms.
  for (const d of p.doors) { const [a, b] = F.edgeCells(d.edge).map(c => p.rooms.findIndex(r => r.cells.has(c.join(",")))); assert.deepEqual([a, b].sort(), [d.a, d.b].sort()); }
  for (const w of p.windows) assert.ok(F.edgeCells(w.edge).some(c => p.rooms.findIndex(r => r.cells.has(c.join(","))) === -1));
  for (const l of p.lights) assert.ok(p.rooms[l.room].cells.has(`${l.x},${l.y}`));
  // The walls: every room sealed (flood fill stays inside); take one wall edge away and it leaks.
  const segs = F.planSegments(p), blocked = new Set(segs.flatMap(s => F.edgesOfSegment(...s.c)));
  assert.deepEqual(F.leaks(p, blocked), []);
  const ends = new Map(); for (const s of segs) for (const k of [`${s.c[0]},${s.c[1]}`, `${s.c[2]},${s.c[3]}`]) ends.set(k, (ends.get(k) ?? 0) + 1);
  assert.ok([...ends.values()].every(n => n >= 2), "every wall end meets another");
  const one = [...blocked][0]; blocked.delete(one); assert.ok(F.leaks(p, blocked).length > 0);
  assert.equal(segs.filter(s => s.kind === "window").length, p.windows.length);
  assert.equal(segs.filter(s => s.kind === "door").length, p.doors.length);
  // Outdoors and the Umbra: zones, no walls.
  assert.deepEqual(F.planSegments(F.normalizePlan({ ...raw, kind: "umbra" })), []);
  // Rooms as rectangles cover their cells exactly.
  for (const r of p.rooms) assert.equal(F.roomRects(r.cells).reduce((a, q) => a + q.w * q.h, 0), r.cells.size);
});

test("Floor plans outdoors and in the Umbra: zones cover the map, a listed fence stands, a walled-off zone gets an opening; openings indoors", async () => {
  const F = await import("../module/rules/floorplan.mjs");
  const p = F.normalizePlan({ width_cells: 10, height_cells: 6, kind: "exterior", rooms: [{ name: "Lawn", rects: [{ x: 0, y: 0, w: 5, h: 6 }] }, { name: "Pond", rects: [{ x: 5, y: 0, w: 3, h: 3 }] }, { name: "Shed yard", rects: [{ x: 8, y: 0, w: 2, h: 6 }] }],
    walls: [{ x1: 8, y1: 0, x2: 8, y2: 6 }] });
  assert.ok(F.covers(p), "every square in exactly one zone");
  assert.ok(p.fixes.some(f => f.key === "Filled") && p.fixes.some(f => f.key === "Opening"), p.fixes.map(f => f.key).join());
  assert.equal(p.rooms.find(r => r.name === "Shed yard").cells.size, 12, "the fill doesn't cross the fence");
  assert.equal(p.walls.length, 5, "the fence stands, with one gap");
  const adj = F.adjacency(p), reached = new Set([0]); let grew = true;
  while (grew) { grew = false; adj.forEach((list, i) => { if (reached.has(i)) for (const n of list) { const j = p.rooms.findIndex(r => r.name === n); if (!reached.has(j)) { reached.add(j); grew = true; } } }); }
  assert.equal(reached.size, p.rooms.length, "every zone reachable");
  assert.ok(F.planSegments(p).every(s => s.kind === "wall"), "outdoors: only the listed walls");
  // Indoors: an opening joins two rooms with no wall at all, and each still seals against everything else.
  const ip = F.normalizePlan({ width_cells: 8, height_cells: 6, rooms: [{ name: "A", rects: [{ x: 1, y: 1, w: 3, h: 4 }] }, { name: "B", rects: [{ x: 4, y: 1, w: 3, h: 4 }] }],
    doors: [{ a: "A", b: "outside", x: 1, y: 2 }, { a: "A", b: "B", x: 3, y: 2, kind: "opening" }] });
  const segs = F.planSegments(ip);
  assert.equal(segs.filter(s => s.kind === "door").length, 1, "the opening is no door");
  assert.deepEqual(F.leaks(ip, new Set(segs.flatMap(s => F.edgesOfSegment(...s.c)))), []);
  assert.deepEqual(F.adjacency(ip), [["B"], ["A"]]);
});

test("Floor plans: the drift check finds the walls a painting kept, and none in a blank one", async () => {
  const F = await import("../module/rules/floorplan.mjs");
  const p = F.normalizePlan({ width_cells: 10, height_cells: 8, rooms: [{ name: "A", rects: [{ x: 1, y: 1, w: 4, h: 6 }] }, { name: "B", rects: [{ x: 5, y: 1, w: 4, h: 6 }] }], doors: [{ a: "A", b: "outside", x: 1, y: 3 }, { a: "A", b: "B", x: 4, y: 3 }] });
  const cell = 24, W = (p.cols + 2) * cell, H = (p.rows + 2) * cell, gray = new Uint8Array(W * H).fill(130);
  // Draw the plan's walls dark, 4 pixels thick, as a painting that kept them would.
  for (const s of F.planSegments(p)) { if (s.kind !== "wall") continue; const [x1, y1, x2, y2] = s.c.map(v => (v + 1) * cell);
    for (let y = Math.min(y1, y2) - 2; y <= Math.max(y1, y2) + 2; y++) for (let x = Math.min(x1, x2) - 2; x <= Math.max(x1, x2) + 2; x++) if (x >= 0 && y >= 0 && x < W && y < H) gray[y * W + x] = 25; }
  const good = F.wallAgreement(p, gray, W, H);
  assert.ok(good.checked > 10 && good.ratio > 0.9, JSON.stringify(good));
  const blank = F.wallAgreement(p, new Uint8Array(W * H).fill(130), W, H);
  assert.equal(blank.ratio, 0);
  assert.ok(blank.ratio < F.DRIFT_WARN && good.ratio >= F.DRIFT_WARN);
  assert.equal(F.wallAgreement(F.normalizePlan({ ...p, kind: "umbra", rooms: [{ name: "A", rects: [{ x: 0, y: 0, w: 10, h: 8 }] }] }), gray, W, H).ratio, null, "nothing to check without walls");
});

test("Floor plans: a building's plan is trimmed to its rooms (no wide border), still sealed; the overlay's wall tone falls back to near-black", async () => {
  const F = await import("../module/rules/floorplan.mjs");
  const p = F.normalizePlan({ width_cells: 16, height_cells: 16, rooms: [{ name: "A", rects: [{ x: 3, y: 2, w: 4, h: 4 }] }, { name: "B", rects: [{ x: 7, y: 2, w: 3, h: 4 }] }],
    doors: [{ a: "A", b: "outside", x: 3, y: 3 }, { a: "A", b: "B", x: 6, y: 3 }], windows: [{ room: "B", x: 9, y: 3 }], lights: [{ room: "A", type: "lamp", x: 4, y: 4 }] });
  const { plan: t, dx, dy } = F.trimPlan(p);
  assert.deepEqual([dx, dy, t.cols, t.rows], [3, 2, 7, 4]);
  const xy = t.rooms.flatMap(r => [...r.cells].map(c => c.split(",").map(Number)));
  assert.equal(Math.min(...xy.map(q => q[0])), 0); assert.equal(Math.max(...xy.map(q => q[0])), t.cols - 1);
  assert.equal(t.doors.length, p.doors.length); assert.equal(t.windows.length, 1); assert.ok(t.rooms[t.lights[0].room].cells.has(`${t.lights[0].x},${t.lights[0].y}`));
  assert.deepEqual(F.leaks(t, new Set(F.planSegments(t).flatMap(s => F.edgesOfSegment(...s.c)))), []);
  const outdoor = F.normalizePlan({ width_cells: 10, height_cells: 6, kind: "exterior", rooms: [{ name: "A", rects: [{ x: 2, y: 2, w: 2, h: 2 }] }] });
  assert.equal(F.trimPlan(outdoor).plan, outdoor, "outdoors the zones cover the map: nothing is cut");
  assert.deepEqual(F.wallTone([[220, 215, 200], [240, 240, 240]]), F.WALL_FALLBACK, "a light painting: near-black walls");
  assert.deepEqual(F.wallTone([[30, 25, 20], [200, 200, 200], [36, 31, 26], [180, 170, 160]]), [30, 25, 20], "the darkest tenth of the painting's wall tones");
  assert.deepEqual(F.wallTone([]), F.WALL_FALLBACK);
});

test("Pregens: RTWT-like actors give exactly the four pregens, no NPCs; the flag beats the folder and the guess", async () => {
  const P = await import("../module/rules/pregens.mjs");
  const a = (id, type, folders, linked, disposition, pregen) => ({ id, name: id, type, folders, linked, disposition, pregen });
  const rtwt = [a("Hermit", "mage", ["Pregenerated Cabal"], true, 1), a("Luna", "mage", ["Pregenerated Cabal"], true, 1), a("Chariot", "mage", ["Pregenerated Cabal"], true, 1), a("Tower", "mage", ["Pregenerated Cabal"], true, 1),
    a("Voss", "mage", ["The Amalgam"], false, -1), a("Sweeper", "mortal", ["The Amalgam"], false, -1), a("Night Clerk", "spirit", ["The Starlite"], false, 0), a("Della", "mortal", ["The Sleepers"], false, 0),
    a("Friendly Ally", "mortal", ["The Sleepers"], true, 1)];
  assert.deepEqual(P.findPregens(rtwt), { ids: ["Hermit", "Luna", "Chariot", "Tower"], by: "folder" });
  // No folder name: the guess (linked, friendly character types) still finds just the four.
  const bare = rtwt.map(x => ({ ...x, folders: [] }));
  assert.deepEqual(P.findPregens(bare), { ids: ["Hermit", "Luna", "Chariot", "Tower"], by: "guess" });
  // The flag is authoritative: only flagged actors, even if the folder or the guess would say more.
  const flagged = rtwt.map(x => ({ ...x, pregen: ["Hermit", "Tower"].includes(x.id) }));
  assert.deepEqual(P.findPregens(flagged), { ids: ["Hermit", "Tower"], by: "flag" });
  assert.deepEqual(P.findPregens([a("Voss", "mage", ["Villains"], false, -1)]), { ids: [], by: null });
  assert.ok(P.FOLDER_WORDS.test("Player Characters") && P.FOLDER_WORDS.test("PCs") && P.FOLDER_WORDS.test("Pregens") && !P.FOLDER_WORDS.test("The Amalgam"));
});

test("Remove imported: what came from a source (compendium link, or an Adventure's ids with the same type and name), changed in play, and folders left empty", async () => {
  const I = await import("../module/rules/imported.mjs");
  const keys = I.adventureKeys({ actors: [{ _id: "aaaaaaaaaaaaaaa1", name: "Hermit" }], journal: [{ _id: "jjjjjjjjjjjjjjj1", name: "Intro" }], folders: [{ _id: "fffffffffffffff1", name: "Pregenerated Cabal" }] });
  const pre = I.sourcePrefix("rooms-that-werent-there");
  const r = (id, name, type, source = "", created = 0, modified = 0) => ({ id, name, type, source, created, modified });
  assert.equal(I.fromSource(r("x", "Dup", "Actor", "Compendium.rooms-that-werent-there.rtwt-m20-actors.Actor.zz"), pre, keys), "link");
  assert.equal(I.fromSource(r("aaaaaaaaaaaaaaa1", "Hermit", "Actor"), pre, keys), "adventure");
  assert.equal(I.fromSource(r("aaaaaaaaaaaaaaa1", "My Own", "Actor"), pre, keys), null, "a colliding id with another name isn't caught");
  assert.equal(I.fromSource(r("aaaaaaaaaaaaaaa1", "Hermit", "Item"), pre, keys), null, "nor another type");
  assert.equal(I.fromSource(r("y", "Mine", "Actor", "Compendium.mta-compendium.x.Actor.y"), pre, keys), null, "another source's isn't caught");
  assert.equal(I.fromSource(r("y", "Dup", "Actor", "Compendium.rooms-that-werent-there.rtwt-m20-actors.Actor.zz"), I.sourcePrefix("rooms-that-werent-there.rtwt-m20-items"), keys), null, "one pack only");
  assert.ok(I.changedInPlay(r("a", "a", "Actor", "", 1000, 1000 + 61000)) && !I.changedInPlay(r("a", "a", "Actor", "", 1000, 30000)));
  const folders = [{ id: "F", parent: null }, { id: "G", parent: "F" }, { id: "H", parent: null }, { id: "E", parent: null }];
  const contents = new Map([["F", ["a"]], ["G", ["b", "c"]], ["H", ["d", "mine"]]]);
  assert.deepEqual(I.emptiedFolders(folders, contents, ["a", "b", "c", "d"]).sort(), ["F", "G"], "a folder still holding something stays; an already empty one isn't ours");
});
