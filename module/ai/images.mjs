/**
 * xAI (Grok) image generation, shared by the Scene Builder and character portraits.
 * Uses the address and key from the AI Assistant settings; the provider must be xAI.
 */
import { aiConfig, AiError } from "./providers.mjs";
import { addImageUsage } from "./session-usage.mjs";

export const DEFAULT_IMAGE_MODEL = "grok-imagine-image";

/** True when images can be painted: xAI chosen and a key entered. */
export function imagesReady() {
  const cfg = aiConfig();
  return cfg.provider === "grok" && !!cfg.apiKey;
}

/** The image model to use: the one last picked in the Scene Builder, else the default. */
export function imageModel() {
  return game.settings.get("mta20", "aiImageModel") || DEFAULT_IMAGE_MODEL;
}

/** xAI REST helper: the address and key from the AI Assistant settings. */
export async function xai(path, { method = "GET", body = null, signal = null } = {}) {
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
export async function imageModels() {
  try {
    const d = await xai("/image-generation-models");
    if (d?.models?.length) return d.models.map(m => ({ id: m.id, label: m.id + (m.aliases?.length ? ` (also ${m.aliases.join(", ")})` : ""), price: m.image_price ?? null }));
  } catch (err) { if (err.kind === "auth" || err.kind === "network") throw err; }
  const all = await xai("/models");
  return (all?.data ?? []).filter(m => /image|imagine/i.test(m.id) && !/video/i.test(m.id)).map(m => ({ id: m.id, label: m.id, price: null }));
}

/**
 * Generate n images in the given frame ("16:9" for maps, "1:1" for portraits). If the API refuses that option,
 * asks again without it.
 * @returns {Promise<{images: {src, revised}[], cost: number|null}>}
 */
export async function generateImages({ model = imageModel(), prompt, n = 1, aspect = "16:9", signal = null }) {
  const base = { model, prompt, n, response_format: "b64_json" };
  let data;
  try { data = await xai("/images/generations", { method: "POST", body: aspect ? { ...base, aspect_ratio: aspect } : base, signal }); }
  catch (err) {
    if (!aspect || err.kind !== "request" || err.status !== 400 || !/aspect|ratio|unknown|unrecognized|invalid/i.test(err.message)) throw err;
    data = await xai("/images/generations", { method: "POST", body: base, signal });
  }
  const images = (data?.data ?? []).map(d => ({
    src: d.b64_json ? `data:${d.mime_type ?? "image/jpeg"};base64,${d.b64_json}` : d.url,
    revised: d.revised_prompt ?? ""
  })).filter(i => i.src);
  const ticks = Number(data?.usage?.cost_in_usd_ticks ?? data?.usage?.costInUsdTicks);
  const cost = Number.isFinite(ticks) && ticks > 0 ? ticks / 1e10 : null;
  addImageUsage(images.length, cost);
  return { images, cost };
}

/**
 * Shrink a picture to WebP: a centred square of `square` pixels, or at most `maxSide` pixels on its long side.
 * @returns {Promise<Blob>}
 */
export async function shrinkImage(src, { square = 0, maxSide = 1280, quality = 0.88 } = {}) {
  const img = await new Promise((resolve, reject) => {
    const i = new Image(); i.crossOrigin = "anonymous";
    i.onload = () => resolve(i); i.onerror = () => reject(new Error("Could not load the picture."));
    i.src = src;
  });
  const W = img.naturalWidth, H = img.naturalHeight;
  const c = document.createElement("canvas");
  if (square) {
    const side = Math.min(W, H);
    c.width = c.height = square;
    c.getContext("2d").drawImage(img, (W - side) / 2, (H - side) / 2, side, side, 0, 0, square, square);
  } else {
    const k = Math.min(1, maxSide / Math.max(W, H));
    c.width = Math.round(W * k); c.height = Math.round(H * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  }
  return new Promise(resolve => c.toBlob(resolve, "image/webp", quality));
}

/** A file name from a label: "Harbour Thing" → "harbour-thing-<time>.webp". */
export const imageFileName = label => `${String(label).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "picture"}-${Date.now().toString(36)}.webp`;

/** True when this user may save files to the Data folder. */
export const canUpload = () => game.user.isGM || game.user.can("FILES_UPLOAD");

/** Save a picture in Data/<dir> (made if missing) and return its path. */
export async function storeImage(blob, dir, name) {
  const FP = foundry.applications.apps.FilePicker.implementation;
  try { await FP.browse("data", dir); } catch { await FP.createDirectory("data", dir); }
  const res = await FP.upload("data", dir, new File([blob], name, { type: blob.type }), {}, { notify: false });
  return res?.path ?? `${dir}/${name}`;
}
