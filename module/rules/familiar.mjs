/**
 * The Familiar/Companion Background (M20 pp. 315-316), kept simple:
 *  - The Feast of Nettles: the Familiar can take Paradox off its mage, up to five points per dot, and clears one point a
 *    week. Past its capacity, everything it holds bursts out as a backlash on mage and Familiar alike (the Burn, p. 551).
 *    The held points are a flag on the Background item ("familiarParadox").
 *  - Feeding: a point of Quintessence (or Tass) per dot each week, or the Familiar leaves.
 *  - Its death: the mage loses the benefits, a point of permanent Willpower and two Quintessence per dot; what the mage
 *    can't pay in Quintessence becomes Paradox.
 * The weekly clearing and feeding happen when time passes (the Chronicle's downtime step, clock.mjs).
 */
import { t } from "../i18n.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));

/** The actor's Familiar/Companion Background item, or null. */
export const familiarOf = actor => actor?.items?.find?.(i => i.type === "background" && /familiar|companion/i.test(i.name) && (Number(i.system?.value) || 0) > 0) ?? null;
/** How much Paradox it can hold: five per dot (M20 p. 315). */
export const familiarCap = item => 5 * (Number(item?.system?.value) || 0);
/** The Paradox it holds now. */
export const familiarHeld = item => Number(item?.getFlag?.("mta20", "familiarParadox") ?? item?.flags?.mta20?.familiarParadox ?? 0) || 0;

/** Taking n points: { held, burst } where burst is everything it held when that goes past its capacity (M20 p. 316). Pure. */
export function absorbPlan(held, cap, n) {
  const after = held + Math.max(0, n);
  return after > cap ? { held: 0, burst: after } : { held: after, burst: 0 };
}
/** A week's clearing and feeding over some weeks: { cleared, feed } (one point a week; dots per week). Pure. */
export function weeklyPlan(held, dots, weeks) {
  return { cleared: Math.min(held, Math.max(0, weeks)), feed: Math.max(0, dots) * Math.max(0, weeks) };
}
/** Its death: { willpower: 1, quintessence, paradox } given the mage's Quintessence (M20 p. 316). Pure. */
export function deathPlan(dots, quint) {
  const owed = 2 * Math.max(0, dots);
  return { willpower: 1, quintessence: Math.min(owed, Math.max(0, quint)), paradox: Math.max(0, owed - Math.max(0, quint)) };
}

const card = (actor, html) => ChatMessage.implementation.create({ speaker: ChatMessage.implementation.getSpeaker({ actor }),
  content: `<div class="mta-card mta-familiar"><h3><i class="fa-solid fa-paw"></i> ${t("MTA20.Familiar.Title")}</h3>${html}<p class="mta-ref"><em>M20 pp. 315-316</em></p></div>`,
  flags: { mta20: { kind: "familiar" } } });

/**
 * The card's "Familiar absorbs" button: n points of the Paradox just gained go to the Familiar instead of the wheel.
 * onWheel: the points were already put on the mage's wheel (automatic Paradox), so they come off it.
 */
export async function familiarAbsorb(actor, n, { onWheel = true } = {}) {
  const fam = familiarOf(actor);
  if (!fam || !(n > 0)) return null;
  if (!actor.isOwner) return ui.notifications.warn(t("MTA20.Familiar.NotOwner", { name: actor.name }));
  if (onWheel && actor.system.wheel) {
    const w = actor.system.wheel;
    await actor.update({ "system.wheel.paradox": Math.max(w.permanent ?? 0, w.paradox - n) });
  }
  const p = absorbPlan(familiarHeld(fam), familiarCap(fam), n);
  await fam.setFlag("mta20", "familiarParadox", p.held);
  if (p.burst) return card(actor, `<p class="mta-paradox">${t("MTA20.Familiar.Burst", { name: esc(fam.name), n: p.burst, cap: familiarCap(fam) })}</p>`);
  return card(actor, `<p>${t("MTA20.Familiar.Absorbed", { name: esc(fam.name), n, held: p.held, cap: familiarCap(fam) })}</p>`);
}

/** The Familiar dies (its item sheet's button): the losses of p. 316, and the Background goes to zero. */
export async function familiarDies(actor, fam = familiarOf(actor)) {
  if (!actor || !fam) return null;
  const dots = Number(fam.system.value) || 0;
  const quint = actor.system.wheel?.quintessence ?? actor.system.quintessence ?? 0;
  const p = deathPlan(dots, quint);
  const upd = { "system.willpower.max": Math.max(1, (actor.system.willpower?.max ?? 1) - p.willpower), "system.willpower.value": Math.min(actor.system.willpower?.value ?? 0, Math.max(1, (actor.system.willpower?.max ?? 1) - p.willpower)) };
  if (actor.system.wheel) upd["system.wheel.quintessence"] = Math.max(0, actor.system.wheel.quintessence - p.quintessence);
  else if (actor.system.quintessence !== undefined) upd["system.quintessence"] = Math.max(0, actor.system.quintessence - p.quintessence);
  await actor.update(upd);
  if (p.paradox) await actor.addParadox?.(p.paradox);
  await fam.update({ "system.value": 0, "flags.mta20.familiarParadox": 0 });
  return card(actor, `<p class="mta-paradox">${t(p.paradox ? "MTA20.Familiar.DiedParadox" : "MTA20.Familiar.Died", { name: esc(actor.name), fam: esc(fam.name), q: p.quintessence, px: p.paradox })}</p>`);
}
