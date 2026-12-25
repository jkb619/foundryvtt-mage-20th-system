/**
 * Sphere sounds: a short sound when magick lands, in the lead Sphere's voice, alongside the Sphere effects.
 *  - Built in: each Sphere's sound is synthesised live with Web Audio (no files): Forces crackles, Life chimes,
 *    Time ticks and swells backwards, Entropy hisses away, Correspondence whooshes and pings, Matter clinks,
 *    Mind wavers, Prime rings a bright chord, Spirit whispers. Coincidental magick is quiet, vulgar louder and
 *    harsher; a botch is detuned and collapsing; a failed casting sputters.
 *  - The Storyteller can give any Sphere (and botches and fizzles) a sound file of their own, or have the AI make
 *    one with a Sound effects key (Game Settings → Sphere sounds).
 *  - Each player can turn them off ("Sphere sounds", separate from the visual "Sphere effects"); they play at
 *    Foundry's interface volume.
 * Fed by the cast (apps/sphere-fx.mjs sends a "sphere-sound" message to everyone).
 */
import { t } from "../i18n.mjs";

const SPHERES = ["correspondence", "entropy", "forces", "life", "matter", "mind", "prime", "spirit", "time"];
const SLOTS = [...SPHERES, "botch", "fizzle"];
const LABEL = { botch: "MTA20.SphereSound.Botch", fizzle: "MTA20.SphereSound.Fizzle" };
const S = k => { try { return game.settings.get("mta20", k); } catch { return null; } };

/** What to play for a casting: the slot (a Sphere, botch or fizzle), how loud and how long. Pure, for the rules tests. */
export function soundPlan({ spheres = [], level = 1, style = "coincidental", botch = false, fizzle = false } = {}) {
  const slot = botch ? "botch" : fizzle ? "fizzle" : SPHERES.includes(spheres[0]) ? spheres[0] : "prime";
  const vulgar = style !== "coincidental";
  const gain = fizzle ? 0.25 : Math.min(1, (vulgar ? (style === "witnessed" ? 0.85 : 0.7) : 0.4) + 0.04 * Math.max(0, level - 1));
  const seconds = fizzle ? 0.8 : botch ? 1.6 : vulgar ? 1.6 : 1.2;
  return { slot, gain: Math.round(gain * 100) / 100, seconds, harsh: vulgar || botch, sphere: spheres[0] ?? "prime" };
}

export function registerSphereSounds() {
  game.settings.register("mta20", "sphereSounds", {
    name: "MTA20.Settings.sphereSounds.Name", hint: "MTA20.Settings.sphereSounds.Hint",
    scope: "client", config: true, type: Boolean, default: true
  });
  game.settings.register("mta20", "sphereSoundFiles", { scope: "world", config: false, type: Object, default: {} });
  game.settings.registerMenu("mta20", "sphereSoundMenu", {
    name: "MTA20.Settings.sphereSoundMenu.Name", label: "MTA20.Settings.sphereSoundMenu.Label", icon: "fa-solid fa-volume-high",
    hint: "MTA20.Settings.sphereSoundMenu.Hint", type: SphereSoundApp, restricted: true
  });
}

/** Play the sound for a casting, on this computer. */
export function playSphereSound(msg) {
  const plan = soundPlan(msg);
  globalThis.__mtaLastSphereSound = plan;            // for the smoke test
  if (!S("sphereSounds")) return plan;
  const vol = (() => { try { return game.settings.get("core", "globalInterfaceVolume"); } catch { return 0.5; } })();
  if (vol <= 0) return plan;
  const file = S("sphereSoundFiles")?.[plan.slot];
  if (file) { foundry.audio.AudioHelper.play({ src: file, volume: vol * plan.gain, loop: false }, false); return plan; }
  try { synth(plan, vol); } catch (err) { console.debug("mta20 | Sphere sound", err); }
  return plan;
}

/* ---------------- the built-in sounds (Web Audio) ---------------- */
let _ctx = null;
const ctx = () => (_ctx ??= new (window.AudioContext || window.webkitAudioContext)());

/** A tiny Web Audio toolkit around an output node. */
export function kit(ac, out, T) {
  const t0 = ac.currentTime + 0.02;
  const env = (node, a = 0.02, peak = 1, end = T, start = 0) => { const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t0 + start); g.gain.exponentialRampToValueAtTime(peak, t0 + start + a); g.gain.exponentialRampToValueAtTime(0.0001, t0 + Math.max(start + a + 0.01, end)); node.connect(g); g.connect(out); return g; };
  const osc = (type, f, start = 0) => { const o = ac.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t0 + start); o.start(t0 + start); o.stop(t0 + T + 0.1); return o; };
  const noise = (dur = T, start = 0) => { const b = ac.createBuffer(1, Math.ceil(ac.sampleRate * dur), ac.sampleRate); const d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; const s = ac.createBufferSource(); s.buffer = b; s.start(t0 + start); return s; };
  const filter = (node, type, f, q = 1) => { const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; node.connect(fl); return fl; };
  return { t0, env, osc, noise, filter };
}
export function output(volume, gain) {
  const ac = ctx(); if (ac.state === "suspended") ac.resume();
  const out = ac.createGain(); out.gain.value = volume * gain * 0.6; out.connect(ac.destination);
  return { ac, out };
}

/** One voice: a Sphere's sound, botch, fizzle, or a special accent (furnace, bell, pulse...). */
function voice(ac, out, slot, T, harsh = false) {
  const { t0, env, osc, noise, filter } = kit(ac, out, T);
  switch (slot) {
    case "forces": { for (let i = 0; i < 5; i++) { const n = noise(0.08, i * 0.07); env(filter(n, "highpass", 2500), 0.005, 0.9, i * 0.07 + 0.07, i * 0.07); } env(osc("square", 55), 0.01, 0.3, 0.6); break; }
    case "life": { [523, 659, 784, 1047].forEach((f, i) => env(osc("sine", f, i * 0.12), 0.05, 0.5, T, i * 0.12)); break; }
    case "time": { for (let i = 0; i < 6; i++) env(filter(noise(0.03, i * 0.15), "bandpass", 3000, 8), 0.002, 0.7, i * 0.15 + 0.05, i * 0.15); const sw = osc("triangle", 880); sw.frequency.exponentialRampToValueAtTime(220, t0 + T); env(sw, T * 0.7, 0.4, T); break; }
    case "entropy": { const n = filter(noise(), "lowpass", 4000); n.frequency.exponentialRampToValueAtTime(200, t0 + T); env(n, 0.01, 0.6, T); break; }
    case "correspondence": { env(filter(noise(), "bandpass", 400, 2), 0.3, 0.5, T * 0.7); env(osc("sine", 1568, T * 0.6), 0.005, 0.5, T, T * 0.6); break; }
    case "matter": { [1200, 1650, 2100].forEach((f, i) => env(osc("triangle", f, i * 0.09), 0.002, 0.45, 0.35 + i * 0.09, i * 0.09)); env(osc("sine", 180), 0.01, 0.3, 0.5); break; }
    case "mind": { const o = osc("sine", 440); const lfo = osc("sine", 5.5); const d = ac.createGain(); d.gain.value = 25; lfo.connect(d); d.connect(o.frequency); o.frequency.linearRampToValueAtTime(660, t0 + T); env(o, 0.15, 0.5, T); break; }
    case "prime": { [392, 494, 587, 784].forEach(f => env(osc("sine", f), 0.03, 0.3, T)); env(osc("triangle", 1568), 0.01, 0.15, T * 0.6); break; }
    case "spirit": { env(filter(noise(), "bandpass", 900, 6), 0.3, 0.8, T); env(osc("sine", 330), 0.4, 0.15, T); break; }
    case "botch": { const o = osc("sawtooth", 300); o.detune.value = -45; o.frequency.exponentialRampToValueAtTime(60, t0 + T); env(filter(o, "lowpass", 1200), 0.01, 0.5, T); env(filter(noise(), "lowpass", 300), 0.01, 0.4, T * 0.8); break; }
    case "fizzle": { for (let i = 0; i < 4; i++) env(filter(noise(0.05, i * 0.18), "highpass", 1800), 0.003, Math.max(0.05, 0.4 - i * 0.08), i * 0.18 + 0.06, i * 0.18); break; }
    // Accents for particular Paths and powers.
    case "furnace": { const n = filter(noise(), "lowpass", 500); env(n, 0.2, 0.9, T); env(filter(noise(), "bandpass", 1800, 3), 0.1, 0.25, T * 0.8); break; }
    case "bell": { [880, 1320, 2217].forEach((f, i) => env(osc("sine", f), 0.003, 0.5 / (i + 1), T)); break; }
    case "pulse": { for (let i = 0; i < 3; i++) env(osc("sine", 62, i * 0.45), 0.02, 0.8, i * 0.45 + 0.2, i * 0.45); break; }
    case "thunder": { env(filter(noise(), "lowpass", 260), 0.05, 1, T); break; }
    case "rattle": { for (let i = 0; i < 7; i++) env(filter(noise(0.03, i * 0.06), "bandpass", 2500, 4), 0.002, 0.6, i * 0.06 + 0.04, i * 0.06); break; }
    case "bubble": { for (let i = 0; i < 6; i++) { const o = osc("sine", 300 + Math.random() * 500, i * 0.12); o.frequency.exponentialRampToValueAtTime(1200, t0 + i * 0.12 + 0.08); env(o, 0.005, 0.35, i * 0.12 + 0.1, i * 0.12); } break; }
    case "thump": { const o = osc("sine", 90); o.frequency.exponentialRampToValueAtTime(40, t0 + 0.4); env(o, 0.005, 1, 0.5); break; }
  }
  if (harsh) { const o = osc("sawtooth", slot === "botch" ? 70 : 110); o.detune.value = 30; env(filter(o, "lowpass", 600), 0.05, 0.25, T * 0.9); }
}

function synth(plan, volume) {
  const { ac, out } = output(volume, plan.gain);
  voice(ac, out, plan.slot, plan.seconds, plan.harsh);
}

/* ---------------- hedge magic and psychic powers ---------------- */
/** Accents for Paths and phenomena whose character isn't just their Sphere's. */
const ACCENT = { hellfire: "furnace", pyrokinesis: "furnace", divination: "bell", healing: "pulse", "psychic healing": "pulse", "weather control": "thunder",
  fortune: "rattle", alchemy: "bubble", psychokinesis: "thump", starlight: "bell" };

/**
 * What to play for a sorcerer's casting. Pure, for the rules tests. Hedge magic: a low ritual drone (longer and
 * doubled for rituals) with the Path's accent; psychic powers: a thin high ring and a heartbeat with the power's accent.
 */
export function sorcerySoundPlan({ kind = "path", name = "", looks = [], botch = false, fizzle = false } = {}) {
  const key = String(name).toLowerCase();
  const psychic = kind === "psychic";
  return { slot: `${psychic ? "psychic" : "path"}:${key}`, base: psychic ? "psychic" : "hedge", ritual: kind === "ritual",
    accent: botch ? "botch" : fizzle ? "fizzle" : ACCENT[key] ?? looks[0] ?? "prime",
    gain: fizzle ? 0.25 : botch ? 0.7 : 0.5, seconds: fizzle ? 0.9 : kind === "ritual" ? 2.6 : psychic ? 1.4 : 1.8 };
}

/** Play a sorcerer's sound, on this computer. */
export function playSorcerySound(msg) {
  const plan = sorcerySoundPlan(msg);
  globalThis.__mtaLastSorcerySound = plan;           // for the smoke test
  if (!S("sphereSounds")) return plan;
  const vol = (() => { try { return game.settings.get("core", "globalInterfaceVolume"); } catch { return 0.5; } })();
  if (vol <= 0) return plan;
  const file = S("sphereSoundFiles")?.[plan.slot];
  if (file) { foundry.audio.AudioHelper.play({ src: file, volume: vol * plan.gain, loop: false }, false); return plan; }
  try {
    const { ac, out } = output(vol, plan.gain), T = plan.seconds;
    const { env, osc, noise, filter } = kit(ac, out, T);
    if (plan.base === "hedge") {
      // A low ritual drone that swells in; a ritual adds a second, darker drone underneath.
      env(osc("sine", 82), T * 0.35, 0.5, T); env(osc("triangle", 123), T * 0.4, 0.18, T);
      if (plan.ritual) { env(osc("sine", 55), T * 0.5, 0.45, T); env(filter(noise(), "lowpass", 180), T * 0.5, 0.3, T); }
    } else {
      // A thin high ring and a heartbeat.
      const ring = osc("sine", 2637); const trem = osc("sine", 7); const tg = ac.createGain(); tg.gain.value = 0.3; trem.connect(tg);
      const g = env(ring, 0.2, 0.12, T); tg.connect(g.gain);
      [0, 0.32].forEach(st => { const o = osc("sine", 58, st); env(o, 0.01, 0.7, st + 0.18, st); });
    }
    const acc = ac.createGain(); acc.gain.value = 0.55; acc.connect(out);
    voice(ac, acc, plan.accent, T * 0.8, plan.accent === "botch");
  } catch (err) { console.debug("mta20 | sorcery sound", err); }
  return plan;
}

/* ---------------- the Storyteller's window ---------------- */
const { ApplicationV2 } = foundry.applications.api;
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const PROMPT = { forces: "a crackle of electricity and a short thunderous snap", life: "soft rising chimes, organic and warm", time: "a clock ticking that swells and runs backwards",
  entropy: "a hiss of decay and dust blowing away", correspondence: "a whoosh through space and a distant ping", matter: "crystalline shards clinking together",
  mind: "a wavering ethereal tone like a theremin", prime: "a bright golden chord of pure energy", spirit: "airy whispering wind with faint voices",
  botch: "magic going wrong: a detuned collapsing whoomp", fizzle: "a small spell sputtering out" };

export class SphereSoundApp extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "mta20-sphere-sounds", classes: ["mta20", "mta-sphere-sounds"],
    window: { title: "MTA20.SphereSound.Title", icon: "fa-solid fa-volume-high", resizable: true },
    position: { width: 620, height: 720 },
    actions: { preview: SphereSoundApp.#onPreview, pick: SphereSoundApp.#onPick, clear: SphereSoundApp.#onClear, generate: SphereSoundApp.#onGenerate }
  };
  async _renderHTML() {
    const files = S("sphereSoundFiles") ?? {};
    const { sfxReady } = await import("../ai/audio-gen.mjs");
    const { canUpload } = await import("../ai/images.mjs");
    const ai = sfxReady() && canUpload();
    const { MTA } = await import("../config.mjs");
    const name = k => LABEL[k] ? t(LABEL[k]) : (k.includes(":") ? k.split(":")[1].replace(/\b\w/g, c => c.toUpperCase()) : MTA.sphereLabels?.[k] ?? k.charAt(0).toUpperCase() + k.slice(1));
    const SC = MTA.sorcerer;
    const groups = [[t("MTA20.SphereSound.GroupSpheres"), SLOTS], [t("MTA20.SphereSound.GroupPaths"), SC.pathNames.map(n => `path:${n.toLowerCase()}`)], [t("MTA20.SphereSound.GroupPsychic"), SC.phenomenonNames.map(n => `psychic:${n.toLowerCase()}`)]];
    const div = document.createElement("div");
    div.innerHTML = `<p class="mta-hint">${t("MTA20.SphereSound.Hint")}</p>
      ${groups.map(([title, slots]) => `<h3>${esc(title)}</h3><table class="mta-sound-table">${slots.map(k => `<tr><td><b>${esc(name(k))}</b></td><td><small>${files[k] ? esc(files[k].split("/").pop()) : t("MTA20.SphereSound.BuiltIn")}</small></td><td class="ctl">
        <a class="mta-btn small" data-action="preview" data-k="${k}" data-tooltip="${t("MTA20.SphereSound.Preview")}"><i class="fa-solid fa-play"></i></a>
        <a class="mta-btn small" data-action="pick" data-k="${k}" data-tooltip="${t("MTA20.SphereSound.Pick")}"><i class="fa-solid fa-folder-open"></i></a>
        ${ai ? `<a class="mta-btn small mta-ai" data-action="generate" data-k="${k}" data-tooltip="${t("MTA20.SphereSound.Generate")}"><i class="fa-solid fa-wand-magic-sparkles"></i></a>` : ""}
        ${files[k] ? `<a class="mta-btn small" data-action="clear" data-k="${k}" data-tooltip="${t("MTA20.SphereSound.Clear")}"><i class="fa-solid fa-rotate-left"></i></a>` : ""}</td></tr>`).join("")}</table>`).join("")}`;
    return div;
  }
  _replaceHTML(result, content) { content.replaceChildren(result); }
  static #msgFor(k) { return k === "botch" ? { spheres: ["forces"], botch: true, style: "vulgar" } : k === "fizzle" ? { spheres: ["forces"], fizzle: true } : { spheres: [k], style: "vulgar", level: 3 }; }
  static async #onPreview(e, el) {
    const k = el.dataset.k;
    if (!k.includes(":")) return playSphereSound(SphereSoundApp.#msgFor(k));
    const [kind, name] = k.split(":"); const { MTA } = await import("../config.mjs");
    return playSorcerySound({ kind: kind === "psychic" ? "psychic" : "path", name, looks: MTA.sorcerer.looks[name] ?? ["prime"] });
  }
  static async #set(k, path) { const f = { ...(S("sphereSoundFiles") ?? {}) }; if (path) f[k] = path; else delete f[k]; await game.settings.set("mta20", "sphereSoundFiles", f); }
  static #onPick(e, el) {
    const k = el.dataset.k, FP = foundry.applications.apps.FilePicker.implementation;
    new FP({ type: "audio", current: S("sphereSoundFiles")?.[k] ?? "", callback: async path => { await SphereSoundApp.#set(k, path); this.render(); } }).render(true);
  }
  static async #onClear(e, el) { await SphereSoundApp.#set(el.dataset.k, null); this.render(); }
  static async #onGenerate(e, el) {
    const k = el.dataset.k;
    el.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i>`;
    try {
      const { generateSfx } = await import("../ai/audio-gen.mjs");
      const { storeImage } = await import("../ai/images.mjs");
      const what = PROMPT[k] ?? (k.startsWith("psychic:") ? `a psychic power, ${k.slice(8)}: a thin inner ring and a heartbeat` : `hedge magic, the ${k.slice(5)} path: an old ritual working with a low drone`);
      const blob = await generateSfx({ prompt: `Short magical sound effect for a spell: ${what}. No music, no voice.`, seconds: k === "fizzle" ? 1 : 2, feature: "Sphere sounds" });
      await SphereSoundApp.#set(k, await storeImage(blob, "mta20-audio", `sphere-${k.replace(/[^a-z0-9]+/gi, "-")}-${Date.now().toString(36)}.mp3`));
      ui.notifications.info(t("MTA20.SphereSound.Made", { name: LABEL[k] ? t(LABEL[k]) : k.split(":").pop() }));
    } catch (err) { ui.notifications.error(t("MTA20.SphereSound.Failed", { error: err.message })); }
    this.render();
  }
}
