/**
 * Player handouts: a picture or video clip, with words the players may read, kept as a Journal entry and shown with
 * Foundry's own Show to Players (the entry's header button or right-click menu, or "Create and show" here).
 *
 * A handout is a JournalEntry in the "Handouts" folder (or an adventure's own Handouts subfolder) with
 * flags.mta20.handout = { source: "hand" | "ai" | "scene" | "adventure", prompt, sceneId, adventure, journal }.
 * Its pages: the picture (an image page), the clip (a video page) and the text (a text page), each optional.
 * Nobody but the Storyteller can see it until it is shown.
 *
 *  - By hand: the Handout Maker (Journal sidebar → Handout, the Storyteller tools, game.mta20.handout()): a title,
 *    an image or video from the Data folder or uploaded, and the text.
 *  - With AI, from a description: the text model writes a title, the players' text and a picture prompt; the picture
 *    model paints it; with a Video provider set up, it can also become a short clip. Files go in the world's folder
 *    (worlds/<world>/mta20-handouts).
 *  - Automatically (AI Assistant settings → Pictures → "Make player handouts…", off by default): a scene built by the
 *    Scene Builder gets a handout of its mood picture, and an adventure written by the Journal Generator (or the co-GM)
 *    gets up to three handouts in its folder, linked from the adventure's page.
 */
import { generateStructured, aiReady, AiError, usageText } from "../ai/providers.mjs";
import { imagesReady, generateImages, shrinkImage, imageFileName, canUpload, storeImage } from "../ai/images.mjs";
import { videoReady, generateVideo, referenceImage } from "../ai/video.mjs";
import { eraArt } from "../era.mjs";
import { AiProgress } from "./progress.mjs";
import { AiSettingsApp } from "../ai/settings.mjs";
import { browseWarning } from "../gm-store.mjs";
import { tierAllows } from "../tiers.mjs";
import { t } from "../i18n.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;
const FOLDER = "Handouts";
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const paras = t => String(t ?? "").split(/\n{2,}/).map(x => x.trim()).filter(Boolean).map(x => `<p>${esc(x).replace(/\n/g, "<br>")}</p>`).join("");

/** Where the AI's handout pictures and clips are saved: the world's own folder. */
export const handoutDir = () => `worlds/${game.world.id}/mta20-handouts`;
/** True for a video file (by its extension). */
export const isVideo = src => {
  const ext = String(src ?? "").split(/[?#]/)[0].split(".").pop().toLowerCase();
  return ext in (CONST.VIDEO_FILE_EXTENSIONS ?? { webm: 1, mp4: 1, m4v: 1, ogv: 1, ogg: 1 });
};
/** The handout flag of a journal entry, or null. */
export const handoutFlag = doc => doc?.getFlag?.("mta20", "handout") ?? null;
/** Every handout in the world. */
export const handouts = () => game.journal.filter(j => handoutFlag(j));
/** Make handouts when the AI builds a scene or writes an adventure (a world setting, off by default). */
export const autoHandouts = () => { try { return tierAllows("autoHandouts") && !!game.settings.get("mta20", "aiAutoHandouts"); } catch { return false; } };

/** The paid steps, replaceable by the smoke test. */
export const makers = { video: o => generateVideo(o) };

/* ---------------- making the entry ---------------- */

/** The Handouts folder (made if missing), or a Handouts folder inside `parent` (an adventure's folder). */
export async function handoutFolder(parent = null) {
  const pid = parent?.id ?? null;
  return game.folders.find(f => f.type === "JournalEntry" && f.name === FOLDER && (f.folder?.id ?? null) === pid)
    ?? Folder.implementation.create({ name: FOLDER, type: "JournalEntry", color: "#5e4a1d", folder: pid });
}

/** The pages of a handout: each picture or clip, then the text. */
export function handoutPages({ title = "", media = [], text = "" } = {}) {
  const pages = [];
  for (const src of media.filter(Boolean)) {
    if (isVideo(src)) pages.push({ name: pages.some(p => p.type === "video") ? t("MTA20.Handouts.Page.SecondClip", { name: title || t("MTA20.Handouts.Page.Clip") }) : title || t("MTA20.Handouts.Page.Clip"), type: "video", src, video: { controls: true, autoplay: false, loop: false, volume: 0.5 } });
    else pages.push({ name: title || t("MTA20.Handouts.Page.Picture"), type: "image", src, image: { caption: "" } });
  }
  const html = /<[a-z][\s\S]*>/i.test(String(text)) ? String(text) : paras(text);
  if (String(text ?? "").trim()) pages.push({ name: t("MTA20.Handouts.Page.Text"), type: "text", text: { content: html } });
  return pages;
}

/**
 * Create a handout. Hidden from the players until shown.
 * @param {{title: string, media?: string[], text?: string, folder?: Folder|null, source?: string, prompt?: string, sceneId?: string|null, adventure?: string|null, journal?: string|null}} o
 * @returns {Promise<JournalEntry>}
 */
export async function createHandout({ title, media = [], text = "", folder = null, source = "hand", prompt = "", sceneId = null, adventure = null, journal = null } = {}) {
  const name = String(title ?? "").trim() || t("MTA20.Handouts.DefaultName");
  const pages = handoutPages({ title: name, media, text });
  if (!pages.length) throw new Error(t("MTA20.Handouts.Error.NeedsContent"));
  const f = folder ?? await handoutFolder();
  return JournalEntry.implementation.create({ name, folder: f.id, pages, ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE },
    flags: { mta20: { handout: { source, prompt: prompt || "", sceneId, adventure, journal, createdAt: Date.now() } } } });
}

/** Foundry's Show to Players dialog for a handout. */
export function showHandout(doc, parent = null) {
  const J = foundry.documents.collections?.Journal ?? globalThis.Journal;
  return J.showDialog(doc, parent ? { parent } : {});
}

/* ---------------- with AI ---------------- */

const HANDOUT_TASK = `# Task: a player handout for a Mage: The Ascension game
The Storyteller describes something to give the players: a photograph, a flyer, a letter, a map, a page torn from a book, a security still, a news clipping. Write:
- title: a short name for it, as the players would call it ("The Polaroid from the darkroom").
- player_text: what the players read with the picture, in the world's own voice: the words written on it, a caption, or one or two sentences of what they notice. Never the Storyteller's secrets: only what the handout itself shows. It can be "" when the picture says it all.
- image_prompt: one to three sentences for the picture model: what the handout looks like as an object or a scene, its medium (photo, ink drawing, printed flyer...), light and mood. Any writing on it should be short, or blurred and illegible. No recognisable real people, logos or brands.
Original prose only. Keep real-world politics out.`;
const HANDOUT_SCHEMA = { type: "object", additionalProperties: false, required: ["title", "player_text", "image_prompt"],
  properties: { title: { type: "string" }, player_text: { type: "string" }, image_prompt: { type: "string" } } };

/** For the Journal Generator: what the adventure's handouts should be, added to the story's own request. */
export const ADVENTURE_HANDOUT_TASK = `handouts: two or three player handouts for this adventure: things the players find or are given (a photograph, a letter, a flyer, a map, a page from a diary), each tied to a scene or clue. Same fields as a handout: title, player_text (only what the handout itself shows, never the Storyteller's secrets; can be "") and image_prompt (one to three sentences: what it looks like, its medium, light and mood; little or no legible writing).`;
export const ADVENTURE_HANDOUT_FIELD = { type: "array", items: HANDOUT_SCHEMA };

/** Paint a handout's picture and save it in the world's folder. Returns its path. */
export async function paintHandout(imagePrompt, { title = "handout", aspect = "16:9", signal = null } = {}) {
  if (!imagesReady()) throw new AiError(t("MTA20.Handouts.Error.PicturesNeedProvider"), { kind: "config" });
  if (!canUpload()) throw new AiError(t("MTA20.Handouts.Error.NoUpload"), { kind: "config" });
  const { images } = await generateImages({ prompt: `A player handout for a ${eraArt()}. ${imagePrompt}`, n: 1, aspect, signal, feature: "Handouts" });
  if (!images[0]) throw new AiError(t("MTA20.Handouts.Error.NoPicture"));
  return storeImage(await shrinkImage(images[0].src, { maxSide: 1600 }), handoutDir(), imageFileName(title));
}

/** Turn a handout picture into a short clip (the Video settings). Returns its path. */
export async function animateHandout(src, motion, { title = "handout", signal = null, onStatus = () => {} } = {}) {
  if (!videoReady()) throw new AiError(t("MTA20.Handouts.Error.ClipsNeedProvider"), { kind: "config" });
  const startImage = await referenceImage(src, 1280);
  const { blob } = await makers.video({ prompt: `Bring this still to life as a short, quiet clip: ${motion}. Subtle movement only, the camera nearly still; keep it looking exactly like the picture. No text.`,
    startImage, seconds: 6, signal, onStatus, feature: "Handouts" });
  const ext = /webm/.test(blob?.type ?? "") ? "webm" : "mp4";
  const FP = foundry.applications.apps.FilePicker.implementation;
  const dir = handoutDir();
  try { await FP.browse("data", dir); } catch { await FP.createDirectory("data", dir); }
  const name = imageFileName(title).replace(/\.webp$/, `.${ext}`);
  const res = await FP.upload("data", dir, new File([blob], name, { type: blob.type || `video/${ext}` }), {}, { notify: false });
  return res?.path ?? `${dir}/${name}`;
}

/**
 * Draft a handout from a description: the words (when the text AI is set up) and a picture, and optionally a clip.
 * Returns { title, text, media: [paths], prompt, usage }. Nothing is created yet.
 */
export async function draftHandout({ description, aspect = "16:9", video = false, signal = null, onStep = () => {} } = {}) {
  const desc = String(description ?? "").trim();
  if (!desc) throw new Error(t("MTA20.Handouts.Error.DescribeFirst"));
  let title = desc.replace(/\s+/g, " ").slice(0, 60), text = "", prompt = desc, usage = "";
  if (aiReady()) {
    onStep(t("MTA20.Handouts.Progress.Writing"));
    const res = await generateStructured({ system: [HANDOUT_TASK], prompt: `The Storyteller's description:\n${desc}`, schema: HANDOUT_SCHEMA, name: "player_handout", maxTokens: 1200, signal });
    title = res.data.title || title; text = res.data.player_text ?? ""; prompt = res.data.image_prompt || desc; usage = usageText(res);
  }
  const media = [];
  if (imagesReady() && canUpload()) {
    onStep(t("MTA20.Handouts.Progress.Painting"));
    media.push(await paintHandout(prompt, { title, aspect, signal }));
    if (video) { onStep(t("MTA20.Handouts.Progress.Clip")); media.push(await animateHandout(media[0], prompt, { title, signal, onStatus: onStep })); }
  } else if (!aiReady()) throw new AiError(t("MTA20.Handouts.Error.SetupAi"), { kind: "config" });
  return { title, text, media, prompt, usage };
}

/* ---------------- made automatically ---------------- */

/** A scene's handout, if it has one. */
export const sceneHandout = scene => game.journal.find(j => handoutFlag(j)?.sceneId === scene?.id) ?? null;

/**
 * After the Scene Builder builds a scene (with the setting on): a handout of its mood picture, painted if it has none.
 * Returns the handout, or null.
 */
export async function handoutForScene(scene, { signal = null } = {}) {
  if (!autoHandouts() || !scene || !game.user.isGM) return null;
  const old = sceneHandout(scene); if (old) return old;
  const b = scene.getFlag("mta20", "builder") ?? {};
  let src = scene.getFlag("mta20", "mood")?.src ?? null;
  if (!src && b.moodPrompt && imagesReady() && canUpload()) src = await paintHandout(`Cinematic eye-level view. ${b.moodPrompt}`, { title: scene.name, signal });
  if (!src) return null;
  const narration = String(scene.getFlag("mta20", "narration") ?? "");
  return createHandout({ title: scene.name, media: [src], text: narration, source: "scene", prompt: b.moodPrompt ?? "", sceneId: scene.id });
}

/**
 * After the Journal Generator writes an adventure (with the setting on): its handouts, painted, in a Handouts folder
 * inside the adventure's folder, and listed with links at the end of the adventure's page. Returns the handouts.
 */
export async function handoutsForAdventure(journal, list, { folder = null, signal = null, onStep = () => {} } = {}) {
  const items = (list ?? []).filter(h => h?.title || h?.player_text).slice(0, 3);
  if (!items.length) return [];
  const dir = await handoutFolder(folder);
  const made = [];
  for (const [i, h] of items.entries()) {
    let media = [];
    if (h.image_prompt && imagesReady() && canUpload()) {
      onStep(t("MTA20.Handouts.Progress.PaintingN", { i: i + 1, n: items.length }));
      try { media = [await paintHandout(h.image_prompt, { title: h.title, signal })]; }
      catch (err) { if (err?.kind === "cancelled") throw err; console.warn("mta20 | handout picture", err); }
    }
    if (!media.length && !String(h.player_text ?? "").trim()) continue;
    made.push(await createHandout({ title: h.title, media, text: h.player_text, folder: dir, source: "adventure", prompt: h.image_prompt ?? "", adventure: folder?.id ?? null, journal: journal.uuid }));
  }
  const page = journal.pages.contents.find(p => p.type === "text");
  if (made.length && page) await page.update({ "text.content": `${page.text.content ?? ""}<h2>${t("MTA20.Handouts.Heading")}</h2><ul>${made.map(d => `<li>@UUID[${d.uuid}]{${esc(d.name)}}</li>`).join("")}</ul>` });
  return made;
}

/* ---------------- the window ---------------- */

export class HandoutMaker extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ["mta20", "mta-handout-maker"],
    window: { title: "MTA20.Handouts.WindowTitle", icon: "fa-solid fa-envelope-open-text", resizable: true },
    position: { width: 640, height: "auto" },
    actions: { browse: HandoutMaker.#onBrowse, clear: HandoutMaker.#onClear, paint: HandoutMaker.#onPaint, cancel: HandoutMaker.#onCancel,
      create: HandoutMaker.#onCreate, createShow: HandoutMaker.#onCreateShow, open: HandoutMaker.#onOpen, show: HandoutMaker.#onShow, settings: () => new AiSettingsApp().render(true) }
  };
  static PARTS = { body: { template: "systems/mta20/templates/apps/handout-maker.hbs" } };

  inputs = { title: "", text: "", description: "", aspect: "16:9", video: false };
  media = []; prompt = ""; busy = false; error = ""; usage = ""; created = null;
  progress = new AiProgress(this);

  async _prepareContext() {
    return {
      inputs: this.inputs, media: this.media.map((src, i) => ({ src, i, video: isVideo(src) })), aspects: { "16:9": t("MTA20.Handouts.Aspect.Wide"), "1:1": t("MTA20.Handouts.Aspect.Square"), "9:16": t("MTA20.Handouts.Aspect.Tall") },
      canPaint: imagesReady() && canUpload(), canWrite: aiReady(), canVideo: videoReady() && imagesReady() && canUpload(), canUpload: canUpload(), auto: autoHandouts(), isGM: game.user.isGM, browse: game.user.isGM ? browseWarning(t("MTA20.Handouts.BrowseWhat")) : "",
      busy: this.busy, step: this.progress.step, error: this.error, usage: this.usage, created: this.created,
      // The Basic tier has no AI: no nudge towards AI Assistant.
      noPaint: tierAllows("ai") ? t("MTA20.Handouts.Sheet.NoPaint", { link: `<a data-action="settings">${t("MTA20.Handouts.Sheet.NoPaintLink")}</a>` }) : ""
    };
  }

  _onRender() {
    this.element.querySelectorAll("[data-field]").forEach(el => el.addEventListener("change", () => {
      this.inputs[el.dataset.field] = el.type === "checkbox" ? el.checked : el.value;
    }));
  }
  _onClose(options) { this.progress.cancel(); super._onClose?.(options); }

  /** What's typed now (a change event doesn't fire before a button click in every browser). */
  #read() { for (const el of this.element.querySelectorAll("[data-field]")) this.inputs[el.dataset.field] = el.type === "checkbox" ? el.checked : el.value; }

  static #onBrowse() {
    this.#read();
    const FP = foundry.applications.apps.FilePicker.implementation;
    new FP({ type: "imagevideo", callback: path => {
      this.media.push(path);
      if (!this.inputs.title) this.inputs.title = decodeURIComponent(path.split("/").pop()).replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ");
      this.render();
    } }).render(true);
  }
  static #onClear(event, target) { this.#read(); this.media.splice(Number(target.dataset.index), 1); this.render(); }
  static #onCancel() { this.progress.cancel(); }

  static async #onPaint() {
    this.#read();
    if (!this.inputs.description.trim()) { this.error = t("MTA20.Handouts.Error.DescribeFirst"); return this.render(); }
    this.busy = true; this.error = ""; this.usage = "";
    const P = this.progress; P.start(t("MTA20.JournalBuild.Progress.Starting")); await this.render();
    try {
      const d = await draftHandout({ description: this.inputs.description, aspect: this.inputs.aspect, video: this.inputs.video && videoReady(), signal: P.signal, onStep: step => P.set(step) });
      this.inputs.title = d.title; if (d.text) this.inputs.text = d.text;
      this.media = [...d.media, ...this.media]; this.prompt = d.prompt; this.usage = d.usage;
    } catch (err) {
      console.error("mta20 | handout", err);
      this.error = err instanceof AiError ? err.message : t("MTA20.Handouts.Error.CouldntMake", { error: err.message });
    }
    P.stop(); this.busy = false; this.render();
  }

  async #create() {
    this.#read();
    try {
      const doc = await createHandout({ title: this.inputs.title, media: this.media, text: this.inputs.text, source: this.prompt ? "ai" : "hand", prompt: this.prompt });
      this.created = { uuid: doc.uuid, name: doc.name }; this.error = "";
      ui.notifications.info(t("MTA20.Handouts.Notify.Created", { name: doc.name, folder: doc.folder?.name ?? FOLDER }));
      this.render();
      return doc;
    } catch (err) { this.error = err.message; this.render(); return null; }
  }
  static async #onCreate() { await this.#create(); }
  static async #onCreateShow() { const doc = await this.#create(); if (doc) showHandout(doc, this); }
  static async #onOpen() { (await fromUuid(this.created?.uuid))?.sheet?.render(true); }
  static async #onShow() { const doc = await fromUuid(this.created?.uuid); if (doc) showHandout(doc, this); }
}

export const openHandoutMaker = () => new HandoutMaker().render(true);

/** The Handout button in the Journal sidebar (anyone who may create journal entries). */
export function registerHandouts() {
  Hooks.on("renderJournalDirectory", (app, html) => {
    if (!game.user.can("JOURNAL_CREATE")) return;
    const root = html?.nodeType === 1 ? html : html[0];
    if (!root || root.querySelector(".mta-handout-btn")) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "mta-handout-btn";
    btn.innerHTML = `<i class="fa-solid fa-envelope-open-text"></i> ${foundry.utils.escapeHTML(t("MTA20.Handouts.WindowTitle"))}`;
    btn.addEventListener("click", () => openHandoutMaker());
    const target = root.querySelector(".mta-journalgen-btn") ?? root.querySelector(".header-actions") ?? root.querySelector(".directory-header");
    target?.after(btn);
  });
}
