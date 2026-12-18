/**
 * Walls and doors for Scene Builder maps (experimental), found by image analysis rather than AI: straight wall lines
 * are something image analysis finds precisely, where AI vision models place them poorly. Pure functions with no
 * Foundry calls, so they can be tested anywhere. Works best on maps drawn with clear walls, which the Scene Builder
 * asks the image model for when the walls option is ticked.
 */

/* ------------------------------------------------------------------ */
/*  Image analysis: walls drawn as clear straight lines                */
/* ------------------------------------------------------------------ */

/**
 * Sizes for a map, measured from its own walls: the wall thickness t (pixels in the analysed picture) sets how far wall
 * ends snap, when a gap is a window or a doorway, door widths and how narrow an opening must be to split rooms.
 * A building-sized map and a single-room map so get proportionate settings. Unknown thickness falls back to W / 125.
 */
export function scaleFor(W, t = null) {
  const th = Math.max(3, Math.min(W * 0.03, t ?? W / 125));
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  // Calibrated on a map with ~18 px measured walls (outer and inner outline), where these gave good doors and rooms.
  return {
    thickness: Math.round(th * 10) / 10,
    minLen: Math.max(Math.round(W * 0.04), Math.round(3 * th)),
    face: Math.max(14, Math.round(th * 0.8)),
    line: Math.max(10, Math.round(th * 0.6)),
    reach: Math.max(16, Math.round(1.25 * th)) + Math.round(th / 2),   // + half a wall: thin walls stop at a thick wall's face
    doorMin: Math.max(14, Math.round(1.4 * th)),
    // Door widths vary with the artist more than walls do: never smaller than a share of the map's width.
    doorMax: Math.round(clamp(Math.max(5.7 * th, W * 0.075), W * 0.03, W * 0.12)),
    endDoorMax: Math.round(clamp(Math.max(4.3 * th, W * 0.065), W * 0.025, W * 0.1)),
    endWallMin: Math.round(Math.max(W * 0.05, 7 * th)),
    neckPx: Math.round(clamp(Math.max(5 * th, W * 0.065), W * 0.03, W * 0.12)),
    windowMax: Math.round(clamp(16 * th, W * 0.06, W * 0.2))
  };
}

/** Share of a mask's pixels that lie on long horizontal or vertical runs (walls are straight; blobs are not). */
function straightShare(mask, W, H, minLen) {
  let on = 0, straight = 0;
  const hit = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W;) {
    if (!mask[y * W + x]) { x++; continue; }
    const s = x; while (x < W && mask[y * W + x]) x++;
    if (x - s >= minLen) for (let i = s; i < x; i++) hit[y * W + i] = 1;
  }
  for (let x = 0; x < W; x++) for (let y = 0; y < H;) {
    if (!mask[y * W + x]) { y++; continue; }
    const s = y; while (y < H && mask[y * W + x]) y++;
    if (y - s >= minLen) for (let i = s; i < y; i++) hit[i * W + x] = 1;
  }
  for (let i = 0; i < W * H; i++) if (mask[i]) { on++; if (hit[i]) straight++; }
  return on ? straight / on : 0;
}

/** The picture's near-black colour (median of its darkest pixels) when there is a wall's worth of it, else null. */
function darkKey(rgb, W, H) {
  const rs = [], gs = [], bs = [];
  for (let i = 0; i < W * H; i += 3) {
    const r = rgb[i * 4], g = rgb[i * 4 + 1], b = rgb[i * 4 + 2];
    if (Math.max(r, g, b) < 60) { rs.push(r); gs.push(g); bs.push(b); }
  }
  const share = rs.length * 3 / (W * H);
  if (share < 0.004 || share > 0.35) return null;
  const med = a => a.sort((x, y) => x - y)[a.length >> 1];
  return [med(rs), med(gs), med(bs)];
}

/** Median thickness of a mask's bands: short runs across them (long runs along them are left out). */
function bandThickness(mask, W, H) {
  const runs = [], max = W * 0.04;
  for (let x = 0; x < W; x += 2) for (let y = 0; y < H;) {
    if (!mask[y * W + x]) { y++; continue; }
    const s = y; while (y < H && mask[y * W + x]) y++;
    if (y - s >= 2 && y - s <= max) runs.push(y - s);
  }
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W;) {
    if (!mask[y * W + x]) { x++; continue; }
    const s = x; while (x < W && mask[y * W + x]) x++;
    if (x - s >= 2 && x - s <= max) runs.push(x - s);
  }
  if (runs.length < 20) return null;
  runs.sort((a, b) => a - b);
  return runs[Math.floor(runs.length / 2)];
}

/**
 * Find walls and doors in a top-down map by image analysis (no AI).
 * With a colour key (the map was asked to draw every wall in one flat colour) and a picture that obeyed it, walls are
 * traced from that colour alone, so furniture, kerbs and floor patterns can't pass for walls. Otherwise it looks for
 * long horizontal and vertical lines that stand out from both sides (thin walls) and long straight brightness edges
 * (faces of thick walls). Either way the wall thickness is measured and sets the scale for everything after: the faces
 * of a wall are merged, pieces along a line joined, lines kept that are long or connect to other walls, and the result
 * tidied (ends snapped together, door-sized gaps made doors).
 * @param {Uint8Array} gray  brightness 0-255, row by row
 * @param {number} W  width of the analysed picture (about 1280 px works well)
 * @param {number} H
 * @param {{threshold?: number, rgb?: Uint8ClampedArray, key?: number[], keyTol?: number}} [o]
 *   rgb: the picture's RGBA pixels; key: the wall colour [r, g, b]; keyTol: how far a pixel's colour may be from it
 * @returns {{walls: number[][], doors: number[][], scale: object, mode: "colour"|"contrast", coverage: number}}
 */
/** Building maps' straight walls explain about all of the wall colour (0.9-1.1); a cave's only a third or so. */
const NATURAL_BELOW = 0.6;
export function detectWalls(gray, W, H, { threshold = 24, rgb = null, key = null, keyTol = 70, auto = false } = {}) {
  const T = threshold, at = (x, y) => gray[y * W + x];
  // 1. A wall mask from the colour key, used only if the picture obeyed it (some, but not most, of it in that colour,
  //    and mostly along straight lines).
  let keyMask = null, mode = "contrast", coverage = 0;
  if (rgb && key) {
    // Image models shade and lighten a requested colour freely, so a coloured key matches by hue (within 30 degrees)
    // and clear colour (saturation), at any brightness; a grey, black or white key matches the exact colour loosely.
    const hsv = (r, g, b) => {
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
      let h = 0;
      if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
      return [(h * 60 + 360) % 360, mx ? d / mx : 0, mx / 255];
    };
    const [kh, ks] = hsv(...key), t2 = (keyTol + 20) ** 2;
    const hueKey = ks >= 0.25;
    keyMask = new Uint8Array(W * H);
    let n = 0;
    for (let i = 0; i < W * H; i++) {
      const r = rgb[i * 4], g = rgb[i * 4 + 1], b = rgb[i * 4 + 2];
      let on;
      if (hueKey) {
        const [h, sat, v] = hsv(r, g, b);
        const dh = Math.min(Math.abs(h - kh), 360 - Math.abs(h - kh));
        on = dh <= 30 && sat >= Math.max(0.25, ks * 0.45) && v >= 0.08;
      } else {
        const dr = r - key[0], dg = g - key[1], db = b - key[2];
        on = dr * dr + dg * dg + db * db <= t2;
      }
      if (on) { keyMask[i] = 1; n++; }
    }
    coverage = n / (W * H);
    const okCover = coverage >= 0.004 && coverage <= 0.35;
    if (okCover && straightShare(keyMask, W, H, Math.round(W * 0.04)) >= 0.25) mode = "colour";
    // Mostly curved: a natural place (cave, rock, hedges) whose edges were drawn in the wall colour. Trace them as they are.
    else if (okCover && coverage >= 0.01 && !auto) return naturalWalls(keyMask, W, H, coverage);
    else {
      // The picture ignored the colour (image models often paint walls black anyway): try its darkest colour as the key.
      if (!auto) {
        const dk = darkKey(rgb, W, H);
        if (dk) {
          const r = detectWalls(gray, W, H, { threshold, rgb, key: dk, keyTol: 10, auto: true });
          if (r.mode === "colour") return { ...r, autoKey: dk };
        }
      }
      keyMask = null;
    }
  }
  const mark = horiz => {
    if (keyMask) return keyMask;
    const m = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const v = at(x, y);
      const n = (k, s) => horiz ? at(x, Math.min(H - 1, Math.max(0, y + s * k))) : at(Math.min(W - 1, Math.max(0, x + s * k)), y);
      let on = Math.abs(n(3, -1) - n(3, 1)) > T * 1.6;          // a strong straight edge
      for (const k of [4, 7, 11]) {                              // a thin line standing out from both sides
        if (on) break;
        const d1 = v - n(k, -1), d2 = v - n(k, 1);
        on = (d1 > T && d2 > T) || (d1 < -T && d2 < -T);
      }
      if (on) m[y * W + x] = 1;
    }
    return m;
  };
  const runs = (m, horiz, minLen) => {
    const out = [], lines = horiz ? H : W, len = horiz ? W : H;
    const on = (i, j) => (horiz ? m[i * W + j] : m[j * W + i]) === 1;
    for (let i = 0; i < lines; i++) {
      let j = 0;
      while (j < len) {
        if (!on(i, j)) { j++; continue; }
        const s = j;
        while (j < len && (on(i, j) || (j + 1 < len && on(i, j + 1)) || (j + 2 < len && on(i, j + 2)) || (j + 3 < len && on(i, j + 3)))) j++;
        if (j - s >= minLen) out.push([s, j, i]);
        j++;
      }
    }
    return out;
  };
  // Parallel runs close together are one wall (its faces, or the rows of a coloured band); lo/hi record its thickness.
  const mergeParallel = (segs, d) => {
    const out = [];
    for (const s of [...segs].sort((p, q) => p[2] - q[2] || p[0] - q[0])) {
      const o = out.find(o => Math.abs(o[2] - s[2]) <= d && s[0] <= o[1] + 6 && s[1] >= o[0] - 6);
      if (o) { const w0 = o[1] - o[0], w1 = s[1] - s[0]; o[2] = (o[2] * w0 + s[2] * w1) / (w0 + w1); o[0] = Math.min(o[0], s[0]); o[1] = Math.max(o[1], s[1]); o[3] = Math.min(o[3], s[2]); o[4] = Math.max(o[4], s[2]); }
      else out.push([s[0], s[1], s[2], s[2], s[2]]);
    }
    return out;
  };
  // 2. Measure the wall thickness, then size everything from it.
  const mH = mark(true), mV = mark(false);
  const W0 = scaleFor(W);
  let thick = keyMask ? bandThickness(keyMask, W, H) : null;
  const hRaw = mergeParallel(runs(mH, true, W0.minLen), W0.face), vRaw = mergeParallel(runs(mV, false, W0.minLen), W0.face);
  if (!thick) {
    const spans = [...hRaw, ...vRaw].filter(s => s[1] - s[0] >= W * 0.1).map(s => ({ t: s[4] - s[3] + 2, w: s[1] - s[0] })).sort((a, b) => a.t - b.t);
    const total = spans.reduce((t, s) => t + s.w, 0);
    let acc = 0;
    for (const s of spans) { acc += s.w; if (acc >= total / 2) { thick = s.t; break; } }
  }
  const sc = scaleFor(W, thick);
  // The wall colour is strong evidence by itself: shorter pieces (between windows) count as wall lines.
  if (keyMask) sc.minLen = Math.max(Math.round(W * 0.02), Math.round(3 * sc.thickness));
  // A gap along a wall line that is mostly pale (white or grey frame, glass) is a window: part of the wall, however wide.
  // Doorways show the floor instead. Sampled along the line and a little to either side of it.
  const isWindow = (horiz, c, a, b) => {
    let bright = 0, n = 0;
    const off = Math.max(1, Math.round(sc.thickness / 3));
    for (let t = a + 2; t < b - 2; t += 2) for (const o of [-off, 0, off]) {
      const x = Math.round(horiz ? t : c + o), y = Math.round(horiz ? c + o : t);
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      n++;
      // Pale and greyish: glass, frames and sills (in night scenes these sit around 120-170 rather than near-white).
      const g = gray[y * W + x];
      if (g >= 190 || (g >= 140 && (!rgb || (() => { const i = (y * W + x) * 4, mx = Math.max(rgb[i], rgb[i + 1], rgb[i + 2]), mn = Math.min(rgb[i], rgb[i + 1], rgb[i + 2]); return mx === 0 || (mx - mn) / mx <= 0.3; })()))) bright++;
    }
    if (n > 0 && bright / n >= 0.5) return true;
    // Otherwise: a doorway shows the same floor as one side of it; a window (glass, frame) matches neither side.
    const col = (x, y) => rgb ? [rgb[(y * W + x) * 4], rgb[(y * W + x) * 4 + 1], rgb[(y * W + x) * 4 + 2]] : [gray[y * W + x], gray[y * W + x], gray[y * W + x]];
    // The typical colour along a line (median per channel), so a thin door-swing arc crossing the gap doesn't count.
    const mean = o => {
      const ch = [[], [], []];
      for (let t = a + 3; t < b - 3; t += 2) {
        const x = Math.round(horiz ? t : c + o), y = Math.round(horiz ? c + o : t);
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        const v = col(x, y); ch[0].push(v[0]); ch[1].push(v[1]); ch[2].push(v[2]);
      }
      if (!ch[0].length) return null;
      return ch.map(l => l.sort((p, q) => p - q)[Math.floor(l.length / 2)]);
    };
    const side = Math.round(sc.thickness * 2 + 4);
    const on = mean(0), s1 = mean(-side), s2 = mean(side);
    if (!on || !s1 || !s2) return false;
    const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    return dist(on, s1) > 45 && dist(on, s2) > 45;
  };
  // A door's swing drawn in the wall colour: wall-coloured pixels beside the gap, away from the wall line and from the
  // walls at the gap's ends (a diagonal leaf or arc). Windows have none. Only with a colour key.
  const hasLeaf = (horiz, c, a, b) => {
    if (!keyMask) return false;
    const t = Math.max(2, Math.round(sc.thickness)), len = b - a;
    let n = 0;
    for (let u = Math.round(a + t); u < b - t; u++) for (const sgn of [-1, 1]) for (let o = t; o <= len; o++) {
      const x = horiz ? u : Math.round(c + sgn * o), y = horiz ? Math.round(c + sgn * o) : u;
      if (x >= 0 && y >= 0 && x < W && y < H && keyMask[y * W + x]) n++;
    }
    return n >= len * 0.6;
  };
  const joinCollinear = (segs, d, horiz) => {
    const lines = [];
    for (const s of [...segs].sort((p, q) => p[2] - q[2] || p[0] - q[0])) {
      const ln = lines.find(l => Math.abs(l[0][2] - s[2]) <= d);
      if (ln) ln.push(s); else lines.push([s]);
    }
    const walls = [];
    for (const ln of lines) {
      ln.sort((p, q) => p[0] - q[0]);
      const c = ln.reduce((t, s) => t + s[2], 0) / ln.length;
      let cur = [ln[0][0], ln[0][1]];
      for (const s of ln.slice(1)) {
        const gap = s[0] - cur[1];
        if (gap <= sc.doorMin || (gap <= sc.windowMax && isWindow(horiz, c, cur[1], s[0]) && !hasLeaf(horiz, c, cur[1], s[0]))) { cur[1] = Math.max(cur[1], s[1]); continue; }
        walls.push([cur[0], cur[1], c]);
        cur = [s[0], s[1]];
      }
      walls.push([cur[0], cur[1], c]);
    }
    return walls;
  };
  const h = joinCollinear(mergeParallel(runs(mH, true, sc.minLen), sc.face), sc.line, true);
  const v = joinCollinear(mergeParallel(runs(mV, false, sc.minLen), sc.face), sc.line, false);
  const segs = [...h.map(([a, b, y]) => [a, y, b, y]), ...v.map(([a, b, x]) => [x, a, x, b])];
  const near = (p, s, tol = sc.reach) => {
    const [x, y] = p, [x1, y1, x2, y2] = s;
    return y1 === y2 ? (x >= Math.min(x1, x2) - tol && x <= Math.max(x1, x2) + tol && Math.abs(y - y1) <= tol)
      : (y >= Math.min(y1, y2) - tol && y <= Math.max(y1, y2) + tol && Math.abs(x - x1) <= tol);
  };
  // Keep long lines, and shorter ones that connect to other walls (a short stub touching at one end, like a shelf, goes).
  // A piece's length counts the whole line it sits on: pieces separated only by door- or window-sized gaps form one
  // chain (an outer wall broken by dark windows is still one long wall).
  const chainLen = s => {
    const horiz = s[1] === s[3], c = horiz ? s[1] : s[0];
    const same = segs.filter(o => (o[1] === o[3]) === horiz && Math.abs((horiz ? o[1] : o[0]) - c) <= sc.line)
      .map(o => horiz ? [Math.min(o[0], o[2]), Math.max(o[0], o[2])] : [Math.min(o[1], o[3]), Math.max(o[1], o[3])]).sort((p, q) => p[0] - q[0]);
    const me = horiz ? [Math.min(s[0], s[2]), Math.max(s[0], s[2])] : [Math.min(s[1], s[3]), Math.max(s[1], s[3])];
    let lo = me[0], hi = me[1], grew = true;
    while (grew) {
      grew = false;
      for (const [a, b] of same) {
        if (a <= hi + sc.doorMax && b >= lo - sc.doorMax && (a < lo || b > hi)) { lo = Math.min(lo, a); hi = Math.max(hi, b); grew = true; }
      }
    }
    return hi - lo;
  };
  const keep = segs.filter((s, i) => {
    const len = Math.max(Math.abs(s[2] - s[0]) + Math.abs(s[3] - s[1]), chainLen(s));
    const links = [[s[0], s[1]], [s[2], s[3]]].filter(p => segs.some((o, j) => j !== i && near(p, o))).length;
    return len >= W * 0.25 || links === 2 || (links === 1 && len >= W * 0.06);
  });
  const out = splitDoors(tidy(keep, W, sc), sc);
  if (keyMask) {
    // How much of the wall colour the straight walls explain: low for a cave whose curved edges only touch straight
    // lines here and there. Then trace the colour's outlines as they are instead.
    const len = [...out.walls, ...out.doors].reduce((t, [x1, y1, x2, y2]) => t + Math.hypot(x2 - x1, y2 - y1), 0);
    const explained = len / (coverage * W * H / Math.max(2, sc.thickness));
    if (explained < NATURAL_BELOW) return auto ? { walls: [], doors: [], scale: sc, mode: "rejected", coverage } : naturalWalls(keyMask, W, H, coverage);
    out.explained = Math.round(explained * 100) / 100;
  }
  return { ...out, scale: sc, mode, coverage: Math.round(coverage * 1000) / 1000 };
}

const asLine = s => s[1] === s[3]
  ? { h: true, c: s[1], a: Math.min(s[0], s[2]), b: Math.max(s[0], s[2]) }
  : { h: false, c: s[0], a: Math.min(s[1], s[3]), b: Math.max(s[1], s[3]) };
const lineSeg = l => l.h ? [l.a, l.c, l.b, l.c] : [l.c, l.a, l.c, l.b];

/**
 * A door gap that a wall runs into part-way along is really two doorways, one into each room: split it there
 * (a piece too short to be a door is wall).
 */
export function splitDoors({ walls, doors }, sc) {
  const W = walls.map(asLine), outW = [...walls], outD = [];
  for (const d of doors) {
    const l = asLine(d), cuts = W
      .filter(o => o.h !== l.h && o.c > l.a + sc.line && o.c < l.b - sc.line && o.a <= l.c + sc.line && o.b >= l.c - sc.line)
      .map(o => o.c).sort((x, y) => x - y);
    if (!cuts.length) { outD.push(d); continue; }
    const marks = [l.a, ...cuts, l.b];
    for (let i = 0; i + 1 < marks.length; i++) {
      const piece = lineSeg({ h: l.h, c: l.c, a: marks[i], b: marks[i + 1] });
      (marks[i + 1] - marks[i] >= sc.doorMin ? outD : outW).push(piece);
    }
  }
  return { walls: outW, doors: outD };
}


/**
 * Outline polygons of a set of grid cells, simplified: [{points: [x, y, x, y…], hole}] in pixels. Outer edges run
 * clockwise on screen; holes (cells of something else enclosed by the set) the other way.
 */
export function cellOutlines(inSet, C, R, cell, W, H) {
  const has = (r, c) => r >= 0 && c >= 0 && r < R && c < C && inSet(r * C + c);
  const next = new Map(), key = (x, y) => y * (C + 1) + x;
  const add = (x1, y1, x2, y2) => { const k = key(x1, y1); if (!next.has(k)) next.set(k, []); next.get(k).push([x2, y2]); };
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    if (!has(r, c)) continue;
    if (!has(r - 1, c)) add(c, r, c + 1, r);
    if (!has(r, c + 1)) add(c + 1, r, c + 1, r + 1);
    if (!has(r + 1, c)) add(c + 1, r + 1, c, r + 1);
    if (!has(r, c - 1)) add(c, r + 1, c, r);
  }
  const eps = cell * 0.9, out = [];
  const rdp = pts => {
    if (pts.length < 3) return pts;
    const [ax, ay] = pts[0], [bx, by] = pts[pts.length - 1], L = Math.hypot(bx - ax, by - ay);
    let far = 0, fi = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const d = L ? Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / L : Math.hypot(pts[i][0] - ax, pts[i][1] - ay);
      if (d > far) { far = d; fi = i; }
    }
    return far <= eps ? [pts[0], pts[pts.length - 1]] : [...rdp(pts.slice(0, fi + 1)).slice(0, -1), ...rdp(pts.slice(fi))];
  };
  for (const [k0, list] of next) while (list.length) {
    const loop = [[k0 % (C + 1), Math.floor(k0 / (C + 1))]];
    let [x, y] = list.pop();
    while (!(x === loop[0][0] && y === loop[0][1])) {
      loop.push([x, y]);
      const l = next.get(key(x, y));
      if (!l?.length) break;
      [x, y] = l.pop();
    }
    if (loop.length < 4) continue;
    const px = loop.map(([gx, gy]) => [Math.min(W, gx * cell), Math.min(H, gy * cell)]);
    let area = 0;
    for (let i = 0; i < px.length; i++) { const a = px[i], b = px[(i + 1) % px.length]; area += a[0] * b[1] - b[0] * a[1]; }
    if (Math.abs(area) / 2 < cell * cell * 4) continue;   // specks
    const mid = Math.floor(px.length / 2);
    const simple = [...rdp(px.slice(0, mid + 1)).slice(0, -1), ...rdp([...px.slice(mid), px[0]]).slice(0, -1)];
    if (simple.length < 3) continue;
    out.push({ points: simple.flat().map(Math.round), hole: area < 0 });
  }
  return out;
}

/** Thin a 0/1 grid to one-cell-wide lines in place (Zhang-Suen). */
function thin(g, C, R) {
  const at = (r, c) => r >= 0 && c >= 0 && r < R && c < C ? g[r * C + c] : 0;
  let changed = true;
  while (changed) {
    changed = false;
    for (const step of [0, 1]) {
      const del = [];
      for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
        if (!g[r * C + c]) continue;
        const p = [at(r - 1, c), at(r - 1, c + 1), at(r, c + 1), at(r + 1, c + 1), at(r + 1, c), at(r + 1, c - 1), at(r, c - 1), at(r - 1, c - 1)];
        const b = p.reduce((t, v) => t + v, 0);
        if (b < 2 || b > 6) continue;
        let a = 0; for (let i = 0; i < 8; i++) if (!p[i] && p[(i + 1) % 8]) a++;
        if (a !== 1) continue;
        if (step === 0 ? (p[0] && p[2] && p[4]) || (p[2] && p[4] && p[6]) : (p[0] && p[2] && p[6]) || (p[0] && p[4] && p[6])) continue;
        del.push(r * C + c);
      }
      for (const k of del) g[k] = 0;
      if (del.length) changed = true;
    }
  }
}

/**
 * Walls of a natural place (cave walls, rock, cliff and hedge edges) from a colour-key mask: the outline of every
 * sizeable patch of the wall colour, simplified into straight pieces at any angle. No doors: openings stay open.
 */
export function naturalWalls(mask, W, H, coverage = 0) {
  const sc = scaleFor(W, bandThickness(mask, W, H));
  const cs = 4, C = Math.ceil(W / cs), R = Math.ceil(H / cs);
  let grid = new Uint8Array(C * R);
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    let n = 0;
    for (let y = r * cs; y < Math.min(H, r * cs + cs); y++) for (let x = c * cs; x < Math.min(W, c * cs + cs); x++) n += mask[y * W + x];
    if (n >= 4) grid[r * C + c] = 1;
  }
  // Close small gaps in the wall colour (texture, highlights), then drop specks (rocks, props in the colour).
  const morph = (g, grow) => {
    const out = new Uint8Array(C * R);
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      let v = grow ? 0 : 1;
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        const rr = Math.min(R - 1, Math.max(0, r + dr)), cc = Math.min(C - 1, Math.max(0, c + dc));
        v = grow ? (v | g[rr * C + cc]) : (v & g[rr * C + cc]);
      }
      out[r * C + c] = v;
    }
    return out;
  };
  grid = morph(morph(grid, true), false);
  const seen = new Uint8Array(C * R), minCells = Math.max(30, Math.round((W * 0.05 / cs) * Math.max(2, sc.thickness / cs)));
  for (let start = 0; start < C * R; start++) {
    if (!grid[start] || seen[start]) continue;
    const comp = [start], stack = [start]; seen[start] = 1;
    while (stack.length) {
      const k = stack.pop(), r = Math.floor(k / C), c = k % C;
      for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const rr = r + dr, cc = c + dc, kk = rr * C + cc;
        if (rr < 0 || cc < 0 || rr >= R || cc >= C || seen[kk] || !grid[kk]) continue;
        seen[kk] = 1; stack.push(kk); comp.push(kk);
      }
    }
    if (comp.length < minCells) for (const k of comp) grid[k] = 0;
  }
  // Centre lines: thin the wall colour to a one-cell skeleton (Zhang-Suen), then follow it from end to end.
  thin(grid, C, R);
  const at = (r, c) => r >= 0 && c >= 0 && r < R && c < C && grid[r * C + c] === 1;
  const N8 = [[-1, 0], [-1, 1], [0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1]];
  // A diagonal step counts only where no side step reaches the same cell, so staircases read as plain lines, not junctions.
  const nbs = k => {
    const r = Math.floor(k / C), c = k % C, out = [];
    for (const [dr, dc] of N8) {
      if (!at(r + dr, c + dc)) continue;
      if (dr && dc && (at(r + dr, c) || at(r, c + dc))) continue;
      out.push((r + dr) * C + c + dc);
    }
    return out;
  };
  const used = new Set(), ek = (a, b) => a < b ? a * C * R + b : b * C * R + a;
  const lines = [];
  const walk = (from, to) => {
    const path = [from, to]; used.add(ek(from, to));
    let prev = from, cur = to;
    for (;;) {
      const nx = nbs(cur);
      if (nx.length !== 2) break;
      const next = nx[0] === prev ? nx[1] : nx[0];
      if (used.has(ek(cur, next))) break;
      used.add(ek(cur, next)); path.push(next); prev = cur; cur = next;
    }
    lines.push(path);
  };
  for (let k = 0; k < C * R; k++) if (grid[k] && nbs(k).length !== 2) for (const n of nbs(k)) if (!used.has(ek(k, n))) walk(k, n);
  for (let k = 0; k < C * R; k++) if (grid[k]) for (const n of nbs(k)) if (!used.has(ek(k, n))) walk(k, n);   // loops
  // Simplify each line (Ramer-Douglas-Peucker); drop short scraps and small closed loops (boulders, props).
  const eps = Math.max(6, W * 0.007);
  const rdp = pts => {
    if (pts.length < 3) return pts;
    const [ax, ay] = pts[0], [bx, by] = pts[pts.length - 1], L = Math.hypot(bx - ax, by - ay);
    let far = 0, fi = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const d = L ? Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / L : Math.hypot(pts[i][0] - ax, pts[i][1] - ay);
      if (d > far) { far = d; fi = i; }
    }
    return far <= eps ? [pts[0], pts[pts.length - 1]] : [...rdp(pts.slice(0, fi + 1)).slice(0, -1), ...rdp(pts.slice(fi))];
  };
  // Judge each connected stretch of skeleton whole: drop short scraps and small closed shapes (boulders, props).
  const comp = new Int32Array(C * R).fill(-1), info = [];
  for (let k0 = 0; k0 < C * R; k0++) {
    if (!grid[k0] || comp[k0] >= 0) continue;
    const id = info.length, st = [k0]; comp[k0] = id;
    let n = 0, x0 = C, x1 = 0, y0 = R, y1 = 0, ends = 0;
    while (st.length) {
      const k = st.pop(), r = Math.floor(k / C), c = k % C, nb = nbs(k);
      n++; x0 = Math.min(x0, c); x1 = Math.max(x1, c); y0 = Math.min(y0, r); y1 = Math.max(y1, r);
      if (nb.length === 1) ends++;
      for (const kk of nb) if (comp[kk] < 0) { comp[kk] = id; st.push(kk); }
    }
    const span = Math.max(x1 - x0, y1 - y0) * cs;
    info.push({ keep: n * cs >= W * 0.04 && !(ends === 0 && span < W * 0.07) && span >= W * 0.025 });
  }
  const walls = [];
  const P = k => [(k % C + 0.5) * cs, (Math.floor(k / C) + 0.5) * cs];
  for (const path of lines) {
    if (!info[comp[path[0]]].keep) continue;
    const pts = path.map(P);
    const closed = path[0] === path.at(-1);
    const mid = Math.floor(pts.length / 2);
    for (const part of closed && pts.length > 3 ? [pts.slice(0, mid + 1), pts.slice(mid)] : [pts]) {
      const q = rdp(part);
      for (let i = 1; i < q.length; i++) walls.push([q[i - 1][0], q[i - 1][1], q[i][0], q[i][1]].map(Math.round));
    }
  }
  return { walls, doors: [], scale: sc, mode: "natural", coverage: Math.round(coverage * 1000) / 1000 };
}

/**
 * Clean up detected walls so they behave as walls in Foundry:
 *  1. the two faces of a thick wall (parallel, overlapping, close together) become one wall;
 *  2. each wall end within reach of a crossing wall is snapped onto it, closing corners and T-junctions;
 *  3. pieces along the same line are joined; a door-sized gap between them becomes a door;
 *  4. a door-sized gap between a free wall end and the wall it points at (a doorway beside a corner) becomes a door.
 * @param {number[][]} segs  axis-aligned segments [x1, y1, x2, y2]
 * @param {number} W  picture width
 * @param {object} [sc]  sizes from scaleFor (measured wall thickness)
 */
export function tidy(segs, W, sc = scaleFor(W)) {
  const REACH = sc.reach, DOOR_MIN = sc.doorMin, DOOR_MAX = sc.doorMax, END_DOOR_MAX = sc.endDoorMax, END_WALL_MIN = sc.endWallMin, LINE = sc.line;
  let L = segs.map(s => s[1] === s[3]
    ? { h: true, c: s[1], a: Math.min(s[0], s[2]), b: Math.max(s[0], s[2]) }
    : { h: false, c: s[0], a: Math.min(s[1], s[3]), b: Math.max(s[1], s[3]) });
  // 1. (The two faces of a thick wall are already merged during detection; merging further here filled doorways.)
  // 2. Snap ends onto crossing walls.
  const free = [];
  for (const l of L) for (const end of ["a", "b"]) {
    let best = null, bd = REACH + 1;
    for (const o of L) {
      if (o.h === l.h || l.c < o.a - REACH || l.c > o.b + REACH) continue;
      const d = Math.abs(o.c - l[end]);
      if (d < bd) { bd = d; best = o; }
    }
    if (best) {
      l[end] = best.c;
      if (l.c < best.a) best.a = l.c;
      if (l.c > best.b) best.b = l.c;
    } else free.push({ l, end });
  }
  for (const l of L) if (l.a > l.b) [l.a, l.b] = [l.b, l.a];
  // 3. Join pieces on the same line; door-sized gaps between them are doors.
  const walls = [], doors = [];
  const lines = [];
  for (const l of [...L].sort((p, q) => p.c - q.c || p.a - q.a)) {
    const ln = lines.find(g => g.h === l.h && Math.abs(g.c - l.c) <= LINE);
    if (ln) ln.items.push(l); else lines.push({ h: l.h, c: l.c, items: [l] });
  }
  const seg = (h, c, a, b) => h ? [a, c, b, c] : [c, a, c, b];
  const doorAt = [];
  for (const ln of lines) {
    const items = ln.items.sort((p, q) => p.a - q.a);
    const c = items.reduce((t, l) => t + l.c, 0) / items.length;
    let cur = { a: items[0].a, b: items[0].b };
    for (const l of items.slice(1)) {
      const gap = l.a - cur.b;
      if (gap <= DOOR_MIN) { cur.b = Math.max(cur.b, l.b); continue; }
      walls.push(seg(ln.h, c, cur.a, cur.b));
      if (gap <= DOOR_MAX) { doors.push(seg(ln.h, c, cur.b, l.a)); doorAt.push({ h: ln.h, c, a: cur.b, b: l.a }); }
      cur = { a: l.a, b: l.b };
    }
    walls.push(seg(ln.h, c, cur.a, cur.b));
  }
  // 4. Doorways between a free end and the wall it points at.
  for (const { l, end } of free) {
    if (l.b - l.a < END_WALL_MIN) continue;
    const dir = end === "a" ? -1 : 1, from = l[end];
    let best = null, bd = END_DOOR_MAX + 1;
    for (const o of L) {
      if (o.h === l.h || l.c < o.a - REACH || l.c > o.b + REACH) continue;
      const d = (o.c - from) * dir;
      if (d >= DOOR_MIN && d < bd) { bd = d; best = o; }
    }
    if (!best) continue;
    const a = Math.min(from, best.c), b = Math.max(from, best.c);
    if (doorAt.some(x => x.h === l.h && Math.abs(x.c - l.c) <= LINE && x.a < b && x.b > a)) continue;
    doors.push(seg(l.h, l.c, a, b)); doorAt.push({ h: l.h, c: l.c, a, b });
  }
  const r = n => Math.round(n);
  return { walls: walls.map(s => s.map(r)), doors: doors.map(s => s.map(r)) };
}

/* ------------------------------------------------------------------ */
/*  Rooms from walls: the zones a scene's walls enclose                */
/* ------------------------------------------------------------------ */

/**
 * Split a map into rooms using its walls: walls and doors are drawn onto a fine grid as barriers, each connected open
 * area becomes a room, and rooms on either side of a door are linked. An opening with no door joins two areas into one.
 * @param {{walls: number[][], doors: number[][]}} found  segments [x1, y1, x2, y2] in map pixels (any angle)
 * @param {number} W  map width in pixels
 * @param {number} H  map height in pixels
 * @param {{cell?: number, minArea?: number, neckWidth?: number}} [o]  grid cell size; rooms smaller than minArea (fraction of the
 *   map) are dropped; openings narrower than neckPx pixels (from the measured scale) or neckWidth (fraction of the map's
 *   width, about a double door) split rooms
 * @returns {{rooms: {index, area, rects: {x,y,width,height}[], center: {x,y}, edge: boolean}[], links: [number, number][]}}
 */
export function roomsFromWalls(found, W, H, { cell = Math.max(6, Math.round(W / 160)), minArea = 0.004, neckWidth = 0.07, neckPx = null, wallPx = null, natural = false } = {}) {
  if (natural) minArea = Math.max(minArea, 0.012);
  const C = Math.ceil(W / cell), R = Math.ceil(H / cell);
  const block = new Uint8Array(C * R);
  const mark = ([x1, y1, x2, y2]) => {
    const len = Math.hypot(x2 - x1, y2 - y1), steps = Math.max(1, Math.ceil(len / (cell / 3)));
    for (let i = 0; i <= steps; i++) {
      const x = x1 + (x2 - x1) * i / steps, y = y1 + (y2 - y1) * i / steps;
      const c = Math.floor(x / cell), r = Math.floor(y / cell);
      if (c >= 0 && r >= 0 && c < C && r < R) block[r * C + c] = 1;
    }
  };
  for (const s of found.walls ?? []) mark(s);
  for (const s of found.doors ?? []) mark(s);
  // Split at narrow necks as well as walls: keep only spots at least half a doorway from any wall (the "cores" of rooms),
  // label each separate core, then grow the cores back over the open floor so every spot joins its nearest room.
  const dist = new Int32Array(C * R).fill(-1), q = [];
  for (let k = 0; k < C * R; k++) if (block[k]) { dist[k] = 0; q.push(k); }
  for (let qi = 0; qi < q.length; qi++) {
    const k = q[qi], r = Math.floor(k / C), c = k % C;
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const rr = r + dr, cc = c + dc;
      if (rr < 0 || cc < 0 || rr >= R || cc >= C) continue;
      const kk = rr * C + cc;
      if (dist[kk] < 0) { dist[kk] = dist[k] + 1; q.push(kk); }
    }
  }
  if (!q.length) dist.fill(1e6);   // no walls at all: one big area
  const neck = Math.max(2, Math.round((neckPx ?? neckWidth * W) / 2 / cell));
  const label = new Int32Array(C * R).fill(-1);
  let cores = 0;
  for (let start = 0; start < C * R; start++) {
    if (label[start] >= 0 || block[start] || dist[start] < neck) continue;
    const stack = [start]; label[start] = cores;
    while (stack.length) {
      const k = stack.pop(), r = Math.floor(k / C), c = k % C;
      for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const rr = r + dr, cc = c + dc;
        if (rr < 0 || cc < 0 || rr >= R || cc >= C) continue;
        const kk = rr * C + cc;
        if (label[kk] < 0 && !block[kk] && dist[kk] >= neck) { label[kk] = cores; stack.push(kk); }
      }
    }
    cores++;
  }
  // A closed-off area too narrow to hold a core (a closet, a narrow office) is still a room of its own.
  {
    const seen = new Uint8Array(C * R);
    for (let start = 0; start < C * R; start++) {
      if (seen[start] || block[start]) continue;
      const comp = [start], stack = [start]; seen[start] = 1;
      let cored = false;
      while (stack.length) {
        const k = stack.pop(), r = Math.floor(k / C), c = k % C;
        if (label[k] >= 0) cored = true;
        for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const rr = r + dr, cc = c + dc, kk = rr * C + cc;
          if (rr < 0 || cc < 0 || rr >= R || cc >= C || seen[kk] || block[kk]) continue;
          seen[kk] = 1; stack.push(kk); comp.push(kk);
        }
      }
      if (!cored) { for (const k of comp) label[k] = cores; cores++; }
    }
  }
  // Grow every core at the same pace over open floor (nearest core wins).
  let front = [];
  for (let k = 0; k < C * R; k++) if (label[k] >= 0) front.push(k);
  const touching = new Set();
  while (front.length) {
    const next = [];
    for (const k of front) {
      const r = Math.floor(k / C), c = k % C;
      for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const rr = r + dr, cc = c + dc;
        if (rr < 0 || cc < 0 || rr >= R || cc >= C) continue;
        const kk = rr * C + cc;
        if (block[kk]) continue;
        if (label[kk] < 0) { label[kk] = label[k]; next.push(kk); }
        else if (label[kk] !== label[k]) touching.add(label[kk] < label[k] ? `${label[kk]},${label[k]}` : `${label[k]},${label[kk]}`);
      }
    }
    front = next;
  }
  // Open ground around the buildings (a street, a yard) is one huge area: cut it into pieces about a third of the
  // map across, so a street scene gets several outdoor zones (the AI names them: sidewalk, road, alley…).
  {
    const size = new Map(), edge = new Set();
    for (let k = 0; k < C * R; k++) {
      const id = label[k]; if (id < 0) continue;
      size.set(id, (size.get(id) ?? 0) + 1);
      const r = Math.floor(k / C), c = k % C;
      if (r === 0 || c === 0 || r === R - 1 || c === C - 1) edge.add(id);
    }
    const tile = Math.max(4, Math.round(Math.max(C, R) / 3));
    for (const [id, n] of size) {
      if (natural || !edge.has(id) || n < 0.15 * C * R) continue;   // around a cave is solid rock: leave it whole
      // Pieces: the area's cells inside each tile, split further where they don't connect.
      const piece = new Int32Array(C * R).fill(-1), pieces = [];
      for (let start = 0; start < C * R; start++) {
        if (label[start] !== id || piece[start] >= 0) continue;
        const t0 = Math.floor(Math.floor(start / C) / tile) * 1000 + Math.floor((start % C) / tile);
        const cells = [start], stack = [start]; piece[start] = pieces.length;
        while (stack.length) {
          const k = stack.pop(), r = Math.floor(k / C), c = k % C;
          for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const rr = r + dr, cc = c + dc, kk = rr * C + cc;
            if (rr < 0 || cc < 0 || rr >= R || cc >= C || piece[kk] >= 0 || label[kk] !== id) continue;
            if (Math.floor(rr / tile) * 1000 + Math.floor(cc / tile) !== t0) continue;
            piece[kk] = pieces.length; stack.push(kk); cells.push(kk);
          }
        }
        pieces.push({ cells, into: null });
      }
      if (pieces.length < 2) continue;
      // Slivers (under a third of a tile) join the neighbouring piece they share the most edge with.
      const small = tile * tile / 3, root = i => { while (pieces[i].into != null) i = pieces[i].into; return i; };
      for (let pass = 0; pass < 3; pass++) for (let i = 0; i < pieces.length; i++) {
        if (pieces[i].into != null || pieces[i].cells.length >= small) continue;
        const touch = new Map();
        for (const k of pieces[i].cells) {
          const r = Math.floor(k / C), c = k % C;
          for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const rr = r + dr, cc = c + dc, kk = rr * C + cc;
            if (rr < 0 || cc < 0 || rr >= R || cc >= C || piece[kk] < 0) continue;
            const j = root(piece[kk]); if (j !== i) touch.set(j, (touch.get(j) ?? 0) + 1);
          }
        }
        const best = [...touch].sort((a, b) => b[1] - a[1])[0];
        if (best) { pieces[i].into = best[0]; pieces[best[0]].cells.push(...pieces[i].cells); }
      }
      const kept = pieces.map((_, i) => i).filter(i => pieces[i].into == null);
      if (kept.length < 2) continue;
      kept.forEach((i, n) => { const lab = n === 0 ? id : cores++; for (const k of pieces[i].cells) label[k] = lab; });
      for (let k = 0; k < C * R; k++) {
        if (piece[k] < 0) continue;
        const r = Math.floor(k / C), c = k % C;
        for (const [dr, dc] of [[1, 0], [0, 1]]) {
          const rr = r + dr, cc = c + dc, kk = rr * C + cc;
          if (rr >= R || cc >= C || piece[kk] < 0 || label[kk] === label[k]) continue;
          touching.add(label[kk] < label[k] ? `${label[kk]},${label[k]}` : `${label[k]},${label[kk]}`);
        }
      }
    }
  }
  const areas = Array.from({ length: cores }, (_, id) => ({ id, n: 0, sx: 0, sy: 0, edge: false, deep: 0 }));
  for (let k = 0; k < C * R; k++) {
    const id = label[k]; if (id < 0) continue;
    const a = areas[id], r = Math.floor(k / C), c = k % C;
    a.n++; a.sx += c; a.sy += r; if (dist[k] > a.deep) a.deep = dist[k];
    if (r === 0 || c === 0 || r === R - 1 || c === C - 1) a.edge = true;
  }
  const keepIds = new Map();
  const rooms = [];
  for (const a of areas) {
    // Too small, or a sliver: the inside of a thick wall traced on both faces (no farther from a wall than it is thick).
    if (a.n * cell * cell < minArea * W * H || a.deep < 2 || (wallPx && a.deep * cell < wallPx * 1.2)) continue;
    keepIds.set(a.id, rooms.length);
    rooms.push({ index: rooms.length, id: a.id, area: a.n * cell * cell / (W * H), edge: a.edge, rects: [], center: null });
  }
  // Rectangles: runs along each row, stacked when the same run repeats on the next rows.
  for (const room of rooms) {
    const open = new Map();   // "c0,c1" -> rect being extended
    for (let r = 0; r < R; r++) {
      const runs = [];
      let c = 0;
      while (c < C) {
        if (label[r * C + c] !== room.id) { c++; continue; }
        const s = c;
        while (c < C && label[r * C + c] === room.id) c++;
        runs.push(`${s},${c}`);
      }
      for (const [key, rect] of open) if (!runs.includes(key)) { room.rects.push(rect); open.delete(key); }
      for (const key of runs) {
        if (open.has(key)) open.get(key).height += cell;
        else { const [s, e] = key.split(",").map(Number); open.set(key, { x: s * cell, y: r * cell, width: (e - s) * cell, height: cell }); }
      }
    }
    room.rects.push(...open.values());
    for (const rc of room.rects) { rc.width = Math.min(rc.width, W - rc.x); rc.height = Math.min(rc.height, H - rc.y); }
    // A label point inside the room: the cell nearest the room's centre of mass.
    const a = areas[room.id];
    const mc = a.sx / a.n, mr = a.sy / a.n;
    let best = null, bd = Infinity;
    for (let k = 0; k < C * R; k++) if (label[k] === room.id) {
      const d = (k % C - mc) ** 2 + (Math.floor(k / C) - mr) ** 2;
      if (d < bd) { bd = d; best = k; }
    }
    room.center = { x: Math.round((best % C + 0.5) * cell), y: Math.round((Math.floor(best / C) + 0.5) * cell) };
    // Outline polygons (smoother than the stacked rectangles): the room's outer edge, and holes where something sits inside it.
    room.polys = cellOutlines(k => label[k] === room.id, C, R, cell, W, H);
  }
  // Links: rooms that meet at an opening, and rooms on either side of each door.
  const links = new Set();
  for (const key of touching) {
    const [a, b] = key.split(",").map(Number);
    const ra = keepIds.get(a), rb = keepIds.get(b);
    if (ra != null && rb != null && ra !== rb) links.add(ra < rb ? `${ra},${rb}` : `${rb},${ra}`);
  }
  const roomAt = (x, y) => {
    const c = Math.floor(x / cell), r = Math.floor(y / cell);
    if (c < 0 || r < 0 || c >= C || r >= R) return null;
    return keepIds.get(label[r * C + c]) ?? null;
  };
  for (const [x1, y1, x2, y2] of found.doors ?? []) {
    const len = Math.hypot(x2 - x1, y2 - y1) || 1, nx = -(y2 - y1) / len, ny = (x2 - x1) / len;
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
    const side = s => { for (const d of [1.5, 2.5, 3.5]) { const r = roomAt(mx + nx * d * cell * s, my + ny * d * cell * s); if (r != null) return r; } return null; };
    const a = side(1), b = side(-1);
    if (a != null && b != null && a !== b) links.add(a < b ? `${a},${b}` : `${b},${a}`);
  }
  // A room with no door found (doors drawn shut, or hidden by the art) still has a way in: link it to the room it
  // shares the most wall with, preferring rooms indoors.
  {
    const linked = new Set([...links].flatMap(k => k.split(",").map(Number)));
    const span = 3;
    for (const room of rooms) {
      if (linked.has(room.index)) continue;
      const share = new Map();
      for (let k = 0; k < C * R; k++) {
        if (label[k] !== room.id) continue;
        const r = Math.floor(k / C), c = k % C;
        for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          if (!block[(r + dr) * C + (c + dc)] || r + dr < 0 || c + dc < 0 || r + dr >= R || c + dc >= C) continue;
          for (let d = 2; d <= span; d++) {
            const rr = r + dr * d, cc = c + dc * d;
            if (rr < 0 || cc < 0 || rr >= R || cc >= C) break;
            const kk = rr * C + cc;
            if (block[kk]) continue;
            const other = keepIds.get(label[kk]);
            if (other != null && other !== room.index) share.set(other, (share.get(other) ?? 0) + (rooms[other].edge ? 1 : 3));
            break;
          }
        }
      }
      const best = [...share].sort((a, b) => b[1] - a[1])[0];
      if (best) { const [a, b] = [room.index, best[0]].sort((x, y) => x - y); links.add(`${a},${b}`); linked.add(a); linked.add(b); }
    }
  }
  return { rooms: rooms.map(({ id, ...r }) => r), links: [...links].map(k => k.split(",").map(Number)) };
}
