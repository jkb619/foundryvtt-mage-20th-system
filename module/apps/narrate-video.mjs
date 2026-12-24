/**
 * "Generate video" on narration cards (Storyteller only): turns the passage into a short clip with Gemini Omni,
 * then "Play on table" shows it over the map for everyone.
 *
 * How the clip is made to look like the table:
 *  - Reference images: the portraits of the (at most two) main characters, the acting character first, and the
 *    scene's mood picture (or its map) for the place.
 *  - The text model writes the video prompt from the passage, the characters' descriptions (type, concept and the
 *    start of their biography), the other figures visible on the scene, and the scene itself, and says in words
 *    which reference image is whom.
 *  - The Storyteller sees the prompt, the pictures and the estimated price first, and can edit the prompt.
 * The clip is saved in Data/mta20-videos and recorded on the card (flags.mta20.video).
 */
import { generateStructured, aiReady, AiError } from "../ai/providers.mjs";
import { fromGM, localSrc } from "../socket-guard.mjs";
import { videoReady, videoConfig, videoCost, generateVideoOrRetry, referenceImage } from "../ai/video.mjs";
import { storeImage } from "../ai/images.mjs";
import { exchangeOf, actorsIn, cardText } from "./narrate.mjs";
import { t } from "../i18n.mjs";

const SOCKET = "system.mta20";
const DIR = "mta20-videos";
const busy = new Map();   // message id → status text, while a video is being made in this browser
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));

const INSTRUCTIONS = `# Task: write a prompt for a short video of one moment in a Mage: The Ascension game
You turn a passage of narration into one prompt for a text-and-image-to-video model. The video plays over the game map for the players, so it must show the same characters and place they know.
- Live-action, cinematic, eye-level film footage (never a top-down map view, never animation unless a description says so). World of Darkness mood: modern, gritty, moody light.
- "In a single continuous shot", no scene cuts.
- Fill the whole length with action, written as timed beats ("[0-2s] ... [2-5s] ... [5-8s] ..."). Open already in motion, in the middle of the moment: never a slow approach, sneaking up or a static opening unless the passage says so.
- In a fight, both sides are alive and dangerous the whole time: opponents circle, feint, strike back, dodge, snarl. A creature moves like the real animal or monster it is (an alligator hisses with its jaws open, whips its tail, lunges and thrashes; it is never a still prop). Use "The fight so far" to set the stakes and the momentum.
- Even a weak or clumsy result is shown with speed and force: a glancing blow is a fast, desperate strike that barely connects, followed by the other side's furious reaction. Energetic camera: handheld, tracking close, whip pans, low angles.
- Keep exactly the outcome of the passage: who acts, who is hit or missed, what fails or succeeds, how hurt anyone is. Invent nothing that changes it (you may add the motion and reactions around it).
- Reference images are given in order. Say in plain words how each is used, for example "The woman in the first reference image is Mara Voss: keep her face, hair and clothes." For the place image: "Use the last reference image only for the look of the place (materials, colours, light); do not show the image itself." If the place image is a map seen from above, say it is a map and must not appear in the video. Mention only the reference images listed: if there is no place image, describe the place from the scene's words instead.
- Characters without a reference image: describe them from their descriptions, briefly.
- Add a short "Sound design:" line (ambience, impacts). "No dialogue. No music. No on-screen text or subtitles."
- Violence is shown but not gory (no gore, no blood spray): at the moment of impact the camera turns or pans to the reaction (never a cut), so the video passes safety filters.
- At most 1500 characters. Plain text.
Return JSON: { "prompt": "..." }`;
const SCHEMA = { type: "object", additionalProperties: false, required: ["prompt"], properties: { prompt: { type: "string" } } };

export function registerNarrateVideo() {
  Hooks.on("renderChatMessageHTML", (message, html) => decorate(message, html));
  Hooks.once("ready", () => game.socket.on(SOCKET, (msg, sender) => { if (msg?.action === "video-play" && fromGM(sender) && localSrc(msg.src)) playOnTable(msg.src); }));
}

/* -------------------------------------------- */
/*  The narration card                          */
/* -------------------------------------------- */

function decorate(message, html) {
  if (message.getFlag("mta20", "kind") !== "prose") return;
  const card = html.querySelector(".mta-card.mta-prose");
  if (!card || card.classList.contains("pending")) return;
  const video = message.getFlag("mta20", "video");
  if (video?.src) {
    const box = document.createElement("div");
    box.className = "mta-prose-video";
    box.innerHTML = `<video src="${esc(video.src)}" controls preload="metadata" playsinline></video>`;
    card.append(box);
  }
  if (!game.user.isGM) return;
  const row = document.createElement("div");
  row.className = "mta-prose-video-buttons";
  if (video?.src) row.append(button("fa-tv", t("MTA20.NarrateVideo.PlayOnTable"), t("MTA20.NarrateVideo.PlayOnTableTooltip"), () => shareVideo(video.src)));
  if (videoReady() && aiReady()) {
    const status = busy.get(message.id);
    const b = button("fa-film", status ?? t(video?.src ? "MTA20.NarrateVideo.NewVideo" : "MTA20.NarrateVideo.GenerateVideo"),
      t(video?.src ? "MTA20.NarrateVideo.NewVideoTooltip" : "MTA20.NarrateVideo.GenerateVideoTooltip"),
      () => makeVideo(message).catch(err => { busy.delete(message.id); rerender(message); ui.notifications.error(t("MTA20.NarrateVideo.Failed", { message: err.message })); }));
    if (status) { b.disabled = true; b.classList.add("busy"); }
    b.classList.add("mta-ai");
    row.append(b);
  }
  if (row.children.length) card.append(row);
}

function button(icon, label, tip, fn) {
  const b = document.createElement("button");
  b.type = "button"; b.className = "mta-narrate mta-video-btn"; b.dataset.tooltip = tip;
  b.innerHTML = `<i class="fa-solid ${icon}"></i> ${esc(label)}`;
  b.addEventListener("click", ev => { ev.preventDefault(); ev.stopPropagation(); fn(); });
  return b;
}

const rerender = message => ui.chat?.updateMessage?.(message);

/* -------------------------------------------- */
/*  What goes into the video                    */
/* -------------------------------------------- */

const DEFAULT_IMG = /mystery-man|icons\/svg\/|\.svg(\?|$)/i;
/** A raster portrait for an actor: its picture, else its token's picture. */
function portraitOf(actor) {
  for (const src of [actor.img, actor.prototypeToken?.texture?.src, actor.getActiveTokens?.()[0]?.document?.texture?.src]) {
    if (src && !DEFAULT_IMG.test(src) && !/\.(webm|mp4|m4v)(\?|$)/i.test(src)) return src;
  }
  return null;
}

const plain = html => { const d = document.createElement("div"); d.innerHTML = html ?? ""; return d.textContent.replace(/\s+/g, " ").trim(); };
function describe(actor) {
  const id = actor.system?.identity ?? {};
  const bits = [actor.type, id.concept, id.affiliation].filter(Boolean).join(", ");
  const bio = plain(actor.system?.biography).slice(0, 700);
  return `${actor.name}${bits ? ` (${bits})` : ""}${bio ? `: ${bio}` : ""}`;
}

/** What happened just before: earlier narrations and roll cards about these characters (newest last, within 15 minutes). */
function fightSoFar(message, main, sourceIds) {
  const ids = new Set(main.map(a => a.id));
  const since = message.timestamp - 15 * 60000;
  const involved = m => {
    const f = m.flags?.mta20 ?? {};
    if (f.kind === "prose") return !sourceIds.has(f.proseFor) && game.messages.get(f.proseFor) && actorsIn([game.messages.get(f.proseFor)]).some(a => ids.has(a.id));
    return ["attack", "magick", "damage", "defence", "soak", "health"].includes(f.kind) && actorsIn([m]).some(a => ids.has(a.id));
  };
  const lines = game.messages.contents.filter(m => m.timestamp >= since && m.timestamp < message.timestamp && m.id !== message.id && !sourceIds.has(m.id) && involved(m))
    .slice(-6).map(m => m.flags?.mta20?.kind === "prose" ? `Narrated: ${plain(m.content)}` : cardText(m));
  const c = game.combat;
  const inCombat = c?.started && c.combatants.some(cb => ids.has(cb.actorId));
  return { lines, combat: inCombat ? `A fight is in progress (round ${c.round}) between: ${c.combatants.map(cb => cb.name).join(", ")}.` : "" };
}

/** The narration's source cards, the characters in them, and the rest of the visible figures on the scene. */
function gather(message) {
  const of = message.getFlag("mta20", "proseFor");
  const src = game.messages.get(of);
  const ex = src ? exchangeOf(src) : of;
  const messages = game.messages.contents.filter(m => m.id === of || m.id === ex || (ex && m.flags?.mta20?.exchange === ex));
  const main = actorsIn(messages);
  const ids = new Set(main.map(a => a.id));
  const others = (canvas?.scene?.tokens?.contents ?? []).filter(t => !t.hidden && t.actor && !ids.has(t.actor.id)).map(t => t.actor)
    .filter((a, i, all) => all.findIndex(b => b.id === a.id) === i).slice(0, 6);
  return { main, others, sourceIds: new Set(messages.map(m => m.id)) };
}

function placeImage(scene) {
  const mood = scene?.getFlag("mta20", "mood")?.src;
  if (mood && !/\.(webm|mp4|m4v|ogv)(\?|$)/i.test(mood)) return { src: mood, map: false };
  // v14 keeps the map on the scene's level; older scenes on the scene itself.
  const level = scene?.levels?.get?.(scene.initialLevel) ?? scene?.levels?.contents?.[0];
  // Scene#background is deprecated in v14: only read it where the scene has no levels.
  const bg = scene?.levels ? level?.background?.src : scene?.background?.src;
  return bg ? { src: bg, map: true } : null;
}

async function plan(message) {
  const prose = plain(message.content);
  const { main, others, sourceIds } = gather(message);
  const so = fightSoFar(message, main, sourceIds);
  const scene = canvas?.scene;
  const refs = [];
  for (const a of main) {
    if (refs.length >= 2) break;
    const src = portraitOf(a);
    if (src) refs.push({ src, label: t("MTA20.NarrateVideo.RefPortrait", { name: a.name }), who: a.name });
  }
  const place = placeImage(scene);
  if (place) refs.push({ src: place.src, label: t(place.map ? "MTA20.NarrateVideo.RefPlaceMap" : "MTA20.NarrateVideo.RefPlaceMood"), place: true, map: place.map });
  const b = scene?.getFlag("mta20", "builder") ?? {};
  const dark = scene?.environment?.darknessLevel ?? 0;
  const cfg = videoConfig();
  const context = [
    `Length: ${cfg.seconds} seconds.`,
    `Scene: ${scene?.navName || scene?.name || "unknown"}${b.prompt ? `. ${b.prompt}` : ""}. Light: ${dark > 0.6 ? "dark" : dark > 0.25 ? "dim" : "lit"}.`,
    `Reference images, in order:\n${refs.map((r, i) => `${i + 1}. ${r.place ? (r.map ? "the place, as a map seen from above" : "the place") : `portrait of ${r.who}`}`).join("\n") || "none"}`,
    so.combat,
    so.lines.length ? `The fight so far (oldest first):\n${so.lines.map(l => `- ${l.slice(0, 400)}`).join("\n")}` : "",
    `Characters in the moment:\n${main.map(a => `- ${describe(a)}`).join("\n") || "- unknown"}`,
    others.length ? `Others present in the scene (background only, if they fit):\n${others.map(a => `- ${describe(a).slice(0, 300)}`).join("\n")}` : ""
  ].filter(Boolean).join("\n\n");
  const res = await generateStructured({ system: [INSTRUCTIONS], name: "video_prompt", schema: SCHEMA, maxTokens: 1500, light: true,
    context, prompt: `Write the video prompt for this passage:\n${prose}` });
  const prompt = String(res.data?.prompt ?? "").trim();
  if (!prompt) throw new AiError(t("MTA20.NarrateVideo.Error.NoPrompt"), { kind: "request" });
  return { prompt, refs, cfg };
}

/* -------------------------------------------- */
/*  Making the video                            */
/* -------------------------------------------- */

async function makeVideo(message) {
  busy.set(message.id, t("MTA20.NarrateVideo.Status.Writing")); rerender(message);
  let p;
  try { p = await plan(message); }
  finally { busy.delete(message.id); rerender(message); }
  const ok = await confirm(p);
  if (!ok) return;
  const images = [];
  for (const r of p.refs) {
    try { images.push({ ...(await referenceImage(r.src)), label: r.place ? (r.map ? "the place, a map seen from above (do not show it)" : "the place") : `${r.who}` }); }
    catch (err) { console.warn("mta20 | video reference", err); }
  }
  const status = s => { busy.set(message.id, s); rerender(message); };
  status(t("MTA20.NarrateVideo.Status.Sending"));
  ui.notifications.info(t("MTA20.NarrateVideo.Making"));
  try {
    const { blob, url } = await generateVideoOrRetry({ prompt: ok.prompt, images, onStatus: status });
    status(t("MTA20.NarrateVideo.Status.Saving"));
    const slug = (message.speaker?.alias || "narration").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 24);
    const name = `${slug.replace(/-/g, "") ? slug : "narration"}-${Date.now().toString(36)}.mp4`;
    const src = blob ? await storeImage(blob, DIR, name) : url;
    if (!blob) ui.notifications.warn(t("MTA20.NarrateVideo.TemporaryLink"), { permanent: true });
    busy.delete(message.id);
    await message.setFlag("mta20", "video", { src, prompt: ok.prompt, made: Date.now() });
    ui.notifications.info(t("MTA20.NarrateVideo.Ready"));
  } finally {
    busy.delete(message.id); rerender(message);
  }
}

/** Show the prompt, the reference pictures and the price; the Storyteller can edit the prompt. */
async function confirm({ prompt, refs, cfg }) {
  const { DialogV2 } = foundry.applications.api;
  const thumbs = refs.map((r, i) => `<figure><img src="${esc(r.src)}" alt=""/><figcaption>${i + 1}. ${esc(r.label)}</figcaption></figure>`).join("");
  return DialogV2.wait({
    window: { title: "MTA20.NarrateVideo.GenerateVideo", icon: "fa-solid fa-film" }, classes: ["mta20", "mta-dialog", "mta-video-confirm"],
    position: { width: 640 },
    content: `<p class="mta-hint">${t("MTA20.NarrateVideo.Confirm.Intro", { name: esc(cfg.def?.short ?? t("MTA20.NarrateVideo.Confirm.ModelFallback")), model: esc(cfg.model), seconds: cfg.seconds, resolution: esc(cfg.resolution), cost: videoCost(cfg).toFixed(2) })}</p>
      ${thumbs ? `<div class="mta-video-refs">${thumbs}</div>` : `<p class="mta-hint">${t("MTA20.NarrateVideo.Confirm.NoPictures")}</p>`}
      <label class="mta-video-prompt">${t("MTA20.NarrateVideo.Confirm.PromptLabel")}<textarea name="prompt" rows="9">${esc(prompt)}</textarea></label>`,
    buttons: [
      { action: "make", label: "MTA20.Common.Generate", icon: "fa-solid fa-film", default: true, callback: (ev, btn) => ({ prompt: btn.form.elements.prompt.value.trim() || prompt }) },
      { action: "cancel", label: "MTA20.Common.Cancel", icon: "fa-solid fa-xmark", callback: () => false }
    ],
    rejectClose: false
  });
}

/* -------------------------------------------- */
/*  Playing it on the table                      */
/* -------------------------------------------- */

export function shareVideo(src) {
  game.socket.emit(SOCKET, { action: "video-play", src });
  playOnTable(src);
}

/** The clip over the map, with sound; it closes itself at the end, or on a click or a key. */
export function playOnTable(src) {
  document.getElementById("mta-video-overlay")?.remove();
  const el = document.createElement("div");
  el.id = "mta-video-overlay"; el.className = "mta20";
  el.innerHTML = `<video src="${esc(src)}" autoplay playsinline></video><div class="mta-mood-hint">${t("MTA20.NarrateVideo.ClickToClose")}</div>`;
  const v = el.querySelector("video");
  try { v.volume = Math.min(1, Math.max(0, game.settings.get("core", "globalInterfaceVolume") ?? 0.8)); } catch { v.volume = 0.8; }
  const close = () => { el.remove(); document.removeEventListener("keydown", onKey, true); };
  const onKey = ev => { if (ev.key === "Escape" || ev.key === " ") close(); };
  v.addEventListener("ended", () => setTimeout(close, 800));
  v.play?.().catch(() => { v.muted = true; v.play().catch(() => {}); });   // browsers may refuse sound before a click
  el.addEventListener("click", close);
  document.addEventListener("keydown", onKey, true);
  document.body.append(el);
}
