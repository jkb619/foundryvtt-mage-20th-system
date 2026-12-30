/**
 * Scene ambience: background sound made live in each player's browser (Web Audio), so there are no sound files to
 * find, license or stream, and nothing to pay per use.
 *  - Layers: rain, wind, city, hum, drip, crowd, fire, machinery, night insects, water, room tone; plus a tension
 *    layer (a slow heartbeat and a low drone) that fades in while combat is running on the scene.
 *  - Space: open air, room, hall or cave (a generated reverb).
 *  - The mix lives on the scene (flags.mta20.ambience = { on, space, layers: { id: 0..1 } }), so every player hears
 *    the same place. The AI picks a mix from the scene's description (one light request); scenes made by the Scene
 *    Builder get one automatically.
 *  - The Storyteller switches it on and off and edits it from the mood panel bar (or game.mta20.ambience).
 *  - Each player sets their own volume (System Settings → "Scene ambience volume"; 0 turns it off).
 */
import { generateStructured, aiReady } from "../ai/providers.mjs";
import { onEveryDocument } from "../detached.mjs";
import { t } from "../i18n.mjs";

export const LAYERS = {
  room: "Room tone", rain: "Rain", wind: "Wind", city: "City rumble", hum: "Electrical hum", drip: "Dripping water",
  crowd: "Crowd murmur", fire: "Fire crackle", machine: "Machinery drone", night: "Night insects", water: "Water and waves"
};
export const SPACES = { open: "Open air", room: "Room", hall: "Large hall", cave: "Cave or tunnel" };
// LAYERS and SPACES are the English names, for the AI's instructions; these are the lang keys shown in the editor.
const LAYER_LABEL = {
  room: "MTA20.Ambience.Layer.room", rain: "MTA20.Ambience.Layer.rain", wind: "MTA20.Ambience.Layer.wind", city: "MTA20.Ambience.Layer.city",
  hum: "MTA20.Ambience.Layer.hum", drip: "MTA20.Ambience.Layer.drip", crowd: "MTA20.Ambience.Layer.crowd", fire: "MTA20.Ambience.Layer.fire",
  machine: "MTA20.Ambience.Layer.machine", night: "MTA20.Ambience.Layer.night", water: "MTA20.Ambience.Layer.water"
};
const SPACE_LABEL = { open: "MTA20.Ambience.Space.open", room: "MTA20.Ambience.Space.room", hall: "MTA20.Ambience.Space.hall", cave: "MTA20.Ambience.Space.cave" };
const S = (k, d = null) => { try { return game.settings.get("mta20", k); } catch { return d; } };

/* -------------------------------------------- */
/*  Settings and wiring                         */
/* -------------------------------------------- */

export function registerAmbience() {
  game.settings.register("mta20", "ambienceVolume", {
    name: "MTA20.Settings.ambienceVolume.Name", hint: "MTA20.Settings.ambienceVolume.Hint",
    scope: "client", config: true, type: Number, default: 0.5, range: { min: 0, max: 1, step: 0.05 }, onChange: () => engine.apply()
  });
  Hooks.on("canvasReady", () => engine.apply());
  Hooks.on("updateScene", (scene, changes) => { if (scene.id === canvas.scene?.id && foundry.utils.hasProperty(changes, "flags.mta20.ambience")) engine.apply(); });
  for (const h of ["combatStart", "updateCombat", "deleteCombat", "createCombat"]) Hooks.on(h, () => engine.apply());
  // The Storyteller's button: in the Ambient Sound tools.
  Hooks.on("getSceneControlButtons", controls => {
    const sounds = controls.sounds ?? (Array.isArray(controls) ? controls.find(c => c.name === "sounds") : null);
    if (!sounds?.tools || !game.user.isGM) return;
    const tool = { name: "mtaAmbience", order: 90, title: "MTA20.Ambience.Tool", icon: "fa-solid fa-wind", button: true, onChange: () => editAmbience() };
    if (Array.isArray(sounds.tools)) sounds.tools.push(tool); else sounds.tools.mtaAmbience = tool;
  });
  // Browsers only start sound after the player has clicked something: resume then.
  onEveryDocument("pointerdown", () => engine.resume(), { capture: true });
}

const mixOf = scene => scene?.getFlag("mta20", "ambience") ?? null;
const combatHere = () => !!game.combats?.find(c => c.started && c.scene?.id === canvas.scene?.id);

/* -------------------------------------------- */
/*  The engine                                  */
/* -------------------------------------------- */

class AmbienceEngine {
  ctx = null; master = null; wet = null; dry = null; convolver = null; layers = new Map(); space = null; timers = [];

  resume() { if (this.ctx?.state === "suspended") this.ctx.resume(); }

  #init() {
    if (this.ctx) return;
    const ctx = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.master = ctx.createGain(); this.master.gain.value = 0; this.master.connect(ctx.destination);
    this.dry = ctx.createGain(); this.dry.connect(this.master);
    this.convolver = ctx.createConvolver(); this.wet = ctx.createGain(); this.wet.gain.value = 0;
    this.convolver.connect(this.wet); this.wet.connect(this.master);
    this.bus = ctx.createGain(); this.bus.connect(this.dry); this.bus.connect(this.convolver);
  }

  /** Start, change or stop the sound to match the viewed scene, the player's volume and combat. */
  apply() {
    const mix = mixOf(canvas?.scene);
    const vol = Number(S("ambienceVolume", 0.5)) || 0;
    const on = !!(mix?.on && vol > 0);
    if (!on) { if (this.ctx) this.#ramp(this.master.gain, 0, 1.5); return; }
    this.#init();
    this.resume();
    this.#setSpace(mix.space || "room");
    const want = { ...(mix.layers ?? {}) };
    want.tension = combatHere() ? 0.55 : 0;
    for (const id of new Set([...Object.keys(want), ...this.layers.keys()])) this.#level(id, Number(want[id]) || 0);
    this.#ramp(this.master.gain, vol * 0.9, 2);
  }

  #ramp(param, v, secs) {
    const t = this.ctx.currentTime;
    param.cancelScheduledValues(t); param.setValueAtTime(param.value, t); param.linearRampToValueAtTime(v, t + secs);
  }

  #setSpace(space) {
    if (this.space === space) return;
    this.space = space;
    const { len, decay, mix } = { open: { len: 0.6, decay: 4, mix: 0.08 }, room: { len: 0.9, decay: 3, mix: 0.18 }, hall: { len: 2.4, decay: 2, mix: 0.3 }, cave: { len: 3.5, decay: 1.6, mix: 0.45 } }[space] ?? { len: 0.9, decay: 3, mix: 0.18 };
    const rate = this.ctx.sampleRate, n = Math.floor(rate * len), ir = this.ctx.createBuffer(2, n, rate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** decay; }
    this.convolver.buffer = ir;
    this.#ramp(this.wet.gain, mix, 1.5);
  }

  /** Fade a layer to a level, building it the first time it is needed. */
  #level(id, v) {
    let L = this.layers.get(id);
    if (!L) {
      if (v <= 0) return;
      const build = BUILD[id]; if (!build) return;
      const out = this.ctx.createGain(); out.gain.value = 0; out.connect(this.bus);
      L = { out, stop: build(this.ctx, out) };
      this.layers.set(id, L);
    }
    L.target = Math.max(0, Math.min(1, v));
    this.#ramp(L.out.gain, L.target, 2.5);
    // A layer turned down to nothing is taken apart once it has faded.
    if (L.target === 0) setTimeout(() => { if (L.target === 0 && this.layers.get(id) === L) { try { L.stop(); } catch { /* already stopped */ } L.out.disconnect(); this.layers.delete(id); } }, 3000);
  }
}
const engine = new AmbienceEngine();

/* -------------------------------------------- */
/*  Layers                                      */
/* -------------------------------------------- */

/** Looping noise: white, pink-ish or brown, a few seconds long. */
function noise(ctx, kind = "white", secs = 4) {
  const n = Math.floor(ctx.sampleRate * secs), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
  let b = 0, p = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const w = Math.random() * 2 - 1;
    if (kind === "brown") { b = (b + 0.02 * w) / 1.02; d[i] = b * 3.5; }
    else if (kind === "pink") { p[0] = 0.997 * p[0] + 0.029 * w; p[1] = 0.985 * p[1] + 0.032 * w; p[2] = 0.95 * p[2] + 0.048 * w; d[i] = (p[0] + p[1] + p[2] + w * 0.05) * 1.6; }
    else d[i] = w * 0.5;
  }
  const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true; src.start(0, Math.random() * secs);
  return src;
}
const filt = (ctx, type, freq, q = 0.7) => { const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; return f; };
const gain = (ctx, v) => { const g = ctx.createGain(); g.gain.value = v; return g; };
/** A slow random swell on a gain (or any param): every few seconds a new target. */
function wander(ctx, param, lo, hi, every = 3) {
  let alive = true;
  const step = () => { if (!alive) return; const t = ctx.currentTime; param.linearRampToValueAtTime(lo + Math.random() * (hi - lo), t + every); setTimeout(step, every * 1000); };
  step();
  return () => { alive = false; };
}
/** Short sounds at random intervals (drips, crackles, chirps). */
function scatter(ctx, out, fn, minMs, maxMs) {
  let alive = true;
  const go = () => { if (!alive) return; if (ctx.state === "running") fn(ctx, out); setTimeout(go, minMs + Math.random() * (maxMs - minMs)); };
  setTimeout(go, Math.random() * maxMs);
  return () => { alive = false; };
}
const ping = (ctx, out, freq, dur, vol, type = "sine") => {
  const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.value = freq;
  const t = ctx.currentTime; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.05);
};

const BUILD = {
  room(ctx, out) { const n = noise(ctx, "brown"); n.connect(filt(ctx, "lowpass", 400)).connect(gain(ctx, 0.25)).connect(out); return () => n.stop(); },
  rain(ctx, out) {
    const n = noise(ctx, "white"), g = gain(ctx, 0.35);
    n.connect(filt(ctx, "highpass", 500)).connect(filt(ctx, "lowpass", 7000)).connect(g).connect(out);
    const s1 = wander(ctx, g.gain, 0.25, 0.45, 4);
    const s2 = scatter(ctx, out, (c, o) => ping(c, o, 2500 + Math.random() * 3000, 0.03, 0.05, "triangle"), 40, 160);
    return () => { s1(); s2(); n.stop(); };
  },
  wind(ctx, out) {
    const n = noise(ctx, "pink"), f = filt(ctx, "bandpass", 500, 1.2), g = gain(ctx, 0.4);
    n.connect(f).connect(g).connect(out);
    const s1 = wander(ctx, f.frequency, 250, 900, 5), s2 = wander(ctx, g.gain, 0.15, 0.55, 6);
    return () => { s1(); s2(); n.stop(); };
  },
  city(ctx, out) {
    const n = noise(ctx, "brown"), g = gain(ctx, 0.6);
    n.connect(filt(ctx, "lowpass", 260)).connect(g).connect(out);
    const s1 = wander(ctx, g.gain, 0.4, 0.75, 5);
    // A distant horn or siren now and then.
    const s2 = scatter(ctx, out, (c, o) => { const f = 380 + Math.random() * 120; ping(c, o, f, 0.7, 0.025, "sawtooth"); ping(c, o, f * 1.26, 0.7, 0.015, "sawtooth"); }, 9000, 22000);
    return () => { s1(); s2(); n.stop(); };
  },
  hum(ctx, out) {
    const oscs = [[60, 0.05], [120, 0.04], [180, 0.02], [240, 0.012]].map(([f, v]) => { const o = ctx.createOscillator(); o.frequency.value = f; o.connect(gain(ctx, v)).connect(out); o.start(); return o; });
    const n = noise(ctx, "white"); n.connect(filt(ctx, "bandpass", 3500, 4)).connect(gain(ctx, 0.015)).connect(out);
    return () => { oscs.forEach(o => o.stop()); n.stop(); };
  },
  drip(ctx, out) {
    const s = scatter(ctx, out, (c, o) => { const f = 700 + Math.random() * 1600; ping(c, o, f, 0.25, 0.12); ping(c, o, f * 1.5, 0.12, 0.04); }, 500, 2600);
    return () => s();
  },
  crowd(ctx, out) {
    const n = noise(ctx, "pink"), f = filt(ctx, "bandpass", 700, 0.9), g = gain(ctx, 0.35);
    n.connect(f).connect(g).connect(out);
    const s1 = wander(ctx, g.gain, 0.2, 0.5, 1.2), s2 = wander(ctx, f.frequency, 450, 1100, 1.5);
    return () => { s1(); s2(); n.stop(); };
  },
  fire(ctx, out) {
    const n = noise(ctx, "brown"); n.connect(filt(ctx, "lowpass", 500)).connect(gain(ctx, 0.35)).connect(out);
    const s = scatter(ctx, out, (c, o) => { const b = noise(c, "white", 0.1); const g = c.createGain(); const t = c.currentTime; g.gain.setValueAtTime(0.18 * Math.random(), t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05); b.connect(filt(c, "highpass", 1500)).connect(g).connect(o); b.stop(t + 0.08); }, 60, 400);
    return () => { s(); n.stop(); };
  },
  machine(ctx, out) {
    const mk = (f, type, v) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.connect(filt(ctx, "lowpass", 300)).connect(gain(ctx, v)).connect(out); o.start(); return o; };
    const oscs = [mk(55, "sawtooth", 0.08), mk(55.7, "sawtooth", 0.07), mk(110, "square", 0.02)];
    const n = noise(ctx, "brown"); n.connect(filt(ctx, "bandpass", 180, 2)).connect(gain(ctx, 0.25)).connect(out);
    return () => { oscs.forEach(o => o.stop()); n.stop(); };
  },
  night(ctx, out) {
    const s = scatter(ctx, out, (c, o) => { const f = 4200 + Math.random() * 600; for (let i = 0; i < 3; i++) setTimeout(() => ping(c, o, f, 0.04, 0.03), i * 70); }, 400, 1400);
    return () => s();
  },
  water(ctx, out) {
    const n = noise(ctx, "brown"), f = filt(ctx, "lowpass", 700), g = gain(ctx, 0.5);
    n.connect(f).connect(g).connect(out);
    const s1 = wander(ctx, g.gain, 0.15, 0.75, 3.5), s2 = wander(ctx, f.frequency, 400, 1400, 3.5);
    return () => { s1(); s2(); n.stop(); };
  },
  tension(ctx, out) {
    const o = ctx.createOscillator(); o.frequency.value = 41; o.connect(gain(ctx, 0.12)).connect(out); o.start();
    const beat = setInterval(() => { if (ctx.state !== "running") return; ping(ctx, out, 58, 0.18, 0.35); setTimeout(() => ping(ctx, out, 52, 0.22, 0.28), 230); }, 860);
    return () => { clearInterval(beat); o.stop(); };
  }
};

/* -------------------------------------------- */
/*  Choosing the mix                            */
/* -------------------------------------------- */

const TASK = `# Task: choose the background sound for a scene in a Mage: The Ascension game
From the scene's description, choose levels (0 to 1) for these sound layers, and the kind of space. Most scenes use two to four layers; 0 leaves a layer out. Keep the total gentle: it sits under talk at the table.
Layers: ${Object.entries(LAYERS).map(([k, v]) => `${k} (${v})`).join(", ")}.
Spaces: open (outdoors), room (ordinary indoor room), hall (large indoor space: warehouse, church, station), cave (cave, sewer, tunnel, basement).
Return JSON: { "space": "...", "layers": { "<layer>": 0.0, ... }, "note": "one short line describing the soundscape" }`;
const SCHEMA = { type: "object", additionalProperties: false, required: ["space", "layers", "note"], properties: {
  space: { type: "string" }, note: { type: "string" },
  layers: { type: "object", additionalProperties: false, required: Object.keys(LAYERS), properties: Object.fromEntries(Object.keys(LAYERS).map(k => [k, { type: "number" }])) } } };

/** A rough mix from keywords, when the AI isn't set up. */
function guess(text) {
  const t = String(text).toLowerCase(), L = { room: 0.4 };
  const has = (...w) => w.some(x => t.includes(x));
  let space = has("street", "alley", "park", "roof", "outside", "road", "forest", "field", "lot") ? "open" : has("cave", "sewer", "tunnel", "basement", "crypt") ? "cave" : has("warehouse", "church", "station", "hall", "factory", "cathedral") ? "hall" : "room";
  if (has("rain", "storm", "wet")) L.rain = 0.5;
  if (has("wind", "roof", "cliff", "desert")) L.wind = 0.4;
  if (has("city", "street", "alley", "traffic", "downtown")) L.city = 0.5;
  if (has("lab", "office", "fluorescent", "server", "hospital")) L.hum = 0.4;
  if (has("cave", "sewer", "drip", "pumping", "basement", "flood")) L.drip = 0.5;
  if (has("bar", "club", "diner", "crowd", "party", "market")) L.crowd = 0.45;
  if (has("fire", "candle", "hearth", "burning")) L.fire = 0.45;
  if (has("factory", "machine", "engine", "pump", "generator", "technocra")) L.machine = 0.4;
  if (has("night", "forest", "field", "swamp")) L.night = 0.35;
  if (has("river", "sea", "dock", "harbour", "harbor", "lake", "water")) L.water = 0.45;
  return { space, layers: L };
}

/** Choose and save a mix for a scene (AI when set up, otherwise keywords). Storyteller only. */
export async function pickAmbience(scene = canvas?.scene, { on = true } = {}) {
  if (!game.user.isGM || !scene) return null;
  const b = scene.getFlag("mta20", "builder") ?? {};
  const desc = [scene.navName || scene.name, b.prompt, b.moodPrompt].filter(Boolean).join(". ").slice(0, 2000);
  let mix = guess(desc), note = "";
  if (aiReady()) {
    try {
      const res = await generateStructured({ system: [TASK], name: "scene_ambience", schema: SCHEMA, maxTokens: 500, light: true, prompt: `Scene: ${desc}` });
      const d = res.data ?? {};
      mix = { space: SPACES[d.space] ? d.space : mix.space, layers: Object.fromEntries(Object.entries(d.layers ?? {}).filter(([k, v]) => LAYERS[k] && v > 0).map(([k, v]) => [k, Math.round(Math.min(1, v) * 100) / 100])) };
      note = d.note ?? "";
    } catch (err) { console.warn("mta20 | ambience", err); }
  }
  await scene.setFlag("mta20", "ambience", { on, ...mix, note });
  return scene.getFlag("mta20", "ambience");
}

/* -------------------------------------------- */
/*  The Storyteller's editor                    */
/* -------------------------------------------- */

export async function editAmbience(scene = canvas?.scene) {
  if (!game.user.isGM || !scene) return;
  const { DialogV2 } = foundry.applications.api;
  let mix = mixOf(scene) ?? { on: false, space: "room", layers: { room: 0.4 } };
  const render = () => `<p class="mta-hint">${t("MTA20.Ambience.Hint")}${mix.note ? ` <i>${foundry.utils.escapeHTML(mix.note)}</i>` : ""}</p>
    <label class="mta-check"><input type="checkbox" name="on" ${mix.on ? "checked" : ""}/><span>${t("MTA20.Ambience.PlayHere")}</span></label>
    <label>${t("MTA20.Ambience.Space.Label")} <select name="space">${Object.keys(SPACES).map(k => `<option value="${k}" ${mix.space === k ? "selected" : ""}>${t(SPACE_LABEL[k])}</option>`).join("")}</select></label>
    <div class="mta-amb-layers">${Object.keys(LAYERS).map(k => `<label><span>${t(LAYER_LABEL[k])}</span><input type="range" name="l.${k}" min="0" max="1" step="0.05" value="${mix.layers?.[k] ?? 0}"/></label>`).join("")}</div>
    <p class="mta-hint">${t("MTA20.Ambience.CombatHint")}</p>`;
  const read = form => {
    const f = new foundry.applications.ux.FormDataExtended(form).object;
    return { ...mix, on: !!f.on, space: f.space, layers: Object.fromEntries(Object.keys(LAYERS).map(k => [k, Number(f[`l.${k}`]) || 0]).filter(([, v]) => v > 0)) };
  };
  const res = await DialogV2.wait({
    window: { title: t("MTA20.Ambience.Title", { scene: scene.navName || scene.name }), icon: "fa-solid fa-volume-high" }, classes: ["mta20", "mta-dialog", "mta-ambience"], position: { width: 420 }, rejectClose: false,
    content: render(),
    render: (ev, dialog) => {
      // Changes are heard at once (saved on the scene); Cancel puts the old mix back.
      const save = foundry.utils.debounce(() => scene.setFlag("mta20", "ambience", read(dialog.element.querySelector("form"))), 350);
      dialog.element.querySelector("form")?.addEventListener("input", save);
    },
    buttons: [
      ...(aiReady() ? [{ action: "ai", label: "MTA20.Ambience.PickAi", icon: "fa-solid fa-wand-magic-sparkles", class: "mta-ai" }] : []),
      { action: "save", label: "MTA20.Common.Done", icon: "fa-solid fa-check", default: true, callback: (ev, btn) => read(btn.form) },
      { action: "cancel", label: "MTA20.Common.Cancel", icon: "fa-solid fa-xmark" }]
  });
  if (res === "ai") { await pickAmbience(scene, { on: true }); return editAmbience(scene); }
  if (res && typeof res === "object") await scene.setFlag("mta20", "ambience", res);
  else if (res === "cancel" || res === null) await scene.setFlag("mta20", "ambience", mix);
}

export { engine as ambienceEngine };
