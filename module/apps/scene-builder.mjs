/**
 * Scene Builder: from a description (or any image) to a ready, zone-based scene.
 *  1. Describe a place and pick a style; the text model writes a strict top-down prompt and the picture model paints candidate maps.
 *     Or pick an image already in Foundry's Data folder.
 *  2. "Build scene" lays a lettered grid over a copy of the map and asks the AI (any vision-capable model) to name the
 *     zones as grid cells, say which touch, where the light sources are and how dark it is (witnesses come from tokens, not the AI).
 *  3. The system creates the scene (a square grid scaled to the map, 5 feet a square, or gridless if the Grid box is off):
 *     the map as background, each zone as a Region (flags.mta20.zone), lights,
 *     darkness, and optionally a painted mood picture (flags.mta20.mood) shown by the mood panel above the canvas.
 * Pictures use the Pictures provider in the AI Assistant settings; zone reading uses the text provider set there.
 */
import { aiConfig, aiReady, generateStructured, AiError, usageText } from "../ai/providers.mjs";
import { AiProgress } from "./progress.mjs";
import { AiSettingsApp } from "../ai/settings.mjs";
import { detectWalls, roomsFromWalls } from "./walls.mjs";
import { withHouseStyle } from "../advanced.mjs";
import { DEFAULT_IMAGE_MODEL, imageModels, generateImages, imagesReady, imageModel, imageConfig } from "../ai/images.mjs";
import { t } from "../i18n.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;
const SAVE_DIR = "mta20-maps";
const GRID_COLS = 12;
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));

export const MAP_STYLES = {
  painterly: { get label() { return t("MTA20.SceneBuilder.Style.Painterly"); }, text: "painterly digital illustration, rich muted colors, deep shadows, moody atmospheric lighting" },
  grimoire: { get label() { return t("MTA20.SceneBuilder.Style.Grimoire"); }, text: "ink and watercolor wash on aged paper, violet and gold accents, hand-drawn linework, mystical" },
  noir: { get label() { return t("MTA20.SceneBuilder.Style.Noir"); }, text: "rain-wet surfaces, neon signs and sodium streetlights glowing in darkness, high contrast, cinematic" },
  gritty: { get label() { return t("MTA20.SceneBuilder.Style.Gritty"); }, text: "photorealistic textures, grime and wear, overcast natural light, realistic materials" }
};

/* ------------------------------------------------------------------ */
/*  Prompts and schemas                                                */
/* ------------------------------------------------------------------ */

const PROMPT_RULES = `You write prompts for an image model that must produce a tabletop RPG battle map for a gridless, zone-based game of Mage: The Ascension (modern World of Darkness).
The map MUST be an orthographic top-down view seen from directly overhead (90-degree bird's-eye view, like an architect's floor plan rendered as art): no perspective, no horizon, no sky, no tilted or isometric angle, no characters, no text, labels, letters, logos, grid or watermark.
Show the whole area edge to edge in a wide landscape frame, with clearly separate areas (rooms, counters, doorways, open floor, outdoor ground) so a game master can mark 3-6 zones on it.
Describe furniture and features as seen from above (tabletops, rooftops, car roofs, tops of shelves). Put the most important words about the overhead view first, then the place, then lighting and style. Keep it under 130 words.
Scale (important: image models tend to zoom in on a small corner):
- First decide the real size of the WHOLE place the description names, as width_feet (left to right, the longer side, since the frame is landscape) and height_feet. Typical: a small room 15-25 ft, a bar or shop 40-60 ft, an apartment 40-50 ft, a stretch of tunnel or corridor 60-120 ft long, a warehouse or club floor 80-150 ft, a city street or yard 100-300 ft.
- The map is played on 5-foot squares with person-sized tokens, so it must show the entire place, every part the description names (rooms, doors, side passages), at that size, never a close-up of one part.
- In the prompt, say the size early ("the entire 90 by 30 foot tunnel, seen from high above") and keep everything in proportion: doorways about 3 feet wide, a person about 2 feet across, fixtures small; long places stretch the full width of the frame.`;
const PROMPT_SCHEMA = { type: "object", additionalProperties: false, required: ["prompt", "width_feet", "height_feet"],
  properties: { prompt: { type: "string" }, width_feet: { type: "number" }, height_feet: { type: "number" } } };
/** Added to the map prompt when walls will be read from the map: clear walls and doors make them far easier to detect. */
const WALL_PROMPT_RULES = `The map will also be used to place walls and doors automatically, so draw every wall as a thick, continuous, dark line with crisp edges and strong contrast against the floor; show every door as a clear gap in the wall with a visible door leaf or threshold in a contrasting colour; keep furniture and clutter from overlapping walls. Keep the place true to what it is: a natural place (cave, mine tunnel, forest, canyon, park, ruins) keeps its natural shape, with irregular winding rock or earth edges and open passages instead of built rooms, straight walls and doors; never turn it into a building. In a natural place draw the wall line only where solid rock or earth meets open ground: no outlines around boulders, pools, paths, rubble or other features on the floor. Include these wall and door instructions in the prompt.`;
const WALL_PLAIN = " Every wall a thick continuous dark line with crisp edges, strong contrast with the floor; doors as clear gaps with a visible door or threshold in a contrasting colour; nothing overlapping the walls. A natural place (cave, forest, ruins) keeps its natural irregular edges and open passages, not built rooms, with wall lines only where solid rock meets open ground, never around boulders, pools or paths.";
export const DEFAULT_WALL_COLOR = "#5a2d91";

/** A hex colour as RGB, or null. */
const hexRgb = hex => { const m = /^#?([0-9a-f]{6})$/i.exec(String(hex ?? "")); return m ? [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16)) : null; };

/** Plain words for a colour, so the image model knows what the hex means ("deep violet", "bone white"). */
export function colourWords(hex) {
  const rgb = hexRgb(hex);
  if (!rgb) return hex;
  const [r, g, b] = rgb.map(v => v / 255), max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  const sat = d / (1 - Math.abs(2 * l - 1) || 1);
  if (d < 0.08) return l > 0.85 ? "white" : l > 0.6 ? "light grey" : l > 0.3 ? "grey" : "near-black";
  if (l > 0.78 && sat < 0.55) return "off-white";
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  const names = [[15, "red"], [40, "orange"], [65, "yellow"], [160, "green"], [200, "teal"], [250, "blue"], [290, "violet"], [330, "magenta"], [360, "red"]];
  const hue = names.find(([lim]) => h < lim)[1];
  return `${l < 0.42 ? "deep " : l > 0.7 ? "pale " : ""}${hue}`;
}

/** The colour-key instruction for the map prompt: every wall in one flat colour, used nowhere else. */
const wallColourRule = hex => `Draw every wall (or, in a natural place, every rock or cliff edge) in one solid, flat colour, ${hex} (${colourWords(hex)}), with no texture, shading, pattern or highlights on the walls, and use that colour nowhere else in the picture: furniture, shelving, racks, rails, outlines, shadows and lighting must all be other colours, and neither the lighting nor the area around the building may tint the floor or background toward it.`;

const LIGHT_KINDS = ["lamp", "neon", "fire", "candle", "streetlight", "moonlight", "screen", "magic"];
const ZONE_RULES = `You prepare a top-down map for a gridless, zone-based game of Mage: The Ascension (modern World of Darkness).
The picture has a lettered grid drawn over it: columns A, B, C… from left to right and rows 1, 2, 3… from top to bottom; each cell is labelled with its name (for example C4).
1. Divide the playable area into 3 to 6 zones: areas a character can stand in, each with a short evocative name (for example "The bar", "Booths", "Back alley"). List every grid cell that belongs to each zone; every cell belongs to at most one zone; leave out solid walls and empty margins. Zones should be compact areas, not scattered cells.
2. List which zones touch (a character can walk from one to the other in a few steps).
3. List the visible light sources (lamps, neon signs, fires, candles, streetlights, moonlight through windows, screens, magical glows) by the cell they sit in, with a hex colour that matches the picture.
4. Give a darkness level from 0 (bright daylight) to 1 (pitch dark) that suits the picture.
4b. roll_modifiers: only if the place itself makes most actions here harder or easier (thick smoke, deep water, ice, crushing heat, a holy hush), up to three, each with a short label, kind "diff" (outside conditions: +1 to +3 difficulty) or "dice" (conditions that wear a body down: -1 to -3 dice), and who: "all". Darkness and weather are handled separately: leave them out. Most places need none: give an empty list.
5. Write mood_prompt: a prompt for a cinematic eye-level picture of the same place, as a character standing in it would see it, matching the map's style and lighting; no text, no visible faces in close-up; under 80 words.
6. Write notes for each zone: one short phrase on what is there (cover, exits, hazards).
7. Estimate width_feet: the real-world width of the whole picture, from its left edge to its right edge, in feet. Judge it by things of known size: doors are about 3 feet wide, a person about 2 feet across from above, a car about 15 feet long, a pool table 9 feet.`;
const ZONE_SCHEMA = {
  type: "object", additionalProperties: false, required: ["zones", "adjacent", "lights", "darkness", "roll_modifiers", "mood_prompt", "width_feet"],
  properties: {
    zones: { type: "array", items: { type: "object", additionalProperties: false, required: ["name", "cells", "notes"],
      properties: { name: { type: "string" }, cells: { type: "array", items: { type: "string" } }, notes: { type: "string" } } } },
    adjacent: { type: "array", items: { type: "object", additionalProperties: false, required: ["a", "b"], properties: { a: { type: "string" }, b: { type: "string" } } } },
    lights: { type: "array", items: { type: "object", additionalProperties: false, required: ["cell", "kind", "color"],
      properties: { cell: { type: "string" }, kind: { type: "string", enum: LIGHT_KINDS }, color: { type: "string" } } } },
    darkness: { type: "number" },
    roll_modifiers: { type: "array", items: { type: "object", additionalProperties: false, required: ["label", "kind", "value", "who"], properties: { label: { type: "string" }, kind: { type: "string", enum: ["dice", "diff"] }, value: { type: "integer" }, who: { type: "string", enum: ["all", "pcs"] } } } },
    mood_prompt: { type: "string" },
    width_feet: { type: "number" }
  }
};

const ROOM_RULES = `You prepare a top-down map for a gridless, zone-based game of Mage: The Ascension (modern World of Darkness).
The map's areas have already been found from its walls: each is marked with a numbered black circle. A lettered grid is also drawn over the picture: columns A, B, C… from left to right and rows 1, 2, 3… from top to bottom; each cell is labelled (for example C4).
Open ground outside the buildings (streets, yards, parking) is cut into several numbered pieces: name each piece by what is in it (for example "North sidewalk", "Road by the bus stop", "Courtyard").
1. For every numbered area: a short evocative name (for example "Reading room", "Front steps", "Back alley"); one short phrase of notes (cover, exits, hazards); and playable false only for areas that are not part of play (empty void outside a building, solid roofs, unreachable pockets).
2. List the visible light sources (lamps, neon signs, fires, candles, streetlights, moonlight through windows, screens, magical glows) by the grid cell they sit in, with a hex colour that matches the picture.
3. Give a darkness level from 0 (bright daylight) to 1 (pitch dark) that suits the picture.
3b. roll_modifiers: only if the place itself makes most actions here harder or easier (thick smoke, deep water, ice, crushing heat, a holy hush), up to three, each with a short label, kind "diff" (outside conditions: +1 to +3 difficulty) or "dice" (conditions that wear a body down: -1 to -3 dice), and who: "all". Darkness and weather are handled separately: leave them out. Most places need none: give an empty list.
4. Write mood_prompt: a prompt for a cinematic eye-level picture of the same place, as a character standing in it would see it, matching the map's style and lighting; no text, no visible faces in close-up; under 80 words.
5. Estimate width_feet: the real-world width of the whole picture, from its left edge to its right edge, in feet. Judge it by things of known size: doors are about 3 feet wide, a person about 2 feet across from above, a car about 15 feet long, a pool table 9 feet.`;
/** The AI's roll modifiers for a new scene, cleaned up (at most three, -3 to +3). */
function sceneModsFrom(list) {
  return (Array.isArray(list) ? list : []).slice(0, 3).map(m => ({ id: foundry.utils.randomID(8), label: String(m.label ?? "").trim().slice(0, 60),
    kind: m.kind === "dice" ? "dice" : "diff", value: Math.max(-3, Math.min(3, Math.round(Number(m.value) || 0))), duration: "scene", who: m.who === "pcs" ? "pcs" : "all" }))
    .filter(m => m.label && m.value);
}

const ROOM_SCHEMA = {
  type: "object", additionalProperties: false, required: ["rooms", "lights", "darkness", "roll_modifiers", "mood_prompt", "width_feet"],
  properties: {
    rooms: { type: "array", items: { type: "object", additionalProperties: false, required: ["number", "name", "notes", "playable"],
      properties: { number: { type: "integer" }, name: { type: "string" }, notes: { type: "string" }, playable: { type: "boolean" } } } },
    lights: ZONE_SCHEMA.properties.lights,
    darkness: { type: "number" },
    roll_modifiers: ZONE_SCHEMA.properties.roll_modifiers,
    mood_prompt: { type: "string" },
    width_feet: { type: "number" }
  }
};

/** A prompt without the text AI: the same rules, filled in directly. */
/**
 * The smallest map worth fighting on, from the "Minimum map size" setting: squares on the short side (5 feet each),
 * and the long side at the landscape frame's 16:9. Null when the setting is 0 (off).
 */
export function minMapFeet() {
  let n = 12;
  try { n = Number(game.settings.get("mta20", "mapMinSquares")); } catch {}
  if (!(n > 0)) return null;
  return { short: n * 5, long: Math.round(n * 16 / 9) * 5, squares: n, across: Math.round(n * 16 / 9) };
}

/** The planning rule for the minimum size: a small place is shown with its surroundings, never enlarged. */
function minMapRule() {
  const m = minMapFeet();
  if (!m) return "";
  return `Minimum size: the map must cover at least ${m.long} by ${m.short} feet (${m.across} by ${m.squares} squares) so a whole party and its enemies have room to move and fight. If the place itself is smaller (a sewer tunnel, a corridor, a single room, a vehicle), never enlarge it or its fixtures: keep it at its true scale and show what surrounds it until the map covers that area: a longer stretch of the tunnel with side passages and a junction, the neighbouring rooms and hallway, the alley or street outside. width_feet and height_feet are then the size of everything shown, at least ${m.long} by ${m.short}.`;
}

function plainPrompt(description, style, walls = false, wallColor = null) {
  const m = minMapFeet();
  return `Orthographic top-down tabletop RPG battle map, viewed from directly overhead, 90-degree bird's-eye view, no perspective, no horizon, `
    + `no text, no labels, no grid, no people. ${description.trim().replace(/\.?$/, ".")} The entire place visible edge to edge in a wide landscape frame at battle-map scale (doorways about 3 feet wide, small furniture), not a close-up of one part; clearly separate areas. `
    + `${m ? `The map covers at least ${m.long} by ${m.short} feet: if the place is smaller, show it at true scale with its surroundings (more of the tunnel or corridor, side passages, neighbouring rooms, the street outside). ` : ""}`
    + `Style: ${MAP_STYLES[style]?.text ?? style}.${walls ? WALL_PLAIN : ""}${walls && wallColor ? " " + wallColourRule(wallColor) : ""}`;
}


/* ------------------------------------------------------------------ */
/*  Zone reading                                                       */
/* ------------------------------------------------------------------ */

const loadImage = src => new Promise((resolve, reject) => {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.onload = () => resolve(img);
  img.onerror = () => reject(new Error(t("MTA20.SceneBuilder.Error.MapLoad")));
  img.src = src;
});

/**
 * A copy of the map with a lettered grid on it, for the AI to name cells.
 * @returns {Promise<{url, cols, rows, width, height}>} width/height are the original image's pixels.
 */
export async function gridOverlay(src, cols = GRID_COLS, { marks = [] } = {}) {
  const img = await loadImage(src);
  const width = img.naturalWidth, height = img.naturalHeight;
  const rows = Math.max(4, Math.round(cols * height / width));
  const W = Math.min(1280, width), H = Math.round(W * height / width);
  const c = Object.assign(document.createElement("canvas"), { width: W, height: H });
  const g = c.getContext("2d");
  g.drawImage(img, 0, 0, W, H);
  const cw = W / cols, ch = H / rows;
  g.lineWidth = 3; g.strokeStyle = "rgba(0,0,0,0.6)";
  for (let i = 1; i < cols; i++) { g.beginPath(); g.moveTo(i * cw, 0); g.lineTo(i * cw, H); g.stroke(); }
  for (let j = 1; j < rows; j++) { g.beginPath(); g.moveTo(0, j * ch); g.lineTo(W, j * ch); g.stroke(); }
  g.lineWidth = 1; g.strokeStyle = "rgba(255,255,255,0.85)";
  for (let i = 1; i < cols; i++) { g.beginPath(); g.moveTo(i * cw, 0); g.lineTo(i * cw, H); g.stroke(); }
  for (let j = 1; j < rows; j++) { g.beginPath(); g.moveTo(0, j * ch); g.lineTo(W, j * ch); g.stroke(); }
  const fs = Math.max(11, Math.round(Math.min(cw, ch) / 4.5));
  g.font = `bold ${fs}px sans-serif`; g.textBaseline = "top";
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const label = `${String.fromCharCode(65 + i)}${j + 1}`;
    const tw = g.measureText(label).width;
    g.fillStyle = "rgba(0,0,0,0.65)"; g.fillRect(i * cw + 2, j * ch + 2, tw + 6, fs + 4);
    g.fillStyle = "#fff"; g.fillText(label, i * cw + 5, j * ch + 4);
  }
  // Numbered markers (rooms found from walls), given in the map's own pixels.
  const k = W / width, rad = Math.max(14, Math.round(W / 60));
  g.textAlign = "center"; g.textBaseline = "middle"; g.font = `bold ${Math.round(rad * 1.1)}px sans-serif`;
  for (const [i, m] of marks.entries()) {
    const x = m.x * k, y = m.y * k;
    g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fillStyle = "#000"; g.fill();
    g.lineWidth = 3; g.strokeStyle = "#fff"; g.stroke();
    g.fillStyle = "#fff"; g.fillText(String(i + 1), x, y + 1);
  }
  return { url: c.toDataURL("image/jpeg", 0.85), cols, rows, width, height };
}

/**
 * Walls and doors in map pixels, by image analysis of the map at about 1280 px wide (no AI request). With a wall
 * colour, walls are traced from that colour if the picture used it, else by contrast.
 * @returns {Promise<{walls: number[][], doors: number[][], mode: string, neckPx: number, thickness: number}>}
 */
export async function mapWalls(src, wallColor = null) {
  const img = await loadImage(src);
  const W = 1280, H = Math.round(W * img.naturalHeight / img.naturalWidth);
  const c = Object.assign(document.createElement("canvas"), { width: W, height: H });
  const g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(img, 0, 0, W, H);
  const px = g.getImageData(0, 0, W, H).data;
  const gray = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) gray[i] = (px[i * 4] * 299 + px[i * 4 + 1] * 587 + px[i * 4 + 2] * 114) / 1000;
  const found = detectWalls(gray, W, H, { rgb: wallColor ? px : null, key: hexRgb(wallColor) });
  const k = img.naturalWidth / W;
  const scale = seg => seg.map(v => Math.round(v * k));
  return { walls: found.walls.map(scale), doors: found.doors.map(scale), mode: found.mode,
    neckPx: Math.round(found.scale.neckPx * k), thickness: Math.round(found.scale.thickness * k * 10) / 10 };
}

/** "C4" → {col: 2, row: 3}, or null when outside the grid. */
function parseCell(cell, cols, rows) {
  const m = /^\s*([A-Za-z])\s*(\d{1,2})\s*$/.exec(String(cell));
  if (!m) return null;
  const col = m[1].toUpperCase().charCodeAt(0) - 65, row = Number(m[2]) - 1;
  return col >= 0 && col < cols && row >= 0 && row < rows ? { col, row } : null;
}

/** Cells as rectangles in image pixels: neighbouring cells in a row are merged into one rectangle. */
function cellRects(cells, g) {
  const cw = g.width / g.cols, ch = g.height / g.rows;
  const byRow = new Map();
  for (const c of cells) { if (!byRow.has(c.row)) byRow.set(c.row, []); byRow.get(c.row).push(c.col); }
  const rects = [];
  for (const [row, list] of byRow) {
    const cs = [...new Set(list)].sort((a, b) => a - b);
    let start = cs[0], prev = cs[0];
    for (const col of [...cs.slice(1), null]) {
      if (col === prev + 1) { prev = col; continue; }
      rects.push({ x: Math.round(start * cw), y: Math.round(row * ch), width: Math.round((prev - start + 1) * cw), height: Math.round(ch) });
      start = prev = col;
    }
  }
  return rects;
}

const ZONE_COLORS = ["#c39bff", "#8ec5ff", "#8fe3b0", "#e8c46a", "#ff9e7a", "#ff6fae", "#7ad8d8", "#b0b0ff"];

/**
 * Turn the AI's answer into Foundry data: Region and AmbientLight creation data plus darkness and the mood prompt.
 * Zones that touch on the grid count as adjacent even if the AI forgot to say so.
 */
export function zonePlan(answer, g) {
  const owner = new Map();
  const zones = [];
  for (const z of answer.zones ?? []) {
    const cells = (z.cells ?? []).map(c => parseCell(c, g.cols, g.rows)).filter(Boolean).filter(c => !owner.has(`${c.col},${c.row}`));
    if (!cells.length || !z.name?.trim()) continue;
    const name = z.name.trim().slice(0, 60);
    if (zones.some(x => x.name.toLowerCase() === name.toLowerCase())) continue;
    for (const c of cells) owner.set(`${c.col},${c.row}`, name);
    zones.push({ name, cells, notes: String(z.notes ?? "").slice(0, 200), adjacent: new Set() });
  }
  const byName = new Map(zones.map(z => [z.name.toLowerCase(), z]));
  for (const { a, b } of answer.adjacent ?? []) {
    const za = byName.get(String(a).trim().toLowerCase()), zb = byName.get(String(b).trim().toLowerCase());
    if (za && zb && za !== zb) { za.adjacent.add(zb.name); zb.adjacent.add(za.name); }
  }
  for (const z of zones) for (const c of z.cells) for (const [dc, dr] of [[1, 0], [0, 1]]) {
    const other = owner.get(`${c.col + dc},${c.row + dr}`);
    if (other && other !== z.name) { z.adjacent.add(other); byName.get(other.toLowerCase())?.adjacent.add(z.name); }
  }
  // Shown only while the Regions layer is active (for editing), never over the map in play.
  const regions = zones.map((z, i) => ({
    name: z.name, color: ZONE_COLORS[i % ZONE_COLORS.length], visibility: CONST.REGION_VISIBILITY.LAYER,
    shapes: cellRects(z.cells, g).map(r => ({ type: "rectangle", ...r, rotation: 0 })),
    flags: { mta20: { zone: { crowd: false, notes: z.notes, adjacent: [...z.adjacent] } } }
  }));
  const cw = g.width / g.cols, ch = g.height / g.rows;
  const lights = (answer.lights ?? []).map(l => ({ ...l, at: parseCell(l.cell, g.cols, g.rows) })).filter(l => l.at)
    .slice(0, 16).map(l => ({ kind: l.kind, color: /^#[0-9a-f]{6}$/i.test(l.color) ? l.color : null,
      x: Math.round((l.at.col + 0.5) * cw), y: Math.round((l.at.row + 0.5) * ch) }));
  // The named areas, kept even when zones are off: a few points inside each (cell centres, middle first), for staging.
  const areas = zones.map(z => {
    const mc = z.cells.reduce((t, c) => t + c.col, 0) / z.cells.length, mr = z.cells.reduce((t, c) => t + c.row, 0) / z.cells.length;
    const sorted = [...z.cells].sort((a, b) => Math.hypot(a.col - mc, a.row - mr) - Math.hypot(b.col - mc, b.row - mr));
    return { name: z.name, points: sorted.slice(0, 8).map(c => ({ x: Math.round((c.col + 0.5) * cw), y: Math.round((c.row + 0.5) * ch) })) };
  });
  return { zones: zones.map(z => ({ name: z.name, notes: z.notes, adjacent: [...z.adjacent] })), regions, lights, areas,
    darkness: Math.max(0, Math.min(1, Number(answer.darkness) || 0)), moodPrompt: String(answer.mood_prompt ?? "") };
}

/** Lights from the AI's answer, by grid cell, in map pixels. */
function planLights(answer, g) {
  const cw = g.width / g.cols, ch = g.height / g.rows;
  return (answer.lights ?? []).map(l => ({ ...l, at: parseCell(l.cell, g.cols, g.rows) })).filter(l => l.at)
    .slice(0, 16).map(l => ({ kind: l.kind, color: /^#[0-9a-f]{6}$/i.test(l.color) ? l.color : null,
      x: Math.round((l.at.col + 0.5) * cw), y: Math.round((l.at.row + 0.5) * ch) }));
}

/**
 * Zones from the rooms the walls enclose, named by the AI (or "Area 1", "Area 2"… without it). Rooms marked not
 * playable are left out; rooms linked by a door or an opening are adjacent.
 */
export function roomPlan(answer, found, g) {
  const info = new Map((answer?.rooms ?? []).map(r => [Number(r.number), r]));
  const names = new Map(), used = new Set();
  const zones = [];
  for (const room of found.rooms) {
    const a = info.get(room.index + 1);
    if (a && a.playable === false) continue;
    let name = String(a?.name ?? "").trim().slice(0, 60) || t("MTA20.SceneBuilder.AreaDefault", { n: room.index + 1 });
    if (used.has(name.toLowerCase())) name = t("MTA20.SceneBuilder.AreaNumbered", { name, n: room.index + 1 });
    used.add(name.toLowerCase()); names.set(room.index, name);
    zones.push({ room, name, notes: String(a?.notes ?? "").slice(0, 200), adjacent: new Set() });
  }
  for (const [x, y] of found.links) {
    const zx = zones.find(z => z.room.index === x), zy = zones.find(z => z.room.index === y);
    if (zx && zy) { zx.adjacent.add(zy.name); zy.adjacent.add(zx.name); }
  }
  const regions = zones.map((z, i) => ({
    name: z.name, color: ZONE_COLORS[i % ZONE_COLORS.length], visibility: CONST.REGION_VISIBILITY.LAYER,
    shapes: z.room.polys?.some(p => !p.hole)
      ? z.room.polys.map(p => ({ type: "polygon", points: p.points, hole: !!p.hole }))
      : z.room.rects.map(r => ({ type: "rectangle", x: r.x, y: r.y, width: r.width, height: r.height, rotation: 0 })),
    flags: { mta20: { zone: { crowd: false, notes: z.notes, adjacent: [...z.adjacent], fromWalls: true, spot: z.room.center } } }
  }));
  return { zones: zones.map(z => ({ name: z.name, notes: z.notes, adjacent: [...z.adjacent] })), regions,
    lights: answer ? planLights(answer, g) : [], darkness: Math.max(0, Math.min(1, Number(answer?.darkness) || 0)), moodPrompt: String(answer?.mood_prompt ?? "") };
}

/**
 * Rebuild a scene's zones from its walls (all of them, hand-drawn included): the enclosed rooms become zones, named by
 * the AI when the AI Assistant is set up. Other Regions and the scene's lights are left alone.
 * @returns {Promise<{zones: object[], named: boolean}>}
 */
export async function zonesFromWalls(scene = canvas?.scene, { signal = null } = {}) {
  if (!scene) throw new Error(t("MTA20.SceneBuilder.Error.NoScene"));
  // Built from a floor plan: its zones come from the plan again (no reading of the picture).
  const FPL = await import("./floor-plan.mjs"), kept = FPL.storedPlan(scene);
  if (kept) {
    const old = scene.regions.filter(r => r.getFlag("mta20", "zone")).map(r => r.id);
    if (old.length) await scene.deleteEmbeddedDocuments("Region", old);
    const { sceneX, sceneY } = scene.getDimensions(), regions = FPL.planRegions(kept, sceneX, sceneY);
    await scene.createEmbeddedDocuments("Region", regions);
    return { zones: regions.map(r => ({ name: r.name, notes: r.flags.mta20.zone.notes, adjacent: r.flags.mta20.zone.adjacent })), named: true, mode: "plan" };
  }
  const level = scene.levels?.get?.(scene.initialLevel) ?? scene.levels?.contents?.[0];
  const src = level?.background?.src ?? scene.background?.src;
  const { sceneX, sceneY, sceneWidth, sceneHeight } = scene.getDimensions();
  const rel = c => [c[0] - sceneX, c[1] - sceneY, c[2] - sceneX, c[3] - sceneY];
  const found = {
    walls: scene.walls.filter(w => !w.door).map(w => rel(w.c)),
    doors: scene.walls.filter(w => w.door).map(w => rel(w.c))
  };
  if (!found.walls.length) throw new Error(t("MTA20.SceneBuilder.Error.NoWalls", { name: scene.name }));
  const rooms = roomsFromWalls(found, sceneWidth, sceneHeight, { neckPx: scene.getFlag("mta20", "builder")?.neckPx ?? null, wallPx: scene.getFlag("mta20", "builder")?.thickness ?? null,
    natural: scene.getFlag("mta20", "builder")?.wallMode === "natural" });
  if (rooms.rooms.length < 2) throw new Error(t("MTA20.SceneBuilder.Error.NoRooms"));
  let answer = null;
  const cfg = aiConfig();
  if (src && aiReady()) {
    const g = await gridOverlay(src, GRID_COLS, { marks: rooms.rooms.map(r => r.center) });
    const res = await generateStructured({ system: [ROOM_RULES], images: [g.url], prompt: `Areas: 1–${rooms.rooms.length}. The place: ${scene.name}.`,
      schema: ROOM_SCHEMA, name: "scene_rooms", maxTokens: 3000, signal });
    answer = res.data;
  }
  const plan = roomPlan(answer, rooms, { width: sceneWidth, height: sceneHeight, cols: GRID_COLS, rows: 1 });
  const old = scene.regions.filter(r => r.getFlag("mta20", "zone")).map(r => r.id);
  if (old.length) await scene.deleteEmbeddedDocuments("Region", old);
  await scene.createEmbeddedDocuments("Region", plan.regions.map(r => placeRegion(r, sceneX, sceneY)));
  return { zones: plan.zones, named: !!answer };
}

/** A zone shape moved by (dx, dy): rectangles and ellipses by their corner, polygons point by point. */
function shiftShape(s, dx, dy) {
  if (Array.isArray(s.points)) return { ...s, points: s.points.map((v, i) => v + (i % 2 ? dy : dx)) };
  return { ...s, x: s.x + dx, y: s.y + dy };
}

/** A planned zone placed on the scene: the map sits inside the scene's padding at (dx, dy). */
function placeRegion(r, dx, dy) {
  const zone = r.flags?.mta20?.zone, spot = zone?.spot;
  return { ...r, shapes: r.shapes.map(s => shiftShape(s, dx, dy)),
    flags: zone ? { ...r.flags, mta20: { ...r.flags.mta20, zone: { ...zone, spot: spot ? { x: spot.x + dx, y: spot.y + dy } : null } } } : r.flags };
}

/** Light presets: colour, size (fraction of the map's width) and animation for each kind of source. */
const LIGHT_PRESET = {
  lamp: { color: "#ffd59a", size: 0.07, animation: null },
  neon: { color: "#ff3cc8", size: 0.08, animation: { type: "pulse", speed: 2, intensity: 2 } },
  fire: { color: "#ff8a3a", size: 0.1, animation: { type: "flame", speed: 5, intensity: 5 } },
  candle: { color: "#ffc070", size: 0.04, animation: { type: "torch", speed: 3, intensity: 3 } },
  streetlight: { color: "#ffb347", size: 0.12, animation: null },
  moonlight: { color: "#9fb8ff", size: 0.16, animation: null },
  screen: { color: "#8ec5ff", size: 0.05, animation: { type: "pulse", speed: 1, intensity: 1 } },
  magic: { color: "#c39bff", size: 0.07, animation: { type: "ghost", speed: 3, intensity: 4 } }
};

/** AmbientLight creation data for a scene of the given size and grid. */
function lightData(lights, scene) {
  const per = scene.grid.distance / scene.grid.size;   // scene units per pixel
  return lights.map(l => {
    const p = LIGHT_PRESET[l.kind] ?? LIGHT_PRESET.lamp;
    const dim = Math.round(scene.width * p.size * per * 10) / 10;
    return { x: l.x, y: l.y, config: { color: l.color ?? p.color, dim, bright: Math.round(dim * 4) / 10, alpha: 0.45,
      animation: p.animation ?? { type: null } }, flags: { mta20: { kind: l.kind } } };
  });
}

const money = c => (c == null ? t("MTA20.SceneBuilder.Cost.NotReported") : `$${c < 0.01 ? c.toFixed(4) : c.toFixed(3)}`);

/* ------------------------------------------------------------------ */
/*  Scale: token size to match the map                                 */
/* ------------------------------------------------------------------ */

/**
 * Grid settings that make one grid square (one person-sized token) 5 feet on a map `widthPx` pixels wide that shows
 * `widthFeet` feet. Foundry's smallest grid is 20 pixels, so very large areas bottom out there.
 */
/**
 * Grid type and look for a built scene: a faint square grid (each square 5 feet, sized by gridForWidth) when `on`,
 * otherwise gridless. Thin and light so it reads on dark maps without hiding them.
 */
export function mapGrid(on) {
  return on ? { type: CONST.GRID_TYPES.SQUARE, color: "#d8c2ff", alpha: 0.28, thickness: 1 } : { type: CONST.GRID_TYPES.GRIDLESS };
}

export function gridForWidth(widthPx, widthFeet) {
  const ft = Number(widthFeet);
  if (!(ft > 5) || !(widthPx > 0)) return {};
  return { size: Math.max(CONST.GRID_MIN_SIZE ?? 20, Math.min(400, Math.round(widthPx * 5 / ft))), distance: 5, units: "ft" };
}

const SCALE_SCHEMA = { type: "object", additionalProperties: false, required: ["width_feet", "reason"], properties: { width_feet: { type: "number" }, reason: { type: "string" } } };

/**
 * Size the tokens of an existing scene to its map: the AI estimates how many feet the map shows (the Storyteller can
 * correct it), the grid is set so a person-sized token is 5 feet, and light radii are kept the same on the map.
 * @returns {Promise<{widthFeet: number, size: number}|null>}
 */
export async function rescaleScene(scene = canvas?.scene, { signal = null, ask = true } = {}) {
  if (!scene) throw new Error(t("MTA20.SceneBuilder.Error.NoScene"));
  const level = scene.levels?.get?.(scene.initialLevel) ?? scene.levels?.contents?.[0];
  const src = level?.background?.src || scene.background?.src;
  const d = scene.getDimensions();
  let feet = Number(scene.getFlag("mta20", "builder")?.widthFeet) || null;
  if (!feet && src && aiReady()) {
    const g = await gridOverlay(src, GRID_COLS);
    const res = await generateStructured({ light: true, system: [`You look at a top-down tabletop RPG map. ${"Estimate width_feet: the real-world width of the whole picture, from its left edge to its right edge, in feet. Judge it by things of known size: doors are about 3 feet wide, a person about 2 feet across from above, a car about 15 feet long, a pool table 9 feet."} In reason, name the things you judged by.`],
      images: [g.url], prompt: `The map of "${scene.name}".`, schema: SCALE_SCHEMA, name: "map_scale", maxTokens: 600, signal });
    feet = Math.round(Number(res.data.width_feet) || 0) || null;
  }
  if (ask) {
    const answer = await foundry.applications.api.DialogV2.prompt({
      window: { title: t("MTA20.SceneBuilder.Rescale.Title", { name: scene.name }) },
      content: `<p>${t(feet ? "MTA20.SceneBuilder.Rescale.PromptEstimate" : "MTA20.SceneBuilder.Rescale.Prompt")}</p><input type="number" name="feet" min="10" max="5000" step="5" value="${feet ?? ""}" autofocus/>`,
      ok: { label: "MTA20.SceneBuilder.Rescale.Button", callback: (event, button) => button.form.elements.feet.valueAsNumber },
      rejectClose: false
    });
    if (!answer) return null;
    feet = answer;
  }
  if (!feet) return null;
  const grid = gridForWidth(d.sceneWidth, feet);
  if (!grid.size) return null;
  // Keep each light the same size on the map: its radius is stored in grid units.
  const oldPx = scene.grid.size / scene.grid.distance, newPx = grid.size / grid.distance;
  const lights = scene.lights.map(l => ({ _id: l.id, "config.dim": Math.round(l.config.dim * oldPx / newPx * 10) / 10, "config.bright": Math.round(l.config.bright * oldPx / newPx * 10) / 10 }));
  // Tokens shrink or grow around their centres, so each stays where it was on the map.
  const shift = (cells, oldSize) => cells * (oldSize - grid.size) / 2;
  const tokens = scene.tokens.map(t => ({ _id: t.id, x: Math.round(t.x + shift(t.width, scene.grid.size)), y: Math.round(t.y + shift(t.height, scene.grid.size)) }));
  await scene.update({ grid, "flags.mta20.builder.widthFeet": feet });
  if (lights.length) await scene.updateEmbeddedDocuments("AmbientLight", lights);
  if (tokens.length) await scene.updateEmbeddedDocuments("Token", tokens, { animate: false });
  return { widthFeet: feet, size: grid.size };
}

/** Wall and door creation data for segments in map pixels, placed on the scene's map. */
function wallDocs(found, scene) {
  const { sceneX, sceneY } = scene.getDimensions();
  const at = c => [c[0] + sceneX, c[1] + sceneY, c[2] + sceneX, c[3] + sceneY];
  return [
    ...found.walls.map(c => ({ c: at(c), flags: { mta20: { generated: true } } })),
    ...found.doors.map(c => ({ c: at(c), door: CONST.WALL_DOOR_TYPES.DOOR, ds: CONST.WALL_DOOR_STATES.CLOSED, flags: { mta20: { generated: true } } }))
  ];
}

/**
 * Find a scene's walls and doors again from its map picture: removes the generated ones first; hand-drawn walls stay.
 * @returns {Promise<{walls: number, doors: number}>}
 */
export async function redoWalls(scene = canvas?.scene) {
  if (!scene) throw new Error(t("MTA20.SceneBuilder.Error.NoScene"));
  // Built from a floor plan: the walls come from the plan again, exactly, not from the picture.
  const FPL = await import("./floor-plan.mjs"), kept = FPL.storedPlan(scene);
  if (kept) {
    await removeGeneratedWalls(scene);
    const { sceneX, sceneY } = scene.getDimensions(), docs = FPL.planWalls(kept, sceneX, sceneY);
    await scene.createEmbeddedDocuments("Wall", docs);
    return { walls: docs.filter(d => !d.door).length, doors: docs.filter(d => d.door).length, mode: "plan" };
  }
  const level = scene.levels?.get?.(scene.initialLevel) ?? scene.levels?.contents?.[0];
  const src = level?.background?.src ?? scene.background?.src;
  if (!src) throw new Error(t("MTA20.SceneBuilder.Error.NoMapPicture", { name: scene.name }));
  await removeGeneratedWalls(scene);
  const b = scene.getFlag("mta20", "builder") ?? {};
  const found = await mapWalls(src, b.wallColor ?? null);
  await scene.createEmbeddedDocuments("Wall", wallDocs(found, scene));
  await scene.setFlag("mta20", "builder", { ...b, neckPx: found.neckPx, thickness: found.thickness, wallMode: found.mode });
  return { walls: found.walls.length, doors: found.doors.length, mode: found.mode };
}

/** Remove the walls and doors the Scene Builder generated on a scene (hand-drawn walls stay). */
export async function removeGeneratedWalls(scene) {
  const ids = scene.walls.filter(w => w.getFlag("mta20", "generated")).map(w => w.id);
  if (ids.length) await scene.deleteEmbeddedDocuments("Wall", ids);
  return ids.length;
}

/** Scene Builder scenes open zoomed so the map fills this player's window. */
export function fitSceneToWindow() {
  const scene = canvas?.scene;
  if (!scene?.getFlag("mta20", "fit") && !scene?.getFlag("mta20", "builder")) return;
  const d = canvas.dimensions;
  const sidebar = document.getElementById("sidebar")?.getBoundingClientRect().width ?? 0;
  const w = Math.max(200, window.innerWidth - sidebar - 20), h = Math.max(200, window.innerHeight - 20);
  const scale = Math.min(w / d.sceneWidth, h / d.sceneHeight);
  canvas.animatePan({ x: d.sceneX + d.sceneWidth / 2 + sidebar / 2 / scale, y: d.sceneY + d.sceneHeight / 2, scale, duration: 0 });
}

/**
 * One-time repair for scenes built before zones and lights were offset by the scene's padding: shift the builder's
 * zones and lights onto the map and hide the zones outside the Regions layer. Storyteller only; runs once per scene.
 */
export async function realignBuiltScenes() {
  if (!game.user.isGM) return;
  for (const scene of game.scenes) {
    const b = scene.getFlag("mta20", "builder");
    if (!b || b.aligned) continue;
    const { sceneX, sceneY } = scene.getDimensions();
    const regions = scene.regions.filter(r => r.getFlag("mta20", "zone")).map(r => ({ _id: r.id, visibility: CONST.REGION_VISIBILITY.LAYER,
      shapes: r.shapes.map(s => shiftShape(s.toObject?.() ?? { ...s }, sceneX, sceneY)) }));
    const lights = scene.lights.filter(l => l.getFlag("mta20", "kind")).map(l => ({ _id: l.id, x: l.x + sceneX, y: l.y + sceneY }));
    if (regions.length) await scene.updateEmbeddedDocuments("Region", regions);
    if (lights.length) await scene.updateEmbeddedDocuments("AmbientLight", lights);
    await scene.setFlag("mta20", "builder", { ...b, aligned: true });
    console.log(`mta20 | Scene Builder: moved ${regions.length} zones and ${lights.length} lights onto the map in "${scene.name}"`);
  }
}

/* ------------------------------------------------------------------ */
/*  The window                                                         */
/* ------------------------------------------------------------------ */

export class SceneBuilder extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ["mta20", "mta-maptest"],
    window: { title: "MTA20.SceneBuilder.Title", icon: "fa-solid fa-map", resizable: true },
    position: { width: 1000, height: 840 },
    actions: {
      generate: SceneBuilder.#onGenerate, cancel: SceneBuilder.#onCancel, models: SceneBuilder.#onModels,
      pick: SceneBuilder.#onPick, save: SceneBuilder.#onSave, build: SceneBuilder.#onBuild, open: SceneBuilder.#onOpen,
      view: SceneBuilder.#onView, unwall: SceneBuilder.#onUnwall, rewall: SceneBuilder.#onRewall, rezone: SceneBuilder.#onRezone, rescale: SceneBuilder.#onRescale, rescalePlanned: SceneBuilder.#onRescalePlanned, settings: () => new AiSettingsApp().render(true)
    }
  };
  static PARTS = { body: { template: "systems/mta20/templates/apps/scene-builder.hbs", scrollable: [".mta-mt-results"] } };

  description = ""; style = "painterly"; count = 3; useAi = true; mood = true; grid = true; zones = false; walls = false; wallKey = true; wallColor = DEFAULT_WALL_COLOR;
  model = ""; models = [];
  prompt = ""; results = []; busy = false; error = ""; costLine = ""; built = null;
  progress = new AiProgress(this);

  constructor(options = {}) {
    super(options);
    this.model = imageModel();
  }

  async _prepareContext() {
    const cfg = aiConfig();
    const b = this.built;
    const built = b ? {
      ...b,
      summary: t("MTA20.SceneBuilder.Built.Summary", { name: esc(b.name), zones: b.zones.length, lights: b.lights, darkness: b.darkness })
        + (b.mood ? t("MTA20.SceneBuilder.Built.MoodPart") : "")
        + (b.walls ? t("MTA20.SceneBuilder.Built.WallsPart", { walls: b.walls, doors: b.doors, mode: esc(b.wallMode) }) : ""),
      zones: b.zones.map(z => ({ ...z, touches: z.adjacent?.join(", ") ?? "" })),
      closeUpAction: b.closeUp ? t("MTA20.SceneBuilder.Built.CloseUpAction", { button: `<button type="button" class="mta-btn small" data-action="rescalePlanned"><i class="fa-solid fa-up-right-and-down-left-from-center"></i> ${t("MTA20.SceneBuilder.Built.TreatAs", { feet: b.closeUp.planned })}</button>` }) : ""
    } : null;
    return {
      aiNotReady: t("MTA20.SceneBuilder.Form.AiNotReady", { link: `<a data-action="settings">${t("MTA20.SceneBuilder.Form.AiSettingsLink")}</a>` }),
      isGrok: imagesReady(), canPaint: imagesReady(), pictureProvider: imageConfig().def?.label ?? "", aiReady: aiReady(), isGM: game.user.isGM,
      description: this.description, style: this.style, styles: Object.fromEntries(Object.entries(MAP_STYLES).map(([k, v]) => [k, v.label])),
      count: this.count, counts: { 1: "1", 2: "2", 3: "3", 4: "4" }, useAi: this.useAi, mood: this.mood, grid: this.grid, zones: this.zones, walls: this.walls, wallKey: this.wallKey, wallColor: this.wallColor, wallColorName: colourWords(this.wallColor),
      model: this.model, models: this.models, prompt: this.prompt, results: this.results, built,
      busy: this.busy, step: this.progress.step, error: this.error, costLine: this.costLine
    };
  }

  _onRender() {
    const el = this.element;
    el.querySelector("[data-field=description]")?.addEventListener("change", ev => { this.description = ev.target.value; });
    el.querySelector("[data-field=style]")?.addEventListener("change", ev => { this.style = ev.target.value; });
    el.querySelector("[data-field=count]")?.addEventListener("change", ev => { this.count = Number(ev.target.value) || 3; });
    el.querySelector("[data-field=useAi]")?.addEventListener("change", ev => { this.useAi = ev.target.checked; });
    el.querySelector("[data-field=mood]")?.addEventListener("change", ev => { this.mood = ev.target.checked; });
    el.querySelector("[data-field=grid]")?.addEventListener("change", ev => { this.grid = ev.target.checked; });
    el.querySelector("[data-field=zones]")?.addEventListener("change", ev => { this.zones = ev.target.checked; });
    el.querySelector("[data-field=walls]")?.addEventListener("change", ev => { this.walls = ev.target.checked; this.render(); });
    el.querySelector("[data-field=wallKey]")?.addEventListener("change", ev => { this.wallKey = ev.target.checked; });
    el.querySelector("[data-field=wallColor]")?.addEventListener("change", ev => { this.wallColor = ev.target.value || DEFAULT_WALL_COLOR; this.render(); });
    el.querySelector("[data-field=model]")?.addEventListener("change", ev => { this.model = ev.target.value.trim(); game.settings.set("mta20", "aiImageModel", this.model); });
    // Each picture reports its real size once loaded.
    el.querySelectorAll("img[data-index]").forEach(img => {
      const show = () => { const s = el.querySelector(`[data-size="${img.dataset.index}"]`); if (s) s.textContent = t("MTA20.SceneBuilder.ImageSize", { w: img.naturalWidth, h: img.naturalHeight }); };
      if (img.complete && img.naturalWidth) show(); else img.addEventListener("load", show, { once: true });
    });
  }

  _onClose(options) { this.progress.cancel(); super._onClose?.(options); }

  static async #onModels() {
    try {
      this.models = await imageModels();
      if (!this.models.length) ui.notifications.warn(t("MTA20.SceneBuilder.Notify.NoImageModels"));
      else if (!this.models.some(m => m.id === this.model)) { this.model = this.models[0].id; await game.settings.set("mta20", "aiImageModel", this.model); }
    } catch (err) { this.error = err.message; }
    this.render();
  }

  static async #onGenerate() {
    const el = this.element;
    this.description = el.querySelector("[data-field=description]").value.trim();
    this.model = el.querySelector("[data-field=model]").value.trim() || DEFAULT_IMAGE_MODEL;
    return this.#paint();
  }

  /** Write the image prompt and paint this.count maps from this.description. Errors land in this.error. */
  async #paint() {
    if (!this.description) { this.error = t("MTA20.SceneBuilder.Error.NoDescription"); return this.render(); }
    const cfg = aiConfig();
    if (!imagesReady()) { this.error = t("MTA20.SceneBuilder.Error.NoPictureProvider"); return this.render(); }
    await game.settings.set("mta20", "aiImageModel", this.model);
    this.busy = true; this.error = ""; this.costLine = ""; this.built = null;
    const P = this.progress;
    P.start(t("MTA20.SceneBuilder.Step.WritingPrompt"));
    await this.render();
    let promptCost = null, promptUsage = "";
    // Walls or zones wanted (and the text AI to plan with): plan first, then paint over the plan's layout (image to image).
    const planned = this.useAi && (this.walls || this.zones) && aiReady();
    try {
      if (planned) {
        const FPL = await import("./floor-plan.mjs");
        P.set(t("MTA20.FloorPlan.Step.Planning"));
        const { plan, cost: planCost, res } = await FPL.askPlan(this.description, { signal: P.signal });
        if (!plan.rooms.length) throw new AiError(t("MTA20.FloorPlan.Error.NoRooms"));
        this.prompt = FPL.paintPrompt(plan, this.description, MAP_STYLES[this.style].text);
        this.planned = null;
        const reference = await FPL.layoutDataUrl(plan);
        P.set(t(this.count > 1 ? "MTA20.SceneBuilder.Step.PaintingOther" : "MTA20.SceneBuilder.Step.PaintingOne", { n: this.count, model: this.model }));
        const { images, cost } = await generateImages({ model: this.model, prompt: this.prompt, n: this.count, aspect: FPL.aspectFor(plan), reference, signal: P.signal });
        if (!images.length) throw new AiError(t("MTA20.SceneBuilder.Error.NoPictures"));
        // Each painting: the drift check on the art itself, then the plan's walls, doors and windows drawn over it (no AI).
        P.set(t("MTA20.FloorPlan.Step.Overlay"));
        const start = this.results.length;
        for (const [i, im] of images.entries()) {
          const drift = await FPL.driftOf(plan, im.src).catch(err => { console.warn("mta20 | drift check", err); return null; });
          const over = await FPL.overlayPlan(plan, im.src).catch(err => { console.warn("mta20 | wall overlay", err); return null; });
          this.results.push({ ...im, src: over?.src ?? im.src, painted: im.src, drift, index: start + i, label: this.description, plan });
        }
        const total = cost != null && planCost != null ? cost + planCost : null;
        this.costLine = [t("MTA20.SceneBuilder.Cost.Images", { cost: money(cost) }), t("MTA20.FloorPlan.CostPlan", { cost: usageText(res) || money(planCost) }),
          ...(total != null ? [t("MTA20.SceneBuilder.Cost.Total", { cost: money(total) })] : []), t("MTA20.SceneBuilder.Cost.Seconds", { n: P.elapsed })].join(" · ");
      } else {
      if (this.useAi) {
        const key = this.walls && this.wallKey ? this.wallColor : null;
        const sizeRule = minMapRule();
        const res = await generateStructured({ system: withHouseStyle([PROMPT_RULES, ...(sizeRule ? [sizeRule] : []), ...(this.walls ? [WALL_PROMPT_RULES + (key ? " " + wallColourRule(key) + " Include this colour rule in the prompt, with the hex value." : "")] : [])], "scenes"),
          prompt: `Place: ${this.description}\nStyle: ${MAP_STYLES[this.style].text}`,
          schema: PROMPT_SCHEMA, name: "map_prompt", maxTokens: 1500, signal: P.signal });
        this.prompt = res.data.prompt; promptCost = res.cost; promptUsage = usageText(res);
        const w = Math.round(Number(res.data.width_feet) || 0), h = Math.round(Number(res.data.height_feet) || 0);
        // Never plan below the minimum (the AI was told to; this makes sure the close-up check uses it too).
        const m = minMapFeet();
        this.planned = w >= 10 ? { width: m ? Math.max(w, m.long) : w, height: h ? (m ? Math.max(h, m.short) : h) : null } : null;
      } else { this.planned = null; this.prompt = plainPrompt(this.description, this.style, this.walls, this.walls && this.wallKey ? this.wallColor : null); }
      P.set(t(this.count > 1 ? "MTA20.SceneBuilder.Step.PaintingOther" : "MTA20.SceneBuilder.Step.PaintingOne", { n: this.count, model: this.model }));
      const { images, cost } = await generateImages({ model: this.model, prompt: this.prompt, n: this.count, signal: P.signal });
      if (!images.length) throw new AiError(t("MTA20.SceneBuilder.Error.NoPictures"));
      const start = this.results.length;
      this.results.push(...images.map((im, i) => ({ ...im, index: start + i, label: this.description, wallColor: this.walls && this.wallKey ? this.wallColor : null })));
      const total = cost != null && (promptCost != null || !this.useAi) ? cost + (promptCost ?? 0) : null;
      this.costLine = [t("MTA20.SceneBuilder.Cost.Images", { cost: money(cost) }),
        ...(this.useAi ? [t("MTA20.SceneBuilder.Cost.Prompt", { cost: promptUsage || money(promptCost) })] : []),
        ...(total != null ? [t("MTA20.SceneBuilder.Cost.Total", { cost: money(total) })] : []),
        t("MTA20.SceneBuilder.Cost.Seconds", { n: P.elapsed })].join(" · ");
      }
    } catch (err) {
      console.error("mta20 | scene builder", err);
      this.error = err instanceof AiError ? err.message : t("MTA20.SceneBuilder.Error.GenerationFailed", { error: err.message });
    }
    P.stop();
    this.busy = false;
    this.render();
  }

  static #onCancel() { this.progress.cancel(); }

  /** Use an image already in the Data folder (or any image path Foundry can serve). */
  static async #onPick() {
    const FP = foundry.applications.apps.FilePicker.implementation;
    new FP({ type: "image", callback: path => {
      const label = decodeURIComponent(path.split("/").pop()).replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ");
      this.results.push({ src: path, saved: path, index: this.results.length, label });
      if (!this.description) this.description = label;
      this.render();
    } }).render(true);
  }

  #pick(target) { return this.results[Number(target.closest("[data-result]")?.dataset.result)]; }

  /** Store a picture in Data/mta20-maps (Storyteller only) and return its path. */
  async #storeSrc(src, label, suffix) {
    if (!game.user.isGM) throw new Error(t("MTA20.SceneBuilder.Error.GmOnlySave"));
    const FP = foundry.applications.apps.FilePicker.implementation;
    try { await FP.browse("data", SAVE_DIR); } catch { await FP.createDirectory("data", SAVE_DIR); }
    const blob = await (await fetch(src)).blob();
    const ext = blob.type.includes("png") ? "png" : blob.type.includes("webp") ? "webp" : "jpg";
    const slug = String(label).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "map";
    const name = `${slug}-${Date.now().toString(36)}-${suffix}.${ext}`;
    const res = await FP.upload("data", SAVE_DIR, new File([blob], name, { type: blob.type }), {}, { notify: false });
    return res?.path ?? `${SAVE_DIR}/${name}`;
  }
  async #store(r) {
    r.saved ??= await this.#storeSrc(r.src, r.label || this.description, r.index + 1);
    return r.saved;
  }

  static async #onSave(event, target) {
    try { const p = await this.#store(this.#pick(target)); ui.notifications.info(t("MTA20.SceneBuilder.Notify.Saved", { path: p })); }
    catch (err) { ui.notifications.error(err.message); }
    this.render();
  }

  /** Read the zones, then create the scene with zones, lights, darkness and (optionally) a mood picture. */
  static async #onBuild(event, target) { return this.#buildFrom(this.#pick(target)); }

  /** Read lights, darkness and scale (and zones, walls when on), then create the scene from one result. */
  async #buildFrom(r) {
    const cfg = aiConfig();
    if (!aiReady()) { this.error = t("MTA20.SceneBuilder.Error.NeedsAi"); return this.render(); }
    if (r.plan) return this.#buildFromPlan(r);
    this.busy = true; this.error = ""; this.built = null;
    const P = this.progress;
    P.start(t("MTA20.SceneBuilder.Step.SavingMap"));
    await this.render();
    try {
      const path = await this.#store(r);
      const label = r.label || this.description || t("MTA20.SceneBuilder.DefaultSceneName");
      const sceneName = String(this.options.sceneName || label).slice(0, 60);
      let mood = null, walls = null, rooms = null;
      if (this.walls) {
        P.set(t("MTA20.SceneBuilder.Step.FindingWalls"));
        try {
          walls = await mapWalls(path, r.wallColor ?? (this.wallKey ? this.wallColor : null));
          const img = await loadImage(path);
          if (this.zones) {
            rooms = roomsFromWalls(walls, img.naturalWidth, img.naturalHeight, { neckPx: walls.neckPx, wallPx: walls.thickness, natural: walls.mode === "natural" });
            if (rooms.rooms.length < 2) rooms = null;   // the walls don't divide the map: read zones from the picture instead
          }
        } catch (err) { console.warn("mta20 | walls", err); ui.notifications.warn(t("MTA20.SceneBuilder.Notify.NoWalls", { error: err.message })); }
      }
      P.set(t("MTA20.SceneBuilder.Step.LayingGrid"));
      const g = await gridOverlay(path, GRID_COLS, { marks: rooms ? rooms.rooms.map(r => r.center) : [] });
      P.set(t(rooms ? "MTA20.SceneBuilder.Step.ReadingRooms" : this.zones ? "MTA20.SceneBuilder.Step.ReadingZones" : "MTA20.SceneBuilder.Step.ReadingLights", { model: cfg.model }));
      const res = rooms
        ? await generateStructured({ system: [ROOM_RULES], images: [g.url], prompt: `Areas: 1–${rooms.rooms.length}. Grid: columns A–${String.fromCharCode(64 + g.cols)}, rows 1–${g.rows}.${label ? ` The place: ${label}.` : ""}`,
            schema: ROOM_SCHEMA, name: "scene_rooms", maxTokens: 4000, signal: P.signal })
        : await generateStructured({ system: [ZONE_RULES], images: [g.url],
            prompt: `Grid: columns A–${String.fromCharCode(64 + g.cols)}, rows 1–${g.rows}.${label ? ` The place: ${label}.` : ""}`,
            schema: ZONE_SCHEMA, name: "scene_zones", maxTokens: 4000, signal: P.signal });
      const plan = rooms ? roomPlan(res.data, rooms, g) : zonePlan(res.data, g);
      if (this.zones && !plan.regions.length) throw new AiError(t("MTA20.SceneBuilder.Error.NoZonesFound"));
      if (!this.zones) plan.regions = [];
      let costs = [res.cost];
      if (this.mood && imagesReady() && plan.moodPrompt) {
        P.set(t("MTA20.SceneBuilder.Step.PaintingMood"));
        try {
          const m = await generateImages({ model: this.model, prompt: `Cinematic eye-level view, no text. ${plan.moodPrompt}`, n: 1, signal: P.signal });
          if (m.images[0]) { mood = await this.#storeSrc(m.images[0].src, label, "mood"); costs.push(m.cost); }
        } catch (err) { if (err.kind === "cancelled") throw err; console.warn("mta20 | mood picture", err); ui.notifications.warn(t("MTA20.SceneBuilder.Notify.NoMood", { error: err.message })); }
      }
      P.set(t("MTA20.SceneBuilder.Step.Creating"));
      const data = {
        name: sceneName, background: { src: path }, backgroundColor: String(game.settings.get("mta20", "sceneColor") || "#000000"),
        width: g.width, height: g.height, padding: 0,
        grid: { ...mapGrid(this.grid), ...gridForWidth(g.width, res.data?.width_feet) }, environment: { darknessLevel: plan.darkness }, tokenVision: false,
        flags: { mta20: { stMods: sceneModsFrom(res.data?.roll_modifiers), zones: plan.regions.length > 0, fit: true, mood: mood ? { src: mood } : null, builder: { prompt: this.prompt, model: this.model, moodPrompt: plan.moodPrompt, aligned: true, widthFeet: Math.round(Number(res.data?.width_feet) || 0) || null, plannedFeet: this.planned?.width ?? null,
          wallColor: walls ? (r.wallColor ?? (this.wallKey ? this.wallColor : null)) : null, neckPx: walls?.neckPx ?? null, thickness: walls?.thickness ?? null, wallMode: walls?.mode ?? null } } }
      };
      // Zones, lights and walls go in with the scene itself, so Foundry draws the scene once, whole. Adding Regions one
      // by one to a new scene can fail part-way through drawing and leave a grey veil over the map.
      // The map sits inside the scene's padding: place zones and lights relative to the map, not the canvas edge.
      const draft = new Scene.implementation(data);
      const { sceneX, sceneY } = draft.getDimensions();
      data.flags.mta20.builder.areas = (plan.areas ?? []).map(a => ({ name: a.name, points: a.points.map(p => ({ x: p.x + sceneX, y: p.y + sceneY })) }));
      data.regions = plan.regions.map(r => placeRegion(r, sceneX, sceneY));
      data.lights = plan.lights.length ? lightData(plan.lights.map(l => ({ ...l, x: l.x + sceneX, y: l.y + sceneY })), draft) : [];
      data.walls = walls ? wallDocs(walls, draft) : [];
      const scene = await Scene.implementation.create(data);
      // Foundry 14 keeps the picture on the scene's level; older versions on the scene itself (set above).
      const level = scene.levels?.get?.(scene.initialLevel) ?? scene.levels?.contents?.[0];
      if (level) await level.update({ "background.src": path });
      // Background sound to match (one light AI request); the Storyteller can change or switch it off.
      try { const { pickAmbience } = await import("./ambience.mjs"); P.set(t("MTA20.SceneBuilder.Step.Ambience")); await pickAmbience(scene, { on: true }); }
      catch (err) { console.warn("mta20 | ambience", err); }
      // A player handout of the mood picture, when the world makes them (AI Assistant settings → Pictures).
      try { const H = await import("./handouts.mjs"); if (H.autoHandouts()) { P.set(t("MTA20.SceneBuilder.Step.Handout")); await H.handoutForScene(scene, { signal: P.signal }); } }
      catch (err) { if (err?.kind === "cancelled") throw err; console.warn("mta20 | scene handout", err); ui.notifications.warn(t("MTA20.SceneBuilder.Notify.NoHandout", { error: err.message })); }
      const known = costs.every(c => c != null);
      this.built = { sceneId: scene.id, name: scene.name, zones: plan.zones, lights: plan.lights.length, darkness: plan.darkness, mood,
        walls: walls ? walls.walls.length : null, doors: walls ? walls.doors.length : null,
        wallMode: walls ? t(walls.mode === "colour" ? "MTA20.SceneBuilder.WallMode.Colour" : "MTA20.SceneBuilder.WallMode.Contrast") : null,
        cost: known ? money(costs.reduce((a, b) => a + b, 0)) : t("MTA20.SceneBuilder.Cost.Zones", { usage: usageText(res) }) };
      // A close-up: the picture shows far less than the place was planned at, so tokens crowd it at 5 feet a square.
      const est = Math.round(Number(res.data?.width_feet) || 0), planned = this.planned?.width ?? 0;
      const min = minMapFeet();
      if (est && planned && est < planned * 0.55) {
        this.built.closeUp = { est, planned };
        ui.notifications.warn(t("MTA20.SceneBuilder.Notify.CloseUp", { name: scene.name, est, planned }));
      } else if (est && min && est < min.long * 0.9) {
        // Painted smaller than the minimum map size: offer to count it as the minimum (things look a little larger).
        this.built.closeUp = { est, planned: min.long, small: true, across: min.across, squares: min.squares };
        ui.notifications.warn(t("MTA20.SceneBuilder.Notify.UnderMinimum", { name: scene.name, est, long: min.long, across: min.across, squares: min.squares }));
      }
      // Opened from a journal entry's "Build from this entry": tell it the scene is ready (links, NPC tokens).
      if (typeof this.options.onBuilt === "function") {
        P.set(t("MTA20.SceneBuilder.Step.Linking"));
        try { await this.options.onBuilt(scene); } catch (err) { console.error("mta20 | onBuilt", err); ui.notifications.warn(t("MTA20.SceneBuilder.Notify.LinkFailed", { error: err.message })); }
      }
    } catch (err) {
      console.error("mta20 | scene builder", err);
      this.error = err instanceof AiError ? err.message : t("MTA20.SceneBuilder.Error.BuildFailed", { error: err.message });
    }
    P.stop();
    this.busy = false;
    this.render();
  }

  /**
   * A map painted over a floor plan: the walls, doors, windows, lights and zones come from the plan (no reading of the
   * picture); the drift check measures how many of the plan's walls the painting kept and warns when it strayed.
   */
  async #buildFromPlan(r) {
    this.busy = true; this.error = ""; this.built = null;
    const P = this.progress;
    P.start(t("MTA20.SceneBuilder.Step.SavingMap"));
    await this.render();
    try {
      const FPL = await import("./floor-plan.mjs"), FP = await import("../rules/floorplan.mjs");
      const path = await this.#store(r);
      const label = r.label || this.description || t("MTA20.SceneBuilder.DefaultSceneName");
      P.set(t("MTA20.FloorPlan.Step.Drift"));
      // The drift check ran on the painting before the walls were drawn over it (so a warning means the art strayed).
      const drift = r.drift ?? await FPL.driftOf(r.plan, r.painted ?? path).catch(err => { console.warn("mta20 | drift check", err); return null; });
      P.set(t("MTA20.SceneBuilder.Step.Creating"));
      const scene = await FPL.buildPlanScene(r.plan, { name: String(this.options.sceneName || label).slice(0, 60), description: this.description, background: path,
        walls: this.walls, zones: this.zones, mood: this.mood && imagesReady(), signal: P.signal, builder: { prompt: this.prompt, model: this.model, drift: drift?.ratio ?? null } });
      try { const { pickAmbience } = await import("./ambience.mjs"); P.set(t("MTA20.SceneBuilder.Step.Ambience")); await pickAmbience(scene, { on: true }); }
      catch (err) { console.warn("mta20 | ambience", err); }
      try { const H = await import("./handouts.mjs"); if (H.autoHandouts()) { P.set(t("MTA20.SceneBuilder.Step.Handout")); await H.handoutForScene(scene, { signal: P.signal }); } }
      catch (err) { if (err?.kind === "cancelled") throw err; console.warn("mta20 | scene handout", err); ui.notifications.warn(t("MTA20.SceneBuilder.Notify.NoHandout", { error: err.message })); }
      const pct = drift?.ratio != null ? Math.round(drift.ratio * 100) : null;
      if (drift?.drifted) ui.notifications.warn(t("MTA20.FloorPlan.Drifted", { name: scene.name, pct }));
      const adj = FP.adjacency(r.plan), segs = this.walls ? FP.planSegments(r.plan) : [];
      this.built = { sceneId: scene.id, name: scene.name, zones: this.zones ? r.plan.rooms.map((x, i) => ({ name: x.name, notes: x.notes || x.type, adjacent: adj[i] })) : [],
        lights: scene.lights.size, darkness: scene.environment?.darknessLevel ?? 0, mood: scene.getFlag("mta20", "mood")?.src ?? null,
        walls: segs.filter(x => x.kind !== "door").length || null, doors: segs.filter(x => x.kind === "door").length, wallMode: t("MTA20.FloorPlan.WallMode"),
        fixes: r.plan.fixes.map(f => t(`MTA20.FloorPlan.Fix.${f.key}`, f.data ?? {})), drift: pct != null ? String(pct) : null, drifted: !!drift?.drifted, cost: t("MTA20.FloorPlan.NoMoreCost") };
      if (typeof this.options.onBuilt === "function") {
        P.set(t("MTA20.SceneBuilder.Step.Linking"));
        try { await this.options.onBuilt(scene); } catch (err) { console.error("mta20 | onBuilt", err); ui.notifications.warn(t("MTA20.SceneBuilder.Notify.LinkFailed", { error: err.message })); }
      }
    } catch (err) {
      console.error("mta20 | scene builder (plan)", err);
      this.error = err instanceof AiError ? err.message : t("MTA20.SceneBuilder.Error.BuildFailed", { error: err.message });
    }
    P.stop();
    this.busy = false;
    this.render();
  }

  /**
   * Build a scene with no window (Build everything): paint one map from `description`, then build it, with this
   * world's usual choices (style, mood picture, grid). Returns the Scene; throws on failure.
   */
  async autoBuild({ description, name, onStep = () => {}, signal = null } = {}) {
    this.description = description; this.count = 1;   // the scene name comes from the constructor: new SceneBuilder({ sceneName })
    const outer = signal;
    this.progress = { signal: outer, step: "", started: Date.now(), get elapsed() { return Math.round((Date.now() - this.started) / 1000); },
      start(t) { this.step = t; onStep(t); }, set(t) { this.step = t; onStep(t); }, stop() {}, cancel() {}, paint() {} };
    this.render = async () => this;
    await this.#paint();
    if (this.error || !this.results.length) throw new AiError(this.error || t("MTA20.SceneBuilder.Error.NoMapPainted"));
    await this.#buildFrom(this.results.at(-1));
    if (this.error || !this.built) throw new AiError(this.error || t("MTA20.SceneBuilder.Error.NotBuilt"));
    const scene = game.scenes.get(this.built.sceneId);
    // Built without anyone at the builder: a map painted under the minimum size counts as the minimum.
    if (this.built.closeUp?.small && scene) {
      await scene.setFlag("mta20", "builder.widthFeet", this.built.closeUp.planned);
      await rescaleScene(scene, { ask: false }).catch(err => console.warn("mta20 | minimum map size", err));
    }
    return scene;
  }

  static async #onView() { await game.scenes.get(this.built?.sceneId)?.view(); }

  /** A close-up map: size its grid as if it showed the planned width (the Storyteller confirms the number). */
  static async #onRescalePlanned() {
    const scene = game.scenes.get(this.built?.sceneId);
    if (!scene || !this.built?.closeUp) return;
    await scene.setFlag("mta20", "builder.widthFeet", this.built.closeUp.planned);
    const r = await rescaleScene(scene, { ask: true });
    if (r) { ui.notifications.info(t("MTA20.SceneBuilder.Notify.Rescaled", { name: scene.name, feet: r.widthFeet })); this.built.closeUp = null; this.render(); }
  }

  /** Find the walls and doors of the scene being viewed again, from its map picture. */
  static async #onRewall() {
    const scene = canvas?.scene;
    if (!scene) return ui.notifications.warn(t("MTA20.SceneBuilder.Notify.OpenScene"));
    try {
      const r = await redoWalls(scene);
      ui.notifications.info(t(r.mode === "colour" ? "MTA20.SceneBuilder.Notify.RewallColour" : "MTA20.SceneBuilder.Notify.RewallContrast", { name: scene.name, walls: r.walls, doors: r.doors }));
    } catch (err) { ui.notifications.error(err.message); }
  }

  /** Rebuild the zones of the scene being viewed from its walls. */
  static async #onRezone() {
    const scene = canvas?.scene;
    if (!scene) return ui.notifications.warn(t("MTA20.SceneBuilder.Notify.OpenScene"));
    this.busy = true; this.error = "";
    const P = this.progress;
    P.start(t("MTA20.SceneBuilder.Step.FindingRooms"));
    await this.render();
    try {
      const r = await zonesFromWalls(scene, { signal: P.signal });
      ui.notifications.info(t(r.named ? "MTA20.SceneBuilder.Notify.Rezoned" : "MTA20.SceneBuilder.Notify.RezonedUnnamed", { name: scene.name, n: r.zones.length, list: r.zones.map(z => z.name).join(", ") }));
    } catch (err) { console.error("mta20 | zones from walls", err); this.error = err.message; }
    P.stop(); this.busy = false; this.render();
  }

  /** Size the tokens of the scene being viewed to its map. */
  static async #onRescale() {
    const scene = canvas?.scene;
    if (!scene) return ui.notifications.warn(t("MTA20.SceneBuilder.Notify.OpenScene"));
    this.busy = true; this.error = "";
    const P = this.progress;
    P.start(t("MTA20.SceneBuilder.Step.Estimating"));
    await this.render();
    try {
      const r = await rescaleScene(scene, { signal: P.signal });
      if (r) ui.notifications.info(t("MTA20.SceneBuilder.Notify.TokenSized", { name: scene.name, feet: r.widthFeet, size: r.size }));
    } catch (err) { console.error("mta20 | token size", err); this.error = err instanceof AiError ? err.message : t("MTA20.SceneBuilder.Error.SizingFailed", { error: err.message }); }
    P.stop(); this.busy = false; this.render();
  }

  /** Remove every wall and door the builder made on the last built scene. */
  static async #onUnwall() {
    const scene = game.scenes.get(this.built?.sceneId);
    if (!scene) return;
    const n = await removeGeneratedWalls(scene);
    this.built.walls = 0; this.built.doors = 0;
    ui.notifications.info(t("MTA20.SceneBuilder.Notify.Unwalled", { n, name: scene.name }));
    this.render();
  }

  static #onOpen(event, target) {
    const r = this.#pick(target);
    new foundry.applications.apps.ImagePopout({ src: r.saved ?? r.src, window: { title: r.label || t("MTA20.SceneBuilder.MapTitle") } }).render(true);
  }
}
