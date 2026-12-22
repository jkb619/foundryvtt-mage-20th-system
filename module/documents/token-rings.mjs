/**
 * Round framed tokens: a character's picture is cut into a circle and given a metallic border coloured by kind
 * (violet mages, silver Sleepers, blood-red creatures, teal spirits), saved as its own transparent token picture.
 * The square picture stays the sheet portrait. The frame is drawn into the picture rather than using Foundry's
 * dynamic token ring, so it looks the same everywhere.
 */
import { canUpload, storeImage, imageFileName } from "../ai/images.mjs";

const DIR = "mta20-portraits";
const SIZE = 512;
export const FRAME_COLORS = { mage: "#9b6ad6", mortal: "#c3c6d4", creature: "#b3303f", spirit: "#3fb0bd" };

export function registerTokenRingSettings() {
  game.settings.register("mta20", "tokenRings", {
    name: "Round framed tokens",
    hint: "Character and NPC pictures become round tokens with a border coloured by kind (violet mages, silver Sleepers, red creatures, teal spirits). The square picture stays on the sheet. Applies to new portraits, and once to existing actors with a picture (not the default icons).",
    scope: "world", config: true, type: Boolean, default: true
  });
  game.settings.register("mta20", "tokenFramesApplied", { scope: "world", config: false, type: Boolean, default: false });
  // A new picture chosen by hand (file picker, drag and drop) gets its framed token too, unless the token already
  // shows a picture of its own that someone chose on purpose. Done once, by the user who changed the picture.
  Hooks.on("preUpdateActor", (actor, changes, options) => { if ("img" in changes) options.mtaOldImg = actor.img; });
  Hooks.on("updateActor", (actor, changes, options, userId) => {
    if (userId !== game.user.id || !("img" in changes)) return;
    try { if (!game.settings.get("mta20", "tokenRings")) return; } catch { return; }
    if (!FRAME_COLORS[actor.type] || !framable(actor.img)) return;
    const tok = actor.prototypeToken.texture.src;
    const old = options.mtaOldImg;
    const ours = !tok || isFramed(tok) || tok === old || tok === actor.img || /mystery-man|icons\/svg\//i.test(tok);
    if (ours) frameActor(actor).catch(err => console.warn(`mta20 | token frame for ${actor.name}`, err));
  });
}

const mix = (hex, to, k) => {
  const c = foundry.utils.Color.from(hex), t = foundry.utils.Color.from(to);
  return foundry.utils.Color.fromRGB([0, 1, 2].map(i => c.rgb[i] * (1 - k) + t.rgb[i] * k)).css;
};

/** Draw the framed token: the picture in a circle, a bevelled ring with four studs, a soft glow. Returns a WebP blob. */
export async function frameImage(src, type = "mortal") {
  const img = await new Promise((resolve, reject) => {
    const i = new Image(); i.crossOrigin = "anonymous";
    i.onload = () => resolve(i); i.onerror = () => reject(new Error("Could not load the picture."));
    i.src = src;
  });
  const S = SIZE, c = S / 2, ro = S * 0.47, ri = S * 0.405;
  const base = FRAME_COLORS[type] ?? FRAME_COLORS.mortal;
  const cv = document.createElement("canvas"); cv.width = cv.height = S;
  const g = cv.getContext("2d");

  // The picture, cut to a circle (slightly zoomed so the face fills it).
  const W = img.naturalWidth, H = img.naturalHeight, side = Math.min(W, H) / 1.06;
  g.save();
  g.beginPath(); g.arc(c, c, ri + 2, 0, Math.PI * 2); g.clip();
  g.fillStyle = "#111"; g.fillRect(0, 0, S, S);
  g.drawImage(img, (W - side) / 2, Math.max(0, (H - side) / 2 - side * 0.03), side, side, c - ri - 2, c - ri - 2, (ri + 2) * 2, (ri + 2) * 2);
  // Inner shadow, for depth under the ring.
  const shade = g.createRadialGradient(c, c, ri * 0.7, c, c, ri + 2);
  shade.addColorStop(0, "rgba(0,0,0,0)"); shade.addColorStop(1, "rgba(0,0,0,0.55)");
  g.fillStyle = shade; g.fillRect(0, 0, S, S);
  g.restore();

  // The ring: a glow, then a bevelled band from a light top-left to a dark bottom-right.
  const band = new Path2D(); band.arc(c, c, ro, 0, Math.PI * 2); band.arc(c, c, ri, 0, Math.PI * 2, true);
  g.save();
  g.shadowColor = base; g.shadowBlur = S * 0.035;
  const grad = g.createLinearGradient(c - ro, c - ro, c + ro, c + ro);
  grad.addColorStop(0, mix(base, "#ffffff", 0.6)); grad.addColorStop(0.45, base); grad.addColorStop(1, mix(base, "#000000", 0.6));
  g.fillStyle = grad; g.fill(band, "evenodd");
  g.restore();
  // A darker groove in the middle of the band and fine edges.
  g.lineWidth = S * 0.006;
  g.strokeStyle = mix(base, "#000000", 0.45); g.beginPath(); g.arc(c, c, (ro + ri) / 2, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = "rgba(0,0,0,0.7)"; g.beginPath(); g.arc(c, c, ri, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = "rgba(255,255,255,0.35)"; g.beginPath(); g.arc(c, c, ro - S * 0.004, 0, Math.PI * 2); g.stroke();
  // Four studs at the compass points.
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2 - Math.PI / 2, x = c + Math.cos(a) * (ro + ri) / 2, y = c + Math.sin(a) * (ro + ri) / 2, s = (ro - ri) * 0.42;
    g.save(); g.translate(x, y); g.rotate(a + Math.PI / 4);
    const sg = g.createLinearGradient(-s, -s, s, s);
    sg.addColorStop(0, "#ffffff"); sg.addColorStop(1, mix(base, "#000000", 0.3));
    g.fillStyle = sg; g.strokeStyle = "rgba(0,0,0,0.6)"; g.lineWidth = S * 0.004;
    g.fillRect(-s / 2, -s / 2, s, s); g.strokeRect(-s / 2, -s / 2, s, s);
    g.restore();
  }
  return new Promise(resolve => cv.toBlob(resolve, "image/webp", 0.9));
}

/** A picture worth framing: a raster image (the default SVG icons are already round). */
const framable = path => !!path && !/\.svg($|\?)/i.test(path) && !/-token-[a-z0-9]+\.webp$/i.test(path);
const isFramed = path => /-token-[a-z0-9]+\.webp$/i.test(path ?? "");

/**
 * Give an actor a framed round token made from a picture (its portrait by default): saved next to the portraits,
 * set on its prototype token and its tokens in scenes. Needs upload rights. Returns the token picture's path.
 */
export async function frameActor(actor, src = actor.img) {
  if (!framable(src) || !canUpload()) return null;
  const url = /^(data:|https?:|blob:|\/)/.test(src) ? src : `/${src}`;
  const blob = await frameImage(url, actor.type);
  const path = await storeImage(blob, DIR, imageFileName(`${actor.name}-token`));
  const tok = { texture: { src: path, fit: "contain" }, ring: { enabled: false } };
  await actor.update({ prototypeToken: tok });
  for (const scene of game.scenes) {
    const ups = scene.tokens.filter(t => t.actorId === actor.id).map(t => ({ _id: t.id, ...tok }));
    if (ups.length) await scene.updateEmbeddedDocuments("Token", ups).catch(() => {});
  }
  return path;
}

/** One-time switch-over (Storyteller): frame every actor that has a picture of its own and no framed token yet. */
export async function applyTokenRings({ force = false } = {}) {
  if (!game.user.isGM || !game.settings.get("mta20", "tokenRings")) return 0;
  if (!force && game.settings.get("mta20", "tokenFramesApplied")) return 0;
  let n = 0;
  for (const a of game.actors) {
    if (!FRAME_COLORS[a.type] || !framable(a.img) || isFramed(a.prototypeToken.texture.src)) continue;
    try { if (await frameActor(a)) n++; } catch (err) { console.warn(`mta20 | token frame for ${a.name}`, err); }
  }
  await game.settings.set("mta20", "tokenFramesApplied", true);
  if (n) { console.log(`mta20 | framed ${n} token${n > 1 ? "s" : ""}`); ui.notifications.info(`Made round framed tokens for ${n} actor${n > 1 ? "s" : ""}.`); }
  return n;
}
