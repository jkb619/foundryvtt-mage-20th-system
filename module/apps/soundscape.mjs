/**
 * Scene soundscapes: music, combat music, an ambience bed and a palette of sound effects for a scene, planned by the
 * AI from the scene and its journal entry (Storyteller only).
 *
 * Generated (Music and Sound effects providers in the AI settings):
 *  - Each piece is made once and saved in Data/mta20-audio, then assembled as Foundry playlists:
 *    "Soundscape: <scene>" (music and ambience together, attached to the scene, so Foundry plays it for everyone when
 *    the scene is activated), "… (combat)" and "… (effects)" (the soundboard).
 *  - When combat starts on the scene the music gives way to the combat track (the ambience stays); when it ends the
 *    music comes back.
 * Syrinscape (built in: syrinscape.mjs, with the Storyteller's token; or the Syrinscape Controller module if active):
 * nothing is generated; the AI picks a mood, a combat mood and effect elements from your Syrinscape library, and they
 * play in every browser. Untested until a Syrinscape account is connected.
 * Chosen by hand ("Choose myself", no AI needed): your own Foundry playlists (one that plays with the scene, one for
 * combat, one whose sounds fill the soundboard), or a Syrinscape mood, combat mood and effects from your library.
 * A scene with a soundscape turns the synthesized ambience off. Scene controls → Ambient Sound tools, and the mood
 * panel bar: Soundscape and Soundboard.
 */
import { generateStructured, aiReady, AiError, usageText } from "../ai/providers.mjs";
import { musicReady, sfxReady, musicConfig, generateMusic, generateSfx, musicCost, sfxCost } from "../ai/audio-gen.mjs";
import { storeImage, canUpload } from "../ai/images.mjs";
import * as Syr from "./syrinscape.mjs";
import { t, tEn } from "../i18n.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const plain = html => { const d = document.createElement("div"); d.innerHTML = html ?? ""; return d.textContent.replace(/\s+/g, " ").trim(); };
const slug = t => String(t).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "scene";

/* -------------------------------------------- */
/*  Syrinscape (through its Foundry module)     */
/* -------------------------------------------- */

export const syrinscapeReady = () => Syr.syrinscapeAvailable();

/** The Syrinscape library as [{id, name, kind: "mood"|"element"}] (via the module; shape guarded). */
async function syrinCatalogue() {
  try { const lib = await Syr.library(); if (lib.length) return lib; } catch (err) { console.warn("mta20 | Syrinscape library", err); }
  const u = Syr.moduleActive() ? globalThis.syrinscapeControl?.utils : null; if (!u) return [];
  let raw = null;
  for (const fn of ["retrieveElements", "retrieveMoods"]) { try { raw = await u[fn]?.(); if (raw) break; } catch (err) { console.warn(`mta20 | Syrinscape ${fn}`, err); } }
  const list = raw?.contents ?? (Array.isArray(raw) ? raw : raw ? [...(raw.values?.() ?? Object.values(raw))] : []);
  return list.map(e => {
    const id = String(e.id ?? e.pk ?? e.uuid ?? "");
    const kind = e.type ?? e.kind ?? (/^m:/.test(id) ? "mood" : /^e:/.test(id) ? "element" : e.model_name ?? "element");
    return { id, name: e.name ?? e.title ?? id, kind: /mood/i.test(kind) ? "mood" : "element", set: e.soundset_name ?? e.soundset ?? "" };
  }).filter(e => e.id && e.name);
}

/* -------------------------------------------- */
/*  Planning                                    */
/* -------------------------------------------- */

/** What the scene is: its name, the Scene Builder's description and mood, and the journal place it was built for. */
function sceneText(scene) {
  const b = scene.getFlag("mta20", "builder") ?? {};
  const bits = [`Scene: ${scene.navName || scene.name}`, b.prompt && `Map description: ${b.prompt}`, b.moodPrompt && `Mood picture: ${b.moodPrompt}`];
  for (const j of game.journal) {
    const f = j.getFlag("mta20", "aiJournal"); if (!f) continue;
    const place = (f.places ?? []).find(p => p.sceneUuid === scene.uuid);
    if (place) bits.push(`From the story "${f.title || j.name}": ${f.summary ?? ""}`, `This place: ${place.description ?? ""}`);
  }
  const amb = scene.getFlag("mta20", "ambience")?.note; if (amb) bits.push(`Ambience so far: ${amb}`);
  // The scene's linked notes (Scene → Notes), e.g. on a map the Storyteller imported.
  const notes = scene.journal?.pages?.contents?.filter(p => p.type === "text").map(p => plainText(p.text?.content)).join(" ").trim();
  if (notes) bits.push(`Scene notes: ${notes.slice(0, 1500)}`);
  return bits.filter(Boolean).join("\n").slice(0, 4000);
}
const plainText = html => { const d = document.createElement("div"); d.innerHTML = html ?? ""; return d.textContent.replace(/\s+/g, " ").trim(); };

/** True when the scene has little written about it (an imported map): then the AI looks at the map itself. */
const needsLook = scene => sceneText(scene).split("\n").length <= 1;

/** The scene's map as a small picture for the AI to look at, or none. */
async function mapPicture(scene) {
  const level = scene?.levels?.get?.(scene.initialLevel) ?? scene?.levels?.contents?.[0];
  const src = scene?.levels ? level?.background?.src : scene?.background?.src;   // Scene#background is deprecated in v14
  if (!src) return [];
  try {
    const { referenceImage } = await import("../ai/video.mjs");
    const { data, mime } = await referenceImage(src, 1024);
    return [`data:${mime};base64,${data}`];
  } catch (err) { console.warn("mta20 | soundscape: couldn't read the map picture", err); return []; }
}

/** Plan with the AI; for a scene with nothing written about it, the AI also looks at the map (text only if that fails). */
async function planScene(scene, opts) {
  const look = needsLook(scene) ? await mapPicture(scene) : [];
  const ask = images => generateStructured({ ...opts, images, prompt: `${sceneText(scene)}${images.length ? "\nThe map of this place is attached: work out what kind of place it is (indoors or out, size, materials, era, mood) from what it shows." : ""}` });
  if (!look.length) return ask([]);
  try { return await ask(look); }
  catch (err) { if (err?.kind === "cancelled") throw err; console.warn("mta20 | soundscape: planning from the map failed, planning from the name", err); return ask([]); }
}

const PLAN = `# Task: plan the soundscape for a scene in a Mage: The Ascension game (World of Darkness: modern, gritty, uncanny)
Write prompts for an AI music generator and an AI sound-effect generator.
- "music": an instrumental background track for exploring and talking here (genre, instruments, tempo, mood; 1–2 sentences), and its length in seconds (90–150).
- "combat": an instrumental track for when a fight breaks out here (more driving, same palette), 60–120 seconds.
- "ambience": a seamless background loop of this place (what you'd hear standing there: rain on tin, a fridge hum, distant traffic…), one sentence.
- "effects": 4 to 8 short sound effects a Storyteller would want to trigger here (a door slam, a phone buzzing, glass breaking, a scream down the hall…): each a short name, a generator prompt and its length (1–8 seconds).
No vocals or lyrics in music. Original descriptions; no artist or song names.
Return JSON only.`;
const PLAN_SCHEMA = { type: "object", additionalProperties: false, required: ["music", "combat", "ambience", "effects"], properties: {
  music: { type: "object", additionalProperties: false, required: ["prompt", "seconds"], properties: { prompt: { type: "string" }, seconds: { type: "number" } } },
  combat: { type: "object", additionalProperties: false, required: ["prompt", "seconds"], properties: { prompt: { type: "string" }, seconds: { type: "number" } } },
  ambience: { type: "object", additionalProperties: false, required: ["prompt"], properties: { prompt: { type: "string" } } },
  effects: { type: "array", items: { type: "object", additionalProperties: false, required: ["name", "prompt", "seconds"], properties: { name: { type: "string" }, prompt: { type: "string" }, seconds: { type: "number" } } } } } };

const PICK = `# Task: choose Syrinscape sounds for a scene in a Mage: The Ascension game
From the numbered library list, choose the mood for exploring and talking here, a mood for combat here, and up to 8 elements the Storyteller would trigger. Return their numbers. Return JSON: { "mood": 1, "combat": 2, "effects": [3, 4] }`;
const PICK_SCHEMA = { type: "object", additionalProperties: false, required: ["mood", "combat", "effects"], properties: { mood: { type: "integer" }, combat: { type: "integer" }, effects: { type: "array", items: { type: "integer" } } } };

/* -------------------------------------------- */
/*  Building                                    */
/* -------------------------------------------- */

/**
 * Plan and make a scene's soundscape. With `confirm` (default) the Storyteller sees the plan and the price first.
 * `source`: "generated" or "syrinscape" (default: Syrinscape when it is the only one ready).
 */
export async function buildSoundscape(scene = canvas?.scene, { confirm = true, source = null, onStep = () => {} } = {}) {
  if (!game.user.isGM || !scene) throw new Error(t("MTA20.Soundscape.Error.GmOnly"));
  if (!aiReady()) throw new AiError(t("MTA20.Soundscape.Error.NoAi"), { kind: "config" });
  const gen = (musicReady() || sfxReady()) && canUpload();
  source ??= gen ? "generated" : syrinscapeReady() ? "syrinscape" : null;
  if (!source) throw new AiError(t("MTA20.Soundscape.Error.NoSource"), { kind: "config" });
  onStep(t("MTA20.Soundscape.Step.Planning"));
  if (source === "syrinscape") return buildSyrinscape(scene, { confirm, onStep });
  const res = await planScene(scene, { system: [PLAN], name: "soundscape_plan", schema: PLAN_SCHEMA, maxTokens: 1500, light: true });
  const plan = res.data;
  const items = [];
  if (musicReady()) {
    items.push({ key: "music", label: t("MTA20.Soundscape.Piece.Music"), en: tEn("MTA20.Soundscape.Piece.Music"), prompt: plan.music.prompt, seconds: Math.max(60, Math.min(180, plan.music.seconds || 120)), cost: 0, kind: "music" });
    items.push({ key: "combat", label: t("MTA20.Soundscape.Piece.Combat"), en: tEn("MTA20.Soundscape.Piece.Combat"), prompt: plan.combat.prompt, seconds: Math.max(45, Math.min(150, plan.combat.seconds || 90)), cost: 0, kind: "music" });
  }
  if (sfxReady()) {
    items.push({ key: "ambience", label: t("MTA20.Soundscape.Piece.Ambience"), en: tEn("MTA20.Soundscape.Piece.Ambience"), prompt: plan.ambience.prompt, seconds: 30, loop: true, kind: "sfx" });
    for (const e of (plan.effects ?? []).slice(0, 8)) items.push({ key: `fx:${e.name}`, label: e.name, prompt: e.prompt, seconds: Math.max(1, Math.min(10, e.seconds || 3)), kind: "sfx", effect: true });
  }
  for (const it of items) it.cost = it.kind === "music" ? musicCost(it.seconds) : sfxCost(it.seconds);
  let chosen = items;
  if (confirm) {
    chosen = await confirmPlan(scene, items, res);
    if (!Array.isArray(chosen) || !chosen.length) return null;   // Cancel returns the button's name, not a list
  }
  const made = [];
  for (const [i, it] of chosen.entries()) {
    onStep(t("MTA20.Soundscape.Step.Making", { label: it.label, i: i + 1, n: chosen.length }));
    if (confirm) ui.notifications.info(t("MTA20.Soundscape.Notify.Making", { label: it.label, i: i + 1, n: chosen.length }));
    try {
      const blob = it.kind === "music" ? await generateMusic({ prompt: it.prompt, seconds: it.seconds }) : await generateSfx({ prompt: it.prompt, seconds: it.seconds, loop: !!it.loop });
      const path = await storeImage(blob, "mta20-audio", `scape-${slug(scene.name)}-${slug(it.en ?? it.label)}-${Date.now().toString(36)}.mp3`);
      made.push({ ...it, path });
    } catch (err) { console.warn("mta20 | soundscape", it.label, err); ui.notifications.warn(t("MTA20.Soundscape.Warn.Piece", { label: it.label, error: err.message })); }
  }
  if (!made.length) throw new AiError(t("MTA20.Soundscape.Error.NothingMade"));
  onStep(t("MTA20.Soundscape.Step.Playlists"));
  return assemble(scene, made);
}

async function confirmPlan(scene, items, planRes = null) {
  const { DialogV2 } = foundry.applications.api;
  const row = (it, i) => `<label class="mta-check mta-scape-row"><input type="checkbox" name="i${i}" checked/><span><b>${esc(it.label)}</b> <small>${it.kind === "music" ? t("MTA20.Soundscape.Seconds", { n: Math.round(it.seconds) }) : it.loop ? t("MTA20.Soundscape.Loop") : t("MTA20.Soundscape.Seconds", { n: it.seconds })} · ~$${it.cost.toFixed(2)}</small><br><i>${esc(it.prompt)}</i></span></label>`;
  const total = items.reduce((t, it) => t + it.cost, 0);
  return DialogV2.wait({
    window: { title: t("MTA20.Soundscape.Title", { scene: scene.navName || scene.name }), icon: "fa-solid fa-music" }, classes: ["mta20", "mta-dialog", "mta-scape"], position: { width: 560 }, rejectClose: false,
    content: `<p class="mta-hint">${t("MTA20.Soundscape.ConfirmHint")}</p>${items.map(row).join("")}
      <p>${musicConfig().def && items.some(i => i.kind === "sfx")
        ? t("MTA20.Soundscape.PriceWithSfx", { cost: total.toFixed(2), provider: esc(musicConfig().def?.label ?? "") })
        : t("MTA20.Soundscape.Price", { cost: total.toFixed(2), provider: esc(musicConfig().def?.label ?? "") })}</p>
      ${planRes ? `<p class="mta-hint">${t("MTA20.Soundscape.PlanCost", { usage: esc(usageText(planRes)) })}</p>` : ""}`,
    buttons: [{ action: "make", label: "MTA20.Soundscape.Make", icon: "fa-solid fa-music", default: true, callback: (ev, btn) => items.filter((it, i) => btn.form.elements[`i${i}`]?.checked) },
      { action: "cancel", label: "MTA20.Common.Cancel", icon: "fa-solid fa-xmark", callback: () => false }]
  });
}

/** Playlists from the made pieces, attached to the scene. */
async function assemble(scene, made) {
  const name = scene.navName || scene.name;
  const old = scene.getFlag("mta20", "soundscape");
  if (old?.kind === "generated") for (const id of [old.main, old.combat, old.effects]) await game.playlists.get(id)?.delete();   // this scene's previous soundscape
  let folder = game.folders.find(f => f.type === "Playlist" && f.name === "Soundscapes");
  folder ??= await Folder.implementation.create({ name: "Soundscapes", type: "Playlist", color: "#3a1d5e" });
  const M = CONST.PLAYLIST_MODES;
  const snd = (it, volume, repeat) => ({ name: it.label, path: it.path, repeat, volume, flags: { mta20: { key: it.key } } });
  const music = made.find(m => m.key === "music"), amb = made.find(m => m.key === "ambience"), combat = made.find(m => m.key === "combat");
  const main = (music || amb) ? await Playlist.implementation.create({ name: t("MTA20.Soundscape.Playlist.Main", { scene: name }), folder: folder.id, mode: M.SIMULTANEOUS,
    sounds: [music && snd(music, 0.45, true), amb && snd(amb, 0.35, true)].filter(Boolean) }) : null;
  const fight = combat ? await Playlist.implementation.create({ name: t("MTA20.Soundscape.Playlist.Combat", { scene: name }), folder: folder.id, mode: M.SEQUENTIAL, sounds: [snd(combat, 0.5, true)] }) : null;
  const fx = made.filter(m => m.effect);
  const effects = fx.length ? await Playlist.implementation.create({ name: t("MTA20.Soundscape.Playlist.Effects", { scene: name }), folder: folder.id, mode: M.DISABLED, sounds: fx.map(e => snd(e, 0.75, false)) }) : null;
  await replaceSoundscape(scene, { kind: "generated", main: main?.id ?? null, combat: fight?.id ?? null, effects: effects?.id ?? null }, { playlist: main?.id ?? null });
  // The synthesized ambience steps aside for the real thing.
  const amb0 = scene.getFlag("mta20", "ambience"); if (amb0?.on) await scene.setFlag("mta20", "ambience", { ...amb0, on: false });
  if (scene.active && main) main.playAll();
  ui.notifications.info(t(made.length === 1 ? "MTA20.Soundscape.Notify.ReadyOne" : "MTA20.Soundscape.Notify.ReadyOther", { scene: name, n: made.length }));
  return scene.getFlag("mta20", "soundscape");
}

/** Swap the scene's soundscape record wholesale (a plain update would merge the old one's fields into the new one). */
async function replaceSoundscape(scene, record, extra = {}) {
  // Foundry v14 deletes a key with ForcedDeletion (the old "-=key" form is deprecated); v13 still uses "-=".
  const del = foundry.data?.operators?.ForcedDeletion;
  await scene.update(del ? { "flags.mta20.soundscape": new del() } : { "flags.mta20.-=soundscape": null });
  await scene.update({ ...extra, "flags.mta20.soundscape": record });
}

async function buildSyrinscape(scene, { confirm, onStep }) {
  const old0 = scene.getFlag("mta20", "soundscape");
  const lib = await syrinCatalogue();
  if (!lib.length) throw new AiError(t("MTA20.Soundscape.Error.NoLibrary"), { kind: "config" });
  const moods = lib.filter(e => e.kind === "mood"), els = lib.filter(e => e.kind === "element");
  const list = [...moods.slice(0, 250), ...els.slice(0, 250)];
  const res = await planScene(scene, { system: [PICK], name: "syrinscape_pick", schema: PICK_SCHEMA, maxTokens: 400, light: true,
    context: `Library:\n${list.map((e, i) => `${i + 1}. [${e.kind}] ${e.name}${e.set ? ` (${e.set})` : ""}`).join("\n")}` });
  const at = n => list[Number(n) - 1];
  const pick = { kind: "syrinscape", mood: at(res.data.mood) ?? moods[0], combat: at(res.data.combat) ?? null, effects: (res.data.effects ?? []).map(at).filter(Boolean).slice(0, 8) };
  if (confirm) {
    const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: t("MTA20.Soundscape.SyrTitle", { scene: scene.navName || scene.name }) }, classes: ["mta20", "mta-dialog"],
      content: `<p>${t("MTA20.Soundscape.Pick.Mood", { name: esc(pick.mood?.name) })}</p><p>${t("MTA20.Soundscape.Pick.Combat", { name: esc(pick.combat?.name ?? "—") })}</p><p>${t("MTA20.Soundscape.Pick.Effects", { names: pick.effects.map(e => esc(e.name)).join(", ") || "—" })}</p><p class="mta-hint">${t("MTA20.Soundscape.Pick.Hint")}</p>` });
    if (!ok) return null;
  }
  // A generated soundscape on this scene steps aside: its playlist stops and is detached (it stays in the sidebar).
  if (old0?.kind === "generated") game.playlists.get(old0.main)?.stopAll();
  await replaceSoundscape(scene, { kind: "syrinscape", mood: pick.mood && { id: pick.mood.id, name: pick.mood.name }, combat: pick.combat && { id: pick.combat.id, name: pick.combat.name },
    effects: pick.effects.map(e => ({ id: e.id, name: e.name })) }, { playlist: null });
  if (scene.active) playSyrinscape(scene);
  return scene.getFlag("mta20", "soundscape");
}

const stripId = id => String(id).replace(/^[me]:/, "");
function playSyrinscape(scene, combat = false) {
  const s = scene?.getFlag("mta20", "soundscape");
  if (s?.kind !== "syrinscape" || !Syr.syrinscapeAvailable()) return;
  const m = combat && s.combat ? s.combat : s.mood;
  if (m) Syr.playMood(m.id).catch(err => ui.notifications.warn(t("MTA20.Soundscape.Warn.Syrinscape", { error: err.message })));
}

/* -------------------------------------------- */
/*  Playback: scene activation and combat       */
/* -------------------------------------------- */

function combatSwitch(combat, on) {
  if (game.user !== game.users.activeGM) return;
  const scene = combat?.scene ?? canvas?.scene; if (!scene) return;
  const s = scene.getFlag("mta20", "soundscape"); if (!s) return;
  if (s.kind === "syrinscape") return playSyrinscape(scene, on);
  const main = game.playlists.get(s.main), fight = game.playlists.get(s.combat);
  if (!fight) return;
  if (s.kind === "manual") {
    // Your own playlists: the scene's playlist pauses for the combat one, and comes back after.
    if (on) { main?.stopAll(); fight.playAll(); }
    else { fight.stopAll(); if (main && scene.active) main.playAll(); }
    return;
  }
  const music = main?.sounds.find(x => x.getFlag("mta20", "key") === "music");
  if (on) { if (music?.playing) main.stopSound(music); fight.playAll(); }
  else { fight.stopAll(); if (music && main?.playing !== false && scene.active) main.playSound(music); }
}

export function registerSoundscapes() {
  Hooks.on("getSceneContextOptions", (app, options) => {
    options.push({ label: "MTA20.Soundscape.Menu", icon: "fa-solid fa-music",
      visible: () => game.user.isGM,
      onClick: (event, li) => soundscapeDialog(game.scenes.get(li.dataset.entryId)) });
  });
  Hooks.on("combatStart", c => combatSwitch(c, true));
  Hooks.on("deleteCombat", c => { if (c.started) combatSwitch(c, false); });
  Hooks.on("updateCombat", (c, ch) => { if (ch.active === false) combatSwitch(c, false); });
  // Syrinscape moods follow the active scene (Foundry plays generated soundscapes itself, from the scene's playlist).
  Hooks.on("updateScene", (scene, ch) => { if (ch.active && game.user === game.users.activeGM) playSyrinscape(scene); });
  Hooks.on("getSceneControlButtons", controls => {
    const sounds = controls.sounds ?? (Array.isArray(controls) ? controls.find(c => c.name === "sounds") : null);
    if (!sounds?.tools || !game.user.isGM) return;
    const add = t => { if (Array.isArray(sounds.tools)) sounds.tools.push(t); else sounds.tools[t.name] = t; };
    add({ name: "mtaSoundscape", order: 91, title: "MTA20.Soundscape.Tool", icon: "fa-solid fa-music", button: true, onChange: () => soundscapeDialog() });
    add({ name: "mtaSoundboard", order: 92, title: "MTA20.Soundscape.BoardTool", icon: "fa-solid fa-table-cells", button: true, onChange: () => soundboard() });
  });
}

/* -------------------------------------------- */
/*  Storyteller windows                         */
/* -------------------------------------------- */

export async function soundscapeDialog(scene = canvas?.scene) {
  if (!scene || !game.user.isGM) return;
  const s = scene.getFlag("mta20", "soundscape");
  const gen = aiReady() && (musicReady() || sfxReady()) && canUpload(), sy = aiReady() && syrinscapeReady();
  const { DialogV2 } = foundry.applications.api;
  const choice = await DialogV2.wait({
    window: { title: t("MTA20.Soundscape.Title", { scene: scene.navName || scene.name }), icon: "fa-solid fa-music" }, classes: ["mta20", "mta-dialog", "mta-scape-menu"], position: { width: 640 }, rejectClose: false,
    content: `${s ? `<p>${describeScape(s)}</p>` : `<p>${t("MTA20.Soundscape.None")}</p>`}
      ${!gen && !sy && !aiReady() ? `<p class="mta-hint">${t("MTA20.Soundscape.AiHint")}</p>` : ""}`,
    buttons: [
      ...(gen ? [{ action: "gen", label: s ? "MTA20.Soundscape.NewAi" : "MTA20.Soundscape.MakeAi", icon: "fa-solid fa-wand-magic-sparkles", class: "mta-ai", default: true }] : []),
      ...(sy ? [{ action: "syr", label: "MTA20.Soundscape.SyrAi", icon: "fa-solid fa-headphones", class: "mta-ai" }] : []),
      { action: "manual", label: s ? "MTA20.Soundscape.ChangeManual" : "MTA20.Soundscape.ChooseManual", icon: "fa-solid fa-list-check", default: !gen },
      ...(s ? [{ action: "board", label: "MTA20.Soundscape.Board", icon: "fa-solid fa-table-cells" }, { action: "remove", label: "MTA20.Common.Remove", icon: "fa-solid fa-trash" }] : []),
      { action: "cancel", label: "MTA20.Common.Close", icon: "fa-solid fa-xmark" }]
  });
  try {
    if (choice === "gen") await buildSoundscape(scene, { source: "generated" });
    else if (choice === "syr") await buildSoundscape(scene, { source: "syrinscape" });
    else if (choice === "manual") await chooseSoundscape(scene);
    else if (choice === "board") soundboard(scene);
    else if (choice === "remove") {
      if (s?.kind === "generated" || s?.kind === "manual") { game.playlists.get(s.main)?.stopAll(); await scene.update({ playlist: null }); }
      await scene.unsetFlag("mta20", "soundscape");
      ui.notifications.info(t("MTA20.Soundscape.Notify.Removed"));
    }
  } catch (err) { ui.notifications.error(err.message); }
}

/** "This scene has a Syrinscape soundscape (mood: Rainy Night)." and the like, for the dialog. */
function describeScape(s) {
  if (s.kind === "syrinscape") return s.mood ? t("MTA20.Soundscape.Has.SyrinscapeMood", { mood: esc(s.mood.name) }) : t("MTA20.Soundscape.Has.Syrinscape");
  const pl = id => game.playlists.get(id)?.name;
  if (s.kind === "manual") return pl(s.main) ? t("MTA20.Soundscape.Has.ManualNamed", { name: esc(pl(s.main)) }) : t("MTA20.Soundscape.Has.Manual");
  return t("MTA20.Soundscape.Has.Generated");
}

/**
 * Choose a scene's soundscape by hand, no AI: your own playlists, or (with Syrinscape connected) a mood, combat mood
 * and effects from your library. Starts from what the scene has now.
 */
export async function chooseSoundscape(scene = canvas?.scene) {
  if (!scene || !game.user.isGM) return null;
  const s = scene.getFlag("mta20", "soundscape") ?? {};
  const sy = syrinscapeReady();
  let lib = [];
  if (sy) { ui.notifications.info(t("MTA20.Soundscape.Notify.ReadingLibrary")); lib = await syrinCatalogue().catch(() => []); }
  const moods = lib.filter(e => e.kind === "mood"), els = lib.filter(e => e.kind === "element");
  const lists = game.playlists.contents.slice().sort((a, b) => a.name.localeCompare(b.name));
  const plOpts = sel => `<option value="">${t("MTA20.Soundscape.NoneOption")}</option>${lists.map(p => `<option value="${p.id}" ${p.id === sel ? "selected" : ""}>${esc(p.name)} (${p.sounds.size})</option>`).join("")}`;
  const label = e => `${e.name}${e.set ? ` (${e.set})` : ""}`;
  const moodOpts = sel => `<option value="">${t("MTA20.Soundscape.NoneOption")}</option>${moods.map(m => `<option value="${esc(m.id)}" ${m.id === sel ? "selected" : ""}>${esc(label(m))}</option>`).join("")}`;
  const picked = new Set((s.kind === "syrinscape" ? s.effects ?? [] : []).map(e => e.id));
  const tab = s.kind === "syrinscape" && sy ? "syr" : "own";
  const { DialogV2 } = foundry.applications.api;
  const result = await DialogV2.wait({
    window: { title: t("MTA20.Soundscape.ChooseTitle", { scene: scene.navName || scene.name }), icon: "fa-solid fa-list-check" }, classes: ["mta20", "mta-dialog", "mta-scape-choose"],
    position: { width: 560 }, rejectClose: false,
    content: `<div class="mta-scape-src">
        <label class="mta-check"><input type="radio" name="src" value="own" ${tab === "own" ? "checked" : ""}/> ${t("MTA20.Soundscape.OwnPlaylists")}</label>
        ${sy ? `<label class="mta-check"><input type="radio" name="src" value="syr" ${tab === "syr" ? "checked" : ""}/> ${t("MTA20.Soundscape.Syrinscape")}</label>` : ""}
      </div>
      <fieldset class="mta-fieldset" data-src="own" ${tab === "own" ? "" : "hidden"}><legend>${t("MTA20.Soundscape.OwnPlaylists")}</legend>
        <label>${t("MTA20.Soundscape.Field.Main")} <select name="main">${plOpts(s.kind === "manual" || s.kind === "generated" ? s.main : "")}</select></label>
        <label>${t("MTA20.Soundscape.Field.Combat")} <select name="combat">${plOpts(s.kind === "manual" || s.kind === "generated" ? s.combat : "")}</select></label>
        <label>${t("MTA20.Soundscape.Field.Effects")} <select name="effects">${plOpts(s.kind === "manual" || s.kind === "generated" ? s.effects : "")}</select></label>
        <p class="mta-hint">${t("MTA20.Soundscape.OwnHint")}</p>
      </fieldset>
      ${sy ? `<fieldset class="mta-fieldset" data-src="syr" ${tab === "syr" ? "" : "hidden"}><legend>${t("MTA20.Soundscape.Syrinscape")}</legend>
        ${lib.length ? `<label>${t("MTA20.Soundscape.Field.Mood")} <select name="mood">${moodOpts(s.mood?.id)}</select></label>
        <label>${t("MTA20.Soundscape.Field.CombatMood")} <select name="cmood">${moodOpts(s.combat?.id)}</select></label>
        <label>${t("MTA20.Soundscape.Field.BoardEffects")} <input type="search" name="filter" placeholder="${esc(t("MTA20.Soundscape.FilterPlaceholder"))}"/></label>
        <div class="mta-scape-els">${els.map(e => `<label class="mta-check" data-name="${esc(label(e).toLowerCase())}"><input type="checkbox" name="el" value="${esc(e.id)}" ${picked.has(e.id) ? "checked" : ""}/> ${esc(label(e))}</label>`).join("") || `<p class="mta-hint">${t("MTA20.Soundscape.NoElements")}</p>`}</div>`
        : `<p class="mta-warn">${t("MTA20.Soundscape.LibraryWarn")}</p>`}
      </fieldset>` : ""}`,
    render: (event, dialog) => {
      const el = dialog.element;
      el.querySelectorAll("[name=src]").forEach(r => r.addEventListener("change", () => el.querySelectorAll("[data-src]").forEach(f => { f.hidden = f.dataset.src !== r.value; })));
      el.querySelector("[name=filter]")?.addEventListener("input", ev => {
        const q = ev.target.value.trim().toLowerCase();
        el.querySelectorAll(".mta-scape-els [data-name]").forEach(l => { l.hidden = q && !l.dataset.name.includes(q) && !l.querySelector("input").checked; });
      });
    },
    buttons: [{ action: "save", label: "MTA20.Soundscape.UseThese", icon: "fa-solid fa-check", default: true, callback: (ev, btn) => {
      const f = btn.form.elements;
      return { src: f.src?.value || "own", main: f.main?.value, combat: f.combat?.value, effects: f.effects?.value, mood: f.mood?.value, cmood: f.cmood?.value,
        els: [...btn.form.querySelectorAll("[name=el]:checked")].map(i => i.value) };
    } }, { action: "cancel", label: "MTA20.Common.Cancel", icon: "fa-solid fa-xmark", callback: () => false }]
  });
  if (!result || typeof result !== "object") return null;
  const old = scene.getFlag("mta20", "soundscape");
  if (result.src === "syr") {
    const byId = id => lib.find(e => e.id === id);
    const mood = byId(result.mood), combat = byId(result.cmood);
    if (!mood && !combat && !result.els.length) return ui.notifications.warn(t("MTA20.Soundscape.Warn.ChooseMood"));
    if (old?.kind !== "syrinscape" && old?.main) game.playlists.get(old.main)?.stopAll();
    await replaceSoundscape(scene, { kind: "syrinscape", mood: mood && { id: mood.id, name: mood.name }, combat: combat && { id: combat.id, name: combat.name },
      effects: result.els.map(byId).filter(Boolean).map(e => ({ id: e.id, name: e.name })) }, { playlist: null });
    if (scene.active) playSyrinscape(scene);
  } else {
    if (!result.main && !result.combat && !result.effects) return ui.notifications.warn(t("MTA20.Soundscape.Warn.ChoosePlaylist"));
    if (old?.main && old.main !== result.main) game.playlists.get(old.main)?.stopAll();
    // Generated playlists that are no longer used stay in the sidebar (Soundscapes folder).
    await replaceSoundscape(scene, { kind: "manual", main: result.main || null, combat: result.combat || null, effects: result.effects || null }, { playlist: result.main || null });
    const amb0 = scene.getFlag("mta20", "ambience"); if (amb0?.on) await scene.setFlag("mta20", "ambience", { ...amb0, on: false });
    if (scene.active && result.main) game.playlists.get(result.main)?.playAll();
  }
  ui.notifications.info(t("MTA20.Soundscape.Notify.Set", { scene: scene.navName || scene.name }));
  return scene.getFlag("mta20", "soundscape");
}

/** The scene's effects as buttons; each plays once for everyone. */
export async function soundboard(scene = canvas?.scene) {
  const s = scene?.getFlag("mta20", "soundscape");
  if (!s) return ui.notifications.info(t("MTA20.Soundscape.Notify.NoScape"));
  const own = s.kind !== "syrinscape";
  const pl = own ? game.playlists.get(s.effects) : null;
  const fx = own ? (pl?.sounds.contents ?? []).map(x => ({ id: x.id, name: x.name })) : (s.effects ?? []);
  if (!fx.length) return ui.notifications.info(t("MTA20.Soundscape.Notify.NoEffects"));
  const { DialogV2 } = foundry.applications.api;
  const dlg = new DialogV2({
    window: { title: t("MTA20.Soundscape.BoardTitle", { scene: scene.navName || scene.name }), icon: "fa-solid fa-table-cells" }, classes: ["mta20", "mta-dialog", "mta-soundboard"],
    content: `<div class="mta-board">${fx.map(f => `<button type="button" data-fx="${esc(f.id)}"><i class="fa-solid fa-play"></i> ${esc(f.name)}</button>`).join("")}</div>`,
    buttons: [{ action: "close", label: "MTA20.Common.Close", icon: "fa-solid fa-xmark", default: true }]
  });
  await dlg.render({ force: true });
  dlg.element.querySelectorAll("[data-fx]").forEach(b => b.addEventListener("click", ev => {
    ev.preventDefault();
    if (own) { const snd = pl.sounds.get(b.dataset.fx); if (snd) pl.playSound(snd); }
    else Syr.playElement(b.dataset.fx).catch(err => ui.notifications.warn(t("MTA20.Soundscape.Warn.Syrinscape", { error: err.message })));
  }));
}
