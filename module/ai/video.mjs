/**
 * Video generation for narration cards. Only Google's Gemini Omni models are supported (Veo was retired from the
 * Gemini API in 2026). Omni is called through the Interactions endpoint:
 *   POST {url}/interactions  { model, input: [image items..., text item], response_format: { type: "video", ... } }
 * Reference images (portraits, the place) go in as inline base64 items; the prompt says in words how each is used.
 * The request is tried in background mode first (status polled with GET /interactions/{id}); if the model refuses
 * background mode, it is sent again and waited for.
 * The key is the Video key, or a Gemini key from the Text or Pictures settings.
 */
import { aiConfig, AiError } from "./providers.mjs";
import { imageConfig } from "./images.mjs";
import { addVideoUsage } from "./session-usage.mjs";

export const VIDEO_PROVIDERS = {
  gemini: { label: "Google (Gemini Omni)", url: "https://generativelanguage.googleapis.com/v1beta", model: "gemini-omni-1.2-flash" }
};
/** Published Omni prices in dollars per second of output (Dec 2026); used for the estimate and the cost panel. */
export const VIDEO_RATES = { "360p": 0.023, "720p": 0.07, "1080p": 0.104 };
export const VIDEO_RESOLUTIONS = { "360p": "360p (cheapest, ~$0.02/s)", "720p": "720p (~$0.07/s)", "1080p": "1080p (~$0.10/s)" };
export const VIDEO_LENGTHS = { 4: "4 seconds", 6: "6 seconds", 8: "8 seconds", 10: "10 seconds" };
const S = k => { try { return game.settings.get("mta20", k); } catch { return ""; } };

export function registerVideoSettings() {
  const reg = (k, o) => game.settings.register("mta20", k, { config: false, scope: "client", ...o });
  reg("aiVideoProvider", { type: String, default: "" });
  reg("aiVideoKey", { type: String, default: "" });
  reg("aiVideoModel", { type: String, default: "" });
  reg("aiVideoResolution", { type: String, default: "720p" });
  reg("aiVideoSeconds", { type: Number, default: 8 });
}

/** The Video settings: provider, key (falls back to a Gemini key from Text or Pictures), address, model, size. */
export function videoConfig() {
  const provider = S("aiVideoProvider");
  const def = VIDEO_PROVIDERS[provider] ?? null;
  const text = aiConfig(), pics = imageConfig();
  const apiKey = S("aiVideoKey") || (provider === "gemini" ? (text.provider === "gemini" && text.apiKey) || (pics.provider === "gemini" && pics.apiKey) || "" : "");
  const resolution = VIDEO_RATES[S("aiVideoResolution")] ? S("aiVideoResolution") : "720p";
  const seconds = Math.max(3, Math.min(15, Number(S("aiVideoSeconds")) || 8));
  return { provider, def, apiKey, url: (def?.url ?? "").replace(/\/+$/, ""), model: S("aiVideoModel") || def?.model || "", resolution, seconds };
}

/** True when videos can be made: a video provider chosen and a key for it. */
export function videoReady() { const c = videoConfig(); return !!(c.def && c.apiKey); }

/** Estimated price of one video, in dollars. */
export function videoCost(cfg = videoConfig()) { return (VIDEO_RATES[cfg.resolution] ?? VIDEO_RATES["720p"]) * cfg.seconds; }

async function call(cfg, path, { method = "GET", body = null, signal = null, raw = false } = {}) {
  const url = /^https?:/.test(path) ? path : `${cfg.url}${path}`;
  const full = `${url}${url.includes("?") ? "&" : "?"}key=${encodeURIComponent(cfg.apiKey)}`;
  let res;
  try {
    res = await fetch(full, { method, signal, headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  } catch (err) {
    if (signal?.aborted) throw new AiError("Cancelled.", { kind: "cancelled" });
    throw new AiError("Could not reach Google (network, or the browser blocked it).", { kind: "network" });
  }
  if (raw && res.ok) return res;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const m = data?.error?.message ?? data?.error ?? res.statusText;
    if (res.status === 401 || res.status === 403) throw new AiError(`Google rejected the video key (${res.status}).`, { kind: "auth" });
    if (res.status === 429) {
      // Google uses 429 both for "too fast" and for "no quota" (a key whose project has no billing: Omni has no free tier).
      const quota = /quota|billing|limit: ?0|RESOURCE_EXHAUSTED/i.test(JSON.stringify(data));
      throw new AiError(quota
        ? `Google says this key has no video quota (429). Gemini Omni has no free tier: turn on billing for the key's project in Google AI Studio. Google's message: ${typeof m === "string" ? m : JSON.stringify(m)}`
        : `Rate limited by Google (429). Wait a moment and try again. Google's message: ${typeof m === "string" ? m : JSON.stringify(m)}`, { kind: "rate", detail: data });
    }
    const e = new AiError(`Google video error ${res.status}: ${typeof m === "string" ? m : JSON.stringify(m)}`, { kind: "request", detail: data });
    e.status = res.status;
    throw e;
  }
  return data;
}

/** The first video part anywhere in an interaction (steps[].content[], outputs[], output_video...). */
export function findVideo(obj, depth = 0) {
  if (!obj || typeof obj !== "object" || depth > 8) return null;
  const mime = obj.mime_type ?? obj.mimeType ?? "";
  if ((obj.type === "video" || /^video\//.test(mime)) && (obj.data || obj.uri)) return obj;
  for (const v of Array.isArray(obj) ? obj : Object.values(obj)) {
    const hit = findVideo(v, depth + 1);
    if (hit) return hit;
  }
  return null;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
const b64ToBlob = (data, type) => {
  const bin = atob(data); const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
};

/** Turn a video part into a Blob: inline base64, or a Google file URI (waited on until ready, then downloaded). */
async function videoBlob(cfg, part, signal) {
  const type = part.mime_type ?? part.mimeType ?? "video/mp4";
  if (part.data) return b64ToBlob(part.data, type);
  const id = String(part.uri).match(/files\/([^/:?]+)/)?.[1];
  if (id) {
    for (let i = 0; i < 60; i++) {
      const f = await call(cfg, `/files/${id}`, { signal }).catch(() => null);
      if (!f || f.state === "ACTIVE") break;
      if (f.state === "FAILED") throw new AiError("Google could not finish the video file.", { kind: "request" });
      await sleep(3000);
    }
  }
  const src = /^https?:/.test(part.uri) ? part.uri : `${cfg.url}/files/${id}:download?alt=media`;
  const res = await call(cfg, src.includes("alt=media") ? src : `${src}${src.includes("?") ? "&" : "?"}alt=media`, { signal, raw: true });
  return new Blob([await res.blob()], { type });
}

/**
 * Make one video.
 * @param {object} o
 * @param {string} o.prompt                  What happens, how each reference image is used, camera and sound.
 * @param {{data:string, mime:string}[]} o.images  Reference images as base64 (JPEG or PNG), at most 6.
 * @param {(s:string)=>void} [o.onStatus]    Progress messages.
 * @returns {Promise<{blob: Blob, cost: number}>}
 */
export async function generateVideo({ prompt, images = [], onStatus = () => {}, signal = null }) {
  const cfg = videoConfig();
  if (!cfg.def || !cfg.apiKey) throw new AiError("Videos need a provider and key: Game Settings → Configure AI Assistant → Video.", { kind: "config" });
  const input = [...images.slice(0, 6).map(i => ({ type: "image", data: i.data, mime_type: i.mime })), { type: "text", text: prompt }];
  const body = { model: cfg.model, input, response_format: { type: "video", aspect_ratio: "16:9", resolution: cfg.resolution, duration: `${cfg.seconds}s` } };
  const started = Date.now();
  const tick = () => onStatus(`Making the video… ${Math.round((Date.now() - started) / 1000)}s`);
  let result;
  try {
    let it = await call(cfg, "/interactions", { method: "POST", body: { ...body, background: true, store: true }, signal });
    while (it?.status === "in_progress" && it.id) {
      if (Date.now() - started > 15 * 60000) throw new AiError("The video took longer than 15 minutes; giving up.", { kind: "request" });
      tick(); await sleep(5000);
      it = await call(cfg, `/interactions/${encodeURIComponent(it.id)}`, { signal });
    }
    result = it;
  } catch (err) {
    // Some models don't run in the background: ask again and wait for the answer.
    if (err.kind !== "request" || err.status !== 400 || !/background|store/i.test(err.message)) throw err;
    const timer = setInterval(tick, 5000);
    try { result = await call(cfg, "/interactions", { method: "POST", body, signal }); }
    finally { clearInterval(timer); }
  }
  if (result?.status === "failed" || result?.status === "cancelled") {
    const why = (result.errors ?? []).map(e => e.message ?? e.code ?? e).join("; ");
    throw new AiError(`Google could not make the video${why ? `: ${why}` : ""}.`, { kind: "request", detail: result });
  }
  const part = findVideo(result);
  if (!part) throw new AiError("Google returned no video (the prompt or a picture may have been blocked by its safety filters).", { kind: "request", detail: result });
  onStatus("Downloading the video…");
  const blob = await videoBlob(cfg, part, signal);
  const cost = videoCost(cfg);
  addVideoUsage(1, cost);
  return { blob, cost };
}

/** A picture (Foundry path or URL) as base64 JPEG for a reference image, at most `max` pixels on its long side. */
export async function referenceImage(src, max = 768) {
  const img = await new Promise((resolve, reject) => {
    const i = new Image(); i.crossOrigin = "anonymous";
    i.onload = () => resolve(i); i.onerror = () => reject(new Error(`Could not load ${src}`));
    i.src = src;
  });
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#000"; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return { data: c.toDataURL("image/jpeg", 0.88).split(",")[1], mime: "image/jpeg" };
}
