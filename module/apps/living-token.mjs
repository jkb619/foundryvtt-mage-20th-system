/**
 * Animated tokens: a character's living portrait loop plays inside their token's round frame, on every player's
 * screen. Turned on per character (flags.mta20.livePortrait.token) with "Animate the token too" beside Bring to life.
 *  - The token picture itself is not changed: the clip is drawn over the picture, inside the frame's inner circle,
 *    so the ring stays visible, and turning it off shows the still framed picture again.
 *  - One video per clip is shared by every token that uses it, muted and looping.
 *  - Each player can turn animated tokens off (System Settings → "Animated tokens"); anyone whose system asks for
 *    reduced motion sees the still picture.
 */
import { livePortrait } from "./living-portrait.mjs";

const INNER = 0.405;   // the framed token's inner circle, as a fraction of its width (documents/token-rings.mjs)
const videos = new Map();   // clip → { video, texture, users }
const framed = path => /-token-[a-z0-9]+\.webp$/i.test(path ?? "");

export function registerLivingTokens() {
  game.settings.register("mta20", "livingTokens", {
    name: "Animated tokens", hint: "Play characters' living portraits inside their tokens on the map, where the Storyteller has turned it on. Turn off to see still tokens (this computer only; also helps slower computers).",
    scope: "client", config: true, type: Boolean, default: true, onChange: () => refreshAll()
  });
  Hooks.on("refreshToken", token => sync(token));
  Hooks.on("destroyToken", token => drop(token));
  Hooks.on("updateActor", (actor, changes) => { if (foundry.utils.hasProperty(changes, "flags.mta20.livePortrait") || foundry.utils.hasProperty(changes, "flags.mta20.-=livePortrait")) refreshAll(); });
  Hooks.on("canvasTearDown", () => { for (const t of canvas.tokens?.placeables ?? []) drop(t); });
}

/** Turn the animated token on or off for a character (owner or Storyteller). */
export async function setAnimatedToken(actor, on) {
  const f = actor.getFlag("mta20", "livePortrait");
  if (!f?.src) return ui.notifications.warn(`${actor.name} has no living portrait yet: bring the portrait to life first.`);
  await actor.setFlag("mta20", "livePortrait", { ...f, token: !!on });
}
export const tokenAnimated = actor => !!actor?.getFlag?.("mta20", "livePortrait")?.token && !!livePortrait(actor);

const motionOk = () => { try { return game.settings.get("mta20", "livingTokens") && !window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches; } catch { return false; } };
function refreshAll() { for (const t of canvas?.tokens?.placeables ?? []) t.renderFlags?.set({ refresh: true }) ?? sync(t); }

const FADE = 0.8;   // seconds of cross-fade where the loop restarts

/**
 * The shared picture for a clip: two copies of the video, drawn together onto one small canvas that the tokens show.
 * Shortly before the playing copy ends, the other starts from the beginning and fades in over it, so the loop never
 * jumps. The first copy starts at a random point, so different characters' tokens don't all restart at once.
 * (The videos are drawn by hand: PIXI's own video handling misbehaves with a second, paused copy.)
 */
function clip(src) {
  let c = videos.get(src);
  if (!c) {
    const mk = () => {
      const video = document.createElement("video");
      Object.assign(video, { src, muted: true, loop: false, playsInline: true, autoplay: false, crossOrigin: "anonymous", preload: "auto" });
      return video;
    };
    const copies = [mk(), mk()];
    const canvasEl = document.createElement("canvas");
    canvasEl.width = 9; canvasEl.height = 16;
    const g = canvasEl.getContext("2d");
    const texture = PIXI.Texture.from(canvasEl);
    c = { copies, canvasEl, texture, cur: 0, users: 0, live: true, sized: false };
    copies[0].addEventListener("loadedmetadata", () => {
      canvasEl.width = copies[0].videoWidth || 9; canvasEl.height = copies[0].videoHeight || 16;
      texture.baseTexture.setRealSize(canvasEl.width, canvasEl.height); c.sized = true;
      if (copies[0].duration > FADE * 3) copies[0].currentTime = Math.random() * (copies[0].duration - FADE * 2);
      for (const t of canvas?.tokens?.placeables ?? []) if (t._mtaLive?.src === src) t.renderFlags?.set({ refresh: true });
    }, { once: true });
    copies[0].play?.().catch(() => {});
    let fading = null, last = 0;
    const tick = now => {
      if (!c.live) return;
      requestAnimationFrame(tick);
      if (now - last < 1000 / 24) return;   // 24 frames a second is plenty for a portrait
      last = now;
      const cur = copies[c.cur], next = copies[1 - c.cur];
      if (!fading && cur.duration && cur.currentTime >= cur.duration - FADE) {
        next.currentTime = 0; next.play?.().catch(() => {});
        fading = now;
      }
      const mix = fading ? Math.min(1, (now - fading) / (FADE * 1000)) : 0;
      if (cur.readyState >= 2) { g.globalAlpha = 1; g.drawImage(cur, 0, 0, canvasEl.width, canvasEl.height); }
      if (mix > 0 && next.readyState >= 2) { g.globalAlpha = mix; g.drawImage(next, 0, 0, canvasEl.width, canvasEl.height); }
      texture.baseTexture.update();
      if (mix >= 1) { cur.pause(); c.cur = 1 - c.cur; fading = null; }
    };
    requestAnimationFrame(tick);
    videos.set(src, c);
  }
  return c;
}
function release(src) {
  const c = videos.get(src); if (!c) return;
  if (--c.users > 0) return;
  videos.delete(src);
  c.live = false;
  for (const video of c.copies) { video.pause(); video.removeAttribute("src"); video.load(); }
  c.texture.destroy(true);
}

function drop(token) {
  const o = token._mtaLive; if (!o) return;
  o.container.destroy({ children: true });
  release(o.src);
  token._mtaLive = null;
}

/** Add, move or remove the clip on one token. */
function sync(token) {
  const actor = token.actor;
  const src = motionOk() && tokenAnimated(actor) ? livePortrait(actor) : null;
  if (!src || token.document.hidden && !game.user.isGM) { drop(token); return; }
  let o = token._mtaLive;
  if (o && o.src !== src) { drop(token); o = null; }
  if (!o) {
    const c = clip(src); c.users++;
    const container = new PIXI.Container(); container.eventMode = "none";
    const sprite = new PIXI.Sprite(c.texture);
    const mask = new PIXI.Graphics();
    container.addChild(sprite, mask); sprite.mask = mask;
    o = token._mtaLive = { src, container, sprite, mask, texture: c.texture };
  }
  // Above the token's own low layers (which would cover it), below its bars, effects and name.
  const above = [token.bars, token.effects, token.nameplate, token.tooltip].filter(x => x?.parent === token).map(x => token.getChildIndex(x));
  const at = above.length ? Math.min(...above) : token.children.length;
  if (o.container.parent !== token) token.addChildAt(o.container, Math.min(at, token.children.length));
  else if (token.getChildIndex(o.container) !== Math.max(0, at - 1) && token.getChildIndex(o.container) > at) token.setChildIndex(o.container, at);
  // Inside the frame's inner circle (or the whole token for an unframed picture), centred, cropped to a square.
  const w = token.w, h = token.h, d = Math.min(w, h) * (framed(token.document.texture.src) ? INNER * 2 : 1) * Math.abs(token.document.texture.scaleX || 1);
  const vw = o.texture.width || 9, vh = o.texture.height || 16;
  const k = d / Math.min(vw, vh) * 1.04;
  o.sprite.width = vw * k; o.sprite.height = vh * k;
  // A portrait clip is taller than wide: keep the face (upper middle) in the circle.
  o.sprite.x = w / 2 - o.sprite.width / 2;
  o.sprite.y = h / 2 - d / 2 - Math.max(0, (o.sprite.height - d) * 0.3);
  o.mask.clear(); o.mask.beginFill(0xffffff); o.mask.drawCircle(w / 2, h / 2, d / 2 - 1); o.mask.endFill();
  o.container.alpha = token.mesh?.alpha ?? 1;
  o.container.visible = token.mesh?.visible !== false && token.visible;
  if (!o.texture.valid) o.texture.baseTexture.once?.("loaded", () => token.renderFlags?.set({ refresh: true }));
}
