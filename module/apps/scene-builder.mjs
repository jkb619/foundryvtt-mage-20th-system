/**
 * Scene Builder: from a description (or any image) to a ready, zone-based scene.
 *  1. Describe a place and pick a style; Grok writes a strict top-down prompt and xAI's image model paints candidate maps.
 *     Or pick an image already in Foundry's Data folder.
 *  2. "Build scene" lays a lettered grid over a copy of the map and asks the AI (any vision-capable model) to name the
 *     zones as grid cells, say which touch, where the light sources are, how dark it is and where Sleepers are likely.
 *  3. The system creates a gridless scene: the map as background, each zone as a Region (flags.mta20.zone), lights,
 *     darkness, and optionally a painted mood picture (flags.mta20.mood) shown by the mood panel above the canvas.
 * Image generation uses the xAI key from the AI Assistant settings; zone reading uses whichever provider is set there.
 */
import { aiConfig, generateStructured, AiError, usageText } from "../ai/providers.mjs";
import { AiProgress } from "./progress.mjs";
import { AiSettingsApp } from "../ai/settings.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;
const SAVE_DIR = "mta20-maps";
const DEFAULT_IMAGE_MODEL = "grok-imagine-image";
const GRID_COLS = 12;

export const MAP_STYLES = {
  painterly: { label: "Painterly and dark", text: "painterly digital illustration, rich muted colors, deep shadows, moody atmospheric lighting" },
  grimoire: { label: "Ink and wash (grimoire)", text: "ink and watercolor wash on aged paper, violet and gold accents, hand-drawn linework, mystical" },
  noir: { label: "Neon noir", text: "rain-wet surfaces, neon signs and sodium streetlights glowing in darkness, high contrast, cinematic" },
  gritty: { label: "Gritty realistic", text: "photorealistic textures, grime and wear, overcast natural light, realistic materials" }
};

/* ------------------------------------------------------------------ */
/*  Prompts and schemas                                                */
/* ------------------------------------------------------------------ */

const PROMPT_RULES = `You write prompts for an image model that must produce a tabletop RPG battle map for a gridless, zone-based game of Mage: The Ascension (modern World of Darkness).
The map MUST be an orthographic top-down view seen from directly overhead (90-degree bird's-eye view, like an architect's floor plan rendered as art): no perspective, no horizon, no sky, no tilted or isometric angle, no characters, no text, labels, letters, logos, grid or watermark.
Show the whole area edge to edge in a wide landscape frame, with clearly separate areas (rooms, counters, doorways, open floor, outdoor ground) so a game master can mark 3-6 zones on it.
Describe furniture and features as seen from above (tabletops, rooftops, car roofs, tops of shelves). Put the most important words about the overhead view first, then the place, then lighting and style. Keep it under 120 words.`;
const PROMPT_SCHEMA = { type: "object", additionalProperties: false, required: ["prompt"], properties: { prompt: { type: "string" } } };

const LIGHT_KINDS = ["lamp", "neon", "fire", "candle", "streetlight", "moonlight", "screen", "magic"];
const ZONE_RULES = `You prepare a top-down map for a gridless, zone-based game of Mage: The Ascension (modern World of Darkness).
The picture has a lettered grid drawn over it: columns A, B, C… from left to right and rows 1, 2, 3… from top to bottom; each cell is labelled with its name (for example C4).
1. Divide the playable area into 3 to 6 zones: areas a character can stand in, each with a short evocative name (for example "The bar", "Booths", "Back alley"). List every grid cell that belongs to each zone; every cell belongs to at most one zone; leave out solid walls and empty margins. Zones should be compact areas, not scattered cells.
2. List which zones touch (a character can walk from one to the other in a few steps).
3. Mark sleepers true for zones where ordinary people are likely to be present and see vulgar magick (a bar's customers, a street with passers-by).
4. List the visible light sources (lamps, neon signs, fires, candles, streetlights, moonlight through windows, screens, magical glows) by the cell they sit in, with a hex colour that matches the picture.
5. Give a darkness level from 0 (bright daylight) to 1 (pitch dark) that suits the picture.
6. Write mood_prompt: a prompt for a cinematic eye-level picture of the same place, as a character standing in it would see it, matching the map's style and lighting; no text, no visible faces in close-up; under 80 words.
7. Write notes for each zone: one short phrase on what is there (cover, exits, hazards).`;
const ZONE_SCHEMA = {
  type: "object", additionalProperties: false, required: ["zones", "adjacent", "lights", "darkness", "mood_prompt"],
  properties: {
    zones: { type: "array", items: { type: "object", additionalProperties: false, required: ["name", "cells", "sleepers", "notes"],
      properties: { name: { type: "string" }, cells: { type: "array", items: { type: "string" } }, sleepers: { type: "boolean" }, notes: { type: "string" } } } },
    adjacent: { type: "array", items: { type: "object", additionalProperties: false, required: ["a", "b"], properties: { a: { type: "string" }, b: { type: "string" } } } },
    lights: { type: "array", items: { type: "object", additionalProperties: false, required: ["cell", "kind", "color"],
      properties: { cell: { type: "string" }, kind: { type: "string", enum: LIGHT_KINDS }, color: { type: "string" } } } },
    darkness: { type: "number" },
    mood_prompt: { type: "string" }
  }
};

/** A prompt without the text AI: the same rules, filled in directly. */
function plainPrompt(description, style) {
  return `Orthographic top-down tabletop RPG battle map, viewed from directly overhead, 90-degree bird's-eye view, no perspective, no horizon, `
    + `no text, no labels, no grid, no people. ${description.trim().replace(/\.?$/, ".")} Whole area visible in a wide landscape frame, clearly separate areas. `
    + `Style: ${MAP_STYLES[style]?.text ?? style}.`;
}

/* ------------------------------------------------------------------ */
/*  xAI images                                                         */
/* ------------------------------------------------------------------ */

/** xAI REST helper: the address and key from the AI Assistant settings. */
async function xai(path, { method = "GET", body = null, signal = null } = {}) {
  const cfg = aiConfig();
  let res;
  try {
    res = await fetch(`${cfg.url}${path}`, {
      method, signal, headers: { Authorization: `Bearer ${cfg.apiKey}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined
    });
  } catch (err) {
    if (signal?.aborted) throw new AiError("Cancelled.", { kind: "cancelled" });
    throw new AiError("Could not reach the xAI API (network, or the browser blocked it).", { kind: "network" });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const m = data?.error?.message ?? data?.error ?? res.statusText;
    if (res.status === 401 || res.status === 403) throw new AiError(`xAI rejected the API key (${res.status}).`, { kind: "auth" });
    if (res.status === 429) throw new AiError("Rate limited by xAI (429). Wait a moment and try again.", { kind: "rate" });
    const e = new AiError(`xAI error ${res.status}: ${typeof m === "string" ? m : JSON.stringify(m)}`, { kind: "request", detail: data });
    e.status = res.status;
    throw e;
  }
  return data;
}

/** The image models this key can use (GET /image-generation-models, else image-like ids from /models). */
async function imageModels() {
  try {
    const d = await xai("/image-generation-models");
    if (d?.models?.length) return d.models.map(m => ({ id: m.id, label: m.id + (m.aliases?.length ? ` (also ${m.aliases.join(", ")})` : ""), price: m.image_price ?? null }));
  } catch (err) { if (err.kind === "auth" || err.kind === "network") throw err; }
  const all = await xai("/models");
  return (all?.data ?? []).filter(m => /image|imagine/i.test(m.id) && !/video/i.test(m.id)).map(m => ({ id: m.id, label: m.id, price: null }));
}

/**
 * Generate n images. Asks for a wide frame; if the API refuses that option, asks again without it.
 * @returns {Promise<{images: {src, revised}[], cost: number|null}>}
 */
async function generateImages({ model, prompt, n, signal }) {
  const base = { model, prompt, n, response_format: "b64_json" };
  let data;
  try { data = await xai("/images/generations", { method: "POST", body: { ...base, aspect_ratio: "16:9" }, signal }); }
  catch (err) {
    if (err.kind !== "request" || err.status !== 400 || !/aspect|ratio|unknown|unrecognized|invalid/i.test(err.message)) throw err;
    data = await xai("/images/generations", { method: "POST", body: base, signal });
  }
  const images = (data?.data ?? []).map(d => ({
    src: d.b64_json ? `data:${d.mime_type ?? "image/jpeg"};base64,${d.b64_json}` : d.url,
    revised: d.revised_prompt ?? ""
  })).filter(i => i.src);
  const ticks = Number(data?.usage?.cost_in_usd_ticks ?? data?.usage?.costInUsdTicks);
  return { images, cost: Number.isFinite(ticks) && ticks > 0 ? ticks / 1e10 : null };
}

/* ------------------------------------------------------------------ */
/*  Zone reading                                                       */
/* ------------------------------------------------------------------ */

const loadImage = src => new Promise((resolve, reject) => {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.onload = () => resolve(img);
  img.onerror = () => reject(new Error("Could not load the map image."));
  img.src = src;
});

/**
 * A copy of the map with a lettered grid on it, for the AI to name cells.
 * @returns {Promise<{url, cols, rows, width, height}>} width/height are the original image's pixels.
 */
export async function gridOverlay(src, cols = GRID_COLS) {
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
  return { url: c.toDataURL("image/jpeg", 0.85), cols, rows, width, height };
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
    zones.push({ name, cells, sleepers: !!z.sleepers, notes: String(z.notes ?? "").slice(0, 200), adjacent: new Set() });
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
    flags: { mta20: { zone: { sleepers: z.sleepers, notes: z.notes, adjacent: [...z.adjacent] } } }
  }));
  const cw = g.width / g.cols, ch = g.height / g.rows;
  const lights = (answer.lights ?? []).map(l => ({ ...l, at: parseCell(l.cell, g.cols, g.rows) })).filter(l => l.at)
    .slice(0, 16).map(l => ({ kind: l.kind, color: /^#[0-9a-f]{6}$/i.test(l.color) ? l.color : null,
      x: Math.round((l.at.col + 0.5) * cw), y: Math.round((l.at.row + 0.5) * ch) }));
  return { zones: zones.map(z => ({ name: z.name, sleepers: z.sleepers, notes: z.notes, adjacent: [...z.adjacent] })), regions, lights,
    darkness: Math.max(0, Math.min(1, Number(answer.darkness) || 0)), moodPrompt: String(answer.mood_prompt ?? "") };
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

const money = c => (c == null ? "not reported" : `$${c < 0.01 ? c.toFixed(4) : c.toFixed(3)}`);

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
      shapes: r.shapes.map(s => { const o = s.toObject?.() ?? { ...s }; return { ...o, x: o.x + sceneX, y: o.y + sceneY }; }) }));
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
    window: { title: "Scene Builder", icon: "fa-solid fa-map", resizable: true },
    position: { width: 1000, height: 840 },
    actions: {
      generate: SceneBuilder.#onGenerate, cancel: SceneBuilder.#onCancel, models: SceneBuilder.#onModels,
      pick: SceneBuilder.#onPick, save: SceneBuilder.#onSave, build: SceneBuilder.#onBuild, open: SceneBuilder.#onOpen,
      view: SceneBuilder.#onView, settings: () => new AiSettingsApp().render(true)
    }
  };
  static PARTS = { body: { template: "systems/mta20/templates/apps/scene-builder.hbs", scrollable: [".mta-mt-results"] } };

  description = ""; style = "painterly"; count = 3; useAi = true; mood = true;
  model = ""; models = [];
  prompt = ""; results = []; busy = false; error = ""; costLine = ""; built = null;
  progress = new AiProgress(this);

  constructor(options = {}) {
    super(options);
    this.model = game.settings.get("mta20", "aiImageModel") || DEFAULT_IMAGE_MODEL;
  }

  async _prepareContext() {
    const cfg = aiConfig();
    return {
      isGrok: cfg.provider === "grok" && !!cfg.apiKey, aiReady: !!(cfg.def && cfg.apiKey), isGM: game.user.isGM,
      description: this.description, style: this.style, styles: Object.fromEntries(Object.entries(MAP_STYLES).map(([k, v]) => [k, v.label])),
      count: this.count, counts: { 1: "1", 2: "2", 3: "3", 4: "4" }, useAi: this.useAi, mood: this.mood,
      model: this.model, models: this.models, prompt: this.prompt, results: this.results, built: this.built,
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
    el.querySelector("[data-field=model]")?.addEventListener("change", ev => { this.model = ev.target.value.trim(); game.settings.set("mta20", "aiImageModel", this.model); });
    // Each picture reports its real size once loaded.
    el.querySelectorAll("img[data-index]").forEach(img => {
      const show = () => { const s = el.querySelector(`[data-size="${img.dataset.index}"]`); if (s) s.textContent = `${img.naturalWidth} × ${img.naturalHeight} px`; };
      if (img.complete && img.naturalWidth) show(); else img.addEventListener("load", show, { once: true });
    });
  }

  _onClose(options) { this.progress.cancel(); super._onClose?.(options); }

  static async #onModels() {
    try {
      this.models = await imageModels();
      if (!this.models.length) ui.notifications.warn("This key lists no image models.");
      else if (!this.models.some(m => m.id === this.model)) { this.model = this.models[0].id; await game.settings.set("mta20", "aiImageModel", this.model); }
    } catch (err) { this.error = err.message; }
    this.render();
  }

  static async #onGenerate() {
    const el = this.element;
    this.description = el.querySelector("[data-field=description]").value.trim();
    this.model = el.querySelector("[data-field=model]").value.trim() || DEFAULT_IMAGE_MODEL;
    if (!this.description) { this.error = "Describe the place to map."; return this.render(); }
    const cfg = aiConfig();
    if (cfg.provider !== "grok" || !cfg.apiKey) { this.error = "Painting maps uses xAI (Grok). Choose xAI and enter its key in the AI Assistant settings, or use an image you already have."; return this.render(); }
    await game.settings.set("mta20", "aiImageModel", this.model);
    this.busy = true; this.error = ""; this.costLine = ""; this.built = null;
    const P = this.progress;
    P.start("Writing the image prompt…");
    await this.render();
    let promptCost = null, promptUsage = "";
    try {
      if (this.useAi) {
        const res = await generateStructured({ system: [PROMPT_RULES], prompt: `Place: ${this.description}\nStyle: ${MAP_STYLES[this.style].text}`,
          schema: PROMPT_SCHEMA, name: "map_prompt", maxTokens: 1500, signal: P.signal });
        this.prompt = res.data.prompt; promptCost = res.cost; promptUsage = usageText(res);
      } else this.prompt = plainPrompt(this.description, this.style);
      P.set(`Painting ${this.count} map${this.count > 1 ? "s" : ""} with ${this.model}… this can take a minute.`);
      const { images, cost } = await generateImages({ model: this.model, prompt: this.prompt, n: this.count, signal: P.signal });
      if (!images.length) throw new AiError("xAI returned no images.");
      const start = this.results.length;
      this.results.push(...images.map((im, i) => ({ ...im, index: start + i, label: this.description })));
      const total = cost != null && (promptCost != null || !this.useAi) ? cost + (promptCost ?? 0) : null;
      this.costLine = `Images: ${money(cost)}${this.useAi ? ` · prompt: ${promptUsage || money(promptCost)}` : ""}${total != null ? ` · total ${money(total)}` : ""} · ${P.elapsed}s`;
    } catch (err) {
      console.error("mta20 | scene builder", err);
      this.error = err instanceof AiError ? err.message : `Map generation failed: ${err.message}`;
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
    if (!game.user.isGM) throw new Error("Only the Storyteller can save files.");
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
    try { const p = await this.#store(this.#pick(target)); ui.notifications.info(`Saved to ${p}.`); }
    catch (err) { ui.notifications.error(err.message); }
    this.render();
  }

  /** Read the zones, then create the scene with zones, lights, darkness and (optionally) a mood picture. */
  static async #onBuild(event, target) {
    const r = this.#pick(target);
    const cfg = aiConfig();
    if (!(cfg.def && cfg.apiKey)) { this.error = "Reading zones needs the AI Assistant: set a provider and key first."; return this.render(); }
    this.busy = true; this.error = ""; this.built = null;
    const P = this.progress;
    P.start("Saving the map…");
    await this.render();
    try {
      const path = await this.#store(r);
      const label = r.label || this.description || "New scene";
      P.set("Laying a grid over the map…");
      const g = await gridOverlay(path);
      P.set(`Reading zones with ${cfg.model}…`);
      const res = await generateStructured({ system: [ZONE_RULES], images: [g.url],
        prompt: `Grid: columns A–${String.fromCharCode(64 + g.cols)}, rows 1–${g.rows}.${label ? ` The place: ${label}.` : ""}`,
        schema: ZONE_SCHEMA, name: "scene_zones", maxTokens: 4000, signal: P.signal });
      const plan = zonePlan(res.data, g);
      if (!plan.regions.length) throw new AiError("The AI found no zones on this map. Try again, or try another map.");
      let costs = [res.cost], mood = null;
      if (this.mood && cfg.provider === "grok" && plan.moodPrompt) {
        P.set("Painting the mood picture…");
        try {
          const m = await generateImages({ model: this.model, prompt: `Cinematic eye-level view, no text. ${plan.moodPrompt}`, n: 1, signal: P.signal });
          if (m.images[0]) { mood = await this.#storeSrc(m.images[0].src, label, "mood"); costs.push(m.cost); }
        } catch (err) { if (err.kind === "cancelled") throw err; console.warn("mta20 | mood picture", err); ui.notifications.warn(`No mood picture: ${err.message}`); }
      }
      P.set("Creating the scene…");
      const scene = await Scene.implementation.create({
        name: label.slice(0, 60), background: { src: path }, width: g.width, height: g.height, padding: 0.05,
        grid: { type: CONST.GRID_TYPES.GRIDLESS }, environment: { darknessLevel: plan.darkness }, tokenVision: false,
        flags: { mta20: { zones: true, mood: mood ? { src: mood } : null, builder: { prompt: this.prompt, model: this.model, moodPrompt: plan.moodPrompt, aligned: true } } }
      });
      // Foundry 14 keeps the picture on the scene's level; older versions on the scene itself (set above).
      const level = scene.levels?.get?.(scene.initialLevel) ?? scene.levels?.contents?.[0];
      if (level) await level.update({ "background.src": path });
      // The map sits inside the scene's padding: place zones and lights relative to the map, not the canvas edge.
      const { sceneX, sceneY } = scene.getDimensions();
      await scene.createEmbeddedDocuments("Region", plan.regions.map(r => ({ ...r, shapes: r.shapes.map(s => ({ ...s, x: s.x + sceneX, y: s.y + sceneY })) })));
      if (plan.lights.length) await scene.createEmbeddedDocuments("AmbientLight", lightData(plan.lights.map(l => ({ ...l, x: l.x + sceneX, y: l.y + sceneY })), scene));
      const known = costs.every(c => c != null);
      this.built = { sceneId: scene.id, name: scene.name, zones: plan.zones, lights: plan.lights.length, darkness: plan.darkness, mood,
        cost: known ? money(costs.reduce((a, b) => a + b, 0)) : `zones ${usageText(res)}` };
    } catch (err) {
      console.error("mta20 | scene builder", err);
      this.error = err instanceof AiError ? err.message : `Building the scene failed: ${err.message}`;
    }
    P.stop();
    this.busy = false;
    this.render();
  }

  static async #onView() { await game.scenes.get(this.built?.sceneId)?.view(); }

  static #onOpen(event, target) {
    const r = this.#pick(target);
    new foundry.applications.apps.ImagePopout({ src: r.saved ?? r.src, window: { title: r.label || "Map" } }).render(true);
  }
}
