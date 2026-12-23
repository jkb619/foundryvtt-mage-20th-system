/**
 * Chases. M20 gives the pieces (stunt driving capped by Maneuverability, speed penalties, crashes: pp. 458-459;
 * Athletics on foot) but no chase procedure, so this is a light one on top of them:
 *
 *  - A lead track: the quarry starts a few lengths ahead; they get away at the escape mark and are caught at 0.
 *  - The chase runs in legs. Each leg is an obstacle with its own rolls: Dexterity + Drive (or Pilot, Helmsman) for
 *    anyone in a vehicle, capped by its Maneuverability, or a foot roll the leg names. Best quarry successes minus
 *    best pursuer successes move the lead (at most 2 a leg). A botch costs: a crash for a vehicle, a fall on foot.
 *  - The AI plans the legs from who is involved (their vehicles, speeds and handling), the scene, its weather and
 *    roll modifiers, and the era. Without the AI, the legs come from a built-in list.
 *
 * Players roll their own legs from cards in chat; the Storyteller rolls for NPCs from the window. Results come back
 * through the roll cards' flags.
 */
import { MTA } from "../config.mjs";
import { aiReady, generateStructured } from "../ai/providers.mjs";
import { rollTrait } from "../dice/rolls.mjs";
import { messageOptions } from "../dice/pool.mjs";

const { ApplicationV2, DialogV2 } = foundry.applications.api;
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const FLAG = "chase";
const ESCAPE_AT = 6, START_LEAD = 3;

/** Foot rolls a leg can ask for. */
const FOOT = {
  "attribute.dexterity|ability.athletics": "Dexterity + Athletics", "attribute.stamina|ability.athletics": "Stamina + Athletics",
  "attribute.strength|ability.athletics": "Strength + Athletics", "attribute.wits|ability.streetwise": "Wits + Streetwise",
  "attribute.perception|ability.alertness": "Perception + Alertness", "attribute.dexterity|ability.stealth": "Dexterity + Stealth",
  "attribute.wits|ability.survival": "Wits + Survival", "attribute.manipulation|ability.subterfuge": "Manipulation + Subterfuge"
};

/** Legs for a chase without the AI (original, generic). */
const STOCK = [
  { name: "Into traffic", narration: "Horns blare as the chase cuts across a lane of slow traffic, gaps opening and closing like teeth.", obstacle: "Weave through the traffic", foot: "attribute.dexterity|ability.athletics", footDiff: 6, vehicleDiff: 6, botch: "Clipped a car and spun out", damage: 4 },
  { name: "The tight corner", narration: "The road kinks hard around a building; there's no room to take it at speed.", obstacle: "Take the corner without losing it", foot: "attribute.dexterity|ability.athletics", footDiff: 5, vehicleDiff: 7, botch: "Slid into the wall", damage: 5 },
  { name: "A crowd", narration: "A crowd spills out of a doorway: a gig letting out, a market closing, a queue that won't move.", obstacle: "Get through without hurting anyone", foot: "attribute.wits|ability.streetwise", footDiff: 6, vehicleDiff: 8, botch: "Ploughed into a stall", damage: 3 },
  { name: "Construction", narration: "Barriers, a trench, a forklift backing up with its warning beep: the street is torn open.", obstacle: "Find a way across the works", foot: "attribute.dexterity|ability.athletics", footDiff: 7, vehicleDiff: 7, botch: "Dropped a wheel into the trench", damage: 5 },
  { name: "The alley", narration: "A narrow alley, bins and fire escapes, barely wide enough for what's coming through it.", obstacle: "Thread the alley", foot: "attribute.dexterity|ability.athletics", footDiff: 5, vehicleDiff: 8, botch: "Scraped along the wall and stalled", damage: 4 },
  { name: "Losing them", narration: "A chance to break the line of sight: a turning, a car park, a door left open.", obstacle: "Slip out of sight", foot: "attribute.dexterity|ability.stealth", footDiff: 7, vehicleDiff: 7, botch: "Turned into a dead end", damage: 0 },
  { name: "The straight", narration: "Open road or a long empty street: nothing in the way but speed and nerve.", obstacle: "Flat out", foot: "attribute.stamina|ability.athletics", footDiff: 6, vehicleDiff: 5, botch: "Pushed it too far: a blowout", damage: 6 },
  { name: "The crossing", narration: "Lights change, a train's bell rings, the barrier starts to come down.", obstacle: "Beat the barrier", foot: "attribute.dexterity|ability.athletics", footDiff: 7, vehicleDiff: 7, botch: "Clipped by the barrier", damage: 5 }
];

const TASK = `# Task: plan a chase scene
Plan a tense, varied chase for a Mage: The Ascension (M20) game, from the people and vehicles involved, the place and its conditions. The chase runs in legs; each leg is one obstacle or development that fits the place and what the participants are riding (a motorbike can take stairs a bus can't; a jetpack or a horse changes everything). Escalate: early legs set the pace, the middle ones get harder and stranger, the last is the decisive moment. Use the scene's weather and Storyteller modifiers. Mix in bystanders, the city or landscape itself, and at most one hint of the supernatural; keep it coincidental (nothing obviously impossible) unless a participant is plainly using magick.
For each leg: name (2-5 words), narration (2-3 vivid sentences to read to the players, second person plural or neutral, no rules terms), obstacle (what must be done, a few words), foot (the roll for anyone on foot, one of the listed keys), foot_difficulty and vehicle_difficulty (4 easy to 9 brutal; vehicles roll Dexterity + Drive or Pilot capped by Maneuverability), botch (what happens on a botch, a few words: a crash for vehicles, a fall or a wrong turn on foot) and damage (health levels a botch deals, 0-8; the vehicle takes it, or the runner as bashing).
Also: a title, a setting line (the place and the conditions), escaped (2 sentences if the quarry gets away) and caught (2 sentences if they're caught). Original prose, no real-world politics.
Foot roll keys: ${Object.entries(FOOT).map(([k, v]) => `${k} (${v})`).join("; ")}.`;

const SCHEMA = (() => {
  const S = { type: "string" }, I = { type: "integer" };
  const obj = p => ({ type: "object", additionalProperties: false, required: Object.keys(p), properties: p });
  return obj({ title: S, setting: S, escaped: S, caught: S,
    legs: { type: "array", items: obj({ name: S, narration: S, obstacle: S, foot: { type: "string", enum: Object.keys(FOOT) }, foot_difficulty: I, vehicle_difficulty: I, botch: S, damage: I }) } });
})();

/* ---------------- state (a scene flag, written by the Storyteller) ---------------- */
/**
 * The chase lives in a scene flag as one JSON string: a single atomic write (an object flag would be merged with the
 * old one, keeping last leg's rolls, and would turn dotted keys into nested ones).
 */
const getState = () => { const v = canvas.scene?.getFlag("mta20", FLAG); if (!v) return null; try { return typeof v === "string" ? JSON.parse(v) : v; } catch { return null; } };
export const chaseState = getState;
async function setState(state) {
  if (!canvas.scene) return;
  if (state) await canvas.scene.setFlag("mta20", FLAG, JSON.stringify(state)); else await canvas.scene.unsetFlag("mta20", FLAG);
  ChaseApp.instance?.render();
}
/** Rolls are kept by participant; their UUIDs have dots, which a flag would turn into nested keys. */
export const rollKey = uuid => String(uuid).replace(/\./g, "_");
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));

/* The roster: tokens put into the next chase from their token HUD (a scene flag), before it starts. */
const getRoster = () => canvas.scene?.getFlag("mta20", "chaseRoster") ?? [];
const inChase = doc => { const st = getState(); return st && !st.done ? st.participants.some(p => p.token === doc.uuid) : getRoster().includes(doc.uuid); };
/** A token as a chase participant: players' characters run, NPCs chase; in their vehicle if they have one. */
function asParticipant(doc) {
  const a = doc.actor, v = a?.items.find(i => i.type === "vehicle" && !i.system.wrecked);
  return { token: doc.uuid, actor: a.uuid, name: doc.name, side: a.hasPlayerOwner ? "quarry" : "pursuer", vehicle: v?.id ?? "" };
}
/** The token HUD button: in or out of the chase (the running one, or the next one's roster). */
async function toggleToken(doc) {
  const st = getState();
  if (st && !st.done) {
    const there = st.participants.some(p => p.token === doc.uuid);
    st.participants = there ? st.participants.filter(p => p.token !== doc.uuid) : [...st.participants, asParticipant(doc)];
    if (there) { const rolls = { ...st.rolls }; delete rolls[rollKey(doc.actor.uuid)]; st.rolls = rolls; }
    await setState(st);
    ui.notifications.info(there ? `${doc.name} drops out of the chase.` : `${doc.name} joins the chase (${asParticipant(doc).side === "quarry" ? "running" : "chasing"}).`);
    return;
  }
  const roster = getRoster();
  const next = roster.includes(doc.uuid) ? roster.filter(u => u !== doc.uuid) : [...roster, doc.uuid];
  await canvas.scene.setFlag("mta20", "chaseRoster", next);
  ChaseApp.instance?.render();
  if (!roster.includes(doc.uuid)) openChase();
}

/** A participant's description for the AI and the window. */
function describe(p) {
  const actor = fromUuidSync(p.actor);
  const v = p.vehicle ? actor?.items.get(p.vehicle) : null;
  if (!v) return `${p.name} (${p.side}) on foot: Dexterity ${actor?.system.attributes?.dexterity?.value ?? "?"}, Athletics ${actor?.system.abilities?.athletics?.value ?? "?"}`;
  const s = v.system;
  return `${p.name} (${p.side}) in a ${v.name} (${MTA.vehicleClasses[s.cls]?.label ?? s.cls}; safe ${s.safe} / max ${s.max} mph, Maneuverability ${s.maneuver}, Durability ${s.durability}, Structure ${s.structure.value}/${s.structure.max})`;
}

/** The chase plan: from the AI, or from the stock legs. */
async function planChase({ participants, brief, legs }) {
  if (aiReady()) {
    const scene = canvas.scene;
    const mods = (scene?.getFlag("mta20", "stMods") ?? []).map(m => m.label).filter(Boolean);
    const weather = scene?.weather ? (CONFIG.weatherEffects?.[scene.weather]?.label ? game.i18n.localize(CONFIG.weatherEffects[scene.weather].label) : scene.weather) : "";
    const context = [`Scene: ${scene?.name ?? "unknown"}${weather ? `; weather: ${weather}` : ""}${mods.length ? `; Storyteller modifiers: ${mods.join(", ")}` : ""}.`,
      `Participants:\n${participants.map(p => `- ${describe(p)}`).join("\n")}`,
      brief ? `The Storyteller's notes: ${brief}` : ""].filter(Boolean).join("\n\n");
    const res = await generateStructured({ system: [TASK], context, prompt: `Plan ${legs} legs.`, schema: SCHEMA, name: "chase", maxTokens: 3000, feature: "Chase" });
    const d = res.data;
    return { title: d.title || "The chase", setting: d.setting || "", escaped: d.escaped || "", caught: d.caught || "", ai: true,
      legs: (d.legs ?? []).slice(0, legs).map(l => ({ name: l.name, narration: l.narration, obstacle: l.obstacle, foot: FOOT[l.foot] ? l.foot : "attribute.dexterity|ability.athletics",
        footDiff: clamp(l.foot_difficulty || 6, 3, 10), vehicleDiff: clamp(l.vehicle_difficulty || 6, 3, 10), botch: l.botch || "A crash", damage: clamp(l.damage, 0, 10) })) };
  }
  const pool = [...STOCK].sort(() => Math.random() - 0.5);
  return { title: "The chase", setting: canvas.scene?.name ?? "", escaped: "They're gone: lost in the city's noise.", caught: "Cornered, with nowhere left to run.", ai: false,
    legs: [...pool.slice(0, legs - 1), STOCK[6]].slice(0, legs) };
}

/* ---------------- a chase prepared ahead of time (a scene flag) ---------------- */
/**
 * The Storyteller can fill a chase in before the game: who's in it (by actor, so no tokens are needed yet), which side
 * and what they ride, the notes, and the legs (planned by the AI or the built-in set, then edited, or written by hand).
 * At the table, "Start the prepared chase" finds each actor's token on the scene and starts at once: no waiting on the AI.
 * Kept as one JSON string, like the running chase. Starting it leaves it in place, so it can be run again.
 */
const PREP = "chasePrep";
const getPrep = () => { const v = canvas.scene?.getFlag("mta20", PREP); if (!v) return null; try { return typeof v === "string" ? JSON.parse(v) : v; } catch { return null; } };
export const chasePrep = getPrep;
async function setPrep(prep) {
  if (!canvas.scene) return;
  if (prep) await canvas.scene.setFlag("mta20", PREP, JSON.stringify(prep)); else await canvas.scene.unsetFlag("mta20", PREP);
}
const blankLeg = () => ({ name: "", narration: "", obstacle: "", foot: "attribute.dexterity|ability.athletics", footDiff: 6, vehicleDiff: 6, botch: "", damage: 0 });
/** The world actor behind a token or actor (an unlinked token's actor is a copy of it). */
const baseActor = doc => { const a = doc?.actor ?? doc; return a?.isToken ? (game.actors.get(a.token?.actorId ?? a.id) ?? a) : a; };
/** A prepared participant: by world actor; the token is found when the chase starts. */
function prepParticipant(actor, side, vehicle = "") {
  const a = baseActor(actor); if (!a) return null;
  const v = vehicle || (a.items.filter(i => i.type === "vehicle" && !i.system.wrecked).length === 1 ? a.items.find(i => i.type === "vehicle" && !i.system.wrecked).id : "");
  return { actor: a.uuid, name: a.name, side: side ?? (a.hasPlayerOwner ? "quarry" : "pursuer"), vehicle: v };
}
/** A prepared participant as a running one: their token on this scene if there is one, else the actor alone. */
function fromPrep(p) {
  const a = fromUuidSync(p.actor); if (!a) return null;
  const tok = canvas.scene?.tokens.find(t => t.actorId === a.id);
  const actor = tok?.actor ?? a;
  return { token: tok?.uuid ?? "", actor: actor.uuid, name: tok?.name ?? a.name, side: p.side, vehicle: p.vehicle && actor.items.get(p.vehicle) ? p.vehicle : "" };
}
/** Start the scene's prepared chase. Legs left empty are planned now. */
export async function startPrepared(prep = getPrep()) {
  if (!prep) throw new Error("This scene has no prepared chase.");
  const people = prep.participants.filter(p => p.side).map(fromPrep).filter(Boolean);
  if (!people.some(p => p.side === "quarry") || !people.some(p => p.side === "pursuer")) throw new Error("A chase needs someone running and someone chasing.");
  const away = people.filter(p => !p.token).map(p => p.name);
  if (away.length) ui.notifications.info(`No token on this scene for ${away.join(", ")}: they're in the chase from their sheet.`);
  const legs = (prep.legs ?? []).filter(l => l.name || l.obstacle || l.narration);
  const plan = legs.length
    ? { title: prep.title || "The chase", setting: prep.setting || "", escaped: prep.escaped || "They're gone.", caught: prep.caught || "Cornered, with nowhere left to run.", ai: false,
      legs: legs.map(l => ({ ...blankLeg(), ...l, name: l.name || l.obstacle || "A leg", obstacle: l.obstacle || l.name, botch: l.botch || "A crash" })) }
    : null;
  return startChase({ participants: people, brief: prep.brief ?? "", legs: clamp(prep.legCount || 4, 2, 8), plan });
}

/** Start a chase with the chosen participants (and a plan, if it was made ahead). */
async function startChase({ participants, brief, legs, plan: made = null }) {
  const plan = made ?? await planChase({ participants, brief, legs });
  await canvas.scene?.unsetFlag("mta20", "chaseRoster");
  const state = { id: foundry.utils.randomID(), ...plan, leg: 0, lead: START_LEAD, escapeAt: ESCAPE_AT, participants, rolls: {}, log: [], done: null };
  await setState(state);
  await postCard(`<h3><i class="fa-solid fa-person-running"></i> ${esc(plan.title)}</h3>${plan.setting ? `<p><em>${esc(plan.setting)}</em></p>` : ""}
    <p><b><i class="fa-solid fa-person-running"></i> Being chased:</b> ${participants.filter(p => p.side === "quarry").map(p => esc(p.name)).join(", ")}<br>
    <b><i class="fa-solid fa-crosshairs"></i> Chasing:</b> ${participants.filter(p => p.side === "pursuer").map(p => esc(p.name)).join(", ")}</p>`);
  return state;
}

function postCard(html) {
  return ChatMessage.implementation.create({ speaker: { alias: "Chase" }, content: `<div class="mta-card mta-chase-card">${html}</div>` }, messageOptions());
}

/** The roll for a participant on this leg: driving their vehicle, or the leg's foot roll. */
function legRoll(state, p) {
  const leg = state.legs[state.leg];
  const actor = fromUuidSync(p.actor);
  const v = p.vehicle ? actor?.items.get(p.vehicle) : null;
  if (v) return { vehicle: v, label: `${v.name}: Dexterity + Drive (max ${v.system.maneuver} dice)`, difficulty: leg.vehicleDiff };
  const [first, second] = leg.foot.split("|");
  return { first, second, label: FOOT[leg.foot] ?? "Dexterity + Athletics", difficulty: leg.footDiff };
}

/** Roll for someone now (the Storyteller, for NPCs). */
async function rollFor(state, p) {
  const actor = fromUuidSync(p.actor);
  if (!actor) return;
  const r = legRoll(state, p), leg = state.legs[state.leg];
  const tag = `${state.id}:${state.leg}`;
  if (r.vehicle) {
    const V = await import("../dice/vehicles.mjs");
    return V.driveVehicle(actor, r.vehicle, { difficulty: r.difficulty, chase: tag, hint: `Chase: ${leg.obstacle}.`, direct: true });
  }
  return rollTrait(actor, { first: r.first, second: r.second, difficulty: r.difficulty, chase: tag, title: `Chase: ${leg.obstacle}`, hint: `Chase: ${leg.obstacle}.`, direct: true });
}

/** Ask the players (whoever owns each participant) to roll this leg from a card in chat. */
async function askPlayers(state) {
  const leg = state.legs[state.leg];
  const tag = `${state.id}:${state.leg}`;
  for (const p of state.participants) {
    const actor = fromUuidSync(p.actor);
    if (!actor || !actor.hasPlayerOwner || state.rolls[rollKey(p.actor)]) continue;
    const r = legRoll(state, p);
    await ChatMessage.implementation.create({ speaker: { alias: "Chase" },
      content: `<div class="mta-card mta-roll-request"><p><b>${esc(p.name)}</b>, roll <b>${esc(r.label)}</b> at difficulty <b>${r.difficulty}</b>: ${esc(leg.obstacle)}.</p>
        <button type="button" class="mta-chat-btn" data-mta-action="rollRequest" data-actor="${actor.uuid}" data-chase="${tag}" ${r.vehicle ? `data-vehicle="${r.vehicle.id}"` : `data-first="${r.first}" data-second="${r.second}"`} data-difficulty="${r.difficulty}" data-title="Chase: ${esc(leg.obstacle)}" data-hint="Chase: ${esc(leg.obstacle)}."><i class="fa-solid fa-dice-d10"></i> Roll</button></div>`,
      flags: { mta20: { kind: "rollRequest" } } });
  }
}

/** A roll card for this chase leg came in: note the successes (Storyteller's browser only). */
function onRoll(message) {
  if (!game.user.isGM) return;
  const f = message.flags?.mta20;
  const state = getState();
  if (!f?.chase || !state || f.chase !== `${state.id}:${state.leg}` || !f.chaseWho) return;
  if (!state.participants.some(p => p.actor === f.chaseWho)) return;
  state.rolls = { ...state.rolls, [rollKey(f.chaseWho)]: { successes: f.botch ? 0 : (f.successes ?? 0), botch: !!f.botch } };
  setState(state);
}

/**
 * One leg's result: the best quarry roll against the best pursuer roll moves the lead by the difference (at most 2);
 * at the escape mark they're away, at 0 they're caught; after the last leg, ahead of the start means away.
 */
export function legOutcome({ lead, quarry, pursuers, escapeAt = ESCAPE_AT, start = START_LEAD, last = false }) {
  const shift = clamp(quarry - pursuers, -2, 2);
  const next = clamp(lead + shift, 0, escapeAt);
  const done = next >= escapeAt ? "escaped" : next <= 0 ? "caught" : last ? (next > start ? "escaped" : "caught") : null;
  return { shift, lead: next, done };
}

/** Settle the leg: move the lead, deal with botches, then the next leg or the end. */
async function resolveLeg(state) {
  const leg = state.legs[state.leg];
  const best = side => Math.max(0, ...state.participants.filter(p => p.side === side).map(p => state.rolls[rollKey(p.actor)]?.successes ?? 0));
  const q = best("quarry"), pu = best("pursuer");
  const { shift, lead, done } = legOutcome({ lead: state.lead, quarry: q, pursuers: pu, escapeAt: state.escapeAt, last: state.leg + 1 >= state.legs.length });
  const lines = [`<li><b>Quarry</b> ${q} · <b>pursuers</b> ${pu}: the lead ${shift > 0 ? `grows by ${shift}` : shift < 0 ? `shrinks by ${-shift}` : "holds"} (now ${lead} of ${state.escapeAt}).</li>`];
  const buttons = [];
  for (const p of state.participants) {
    const r = state.rolls[rollKey(p.actor)];
    if (!r?.botch) continue;
    const actor = fromUuidSync(p.actor), v = p.vehicle ? actor?.items.get(p.vehicle) : null;
    lines.push(`<li class="mta-paradox"><b>${esc(p.name)} botched:</b> ${esc(leg.botch)}${leg.damage ? ` (${leg.damage} ${v ? "to the vehicle" : "bashing"})` : ""}.</li>`);
    if (v && leg.damage) { const V = await import("../dice/vehicles.mjs"); await V.hitVehicle(v, leg.damage); }
    else if (leg.damage) buttons.push(`<button type="button" class="mta-chat-btn" data-mta-action="apply" data-amount="${leg.damage}" data-type="bashing" data-targets="${p.token ?? ""}" data-soak="1" data-source="${esc(leg.botch)}"><i class="fa-solid fa-shield-halved"></i> ${esc(p.name)}: Soak & Apply ${leg.damage}</button>`);
  }
  if (done) lines.push(`<li class="${done === "escaped" ? "mta-good" : "mta-paradox"}"><b>${done === "escaped" ? "They get away." : "They're caught."}</b> ${esc(done === "escaped" ? state.escaped : state.caught)}</li>`);
  await postCard(`<h3>${esc(leg.name)}</h3><ul class="mta-card-lines">${lines.join("")}</ul>${buttons.join("")}`);
  state.log = [...state.log, { leg: leg.name, q, p: pu, lead }];
  Object.assign(state, { lead, rolls: {}, leg: done ? state.leg : state.leg + 1, done });
  await setState(state);
}

/** Who's being chased and who's chasing: two clear columns, each person with their token, vehicle and this leg's roll. */
function sidesHtml(state) {
  const col = (side, title, icon) => {
    const list = state.participants.filter(p => p.side === side);
    return `<div class="mta-chase-col ${side}"><h4><i class="fa-solid ${icon}"></i> ${title} <small>(${list.length})</small></h4><ul>${list.map(p => {
      const tok = fromUuidSync(p.token), actor = fromUuidSync(p.actor), v = p.vehicle ? actor?.items.get(p.vehicle) : null;
      const r = state.rolls[rollKey(p.actor)], lr = !state.done ? legRoll(state, p) : null;
      return `<li><img src="${esc(tok?.texture?.src ?? actor?.img ?? "icons/svg/mystery-man.svg")}" alt=""/>
        <span class="who"><b>${esc(p.name)}</b><small>${v ? `<i class="fa-solid fa-car-side"></i> ${esc(v.name)}` : `<i class="fa-solid fa-shoe-prints"></i> on foot`}${lr ? ` · ${esc(lr.label)} at ${lr.difficulty}` : ""}</small></span>
        ${state.done ? "" : r ? `<span class="${r.botch ? "mta-paradox" : "mta-good"}">${r.botch ? "botch" : `${r.successes} success${r.successes === 1 ? "" : "es"}`}</span>` : `<a data-action="rollOne" data-actor="${p.actor}" class="mta-btn small" data-tooltip="Roll for them now"><i class="fa-solid fa-dice-d10"></i></a>`}
        ${state.done ? "" : `<a data-action="swap" data-actor="${p.actor}" data-tooltip="Switch sides"><i class="fa-solid fa-right-left"></i></a>`}</li>`; }).join("") || `<li class="none">Nobody</li>`}</ul></div>`;
  };
  return `<div class="mta-chase-sides">${col("quarry", "Being chased", "fa-person-running")}${col("pursuer", "Chasing", "fa-crosshairs")}</div>`;
}

/* ---------------- the window ---------------- */
export class ChaseApp extends ApplicationV2 {
  static instance = null;
  static DEFAULT_OPTIONS = {
    id: "mta20-chase", classes: ["mta20", "mta-chase"],
    window: { title: "Chase", icon: "fa-solid fa-person-running", resizable: true },
    position: { width: 560, height: "auto" },
    actions: { plan: ChaseApp.#onPlan, prepare: ChaseApp.#onPrepare, prepStart: ChaseApp.#onPrepStart, prepPlan: ChaseApp.#onPrepPlan,
      prepAddLeg: ChaseApp.#onPrepAddLeg, prepDropLeg: ChaseApp.#onPrepDropLeg, prepDropWho: ChaseApp.#onPrepDropWho, prepDiscard: ChaseApp.#onPrepDiscard,
      prepOpen: function () { this.#fresh = false; this.render(); }, fresh: function () { this.#fresh = true; this.render(); },
      narrate: ChaseApp.#onNarrate, ask: ChaseApp.#onAsk, rollOne: ChaseApp.#onRollOne, resolve: ChaseApp.#onResolve,
      lead: ChaseApp.#onLead, end: ChaseApp.#onEnd, swap: ChaseApp.#onSwap, refresh: function () { this.render(); } }
  };

  /** Show the blank setup even though the scene has a prepared chase. */
  #fresh = false;

  constructor(...args) { super(...args); ChaseApp.instance = this; }
  _onClose(o) { super._onClose?.(o); if (ChaseApp.instance === this) ChaseApp.instance = null; }

  /** Tokens to choose from: selected and targeted ones. */
  #candidates() {
    const roster = getRoster().map(u => fromUuidSync(u)?.object).filter(Boolean);
    const toks = [...new Set([...roster, ...(canvas.tokens?.controlled ?? []), ...game.user.targets])];
    return toks.filter(t => t.actor).map(t => ({ token: t.document.uuid, actor: t.actor.uuid, name: t.name, pc: t.actor.hasPlayerOwner,
      vehicles: t.actor.items.filter(i => i.type === "vehicle").map(v => ({ id: v.id, name: v.name })) }));
  }

  async _renderHTML() {
    const div = document.createElement("div");
    const state = getState();
    const prep = state ? null : getPrep();
    if (prep && !this.#fresh) { div.innerHTML = this.#prepHtml(prep); return div; }
    if (!state) {
      const c = this.#candidates();
      div.innerHTML = `<form class="mta-roll-form" data-setup>
        <p class="mta-hint">Add tokens with the <i class="fa-solid fa-person-running"></i> button on their token HUD (or select or target them), then choose who's running and what they're in. M20 has the pieces (stunt driving, Maneuverability, crashes: pp. 458-459); this runs them in legs around a lead track.</p>
        ${c.length ? `<table class="mta-chase-who"><tr><th>Who</th><th>Side</th><th>In</th></tr>${c.map((t, i) => `<tr class="side-${t.pc ? "quarry" : "pursuer"}">
          <td>${esc(t.name)}<input type="hidden" name="p.${i}.token" value="${t.token}"><input type="hidden" name="p.${i}.actor" value="${t.actor}"><input type="hidden" name="p.${i}.name" value="${esc(t.name)}"></td>
          <td><select name="p.${i}.side" class="mta-chase-side"><option value="quarry" ${t.pc ? "selected" : ""}>🏃 Being chased</option><option value="pursuer" ${t.pc ? "" : "selected"}>🎯 Chasing</option><option value="">Not in it</option></select></td>
          <td><select name="p.${i}.vehicle"><option value="">On foot</option>${t.vehicles.map(v => `<option value="${v.id}" ${t.vehicles.length === 1 ? "selected" : ""}>${esc(v.name)}</option>`).join("")}</select></td></tr>`).join("")}</table>`
          : `<p class="mta-warn">No tokens selected or targeted. Select the people in the chase (Shift-click for several), then <a data-action="refresh">refresh</a>.</p>`}
        <label>What's going on? <small>(optional)</small><textarea name="brief" rows="2" placeholder="e.g. The cabal grabbed the ledger; two HIT Marks in a black van want it back"></textarea></label>
        <div class="mta-form-row"><label>Legs <input type="number" name="legs" value="4" min="2" max="8"/></label></div>
        <div class="mta-form-row">
          <button type="button" class="mta-btn" data-action="plan" ${c.length ? "" : "disabled"}><i class="fa-solid fa-${aiReady() ? "wand-magic-sparkles" : "flag-checkered"}"></i> ${aiReady() ? "Plan the chase (AI)" : "Start the chase"}</button>
          <button type="button" class="mta-btn" data-action="prepare" data-tooltip="Save this chase with the scene and fill in its legs now; start it at the table in one click"><i class="fa-solid fa-floppy-disk"></i> Prepare for later</button>
          <a data-action="refresh" class="mta-btn"><i class="fa-solid fa-rotate"></i> Use the current selection</a>
        </div>
        ${aiReady() ? "" : `<p class="mta-hint">No AI text model set up: the legs come from a built-in set.</p>`}
        ${prep ? `<p class="mta-hint"><i class="fa-solid fa-floppy-disk"></i> This scene has a prepared chase, "${esc(prep.title || "The chase")}". <a data-action="prepOpen">Back to it</a></p>` : ""}
      </form>`;
      return div;
    }
    const leg = state.legs[state.leg];
    const pct = n => Math.round(100 * n / state.escapeAt);
    div.innerHTML = `<div class="mta-chase-run">
      <h2>${esc(state.title)}</h2>${state.setting ? `<p><em>${esc(state.setting)}</em></p>` : ""}
      <div class="mta-chase-track" data-tooltip="0: caught · ${state.escapeAt}: away"><span>Caught</span><div class="bar"><div class="lead" style="width:${pct(state.lead)}%"></div></div><span>Away</span></div>
      <p class="mta-chase-lead">Lead <b>${state.lead}</b> of ${state.escapeAt} <a data-action="lead" data-d="-1" data-tooltip="Pursuers gain (a spell, a shortcut)"><i class="fa-solid fa-minus"></i></a> <a data-action="lead" data-d="1" data-tooltip="Quarry gains"><i class="fa-solid fa-plus"></i></a></p>
      ${state.done ? sidesHtml(state) : ""}
      ${state.done ? `<p class="${state.done === "escaped" ? "mta-good" : "mta-paradox"}"><b>${state.done === "escaped" ? "They got away." : "They were caught."}</b> ${esc(state.done === "escaped" ? state.escaped : state.caught)}</p>`
      : `<fieldset class="mta-fieldset"><legend>Leg ${state.leg + 1} of ${state.legs.length}: ${esc(leg.name)}</legend>
        <p>${esc(leg.narration)}</p><p><b>${esc(leg.obstacle)}</b> · on foot ${esc(FOOT[leg.foot] ?? "")} at ${leg.footDiff} · vehicles at ${leg.vehicleDiff} · a botch: ${esc(leg.botch)}${leg.damage ? ` (${leg.damage})` : ""}</p>
        ${sidesHtml(state)}
        <div class="mta-form-row">
          <button type="button" class="mta-btn" data-action="narrate"><i class="fa-solid fa-feather"></i> Read the leg to the table</button>
          <button type="button" class="mta-btn" data-action="ask"><i class="fa-solid fa-comment-dots"></i> Ask the players to roll</button>
          <button type="button" class="mta-btn active" data-action="resolve"><i class="fa-solid fa-flag-checkered"></i> Settle the leg</button>
        </div></fieldset>`}
      ${state.log.length ? `<p class="mta-hint">${state.log.map(l => `${esc(l.leg)}: ${l.q}–${l.p} → ${l.lead}`).join(" · ")}</p>` : ""}
      <div class="mta-form-row"><button type="button" class="mta-btn mta-danger" data-action="end"><i class="fa-solid fa-xmark"></i> ${state.done ? "Close the chase" : "End the chase now"}</button></div>
    </div>`;
    return div;
  }
  /** The prepared chase, all editable; every change is saved to the scene as it's made. */
  #prepHtml(prep) {
    const sel = (name, opts, cur) => `<select name="${name}">${Object.entries(opts).map(([v, l]) => `<option value="${esc(v)}" ${v === cur ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
    const who = prep.participants.map((p, i) => {
      const a = fromUuidSync(p.actor);
      const vs = Object.fromEntries([["", "On foot"], ...(a?.items.filter(it => it.type === "vehicle").map(v => [v.id, v.name]) ?? [])]);
      const tok = a && canvas.scene?.tokens.some(t => t.actorId === a.id);
      return `<tr class="side-${p.side || "out"}"><td>${esc(p.name)}${a ? "" : ` <span class="mta-warn">(gone)</span>`}${tok ? "" : ` <i class="fa-regular fa-circle-question" data-tooltip="No token on this scene yet: one is used if it's there when the chase starts"></i>`}
        <input type="hidden" name="pp.${i}.actor" value="${esc(p.actor)}"><input type="hidden" name="pp.${i}.name" value="${esc(p.name)}"></td>
        <td>${sel(`pp.${i}.side`, { quarry: "🏃 Being chased", pursuer: "🎯 Chasing", "": "Not in it" }, p.side)}</td>
        <td>${sel(`pp.${i}.vehicle`, vs, p.vehicle)}</td>
        <td><a data-action="prepDropWho" data-i="${i}" data-tooltip="Take out"><i class="fa-solid fa-xmark"></i></a></td></tr>`;
    }).join("");
    const legs = (prep.legs ?? []).map((l, i) => `<fieldset class="mta-fieldset mta-chase-prep-leg"><legend>Leg ${i + 1} <a data-action="prepDropLeg" data-i="${i}" data-tooltip="Remove this leg"><i class="fa-solid fa-trash"></i></a></legend>
        <label>Name <input type="text" name="leg.${i}.name" value="${esc(l.name)}"></label>
        <label>What the table sees <textarea name="leg.${i}.narration" rows="2">${esc(l.narration)}</textarea></label>
        <label>The obstacle <input type="text" name="leg.${i}.obstacle" value="${esc(l.obstacle)}"></label>
        <div class="mta-form-row"><label>On foot ${sel(`leg.${i}.foot`, FOOT, l.foot)}</label><label>at <input type="number" name="leg.${i}.footDiff" value="${l.footDiff}" min="3" max="10"></label>
          <label>Vehicles at <input type="number" name="leg.${i}.vehicleDiff" value="${l.vehicleDiff}" min="3" max="10"></label></div>
        <div class="mta-form-row"><label>A botch <input type="text" name="leg.${i}.botch" value="${esc(l.botch)}"></label><label>Damage <input type="number" name="leg.${i}.damage" value="${l.damage}" min="0" max="10"></label></div>
      </fieldset>`).join("");
    return `<form class="mta-roll-form" data-prep>
      <p class="mta-hint"><i class="fa-solid fa-floppy-disk"></i> A chase prepared for <b>${esc(canvas.scene?.name ?? "this scene")}</b>, saved with the scene as you type. Drag actors here from the Actors sidebar to add them; no tokens are needed yet. At the table, start it: each one's token on the scene is used, and the legs you wrote run as they are.</p>
      <label>Title <input type="text" name="title" value="${esc(prep.title)}" placeholder="The chase"></label>
      <label>What's going on? <small>(for the AI, if it plans the legs)</small><textarea name="brief" rows="2">${esc(prep.brief)}</textarea></label>
      <label>Setting <small>(read out at the start)</small><textarea name="setting" rows="2">${esc(prep.setting)}</textarea></label>
      ${who ? `<table class="mta-chase-who"><tr><th>Who</th><th>Side</th><th>In</th><th></th></tr>${who}</table>` : `<p class="mta-warn mta-chase-drop">No one yet. Drag actors here from the Actors sidebar.</p>`}
      <div class="mta-form-row">
        <button type="button" class="mta-btn" data-action="prepPlan"><i class="fa-solid fa-${aiReady() ? "wand-magic-sparkles" : "dice"}"></i> ${aiReady() ? "Plan the legs (AI)" : "Fill in built-in legs"}</button>
        <label>Legs <input type="number" name="legCount" value="${prep.legCount ?? 4}" min="2" max="8"></label>
        <button type="button" class="mta-btn" data-action="prepAddLeg"><i class="fa-solid fa-plus"></i> Add a leg</button>
      </div>
      ${legs || `<p class="mta-hint">No legs yet: plan them, write your own, or leave them empty to plan them when the chase starts.</p>`}
      <label>If they get away <input type="text" name="escaped" value="${esc(prep.escaped)}"></label>
      <label>If they're caught <input type="text" name="caught" value="${esc(prep.caught)}"></label>
      <div class="mta-form-row">
        <button type="button" class="mta-btn active" data-action="prepStart"><i class="fa-solid fa-flag-checkered"></i> Start the prepared chase</button>
        <a data-action="fresh" class="mta-btn"><i class="fa-solid fa-person-running"></i> A different chase</a>
        <button type="button" class="mta-btn mta-danger" data-action="prepDiscard"><i class="fa-solid fa-trash"></i> Discard</button>
      </div>
    </form>`;
  }

  /** The prepared chase as the form shows it now. */
  #readPrep() {
    const form = this.element?.querySelector("form[data-prep]"); const old = getPrep() ?? { participants: [], legs: [] };
    if (!form) return old;
    const f = new foundry.applications.ux.FormDataExtended(form).object;
    const participants = [], legs = [];
    for (let i = 0; f[`pp.${i}.actor`]; i++) participants.push({ actor: f[`pp.${i}.actor`], name: f[`pp.${i}.name`], side: f[`pp.${i}.side`] ?? "", vehicle: f[`pp.${i}.vehicle`] ?? "" });
    for (let i = 0; `leg.${i}.name` in f; i++) legs.push({ name: String(f[`leg.${i}.name`] ?? "").trim(), narration: String(f[`leg.${i}.narration`] ?? "").trim(), obstacle: String(f[`leg.${i}.obstacle`] ?? "").trim(),
      foot: FOOT[f[`leg.${i}.foot`]] ? f[`leg.${i}.foot`] : "attribute.dexterity|ability.athletics", footDiff: clamp(f[`leg.${i}.footDiff`] || 6, 3, 10),
      vehicleDiff: clamp(f[`leg.${i}.vehicleDiff`] || 6, 3, 10), botch: String(f[`leg.${i}.botch`] ?? "").trim(), damage: clamp(f[`leg.${i}.damage`], 0, 10) });
    return { ...old, title: String(f.title ?? "").trim(), brief: String(f.brief ?? "").trim(), setting: String(f.setting ?? "").trim(),
      escaped: String(f.escaped ?? "").trim(), caught: String(f.caught ?? "").trim(), legCount: clamp(f.legCount || 4, 2, 8), participants, legs };
  }
  async #savePrep(prep = this.#readPrep(), render = true) { await setPrep(prep); if (render) await this.render(); return prep; }
  /** Add an actor dropped from the sidebar (or a token's actor) to the prepared chase. */
  async #dropActor(event) {
    if (!this.element.querySelector("form[data-prep]")) return;
    event.preventDefault();
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    if (data?.type !== "Actor") return;
    const a = await fromUuid(data.uuid);
    if (!a || a.pack) return ui.notifications.warn("Drag an actor from this world's Actors sidebar (import it from the compendium first).");
    const prep = this.#readPrep();
    const p = prepParticipant(a); if (!p) return;
    if (prep.participants.some(x => x.actor === p.actor)) return ui.notifications.info(`${p.name} is already in it.`);
    prep.participants.push(p); await this.#savePrep(prep);
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    if (this._mtaDrop) return;
    this._mtaDrop = true;
    this.element.addEventListener("dragover", ev => { if (ev.currentTarget.querySelector("form[data-prep]")) ev.preventDefault(); });
    this.element.addEventListener("drop", ev => this.#dropActor(ev));
    // Prepared chases save as they're typed: no Save button to forget.
    this.element.addEventListener("change", ev => { if (ev.target.closest("form[data-prep]")) this.#savePrep(undefined, false); });
  }

  _replaceHTML(result, content) {
    content.replaceChildren(result);
    for (const sel of content.querySelectorAll("select.mta-chase-side")) sel.addEventListener("change", () => { sel.closest("tr").className = `side-${sel.value || "out"}`; });
  }

  static async #onPlan(event, el) {
    const form = this.element.querySelector("form[data-setup]");
    const f = new foundry.applications.ux.FormDataExtended(form).object;
    const participants = [];
    for (let i = 0; f[`p.${i}.actor`]; i++) if (f[`p.${i}.side`]) participants.push({ token: f[`p.${i}.token`], actor: f[`p.${i}.actor`], name: f[`p.${i}.name`], side: f[`p.${i}.side`], vehicle: f[`p.${i}.vehicle`] || "" });
    if (!participants.some(p => p.side === "quarry") || !participants.some(p => p.side === "pursuer")) return ui.notifications.warn("A chase needs someone running and someone chasing.");
    el.disabled = true; el.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Planning…`;
    try { await startChase({ participants, brief: String(f.brief ?? "").trim(), legs: clamp(f.legs || 4, 2, 8) }); }
    catch (err) { ui.notifications.error(`The chase couldn't be planned: ${err.message}`); this.render(); }
  }
  /** Save the setup as a prepared chase on this scene. */
  static async #onPrepare() {
    const form = this.element.querySelector("form[data-setup]");
    const f = form ? new foundry.applications.ux.FormDataExtended(form).object : {};
    const participants = [];
    for (let i = 0; f[`p.${i}.actor`]; i++) {
      if (!f[`p.${i}.side`]) continue;
      const p = prepParticipant(fromUuidSync(f[`p.${i}.actor`]), f[`p.${i}.side`], f[`p.${i}.vehicle`] || "");
      if (p && !participants.some(x => x.actor === p.actor)) participants.push(p);
    }
    const old = getPrep();
    if (old && !await DialogV2.confirm({ window: { title: "Replace the prepared chase?" }, content: `<p>This scene already has a prepared chase, "${esc(old.title || "The chase")}". Replace it?</p>` })) return;
    await setPrep({ title: "", brief: String(f.brief ?? "").trim(), setting: "", escaped: "", caught: "", legCount: clamp(f.legs || 4, 2, 8), participants, legs: [] });
    this.#fresh = false; await canvas.scene?.unsetFlag("mta20", "chaseRoster"); this.render();
  }
  static async #onPrepPlan(event, el) {
    const prep = this.#readPrep();
    const people = prep.participants.filter(p => p.side);
    if (prep.legs.some(l => l.name || l.obstacle) && !await DialogV2.confirm({ window: { title: "Plan the legs again?" }, content: "<p>This replaces the legs you have, and the title, setting and endings.</p>" })) return;
    el.disabled = true; el.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Planning…`;
    try {
      const plan = await planChase({ participants: people, brief: prep.brief, legs: prep.legCount });
      await this.#savePrep({ ...prep, title: plan.title, setting: plan.setting, escaped: plan.escaped, caught: plan.caught, legs: plan.legs.map(l => ({ ...blankLeg(), ...l })) });
    } catch (err) { ui.notifications.error(`The legs couldn't be planned: ${err.message}`); this.render(); }
  }
  static async #onPrepAddLeg() { const prep = this.#readPrep(); prep.legs.push(blankLeg()); await this.#savePrep(prep); }
  static async #onPrepDropLeg(event, el) { const prep = this.#readPrep(); prep.legs.splice(Number(el.dataset.i), 1); await this.#savePrep(prep); }
  static async #onPrepDropWho(event, el) { const prep = this.#readPrep(); prep.participants.splice(Number(el.dataset.i), 1); await this.#savePrep(prep); }
  static async #onPrepDiscard() {
    if (!await DialogV2.confirm({ window: { title: "Discard the prepared chase?" }, content: "<p>The prepared chase on this scene is deleted.</p>" })) return;
    await setPrep(null); this.render();
  }
  static async #onPrepStart(event, el) {
    const prep = await this.#savePrep(undefined, false);
    el.disabled = true; el.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Starting…`;
    try { await startPrepared(prep); }
    catch (err) { ui.notifications.warn(err.message); this.render(); }
  }
  static async #onNarrate() {
    const s = getState(); const leg = s?.legs[s.leg]; if (!leg) return;
    return postCard(`<h3>${esc(leg.name)}</h3><p>${esc(leg.narration)}</p>`);
  }
  static #onAsk() { const s = getState(); if (s) return askPlayers(s); }
  static #onRollOne(event, el) { const s = getState(); const p = s?.participants.find(x => x.actor === el.dataset.actor); if (p) return rollFor(s, p); }
  static async #onResolve() {
    const s = getState(); if (!s) return;
    const missing = s.participants.filter(p => !s.rolls[rollKey(p.actor)]).map(p => p.name);
    if (missing.length && !await DialogV2.confirm({ window: { title: "Settle the leg?" }, content: `<p>${esc(missing.join(", "))} ${missing.length > 1 ? "haven't" : "hasn't"} rolled. Count them as no successes?</p>` })) return;
    return resolveLeg(s);
  }
  static async #onLead(event, el) { const s = getState(); if (!s || s.done) return; s.lead = clamp(s.lead + Number(el.dataset.d), 0, s.escapeAt); await setState(s); }
  static async #onEnd() { await setState(null); }
  static async #onSwap(event, el) {
    const s = getState(); if (!s) return;
    s.participants = s.participants.map(p => p.actor === el.dataset.actor ? { ...p, side: p.side === "quarry" ? "pursuer" : "quarry" } : p);
    await setState(s);
  }
}

export function openChase() {
  if (!game.user.isGM) return ui.notifications.warn("Only the Storyteller runs chases.");
  return (ChaseApp.instance ?? new ChaseApp()).render({ force: true });
}

export function registerChase() {
  Hooks.on("createChatMessage", onRoll);
  // The token HUD: a running-figure button beside target and combat puts the token in (or out of) the chase.
  Hooks.on("renderTokenHUD", (hud, html) => {
    if (!game.user.isGM) return;
    const doc = hud.object?.document; if (!doc?.actor) return;
    const root = html?.nodeType === 1 ? html : html[0];
    const col = root.querySelector(".col.right") ?? root.querySelector(".right");
    if (!col || col.querySelector(".mta-chase-btn")) return;
    const on = inChase(doc);
    const b = document.createElement("button");
    b.type = "button"; b.className = `control-icon mta-chase-btn${on ? " active" : ""}`;
    const part = getState()?.participants?.find(p => p.token === doc.uuid);
    b.dataset.tooltip = part ? `In the chase: ${part.side === "quarry" ? "being chased" : "chasing"} (click to take out)` : on ? "Added to the next chase (click to take out)" : getState() && !getState().done ? "Join the chase" : "Add to the chase";
    if (part) b.classList.add(`side-${part.side}`);
    b.innerHTML = `<i class="fa-solid fa-person-running"></i>`;
    b.addEventListener("click", async ev => { ev.preventDefault(); ev.stopPropagation(); await toggleToken(doc); b.classList.toggle("active", inChase(doc)); });
    col.append(b);
  });
  Hooks.on("chatMessage", (log, message) => {
    const text = String(message).replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").trim();
    if (!/^\/chase\b/i.test(text)) return true;
    openChase(); return false;
  });
}
