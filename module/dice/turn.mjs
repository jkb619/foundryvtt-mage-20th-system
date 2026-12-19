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
 * next turn in a running combat, or when the player clears them.
 */

const plans = new Map();
let seq = 0;

/** Defence presets: trait keys and a default difficulty for the roll dialog. */
export const DEFENCES = {
  dodge: { label: "Dodge", first: "attribute.dexterity", second: "ability.athletics", difficulty: 6, icon: "fa-solid fa-person-running" },
  block: { label: "Block", first: "attribute.dexterity", second: "ability.brawl", difficulty: 6, icon: "fa-solid fa-hand" },
  parry: { label: "Parry", first: "attribute.dexterity", second: "ability.melee", difficulty: 6, icon: "fa-solid fa-khanda" },
  countermagick: { label: "Countermagick", first: "arete", second: "", difficulty: 8, icon: "fa-solid fa-shield-halved", mageOnly: true }
};

/** Spirits dodge with Willpower (M20 p. 445, combat summary) and have no block or parry. */
const SPIRIT_DODGE = { label: "Dodge", first: "willpower", second: "", difficulty: 6, icon: "fa-solid fa-person-running" };
export function defencesFor(actor) {
  if (actor.type === "spirit") return { dodge: SPIRIT_DODGE };
  return Object.fromEntries(Object.entries(DEFENCES).filter(([, d]) => !d.mageOnly || actor.type === "mage"));
}

function blank() {
  return { active: false, desperate: false, dodges: 0, wpUsed: false, actions: [], willpower: null };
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
  const sheets = new Set([actor.sheet, ...Object.values(actor.apps ?? {})].filter(Boolean));
  for (const s of sheets) if (s.rendered) s.render({ parts: ["header", "turn"] });
}

/** The dice shared by the split actions: the lowest full pool among them (Time extra actions excluded). */
function sharedPool(p) {
  const split = p.actions.filter(a => !a.extra);
  return split.length ? Math.max(0, Math.min(...split.map(a => a.full))) : 0;
}

/** Spread the shared pool evenly over the split actions that have not been rolled; leftovers go to the first ones. */
function rebalance(p) {
  const pool = sharedPool(p);
  const split = p.actions.filter(a => !a.extra);
  const locked = split.filter(a => a.rolled).reduce((t, a) => t + a.dice, 0);
  const open = split.filter(a => !a.rolled);
  const left = Math.max(0, pool - locked);
  const base = open.length ? Math.floor(left / open.length) : 0;
  let extra = open.length ? left % open.length : 0;
  for (const a of open) { a.dice = base + (extra > 0 ? 1 : 0); if (extra > 0) extra--; }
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
  if (p.desperate) { ui.notifications.warn("Desperate defence: a character who takes it can do nothing else this turn (M20 p. 411)."); return false; }
  p.active = true;
  const action = { id: `a${++seq}`, label: a.label, detail: a.detail ?? "", full: Math.max(0, Math.floor(a.full ?? 0)), kind: a.kind ?? "standard",
    defence: a.defence ?? null, extra: false, dice: 0, rolled: false, result: "", exec: a.exec };
  if (action.full <= 0) { ui.notifications.warn(`${a.label} has no dice to roll.`); return false; }
  p.actions.push(action);
  if (!fits(p)) {
    p.actions.pop();
    ui.notifications.warn(`Not enough dice for another action: the shared pool is ${sharedPool({ actions: [...p.actions, action] })} and each action needs at least one die. Tick "Extra action (Time)" on an action gained from Time magick, or remove one.`);
    return false;
  }
  if (a.willpower && !p.willpower && !p.wpUsed) p.willpower = action.id;
  rebalance(p);
  refresh(actor);
  ui.notifications.info(`Added to this turn: ${action.label}.`);
  return true;
}

/** Add a defence action (dodge, block, parry, countermagick) without opening a dialog; it rolls when attacked. */
export function addDefence(actor, type) {
  const d = defencesFor(actor)[type];
  if (!d) { ui.notifications.warn(type === "countermagick" ? "Only mages can use countermagick." : `${actor.name} can't ${type}.`); return false; }
  const R = game.mta20.rolls;
  const a = R.resolveTrait(actor, d.first), b = R.resolveTrait(actor, d.second);
  const pen = actor.system.woundPenalty ?? 0;
  const full = a.value + b.value + (d.first === "arete" || actor.type === "spirit" ? 0 : pen);
  return add(actor, {
    label: d.label, detail: [a.label, b.label].filter(Boolean).join(" + "), full, kind: "defence", defence: type,
    exec: ({ pool, willpower, note }) => R.rollTrait(actor, {
      first: d.first, second: d.second, difficulty: d.difficulty, title: d.label, cap: pool, direct: true,
      forceWillpower: willpower, noWillpower: plan(actor).wpUsed && !willpower, note, hint: "Each success removes one of the attacker's successes (M20 p. 411)."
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
  if (delta > 0 && used >= sharedPool(p)) {
    // Take a die from another unrolled action that can spare one.
    const donor = [...split].reverse().find(x => x !== a && !x.rolled && x.dice > 1);
    if (!donor) return;
    donor.dice--;
  }
  if (delta < 0 && a.dice <= 1) return;
  a.dice += delta;
  refresh(actor);
}

/** Mark an action as an extra action from Time magick: out of the split, with its full pool. */
export function setExtra(actor, id, on) {
  const p = plan(actor);
  const a = p.actions.find(x => x.id === id);
  if (!a || a.rolled) return;
  a.extra = !!on;
  if (!fits(p)) { a.extra = !on; ui.notifications.warn("That would leave an action without dice."); }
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
export async function rollOne(actor, id) {
  const p = plan(actor);
  const a = p.actions.find(x => x.id === id);
  if (!a || a.rolled) return null;
  const n = p.actions.length, k = p.actions.indexOf(a) + 1;
  const pool = sharedPool(p);
  const note = a.extra ? `Multiple actions: ${k} of ${n} · extra action (Time), full ${a.dice} dice`
    : `Multiple actions: ${k} of ${n} · ${a.dice} of ${pool} shared dice`;
  const willpower = p.willpower === a.id && !p.wpUsed;
  const r = await a.exec({ pool: a.dice, willpower, note });
  if (!r) return null; // dialog cancelled
  a.rolled = true;
  a.result = r.botch ? "botch" : `${r.successes} success${r.successes === 1 ? "" : "es"}`;
  if (willpower || r.willpower) { p.wpUsed = true; p.willpower = null; }
  finish(actor);
  return r;
}

/** Roll every declared action that is not a defence (defences wait for an attack). */
export async function rollAll(actor) {
  const p = plan(actor);
  const todo = p.actions.filter(a => !a.rolled && !a.defence);
  if (!todo.length) return ui.notifications.info("Nothing left to roll now. Defences roll when an attack comes in.");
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
    if (p.actions.some(a => a.rolled && !a.defence)) return ui.notifications.warn("This character already acted this turn, so a desperate defence is no longer possible.");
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

export async function desperateDodge(actor) {
  const p = plan(actor);
  const k = p.dodges;
  const d = defencesFor(actor).dodge;
  const r = await game.mta20.rolls.rollTrait(actor, {
    first: d.first, second: d.second, difficulty: d.difficulty, direct: true,
    title: `Desperate defence: dodge ${k + 1}`, dice: -k, diceLabel: "earlier dodges", noWillpower: p.wpUsed,
    note: k ? `desperate defence: −${k} for earlier dodges this turn` : "desperate defence: full pool",
    hint: "Each success removes one of the attacker's successes (M20 p. 411)."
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
    active: true, desperate: p.desperate, pool, used, wpUsed: p.wpUsed, willpower: p.willpower,
    nextDodge: p.desperate ? desperatePool(actor) : 0, dodges: p.dodges,
    canDesperate: !p.actions.some(a => a.rolled && !a.defence),
    defences: Object.entries(defencesFor(actor)).map(([k, d]) => ({ key: k, ...d })),
    pending: p.actions.some(a => !a.rolled && !a.defence),
    actions: p.actions.map((a, i) => ({
      id: a.id, n: i + 1, label: a.label, detail: a.detail, full: a.full, dice: a.dice, extra: a.extra, defence: !!a.defence,
      rolled: a.rolled, result: a.result, willpower: p.willpower === a.id,
      canMinus: !a.rolled && !a.extra && a.dice > 1, canPlus: !a.rolled && !a.extra && (used < pool || p.actions.some(x => x !== a && !x.rolled && !x.extra && x.dice > 1))
    }))
  };
}

/** A new turn for a combatant clears that actor's plan. */
export function registerTurnHooks() {
  Hooks.on("updateCombat", (combat, changes) => {
    if (!("turn" in changes) && !("round" in changes)) return;
    const actor = combat.combatant?.actor;
    if (actor && plans.has(key(actor))) clear(actor);
  });
  Hooks.on("deleteCombat", combat => {
    for (const c of combat.combatants) if (c.actor && plans.has(key(c.actor))) clear(c.actor);
  });
}
