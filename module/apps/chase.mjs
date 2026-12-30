/**
 * Chases. M20's Pursuit (Dramatic Feats, note #16, p. 405) is a resisted roll: the quarry starts with a head start of one to
 * four successes, each pursuer success takes one away, the pursuer catches up on matching them and the quarry escapes on
 * more than doubling them. This window runs that idea in legs, with the vehicle rules (stunt driving capped by
 * Maneuverability, speed penalties, crashes: pp. 458-459) and Athletics on foot:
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
import { gmGet, gmSet } from "../gm-store.mjs";
import { aiReady, generateStructured } from "../ai/providers.mjs";
import { rollTrait } from "../dice/rolls.mjs";
import { messageOptions } from "../dice/pool.mjs";
import { adv } from "../advanced.mjs";
import { t } from "../i18n.mjs";

const { ApplicationV2, DialogV2 } = foundry.applications.api;
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const FLAG = "chase";
const ESCAPE_AT = 6, START_LEAD = 3;
/** What a new chase starts with (Advanced settings → Chases): 4 legs, difficulty 6 on foot and in a vehicle by default. */
const legDefault = () => adv("advChaseLegs");
const footDefault = () => adv("advChaseFootDiff"), vehicleDefault = () => adv("advChaseVehicleDiff");

/** Foot rolls a leg can ask for (English, for the AI and as the keys' check). */
const FOOT = {
  "attribute.dexterity|ability.athletics": "Dexterity + Athletics", "attribute.stamina|ability.athletics": "Stamina + Athletics",
  "attribute.strength|ability.athletics": "Strength + Athletics", "attribute.wits|ability.streetwise": "Wits + Streetwise",
  "attribute.perception|ability.alertness": "Perception + Alertness", "attribute.dexterity|ability.stealth": "Dexterity + Stealth",
  "attribute.wits|ability.survival": "Wits + Survival", "attribute.manipulation|ability.subterfuge": "Manipulation + Subterfuge"
};
/** A foot roll's label in the interface: "Dexterity + Athletics", from the trait tables. */
const footLabel = key => {
  if (!FOOT[key]) return "";
  const [a, b] = key.split("|").map(x => x.split(".")[1]);
  return t("MTA20.Chase.FootRoll", { attribute: MTA.label("attribute", a), ability: MTA.label("ability", b) });
};
const footOptions = () => Object.fromEntries(Object.keys(FOOT).map(k => [k, footLabel(k)]));

/** Legs for a chase without the AI (original, generic); their words are in MTA20.Chase.Stock.<id>. */
const STOCK = [
  { id: "Traffic", foot: "attribute.dexterity|ability.athletics", footDiff: 6, vehicleDiff: 6, damage: 4 },
  { id: "Corner", foot: "attribute.dexterity|ability.athletics", footDiff: 5, vehicleDiff: 7, damage: 5 },
  { id: "Crowd", foot: "attribute.wits|ability.streetwise", footDiff: 6, vehicleDiff: 8, damage: 3 },
  { id: "Construction", foot: "attribute.dexterity|ability.athletics", footDiff: 7, vehicleDiff: 7, damage: 5 },
  { id: "Alley", foot: "attribute.dexterity|ability.athletics", footDiff: 5, vehicleDiff: 8, damage: 4 },
  { id: "Losing", foot: "attribute.dexterity|ability.stealth", footDiff: 7, vehicleDiff: 7, damage: 0 },
  { id: "Straight", foot: "attribute.stamina|ability.athletics", footDiff: 6, vehicleDiff: 5, damage: 6 },
  { id: "Crossing", foot: "attribute.dexterity|ability.athletics", footDiff: 7, vehicleDiff: 7, damage: 5 }
];
/** A stock leg with its words in the current language. */
const stockLeg = ({ id, ...l }) => ({ name: t(`MTA20.Chase.Stock.${id}.Name`), narration: t(`MTA20.Chase.Stock.${id}.Narration`), obstacle: t(`MTA20.Chase.Stock.${id}.Obstacle`),
  foot: l.foot, footDiff: l.footDiff, vehicleDiff: l.vehicleDiff, botch: t(`MTA20.Chase.Stock.${id}.Botch`), damage: l.damage });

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
    ui.notifications.info(t(there ? "MTA20.Chase.Notify.DropsOut" : asParticipant(doc).side === "quarry" ? "MTA20.Chase.Notify.JoinsRunning" : "MTA20.Chase.Notify.JoinsChasing", { name: doc.name }));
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
  return `${p.name} (${p.side}) in a ${v.name} (${(MTA.en?.vehicleClasses ?? MTA.vehicleClasses)[s.cls]?.label ?? s.cls}; safe ${s.safe} / max ${s.max} mph, Maneuverability ${s.maneuver}, Durability ${s.durability}, Structure ${s.structure.value}/${s.structure.max})`;
}

/** The chase plan: from the AI, or from the stock legs. */
async function planChase({ participants, brief, legs }) {
  if (aiReady()) {
    const scene = canvas.scene;
    const mods = (scene?.getFlag("mta20", "stMods") ?? []).map(m => m.label).filter(Boolean);
    const weather = scene?.weather ? (CONFIG.weatherEffects?.[scene.weather]?.label ? game.i18n.localize(CONFIG.weatherEffects[scene.weather].label) : scene.weather) : "";
    const context = [`Scene: ${scene?.name ?? "unknown"}${weather ? `; weather: ${weather}` : ""}${mods.length ? `; Storyteller modifiers: ${mods.join(", ")}` : ""}.`,
      participants.length ? `Participants:\n${participants.map(p => `- ${describe(p)}`).join("\n")}`
        : "Who's in it isn't known yet (the chase is being prepared ahead): make legs that work on foot or in a vehicle.",
      brief ? `The Storyteller's notes: ${brief}` : ""].filter(Boolean).join("\n\n");
    const res = await generateStructured({ system: [TASK], context, prompt: `Plan ${legs} legs.`, schema: SCHEMA, name: "chase", maxTokens: 3000, feature: "Chase" });
    const d = res.data;
    return { title: d.title || t("MTA20.Chase.DefaultTitle"), setting: d.setting || "", escaped: d.escaped || "", caught: d.caught || "", ai: true,
      legs: (d.legs ?? []).slice(0, legs).map(l => ({ name: l.name, narration: l.narration, obstacle: l.obstacle, foot: FOOT[l.foot] ? l.foot : "attribute.dexterity|ability.athletics",
        footDiff: clamp(l.foot_difficulty || footDefault(), 3, 10), vehicleDiff: clamp(l.vehicle_difficulty || vehicleDefault(), 3, 10), botch: l.botch || t("MTA20.Chase.DefaultBotch"), damage: clamp(l.damage, 0, 10) })) };
  }
  const pool = [...STOCK].sort(() => Math.random() - 0.5);
  return { title: t("MTA20.Chase.DefaultTitle"), setting: canvas.scene?.name ?? "", escaped: t("MTA20.Chase.StockEscaped"), caught: t("MTA20.Chase.DefaultCaught"), ai: false,
    legs: [...pool.slice(0, legs - 1), STOCK[6]].slice(0, legs).map(stockLeg) };
}

/* ---------------- a chase prepared ahead of time (the Storyteller's notes, by scene) ---------------- */
/**
 * The Storyteller can write a chase before the game: its title, notes, setting, legs (planned by the AI or the built-in
 * set, then edited, or written by hand) and endings. Not who's in it: that's only known at the table. There, the people
 * go in from their tokens as for any chase, and "Run the prepared chase" starts it with these legs at once.
 * Kept in the Storyteller's notes (gm-store.mjs), never on the scene (players can't open the notes in Foundry's interface; like any world document they still
 * reach players' browsers). Running
 * it leaves it in place, so it can be run again.
 */
const getPrep = () => (canvas.scene && game.user.isGM ? gmGet(`chasePrep.${canvas.scene.id}`) : null);
export const chasePrep = getPrep;
async function setPrep(prep) {
  if (!canvas.scene) return;
  await gmSet(`chasePrep.${canvas.scene.id}`, prep || null);
}
/** A new leg, and a new prepared chase, with the Storyteller's defaults. */
export const blankLeg = () => ({ name: "", narration: "", obstacle: "", foot: "attribute.dexterity|ability.athletics", footDiff: footDefault(), vehicleDiff: vehicleDefault(), botch: "", damage: 0 });
export const blankPrep = () => ({ title: "", brief: "", setting: "", escaped: "", caught: "", legCount: legDefault(), legs: [] });
/** Run the scene's prepared chase with these people. Without written legs, they're planned now from its notes. */
export async function runPrepared(participants, prep = getPrep()) {
  if (!prep) throw new Error(t("MTA20.Chase.Warn.NoPrepared"));
  if (!participants.some(p => p.side === "quarry") || !participants.some(p => p.side === "pursuer")) throw new Error(t("MTA20.Chase.Warn.NeedSides"));
  const legs = (prep.legs ?? []).filter(l => l.name || l.obstacle || l.narration);
  const plan = legs.length
    ? { title: prep.title || t("MTA20.Chase.DefaultTitle"), setting: prep.setting || "", escaped: prep.escaped || t("MTA20.Chase.DefaultEscaped"), caught: prep.caught || t("MTA20.Chase.DefaultCaught"), ai: false,
      legs: legs.map(l => ({ ...blankLeg(), ...l, name: l.name || l.obstacle || t("MTA20.Chase.DefaultLegName"), obstacle: l.obstacle || l.name, botch: l.botch || t("MTA20.Chase.DefaultBotch") })) }
    : null;
  return startChase({ participants, brief: prep.brief ?? "", legs: clamp(prep.legCount || legDefault(), 2, 8), plan });
}

/** Start a chase with the chosen participants (and a plan, if it was made ahead). */
async function startChase({ participants, brief, legs, plan: made = null }) {
  const plan = made ?? await planChase({ participants, brief, legs });
  await canvas.scene?.unsetFlag("mta20", "chaseRoster");
  const state = { id: foundry.utils.randomID(), ...plan, leg: 0, lead: START_LEAD, escapeAt: ESCAPE_AT, participants, rolls: {}, log: [], done: null };
  await setState(state);
  await postCard(`<h3><i class="fa-solid fa-person-running"></i> ${esc(plan.title)}</h3>${plan.setting ? `<p><em>${esc(plan.setting)}</em></p>` : ""}
    <p><b><i class="fa-solid fa-person-running"></i> ${t("MTA20.Chase.Card.BeingChased")}</b> ${participants.filter(p => p.side === "quarry").map(p => esc(p.name)).join(", ")}<br>
    <b><i class="fa-solid fa-crosshairs"></i> ${t("MTA20.Chase.Card.Chasing")}</b> ${participants.filter(p => p.side === "pursuer").map(p => esc(p.name)).join(", ")}</p>`);
  return state;
}

function postCard(html) {
  return ChatMessage.implementation.create({ speaker: { alias: t("MTA20.Chase.Speaker") }, content: `<div class="mta-card mta-chase-card">${html}</div>` }, messageOptions());
}

/** The roll for a participant on this leg: driving their vehicle, or the leg's foot roll. */
function legRoll(state, p) {
  const leg = state.legs[state.leg];
  const actor = fromUuidSync(p.actor);
  const v = p.vehicle ? actor?.items.get(p.vehicle) : null;
  if (v) return { vehicle: v, label: t("MTA20.Chase.VehicleRoll", { vehicle: v.name, max: v.system.maneuver }), difficulty: leg.vehicleDiff };
  const [first, second] = leg.foot.split("|");
  return { first, second, label: footLabel(leg.foot) || footLabel("attribute.dexterity|ability.athletics"), difficulty: leg.footDiff };
}

/** Roll for someone now (the Storyteller, for NPCs). */
async function rollFor(state, p) {
  const actor = fromUuidSync(p.actor);
  if (!actor) return;
  const r = legRoll(state, p), leg = state.legs[state.leg];
  const tag = `${state.id}:${state.leg}`;
  if (r.vehicle) {
    const V = await import("../dice/vehicles.mjs");
    return V.driveVehicle(actor, r.vehicle, { difficulty: r.difficulty, chase: tag, hint: t("MTA20.Chase.RollHint", { obstacle: leg.obstacle }), direct: true });
  }
  return rollTrait(actor, { first: r.first, second: r.second, difficulty: r.difficulty, chase: tag, title: t("MTA20.Chase.RollTitle", { obstacle: leg.obstacle }), hint: t("MTA20.Chase.RollHint", { obstacle: leg.obstacle }), direct: true });
}

/** Ask the players (whoever owns each participant) to roll this leg from a card in chat. */
async function askPlayers(state) {
  const leg = state.legs[state.leg];
  const tag = `${state.id}:${state.leg}`;
  for (const p of state.participants) {
    const actor = fromUuidSync(p.actor);
    if (!actor || !actor.hasPlayerOwner || state.rolls[rollKey(p.actor)]) continue;
    const r = legRoll(state, p);
    await ChatMessage.implementation.create({ speaker: { alias: t("MTA20.Chase.Speaker") },
      content: `<div class="mta-card mta-roll-request"><p>${t("MTA20.Chase.Card.RollRequest", { name: esc(p.name), roll: esc(r.label), difficulty: r.difficulty, obstacle: esc(leg.obstacle) })}</p>
        <button type="button" class="mta-chat-btn" data-mta-action="rollRequest" data-actor="${actor.uuid}" data-chase="${tag}" ${r.vehicle ? `data-vehicle="${r.vehicle.id}"` : `data-first="${r.first}" data-second="${r.second}"`} data-difficulty="${r.difficulty}" data-title="${esc(t("MTA20.Chase.RollTitle", { obstacle: leg.obstacle }))}" data-hint="${esc(t("MTA20.Chase.RollHint", { obstacle: leg.obstacle }))}"><i class="fa-solid fa-dice-d10"></i> ${t("MTA20.Common.Roll")}</button></div>`,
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
  const lines = [`<li>${t(shift > 0 ? "MTA20.Chase.Card.LeadGrows" : shift < 0 ? "MTA20.Chase.Card.LeadShrinks" : "MTA20.Chase.Card.LeadHolds", { q, p: pu, n: Math.abs(shift), lead, max: state.escapeAt })}</li>`];
  const buttons = [];
  for (const p of state.participants) {
    const r = state.rolls[rollKey(p.actor)];
    if (!r?.botch) continue;
    const actor = fromUuidSync(p.actor), v = p.vehicle ? actor?.items.get(p.vehicle) : null;
    lines.push(`<li class="mta-paradox">${t(!leg.damage ? "MTA20.Chase.Card.Botched" : v ? "MTA20.Chase.Card.BotchedVehicle" : "MTA20.Chase.Card.BotchedBashing", { name: esc(p.name), botch: esc(leg.botch), n: leg.damage })}</li>`);
    if (v && leg.damage) { const V = await import("../dice/vehicles.mjs"); await V.hitVehicle(v, leg.damage); }
    else if (leg.damage) buttons.push(`<button type="button" class="mta-chat-btn" data-mta-action="apply" data-amount="${leg.damage}" data-type="bashing" data-targets="${p.token ?? ""}" data-soak="1" data-source="${esc(leg.botch)}"><i class="fa-solid fa-shield-halved"></i> ${t("MTA20.Chase.Card.SoakApply", { name: esc(p.name), n: leg.damage })}</button>`);
  }
  if (done) lines.push(`<li class="${done === "escaped" ? "mta-good" : "mta-paradox"}"><b>${t(done === "escaped" ? "MTA20.Chase.Card.GetAway" : "MTA20.Chase.Card.Caught")}</b> ${esc(done === "escaped" ? state.escaped : state.caught)}</li>`);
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
        <span class="who"><b>${esc(p.name)}</b><small>${v ? `<i class="fa-solid fa-car-side"></i> ${esc(v.name)}` : `<i class="fa-solid fa-shoe-prints"></i> ${t("MTA20.Chase.OnFootLower")}`}${lr ? ` · ${t("MTA20.Chase.RollAt", { roll: esc(lr.label), difficulty: lr.difficulty })}` : ""}</small></span>
        ${state.done ? "" : r ? `<span class="${r.botch ? "mta-paradox" : "mta-good"}">${r.botch ? t("MTA20.Chase.BotchWord") : t(r.successes === 1 ? "MTA20.Chase.SuccessesOne" : "MTA20.Chase.SuccessesOther", { n: r.successes })}</span>` : `<a data-action="rollOne" data-actor="${p.actor}" class="mta-btn small" data-tooltip="${esc(t("MTA20.Chase.Tip.RollNow"))}"><i class="fa-solid fa-dice-d10"></i></a>`}
        ${state.done ? "" : `<a data-action="swap" data-actor="${p.actor}" data-tooltip="${esc(t("MTA20.Chase.Tip.SwitchSides"))}"><i class="fa-solid fa-right-left"></i></a>`}</li>`; }).join("") || `<li class="none">${t("MTA20.Chase.Nobody")}</li>`}</ul></div>`;
  };
  return `<div class="mta-chase-sides">${col("quarry", t("MTA20.Chase.BeingChased"), "fa-person-running")}${col("pursuer", t("MTA20.Chase.Chasing"), "fa-crosshairs")}</div>`;
}

/* ---------------- the window ---------------- */
export class ChaseApp extends ApplicationV2 {
  static instance = null;
  static DEFAULT_OPTIONS = {
    id: "mta20-chase", classes: ["mta20", "mta-chase"],
    window: { title: "MTA20.Chase.Title", icon: "fa-solid fa-person-running", resizable: true },
    position: { width: 560, height: "auto" },
    actions: { plan: ChaseApp.#onPlan, prepRun: ChaseApp.#onPrepRun, prepEdit: ChaseApp.#onPrepEdit, prepPlan: ChaseApp.#onPrepPlan,
      prepAddLeg: ChaseApp.#onPrepAddLeg, prepDropLeg: ChaseApp.#onPrepDropLeg, prepDiscard: ChaseApp.#onPrepDiscard,
      prepDone: async function () {
        const prep = this.#readPrep();
        // Nothing written: no prepared chase.
        await setPrep(prep.title || prep.brief || prep.setting || prep.legs.length ? prep : null);
        this.#editing = false; this.render();
      },
      narrate: ChaseApp.#onNarrate, ask: ChaseApp.#onAsk, rollOne: ChaseApp.#onRollOne, resolve: ChaseApp.#onResolve,
      lead: ChaseApp.#onLead, end: ChaseApp.#onEnd, swap: ChaseApp.#onSwap, refresh: function () { this.render(); } }
  };

  /** Writing the scene's prepared chase (rather than choosing who's in a chase). */
  #editing = false;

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
    if (!state && this.#editing) { div.innerHTML = this.#prepHtml(prep ?? blankPrep()); return div; }
    if (!state) {
      const c = this.#candidates();
      div.innerHTML = `<form class="mta-roll-form" data-setup>
        <p class="mta-hint">${t("MTA20.Chase.Setup.Hint", { icon: `<i class="fa-solid fa-person-running"></i>` })}</p>
        ${c.length ? `<table class="mta-chase-who"><tr><th>${t("MTA20.Chase.Setup.Who")}</th><th>${t("MTA20.Chase.Setup.Side")}</th><th>${t("MTA20.Chase.Setup.In")}</th></tr>${c.map((tk, i) => `<tr class="side-${tk.pc ? "quarry" : "pursuer"}">
          <td>${esc(tk.name)}<input type="hidden" name="p.${i}.token" value="${tk.token}"><input type="hidden" name="p.${i}.actor" value="${tk.actor}"><input type="hidden" name="p.${i}.name" value="${esc(tk.name)}"></td>
          <td><select name="p.${i}.side" class="mta-chase-side"><option value="quarry" ${tk.pc ? "selected" : ""}>${t("MTA20.Chase.Setup.OptionQuarry")}</option><option value="pursuer" ${tk.pc ? "" : "selected"}>${t("MTA20.Chase.Setup.OptionPursuer")}</option><option value="">${t("MTA20.Chase.Setup.OptionOut")}</option></select></td>
          <td><select name="p.${i}.vehicle"><option value="">${t("MTA20.Chase.OnFoot")}</option>${tk.vehicles.map(v => `<option value="${v.id}" ${tk.vehicles.length === 1 ? "selected" : ""}>${esc(v.name)}</option>`).join("")}</select></td></tr>`).join("")}</table>`
          : `<p class="mta-warn">${t("MTA20.Chase.Setup.NoTokens", { link: `<a data-action="refresh">${t("MTA20.Chase.Setup.RefreshLink")}</a>` })}</p>`}
        <label>${t("MTA20.Chase.Setup.BriefLabel")}<textarea name="brief" rows="2" placeholder="${esc(t("MTA20.Chase.Setup.BriefPlaceholder"))}"></textarea></label>
        <div class="mta-form-row"><label>${t("MTA20.Chase.Legs")} <input type="number" name="legs" value="${legDefault()}" min="2" max="8"/></label></div>
        <div class="mta-form-row">
          <button type="button" class="mta-btn${aiReady() ? " mta-ai" : ""}" data-action="plan" ${c.length ? "" : "disabled"}><i class="fa-solid fa-${aiReady() ? "wand-magic-sparkles" : "flag-checkered"}"></i> ${t(aiReady() ? "MTA20.Chase.Setup.PlanAI" : "MTA20.Chase.Setup.StartButton")}</button>
          ${prep ? `<button type="button" class="mta-btn active" data-action="prepRun" ${c.length ? "" : "disabled"} data-tooltip="${esc(t("MTA20.Chase.Tip.RunPrepared"))}"><i class="fa-solid fa-flag-checkered"></i> ${t("MTA20.Chase.RunPrepared")}</button>` : ""}
          <a data-action="refresh" class="mta-btn"><i class="fa-solid fa-rotate"></i> ${t("MTA20.Chase.Setup.UseSelection")}</a>
        </div>
        ${aiReady() ? "" : `<p class="mta-hint">${t("MTA20.Chase.Setup.NoAI")}</p>`}
        <p class="mta-hint mta-chase-prepared"><i class="fa-solid fa-floppy-disk"></i> ${prep
          ? `${t(prep.legs?.length ? "MTA20.Chase.Setup.PreparedWritten" : "MTA20.Chase.Setup.PreparedPlanned", { title: esc(prep.title || t("MTA20.Chase.DefaultTitle")), n: prep.legs?.length ?? 0 })} <a data-action="prepEdit">${t("MTA20.Chase.Setup.EditIt")}</a>`
          : `${t("MTA20.Chase.Setup.PrepareHint")} <a data-action="prepEdit">${t("MTA20.Chase.Setup.PrepareLink")}</a>`}</p>
      </form>`;
      return div;
    }
    const leg = state.legs[state.leg];
    const pct = n => Math.round(100 * n / state.escapeAt);
    div.innerHTML = `<div class="mta-chase-run">
      <h2>${esc(state.title)}</h2>${state.setting ? `<p><em>${esc(state.setting)}</em></p>` : ""}
      <div class="mta-chase-track" data-tooltip="${esc(t("MTA20.Chase.Run.TrackTip", { max: state.escapeAt }))}"><span>${t("MTA20.Chase.Run.Caught")}</span><div class="bar"><div class="lead" style="width:${pct(state.lead)}%"></div></div><span>${t("MTA20.Chase.Run.Away")}</span></div>
      <p class="mta-chase-lead">${t("MTA20.Chase.Run.Lead", { lead: state.lead, max: state.escapeAt })} <a data-action="lead" data-d="-1" data-tooltip="${esc(t("MTA20.Chase.Tip.PursuersGain"))}"><i class="fa-solid fa-minus"></i></a> <a data-action="lead" data-d="1" data-tooltip="${esc(t("MTA20.Chase.Tip.QuarryGains"))}"><i class="fa-solid fa-plus"></i></a></p>
      ${state.done ? sidesHtml(state) : ""}
      ${state.done ? `<p class="${state.done === "escaped" ? "mta-good" : "mta-paradox"}"><b>${t(state.done === "escaped" ? "MTA20.Chase.Run.GotAway" : "MTA20.Chase.Run.WereCaught")}</b> ${esc(state.done === "escaped" ? state.escaped : state.caught)}</p>`
      : `<fieldset class="mta-fieldset"><legend>${t("MTA20.Chase.Run.LegOf", { n: state.leg + 1, total: state.legs.length, name: esc(leg.name) })}</legend>
        <p>${esc(leg.narration)}</p><p>${t(leg.damage ? "MTA20.Chase.Run.LegLineDamage" : "MTA20.Chase.Run.LegLine", { obstacle: esc(leg.obstacle), foot: esc(footLabel(leg.foot)), footDiff: leg.footDiff, vehicleDiff: leg.vehicleDiff, botch: esc(leg.botch), damage: leg.damage })}</p>
        ${sidesHtml(state)}
        <div class="mta-form-row">
          <button type="button" class="mta-btn" data-action="narrate"><i class="fa-solid fa-feather"></i> ${t("MTA20.Chase.Run.Narrate")}</button>
          <button type="button" class="mta-btn" data-action="ask"><i class="fa-solid fa-comment-dots"></i> ${t("MTA20.Chase.Run.Ask")}</button>
          <button type="button" class="mta-btn active" data-action="resolve"><i class="fa-solid fa-flag-checkered"></i> ${t("MTA20.Chase.Run.Settle")}</button>
        </div></fieldset>`}
      ${state.log.length ? `<p class="mta-hint">${state.log.map(l => `${esc(l.leg)}: ${l.q}–${l.p} → ${l.lead}`).join(" · ")}</p>` : ""}
      <div class="mta-form-row"><button type="button" class="mta-btn mta-danger" data-action="end"><i class="fa-solid fa-xmark"></i> ${t(state.done ? "MTA20.Chase.Run.Close" : "MTA20.Chase.Run.EndNow")}</button></div>
    </div>`;
    return div;
  }
  /** The prepared chase, all editable; every change is saved to the scene as it's made. */
  #prepHtml(prep) {
    const sel = (name, opts, cur) => `<select name="${name}">${Object.entries(opts).map(([v, l]) => `<option value="${esc(v)}" ${v === cur ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
    const legs = (prep.legs ?? []).map((l, i) => `<fieldset class="mta-fieldset mta-chase-prep-leg"><legend>${t("MTA20.Chase.Prep.LegN", { n: i + 1 })} <a data-action="prepDropLeg" data-i="${i}" data-tooltip="${esc(t("MTA20.Chase.Tip.RemoveLeg"))}"><i class="fa-solid fa-trash"></i></a></legend>
        <label>${t("MTA20.Common.Name")} <input type="text" name="leg.${i}.name" value="${esc(l.name)}"></label>
        <label>${t("MTA20.Chase.Prep.Narration")} <textarea name="leg.${i}.narration" rows="2">${esc(l.narration)}</textarea></label>
        <label>${t("MTA20.Chase.Prep.Obstacle")} <input type="text" name="leg.${i}.obstacle" value="${esc(l.obstacle)}"></label>
        <div class="mta-form-row"><label>${t("MTA20.Chase.OnFoot")} ${sel(`leg.${i}.foot`, footOptions(), l.foot)}</label><label>${t("MTA20.Chase.Prep.At")} <input type="number" name="leg.${i}.footDiff" value="${l.footDiff}" min="3" max="10"></label>
          <label>${t("MTA20.Chase.Prep.VehiclesAt")} <input type="number" name="leg.${i}.vehicleDiff" value="${l.vehicleDiff}" min="3" max="10"></label></div>
        <div class="mta-form-row"><label>${t("MTA20.Chase.Prep.Botch")} <input type="text" name="leg.${i}.botch" value="${esc(l.botch)}"></label><label>${t("MTA20.Chase.Prep.Damage")} <input type="number" name="leg.${i}.damage" value="${l.damage}" min="0" max="10"></label></div>
      </fieldset>`).join("");
    return `<form class="mta-roll-form" data-prep>
      <p class="mta-hint"><i class="fa-solid fa-floppy-disk"></i> ${t("MTA20.Chase.Prep.Hint", { scene: esc(canvas.scene?.name ?? t("MTA20.Chase.Prep.ThisScene")) })}</p>
      <label>${t("MTA20.Chase.Prep.TitleLabel")} <input type="text" name="title" value="${esc(prep.title)}" placeholder="${esc(t("MTA20.Chase.DefaultTitle"))}"></label>
      <label>${t("MTA20.Chase.Prep.BriefLabel")}<textarea name="brief" rows="2">${esc(prep.brief)}</textarea></label>
      <label>${t("MTA20.Chase.Prep.SettingLabel")}<textarea name="setting" rows="2">${esc(prep.setting)}</textarea></label>
      <div class="mta-form-row">
        <button type="button" class="mta-btn${aiReady() ? " mta-ai" : ""}" data-action="prepPlan"><i class="fa-solid fa-${aiReady() ? "wand-magic-sparkles" : "dice"}"></i> ${t(aiReady() ? "MTA20.Chase.Prep.PlanAI" : "MTA20.Chase.Prep.FillStock")}</button>
        <label>${t("MTA20.Chase.Legs")} <input type="number" name="legCount" value="${prep.legCount ?? legDefault()}" min="2" max="8"></label>
        <button type="button" class="mta-btn" data-action="prepAddLeg"><i class="fa-solid fa-plus"></i> ${t("MTA20.Chase.Prep.AddLeg")}</button>
      </div>
      ${legs || `<p class="mta-hint">${t("MTA20.Chase.Prep.NoLegs")}</p>`}
      <label>${t("MTA20.Chase.Prep.IfEscaped")} <input type="text" name="escaped" value="${esc(prep.escaped)}"></label>
      <label>${t("MTA20.Chase.Prep.IfCaught")} <input type="text" name="caught" value="${esc(prep.caught)}"></label>
      <div class="mta-form-row">
        <button type="button" class="mta-btn active" data-action="prepDone"><i class="fa-solid fa-check"></i> ${t("MTA20.Common.Done")}</button>
        <button type="button" class="mta-btn mta-danger" data-action="prepDiscard"><i class="fa-solid fa-trash"></i> ${t("MTA20.Chase.Prep.Discard")}</button>
      </div>
    </form>`;
  }

  /** The prepared chase as the form shows it now. */
  #readPrep() {
    const form = this.element?.querySelector("form[data-prep]"); const old = getPrep() ?? blankPrep();
    if (!form) return old;
    const f = new foundry.applications.ux.FormDataExtended(form).object;
    const legs = [];
    for (let i = 0; `leg.${i}.name` in f; i++) legs.push({ name: String(f[`leg.${i}.name`] ?? "").trim(), narration: String(f[`leg.${i}.narration`] ?? "").trim(), obstacle: String(f[`leg.${i}.obstacle`] ?? "").trim(),
      foot: FOOT[f[`leg.${i}.foot`]] ? f[`leg.${i}.foot`] : "attribute.dexterity|ability.athletics", footDiff: clamp(f[`leg.${i}.footDiff`] || footDefault(), 3, 10),
      vehicleDiff: clamp(f[`leg.${i}.vehicleDiff`] || vehicleDefault(), 3, 10), botch: String(f[`leg.${i}.botch`] ?? "").trim(), damage: clamp(f[`leg.${i}.damage`], 0, 10) });
    return { ...old, title: String(f.title ?? "").trim(), brief: String(f.brief ?? "").trim(), setting: String(f.setting ?? "").trim(),
      escaped: String(f.escaped ?? "").trim(), caught: String(f.caught ?? "").trim(), legCount: clamp(f.legCount || legDefault(), 2, 8), legs };
  }
  async #savePrep(prep = this.#readPrep(), render = true) { await setPrep(prep); if (render) await this.render(); return prep; }
  _onRender(context, options) {
    super._onRender?.(context, options);
    if (this._mtaDrop) return;
    this._mtaDrop = true;
    // Prepared chases save as they're typed: no Save button to forget.
    this.element.addEventListener("change", ev => { if (ev.target.closest("form[data-prep]")) this.#savePrep(undefined, false); });
  }

  _replaceHTML(result, content) {
    content.replaceChildren(result);
    for (const sel of content.querySelectorAll("select.mta-chase-side")) sel.addEventListener("change", () => { sel.closest("tr").className = `side-${sel.value || "out"}`; });
  }

  /** Who's in the chase, from the setup form. */
  #readWho() {
    const form = this.element.querySelector("form[data-setup]");
    const f = form ? new foundry.applications.ux.FormDataExtended(form).object : {};
    const participants = [];
    for (let i = 0; f[`p.${i}.actor`]; i++) if (f[`p.${i}.side`]) participants.push({ token: f[`p.${i}.token`], actor: f[`p.${i}.actor`], name: f[`p.${i}.name`], side: f[`p.${i}.side`], vehicle: f[`p.${i}.vehicle`] || "" });
    return { f, participants };
  }
  static async #onPlan(event, el) {
    const { f, participants } = this.#readWho();
    if (!participants.some(p => p.side === "quarry") || !participants.some(p => p.side === "pursuer")) return ui.notifications.warn(t("MTA20.Chase.Warn.NeedSides"));
    el.disabled = true; el.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> ${t("MTA20.Chase.Planning")}`;
    try { await startChase({ participants, brief: String(f.brief ?? "").trim(), legs: clamp(f.legs || legDefault(), 2, 8) }); }
    catch (err) { ui.notifications.error(t("MTA20.Chase.Error.Plan", { error: err.message })); this.render(); }
  }
  /** Run the scene's prepared chase with the people chosen in the setup. */
  static async #onPrepRun(event, el) {
    const { participants } = this.#readWho();
    if (!participants.some(p => p.side === "quarry") || !participants.some(p => p.side === "pursuer")) return ui.notifications.warn(t("MTA20.Chase.Warn.NeedSides"));
    el.disabled = true; el.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> ${t("MTA20.Chase.Starting")}`;
    try { await runPrepared(participants); }
    catch (err) { ui.notifications.error(t("MTA20.Chase.Error.Start", { error: err.message })); this.render(); }
  }
  /** Write (or go on writing) the scene's prepared chase. */
  static async #onPrepEdit() {
    if (!getPrep()) await setPrep(blankPrep());
    this.#editing = true; this.render();
  }
  static async #onPrepPlan(event, el) {
    const prep = this.#readPrep();
    if (prep.legs.some(l => l.name || l.obstacle) && !await DialogV2.confirm({ window: { title: "MTA20.Chase.Dialog.ReplanTitle" }, content: `<p>${t("MTA20.Chase.Dialog.ReplanContent")}</p>` })) return;
    el.disabled = true; el.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> ${t("MTA20.Chase.Planning")}`;
    try {
      const plan = await planChase({ participants: [], brief: prep.brief, legs: prep.legCount });
      // What the Storyteller already wrote stays; the plan fills in the rest.
      await this.#savePrep({ ...prep, title: prep.title || plan.title, setting: prep.setting || plan.setting, escaped: prep.escaped || plan.escaped, caught: prep.caught || plan.caught, legs: plan.legs.map(l => ({ ...blankLeg(), ...l })) });
    } catch (err) { ui.notifications.error(t("MTA20.Chase.Error.PlanLegs", { error: err.message })); this.render(); }
  }
  static async #onPrepAddLeg() { const prep = this.#readPrep(); prep.legs.push(blankLeg()); await this.#savePrep(prep); }
  static async #onPrepDropLeg(event, el) { const prep = this.#readPrep(); prep.legs.splice(Number(el.dataset.i), 1); await this.#savePrep(prep); }
  static async #onPrepDiscard() {
    if (!await DialogV2.confirm({ window: { title: "MTA20.Chase.Dialog.DiscardTitle" }, content: `<p>${t("MTA20.Chase.Dialog.DiscardContent")}</p>` })) return;
    await setPrep(null); this.#editing = false; this.render();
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
    if (missing.length && !await DialogV2.confirm({ window: { title: "MTA20.Chase.Dialog.SettleTitle" }, content: `<p>${t(missing.length > 1 ? "MTA20.Chase.Dialog.SettleMany" : "MTA20.Chase.Dialog.SettleOne", { names: esc(missing.join(", ")) })}</p>` })) return;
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
  if (!game.user.isGM) return ui.notifications.warn(t("MTA20.Chase.Warn.GMOnly"));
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
    b.dataset.tooltip = t(part ? (part.side === "quarry" ? "MTA20.Chase.Hud.InQuarry" : "MTA20.Chase.Hud.InPursuer") : on ? "MTA20.Chase.Hud.Added" : getState() && !getState().done ? "MTA20.Chase.Hud.Join" : "MTA20.Chase.Hud.Add");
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
