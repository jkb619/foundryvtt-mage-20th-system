/**
 * Floor plans for AI-built maps (no Foundry needed): the plan comes first and the walls follow from it exactly, instead
 * of being guessed from a painted picture's pixels.
 *
 * A plan is laid on a grid of 5-foot cells: rooms made of rectangles, doors on the walls rooms share (normal, locked or
 * secret), windows on outside walls, lights by kind, and the time of day. normalizePlan() repairs what the AI gets
 * wrong: rooms clamped to the grid, overlaps trimmed (the first room keeps a contested cell), stray pieces dropped, a door
 * that isn't on a shared wall moved to the nearest shared stretch, every room made reachable (a door is added where one
 * is missing), lights moved inside their rooms. The outer shell is closed by construction: every edge between a room and
 * the outside is a wall, a door or a window.
 *
 * Edges are unit cell sides: "h:x:y" is the top side of cell (x, y), from (x, y) to (x + 1, y); "v:x:y" is its left
 * side, from (x, y) to (x, y + 1). Coordinates are in cells; the scene multiplies by its grid size.
 * Places that aren't buildings (a street, a park, a rooftop, the Umbra, a dream) list their zones the same way, as areas
 * with cover and terrain notes; they have no walls except the few the plan lists (a fence, a building's side). There the
 * zones must cover the whole map (squares left over join the nearest zone) and every zone must be reachable (a listed
 * wall is opened where it cuts a zone off). Indoors, rooms connect through doors and openings (archways: no wall).
 */

export const LIMITS = { min: 4, max: 40 };
export const LIGHT_KINDS = ["lamp", "fireplace", "fluorescent", "candle"];
export const DOOR_KINDS = ["normal", "locked", "secret", "opening"];   // an opening: an archway or gap, no wall at all
export const TIMES = ["day", "dusk", "night", "dawn"];
export const KINDS = ["interior", "exterior", "umbra"];
const OUT = -1;
const int = (v, d = 0) => Number.isFinite(Number(v)) ? Math.round(Number(v)) : d;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const key = (x, y) => `${x},${y}`;

/** The two cells either side of an edge: [a, b] as [x, y] pairs (a above or left). */
export function edgeCells(e) {
  const [k, x, y] = e.split(":"); const X = +x, Y = +y;
  return k === "h" ? [[X, Y - 1], [X, Y]] : [[X - 1, Y], [X, Y]];
}
/** An edge's end points in cells: [x1, y1, x2, y2]. */
export function edgeLine(e) {
  const [k, x, y] = e.split(":"); const X = +x, Y = +y;
  return k === "h" ? [X, Y, X + 1, Y] : [X, Y, X, Y + 1];
}
/** The unit edges a straight, grid-aligned segment covers (cells). */
export function edgesOfSegment(x1, y1, x2, y2) {
  const out = [];
  const [a, b] = [Math.round(Math.min(x1, x2)), Math.round(Math.max(x1, x2))], [c, d] = [Math.round(Math.min(y1, y2)), Math.round(Math.max(y1, y2))];
  if (c === d) for (let x = a; x < b; x++) out.push(`h:${x}:${c}`);
  else if (a === b) for (let y = c; y < d; y++) out.push(`v:${a}:${y}`);
  return out;
}

/** Who owns each cell: a Map "x,y" → room index. */
function ownerMap(rooms) { const m = new Map(); rooms.forEach((r, i) => r.cells.forEach(c => m.set(c, i))); return m; }
const ownerOf = (own, x, y) => own.get(key(x, y)) ?? OUT;

/** Every edge with a room on at least one side and something different on the other: { edge, a, b } (b may be OUT). */
function boundaryEdges(rooms, cols, rows) {
  const own = ownerMap(rooms), out = [];
  for (let y = 0; y <= rows; y++) for (let x = 0; x < cols; x++) { const a = ownerOf(own, x, y - 1), b = ownerOf(own, x, y); if (a !== b) out.push({ edge: `h:${x}:${y}`, a, b }); }
  for (let y = 0; y < rows; y++) for (let x = 0; x <= cols; x++) { const a = ownerOf(own, x - 1, y), b = ownerOf(own, x, y); if (a !== b) out.push({ edge: `v:${x}:${y}`, a, b }); }
  return out;
}
const between = (bs, a, b) => bs.filter(e => (e.a === a && e.b === b) || (e.a === b && e.b === a));
const mid = e => { const [x1, y1, x2, y2] = edgeLine(e); return [(x1 + x2) / 2, (y1 + y2) / 2]; };
const nearest = (list, px, py) => [...list].sort((p, q) => { const [ax, ay] = mid(p.edge), [bx, by] = mid(q.edge); return Math.hypot(ax - px, ay - py) - Math.hypot(bx - px, by - py); })[0] ?? null;
const middleOf = list => { if (!list.length) return null; const s = [...list].sort((p, q) => p.edge.localeCompare(q.edge, undefined, { numeric: true })); return s[Math.floor(s.length / 2)]; };

/** The largest 4-connected piece of a set of cells. */
function largestPiece(cells) {
  const left = new Set(cells); let best = new Set();
  while (left.size) {
    const start = left.values().next().value, piece = new Set([start]), todo = [start]; left.delete(start);
    while (todo.length) { const [x, y] = todo.pop().split(",").map(Number); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const k = key(x + dx, y + dy); if (left.has(k)) { left.delete(k); piece.add(k); todo.push(k); } } }
    if (piece.size > best.size) best = piece;
  }
  return best;
}

/**
 * Repair a plan as the AI wrote it. Returns { cols, rows, kind, time, name, rooms: [{ name, type, cells: Set }],
 * doors: [{ edge, a, b, kind }], windows: [{ edge, room }], lights: [{ room, kind, x, y }], fixes: [text keys with data] }.
 * Room indexes are positions in rooms; b = -1 is the outside.
 */
export function normalizePlan(raw = {}) {
  const fixes = [];
  const cols = clamp(int(raw.width_cells, 20), LIMITS.min, LIMITS.max), rows = clamp(int(raw.height_cells, 15), LIMITS.min, LIMITS.max);
  const kind = KINDS.includes(raw.kind) ? raw.kind : "interior", time = TIMES.includes(raw.time_of_day) ? raw.time_of_day : "night";
  // Rooms: clamp each rectangle, give contested cells to the first room, keep each room's largest piece.
  const taken = new Set(), rooms = [];
  for (const r of raw.rooms ?? []) {
    const name = String(r?.name ?? "").trim().slice(0, 60);
    if (!name || rooms.some(x => x.name.toLowerCase() === name.toLowerCase())) continue;
    const cells = new Set(); let lost = 0;
    for (const q of r.rects ?? []) {
      const x0 = clamp(int(q.x), 0, cols - 1), y0 = clamp(int(q.y), 0, rows - 1);
      const x1 = clamp(int(q.x) + Math.max(1, int(q.w, 1)), x0 + 1, cols), y1 = clamp(int(q.y) + Math.max(1, int(q.h, 1)), y0 + 1, rows);
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const k = key(x, y); if (taken.has(k)) { if (!cells.has(k)) lost++; continue; } cells.add(k); }
    }
    if (lost) fixes.push({ key: "Overlap", data: { name, n: lost } });
    const piece = largestPiece(cells);
    if (piece.size < cells.size) fixes.push({ key: "Stray", data: { name, n: cells.size - piece.size } });
    if (!piece.size) { fixes.push({ key: "Dropped", data: { name } }); continue; }
    piece.forEach(c => taken.add(c));
    rooms.push({ name, type: String(r.type ?? "").trim().slice(0, 40), notes: String(r.notes ?? "").trim().slice(0, 200), cells: piece });
  }
  const idx = name => { const n = String(name ?? "").trim().toLowerCase(); if (!n || n === "outside") return OUT; const i = rooms.findIndex(r => r.name.toLowerCase() === n); return i < 0 ? null : i; };
  const walls = kind === "interior";
  const bs = boundaryEdges(rooms, cols, rows), used = new Set(), doors = [], windows = [];
  // Doors: on the wall the two rooms share, nearest the point asked for; otherwise the nearest stretch that room shares.
  if (walls) for (const d of raw.doors ?? []) {
    const a = idx(d.a), b = idx(d.b);
    if (a == null || a === OUT || b == null) continue;
    const px = Number(d.x ?? 0) + 0.5, py = Number(d.y ?? 0) + 0.5, free = l => l.filter(e => !used.has(e.edge));
    let pick = nearest(free(between(bs, a, b)), px, py);
    if (!pick) { pick = nearest(free(bs.filter(e => (e.a === a || e.b === a) && e.a !== OUT && e.b !== OUT)), px, py) ?? nearest(free(between(bs, a, OUT)), px, py); if (pick) fixes.push({ key: "DoorMoved", data: { name: rooms[a].name } }); }
    if (!pick) continue;
    used.add(pick.edge);
    doors.push({ edge: pick.edge, a: pick.a, b: pick.b, kind: DOOR_KINDS.includes(d.kind) ? d.kind : "normal" });
  }
  // Windows: on the room's own outside wall, nearest the point asked for.
  if (walls) for (const w of raw.windows ?? []) {
    const a = idx(w.room); if (a == null || a === OUT) continue;
    const pick = nearest(between(bs, a, OUT).filter(e => !used.has(e.edge)), Number(w.x ?? 0) + 0.5, Number(w.y ?? 0) + 0.5);
    if (!pick) { fixes.push({ key: "WindowDropped", data: { name: rooms[a].name } }); continue; }
    used.add(pick.edge); windows.push({ edge: pick.edge, room: a });
  }
  // Every room reachable from outside through doors: a way in first, then a door from a reached room to each one left.
  if (walls && rooms.length) {
    const addDoor = (list, why, name) => { const pick = middleOf(list.filter(e => !used.has(e.edge))); if (!pick) return false; used.add(pick.edge); doors.push({ edge: pick.edge, a: pick.a, b: pick.b, kind: "normal" }); fixes.push({ key: why, data: { name } }); return true; };
    if (!doors.some(d => d.a === OUT || d.b === OUT)) { const r = rooms.findIndex((_, i) => between(bs, i, OUT).length); if (r >= 0) addDoor(between(bs, r, OUT), "WayIn", rooms[r].name); }
    for (let guard = 0; guard < rooms.length * 2; guard++) {
      const reached = new Set([OUT]); let grew = true;
      while (grew) { grew = false; for (const d of doors) { if (reached.has(d.a) && !reached.has(d.b)) { reached.add(d.b); grew = true; } if (reached.has(d.b) && !reached.has(d.a)) { reached.add(d.a); grew = true; } } }
      const lost = rooms.map((_, i) => i).filter(i => !reached.has(i));
      if (!lost.length) break;
      let made = false;
      for (const u of lost) { const near = bs.filter(e => (e.a === u && reached.has(e.b) && e.b !== OUT) || (e.b === u && reached.has(e.a) && e.a !== OUT)); if (near.length && addDoor(near, "Unreachable", rooms[u].name)) { made = true; break; } }
      if (!made) for (const u of lost) if (addDoor(between(bs, u, OUT), "Unreachable", rooms[u].name)) { made = true; break; }
      if (!made) break;
    }
  }
  // Places without walls: the zones cover the map, the listed walls (a fence, a building's side) stand, every zone reachable.
  let extraWalls = [];
  if (!walls && rooms.length) {
    const edges = new Set();
    for (const w of raw.walls ?? []) for (const e of edgesOfSegment(clamp(int(w.x1), 0, cols), clamp(int(w.y1), 0, rows), clamp(int(w.x2), 0, cols), clamp(int(w.y2), 0, rows))) {
      const [a, b] = edgeCells(e); if (a[0] >= 0 && a[1] >= 0 && b[0] < cols && b[1] < rows) edges.add(e);
    }
    // Squares left over join the nearest zone, without crossing a listed wall (then any still left, across it).
    const own = ownerMap(rooms);
    let filled = 0;
    for (const respect of [true, false]) {
      const todo = [...own.keys()].map(k => k.split(",").map(Number));
      for (let i = 0; i < todo.length; i++) {
        const [x, y] = todo[i], r = own.get(key(x, y));
        for (const [nx, ny, e] of [[x + 1, y, `v:${x + 1}:${y}`], [x - 1, y, `v:${x}:${y}`], [x, y + 1, `h:${x}:${y + 1}`], [x, y - 1, `h:${x}:${y}`]]) {
          if (nx < 0 || ny < 0 || nx >= cols || ny >= rows || own.has(key(nx, ny)) || (respect && edges.has(e))) continue;
          own.set(key(nx, ny), r); rooms[r].cells.add(key(nx, ny)); todo.push([nx, ny]); filled++;
        }
      }
    }
    if (filled) fixes.push({ key: "Filled", data: { n: filled } });
    // Reachable: zones joined where they share an edge no listed wall stands on; open one wall edge per cut-off group.
    for (let guard = 0; guard < rooms.length; guard++) {
      const bs2 = boundaryEdges(rooms, cols, rows).filter(e => e.a !== OUT && e.b !== OUT);
      const seen = new Set([0]); let grew = true;
      while (grew) { grew = false; for (const e of bs2) if (!edges.has(e.edge)) for (const [x, y] of [[e.a, e.b], [e.b, e.a]]) if (seen.has(x) && !seen.has(y)) { seen.add(y); grew = true; } }
      if (seen.size === rooms.length) break;
      const gate = middleOf(bs2.filter(e => edges.has(e.edge) && seen.has(e.a) !== seen.has(e.b)));
      if (!gate) break;
      edges.delete(gate.edge); fixes.push({ key: "Opening", data: { name: rooms[seen.has(gate.a) ? gate.b : gate.a].name } });
    }
    extraWalls = [...edges];
  }
  // Lights: inside their rooms (the nearest cell of the room to the point asked for).
  const lights = [];
  for (const l of (raw.lights ?? []).slice(0, 24)) {
    const a = idx(l.room); if (a == null || a === OUT) continue;
    const want = [Number(l.x ?? 0), Number(l.y ?? 0)];
    const cell = [...rooms[a].cells].map(c => c.split(",").map(Number)).sort((p, q) => Math.hypot(p[0] - want[0], p[1] - want[1]) - Math.hypot(q[0] - want[0], q[1] - want[1]))[0];
    lights.push({ room: a, kind: LIGHT_KINDS.includes(l.type) ? l.type : "lamp", x: cell[0], y: cell[1] });
  }
  return { name: String(raw.name ?? "").trim().slice(0, 60), cols, rows, kind, time, rooms, doors, windows, lights, walls: extraWalls, fixes };
}

/** Which rooms each room opens onto through its doors (names; the outside left out). */
export function adjacency(plan) {
  const adj = plan.rooms.map(() => new Set());
  const link = (a, b) => { if (a !== OUT && b !== OUT && a !== b) { adj[a].add(plan.rooms[b].name); adj[b].add(plan.rooms[a].name); } };
  if (plan.kind === "interior") for (const d of plan.doors) link(d.a, d.b);
  else { const walled = new Set(plan.walls ?? []); for (const e of boundaryEdges(plan.rooms, plan.cols, plan.rows)) if (!walled.has(e.edge)) link(e.a, e.b); }
  return adj.map(s => [...s]);
}

/**
 * The plan's walls as segments in cells: { c: [x1, y1, x2, y2], kind: "wall" | "door" | "window", door?: kind }.
 * Plain walls are merged along straight runs but split wherever another wall meets them, so every end meets another
 * end exactly (no gaps for light to leak through). None for places that aren't buildings.
 */
export function planSegments(plan) {
  if (plan.kind !== "interior") return mergeRuns(new Set(plan.walls ?? []), plan.walls ?? []).map(c => ({ c, kind: "wall" }));
  const open = new Set(plan.doors.filter(d => d.kind === "opening").map(d => d.edge));
  const special = new Map([...plan.doors.filter(d => d.kind !== "opening").map(d => [d.edge, { kind: "door", door: d.kind }]), ...plan.windows.map(w => [w.edge, { kind: "window" }])]);
  const all = boundaryEdges(plan.rooms, plan.cols, plan.rows).map(e => e.edge).filter(e => !open.has(e));
  const out = all.filter(e => special.has(e)).map(e => ({ c: edgeLine(e), ...special.get(e) }));
  return [...out, ...mergeRuns(new Set(all.filter(e => !special.has(e))), all).map(c => ({ c, kind: "wall" }))];
}

/** Merge plain wall edges into straight runs, stopping at corners, junctions and wherever a door or window meets them. */
function mergeRuns(plain, all) {
  const points = new Map();
  for (const e of all) { const [x1, y1, x2, y2] = edgeLine(e); for (const p of [key(x1, y1), key(x2, y2)]) points.set(p, (points.get(p) ?? 0) + 1); }
  const stop = (x, y) => (points.get(key(x, y)) ?? 0) !== 2, out = [];
  for (const e of [...plain].sort()) {
    if (!plain.has(e)) continue;
    const [k] = e.split(":"); let [x1, y1, x2, y2] = edgeLine(e); plain.delete(e);
    const at = (x, y) => `${k}:${x}:${y}`;
    while (!stop(x2, y2) && plain.has(at(x2, y2))) { plain.delete(at(x2, y2)); [x2, y2] = k === "h" ? [x2 + 1, y2] : [x2, y2 + 1]; }
    while (!stop(x1, y1) && plain.has(k === "h" ? at(x1 - 1, y1) : at(x1, y1 - 1))) { plain.delete(k === "h" ? at(x1 - 1, y1) : at(x1, y1 - 1)); [x1, y1] = k === "h" ? [x1 - 1, y1] : [x1, y1 - 1]; }
    out.push([x1, y1, x2, y2]);
  }
  return out;
}

/** A room's cells as rectangles (rows of cells merged, then equal rows stacked): [{ x, y, w, h }] in cells. */
export function roomRects(cells) {
  const rows = new Map();
  for (const c of cells) { const [x, y] = c.split(",").map(Number); (rows.get(y) ?? rows.set(y, []).get(y)).push(x); }
  const runs = [];
  for (const [y, xs] of [...rows].sort((a, b) => a[0] - b[0])) {
    xs.sort((a, b) => a - b);
    let s = xs[0], p = xs[0];
    for (const x of [...xs.slice(1), Infinity]) { if (x === p + 1) { p = x; continue; } runs.push({ x: s, y, w: p - s + 1, h: 1 }); s = p = x; }
  }
  const out = [];
  for (const r of runs) { const above = out.find(o => o.x === r.x && o.w === r.w && o.y + o.h === r.y); if (above) above.h++; else out.push({ ...r }); }
  return out;
}

/** The cells reachable from a start cell without crossing any blocked edge (a Set of "h:x:y"/"v:x:y"). */
export function floodFrom(start, blocked, cols, rows) {
  const seen = new Set([key(...start)]), todo = [start];
  while (todo.length) {
    const [x, y] = todo.pop();
    for (const [nx, ny, e] of [[x + 1, y, `v:${x + 1}:${y}`], [x - 1, y, `v:${x}:${y}`], [x, y + 1, `h:${x}:${y + 1}`], [x, y - 1, `h:${x}:${y}`]]) {
      if (nx < -1 || ny < -1 || nx > cols || ny > rows || blocked.has(e) || seen.has(key(nx, ny))) continue;
      seen.add(key(nx, ny)); todo.push([nx, ny]);
    }
  }
  return seen;
}

/** Is every room sealed by its walls, doors and windows? Each room's flood fill stays inside it. Returns the leaky rooms' names. */
export function leaks(plan, blocked) {
  const all = new Set([...blocked, ...(plan.doors ?? []).filter(d => d.kind === "opening").map(d => d.edge)]);
  return plan.rooms.filter(r => { const s = r.cells.values().next().value.split(",").map(Number); const got = floodFrom(s, all, plan.cols, plan.rows); return [...got].some(c => !r.cells.has(c)); }).map(r => r.name);
}
/** Does every square of the map belong to exactly one zone? (Places without walls.) */
export const covers = plan => { const n = plan.rooms.reduce((a, r) => a + r.cells.size, 0), all = new Set(plan.rooms.flatMap(r => [...r.cells])); return n === all.size && all.size === plan.cols * plan.rows; };

/** A plan's light: daylight through windows and the scene's darkness, by the time of day. */
export const DAYLIGHT = {
  day: { darkness: 0.1, window: { color: "#fff6e0", dim: 4, bright: 2, alpha: 0.35 } },
  dawn: { darkness: 0.45, window: { color: "#ffc9a0", dim: 3, bright: 1, alpha: 0.3 } },
  dusk: { darkness: 0.55, window: { color: "#ff9f6a", dim: 3, bright: 1, alpha: 0.3 } },
  night: { darkness: 0.85, window: { color: "#9fb8ff", dim: 2, bright: 0.5, alpha: 0.25 } }
};
/** Each light kind: colour, radii in cells and animation. */
export const LIGHT_PRESETS = {
  lamp: { color: "#ffd59a", dim: 4, bright: 1.5, animation: null },
  fireplace: { color: "#ff8a3a", dim: 6, bright: 2, animation: { type: "flame", speed: 5, intensity: 5 } },
  fluorescent: { color: "#e8f4ff", dim: 5, bright: 3, animation: null },
  candle: { color: "#ffc070", dim: 2, bright: 0.5, animation: { type: "torch", speed: 3, intensity: 3 } }
};
/** Where a window's daylight sits: half a cell inside its room (cells). */
export function windowLightAt(plan, w) {
  const [x1, y1, x2, y2] = edgeLine(w.edge), [a, b] = edgeCells(w.edge);
  const inside = plan.rooms[w.room].cells.has(key(...a)) ? a : b;
  return [(x1 + x2) / 2 + (x1 === x2 ? (inside[0] < x1 ? -0.5 : 0.5) : 0), (y1 + y2) / 2 + (y1 === y2 ? (inside[1] < y1 ? -0.5 : 0.5) : 0)];
}

/**
 * How well a painted picture keeps the plan's walls (the drift check after painting over the layout). For each plain wall
 * edge, the picture along the wall line is compared with the floor a third of a square to either side: a wall still in
 * place stands out from the floor beside it (darker or lighter). gray: luminance, W×H, the picture of the whole plan with
 * `pad` squares of outside around it. Returns { ratio (0-1, or null with no walls to check), checked, kept }.
 */
export function wallAgreement(plan, gray, W, H, { pad = 1, contrast = 20 } = {}) {
  const sx = W / (plan.cols + 2 * pad), sy = H / (plan.rows + 2 * pad);
  const at = (cx, cy) => { const x = Math.round((cx + pad) * sx), y = Math.round((cy + pad) * sy); return x < 0 || y < 0 || x >= W || y >= H ? null : gray[y * W + x]; };
  const near = (cx, cy) => { const v = []; for (const [dx, dy] of [[0, 0], [0.04, 0], [-0.04, 0], [0, 0.04], [0, -0.04]]) { const g = at(cx + dx, cy + dy); if (g != null) v.push(g); } return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const edges = planSegments(plan).filter(s => s.kind === "wall").flatMap(s => edgesOfSegment(...s.c));
  let kept = 0, checked = 0;
  for (const e of edges) {
    const [x1, y1, x2, y2] = edgeLine(e), horizontal = y1 === y2;
    let ok = 0, n = 0;
    for (const f of [0.25, 0.5, 0.75]) {
      const cx = x1 + (x2 - x1) * f, cy = y1 + (y2 - y1) * f;
      const line = near(cx, cy), a = near(cx - (horizontal ? 0 : 0.33), cy - (horizontal ? 0.33 : 0)), b = near(cx + (horizontal ? 0 : 0.33), cy + (horizontal ? 0.33 : 0));
      if (line == null || a == null || b == null) continue;
      n++; if (Math.abs(line - (a + b) / 2) >= contrast) ok++;
    }
    if (!n) continue;
    checked++; if (ok >= 2 || (n < 3 && ok >= 1)) kept++;
  }
  return { ratio: checked ? kept / checked : null, checked, kept };
}
/** Below this share of walls kept, the Storyteller is warned that the painting drifted from the plan. */
export const DRIFT_WARN = 0.7;

/**
 * A building's plan trimmed to its rooms (the AI often leaves empty outside squares around it): every cell, edge, light
 * and wall moved so the rooms start at 0, and the grid cut to their extent. Outdoors and in the Umbra the zones cover
 * the map, so nothing is cut there. Returns { plan, dx, dy } (dx, dy: how far everything moved, in squares).
 */
export function trimPlan(plan) {
  if (plan.kind !== "interior" || !plan.rooms.length) return { plan, dx: 0, dy: 0 };
  const xy = plan.rooms.flatMap(r => [...r.cells].map(c => c.split(",").map(Number)));
  const minX = Math.min(...xy.map(p => p[0])), minY = Math.min(...xy.map(p => p[1])), maxX = Math.max(...xy.map(p => p[0])), maxY = Math.max(...xy.map(p => p[1]));
  if (!minX && !minY && maxX === plan.cols - 1 && maxY === plan.rows - 1) return { plan, dx: 0, dy: 0 };
  const cell = c => { const [x, y] = c.split(",").map(Number); return key(x - minX, y - minY); };
  const edge = e => { const [k, x, y] = e.split(":"); return `${k}:${+x - minX}:${+y - minY}`; };
  return { dx: minX, dy: minY, plan: { ...plan, cols: maxX - minX + 1, rows: maxY - minY + 1,
    rooms: plan.rooms.map(r => ({ ...r, cells: new Set([...r.cells].map(cell)) })),
    doors: plan.doors.map(d => ({ ...d, edge: edge(d.edge) })), windows: plan.windows.map(w => ({ ...w, edge: edge(w.edge) })),
    lights: plan.lights.map(l => ({ ...l, x: l.x - minX, y: l.y - minY })), walls: (plan.walls ?? []).map(edge) } };
}

/**
 * The colour for walls drawn over a painting: the average of the darkest tenth of the painting's colours sampled on the
 * plan's wall lines, or near-black when those are light (a light painting, or walls that drifted). samples: [[r, g, b]].
 */
export const WALL_FALLBACK = [26, 23, 20];
export function wallTone(samples = []) {
  const lum = ([r, g, b]) => (r * 299 + g * 587 + b * 114) / 1000;
  const dark = [...samples].filter(Boolean).sort((a, b) => lum(a) - lum(b)).slice(0, Math.max(1, Math.ceil(samples.length / 10)));
  if (!dark.length) return WALL_FALLBACK;
  const avg = [0, 1, 2].map(i => Math.round(dark.reduce((t, c) => t + c[i], 0) / dark.length));
  return lum(avg) > 70 ? WALL_FALLBACK : avg;
}
