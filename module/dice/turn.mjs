/**
 * Multiple actions in one turn (M20 p. 388) and defence (M20 p. 411).
 *
 * The player switches an actor's sheet to "Multiple actions" and then uses the normal roll buttons.
 * Instead of rolling, each roll dialog adds an action to the "This turn" tray. The tray works out the
 * shared pool (the lowest pool among the declared actions), splits it evenly, lets the player move dice
 * between actions, and rolls them. Defence actions (dodge, block, parry, countermagick) keep their dice
 * in reserve and are rolled when an attack comes in. Desperate defence is a separate mode: nothing else
 * that turn, the first dodge at full pool and each later dodge one die fewer than the one before.
 *
 * Plans live in memory on this client only, keyed by actor UUID, and reset at the start of the actor's
 * next turn in a running combat, or when the player clears them. The defences a plan holds in reserve are
 * also written to the actor (flags.mta20.defence) so that an attacker's chat card, on any client, can offer them.
 */

import { t } from "../i18n.mjs";

const plans = new Map();
let seq = 0;

/** Defence presets: trait keys and a default difficulty for the roll dialog; label: MTA20.Turn.Defence.<type>. */
export const DEFENCES = {
  dodge: { get label() { return t("MTA20.Turn.Defence.Dodge"); }, first: "attribute.dexterity", second: "ability.athletics", difficulty: 6, icon: "fa-solid fa-person-running" },
  block: { get label() { return t("MTA20.Turn.Defence.Block"); }, first: "attribute.dexterity", second: "ability.brawl", difficulty: 6, icon: "fa-solid fa-hand" },
  parry: { get label() { return t("MTA20.Turn.Defence.Parry"); }, first: "attribute.dexterity", second: "ability.melee", difficulty: 6, icon: "fa-solid fa-khanda" },
  countermagick: { get label() { return t("MTA20.Turn.Defence.Countermagick"); }, first: "arete", second: "", difficulty: 7, icon: "fa-solid fa-shield-halved", mageOnly: true }
};

/** Spirits dodge with Willpower (M20 p. 445, combat summary) and have no block or parry. */
const SPIRIT_DODGE = { get label() { return t("MTA20.Turn.Defence.Dodge"); }, first: "willpower", second: "", difficulty: 6, icon: "fa-solid fa-person-running" };
/**
 * A Wonder that can counter magick for whoever carries it: one with its own Arete (Enlightenment) and Prime 2, the
 * level at which Prime takes other magick apart. A Technocratic null-field, a warding talisman. Worked out from the
 * Wonder itself, on by default; its "Counters magick" box turns it off for one that isn't for that (a Quintessence
 * store, a Prime battery). The one with the most Arete, or null.
 */
export function counterWonder(actor) {
  const ws = actor?.items?.filter?.(i => i.type === "wonder" && (i.system.arete ?? 0) > 0 && (i.system.spheres?.prime ?? 0) >= 2 && i.system.counters !== false) ?? [];
  return ws.sort((a, b) => (b.system.arete ?? 0) - (a.system.arete ?? 0))[0] ?? null;
}

/** A trait's rating from a number or a { value, max } track (the higher), or 0. */
const rating = v => typeof v === "number" ? v : Math.max(Number(v?.max) || 0, Number(v?.value) || 0);
/**
 * The most dice a Night-Folk character may counter with (M20 p. 546 sidebar): the higher of Gnosis and Rage for
 * werecreatures, Glamour for the fae, True Faith for the faithful, Willpower for everyone else (vampires, spirits,
 * wraiths, demons, hunters, hedge wizards). A creature actor with Gnosis or Rage (or Glamour) fields uses them. Pure.
 */
export function nightFolkCap(actor) {
  const s = actor?.system ?? {};
  if (actor?.type === "mortal" && (s.faith ?? 0) > 0) return s.faith;
  if (actor?.type === "creature") {
    const gr = Math.max(rating(s.gnosis), rating(s.rage));
    if (gr > 0) return gr;
    if (rating(s.glamour) > 0) return rating(s.glamour);
  }
  return rating(s.willpower);
}
/** The difficulty to counter a caster: 7 or the Arete the Effect was rolled with (a Wonder's for a Wonder), the higher (p. 546). Pure. */
export const nightFolkDifficulty = arete => Math.max(7, Math.min(10, Number(arete) || 0));
/**
 * Night-Folk counterspelling (M20 p. 546 sidebar): Wits + Occult instead of Arete, capped by nightFolkCap, at difficulty
 * 7 or the caster's Arete, whichever is higher (set when the attack is known: useDefence's attackerArete). A spirit has
 * no Wits + Occult pool: rolling its Willpower is the Storyteller's ruling in its place (the sidebar lets them rule it
 * can't resist at all). Not against immediate-damage attacks (a physical Effect's card doesn't offer it) or indirect harm.
 * Null for anyone else.
 */
export function nightFolkCounter(actor) {
  const faith = actor.type === "mortal" ? (actor.system?.faith ?? 0) : 0;
  if (!["spirit", "creature", "sorcerer"].includes(actor.type) && !(faith > 0)) return null;
  const label = t("MTA20.Turn.Defence.NightFolk");
  if (actor.type === "spirit") return { label, first: "willpower", second: "", difficulty: 7, icon: "fa-solid fa-shield-halved", cap: nightFolkCap(actor), nightFolk: true, spiritRuling: true };
  return { label, first: "attribute.wits", second: "ability.occult", difficulty: 7, icon: "fa-solid fa-shield-halved", cap: nightFolkCap(actor), nightFolk: true };
}

export function defencesFor(actor) {
  if (actor.type === "spirit") { const nf = nightFolkCounter(actor); return nf ? { dodge: SPIRIT_DODGE, countermagick: nf } : { dodge: SPIRIT_DODGE }; }
  const gadget = counterWonder(actor);
  const out = Object.fromEntries(Object.entries(DEFENCES).filter(([, d]) => !d.mageOnly || actor.type === "mage" || gadget));
  // No counter-Wonder: Night-Folk and the faithful counter by their own nature (M20 p. 546).
  if (!out.countermagick && actor.type !== "mage") { const nf = nightFolkCounter(actor); if (nf) return { ...out, countermagick: nf }; }
  // Countermagick is difficulty 7 in M20 (p. 545); 8 under the Revised rules. The p. 445 summary chart prints 8; p. 545
  // explains the two editions and suggests 7, which this follows.
  if (out.countermagick) out.countermagick = { ...out.countermagick, difficulty: game.settings.get("mta20", "paradoxRule") === "revised" ? 8 : 7 };
  // A carried counter-Wonder rolls its own Arete when that beats the bearer's (or the bearer has none).
  const own = actor.type === "mage" ? (actor.system.effectiveArete ?? actor.system.arete ?? 0) : 0;
  if (out.countermagick && gadget && (gadget.system.arete ?? 0) > own)
    out.countermagick = { ...out.countermagick, first: `item.${gadget.id}`, label: t("MTA20.Turn.Defence.CountermagickWith", { name: gadget.name }), wonder: gadget.id };
  return out;
}

function blank() {
  return { active: false, desperate: false, dodges: 0, wpUsed: false, actions: [], willpower: null, poolMod: 0 };
}

function key(actor) { return actor?.uuid ?? ""; }

/** The plan for an actor (created on first use). */
export function plan(actor) {
  const k = key(actor);
  if (!plans.has(k)) plans.set(k, blank());
  return plans.get(k);
}

/** True when this actor's roll buttons add actions to the tray instead of rolling. */
export function isActive(actor) { return !!plans.get(key(actor))?.active; }
export function isDesperate(actor) { return !!plans.get(key(actor))?.desperate; }

function refresh(actor) {
  syncDefences(actor);
  Hooks.callAll("mta20TurnPlan", actor);   // the combat tracker shows the plan (apps/combat-tracker.mjs)
  const sheets = new Set([actor.sheet, ...Object.values(actor.apps ?? {})].filter(Boolean));
  for (const s of sheets) if (s.rendered) s.render({ parts: ["header", "turn"] });
}

/** What the actor holds in reserve: [{type, dice}] for defences not yet rolled, and the next desperate dodge's dice. */
function reservedOf(actor) {
  const p = plans.get(key(actor));
  if (!p?.active) return { reserved: [], desperate: 0 };
  return {
    reserved: p.actions.filter(a => a.defence && !a.rolled).map(a => ({ type: a.defence, dice: a.dice })),
    desperate: p.desperate ? desperatePool(actor) : 0
  };
}

/** Publish the reserved defences on the actor when they change (no sheet re-render). */
function syncDefences(actor) {
  if (!actor?.isOwner) return;
  const now = reservedOf(actor);
  const old = actor.flags?.mta20?.defence ?? { reserved: [], desperate: 0 };
  if (JSON.stringify({ reserved: old.reserved ?? [], desperate: old.desperate ?? 0 }) === JSON.stringify(now)) return;
  actor.update({ "flags.mta20.defence": now }, { render: false }).catch(() => {});
}

/** The defences an attack card can offer for this actor: [{type, label, icon, dice}]. */
export function offeredDefences(actor, allowed) {
  const f = actor?.flags?.mta20?.defence ?? {};
  const all = defencesFor(actor);
  const out = [];
  for (const type of allowed) {
    const d = all[type];
    if (!d) continue;
    const r = (f.reserved ?? []).find(x => x.type === type);
    if (r) out.push({ type, label: d.label, icon: d.icon, dice: r.dice, ...(d.nightFolk ? { nightFolk: true } : {}) });
    else if (type === "dodge" && f.desperate > 0) out.push({ type, label: t("MTA20.Turn.DesperateDodge"), icon: d.icon, dice: f.desperate });
  }
  return out;
}

/**
 * Roll a reserved defence against an incoming attack. Uses this client's plan when it has one; otherwise
 * (the plan was made on another client) rolls the published number of dice and removes it from the actor.
 * @returns {Promise<object|null>} the roll result, or null when nothing is reserved or the dialog was cancelled
 */
/**
 * Aborting to a defence (M20 p. 411) gives up the declared action for the round, and can't be done once the character
 * has acted this turn: its turn already over this round, or something already rolled on it.
 */
export function abortedThisRound(actor, combat = game.combat) {
  const f = actor?.getFlag?.("mta20", "aborted");
  return !!(f && combat?.started && f.combat === combat.id && f.round === combat.round);
}
export function canAbort(actor, combat = game.combat) {
  if (!combat?.started || !actor) return true;
  const c = combat.combatants.find(x => x.actor?.uuid === actor.uuid);
  if (!c) return true;
  if (abortedThisRound(actor, combat)) return false;
  const i = combat.turns.findIndex(x => x.id === c.id);
  if (i >= 0 && i < combat.turn) return false;
  if (i === combat.turn && plan(actor).actions.some(a => a.rolled)) return false;
  return true;
}

export async function useDefence(actor, type, { against = "", auto = false, abort = "", attackerArete = null } = {}) {
  const p = plans.get(key(actor));
  let d = defencesFor(actor)[type];
  // Night-Folk countering a known caster: 7, or that caster's Arete if higher (M20 p. 546).
  if (d?.nightFolk && attackerArete != null) d = { ...d, difficulty: nightFolkDifficulty(attackerArete) };
  if (!d) { ui.notifications.warn(t("MTA20.Turn.Warn.Cant", { name: actor.name, action: DEFENCES[type]?.label.toLowerCase() ?? type })); return null; }
  if (p?.desperate && type === "dodge") return desperateDodge(actor, { against });
  const a = p?.actions.find(x => x.defence === type && !x.rolled);
  if (a) return rollOne(actor, a.id, { against, auto });
  const f = foundry.utils.deepClone(actor.flags?.mta20?.defence ?? { reserved: [], desperate: 0 });
  const i = (f.reserved ?? []).findIndex(x => x.type === type);
  const dice = i >= 0 ? f.reserved[i].dice : type === "dodge" ? f.desperate : 0;
  if (!dice) {
    // Aborting to a defence (M20 p. 411): give up the declared action for a full-pool defence, with a Willpower point or a Willpower roll at 6.
    const defence = d.label.toLowerCase();
    if (!canAbort(actor)) { ui.notifications.warn(t("MTA20.Turn.Abort.TooLateActed", { name: actor.name, defence })); return null; }
    // Without the window (the co-GM defending for an NPC): its choice, else a Willpower point if it has one, else the roll.
    const how = auto ? (["spend", "roll"].includes(abort) ? abort : (actor.system.willpower?.value ?? 0) >= 1 ? "spend" : "roll") : await foundry.applications.api.DialogV2.wait({ window: { title: t("MTA20.Turn.Abort.Title", { name: actor.name, defence }) }, classes: ["mta20", "mta-dialog"],
      content: `<p>${t("MTA20.Turn.Abort.Content", { name: actor.name, defence })}</p>`,
      buttons: [{ action: "spend", label: "MTA20.Turn.Abort.Spend", icon: "fa-solid fa-bolt", default: true }, { action: "roll", label: "MTA20.Turn.Abort.Roll", icon: "fa-solid fa-dice-d10" }, { action: "no", label: "MTA20.Turn.Abort.No", icon: "fa-solid fa-xmark" }],
      rejectClose: false }).catch(() => null);
    if (!how || how === "no") return null;
    if (how === "spend") {
      const wp = actor.system.willpower?.value ?? 0;
      if (wp < 1) { ui.notifications.warn(t("MTA20.Conditions.NoWillpowerLeft", { name: actor.name })); return null; }
      await actor.update({ "system.willpower.value": wp - 1 });
    } else {
      const wr = await game.mta20.rolls.rollTrait(actor, { first: "willpower", difficulty: 6, title: t("MTA20.Turn.Abort.RollTitle"), direct: true, auto, noConditions: true, hint: t("MTA20.Turn.Abort.RollHint") });
      if (!wr || wr.outcome !== "success") { ui.notifications.info(t("MTA20.Turn.Abort.TooLate", { name: actor.name })); return null; }
    }
    // The declared action is gone for this round: its turn will say so, and the co-GM's NPC tools refuse to act on it.
    if (game.combat?.started) await actor.setFlag("mta20", "aborted", { combat: game.combat.id, round: game.combat.round });
    return game.mta20.rolls.rollTrait(actor, { first: d.first, second: d.second, difficulty: d.difficulty, title: d.label, direct: true, auto, ctx: { kind: "defence", defence: type },
      ...(d.cap ? { cap: d.cap } : {}), note: `${againstNote(against)}${t("MTA20.Turn.Note.Aborted")}${d.spiritRuling ? ` · ${t("MTA20.Turn.Note.SpiritRuling")}` : ""}`, hint: t(d.nightFolk ? "MTA20.Turn.NightFolkHint" : "MTA20.Turn.DefenceHint", { cap: d.cap ?? 0 }) });
  }
  const r = await game.mta20.rolls.rollTrait(actor, {
    first: d.first, second: d.second, difficulty: d.difficulty, title: d.label, cap: d.cap ? Math.min(dice, d.cap) : dice, direct: true, auto, ctx: { kind: "defence", defence: type },
    note: `${againstNote(against)}${t("MTA20.Turn.Note.Reserved", { n: dice })}${d.spiritRuling ? ` · ${t("MTA20.Turn.Note.SpiritRuling")}` : ""}`, hint: t(d.nightFolk ? "MTA20.Turn.NightFolkHint" : "MTA20.Turn.DefenceHint", { cap: d.cap ?? 0 })
  });
  if (!r) return null;
  if (i >= 0) f.reserved.splice(i, 1); else f.desperate = Math.max(0, f.desperate - 1);
  await actor.update({ "flags.mta20.defence": f }, { render: false });
  return r;
}

/** "against Hank's Pistol · ", put before a defence roll's note ("" with no attack named). */
const againstNote = against => against ? `${t("MTA20.Turn.Note.Against", { against })} · ` : "";

/** The lowest full pool among the split actions (Time extra actions excluded): the M20 shared pool before any adjustment. */
function lowestPool(p) {
  const split = p.actions.filter(a => !a.extra);
  return split.length ? Math.max(0, Math.min(...split.map(a => a.full))) : 0;
}

/** The dice shared by the split actions: the lowest pool plus the player's adjustment (Time magick, a Storyteller ruling). */
function sharedPool(p) {
  const split = p.actions.filter(a => !a.extra);
  return split.length ? Math.max(0, lowestPool(p) + (p.poolMod ?? 0)) : 0;
}

/** Raise or lower the shared pool by one die; it never drops below one die for each unrolled action. */
export function adjustPool(actor, delta) {
  const p = plan(actor);
  const before = p.poolMod ?? 0;
  p.poolMod = before + delta;
  if (sharedPool(p) < 0 || !fits(p) || lowestPool(p) + p.poolMod < 1) {
    p.poolMod = before;
    return ui.notifications.warn(t("MTA20.Turn.Warn.PoolFloor"));
  }
  rebalance(p);
  refresh(actor);
}

/** Spread the shared pool evenly over the split actions that have not been rolled; leftovers go to the first ones. */
function rebalance(p) {
  const pool = sharedPool(p);
  const split = p.actions.filter(a => !a.extra);
  const locked = split.filter(a => a.rolled).reduce((t, a) => t + a.dice, 0);
  const open = split.filter(a => !a.rolled);
  let left = Math.max(0, pool - locked);
  // One die at a time, round-robin, so the split stays even; no action gets more than its own full pool.
  for (const a of open) a.dice = 0;
  while (left > 0 && open.some(a => a.dice < a.full)) {
    for (const a of open) { if (left > 0 && a.dice < a.full) { a.dice++; left--; } }
  }
  for (const a of p.actions.filter(x => x.extra)) a.dice = a.full;
}

/** Check that every split action still has at least one die. */
function fits(p) {
  const split = p.actions.filter(a => !a.extra);
  const pool = sharedPool(p);
  const locked = split.filter(a => a.rolled).reduce((t, a) => t + a.dice, 0);
  return split.filter(a => !a.rolled).length <= pool - locked;
}

export function toggle(actor) {
  const p = plan(actor);
  if (p.active) { plans.set(key(actor), blank()); }
  else { p.active = true; }
  refresh(actor);
}

/** End the turn: forget every declared action. */
export function clear(actor) {
  plans.set(key(actor), blank());
  refresh(actor);
}

/**
 * Add a declared action.
 * @param {Actor} actor
 * @param {object} a  {label, detail, full, kind, defence, willpower, exec(opts)}
 *   exec({pool, willpower, note}) performs the roll with the allotted dice and returns the roll result (or null).
 * @returns {boolean} whether it was added
 */
export function add(actor, a) {
  const p = plan(actor);
  if (p.desperate) { ui.notifications.warn(t("MTA20.Turn.Warn.Desperate")); return false; }
  // Only one casting roll per turn (M20 p. 535); Time magick grants other actions, not more castings.
  if ((a.kind ?? "") === "magick" && p.actions.some(x => x.kind === "magick")) { ui.notifications.warn(t("MTA20.Turn.Warn.OneCasting")); return false; }
  p.active = true;
  const action = { id: `a${++seq}`, label: a.label, detail: a.detail ?? "", full: Math.max(0, Math.floor(a.full ?? 0)), kind: a.kind ?? "standard",
    defence: a.defence ?? null, extra: false, dice: 0, rolled: false, result: "", exec: a.exec };
  if (action.full <= 0) { ui.notifications.warn(t("MTA20.Turn.Warn.NoDice", { label: a.label })); return false; }
  p.actions.push(action);
  if (!fits(p)) {
    p.actions.pop();
    ui.notifications.warn(t("MTA20.Turn.Warn.NotEnough", { n: sharedPool({ ...p, actions: [...p.actions, action] }) }));
    return false;
  }
  if (a.willpower && !p.willpower && !p.wpUsed) p.willpower = action.id;
  rebalance(p);
  refresh(actor);
  ui.notifications.info(t("MTA20.Turn.Added", { label: action.label }));
  return true;
}

/** Add a defence action (dodge, block, parry, countermagick) without opening a dialog; it rolls when attacked. */
export function addDefence(actor, type) {
  const d = defencesFor(actor)[type];
  if (!d) { ui.notifications.warn(type === "countermagick" ? t("MTA20.Turn.Warn.MagesOnly") : t("MTA20.Turn.Warn.Cant", { name: actor.name, action: DEFENCES[type]?.label.toLowerCase() ?? type })); return false; }
  const R = game.mta20.rolls;
  const a = R.resolveTrait(actor, d.first), b = R.resolveTrait(actor, d.second);
  const pen = actor.system.woundPenalty ?? 0;
  const full = a.value + b.value + (d.first === "arete" || d.wonder || actor.type === "spirit" ? 0 : pen);
  return add(actor, {
    label: d.label, detail: [a.label, b.label].filter(Boolean).join(" + "), full, kind: "defence", defence: type,
    exec: ({ pool, willpower, note, auto = false }) => R.rollTrait(actor, {
      first: d.first, second: d.second, difficulty: d.difficulty, title: d.label, cap: pool, direct: true, auto, ctx: { kind: "defence", defence: type },
      forceWillpower: willpower, noWillpower: plan(actor).wpUsed && !willpower, note, hint: t("MTA20.Turn.DefenceHint")
    })
  });
}

export function remove(actor, id) {
  const p = plan(actor);
  const i = p.actions.findIndex(a => a.id === id);
  if (i < 0 || p.actions[i].rolled) return;
  p.actions.splice(i, 1);
  if (p.willpower === id) p.willpower = null;
  rebalance(p);
  refresh(actor);
}

/** Move one die to or from an action. */
export function step(actor, id, delta) {
  const p = plan(actor);
  const a = p.actions.find(x => x.id === id);
  if (!a || a.rolled || a.extra) return;
  const split = p.actions.filter(x => !x.extra);
  const used = split.reduce((t, x) => t + x.dice, 0);
  if (delta < 0 && a.dice <= 1) return;
  if (delta > 0 && a.dice >= a.full) return ui.notifications.info(t("MTA20.Turn.FullDice", { label: a.label, n: a.full }));
  if (delta > 0 && used >= sharedPool(p)) {
    // Take a die from another unrolled action that can spare one.
    const donor = [...split].reverse().find(x => x !== a && !x.rolled && x.dice > 1);
    if (!donor) return;
    donor.dice--;
  }
  a.dice += delta;
  refresh(actor);
}

/** Mark an action as an extra action from Time magick: out of the split, with its full pool. */
export function setExtra(actor, id, on) {
  const p = plan(actor);
  const a = p.actions.find(x => x.id === id);
  if (!a || a.rolled) return;
  a.extra = !!on;
  if (!fits(p)) { a.extra = !on; ui.notifications.warn(t("MTA20.Turn.Warn.NoDiceLeft")); }
  rebalance(p);
  refresh(actor);
}

export function setWillpower(actor, id) {
  const p = plan(actor);
  if (p.wpUsed) return;
  p.willpower = p.actions.some(a => a.id === id && !a.rolled) ? id : null;
  refresh(actor);
}

/** Roll one declared action with its allotted dice. */
export async function rollOne(actor, id, { against = "", auto = false } = {}) {
  const p = plan(actor);
  const a = p.actions.find(x => x.id === id);
  if (!a || a.rolled) return null;
  const n = p.actions.length, k = p.actions.indexOf(a) + 1;
  const pool = sharedPool(p);
  const note = a.extra ? t("MTA20.Turn.Note.Extra", { k, n, dice: a.dice })
    : p.poolMod ? t("MTA20.Turn.Note.SharedAdjusted", { k, n, dice: a.dice, pool, lowest: lowestPool(p), mod: `${p.poolMod > 0 ? "+" : "−"}${Math.abs(p.poolMod)}` })
    : t("MTA20.Turn.Note.Shared", { k, n, dice: a.dice, pool });
  const noteFull = `${againstNote(against)}${note}`;
  const willpower = p.willpower === a.id && !p.wpUsed;
  const r = await a.exec({ pool: a.dice, willpower, note: noteFull, auto });
  if (!r) return null; // dialog cancelled
  a.rolled = true;
  a.result = r.botch ? t("MTA20.Turn.Result.Botch") : t(r.successes === 1 ? "MTA20.Turn.Result.SuccessOne" : "MTA20.Turn.Result.SuccessOther", { n: r.successes });
  if (willpower || r.willpower) { p.wpUsed = true; p.willpower = null; }
  finish(actor);
  return r;
}

/** Roll every declared action that is not a defence (defences wait for an attack). */
export async function rollAll(actor) {
  const p = plan(actor);
  const todo = p.actions.filter(a => !a.rolled && !a.defence);
  if (!todo.length) return ui.notifications.info(t("MTA20.Turn.NothingLeft"));
  for (const a of todo) await rollOne(actor, a.id);
}

/** Close the tray once everything is rolled, unless a combat is running (then it resets on the actor's next turn). */
function finish(actor) {
  const p = plan(actor);
  const inCombat = !!game.combat?.started && game.combat.combatants.some(c => c.actor?.uuid === actor.uuid);
  if (p.actions.length && p.actions.every(a => a.rolled) && !inCombat) plans.set(key(actor), blank());
  refresh(actor);
}

/* -------------------------------------------- */
/*  Desperate defence                           */
/* -------------------------------------------- */

export function toggleDesperate(actor) {
  const p = plan(actor);
  if (p.desperate) { p.desperate = false; p.dodges = 0; }
  else {
    if (p.actions.some(a => a.rolled && !a.defence)) return ui.notifications.warn(t("MTA20.Turn.Warn.AlreadyActed"));
    p.actions = []; p.willpower = null; p.desperate = true; p.dodges = 0; p.active = true;
  }
  refresh(actor);
}

/** Dice for the next desperate dodge: full pool, then one die fewer for each dodge already made. */
export function desperatePool(actor) {
  const R = game.mta20.rolls;
  const d = defencesFor(actor).dodge;
  const a = R.resolveTrait(actor, d.first), b = R.resolveTrait(actor, d.second);
  return Math.max(0, a.value + b.value + (actor.type === "spirit" ? 0 : (actor.system.woundPenalty ?? 0)) - plan(actor).dodges);
}

export async function desperateDodge(actor, { against = "" } = {}) {
  const p = plan(actor);
  const k = p.dodges;
  const d = defencesFor(actor).dodge;
  const r = await game.mta20.rolls.rollTrait(actor, {
    first: d.first, second: d.second, difficulty: d.difficulty, direct: true, ctx: { kind: "defence", defence: "dodge" },
    title: t("MTA20.Turn.Desperate.Title", { n: k + 1 }), dice: -k, diceLabel: t("MTA20.Turn.Desperate.EarlierDodges"), noWillpower: p.wpUsed,
    note: `${againstNote(against)}${k ? t("MTA20.Turn.Desperate.NoteLess", { n: k }) : t("MTA20.Turn.Desperate.NoteFull")}`,
    hint: t("MTA20.Turn.DefenceHint")
  });
  if (!r) return null;
  p.dodges++;
  if (r.willpower) p.wpUsed = true;
  refresh(actor);
  return r;
}

/* -------------------------------------------- */
/*  Sheet view and turn reset                   */
/* -------------------------------------------- */

/** Data for the sheet's "This turn" tray. */
export function view(actor) {
  const p = plans.get(key(actor));
  if (!p?.active) return { active: false };
  const pool = sharedPool(p);
  const used = p.actions.filter(a => !a.extra).reduce((t, a) => t + a.dice, 0);
  return {
    active: true, desperate: p.desperate, pool, used, lowest: lowestPool(p), poolMod: p.poolMod ?? 0,
    poolModText: p.poolMod ? `${p.poolMod > 0 ? "+" : "−"}${Math.abs(p.poolMod)}` : "", wpUsed: p.wpUsed, willpower: p.willpower,
    nextDodge: p.desperate ? desperatePool(actor) : 0, dodges: p.dodges,
    canDesperate: !p.actions.some(a => a.rolled && !a.defence),
    defences: Object.entries(defencesFor(actor)).map(([k, d]) => ({ key: k, ...d })),
    pending: p.actions.some(a => !a.rolled && !a.defence),
    actions: p.actions.map((a, i) => ({
      id: a.id, n: i + 1, label: a.label, detail: a.detail, full: a.full, dice: a.dice, extra: a.extra, defence: !!a.defence,
      rolled: a.rolled, result: a.result, willpower: p.willpower === a.id,
      canMinus: !a.rolled && !a.extra && a.dice > 1, canPlus: !a.rolled && !a.extra && a.dice < a.full && (used < pool || p.actions.some(x => x !== a && !x.rolled && !x.extra && x.dice > 1))
    }))
  };
}

/** A new turn for a combatant clears that actor's plan. */
export function registerTurnHooks() {
  Hooks.on("updateCombat", (combat, changes) => {
    if (!("turn" in changes) && !("round" in changes)) return;
    const actor = combat.combatant?.actor;
    if (actor && plans.has(key(actor))) clear(actor);
    // A plan made on a client that has since closed would leave its defences published: the GM clears them.
    else if (actor && game.user === game.users.activeGM && actor.flags?.mta20?.defence) actor.update({ "flags.mta20.defence": { reserved: [], desperate: 0 } }, { render: false });
    // Its action went on an abort earlier this round: the turn says so (once).
    if (actor && game.user === game.users.activeGM && abortedThisRound(actor, combat)) {
      const f = actor.getFlag("mta20", "aborted"), here = `${combat.round}:${combat.combatant.id}`;
      if (f.noted !== here) actor.setFlag("mta20", "aborted", { ...f, noted: here }).then(() => ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor }), content: `<p>${t("MTA20.Turn.Abort.TurnUsed", { name: combat.combatant.name })}</p>` })).catch(() => {});
    }
  });
  Hooks.on("deleteCombat", combat => {
    for (const c of combat.combatants) if (c.actor && plans.has(key(c.actor))) clear(c.actor);
    if (game.user === game.users.activeGM) for (const c of combat.combatants) if (c.actor?.getFlag?.("mta20", "aborted")) c.actor.unsetFlag("mta20", "aborted").catch(() => {});
  });
}
