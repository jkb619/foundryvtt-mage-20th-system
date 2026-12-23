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
 */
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
  if (!game.user.isGM) return ui.notifications.warn("Only the Storyteller moves the clock.");
  if (!seconds) return;
  await game.time.advance(seconds);
}
export async function setDate(d) {
  if (!game.user.isGM) return;
  await game.time.set(Math.max(0, timeOf(d)));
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
export async function reviewDue(due, from, to) {
  const C = await import("./chronicle.mjs");
  const c = C.chronicle();
  const box = (n, on = true) => `<input type="checkbox" name="${n}" ${on ? "checked" : ""}>`;
  const sch = due.schemes.map((s, i) => `<tr><td>${box(`s${i}`)}</td><td><b>${esc(s.name)}</b></td><td>advances ${s.steps > 1 ? `${s.steps} stages` : "a stage"}, to ${s.to + 1}: ${esc(s.stage)}</td></tr>`).join("");
  const con = due.consequences.map((x, i) => `<tr><td><select name="c${i}"><option value="landed">Lands now</option><option value="keep">Not yet</option><option value="dropped">Drop it</option></select></td><td colspan="2">${esc(x.effect)} <small>(due ${esc(fmtDay(x.due))})</small></td></tr>`).join("");
  const ai = (await import("../ai/providers.mjs")).aiReady();
  const a = await DialogV2.prompt({
    window: { title: "While time passed", icon: "fa-solid fa-hourglass-half", resizable: true }, classes: ["mta20", "mta-dialog", "mta-chronicle-review"], position: { width: 720 },
    content: `<p><b>${esc(fmt(from))}</b> → <b>${esc(fmt(to))}</b>. What the chronicle says happened in between. Untick a scheme the characters held back (its next stage is put off by its pace).</p>
      ${sch ? `<h3>Schemes</h3><table class="mta-outcome-cast">${sch}</table>` : ""}
      ${con ? `<h3>Consequences due</h3><table class="mta-outcome-cast">${con}</table>` : ""}
      ${ai ? `<label class="mta-check"><input type="checkbox" name="rumours"> Then write Word on the street for the players</label>` : ""}`,
    ok: { label: "Apply", icon: "fa-solid fa-check", callback: (ev, btn) => {
      const f = btn.form.elements;
      return { schemes: due.schemes.map((s, i) => ({ ...s, apply: !!f[`s${i}`]?.checked })), consequences: due.consequences.map((x, i) => ({ ...x, set: f[`c${i}`]?.value ?? "keep" })), rumours: !!f.rumours?.checked };
    } }, rejectClose: false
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
  if (a.rumours) { try { const r = await C.wordOnTheStreet(); r.journal.sheet?.render(true); } catch (err) { ui.notifications.warn(`No rumours: ${err.message}`); } }
  return true;
}

let lastSeen = null, pending = null, timer = null;
/** Time moved: gather what came due (several small moves, like combat rounds, count as one) and ask. */
function onTime(worldTime, dt) {
  if (!game.users.activeGM?.isSelf) return;
  if (!pending) pending = { from: (lastSeen ?? worldTime - dt) };
  pending.to = worldTime; lastSeen = worldTime;
  clearTimeout(timer);
  timer = setTimeout(async () => {
    const { from, to } = pending; pending = null;
    const { chronicle } = await import("./chronicle.mjs");
    const due = dueBetween(chronicle(), from, to);
    if (due.schemes.length || due.consequences.length) await reviewDue(due, from, to);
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
    const ts = html.querySelector(".message-timestamp"); if (ts) ts.dataset.tooltip = `In game: ${fmt(on)}`;
  });
}

/* ---------------- registration ---------------- */

export function registerClock() {
  game.settings.register("mta20", "chronicleStart", { scope: "world", config: false, type: String, default: "" });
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
      if (s == null) ui.notifications.warn(`"${arg}" isn't an amount of time: try +3d, 2 weeks, 6h or -1h.`);
      else advance(s).then(() => ui.notifications.info(`It's now ${fmt()}.`));
    } else ChatMessage.implementation.create({ content: `<p><i class="fa-solid fa-clock"></i> ${esc(fmt())}</p>`, whisper: [game.user.id], speaker: { alias: "The clock" } });
    return false;
  });
}
