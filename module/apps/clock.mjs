/**
 * The chronicle's clock: in-game time on Foundry's own world clock (game.time.worldTime, in seconds), read as a real
 * calendar date from a start date the Storyteller sets (Modern: the day it's first used; Victorian: 1 October 1888).
 *
 *  - The Chronicle window shows the date and time, with +1 hour, +1 day, +1 week, Advance… (any amount) and Set date….
 *    Combat moves it too: an M20 turn is 3 seconds. /time shows it to anyone; the Storyteller can type /time +3d.
 *  - Adventures, session recaps, the chronicle's timeline and chat messages are dated in-game.
 *  - Schemes can have a pace (a stage every so many days, unless foiled), and consequences a date. When time passes
 *    (any way), what came due in between is shown to the Storyteller to approve: schemes advancing, consequences
 *    landing; optionally Word on the street. Nothing changes until it's approved.
 *  - Ages: a character's birth date (or an age typed in, turned into one), the age from the clock, "doesn't age";
 *    birthdays show up when time passes.
 *  - Downtime recovery (world setting, off by default), by the M20 rules, for player characters, also in "While time
 *    passed": healing on the Healing Damage chart (p. 406; times add up, the worst level first; medical care needed for
 *    bashing at Wounded or worse and lethal or aggravated at Injured or worse, p. 408); a point of Willpower a day for a
 *    good night's sleep (p. 331); Paradox under 5 fading a point a week if the mage does nothing overtly magickal
 *    (p. 549; permanent Paradox stays); a Node's Quintessence each week (p. 320: the Storyteller sets the rate, 2 per
 *    dot suggested, half as free Quintessence, half as Tass).
 */
import { t as tr } from "../i18n.mjs";

const { DialogV2 } = foundry.applications.api;
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const S = k => { try { return game.settings.get("mta20", k); } catch { return null; } };
export const DAY = 86400;

/* ---------------- the date ---------------- */

function defaultStart() {
  if (S("era") === "victorian") return "1888-10-01T20:00";
  const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}T20:00`;
}
/** The start date (world time 0), as UTC milliseconds. */
const epoch = () => Date.parse(`${S("chronicleStart") || defaultStart()}:00Z`);
/** The in-game date of a world time (default: now), as a Date read in UTC. */
export const dateAt = (t = game.time?.worldTime ?? 0) => new Date(epoch() + t * 1000);
/** World time of an in-game date (Date or "YYYY-MM-DDTHH:MM"). */
export const timeOf = d => Math.round(((d instanceof Date ? d.getTime() : Date.parse(`${String(d).slice(0, 16)}:00Z`)) - epoch()) / 1000);
/** "Wed 23 Dec 2026, 20:00". */
export function fmt(t = game.time?.worldTime ?? 0, { time = true } = {}) {
  const d = typeof t === "number" ? dateAt(t) : t;
  return d.toLocaleString(game.i18n?.lang || "en", { timeZone: "UTC", weekday: time ? "short" : undefined, day: "numeric", month: "short", year: "numeric", ...(time ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}) });
}
export const fmtDay = t => fmt(t, { time: false });
/** For an <input type=datetime-local>. */
export const isoAt = (t = game.time?.worldTime ?? 0) => dateAt(t).toISOString().slice(0, 16);

/** "+3d", "2 weeks", "-1h", "90m" → seconds. */
export function parseSpan(text) {
  const m = String(text ?? "").trim().toLowerCase().match(/^([+-]?\s*\d+(?:\.\d+)?)\s*(m|min|mins|minutes?|h|hrs?|hours?|d|days?|w|wks?|weeks?|mo|months?|y|yrs?|years?)?$/);
  if (!m) return null;
  const n = Number(m[1].replace(/\s/g, "")), u = m[2] ?? "d";
  const unit = /^m(in|ins|inute|inutes)?$/.test(u) ? 60 : /^h/.test(u) ? 3600 : /^d/.test(u) ? DAY : /^w/.test(u) ? 7 * DAY : /^mo/.test(u) ? 30 * DAY : /^y/.test(u) ? 365 * DAY : DAY;
  return Math.round(n * unit);
}

export async function advance(seconds) {
  if (!game.user.isGM) return ui.notifications.warn(tr("MTA20.Clock.Warn.GMOnly"));
  if (!seconds) return;
  await game.time.advance(seconds);
}
export async function setDate(d) {
  if (!game.user.isGM) return;
  await game.time.set(Math.max(0, timeOf(d)));
}

/* ---------------- time travel: the trip and personal time ---------------- */

/**
 * Foundry has one world clock, so it follows the travellers: while a trip is on, home time is held at the moment they
 * left (schemes and dated consequences back home don't move), and the clock reads the time they're in. Coming home,
 * the Storyteller chooses when they arrive; what came due at home in between is then reviewed as usual.
 * Each character keeps a personal time shift (flags.mta20.timeShift, seconds) so ages follow the time they lived.
 */
export const tripNow = () => { const t = S("timeTrip"); return t?.travellers?.length ? t : null; };
export const isTraveller = (actor, trip = tripNow()) => !!trip && trip.travellers.includes(actor?.uuid);
/** The time a character has lived to, on the home calendar (world time). */
export function personalTime(actor, t = game.time?.worldTime ?? 0) {
  const shift = Number(actor?.getFlag?.("mta20", "timeShift")) || 0, trip = tripNow();
  if (!trip) return t + shift;
  return (isTraveller(actor, trip) ? trip.home + (t - trip.dest) : trip.home) + shift;
}
/** The next time jump is the trip's own: skip it, or review it from home time (and leave some actors' recovery out). */
let override = null;
export function holdNextJump(o) { override = o; }

/* ---------------- ages ---------------- */

/** Whole years between two Dates (UTC). */
function yearsBetween(a, b) {
  let y = b.getUTCFullYear() - a.getUTCFullYear();
  if (b.getUTCMonth() < a.getUTCMonth() || (b.getUTCMonth() === a.getUTCMonth() && b.getUTCDate() < a.getUTCDate())) y--;
  return y;
}
const bornDate = actor => { const b = actor?.system?.identity?.born; return b ? new Date(`${String(b).slice(0, 10)}T00:00:00Z`) : null; };
/** A character's age now (or at a world time): null without a birth date; fixed if they don't age. */
export function ageOf(actor, t = game.time?.worldTime ?? 0) {
  const id = actor?.system?.identity; if (!id) return null;
  if (id.ageless && id.ageFixed > 0) return id.ageFixed;
  const b = bornDate(actor); if (!b) return null;
  return Math.max(0, yearsBetween(b, dateAt(personalTime(actor, t))));
}
/** The birth date for an age typed in: that many years before the story's date (same day). */
export function bornForAge(age, t = game.time?.worldTime ?? 0) {
  const d = dateAt(t); return `${String(d.getUTCFullYear() - Math.max(0, Math.round(age))).padStart(4, "0")}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}
/** Player characters whose birthday came between two world times: { actor, age }. */
export function birthdaysBetween(from, to) {
  if (to <= from) return [];
  return game.actors.filter(a => a.hasPlayerOwner && bornDate(a) && !a.system.identity.ageless).map(a => ({ actor: a, was: ageOf(a, from), now: ageOf(a, to) }))
    .filter(x => x.now > x.was).map(x => ({ actor: x.actor, age: x.now }));
}

/* ---------------- downtime recovery (M20) ---------------- */

const HOUR = 3600;
/** Healing Damage chart (M20 p. 406), seconds per health level. */
const HEAL = {
  bashing: { bruised: HOUR, hurt: HOUR, injured: HOUR, wounded: HOUR, mauled: 3 * HOUR, crippled: 6 * HOUR, incapacitated: 12 * HOUR },
  lethal: { bruised: DAY, hurt: 3 * DAY, injured: 7 * DAY, wounded: 30 * DAY, mauled: 60 * DAY, crippled: 90 * DAY, incapacitated: 150 * DAY }
};
/** Levels that heal only with medical care (Medicine 2+) or Life magick (M20 p. 408). */
const NEEDS_CARE = { bashing: new Set(["wounded", "mauled", "crippled", "incapacitated"]), lethal: new Set(["injured", "wounded", "mauled", "crippled", "incapacitated"]) };
export const recoveryOn = () => !!S("downtimeRecovery");

/**
 * What an actor recovers over some seconds of downtime. Pure: reads the actor.
 * @returns {{ heal: {bashing, lethal, aggravated}, progress: number, blocked: string|null, wp: number, paradox: number, quint: number, tass: number }}
 */
export function downtimeFor(actor, seconds, { care = true } = {}) {
  const sys = actor.system, h = sys.health ?? {};
  const out = { heal: { bashing: 0, lethal: 0, aggravated: 0 }, progress: 0, blocked: null, wp: 0, paradox: 0, quint: 0, tass: 0, famCleared: 0, famFeed: 0, famUnfed: false };
  if (!(seconds > 0)) return out;
  // Healing: the worst (lowest) level first, each taking its own time; time part-way through a level carries over.
  const keys = (h.levels ?? []).map(l => /^extra/.test(l.key) ? "bruised" : l.key);
  let a = h.aggravated ?? 0, l = h.lethal ?? 0, b = h.bashing ?? 0;
  let left = seconds + (actor.getFlag?.("mta20", "healProgress") ?? 0);
  while (a + l + b > 0) {
    const i = Math.min(a + l + b, keys.length) - 1, key = keys[i] ?? "incapacitated";
    const type = b > 0 ? "bashing" : l > 0 ? "lethal" : "aggravated", table = type === "bashing" ? "bashing" : "lethal";
    if (!care && NEEDS_CARE[table].has(key)) { out.blocked = tr("MTA20.Clock.Downtime.NeedsCare", { type: tr(`MTA20.Clock.Damage.${type}`), level: tr(`MTA20.Clock.Level.${key}`) }); left = 0; break; }
    const need = HEAL[table][key] ?? HEAL[table].incapacitated;
    if (left < need) break;
    left -= need; out.heal[type]++;
    if (type === "bashing") b--; else if (type === "lethal") l--; else a--;
  }
  out.progress = a + l + b > 0 ? left : 0;
  const days = Math.floor(seconds / DAY), weeks = Math.floor(seconds / (7 * DAY));
  // Willpower: a point for each night's sleep.
  if (sys.willpower) out.wp = Math.max(0, Math.min(days, (sys.willpower.max ?? 0) - (sys.willpower.value ?? 0)));
  // A Paradox pool under 5 fades a point a week (M20 p. 549). The pool counts permanent points too; those never fade.
  const w = sys.wheel;
  if (w) {
    const fading = (w.paradox ?? 0) - (w.permanent ?? 0);
    if (fading > 0 && (w.paradox ?? 0) < 5) out.paradox = Math.min(fading, weeks);
    // A Node's Quintessence each week: half free (onto the wheel), half as Tass. The free half fills the wheel only up to
    // the Avatar rating, the most personal Quintessence a mage can store (M20 p. 332), and never into the Paradox points
    // (p. 331: Quintessence stops when it reaches them). Quintessence already above the Avatar rating stays.
    const node = actor.items?.filter(it => it.type === "background" && /\bnode\b/i.test(it.name)).reduce((n, it) => n + (Number(it.system?.value) || 0), 0) ?? 0;
    if (node > 0 && weeks > 0) {
      const total = Math.round((Number(S("nodeQuintessence")) || 2) * node * weeks);
      out.quint = Math.min(quintRoom(actor, out.paradox), Math.ceil(total / 2)); out.tass = Math.floor(total / 2);
    }
  }
  // The Familiar (M20 pp. 315-316): a point of its held Paradox clears each week; it eats a Quintessence per dot each week.
  const fam = actor.items?.find?.(i => i.type === "background" && /familiar|companion/i.test(i.name) && (Number(i.system?.value) || 0) > 0);
  if (fam && weeks > 0) {
    const held = Number(fam.flags?.mta20?.familiarParadox ?? 0) || 0, dots = Number(fam.system.value) || 0;
    out.famCleared = Math.min(held, weeks); out.famFeed = dots * weeks;
    const have = (sys.wheel?.quintessence ?? sys.quintessence ?? 0) + out.quint;
    out.famUnfed = have < out.famFeed;
  }
  return out;
}
/** The Avatar (or Genius) Background rating: the most personal Quintessence a mage can store (M20 p. 332). */
export const avatarRating = actor => actor?.items?.find?.(i => i.type === "background" && /^avatar|^genius/i.test(i.name))?.system?.value ?? 0;
/**
 * Room for Quintessence absorbed at a Node: up to the Avatar rating, and short of the Paradox on the shared 20-box wheel
 * (M20 pp. 331-332). faded: Paradox points fading in the same downtime, which free their boxes.
 */
export function quintRoom(actor, faded = 0) {
  const w = actor?.system?.wheel ?? {}, q = w.quintessence ?? 0;
  const wheelRoom = 20 - q - Math.max(0, (w.paradox ?? 0) - faded);
  return Math.max(0, Math.min(wheelRoom, avatarRating(actor) - q));
}
/** What it means, in words. */
export function downtimeText(r) {
  const heal = Object.entries(r.heal).filter(([, n]) => n).map(([k, n]) => tr("MTA20.Clock.Downtime.HealPart", { n, type: tr(`MTA20.Clock.Damage.${k}`) })).join(", ");
  return [heal ? tr("MTA20.Clock.Downtime.Heals", { list: heal }) : "", r.blocked ? `(${r.blocked})` : "", r.wp ? tr("MTA20.Clock.Downtime.Willpower", { n: r.wp }) : "", r.paradox ? tr("MTA20.Clock.Downtime.Paradox", { n: r.paradox }) : "",
    r.quint ? tr("MTA20.Clock.Downtime.Quintessence", { n: r.quint }) : "", r.tass ? tr("MTA20.Clock.Downtime.Tass", { n: r.tass }) : "",
    r.famCleared ? tr("MTA20.Clock.Downtime.FamiliarClears", { n: r.famCleared }) : "",
    r.famFeed ? tr(r.famUnfed ? "MTA20.Clock.Downtime.FamiliarUnfed" : "MTA20.Clock.Downtime.FamiliarFed", { n: r.famFeed }) : ""].filter(Boolean).join("; ");
}
const hasAny = r => Object.values(r.heal).some(Boolean) || r.wp || r.paradox || r.quint || r.tass || r.blocked || r.famCleared || r.famFeed;
/** Apply one character's recovery. */
export async function applyDowntime(actor, r, { health = true, wp = true, paradox = true, quint = true } = {}) {
  const sys = actor.system, upd = {};
  if (health) {
    upd["system.health.bashing"] = Math.max(0, sys.health.bashing - r.heal.bashing);
    upd["system.health.lethal"] = Math.max(0, sys.health.lethal - r.heal.lethal);
    upd["system.health.aggravated"] = Math.max(0, sys.health.aggravated - r.heal.aggravated);
    upd["flags.mta20.healProgress"] = r.progress;
  }
  if (wp && r.wp) upd["system.willpower.value"] = Math.min(sys.willpower.max, sys.willpower.value + r.wp);
  if (paradox && r.paradox) upd["system.wheel.paradox"] = Math.max(sys.wheel.permanent ?? 0, sys.wheel.paradox - r.paradox);
  // Paradox fading is applied first, so its boxes are free; the Avatar rating is still the most it holds (M20 p. 332).
  if (quint && r.quint) upd["system.wheel.quintessence"] = sys.wheel.quintessence + Math.min(r.quint, quintRoom(actor, paradox ? r.paradox : 0));
  // The Familiar's week: its held Paradox clears, and it eats (what the mage has, if not enough: it leaves, the card says so).
  if (paradox && (r.famCleared || r.famFeed)) {
    const fam = actor.items.find(i => i.type === "background" && /familiar|companion/i.test(i.name) && (Number(i.system?.value) || 0) > 0);
    if (fam && r.famCleared) await fam.setFlag("mta20", "familiarParadox", Math.max(0, (Number(fam.flags?.mta20?.familiarParadox) || 0) - r.famCleared));
    if (fam && r.famFeed) {
      const key = sys.wheel ? "system.wheel.quintessence" : "system.quintessence";
      const now = upd[key] ?? (sys.wheel ? sys.wheel.quintessence : sys.quintessence ?? 0);
      upd[key] = Math.max(0, now - r.famFeed);
    }
  }
  if (Object.keys(upd).length) await actor.update(upd);
}

/* ---------------- what came due ---------------- */

/**
 * What came due between two world times: scheme stages (every N days, from their next date) and dated consequences.
 * Pure: reads the chronicle passed in.
 */
export function dueBetween(c, from, to) {
  if (to <= from) return { schemes: [], consequences: [] };
  const schemes = [];
  for (const s of c.schemes ?? []) {
    if (s.status !== "active" || !(s.every > 0) || s.next == null) continue;
    let steps = 0, next = s.next;
    // Each pace date reached is a stage (up to the endgame); overdue ones count too.
    while (next <= to && s.stage + steps < s.stages.length - 1 && steps < 50) { steps++; next += s.every * DAY; }
    if (steps) schemes.push({ id: s.id, name: s.name, steps, from: s.stage, to: Math.min(s.stages.length - 1, s.stage + steps), next, stage: s.stages[Math.min(s.stages.length - 1, s.stage + steps)] });
  }
  const consequences = (c.consequences ?? []).filter(x => x.status === "pending" && x.when === "date" && x.due != null && x.due <= to).map(x => ({ id: x.id, effect: x.effect, due: x.due }));
  return { schemes, consequences };
}

/** Show what came due; apply what's approved. Returns true when the chronicle changed. */
export async function reviewDue(due, from, to, { downtime = [], birthdays = [] } = {}) {
  const C = await import("./chronicle.mjs");
  const c = C.chronicle();
  const box = (n, on = true) => `<input type="checkbox" name="${n}" ${on ? "checked" : ""}>`;
  const sch = due.schemes.map((s, i) => `<tr><td>${box(`s${i}`)}</td><td><b>${esc(s.name)}</b></td><td>${tr(s.steps > 1 ? "MTA20.Clock.Review.AdvancesMany" : "MTA20.Clock.Review.AdvancesOne", { n: s.steps, to: s.to + 1, stage: esc(s.stage) })}</td></tr>`).join("");
  const con = due.consequences.map((x, i) => `<tr><td><select name="c${i}"><option value="landed">${tr("MTA20.Clock.Review.LandsNow")}</option><option value="keep">${tr("MTA20.Clock.Review.NotYet")}</option><option value="dropped">${tr("MTA20.Clock.Review.DropIt")}</option></select></td><td colspan="2">${esc(x.effect)} <small>${tr("MTA20.Clock.Review.Due", { date: esc(fmtDay(x.due)) })}</small></td></tr>`).join("");
  const ai = (await import("../ai/providers.mjs")).aiReady();
  const nothing = tr("MTA20.Clock.Review.Nothing");
  // The AI Game Master playing unattended: the boxes' defaults (schemes advance, consequences land, recovery with care,
  // no rumours), and a note to the Storyteller of what was applied.
  const U = await import("./unattended.mjs");
  const a = U.aiGmUnattended() ? await (async () => {
    const d = { schemes: due.schemes.map(s => ({ ...s, apply: true })), consequences: due.consequences.map(x => ({ ...x, set: "landed" })), rumours: false, downtime: downtime.map(x => ({ ...x, apply: true, care: true })) };
    const parts = [...due.schemes.map(s => tr("MTA20.Clock.Review.AutoScheme", { name: s.name, stage: s.stage })), ...due.consequences.map(x => tr("MTA20.Clock.Review.AutoLanded", { effect: x.effect })),
      ...downtime.map(x => tr("MTA20.Clock.Review.AutoRecovery", { name: x.actor.name, what: downtimeText(x.care) || nothing })),
      ...birthdays.map(b => tr("MTA20.Clock.Review.Turns", { name: b.actor.name, age: b.age }))];
    await U.tellStoryteller(`${esc(tr("MTA20.Clock.Review.Auto", { from: fmt(from), to: fmt(to) }))}<br>${parts.map(esc).join("<br>")}`);
    return d;
  })() : await DialogV2.prompt({
    window: { title: "MTA20.Clock.Review.Title", icon: "fa-solid fa-hourglass-half", resizable: true }, classes: ["mta20", "mta-dialog", "mta-chronicle-review"], position: { width: 720 },
    content: `<p><b>${esc(fmt(from))}</b> → <b>${esc(fmt(to))}</b>.${sch || con ? ` ${tr("MTA20.Clock.Review.Between")}` : ""}${sch ? ` ${tr("MTA20.Clock.Review.Untick")}` : ""}</p>
      ${sch ? `<h4 class="mta-subhead">${tr("MTA20.Clock.Review.Schemes")}</h4><table class="mta-outcome-cast">${sch}</table>` : ""}
      ${con ? `<h4 class="mta-subhead">${tr("MTA20.Clock.Review.ConsequencesDue")}</h4><table class="mta-outcome-cast">${con}</table>` : ""}
      ${downtime.length ? `<h4 class="mta-subhead">${tr("MTA20.Clock.Review.Downtime")}</h4><table class="mta-outcome-cast mta-downtime">${downtime.map((d, i) => `<tr><td>${box(`d${i}`)}</td><td><b>${esc(d.actor.name)}</b></td>
        <td><span data-care-on>${esc(downtimeText(d.care) || nothing)}</span><span data-care-off hidden>${esc(downtimeText(d.alone) || nothing)}</span>
        <br><label class="mta-check"><input type="checkbox" name="care${i}" checked data-care="${i}"> ${tr("MTA20.Clock.Review.Care")}</label></td></tr>`).join("")}</table>` : ""}
      ${birthdays.length ? `<p><i class="fa-solid fa-cake-candles"></i> ${tr("MTA20.Clock.Review.Birthdays", { list: birthdays.map(b => tr("MTA20.Clock.Review.Turns", { name: esc(b.actor.name), age: b.age })).join("; ") })}</p>` : ""}
      ${ai ? `<label class="mta-check"><input type="checkbox" name="rumours"> ${tr("MTA20.Clock.Review.Rumours")}</label>` : ""}`,
    ok: { label: "MTA20.Common.Apply", icon: "fa-solid fa-check", callback: (ev, btn) => {
      const f = btn.form.elements;
      return { schemes: due.schemes.map((s, i) => ({ ...s, apply: !!f[`s${i}`]?.checked })), consequences: due.consequences.map((x, i) => ({ ...x, set: f[`c${i}`]?.value ?? "keep" })), rumours: !!f.rumours?.checked,
        downtime: downtime.map((d, i) => ({ ...d, apply: !!f[`d${i}`]?.checked, care: !!f[`care${i}`]?.checked })) };
    } }, rejectClose: false,
    render: (ev, dlg) => dlg.element.querySelectorAll("[data-care]").forEach(cb => cb.addEventListener("change", () => {
      const row = cb.closest("td"); row.querySelector("[data-care-on]").hidden = !cb.checked; row.querySelector("[data-care-off]").hidden = cb.checked;
    }))
  });
  if (!a) {
    // Closed without deciding: the schemes' next dates still move on, so the same stages don't ask again.
    for (const s of due.schemes) { const x = c.schemes.find(y => y.id === s.id); if (x) x.next = s.next; }
    await C.saveChronicle(c); return false;
  }
  for (const s of a.schemes) {
    const x = c.schemes.find(y => y.id === s.id); if (!x) continue;
    x.next = s.next;
    if (s.apply) {
      x.stage = s.to; (x.log ??= []).push(`${fmtDay(to)}: advanced with time`);
      if (x.stage >= x.stages.length - 1) x.status = "done";
    }
  }
  for (const k of a.consequences) {
    const x = c.consequences.find(y => y.id === k.id); if (!x || k.set === "keep") continue;
    x.status = k.set; if (k.set === "landed") x.landedIn = fmtDay(to);
  }
  await C.saveChronicle(c);
  // Recovery as the box said: with rest and medical care, or without.
  for (const d of a.downtime ?? []) if (d.apply) await applyDowntime(d.actor, downtimeFor(d.actor, to - from, { care: d.care }));
  if (a.rumours) { try { await C.rumoursWithReview(); } catch (err) { ui.notifications.warn(tr("MTA20.Rumours.NoRumours", { error: err.message })); } }
  return true;
}

let lastSeen = null, pending = null, timer = null;
/** Time moved: gather what came due (several small moves, like combat rounds, count as one) and ask. */
function onTime(worldTime, dt) {
  if (!game.users.activeGM?.isSelf) return;
  // A trip's own jump (out, or home): skipped, or reviewed as home time from when they left.
  if (override) {
    const o = override; override = null;
    clearTimeout(timer); pending = null; lastSeen = worldTime;
    if (o.ignore) { import("./chronicle.mjs").then(m => m.ChronicleApp.instance?.render()); return; }
    pending = { from: o.from, to: worldTime, skip: new Set(o.skip ?? []) };
  }
  if (!pending) pending = { from: (lastSeen ?? worldTime - dt) };
  pending.to = worldTime; lastSeen = worldTime;
  clearTimeout(timer);
  timer = setTimeout(async () => {
    const { from, to, skip } = pending; pending = null;
    const { chronicle } = await import("./chronicle.mjs");
    // Away: home is held (no schemes or dated consequences); only the travellers live the time.
    const trip = tripNow();
    const due = trip ? { schemes: [], consequences: [] } : dueBetween(chronicle(), from, to);
    const who = a => a.hasPlayerOwner && a.system?.health && !skip?.has(a.uuid) && (!trip || isTraveller(a, trip));
    const downtime = recoveryOn() && to - from >= 3600 ? game.actors.filter(who)
      .map(a => ({ actor: a, care: downtimeFor(a, to - from, { care: true }), alone: downtimeFor(a, to - from, { care: false }) })).filter(d => hasAny(d.care) || hasAny(d.alone)) : [];
    const birthdays = birthdaysBetween(from, to).filter(b => (!trip || isTraveller(b.actor, trip)) && !skip?.has(b.actor.uuid));
    if (due.schemes.length || due.consequences.length || downtime.length || birthdays.length) await reviewDue(due, from, to, { downtime, birthdays });
    (await import("./chronicle.mjs")).ChronicleApp.instance?.render();
  }, 900);
}

/* ---------------- dating things ---------------- */

/** In-game dates on new adventures' folders, session recaps and chat messages. */
function stamp() {
  Hooks.on("preCreateChatMessage", m => { if (!m.getFlag("mta20", "on")) m.updateSource({ "flags.mta20.on": game.time.worldTime }); });
  Hooks.on("preCreateJournalEntry", j => {
    const r = j.getFlag("mta20", "recap"); if (r && r.on == null) j.updateSource({ "flags.mta20.recap.on": game.time.worldTime });
  });
  Hooks.on("preCreateFolder", f => {
    const a = f.getFlag("mta20", "adventure"); if (a && a.startedOn == null) f.updateSource({ "flags.mta20.adventure.startedOn": game.time.worldTime });
  });
  // The chat card's time shows the in-game date on hover.
  Hooks.on("renderChatMessageHTML", (m, html) => {
    const on = m.getFlag("mta20", "on"); if (on == null) return;
    const ts = html.querySelector(".message-timestamp"); if (ts) ts.dataset.tooltip = tr("MTA20.Clock.InGame", { date: fmt(on) });
  });
}

/* ---------------- registration ---------------- */

export function registerClock() {
  game.settings.register("mta20", "chronicleStart", { scope: "world", config: false, type: String, default: "" });
  game.settings.register("mta20", "timeTrip", { scope: "world", config: false, type: Object, default: {} });
  game.settings.register("mta20", "backwardTravel", {
    name: "MTA20.Settings.backwardTravel.Name", hint: "MTA20.Settings.backwardTravel.Hint",
    scope: "world", config: true, type: String, default: "allowed", choices: { allowed: "MTA20.Settings.backwardTravel.Choices.allowed", forbidden: "MTA20.Settings.backwardTravel.Choices.forbidden" }
  });
  game.settings.register("mta20", "downtimeRecovery", {
    name: "MTA20.Settings.downtimeRecovery.Name", hint: "MTA20.Settings.downtimeRecovery.Hint",
    scope: "world", config: true, type: Boolean, default: false
  });
  game.settings.register("mta20", "nodeQuintessence", {
    name: "MTA20.Settings.nodeQuintessence.Name", hint: "MTA20.Settings.nodeQuintessence.Hint",
    scope: "world", config: true, type: Number, default: 2, range: { min: 0, max: 10, step: 1 }
  });
  // An age typed on the sheet becomes a birth date; "Doesn't age" keeps the age it had.
  Hooks.on("preUpdateActor", (actor, changes) => {
    const set = foundry.utils.getProperty(changes, "flags.mta20.setAge");
    if (set !== undefined && set !== null && set !== "") {
      foundry.utils.setProperty(changes, "system.identity.born", bornForAge(Number(set)));
      foundry.utils.setProperty(changes, "flags.mta20.setAge", null);
    }
    // Someone who doesn't age keeps the age they had when it was ticked, or the one typed in later.
    const ageless = foundry.utils.getProperty(changes, "system.identity.ageless");
    const born = foundry.utils.getProperty(changes, "system.identity.born");
    const staysAgeless = ageless ?? actor.system.identity?.ageless;
    if (staysAgeless && ((ageless === true && !actor.system.identity?.ageless) || born !== undefined)) {
      const b = born !== undefined ? born : actor.system.identity?.born;
      const d = b ? new Date(`${String(b).slice(0, 10)}T00:00:00Z`) : null;
      // A cleared birth date leaves the age where it was.
      if (d && !isNaN(d)) foundry.utils.setProperty(changes, "system.identity.ageFixed", Math.max(0, yearsBetween(d, dateAt(personalTime(actor)))));
    }
  });
  // An M20 turn is about three seconds: combat moves the clock.
  CONFIG.time.roundTime = 3;
  stamp();
  Hooks.on("updateWorldTime", onTime);
  Hooks.once("ready", async () => {
    lastSeen = game.time.worldTime;
    // The start date is fixed the first time the Storyteller loads the world, so the calendar never shifts.
    if (game.user.isGM && game.users.activeGM?.isSelf && !S("chronicleStart")) await game.settings.set("mta20", "chronicleStart", defaultStart());
  });
  Hooks.on("chatMessage", (log, message) => {
    const t = String(message).replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").trim();
    const m = t.match(/^\/time\b\s*(.*)$/i); if (!m) return true;
    const arg = m[1].trim();
    if (arg && game.user.isGM) {
      const s = parseSpan(arg);
      if (s == null) ui.notifications.warn(tr("MTA20.Clock.Warn.BadSpanTry", { text: arg }));
      else advance(s).then(() => ui.notifications.info(tr("MTA20.Clock.Notify.ItsNow", { date: fmt() })));
    } else ChatMessage.implementation.create({ content: `<p><i class="fa-solid fa-clock"></i> ${esc(fmt())}</p>`, whisper: [game.user.id], speaker: { alias: tr("MTA20.Clock.Speaker") } });
    return false;
  });
}
