/**
 * Spending experience (M20 p. 336): raising a trait on the sheet pays for it from the character's unspent experience,
 * and a raise the character can't afford is refused. Lowering a trait gives the points back (to undo a slip).
 *   New Ability 3 · Ability current × 2 · Attribute current × 4 · Willpower current × 1 · Arete current × 8
 *   New Sphere 10 · affinity Sphere current × 7 · other Sphere current × 8 · Background current × 3 (if the world allows)
 *   Rotes: the core book gives no price, so the world chooses one (free, the rote's highest Sphere, or its total
 *   Sphere dots).
 * Each character has a switch, "Pay with experience" (flags.mta20.xpSpend). When it hasn't been set, it is on once
 * the character has been awarded any experience, so character creation stays free. Every purchase and refund is added
 * to the experience log. An update that sets experience spent itself (raising Arete after a Seeking) is left alone.
 */
import { MTA } from "../config.mjs";

const S = (k, d) => { try { return game.settings.get("mta20", k); } catch { return d; } };
const xpOf = a => a.system?.experience ?? null;
export const xpLeft = a => { const e = xpOf(a); return e ? (e.total ?? 0) - (e.spent ?? 0) : 0; };

export function registerExperience() {
  game.settings.register("mta20", "xpBackgrounds", {
    name: "Backgrounds can be bought with experience",
    hint: "On: raising a Background costs current rating × 3 (M20 p. 336). Off: only the Storyteller raises Backgrounds, and they cost nothing.",
    scope: "world", config: false, type: Boolean, default: false
  });
  game.settings.register("mta20", "xpRoteCost", {
    name: "Experience cost of a new rote",
    hint: "M20 gives rotes no experience price. Choose what adding a rote to a character who pays with experience costs.",
    scope: "world", config: true, type: String, default: "highest",
    choices: { free: "Free", highest: "Its highest Sphere rank", total: "All its Sphere dots added up" }
  });
}

/** Whether this character pays for raises with experience. */
export function paysXp(actor) {
  if (!actor || !["mage", "mortal", "creature", "sorcerer"].includes(actor.type) || !xpOf(actor)) return false;
  const f = actor.getFlag?.("mta20", "xpSpend");
  return f ?? (xpOf(actor).total ?? 0) > 0;
}

/** Experience for raising a trait one step from `cur`. */
function stepCost(kind, cur, { affinity = false } = {}) {
  switch (kind) {
    case "attribute": return Math.max(1, cur) * 4;
    case "ability": return cur === 0 ? 3 : cur * 2;
    case "sphere": return cur === 0 ? 10 : cur * (affinity ? 7 : 8);
    case "arete": return cur * 8;
    case "willpower": return Math.max(1, cur) * 1;
    case "background": return Math.max(1, cur) * 3;
    default: return 0;
  }
}
/** Experience between two ratings (positive to raise, negative to lower: the same steps given back). */
export function costBetween(kind, from, to, opts) {
  let t = 0;
  for (let c = Math.min(from, to); c < Math.max(from, to); c++) t += stepCost(kind, c, opts);
  return to >= from ? t : -t;
}

const cap = k => k.charAt(0).toUpperCase() + k.slice(1).replace(/([A-Z])/g, " $1");
const label = (actor, kind, key) => kind === "attribute" ? cap(key)
  : kind === "sphere" ? actor.sphereLabel?.(key) ?? MTA.sphereLabels[key]
  : kind === "ability" ? cap(key)
  : kind === "arete" ? (actor.system.technocratic ? "Enlightenment" : "Arete") : kind === "willpower" ? "Willpower" : key;

/** The trait changes in an actor update: [{ kind, key, path, from, to }]. */
function traitChanges(actor, changed) {
  const out = [];
  const get = p => foundry.utils.getProperty(changed, p);
  const s = actor.system;
  for (const k of Object.keys(s.attributes ?? {})) { const v = get(`system.attributes.${k}.value`); if (v !== undefined && v !== s.attributes[k].value) out.push({ kind: "attribute", key: k, path: `system.attributes.${k}.value`, from: s.attributes[k].value, to: v }); }
  for (const k of Object.keys(s.abilities ?? {})) { const v = get(`system.abilities.${k}.value`); if (v !== undefined && v !== s.abilities[k].value) out.push({ kind: "ability", key: k, path: `system.abilities.${k}.value`, from: s.abilities[k].value, to: v }); }
  if (s.spheres) for (const k of MTA.spheres) { const v = get(`system.spheres.${k}.value`); if (v !== undefined && v !== s.spheres[k].value) out.push({ kind: "sphere", key: k, path: `system.spheres.${k}.value`, from: s.spheres[k].value, to: v }); }
  const ar = get("system.arete"); if (ar !== undefined && s.arete !== undefined && ar !== s.arete) out.push({ kind: "arete", key: "arete", path: "system.arete", from: s.arete, to: ar });
  const wp = get("system.willpower.max"); if (wp !== undefined && wp !== s.willpower?.max) out.push({ kind: "willpower", key: "willpower", path: "system.willpower.max", from: s.willpower.max, to: wp });
  return out;
}

const logLine = (lines) => `${new Date().toLocaleDateString()}: ${lines.join("; ")}`;
const addLog = (e, lines) => `${e.log ? `${e.log}\n` : ""}${logLine(lines)}`;

/**
 * Called from the actor's _preUpdate: charge (or refund) raised and lowered traits, or refuse the update.
 * Returns false to refuse.
 */
export function chargeActorUpdate(actor, changed, options) {
  if (options.mtaXp === false || !paysXp(actor)) return true;
  if (foundry.utils.getProperty(changed, "system.experience.spent") !== undefined || foundry.utils.getProperty(changed, "system.experience.total") !== undefined) return true;
  const list = traitChanges(actor, changed);
  if (!list.length) return true;
  const aff = actor.getFlag("mta20", "affinity");
  let net = 0;
  const lines = [];
  for (const c of list) {
    const cost = costBetween(c.kind, c.from, c.to, { affinity: c.kind === "sphere" && c.key === aff });
    net += cost;
    lines.push(`${label(actor, c.kind, c.key)} ${c.from} → ${c.to} (${cost >= 0 ? "−" : "+"}${Math.abs(cost)})`);
  }
  const left = xpLeft(actor);
  if (net > left) {
    ui.notifications.warn(`${actor.name} needs ${net} experience for that (${lines.join(", ")}) but has ${left} unspent.`);
    return false;
  }
  const e = xpOf(actor);
  foundry.utils.setProperty(changed, "system.experience.spent", Math.max(0, (e.spent ?? 0) + net));
  foundry.utils.setProperty(changed, "system.experience.log", addLog(e, lines));
  if (net > 0) ui.notifications.info(`${actor.name} spent ${net} experience: ${lines.join(", ")}. ${left - net} left.`);
  else if (net < 0) ui.notifications.info(`${actor.name} got ${-net} experience back: ${lines.join(", ")}.`);
  return true;
}

/** Experience for adding an item to a character (rotes; new Ability and Background items). */
export function itemCost(actor, data) {
  if (!paysXp(actor)) return 0;
  const sys = data.system ?? {};
  if (data.type === "rote") {
    const mode = S("xpRoteCost", "highest");
    const lv = MTA.spheres.map(k => Number(sys.spheres?.[k] ?? 0));
    return mode === "free" ? 0 : mode === "total" ? lv.reduce((a, b) => a + b, 0) : Math.max(0, ...lv);
  }
  if (data.type === "ability") return costBetween("ability", 0, Number(sys.value ?? 0));
  if (data.type === "background") return S("xpBackgrounds", true) ? costBetween("background", 0, Number(sys.value ?? 0)) : 0;
  return 0;
}

/** Experience for changing an item's rating (Ability and Background items). */
export function itemUpdateCost(item, changed) {
  const actor = item.parent;
  if (!actor || !paysXp(actor) || !["ability", "background"].includes(item.type)) return 0;
  const v = foundry.utils.getProperty(changed, "system.value");
  if (v === undefined || v === item.system.value) return 0;
  if (item.type === "background" && !S("xpBackgrounds", true)) return 0;
  return costBetween(item.type, item.system.value ?? 0, v);
}

/** Pay for an item change after it happened (on the client that made it); one at a time per character. */
const queues = new Map();
export function payForItem(actor, cost, what) {
  if (!cost) return;
  const next = (queues.get(actor.id) ?? Promise.resolve()).then(() => pay(actor, cost, what)).catch(err => console.error("mta20 | experience", err));
  queues.set(actor.id, next);
  return next;
}
async function pay(actor, cost, what) {
  const e = xpOf(actor);
  await actor.update({ "system.experience.spent": Math.max(0, (e.spent ?? 0) + cost), "system.experience.log": addLog(e, [`${what} (${cost >= 0 ? "−" : "+"}${Math.abs(cost)})`]) });
  ui.notifications.info(cost > 0 ? `${actor.name} spent ${cost} experience on ${what}. ${xpLeft(actor)} left.` : `${actor.name} got ${-cost} experience back: ${what}.`);
}

/** Refuse an item change the character can't afford. Returns false to refuse. */
export function canAfford(actor, cost, what) {
  if (cost <= 0 || cost <= xpLeft(actor)) return true;
  ui.notifications.warn(`${actor.name} needs ${cost} experience for ${what} but has ${xpLeft(actor)} unspent.`);
  return false;
}
