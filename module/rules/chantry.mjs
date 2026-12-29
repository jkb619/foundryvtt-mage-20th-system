/**
 * Chantry construction (M20 pp. 301-302 Pooling Backgrounds, pp. 308-309 Chantry): the maths, no Foundry needed.
 *
 * A group of mystic mages pools points to build a Chantry of its own. The more points, the larger the place:
 *   Secure Squat 10-20 · Small Sanctuary 21-30 · Mystic Chantry 31-70 · Stronghold 71-100 · Power Center 101+
 * A member's own Chantry rating follows the place's size (1 dot for a Squat … 5 for a Power Center).
 * Other Backgrounds tied to the Chantry are bought separately, a pooled point per dot (Pooling Backgrounds):
 * Allies, Arcane, Backup, Cult, Familiar, Influence, Library, Mentor, Node, Patron, Retainers, Resources, Spies, Wonder.
 * Some of those are story-only by the optional XP rule (p. 336): only the Storyteller spends pooled points on them.
 * Technocrats can't pool toward a Chantry (their Constructs are assigned).
 * If a member quits or dies, their points are lost; the others may pool experience to make up the difference.
 *
 * In this system members put experience into the pool (the world's rate: XP per pooled point, 3 by default, the price
 * of a new Background dot on p. 336). A contribution is held until the Storyteller approves it; refusing or undoing it
 * gives the experience back. Everything is a log entry, so the pool, the structure and the Background ratings are all
 * read from the log (undo = mark an entry undone).
 *
 * Log entry: { id, kind, status, actor, actorName, user, points, xp, rate, what, at, by, note }
 *   kind   give (experience from a member) · award (points the Storyteller grants: a story reward, members' own Chantry
 *          Background dots) · lost (a member's points withdrawn) · build (pooled points put into the structure) ·
 *          raise (pooled points put into a Background, `what` = its name; negative points lower it)
 *   status pending (a give waiting for the Storyteller) · approved · refused · undone
 */

export const TIERS = [
  { key: "none", min: 0, dots: 0 },
  { key: "squat", min: 10, dots: 1 },
  { key: "sanctuary", min: 21, dots: 2 },
  { key: "chantry", min: 31, dots: 3 },
  { key: "stronghold", min: 71, dots: 4 },
  { key: "power", min: 101, dots: 5 }
];

/** Backgrounds that may be added to a Chantry (p. 309). */
export const ADDABLE = ["Allies", "Arcane", "Backup", "Cult", "Familiar", "Influence", "Library", "Mentor", "Node", "Patron", "Retainers", "Resources", "Spies", "Wonder"];
/** Of those, the ones p. 336 keeps out of a player's hands: raised only by the story (the Storyteller). */
export const STORY_ONLY = ["Arcane", "Familiar", "Mentor", "Node", "Patron", "Resources", "Wonder"];
/** Backgrounds that may go above five dots, with the Storyteller's agreement (p. 301; Contacts by its own entry, p. 309). */
export const OVER_FIVE = ["Allies", "Backup", "Contacts", "Influence", "Library", "Node", "Requisitions", "Resources", "Spies"];
export const RATES = [1, 2, 3];
export const DEFAULT_RATE = 3;

const n = v => Math.trunc(Number(v) || 0);
const live = e => e.status === "approved";

/** The size of the place for the points in its structure: a TIERS entry, with the next one (or null). */
export function tierFor(points) {
  const p = n(points);
  let i = 0;
  for (let k = 0; k < TIERS.length; k++) if (p >= TIERS[k].min) i = k;
  return { ...TIERS[i], index: i, next: TIERS[i + 1] ?? null, toNext: TIERS[i + 1] ? TIERS[i + 1].min - p : 0 };
}

/** Experience for a number of pooled points at a rate. */
export const xpFor = (points, rate = DEFAULT_RATE) => Math.max(0, n(points)) * Math.max(1, n(rate) || DEFAULT_RATE);

/** The canonical name of a Chantry Background ("library" → "Library"), or null if it can't be added. */
export function addable(name) {
  const k = String(name ?? "").trim().toLowerCase();
  return ADDABLE.find(b => b.toLowerCase() === k) ?? null;
}
export const storyOnly = name => STORY_ONLY.includes(addable(name));
/** The highest rating a Background may reach: 5, or 10 for the Storyteller where p. 301 allows it. */
export const maxFor = (name, gm = false) => gm && OVER_FIVE.includes(addable(name)) ? 10 : 5;

/**
 * Everything read from the log:
 *   given (approved points in, less points lost) · pending (points waiting for approval) · pendingXp
 *   built (points in the structure) · backgrounds { name: dots } · spent (built + Background dots) · free (given − spent;
 *   negative = the pool is short) · tier (tierFor(built)) · byActor { id: { name, points, xp, pending } }
 */
export function totals(log = []) {
  const out = { given: 0, pending: 0, pendingXp: 0, built: 0, backgrounds: {}, spent: 0, free: 0, byActor: {} };
  for (const e of log) {
    const p = n(e.points);
    const who = e.actor ? (out.byActor[e.actor] ??= { name: e.actorName ?? "", points: 0, xp: 0, pending: 0 }) : null;
    if (e.kind === "give" && e.status === "pending") { out.pending += p; out.pendingXp += n(e.xp); if (who) who.pending += p; continue; }
    if (!live(e)) continue;
    if (e.kind === "give" || e.kind === "award") { out.given += p; if (who) { who.points += p; who.xp += n(e.xp); } }
    else if (e.kind === "lost") { out.given -= p; if (who) who.points -= p; }
    else if (e.kind === "build") out.built += p;
    else if (e.kind === "raise") { const b = addable(e.what) ?? e.what; out.backgrounds[b] = (out.backgrounds[b] ?? 0) + p; }
  }
  for (const k of Object.keys(out.backgrounds)) if (out.backgrounds[k] <= 0) delete out.backgrounds[k];
  out.spent = out.built + Object.values(out.backgrounds).reduce((a, b) => a + b, 0);
  out.free = out.given - out.spent;
  out.tier = tierFor(out.built);
  return out;
}

/**
 * Can this change be made? Returns null if so, or the reason (an i18n key under MTA20.Chantry.Refuse, with data).
 *   give   { points, xpLeft, rate, member, technocratic }
 *   build  { points }  (negative takes points back out of the structure: Storyteller only)
 *   raise  { what, points, gm }
 */
export function refusal(log, op, o = {}) {
  const T = totals(log), p = n(o.points);
  if (!p) return { key: "NoPoints" };
  switch (op) {
    case "give":
      if (p < 0) return { key: "NoPoints" };
      if (!o.member) return { key: "NotMember" };
      if (o.technocratic) return { key: "Technocrat" };
      if (xpFor(p, o.rate) > n(o.xpLeft)) return { key: "NoXp", data: { xp: xpFor(p, o.rate), left: n(o.xpLeft) } };
      return null;
    case "award": return null;
    case "lost": return p < 0 ? { key: "NoPoints" } : null;
    case "build":
      if (p < 0 && !o.gm) return { key: "StOnly" };
      if (p < 0 && -p > T.built) return { key: "NotBuilt", data: { built: T.built } };
      if (p > T.free) return { key: "NoPool", data: { free: Math.max(0, T.free), need: p } };
      return null;
    case "raise": {
      const b = addable(o.what);
      if (!b) return { key: "NotAddable", data: { name: String(o.what ?? "") } };
      if (storyOnly(b) && !o.gm) return { key: "StoryOnly", data: { name: b } };
      if (p < 0 && !o.gm) return { key: "StOnly" };
      const cur = T.backgrounds[b] ?? 0, to = cur + p;
      if (to < 0) return { key: "NotBuilt", data: { built: cur } };
      if (to > maxFor(b, o.gm)) return { key: "TooHigh", data: { name: b, max: maxFor(b, o.gm) } };
      if (p > T.free) return { key: "NoPool", data: { free: Math.max(0, T.free), need: p } };
      return null;
    }
    default: return { key: "Unknown" };
  }
}

/**
 * Can this entry be undone (or refused, while pending)? Null if so, else the reason. Taking points out of the pool
 * mustn't leave it owing for what was already bought: spend less first.
 */
export function undoRefusal(log, id) {
  const e = log.find(x => x.id === id);
  if (!e) return { key: "Unknown" };
  if (e.status === "pending") return null;
  if (e.status !== "approved") return { key: "AlreadyUndone" };
  const after = totals(log.map(x => x.id === id ? { ...x, status: "undone" } : x));
  if (after.free < 0 && after.free < totals(log).free) return { key: "Spent", data: { short: -after.free } };
  return null;
}

/** Experience to give back when a give is refused or undone (what it cost, at the rate it was paid). */
export const refundFor = e => e?.kind === "give" && (e.status === "pending" || e.status === "approved") ? n(e.xp) : 0;

/** A new log entry. */
export function entry(kind, o = {}) {
  return {
    id: o.id ?? Math.random().toString(36).slice(2, 12).padEnd(10, "0"),
    kind, status: o.status ?? (kind === "give" ? "pending" : "approved"),
    actor: o.actor ?? "", actorName: o.actorName ?? "", user: o.user ?? "",
    points: n(o.points), xp: n(o.xp), rate: n(o.rate), what: o.what ?? "", at: o.at ?? Date.now(), by: o.by ?? "", note: o.note ?? ""
  };
}
