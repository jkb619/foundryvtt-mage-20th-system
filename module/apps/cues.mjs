/**
 * Cues: voices, sounds, music, videos and pictures the Storyteller plays or shows at any moment. Each is an Item
 * (type "cue") from a file, or made by AI from a description ahead of the game, so nothing slow happens at the table.
 *
 * Played from its sheet, the Cues board (Storyteller tools → Cues, or /cues), a hotbar macro, a journal link
 * (@Cue[uuid]{label}), or a scene's narration. "Everyone" cues play on every client through the system socket.
 */
import { CUE_KINDS, isAudioKind, cueSignature, cueStatus, cueNeeds, cueCantMake, cueFileName } from "./cue-plan.mjs";
import { fromGM, localSrc } from "../socket-guard.mjs";
import { aiCan } from "../ai/caps.mjs";
import { onEveryDocument } from "../detached.mjs";
import { t } from "../i18n.mjs";

const { HandlebarsApplicationMixin, ApplicationV2, DialogV2 } = foundry.applications.api;
const { ItemSheetV2 } = foundry.applications.sheets;
const SOCKET = "system.mta20";
const DIR = "mta20-cues";
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const money = c => c == null ? t("MTA20.Cue.FewCents") : `$${c < 0.01 ? c.toFixed(3) : c.toFixed(2)}`;
const asItem = async c => typeof c === "string" ? fromUuid(c) : c;

/* -------------------------------------------- */
/*  Making a cue                                 */
/* -------------------------------------------- */

/**
 * The makers, one per kind (and `write` for a voice's words). Each returns { blob, ext }. Kept in one object
 * so the smoke test can stand in for the paid services.
 */
export const makers = {
  can: needs => aiCan(needs),
  async store(blob, name) { return (await import("../ai/images.mjs")).storeImage(blob, DIR, name); },
  async write(prompt, speaker) { const D = await import("../ai/describe.mjs"); return D.writeCueWords(prompt, { speaker }); },
  async voice(sys) {
    const { speak, voiceConfig } = await import("../ai/voice.mjs");
    const speaker = sys.speaker ? await fromUuid(sys.speaker) : null;
    let p = null;
    if (speaker) {
      const NV = await import("./npc-voice.mjs");
      p = NV.voiceProfile(speaker);
      if (!p && aiCan("text")) { try { p = await NV.pickProfile(speaker); } catch (err) { console.warn("mta20 | cue voice profile", err); } }
    }
    const cfg = voiceConfig();
    p ??= { provider: cfg.provider, voice: cfg.voice, notes: cfg.notes, speed: cfg.speed };
    return speak(sys.text, { provider: p.provider, voice: p.voice, notes: p.notes, speed: p.speed, feature: "Cues" });
  },
  async sound(sys) { const A = await import("../ai/audio-gen.mjs"); return { blob: await A.generateSfx({ prompt: sys.prompt, seconds: Math.min(30, sys.seconds), loop: sys.loop, feature: "Cues" }), ext: "mp3" }; },
  async music(sys) { const A = await import("../ai/audio-gen.mjs"); return { blob: await A.generateMusic({ prompt: sys.prompt, seconds: sys.seconds, feature: "Cues" }), ext: "mp3" }; },
  async video(sys) {
    const V = await import("../ai/video.mjs");
    const out = await V.generateVideoOrRetry({ prompt: sys.prompt, seconds: Math.min(15, sys.seconds), feature: "Cues",
      onStatus: s => ui.notifications.info(s, { console: false }) });
    return { blob: out.blob, ext: "mp4" };
  },
  async image(sys) {
    const I = await import("../ai/images.mjs");
    const { images } = await I.generateImages({ prompt: sys.prompt, n: 1, aspect: "16:9", feature: "Cues" });
    return { blob: await I.shrinkImage(images[0].src, { maxSide: 1920 }), ext: "webp" };
  }
};

/** A rough price for making a cue (null when the service doesn't say). */
export async function cueCost(sys) {
  try {
    if (sys.kind === "sound") return (await import("../ai/audio-gen.mjs")).sfxCost(Math.min(30, sys.seconds));
    if (sys.kind === "music") return (await import("../ai/audio-gen.mjs")).musicCost(sys.seconds);
    if (sys.kind === "video") { const V = await import("../ai/video.mjs"); return V.videoCost(V.videoConfig(), { seconds: Math.min(15, sys.seconds) }); }
  } catch { /* unknown */ }
  return null;
}

/** Fill in a voice cue's words from its description (the AI writes them; the Storyteller can edit). */
export async function writeWords(cue) {
  cue = await asItem(cue);
  const prompt = cue.system.prompt.trim();
  if (!prompt) return ui.notifications.warn(t("MTA20.Cue.Warn.DescribeFirst"));
  const speaker = cue.system.speaker ? await fromUuid(cue.system.speaker) : null;
  const text = await makers.write(prompt, speaker);
  await cue.update({ "system.text": text });
  return text;
}

/**
 * Make a cue with AI: write a voice's words if it has none, make the file, save it in Data/mta20-cues and
 * remember what it was made from. confirm: false skips the price question (the board asks once for a batch).
 */
export async function makeCue(cue, { confirm = true } = {}) {
  cue = await asItem(cue);
  if (!cue || cue.type !== "cue") return null;
  if (!game.user.isGM) { ui.notifications.warn(t("MTA20.Cue.Warn.GMOnlyMake")); return null; }
  const why = cueCantMake(cue.system);
  if (why) { ui.notifications.warn(t("MTA20.Cue.Warn.Named", { name: cue.name, why })); return null; }
  const needs = cueNeeds(cue.system);
  if (!makers.can(needs)) { ui.notifications.warn(t("MTA20.Cue.Warn.NeedsAi", { name: cue.name, kind: t(`MTA20.Cue.Kind.${cue.system.kind}.Noun`) })); return null; }
  if (confirm) {
    const cost = await cueCost(cue.system);
    const ok = await DialogV2.confirm({ window: { title: t("MTA20.Cue.Make.Title", { name: cue.name }), icon: "fa-solid fa-wand-magic-sparkles" }, classes: ["mta20", "mta-dialog"], rejectClose: false,
      content: `<p>${t(cue.system.src ? "MTA20.Cue.Make.ConfirmReplace" : "MTA20.Cue.Make.Confirm", { kind: esc(t(`MTA20.Cue.Kind.${cue.system.kind}.Noun`)) })}</p><p class="mta-hint">${t("MTA20.Cue.Make.Cost", { cost: money(cost) })}</p>` });
    if (!ok) return null;
  }
  try {
    if (cue.system.kind === "voice" && !cue.system.text.trim()) await writeWords(cue);
    ui.notifications.info(t("MTA20.Cue.Notify.Making", { name: cue.name }), { console: false });
    const { blob, ext } = await makers[cue.system.kind](cue.system);
    const src = await makers.store(blob, cueFileName(cue.name, ext));
    await cue.update({ "system.src": src, "system.origin": "ai", "system.madeFrom": cueSignature(cue.system) });
    return src;
  } catch (err) {
    ui.notifications.error(t("MTA20.Cue.Warn.Named", { name: cue.name, why: err.message })); console.error(err); return null;
  }
}

/** Make every AI cue that's missing or out of date (in a folder, or all), after one price question. */
export async function makeAll(cues = null) {
  const list = (cues ?? game.items.filter(i => i.type === "cue")).filter(c => c.system.origin === "ai" && cueStatus(c.system) !== "ready" && !cueCantMake(c.system));
  if (!list.length) return ui.notifications.info(t("MTA20.Cue.Notify.AllMade"));
  const cant = list.filter(c => !makers.can(cueNeeds(c.system)));
  const todo = list.filter(c => !cant.includes(c));
  if (!todo.length) return ui.notifications.warn(t("MTA20.Cue.Warn.LeftNeedAi"));
  const costs = await Promise.all(todo.map(c => cueCost(c.system)));
  const known = costs.filter(c => c != null).reduce((a, b) => a + b, 0), unknown = costs.filter(c => c == null).length;
  const ok = await DialogV2.confirm({ window: { title: "MTA20.Cue.MakeAll.Title", icon: "fa-solid fa-wand-magic-sparkles" }, classes: ["mta20", "mta-dialog"], rejectClose: false,
    content: `<p>${t(todo.length > 1 ? "MTA20.Cue.MakeAll.ConfirmOther" : "MTA20.Cue.MakeAll.ConfirmOne", { n: todo.length })}</p><ul>${todo.map((c, i) => `<li>${esc(c.name)} <small>(${esc(CUE_KINDS[c.system.kind].label)}, ${money(costs[i])})</small></li>`).join("")}</ul>
      <p class="mta-hint">${t("MTA20.Cue.Make.Cost", { cost: known && unknown ? t("MTA20.Cue.MakeAll.CostBoth", { known: `$${known.toFixed(2)}`, n: unknown }) : known ? `$${known.toFixed(2)}` : unknown ? t("MTA20.Cue.MakeAll.CostUnknown", { n: unknown }) : "" })}${cant.length ? ` ${t("MTA20.Cue.MakeAll.CantMore", { n: cant.length })}` : ""}</p>` });
  if (!ok) return;
  let done = 0;
  for (const c of todo) { if (await makeCue(c, { confirm: false })) done++; }
  ui.notifications.info(t("MTA20.Cue.Notify.Made", { done, n: todo.length }));
  return done;
}

/* -------------------------------------------- */
/*  Playing a cue                                */
/* -------------------------------------------- */

/** What's playing on this client: cue id → { stop() }. */
const PLAYING = new Map();
export const playing = () => [...PLAYING.keys()];

/** Play or show a cue here. */
async function playHere({ id, kind, src, volume = 0.8, loop = false, name = "" }) {
  stopHere(id);
  if (isAudioKind(kind)) {
    const sound = await foundry.audio.AudioHelper.play({ src, volume, loop, autoplay: true }, false);
    if (!sound) return;
    const entry = { sound, stop: () => sound.stop?.() };
    PLAYING.set(id, entry);
    if (!loop) sound.addEventListener?.("end", () => { if (PLAYING.get(id) === entry) PLAYING.delete(id); }, { once: true });
  } else if (kind === "video") {
    const { playOnTable } = await import("./narrate-video.mjs");
    playOnTable(src);
    PLAYING.set(id, { stop: () => document.getElementById("mta-video-overlay")?.remove() });
  } else if (kind === "image") {
    const pop = new foundry.applications.apps.ImagePopout({ src, window: { title: name } });
    await pop.render({ force: true });
    PLAYING.set(id, { stop: () => pop.close() });
  }
}
function stopHere(id) { const p = PLAYING.get(id); if (p) { try { p.stop(); } catch { /* already over */ } PLAYING.delete(id); } }

/**
 * Play a cue: to everyone (its audience "all") or the Storyteller only. preview: true plays it here only.
 * Players may play cues they can see, for themselves.
 */
export async function playCue(cue, { preview = false } = {}) {
  cue = await asItem(cue);
  if (!cue) return ui.notifications.warn(t("MTA20.Cue.Warn.Gone"));
  const s = cue.system;
  if (!s.src) return ui.notifications.warn(t("MTA20.Cue.Warn.NothingToPlay", { name: cue.name }));
  const data = { id: cue.id, kind: s.kind, src: s.src, volume: s.volume, loop: s.loop, name: cue.name };
  const everyone = !preview && game.user.isGM && s.audience === "all";
  if (everyone) game.socket.emit(SOCKET, { action: "cue-play", cue: data });
  await playHere(data);
  if (cueStatus(s) === "stale" && game.user.isGM) ui.notifications.warn(t("MTA20.Cue.Warn.Stale", { name: cue.name }));
  return everyone ? "everyone" : "here";
}

/** Stop a cue (everywhere, for the Storyteller), or every cue with no argument. */
export async function stopCue(cue = null) {
  const id = cue ? (await asItem(cue))?.id ?? cue : null;
  if (game.user.isGM) game.socket.emit(SOCKET, { action: "cue-stop", id });
  if (id) stopHere(id); else for (const k of [...PLAYING.keys()]) stopHere(k);
}

/* -------------------------------------------- */
/*  The cue's sheet                              */
/* -------------------------------------------- */

export class CueSheet extends HandlebarsApplicationMixin(ItemSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["mta20", "mta-sheet", "item", "mta-cue-sheet"],
    position: { width: 560, height: 680 },
    window: { resizable: true },
    form: { submitOnChange: true },
    actions: {
      play: CueSheet.#onPlay, preview: CueSheet.#onPreview, stop: CueSheet.#onStop,
      make: CueSheet.#onMake, words: CueSheet.#onWords, describe: CueSheet.#onDescribe
    }
  };
  static PARTS = { body: { template: "systems/mta20/templates/item/cue-sheet.hbs", scrollable: [".mta-item-body"] } };
  get title() { return this.item.name; }

  async _prepareContext(options) {
    const ctx = await super._prepareContext(options);
    const item = this.item, s = item.system;
    const kind = CUE_KINDS[s.kind] ?? CUE_KINDS.voice;
    const TE = foundry.applications.ux.TextEditor.implementation;
    const status = cueStatus(s);
    // Every service the cue needs, the words' text AI included (a voice with no words yet).
    const canAi = makers.can(cueNeeds(s)) && game.user.isGM;
    const speakers = game.actors.filter(a => a.isOwner).map(a => ({ id: a.uuid, label: a.name })).sort((a, b) => a.label.localeCompare(b.label));
    Object.assign(ctx, {
      item, system: s, editable: this.isEditable, isGM: game.user.isGM, kind, kinds: Object.fromEntries(Object.entries(CUE_KINDS).map(([k, v]) => [k, v.label])),
      isVoice: s.kind === "voice", isAudio: isAudioKind(s.kind), isVideo: s.kind === "video", isImage: s.kind === "image", hasLength: ["sound", "music", "video"].includes(s.kind),
      fromFile: s.origin === "file", fromAi: s.origin === "ai", picker: kind.picker,
      status, statusLabel: { ready: t("MTA20.Cue.Status.Ready"), stale: t("MTA20.Cue.Status.Stale"), missing: s.origin === "ai" ? t("MTA20.Cue.Status.NotMade") : t("MTA20.Cue.Status.NoFile") }[status],
      canAi, aiText: makers.can("text"), offerAi: s.origin === "ai" || makers.can(cueNeeds({ ...s, origin: "ai" })), aiMissing: !canAi && s.origin === "ai" ? t("MTA20.Cue.Sheet.AiMissing", { kind: t(`MTA20.Cue.Kind.${CUE_KINDS[s.kind] ? s.kind : "voice"}.Noun`) }) : "",
      speakers, playingNow: PLAYING.has(item.id),
      audiences: { all: t("MTA20.Cue.Audience.all"), gm: t("MTA20.Cue.Audience.gm") },
      enriched: await TE.enrichHTML(s.description ?? "", { relativeTo: item, secrets: item.isOwner })
    });
    return ctx;
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    // Keep the preview in step with a file chosen in the picker.
    this.element.querySelector("file-picker")?.addEventListener("change", () => this.submit());
  }

  static #onPlay() { return playCue(this.item); }
  static #onPreview() { return playCue(this.item, { preview: true }); }
  static #onStop() { return stopCue(this.item); }
  static async #onMake() { await this.submit(); return makeCue(this.item); }
  static async #onWords() {
    await this.submit();
    try { await writeWords(this.item); } catch (err) { ui.notifications.error(err.message); }
  }
  static async #onDescribe() { const D = await import("../ai/describe.mjs"); return D.describeItem(this.item); }
}

/* -------------------------------------------- */
/*  The Cues board                               */
/* -------------------------------------------- */

export class CueBoard extends ApplicationV2 {
  static instance = null;
  static DEFAULT_OPTIONS = {
    id: "mta20-cues", classes: ["mta20", "mta-cues"],
    window: { title: "MTA20.Cue.Board.Title", icon: "fa-solid fa-clapperboard", resizable: true },
    position: { width: 560, height: 560 },
    actions: { play: CueBoard.#onRow, preview: CueBoard.#onRow, stop: CueBoard.#onRow, open: CueBoard.#onRow, make: CueBoard.#onRow,
      newCue: CueBoard.#onNew, makeAll: CueBoard.#onMakeAll, stopAll: () => stopCue(), scope: CueBoard.#onScope }
  };
  #sceneOnly = false;

  constructor(...a) { super(...a); CueBoard.instance = this; }
  async close(o) { CueBoard.instance = null; return super.close(o); }

  async _renderHTML() {
    const sceneId = canvas.scene?.id;
    const cues = game.items.filter(i => i.type === "cue" && (!this.#sceneOnly || i.system.scene === sceneId));
    const groups = new Map();
    for (const c of cues.sort((a, b) => (a.sort - b.sort) || a.name.localeCompare(b.name))) {
      const g = c.folder?.name ?? t("MTA20.Cue.Board.NoFolder");
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(c);
    }
    // Only cues an AI service that's ready can make (none at the Basic tier): the others wait without a button.
    const left = cues.filter(c => c.system.origin === "ai" && cueStatus(c.system) !== "ready" && makers.can(cueNeeds(c.system))).length;
    const row = c => {
      const k = CUE_KINDS[c.system.kind] ?? CUE_KINDS.voice, st = cueStatus(c.system);
      return `<li class="mta-cue-row mta-cue-${st}" data-id="${c.id}">
        <i class="fa-solid ${k.icon}" data-tooltip="${esc(k.label)}"></i>
        <a class="mta-cue-name" data-action="open">${esc(c.name)}</a>
        ${st === "stale" ? `<span class="mta-warn-chip" data-tooltip="${t("MTA20.Cue.Board.StaleTip")}">${t("MTA20.Cue.Board.Stale")}</span>` : st === "missing" ? `<span class="mta-off-chip">${c.system.origin === "ai" ? t("MTA20.Cue.Board.NotMade") : t("MTA20.Cue.Board.NoFile")}</span>` : ""}
        ${c.system.audience === "gm" ? `<i class="fa-solid fa-user-secret" data-tooltip="${t("MTA20.Cue.Audience.gm")}"></i>` : ""}
        <span class="mta-cue-btns">
          ${c.system.origin === "ai" && st !== "ready" && makers.can(cueNeeds(c.system)) ? `<button type="button" class="mta-ai mta-ai-icon" data-action="make" data-tooltip="${t("MTA20.Cue.Board.MakeTip")}"><i class="fa-solid fa-wand-magic-sparkles"></i></button>` : ""}
          <button type="button" data-action="preview" data-tooltip="${t("MTA20.Cue.Board.PreviewTip")}" ${st === "missing" ? "disabled" : ""}><i class="fa-solid fa-headphones"></i></button>
          <button type="button" data-action="play" data-tooltip="${c.system.audience === "all" ? t("MTA20.Cue.Board.PlayAllTip") : t("MTA20.Cue.Board.PlayGMTip")}" ${st === "missing" ? "disabled" : ""}><i class="fa-solid fa-play"></i></button>
          <button type="button" data-action="stop" data-tooltip="${t("MTA20.Common.Stop")}"><i class="fa-solid fa-stop"></i></button>
        </span></li>`;
    };
    const div = document.createElement("div");
    div.innerHTML = `<div class="mta-cue-bar">
        <button type="button" data-action="newCue"><i class="fa-solid fa-plus"></i> ${t("MTA20.Cue.NewCue")}</button>
        ${left ? `<button type="button" class="mta-ai" data-action="makeAll" data-tooltip="${t("MTA20.Cue.Board.MakeAllTip")}"><i class="fa-solid fa-wand-magic-sparkles"></i> ${t("MTA20.Cue.Board.MakeAll", { n: left })}</button>` : ""}
        <button type="button" data-action="stopAll"><i class="fa-solid fa-stop"></i> ${t("MTA20.Cue.Board.StopAll")}</button>
        <label class="mta-check"><input type="checkbox" data-action="scope" ${this.#sceneOnly ? "checked" : ""}/> <span>${t("MTA20.Cue.Board.SceneOnly")}</span></label>
      </div>
      ${cues.length ? [...groups].map(([g, list]) => `<section><h3>${esc(g)}</h3><ul class="mta-cue-list">${list.map(row).join("")}</ul></section>`).join("")
        : `<p class="mta-hint">${t(this.#sceneOnly ? "MTA20.Cue.Board.EmptyScene" : "MTA20.Cue.Board.Empty")}</p>`}
      <p class="mta-hint">${t("MTA20.Cue.Board.DragHint")}</p>`;
    return div;
  }
  _replaceHTML(result, content) { content.replaceChildren(result); }

  /** Rows drag like Items: onto the hotbar (a play button), into a journal (a link) or a scene. */
  _onRender(context, options) {
    super._onRender?.(context, options);
    for (const li of this.element.querySelectorAll(".mta-cue-row")) {
      li.draggable = true;
      li.addEventListener("dragstart", ev => {
        const cue = game.items.get(li.dataset.id);
        if (cue) ev.dataTransfer.setData("text/plain", JSON.stringify(cue.toDragData()));
      });
    }
  }

  static async #onRow(event, el) {
    const cue = game.items.get(el.closest("[data-id]")?.dataset.id);
    if (!cue) return;
    switch (el.dataset.action) {
      case "play": return playCue(cue);
      case "preview": return playCue(cue, { preview: true });
      case "stop": return stopCue(cue);
      case "open": return cue.sheet.render({ force: true });
      case "make": return makeCue(cue);
    }
  }
  static async #onNew() {
    const cue = await createCue({ name: t("MTA20.Cue.NewCue"), system: { kind: "voice", origin: aiCan("voice") ? "ai" : "file", scene: this.#sceneOnly ? canvas.scene?.id ?? "" : "" } });
    cue?.sheet.render({ force: true });
  }
  static #onMakeAll() { return makeAll(game.items.filter(i => i.type === "cue" && (!this.#sceneOnly || i.system.scene === canvas.scene?.id))); }
  static #onScope(event, el) { this.#sceneOnly = el.checked; this.render(); }
}

export function openCues() {
  if (!game.user.isGM) return ui.notifications.warn(t("MTA20.Cue.Warn.BoardGMOnly"));
  return (CueBoard.instance ?? new CueBoard()).render({ force: true });
}

/** A new world cue, in the "Cues" folder (made if missing) unless a folder is given. */
export async function createCue(data, { folderName = "Cues" } = {}) {
  let folder = data.folder ?? game.folders.find(f => f.type === "Item" && f.name === folderName)?.id;
  if (!folder && folderName) folder = (await Folder.implementation.create({ name: folderName, type: "Item" }))?.id;
  return Item.implementation.create({ ...data, type: "cue", folder });
}

/* -------------------------------------------- */
/*  A scene's narration                          */
/* -------------------------------------------- */

const NARR = "narration";
const sceneCue = scene => game.items.find(i => i.type === "cue" && i.system.scene === scene.id && i.getFlag("mta20", "sceneNarration"));

/** Make (or update) the voice cue that reads a scene's narration, in the "Scene narration" folder. */
export async function narrationCue(scene, text = scene.getFlag("mta20", NARR) ?? "") {
  text = String(text).trim();
  if (!text) { ui.notifications.warn(t("MTA20.Cue.Warn.NoNarration")); return null; }
  const had = sceneCue(scene);
  if (had) { await had.update({ "system.text": text }); return had; }
  return createCue({ name: t("MTA20.Cue.Narration.CueName", { scene: scene.navName || scene.name }),
    system: { kind: "voice", origin: "ai", text, prompt: `Read the arrival narration for ${scene.name}.`, scene: scene.id, audience: "all" },
    flags: { mta20: { sceneNarration: true } } }, { folderName: "Scene narration" });
}

/** The Narration box in Configure Scene: the read-aloud text, written by hand or by AI, and its voice cue. */
function narrationBox(app, root) {
  const scene = app.document;
  root.querySelector(".mta-scene-narration")?.remove();
  const text = scene.getFlag("mta20", NARR) ?? "";
  const cue = sceneCue(scene);
  const box = document.createElement("fieldset");
  box.className = "mta-scene-narration";
  box.innerHTML = `<legend>${t("MTA20.Cue.Narration.Legend")}</legend>
    <p class="hint">${t("MTA20.Cue.Narration.Hint")}</p>
    <textarea data-narr rows="5" placeholder="${t("MTA20.Cue.Narration.Placeholder")}">${esc(text)}</textarea>
    <div class="form-fields mta-narr-btns">
      ${aiCan("text") ? `<input type="text" data-guide placeholder="${t("MTA20.Cue.Narration.GuidePlaceholder")}"><button type="button" class="mta-ai" data-write><i class="fa-solid fa-feather"></i> ${t("MTA20.Cue.Narration.Write")}</button>` : ""}
      ${cue || makers.can(["voice"]) ? `<button type="button" class="mta-ai" data-cue><i class="fa-solid fa-microphone-lines"></i> ${cue ? t("MTA20.Cue.Narration.UpdateCue") : t("MTA20.Cue.Narration.MakeCue")}</button>` : ""}
      ${cue ? `<button type="button" data-play ${cue.system.src ? "" : "disabled"}><i class="fa-solid fa-play"></i> ${t("MTA20.Common.Play")}</button>` : ""}
    </div>
    ${cue ? `<p class="hint">${t("MTA20.Cue.Narration.VoiceCue", { link: `<a data-open>${esc(cue.name)}</a>`, status: esc({ ready: t("MTA20.Cue.Narration.Status.ready"), stale: t("MTA20.Cue.Narration.Status.stale"), missing: t("MTA20.Cue.Narration.Status.missing") }[cueStatus(cue.system)]) })}</p>` : ""}`;
  box.addEventListener("change", ev => ev.stopPropagation());
  const area = box.querySelector("[data-narr]");
  area.addEventListener("change", () => scene.setFlag("mta20", NARR, area.value.trim()));
  box.querySelector("[data-write]")?.addEventListener("click", async ev => {
    ev.preventDefault();
    const btn = ev.currentTarget; btn.disabled = true; btn.querySelector("i").className = "fa-solid fa-spinner fa-spin";
    try {
      const D = await import("../ai/describe.mjs");
      const t = await D.writeSceneNarration(scene, { guidance: box.querySelector("[data-guide]")?.value.trim() ?? "" });
      await scene.setFlag("mta20", NARR, t);
      narrationBox(app, root);
    } catch (err) { ui.notifications.error(err.message); btn.disabled = false; btn.querySelector("i").className = "fa-solid fa-feather"; }
  });
  box.querySelector("[data-cue]")?.addEventListener("click", async ev => {
    ev.preventDefault();
    await scene.setFlag("mta20", NARR, area.value.trim());
    const c = await narrationCue(scene, area.value);
    if (c) { c.sheet.render({ force: true }); narrationBox(app, root); }
  });
  box.querySelector("[data-play]")?.addEventListener("click", ev => { ev.preventDefault(); playCue(cue); });
  box.querySelector("[data-open]")?.addEventListener("click", ev => { ev.preventDefault(); cue.sheet.render({ force: true }); });
  const tab = root.querySelector(".tab[data-tab=basics]") ?? root.querySelector("form");
  tab?.append(box);
}

/** Play a scene's narration cue (for macros and the scene directory). */
export async function playNarration(scene = canvas.scene) {
  const c = scene && sceneCue(scene);
  if (!c?.system.src) return ui.notifications.warn(scene?.name != null ? t("MTA20.Cue.Warn.NotVoiced", { name: scene.name }) : t("MTA20.Cue.Warn.NotVoicedThis"));
  return playCue(c);
}

/* -------------------------------------------- */
/*  Set-up                                       */
/* -------------------------------------------- */

export function registerCues() {
  // Journal links: @Cue[uuid]{label} → a play link.
  CONFIG.TextEditor.enrichers.push({
    id: "mta20Cue",
    pattern: /@Cue\[([^\]]+)\](?:\{([^}]+)\})?/g,
    // On the link itself, so it also plays from a journal moved to its own window (another monitor).
    onRender: el => el.querySelector("a.mta-cue-link")?.addEventListener("click", ev => { ev.preventDefault(); ev.stopPropagation(); playCue(ev.currentTarget.dataset.uuid); }),
    enricher: async match => {
      const a = document.createElement("a");
      a.className = "mta-cue-link"; a.dataset.uuid = match[1];
      const cue = fromUuidSync(match[1], { strict: false });
      const k = CUE_KINDS[cue?.system?.kind] ?? CUE_KINDS.voice;
      a.innerHTML = `<i class="fa-solid fa-play"></i> <i class="fa-solid ${k.icon}"></i> ${esc(match[2] ?? cue?.name ?? t("MTA20.Cue.LinkFallback"))}`;
      a.dataset.tooltip = game.user.isGM ? t("MTA20.Cue.LinkTip") : t("MTA20.Cue.LinkTipPlayer");
      return a;
    }
  });
  onEveryDocument("click", ev => {
    const a = ev.target.closest?.(".mta-cue-link");
    if (!a) return;
    ev.preventDefault(); ev.stopPropagation();
    playCue(a.dataset.uuid);
  });

  Hooks.once("ready", () => game.socket.on(SOCKET, (msg, sender) => {
    // Only a Storyteller plays or stops cues for the table, and only files from the Data folder.
    if (!fromGM(sender)) return;
    if (msg?.action === "cue-play" && msg.cue?.src && localSrc(msg.cue.src)) playHere(msg.cue);
    else if (msg?.action === "cue-stop") { if (msg.id) stopHere(msg.id); else for (const k of [...PLAYING.keys()]) stopHere(k); }
  }));

  Hooks.on("renderSceneConfig", (app, html) => { if (game.user.isGM) narrationBox(app, html?.nodeType === 1 ? html : html[0]); });
  for (const h of ["createItem", "updateItem", "deleteItem"]) Hooks.on(h, item => { if (item.type === "cue") CueBoard.instance?.render(); });

  Hooks.on("chatMessage", (log, message) => {
    const text = String(message).replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").trim();
    if (!/^\/cues?\b/i.test(text)) return true;
    openCues(); return false;
  });

  // The scene directory: play a scene's voiced narration from its right-click menu.
  Hooks.on("getSceneContextOptions", (app, options) => {
    options.push({ name: "MTA20.Cue.Narration.ContextPlay", icon: '<i class="fa-solid fa-microphone-lines"></i>',
      condition: li => game.user.isGM && !!sceneCue(game.scenes.get(li.dataset.entryId ?? li.dataset.documentId))?.system.src,
      callback: li => playNarration(game.scenes.get(li.dataset.entryId ?? li.dataset.documentId)) });
  });
}
