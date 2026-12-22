/**
 * Living portraits: a character's portrait turned into a short, quiet loop (breathing, a blink, hair and light
 * stirring) by the Video provider, starting from the portrait itself so the face stays the same.
 *  - "Bring to life" on the sheet's portrait (owner or Storyteller, with a Video provider): confirm the price, the
 *    clip (4 seconds, low resolution: it is shown small) is saved in Data/mta20-portraits and recorded on the actor
 *    (flags.mta20.livePortrait). The portrait picture is kept; the loop plays over it.
 *  - Shown on the character sheet and in the Talk window. Clicking the portrait still changes the picture.
 *  - Each player can turn living portraits off (System Settings); anyone whose system asks for reduced motion sees
 *    the still picture.
 */
import { videoReady, videoConfig, videoCost, generateVideoOrRetry, referenceImage } from "../ai/video.mjs";
import { storeImage, canUpload } from "../ai/images.mjs";

const DIR = "mta20-portraits";
const SECONDS = 6;
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const lowRes = () => videoConfig().provider === "grok" ? "480p" : "360p";
const busy = new Set();

const PROMPT = `Bring this portrait to life as a seamless loop. The same person (or creature) in exactly the same pose, framing and lighting, with natural, unhurried motion: slow breathing, one natural blink, a glance to one side and back, a slight turn of the head and back, hair and clothing stirring, the light flickering softly. The camera does not move. No talking, no gestures, no new objects or people, no text. Every movement returns to where it started: in the last second the figure settles back into exactly the starting pose and expression, so the last frame matches the first and the clip loops without a jump.`;

export function registerLivingPortraits() {
  game.settings.register("mta20", "livingPortraits", {
    name: "Living portraits", hint: "Play characters' living portraits (short moving loops) on sheets and in the Talk window. Turn off to see the still pictures (this computer only).",
    scope: "client", config: true, type: Boolean, default: true, onChange: () => Object.values(ui.windows ?? {}).forEach(w => w.render?.())
  });
}

export const livePortrait = actor => actor?.getFlag?.("mta20", "livePortrait")?.src || null;
const showMotion = () => { try { return game.settings.get("mta20", "livingPortraits") && !window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches; } catch { return true; } };
const DEFAULT_IMG = /mystery-man|icons\/svg\/|\.svg(\?|$)/i;

/**
 * Put the loop over a portrait <img> (same size and shape), and, for the owner or Storyteller, a small button to make
 * or remake it. `img` keeps working (clicking it still changes the picture).
 */
export function mountLivingPortrait(actor, img, { button = true } = {}) {
  if (!img || !actor) return;
  const holder = img.parentElement;
  holder.querySelector(".mta-live-portrait")?.remove();
  for (const e of holder.querySelectorAll(".mta-live-btn, .mta-live-tok")) e.remove();
  holder.classList.add("mta-live-holder");
  const src = livePortrait(actor);
  if (src && showMotion()) crossfadeLoop(img, src);
  const may = actor.isOwner && videoReady() && canUpload();
  if (!button || !actor.isOwner) return;
  // Animating the token only uses the loop already made, so it needs no Video key.
  if (!may) { tokenButton(actor, holder, src); return; }
  const b = document.createElement("a");
  b.className = "mta-live-btn mta-ai mta-ai-icon";
  const working = busy.has(actor.id);
  b.innerHTML = working ? `<i class="fa-solid fa-spinner fa-spin"></i>` : `<i class="fa-solid fa-wand-magic-sparkles"></i>`;
  b.dataset.tooltip = working ? "Bringing the portrait to life…" : src ? "Living portrait: make a new one, or remove it" : "Bring this portrait to life (a short moving loop)";
  b.addEventListener("click", ev => { ev.preventDefault(); ev.stopPropagation(); if (!working) bringToLife(actor).catch(err => ui.notifications.error(`Living portrait failed: ${err.message}`)); });
  holder.append(b);
  // Beside it, once there is a loop: play it in the token on the map too.
  if (!working) tokenButton(actor, holder, src);
}

/** "Animate the token too": an on/off button beside Bring to life, once the character has a loop. */
function tokenButton(actor, holder, src) {
  if (src) {
    const t = document.createElement("a");
    const on = !!actor.getFlag("mta20", "livePortrait")?.token;
    t.className = `mta-live-tok ${on ? "on" : ""}`;
    t.innerHTML = `<i class="fa-solid fa-chess-pawn"></i>`;
    t.dataset.tooltip = on ? "Animated token: on (click to show the still token)" : "Animate the token too: play this loop in the token on the map";
    t.addEventListener("click", async ev => { ev.preventDefault(); ev.stopPropagation(); const { setAnimatedToken } = await import("./living-token.mjs"); await setAnimatedToken(actor, !on); rerender(actor); });
    holder.append(t);
  }
}

/**
 * Two copies of the clip, stacked: shortly before one ends, the other starts from the beginning and fades in, so the
 * loop never jumps even when the clip's last frame differs from its first. Each loop starts at a random point, so
 * several portraits on screen don't all restart at the same moment. Used by sheets, the Talk window and webcam frames.
 */
export function crossfadeLoop(img, src, fade = 0.8, extraClass = "mta-live-portrait") {
  const doc = img.ownerDocument ?? document;
  const raf = doc.defaultView?.requestAnimationFrame?.bind(doc.defaultView) ?? requestAnimationFrame;
  const mk = () => {
    const v = doc.createElement("video");
    v.className = `${img.className} ${extraClass}`;
    Object.assign(v, { src, muted: true, playsInline: true, preload: "auto" });
    v.setAttribute("aria-hidden", "true");
    v.style.transition = `opacity ${fade}s linear`;
    return v;
  };
  const a = mk(), b = mk();
  b.style.opacity = "0";
  img.after(a, b);
  let cur = a, next = b, handing = false;
  const watch = () => {
    if (!cur.isConnected) { cur.pause(); next.pause(); return; }
    if (!handing && cur.duration && cur.currentTime >= cur.duration - fade) {
      handing = true;
      next.currentTime = 0; next.play?.().catch(() => {});
      next.style.opacity = "1"; cur.style.opacity = "0";
      const done = cur; setTimeout(() => { done.pause(); [cur, next] = [next, done]; handing = false; }, fade * 1000);
    }
    raf(watch);
  };
  a.addEventListener("loadedmetadata", () => { if (a.duration > fade * 3) a.currentTime = Math.random() * (a.duration - fade * 2); }, { once: true });
  a.play?.().catch(() => {});
  raf(watch);
}

const rerender = actor => { actor.sheet?.rendered && actor.sheet.render(); for (const a of foundry.applications.instances.values()) if (a.actor === actor && a.rendered) a.render(); };

export async function bringToLife(actor) {
  if (!actor.img || DEFAULT_IMG.test(actor.img)) throw new Error(`${actor.name} has no portrait picture to bring to life yet.`);
  if (!videoReady()) throw new Error("Living portraits need a Video provider and key: Game Settings → Configure AI Assistant → Video.");
  const cfg = videoConfig(), res = lowRes();
  const cost = videoCost(cfg, { seconds: SECONDS, resolution: res });
  const has = !!livePortrait(actor);
  let animate = false;
  const { DialogV2 } = foundry.applications.api;
  const choice = await DialogV2.wait({
    window: { title: `Living portrait: ${actor.name}`, icon: "fa-solid fa-wand-magic-sparkles" }, classes: ["mta20", "mta-dialog", "mta-live-confirm"], rejectClose: false,
    content: `<div class="mta-live-preview"><img src="${esc(actor.img)}" alt=""/></div>
      <p>${esc(cfg.def?.short ?? "The video model")} makes a ${SECONDS}-second loop from this portrait: breathing, a blink, hair and light stirring. The face and framing stay the same.</p>
      <p class="mta-hint">Estimated cost <b>$${cost.toFixed(2)}</b> (${res}). It takes about a minute.</p>
      <label class="mta-check"><input type="checkbox" name="token" ${actor.getFlag("mta20", "livePortrait")?.token || !has ? "checked" : ""}/> Animate the token too (the loop plays in the token on the map)</label>`,
    buttons: [{ action: "make", label: has ? "Make a new one" : "Bring to life", icon: "fa-solid fa-wand-magic-sparkles", default: true, callback: (ev, btn) => { animate = !!btn.form.elements.token?.checked; return "make"; } },
      ...(has ? [{ action: "remove", label: "Remove it", icon: "fa-solid fa-trash" }] : []),
      { action: "cancel", label: "Cancel", icon: "fa-solid fa-xmark" }]
  });
  if (choice === "remove") { await actor.unsetFlag("mta20", "livePortrait"); return; }
  if (choice !== "make") return;
  busy.add(actor.id); rerender(actor);
  ui.notifications.info(`Bringing ${actor.name}'s portrait to life… about a minute.`);
  try {
    const start = await referenceImage(actor.img, 768);
    const { blob, url } = await generateVideoOrRetry({ prompt: PROMPT, startImage: start, seconds: SECONDS, resolution: res, aspect: "9:16" });
    const slug = actor.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "portrait";
    const src = blob ? await storeImage(blob, DIR, `${slug}-live-${Date.now().toString(36)}.mp4`) : url;
    await actor.setFlag("mta20", "livePortrait", { src, made: Date.now(), token: animate });
    ui.notifications.info(`${actor.name}'s portrait is alive.`);
  } finally { busy.delete(actor.id); rerender(actor); }
}
