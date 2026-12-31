/**
 * Maps from a floor plan (the AI path only): one text-AI request plans the place on a 5-foot grid, rules/floorplan.mjs
 * repairs the plan, and the scene is built straight from it, exact by construction: walls as joined centre lines,
 * doors (normal, locked, secret) as door walls with a sound, windows that stop movement but not sight or light, a light
 * per source by kind plus daylight through the windows for the time of day (with the scene's darkness to match), and
 * one zone per room, adjacent through its doors. The walls are marked generated, and the plan is kept on the scene
 * (flags.mta20.builder.plan) so Redo walls rebuilds them from it. The picture, for now, is a plain layout drawn here
 * (painting over it comes later). Places that aren't buildings keep their rooms as zones with no walls.
 * Zones come from the same plan everywhere on the AI path: indoors a zone per room, adjacent through doors and
 * openings; outdoors and in the Umbra the plan's areas, covering the map, with cover and terrain notes and only the
 * walls it lists, so walls and zones always agree. Used when a map is generated with Walls or Zones ticked (the Scene
 * Builder, the AI Game Master and the Journal Builder alike): the layout drawn here goes to the picture model, which paints
 * over it (image to image), and a drift check measures how many of the plan's walls the painting kept, warning the
 * Storyteller when it strayed. With neither box ticked, maps are painted as before. Rezone and Redo walls on such a scene
 * rebuild from the plan. Maps people bring keep reading their picture as before.
 */
import * as FP from "../rules/floorplan.mjs";
import { t } from "../i18n.mjs";

const CELL = 100;   // pixels per 5-foot square
/** A square of outside drawn around every plan, so the outer walls and windows are never cut by the picture's edge. */
export const PAD = 1;
const DIR = "mta20-maps";
const ZONE_COLORS = ["#e8b04a", "#5ab0e8", "#8be85a", "#e85a8b", "#b05ae8", "#5ae8c8", "#e8775a", "#c8e85a"];
const OUTDOOR = { road: "#3a3a3d", street: "#3a3a3d", pavement: "#55524c", sidewalk: "#55524c", alley: "#34312e", water: "#21384a", pond: "#21384a", river: "#21384a", grass: "#34492b", lawn: "#34492b", park: "#34492b", garden: "#3a4a2c", roof: "#4a3b35", dock: "#4d4234", default: "#3b3a33" };
const FLOOR = { hall: "#5b5348", corridor: "#4f4a43", kitchen: "#6a6152", bath: "#56656b", bedroom: "#5e5048", study: "#544a3e", library: "#4e4134", vault: "#3f3f44", shop: "#5d5546", office: "#525558", default: "#575048" };

export const PLAN_RULES = `# Task: a floor plan for a battle map (Mage: The Ascension), on a grid of 5-foot squares
Plan the place described, as it would be built or laid out: realistic sizes (a bedroom about 3 by 3 squares, a corridor 1 or 2 wide, a hall 6 or more, a street 4 to 8 wide).
- "width_cells", "height_cells": the grid, at most 40 by 40.
- "kind": "interior" for a building or any walled place; "exterior" for open ground (a street, a park, a rooftop, a dock); "umbra" for spirit realms and dreams.
- "rooms": the zones. Indoors, each room; outdoors and in the Umbra, each area that plays differently (the road, the pavement, the alley mouth, the pond, the shrubbery). Each is one rectangle, or two or three touching rectangles for an L or T shape: x, y (top-left square, from 0), w, h. Zones must not overlap. Outdoors they should cover the whole map. "notes": cover and terrain (e.g. "parked cars give cover", "deep water", "slippery roof tiles"); "type": what it is (hall, kitchen, road, garden…).
- Indoors: leave a square or two of outside around the building. "doors": a, b (room names; b may be "outside"), and x, y: a square in room a beside the shared wall. kind: "normal", "locked", "secret", or "opening" for an archway or gap with no door. Every room needs a way in, and the building a way in from outside. "windows": room and x, y: a square of that room on an outside wall.
- Outdoors: "walls" only for the few things that block movement and sight: a fence, a hedge, a building's side, as straight lines along the grid (x1, y1, x2, y2 on square corners). No doors or windows outdoors.
- "lights": room, type ("lamp", "fireplace", "fluorescent", "candle"), x, y inside the zone.
- "time_of_day": "day", "dusk", "night" or "dawn".
`;
const PLAN_RULES_END = "Return JSON.";
export const PLAN_SCHEMA = {
  type: "object", additionalProperties: false, required: ["name", "width_cells", "height_cells", "kind", "time_of_day", "rooms", "doors", "windows", "walls", "lights"],
  properties: {
    name: { type: "string" }, width_cells: { type: "integer" }, height_cells: { type: "integer" },
    kind: { type: "string", enum: FP.KINDS }, time_of_day: { type: "string", enum: FP.TIMES },
    rooms: { type: "array", items: { type: "object", additionalProperties: false, required: ["name", "type", "notes", "rects"], properties: { name: { type: "string" }, type: { type: "string" }, notes: { type: "string" },
      rects: { type: "array", items: { type: "object", additionalProperties: false, required: ["x", "y", "w", "h"], properties: { x: { type: "integer" }, y: { type: "integer" }, w: { type: "integer" }, h: { type: "integer" } } } } } } },
    doors: { type: "array", items: { type: "object", additionalProperties: false, required: ["a", "b", "x", "y", "kind"], properties: { a: { type: "string" }, b: { type: "string" }, x: { type: "integer" }, y: { type: "integer" }, kind: { type: "string", enum: FP.DOOR_KINDS } } } },
    windows: { type: "array", items: { type: "object", additionalProperties: false, required: ["room", "x", "y"], properties: { room: { type: "string" }, x: { type: "integer" }, y: { type: "integer" } } } },
    walls: { type: "array", items: { type: "object", additionalProperties: false, required: ["x1", "y1", "x2", "y2"], properties: { x1: { type: "integer" }, y1: { type: "integer" }, x2: { type: "integer" }, y2: { type: "integer" } } } },
    lights: { type: "array", items: { type: "object", additionalProperties: false, required: ["room", "type", "x", "y"], properties: { room: { type: "string" }, type: { type: "string", enum: FP.LIGHT_KINDS }, x: { type: "integer" }, y: { type: "integer" } } } }
  }
};

/** Ask the text AI for a plan and repair it. Returns { plan, raw, cost, usage }. */
export async function askPlan(description, { signal = null } = {}) {
  const { generateStructured } = await import("../ai/providers.mjs");
  const res = await generateStructured({ system: [PLAN_RULES + PLAN_RULES_END], name: "floor_plan", schema: PLAN_SCHEMA, maxTokens: 4000, signal, feature: "Scene Builder", prompt: `Place: ${description}` });
  // Repaired, then trimmed to the building (the AI often leaves empty squares of outside around it).
  return { plan: FP.trimPlan(FP.normalizePlan(res.data ?? {})).plan, raw: res.data, cost: res.cost ?? null, res };
}

/** Wall data for a plan on a scene whose map starts at (dx, dy). Every wall is marked generated. */
export function planWalls(plan, dx = 0, dy = 0) {
  dx += PAD * CELL; dy += PAD * CELL;
  const S = CONST.EDGE_SENSE_TYPES, M = CONST.WALL_MOVEMENT_TYPES, flags = { mta20: { generated: true, plan: true } };
  return FP.planSegments(plan).map(s => {
    const c = s.c.map((v, i) => Math.round(v * CELL + (i % 2 ? dy : dx)));
    if (s.kind === "door") return { c, door: s.door === "secret" ? CONST.WALL_DOOR_TYPES.SECRET : CONST.WALL_DOOR_TYPES.DOOR,
      ds: s.door === "locked" ? CONST.WALL_DOOR_STATES.LOCKED : CONST.WALL_DOOR_STATES.CLOSED, doorSound: s.door === "secret" ? "stoneBasic" : "woodBasic", flags };
    if (s.kind === "window") return { c, move: M.NORMAL, sight: S.NONE, light: S.NONE, sound: S.LIMITED, flags: { mta20: { ...flags.mta20, window: true } } };
    return { c, flags };
  });
}

/** Light data: each source by kind, and daylight through each window for the time of day. */
export function planLights(plan, dx = 0, dy = 0, per = 1) {
  dx += PAD * CELL; dy += PAD * CELL;
  const at = (x, y) => ({ x: Math.round(x * CELL + dx), y: Math.round(y * CELL + dy) });
  const src = plan.lights.map(l => { const p = FP.LIGHT_PRESETS[l.kind]; return { ...at(l.x + 0.5, l.y + 0.5), config: { color: p.color, dim: p.dim * 5 * per, bright: p.bright * 5 * per, alpha: 0.45, animation: p.animation ?? { type: null } }, flags: { mta20: { kind: l.kind, plan: true } } }; });
  const day = FP.DAYLIGHT[plan.time] ?? FP.DAYLIGHT.night;
  const win = plan.kind === "interior" ? plan.windows.map(w => { const [x, y] = FP.windowLightAt(plan, w); return { ...at(x, y), config: { color: day.window.color, dim: day.window.dim * 5 * per, bright: day.window.bright * 5 * per, alpha: day.window.alpha, animation: { type: null } }, flags: { mta20: { kind: "daylight", plan: true } } }; }) : [];
  return [...src, ...win];
}

/** Zone Regions: one per room, named, adjacent through its doors (shown only while the Regions layer is active). */
export function planRegions(plan, dx = 0, dy = 0) {
  dx += PAD * CELL; dy += PAD * CELL;
  const adj = FP.adjacency(plan);
  return plan.rooms.map((r, i) => ({ name: r.name, color: ZONE_COLORS[i % ZONE_COLORS.length], visibility: CONST.REGION_VISIBILITY.LAYER,
    shapes: FP.roomRects(r.cells).map(q => ({ type: "rectangle", x: q.x * CELL + dx, y: q.y * CELL + dy, width: q.w * CELL, height: q.h * CELL, rotation: 0 })),
    flags: { mta20: { zone: { crowd: false, notes: r.notes || r.type, adjacent: adj[i] } } } }));
}

/** The plain layout picture: floors by room type, walls, doors and windows drawn from the plan (a placeholder background). */
export async function drawLayout(plan, { reference = false } = {}) {
  const W = (plan.cols + 2 * PAD) * CELL, H = (plan.rows + 2 * PAD) * CELL;
  const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  const g = cv.getContext("2d");
  g.fillStyle = plan.kind === "umbra" ? "#1c1530" : plan.kind === "exterior" ? "#2d3a26" : "#24211d"; g.fillRect(0, 0, W, H);
  g.translate(PAD * CELL, PAD * CELL);
  for (const r of plan.rooms) {
    const base = FLOOR[Object.keys(FLOOR).find(k => r.type.toLowerCase().includes(k)) ?? "default"];
    g.fillStyle = plan.kind === "interior" ? base : OUTDOOR[Object.keys(OUTDOOR).find(k => `${r.type} ${r.name}`.toLowerCase().includes(k)) ?? "default"];
    for (const q of FP.roomRects(r.cells)) g.fillRect(q.x * CELL, q.y * CELL, q.w * CELL, q.h * CELL);
  }
  // A faint floorboard texture: thin lines every half square.
  g.strokeStyle = "rgba(0,0,0,0.12)"; g.lineWidth = 1;
  for (let y = -PAD * CELL; y < H; y += CELL / 2) { g.beginPath(); g.moveTo(-PAD * CELL, y); g.lineTo(W, y); g.stroke(); }
  const line = (c, color, width, dash = []) => { g.strokeStyle = color; g.lineWidth = width; g.setLineDash(dash); g.lineCap = "square"; g.beginPath(); g.moveTo(c[0] * CELL, c[1] * CELL); g.lineTo(c[2] * CELL, c[3] * CELL); g.stroke(); g.setLineDash([]); };
  for (const s of FP.planSegments(plan)) {
    if (s.kind === "wall") line(s.c, "#141210", 14);
    else if (s.kind === "window") { line(s.c, "#141210", 14); line(s.c, reference ? "#6f8796" : "#9fd4ff", reference ? 3 : 6); }
    // Doors look alike, locked or not (the players shouldn't see which are locked); a secret door looks like wall. For the
    // picture model a door is just a gap in the wall (no coloured mark that could show through the painting).
    else if (s.door === "secret") line(s.c, "#141210", 14);
    else if (!reference) line(s.c, "#7a5230", 8);
  }
  const blob = await new Promise(r => cv.toBlob(r, "image/webp", 0.9));
  return { blob, width: W, height: H };
}

/**
 * Build a scene from a repaired plan. Returns the scene. name: the scene's name; description: kept on the scene.
 */
export async function buildPlanScene(plan, { name = "", description = "", mood = false, signal = null, background = null, walls = true, zones = true, builder = {} } = {}) {
  if (!game.user.isGM) throw new Error(t("MTA20.SceneBuilder.Error.GmOnlySave"));
  const { storeImage } = await import("../ai/images.mjs");
  const { mapGrid } = await import("./scene-builder.mjs");
  const label = String(name || plan.name || description || t("MTA20.SceneBuilder.DefaultSceneName")).slice(0, 60);
  const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "map";
  // The painted picture (stretched over the plan's area), or the plain layout drawn here.
  const pic = background ? { width: (plan.cols + 2 * PAD) * CELL, height: (plan.rows + 2 * PAD) * CELL } : await drawLayout(plan);
  const path = background ?? await storeImage(pic.blob, DIR, `${slug}-${Date.now().toString(36)}-plan.webp`);
  const day = FP.DAYLIGHT[plan.time] ?? FP.DAYLIGHT.night;
  const keep = { ...plan, rooms: plan.rooms.map(r => ({ ...r, cells: [...r.cells] })) };
  const data = {
    name: label, background: { src: path }, backgroundColor: String(game.settings.get("mta20", "sceneColor") || "#000000"),
    width: pic.width, height: pic.height, padding: 0, grid: { ...mapGrid(true), size: CELL, distance: 5, units: "ft" },
    environment: { darknessLevel: day.darkness }, tokenVision: false,
    flags: { mta20: { zones: plan.rooms.length > 0, fit: true, builder: { ...builder, fromPlan: true, plan: keep, description, aligned: true, widthFeet: (plan.cols + 2 * PAD) * 5, wallMode: "plan" } } }
  };
  // An eye-level mood picture (paid, only when asked and a picture AI is set up): atmosphere, not a map, so it needn't match the walls.
  if (mood && description) {
    const I = await import("../ai/images.mjs");
    if (I.imagesReady()) try {
      const m = await I.generateImages({ prompt: `Cinematic eye-level view, no text. ${description}`, n: 1, signal, feature: "Scene Builder" });
      if (m.images?.[0]) data.flags.mta20.mood = { src: await storeImage(await (await fetch(m.images[0].src)).blob(), DIR, `${slug}-${Date.now().toString(36)}-mood.webp`) };
    } catch (err) { if (err?.kind === "cancelled") throw err; console.warn("mta20 | plan mood picture", err); }
  }
  const draft = new Scene.implementation(data);
  const { sceneX, sceneY } = draft.getDimensions();
  data.walls = walls ? planWalls(plan, sceneX, sceneY) : [];
  data.lights = planLights(plan, sceneX, sceneY, 1);
  data.regions = zones ? planRegions(plan, sceneX, sceneY) : [];
  data.flags.mta20.zones = zones && plan.rooms.length > 0;
  data.flags.mta20.builder.areas = plan.rooms.map(r => ({ name: r.name, points: [...r.cells].slice(0, 8).map(c => { const [x, y] = c.split(",").map(Number); return { x: (x + PAD + 0.5) * CELL + sceneX, y: (y + PAD + 0.5) * CELL + sceneY }; }) }));
  const scene = await Scene.implementation.create(data);
  const level = scene.levels?.get?.(scene.initialLevel) ?? scene.levels?.contents?.[0];
  if (level) await level.update({ "background.src": path });
  return scene;
}

/** A plan kept on a scene, as a plan again (cells as Sets). */
export function storedPlan(scene) {
  const p = scene?.getFlag("mta20", "builder")?.plan;
  return p ? { ...p, rooms: p.rooms.map(r => ({ ...r, cells: new Set(r.cells) })) } : null;
}

/** Plan and build in one go (the Scene Builder's button, the AI Game Master). Returns { scene, plan, cost }. */
export async function planScene(description, { name = "", signal = null, mood = false } = {}) {
  const { plan, cost } = await askPlan(description, { signal });
  if (!plan.rooms.length) throw new Error(t("MTA20.FloorPlan.Error.NoRooms"));
  const scene = await buildPlanScene(plan, { name, description, mood, signal });
  return { scene, plan, cost };
}

/* ---------------- painting over the layout ---------------- */

/** The plan's layout as a data URL (the picture model's reference). */
export async function layoutDataUrl(plan) {
  const { blob } = await drawLayout(plan, { reference: true });
  return new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(blob); });
}
/** The supported aspect ratio nearest the plan's shape (the picture is stretched over the plan's area). */
export function aspectFor(plan) {
  const want = (plan.cols + 2 * PAD) / (plan.rows + 2 * PAD);
  const opts = { "1:1": 1, "4:3": 4 / 3, "3:2": 1.5, "16:9": 16 / 9, "3:4": 0.75, "2:3": 2 / 3, "9:16": 9 / 16 };
  return Object.entries(opts).sort((a, b) => Math.abs(Math.log(a[1] / want)) - Math.abs(Math.log(b[1] / want)))[0][0];
}
/** The picture model's instructions for painting over the layout. */
export function paintPrompt(plan, description, style) {
  const rooms = plan.rooms.map(r => `${r.name}${r.type ? ` (${r.type})` : ""}`).join(", ");
  const walls = plan.kind === "interior"
    ? "Every wall sits exactly on the reference's dark lines, as a thin flat wall seen from directly above: no wall faces, no height, no 3/4 cutaway. Every gap in a dark line is a doorway: leave it open. Thin pale marks in the outer walls are windows. No furniture, counter or shelf on a wall line. Don't add, move or remove walls or rooms; nothing outside the outer walls but bare ground."
    : "Keep the areas where the layout places them, and any wall or fence it draws, from directly above; don't add walls.";
  return `Paint this reference layout as a finished battle map, strictly top-down and orthographic (seen from straight above, no perspective, no tilt). ${walls} `
    + `Areas: ${rooms}. ${plan.time === "day" ? "Daylight." : plan.time === "night" ? "Night, lit by lamps." : `At ${plan.time}.`} Style: ${style}. ${description} No text, no labels, no grid lines.`.slice(0, 3500);
}
/** The drift check: how many of the plan's walls the painted picture kept. Returns { ratio, checked, kept, drifted }. */
export async function driftOf(plan, src) {
  const img = await new Promise((ok, no) => { const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => ok(i); i.onerror = no; i.src = src; });
  const W = Math.min(1600, img.naturalWidth || 1), H = Math.max(1, Math.round(W * (img.naturalHeight || 1) / (img.naturalWidth || 1)));
  const c = Object.assign(document.createElement("canvas"), { width: W, height: H }), g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(img, 0, 0, W, H);
  const px = g.getImageData(0, 0, W, H).data, gray = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) gray[i] = (px[i * 4] * 299 + px[i * 4 + 1] * 587 + px[i * 4 + 2] * 114) / 1000;
  const r = FP.wallAgreement(plan, gray, W, H, { pad: PAD });
  return { ...r, drifted: r.ratio != null && r.ratio < FP.DRIFT_WARN };
}

/**
 * Draw the plan's walls, doors and windows over a painting (no AI, no cost), so the map shows exactly the walls the scene
 * has: flat bands on the plan's lines, a sixth of a square thick, in a tone sampled from the painting's darkest wall
 * colours (near-black when those are light), with a soft edge; a wood door leaf in each door's gap (locked doors look the
 * same; secret doors are drawn as wall); a light glazing line in each window; nothing for an opening. Outdoors, only the
 * walls the plan lists. The painting is stretched over the plan's area (srcRect: the part of the source that covers it).
 * Returns { src (WebP data URL), width, height, tone }.
 */
export async function overlayPlan(plan, src, { srcRect = null } = {}) {
  const img = await new Promise((ok, no) => { const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => ok(i); i.onerror = no; i.src = src; });
  const r = srcRect ?? { x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight };
  const cols = plan.cols + 2 * PAD, rows = plan.rows + 2 * PAD;
  const W = Math.max(512, Math.min(2048, Math.round(r.w))), H = Math.round(W * rows / cols), cell = W / cols;
  const c = Object.assign(document.createElement("canvas"), { width: W, height: H }), g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(img, r.x, r.y, r.w, r.h, 0, 0, W, H);
  const at = v => (v + PAD) * cell;
  const segs = FP.planSegments(plan);
  // The painting's own wall tone, sampled on the wall lines before anything is drawn.
  const samples = [];
  for (const s of segs.filter(x => x.kind === "wall")) for (const f of [0.15, 0.3, 0.5, 0.7, 0.85]) {
    const x = Math.round(at(s.c[0] + (s.c[2] - s.c[0]) * f)), y = Math.round(at(s.c[1] + (s.c[3] - s.c[1]) * f));
    if (x >= 0 && y >= 0 && x < W && y < H) { const d = g.getImageData(x, y, 1, 1).data; samples.push([d[0], d[1], d[2]]); }
  }
  const tone = FP.wallTone(samples), wallColor = `rgb(${tone.join(",")})`, thick = Math.max(3, cell / 6);
  const stroke = (seg, color, width, { cap = "square", inset = 0, soft = 0 } = {}) => {
    const [x1, y1, x2, y2] = seg.map(at), dx = (x2 - x1) * inset, dy = (y2 - y1) * inset;
    g.save(); g.strokeStyle = color; g.lineWidth = width; g.lineCap = cap;
    if (soft) { g.shadowColor = color; g.shadowBlur = soft; }
    g.beginPath(); g.moveTo(x1 + dx, y1 + dy); g.lineTo(x2 - dx, y2 - dy); g.stroke(); g.restore();
  };
  for (const s of segs) {
    if (s.kind === "wall" || (s.kind === "door" && s.door === "secret")) stroke(s.c, wallColor, thick, { soft: thick * 0.6 });
    else if (s.kind === "window") { stroke(s.c, wallColor, thick, { soft: thick * 0.6 }); stroke(s.c, "#cfe8f5", Math.max(1.5, thick * 0.3), { cap: "butt", inset: 0.12 }); }
    else if (s.kind === "door") { stroke(s.c, "#3b2614", thick * 0.75, { cap: "butt", inset: 0.06 }); stroke(s.c, "#8a5a32", thick * 0.5, { cap: "butt", inset: 0.1 }); }
  }
  return { src: c.toDataURL("image/webp", 0.92), width: W, height: H, tone };
}
