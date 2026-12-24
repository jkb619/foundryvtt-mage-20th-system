/**
 * Zone play (gridless scenes with zones, M20 range bands in story terms).
 *
 * A zone is a Region with flags.mta20.zone = { crowd, notes, adjacent: [zone names] } (the Scene Builder makes them;
 * a Storyteller can also mark any Region as a zone). Distance between two characters is counted in zone steps:
 *   same zone and engaged (melee) → Close · same zone → Near · adjacent zone → Far · two or more steps, or no path → Distant
 * Engagement is stored on both tokens (flags.mta20.engaged: [token ids]); players ask the Storyteller's client to record
 * it when they can't edit the other token.
 */
import { t } from "../i18n.mjs";

const SOCKET = "system.mta20";

export const BANDS = {
  close: { get label() { return t("MTA20.Zones.Band.Close"); }, get hint() { return t("MTA20.Zones.Band.CloseHint"); }, order: 0 },
  near: { get label() { return t("MTA20.Zones.Band.Near"); }, get hint() { return t("MTA20.Zones.Band.NearHint"); }, order: 1 },
  far: { get label() { return t("MTA20.Zones.Band.Far"); }, get hint() { return t("MTA20.Zones.Band.FarHint"); }, order: 2 },
  distant: { get label() { return t("MTA20.Zones.Band.Distant"); }, get hint() { return t("MTA20.Zones.Band.DistantHint"); }, order: 3 }
};

/** The zone Regions of a scene. */
export function zonesOf(scene = canvas?.scene) {
  return scene ? scene.regions.filter(r => r.getFlag("mta20", "zone")) : [];
}
export const isZone = region => !!region?.getFlag("mta20", "zone");
export const hasZones = (scene = canvas?.scene) => zonesOf(scene).length > 0;

/** The zone containing a point (canvas coordinates), or null. */
export function zoneAt(scene, point) {
  for (const r of zonesOf(scene)) {
    try { if (r.testPoint({ x: point.x, y: point.y, elevation: point.elevation ?? 0 })) return r; } catch { /* region not ready */ }
  }
  return null;
}

/** Centre point of a token document (optionally at another position). */
export function tokenCenter(doc, at = null) {
  const data = at ? { x: at.x, y: at.y, elevation: at.elevation ?? doc.elevation, width: at.width ?? doc.width, height: at.height ?? doc.height, shape: at.shape ?? doc.shape } : undefined;
  try { return doc.getCenterPoint(data); }
  catch { const s = doc.parent.grid.size; return { x: (at?.x ?? doc.x) + doc.width * s / 2, y: (at?.y ?? doc.y) + doc.height * s / 2, elevation: doc.elevation }; }
}

/** The zone a token stands in (by its centre), or null. */
export function tokenZone(doc, at = null) {
  return doc?.parent ? zoneAt(doc.parent, tokenCenter(doc, at)) : null;
}

/** Zone steps between two zones (0 for the same zone), or Infinity when there is no path. */
export function zoneSteps(a, b) {
  if (!a || !b) return Infinity;
  if (a.id === b.id) return 0;
  const zones = zonesOf(a.parent);
  const byName = new Map(zones.map(z => [z.name.trim().toLowerCase(), z]));
  const next = z => (z.getFlag("mta20", "zone")?.adjacent ?? []).map(n => byName.get(String(n).trim().toLowerCase())).filter(Boolean);
  // Adjacency counts both ways even if only one zone lists the other.
  const links = new Map(zones.map(z => [z.id, new Set()]));
  for (const z of zones) for (const n of next(z)) { links.get(z.id).add(n.id); links.get(n.id)?.add(z.id); }
  const seen = new Set([a.id]);
  let frontier = [a.id], steps = 0;
  while (frontier.length) {
    steps++;
    const nextFrontier = [];
    for (const id of frontier) for (const n of links.get(id) ?? []) {
      if (seen.has(n)) continue;
      if (n === b.id) return steps;
      seen.add(n); nextFrontier.push(n);
    }
    frontier = nextFrontier;
  }
  return Infinity;
}

/** Zones next to a zone. */
export function adjacentZones(zone) {
  return zonesOf(zone.parent).filter(z => z.id !== zone.id && zoneSteps(zone, z) === 1);
}

/** Ids of the tokens a token is engaged with. */
export const engagedIds = doc => doc?.getFlag("mta20", "engaged") ?? [];
export const areEngaged = (a, b) => engagedIds(a).includes(b.id) || engagedIds(b).includes(a.id);

/** The range band between two tokens, or null when either is outside every zone. */
export function bandBetween(a, b) {
  if (!a || !b || a.parent !== b.parent) return null;
  const za = tokenZone(a), zb = tokenZone(b);
  if (!za || !zb) return null;
  const steps = zoneSteps(za, zb);
  const key = steps === 0 ? (areEngaged(a, b) ? "close" : "near") : steps === 1 ? "far" : "distant";
  return { key, ...BANDS[key], steps, from: za, to: zb };
}

/**
 * Sleeper witnesses (M20: vulgar magick seen by the unAwakened is witnessed). Decided by the tokens, not guessed:
 * any mortal-type character standing in the zone counts, plus a crowd mark the Storyteller can set on a zone for
 * passers-by with no tokens. (An older AI guess stored as "sleepers" is ignored.)
 */
export function sleepersIn(zone) {
  if (!zone) return [];
  return zone.parent.tokens.filter(t => t.actor?.type === "mortal" && tokenZone(t)?.id === zone.id);
}
export const zoneCrowded = zone => !!zone?.getFlag("mta20", "zone")?.crowd;
export const zoneHasSleepers = zone => !!zone && (zoneCrowded(zone) || sleepersIn(zone).length > 0);

/** Who would witness magick in these zones, for the cast dialog; "" when nobody. */
export function witnessText(zones) {
  const seen = new Set(), parts = [];
  for (const z of zones) {
    if (!z || seen.has(z.id)) continue;
    seen.add(z.id);
    const who = sleepersIn(z).map(t => t.name);
    if (who.length) parts.push(who.length > 4 ? t("MTA20.Zones.WitnessesMore", { names: who.slice(0, 4).join(", "), n: who.length - 4, zone: z.name })
      : t("MTA20.Zones.Witnesses", { names: who.join(", "), zone: z.name }));
    else if (zoneCrowded(z)) parts.push(t("MTA20.Zones.Crowded", { zone: z.name }));
  }
  return parts.join("; ");
}

/* ------------------------------------------------------------------ */
/*  Engagement                                                         */
/* ------------------------------------------------------------------ */

async function writeEngagement(scene, aId, bId, on) {
  const a = scene.tokens.get(aId), b = scene.tokens.get(bId);
  if (!a || !b) return;
  const set = (doc, other) => {
    const list = new Set(engagedIds(doc));
    if (on) list.add(other); else list.delete(other);
    return doc.setFlag("mta20", "engaged", [...list]);
  };
  await set(a, bId); await set(b, aId);
}

/** Engage or disengage two tokens; players who can't edit both ask the active Storyteller's client. */
export async function setEngaged(a, b, on) {
  if (!a || !b || a.id === b.id) return;
  if (a.isOwner && b.isOwner) return writeEngagement(a.parent, a.id, b.id, on);
  if (!game.users.activeGM) return ui.notifications.warn(t("MTA20.Zones.Warn.NeedGm"));
  game.socket.emit(SOCKET, { action: "zone-engage", sceneId: a.parent.id, a: a.id, b: b.id, on });
}

/** Leaving a zone breaks every engagement (the character has disengaged by moving away). */
export async function clearEngagement(doc) {
  const ids = engagedIds(doc);
  for (const id of ids) {
    const other = doc.parent.tokens.get(id);
    if (other) await setEngaged(doc, other, false);
  }
  if (doc.isOwner && engagedIds(doc).length) await doc.unsetFlag("mta20", "engaged");
}

export function registerZoneSocket() {
  game.socket.on(SOCKET, msg => {
    if (msg?.action !== "zone-engage" || game.user !== game.users.activeGM) return;
    const scene = game.scenes.get(msg.sceneId);
    if (scene) writeEngagement(scene, msg.a, msg.b, !!msg.on);
  });
}

/* ------------------------------------------------------------------ */
/*  Moving between zones                                               */
/* ------------------------------------------------------------------ */

/** A free-ish point inside a zone to place a token: near the zone's centre, nudged so tokens don't stack. */
export function zoneSpot(zone, doc) {
  const polys = zone.polygons ?? [];
  const pts = polys.flatMap(p => { const o = []; for (let i = 0; i < p.points.length; i += 2) o.push({ x: p.points[i], y: p.points[i + 1] }); return o; });
  if (!pts.length) return null;
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  let c = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
  const spot = zone.getFlag?.("mta20", "zone")?.spot;   // a point known to be inside (zones from walls)
  if (spot && zone.testPoint({ ...spot, elevation: doc.elevation })) c = spot;
  if (!zone.testPoint({ ...c, elevation: doc.elevation })) c = polys[0] ? { x: pts.reduce((t, p) => t + p.x, 0) / pts.length, y: pts.reduce((t, p) => t + p.y, 0) / pts.length } : c;
  const s = doc.parent.grid.size;
  const others = doc.parent.tokens.filter(t => t.id !== doc.id && tokenZone(t)?.id === zone.id).length;
  const ang = others * 2.4, r = others ? s * (0.6 + 0.25 * others) : 0;
  let p = { x: c.x + Math.cos(ang) * r, y: c.y + Math.sin(ang) * r };
  if (!zone.testPoint({ ...p, elevation: doc.elevation })) p = c;
  return { x: Math.round(p.x - doc.width * s / 2), y: Math.round(p.y - doc.height * s / 2) };
}

/** Move a token into a zone (Step: one zone; the Storyteller decides if a two-zone run costs more). */
export async function stepTo(doc, zone) {
  const spot = zoneSpot(zone, doc);
  if (!spot) return;
  await doc.update(spot);
}
