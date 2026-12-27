/**
 * Reach for the co-GM's NPCs: a melee, brawl or improvised attack, or an item that works only by touch, needs the target
 * in the next square. The NPC moves there first when it can do so and still act (M20 p. 400: up to half its running
 * speed, 20 + 3 × Dexterity yards, in a turn; less as it's hurt, by the wound chart: Injured half, Wounded walking only,
 * Mauled 3 yards, Crippled 1); otherwise the tool refuses, and the NPC has to close in first (move_token, or the combat
 * director's own step toward the target).
 */
import { findToken, cell } from "./common.mjs";
import { destination, blocked } from "./map.mjs";

const WOUND_MOVE = [null, null, null, "half", 7, 3, 1, 0];   // by health levels filled (M20 p. 406's chart)

/** How far an actor can move this turn and still act, in yards (or, with run, its whole turn's move and nothing else). */
export function moveYards(actor, { run = false } = {}) {
  const dex = actor?.system?.attributes?.dexterity?.value ?? 2;
  const full = 20 + 3 * dex, act = run ? full : full / 2;
  const w = WOUND_MOVE[Math.min(actor?.system?.health?.filled ?? 0, WOUND_MOVE.length - 1)];
  return w === null ? act : w === "half" ? act / 2 : Math.min(act, w);
}

/** Yards in one of the scene's grid units. */
function yardsPer(scene) {
  const d = Number(scene?.grid?.distance) || 1, u = String(scene?.grid?.units ?? "").toLowerCase();
  if (/^(ft|feet|foot|')/.test(u)) return d / 3;
  if (/^(m|meter|metre)/.test(u)) return d * 1.0936;
  if (/^(km)/.test(u)) return d * 1093.6;
  if (/^(mi)/.test(u)) return d * 1760;
  return d;   // yards, or a map with no units: one square, one yard
}

/** Squares between two tokens' footprints (0 when they touch, diagonals counted as one). */
function gapCells(a, b, at = null) {
  const g = a.parent.grid.size, ax = (at?.x ?? a.x) / g, ay = (at?.y ?? a.y) / g, bx = b.x / g, by = b.y / g;
  const dx = Math.max(0, bx - (ax + a.width), ax - (bx + b.width));
  const dy = Math.max(0, by - (ay + a.height), ay - (by + b.height));
  return Math.round(Math.max(dx, dy));
}
export const inReach = (a, b) => gapCells(a, b) === 0;

/** Squares from a token's place to a spot (diagonals as one). */
const stepCells = (doc, spot) => { const g = doc.parent.grid.size; return Math.round(Math.max(Math.abs(spot.x - doc.x), Math.abs(spot.y - doc.y)) / g); };

/** Where the NPC would stand next to the target, and whether it can get there and still act. Throws when it can't. */
export function planApproach(tok, target, why) {
  if (inReach(tok, target)) return null;
  const { spot } = destination(tok, `next to ${target.name}`);
  const yards = stepCells(tok, spot) * yardsPer(tok.parent), can = moveYards(tok.actor);
  if (yards > can + 0.01) throw new Error(`${tok.name} can't reach ${target.name} to ${why} this turn: ${Math.round(yards)} yards away, and it can move ${Math.round(can)} and still act (M20 p. 400). Close in first (move_token toward them), or choose a ranged action.`);
  return { spot, yards: Math.round(yards) };
}

/** Move the NPC next to the target (if it isn't already), then let the action go ahead. */
export async function approach(tok, target, why) {
  const plan = planApproach(tok, target, why);
  if (!plan) return null;
  const from = cell(tok);
  await tok.update(plan.spot);
  for (let i = 0; i < 50 && (tok.x !== plan.spot.x || tok.y !== plan.spot.y); i++) await new Promise(r => setTimeout(r, 100));
  return { moved: tok.name, from, to: cell(tok), yards: plan.yards };
}

/** As far toward the target as the NPC can go this turn (the combat director's turn when its target is out of reach). */
export async function closeIn(tok, target) {
  const g = tok.parent.grid.size, max = Math.floor(moveYards(tok.actor, { run: true }) / yardsPer(tok.parent));   // a whole turn's move (no action after it)
  let goal; try { goal = destination(tok, `next to ${target.name}`).spot; } catch { return null; }
  const steps = Math.min(max, stepCells(tok, goal));
  if (steps <= 0) return null;
  const sx = Math.sign(goal.x - tok.x), sy = Math.sign(goal.y - tok.y);
  const n = c => Math.min(steps, Math.round(Math.abs(c) / g));
  const spot = { x: tok.x + sx * n(goal.x - tok.x) * g, y: tok.y + sy * n(goal.y - tok.y) * g };
  const taken = tok.parent.tokens.some(t => t.id !== tok.id && t.x === spot.x && t.y === spot.y);
  if (taken || blocked(tok, spot)) return null;
  const from = cell(tok);
  await tok.update(spot);
  for (let i = 0; i < 50 && (tok.x !== spot.x || tok.y !== spot.y); i++) await new Promise(r => setTimeout(r, 100));
  return { moved: tok.name, from, to: cell(tok) };
}

/** Does this attack or item need the target in reach? */
export const needsTouch = (weapon, item) => ["melee", "brawl"].includes(weapon?.system?.kind) || !!item?.system?.touch;
export { findToken };
