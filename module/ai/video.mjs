/**
 * Video generation for narration cards, with two providers:
 *
 * xAI (Grok Imagine): POST {url}/videos/generations { model, prompt, reference_images: [{url: data URL}], duration,
 * aspect_ratio, resolution } answers { request_id }; GET {url}/videos/{request_id} until status "done" (video.url, a
 * temporary link, plus usage.cost_in_usd_ticks) or "failed". Reference images are named <IMAGE_0>, <IMAGE_1>... in the prompt.
 *
 * Google (Gemini Omni; Veo was retired from the Gemini API in 2026), through the Interactions endpoint:
 *   POST {url}/interactions  { model, input: [image items..., text item], response_format: { type: "video", ... } }
 * Reference images (portraits, the place) go in as inline base64 items; the prompt says in words how each is used.
 * The request is tried in background mode first (status polled with GET /interactions/{id}); if the model refuses
 * background mode, it is sent again and waited for.
 * OpenAI isn't offered: its Videos API (Sora 2) was shut down on 24 September 2026 with no replacement.
 * The key is the Video key, or that company's key from another AI section.
 */
import { sectionOn, assertSection } from "./sections.mjs";
import { aiConfig, AiError, PROVIDERS, creditError } from "./providers.mjs";
import { imageConfig } from "./images.mjs";
import { addUsage, featureFromStack } from "./session-usage.mjs";
import { companyKey, providerUrl } from "./defaults.mjs";
import { eraVisual } from "../era.mjs";
import { tierAllows, assertAiAllowed } from "../tiers.mjs";
import { t } from "../i18n.mjs";

export const VIDEO_PROVIDERS = {
  // sizes: the resolutions each offers, smallest first.
  grok: { get label() { return t("MTA20.Video.Provider.Grok"); }, url: PROVIDERS.grok.url, model: "grok-imagine-video-1.5", short: "Grok Imagine", sizes: ["480p", "720p", "1080p"] },
  gemini: { get label() { return t("MTA20.Video.Provider.Gemini"); }, url: "https://generativelanguage.googleapis.com/v1beta", model: "gemini-omni-1.2-flash", short: "Gemini Omni", sizes: ["360p", "720p", "1080p"] }
};
/** The smallest resolution a video provider offers (for short, cheap clips such as living portraits). */
export const smallestResolution = (provider = videoConfig().provider) => VIDEO_PROVIDERS[provider]?.sizes?.[0] ?? "720p";
/** Published prices in dollars per second of output (Dec 2026), for the estimate; xAI also reports the exact cost. */
const OMNI_RATES = { "360p": 0.023, "720p": 0.07, "1080p": 0.104 };
const GROK_RATES = { "grok-imagine-video-1.5-lite": 0.02, "grok-imagine-video-1.5": 0.08, "grok-imagine-video": 0.05 };
export const VIDEO_RESOLUTION_OPTIONS = {
  grok: { "480p": "480p", "720p": "720p", get "1080p"() { return t("MTA20.Video.Resolution.Grok1080"); } },
  gemini: { get "360p"() { return t("MTA20.Video.Resolution.Gemini360"); }, get "720p"() { return t("MTA20.Video.Resolution.Gemini720"); }, get "1080p"() { return t("MTA20.Video.Resolution.Gemini1080"); } }
};
export const VIDEO_MODEL_HINTS = {
  get grok() { return t("MTA20.Video.ModelHint.Grok"); },
  gemini: "gemini-omni-1.2-flash."
};
const secs = n => t("MTA20.Video.LengthSeconds", { n });
export const VIDEO_LENGTHS = { get 4() { return secs(4); }, get 6() { return secs(6); }, get 8() { return secs(8); }, get 10() { return secs(10); }, get 12() { return secs(12); }, get 15() { return secs(15); } };
const S = k => { try { return game.settings.get("mta20", k); } catch { return ""; } };

export function registerVideoSettings() {
  const reg = (k, o) => game.settings.register("mta20", k, { config: false, scope: "client", ...o });
  reg("aiVideoProvider", { type: String, default: "" });
  reg("aiVideoKey", { type: String, default: "" });
  reg("aiVideoModel", { type: String, default: "" });
  reg("aiVideoResolution", { type: String, default: "720p" });
  reg("aiVideoSeconds", { type: Number, default: 8 });
}

/**
 * The Video settings: provider, key (falls back to a key for the same service from Text or Pictures), address, model, size.
 * @param {string} [only]  Another video service, for a retry: its key comes from Text or Pictures, with its own default model.
 */
export function videoConfig(only = null) {
  const chosen = S("aiVideoProvider");
  const provider = only ?? chosen;
  const own = provider === chosen;
  const def = VIDEO_PROVIDERS[provider] ?? null;
  const text = aiConfig(), pics = imageConfig();
  const apiKey = (own && S("aiVideoKey")) || (def ? (text.provider === provider && text.apiKey) || (pics.provider === provider && pics.apiKey) || companyKey(provider) : "");
  const opts = VIDEO_RESOLUTION_OPTIONS[provider] ?? {};
  const resolution = opts[S("aiVideoResolution")] ? S("aiVideoResolution") : "720p";
  const seconds = Math.max(3, Math.min(15, Number(S("aiVideoSeconds")) || 8));
  // The xAI address follows the text settings' address when those use xAI too.
  const base = provider === "grok" && text.provider === "grok" && text.url ? text.url : providerUrl(provider, def?.url ?? "");
  return { provider, def, apiKey, url: base.replace(/\/+$/, ""), model: (own && S("aiVideoModel")) || def?.model || "", resolution, seconds };
}

/** The other video service this browser has a key for (from the Text or Pictures settings), if any. */
export function otherVideoProvider() {
  const chosen = videoConfig().provider;
  return Object.keys(VIDEO_PROVIDERS).map(p => p !== chosen ? videoConfig(p) : null).find(c => c?.def && c.apiKey) ?? null;
}

/** True when videos can be made: a video provider chosen and a key for it. */
export function videoReady() { if (!tierAllows("ai") || !sectionOn("video")) return false; const c = videoConfig(); return !!(c.def && c.apiKey); }

/** Estimated price of one video, in dollars. */
export function videoCost(cfg = videoConfig(), { seconds = null, resolution = null } = {}) {
  if (seconds || resolution) cfg = { ...cfg, ...(seconds ? { seconds } : {}), ...(resolution ? { resolution } : {}) };
  const rate = cfg.provider === "grok" ? (GROK_RATES[cfg.model] ?? GROK_RATES["grok-imagine-video-1.5"]) : (OMNI_RATES[cfg.resolution] ?? OMNI_RATES["720p"]);
  return rate * cfg.seconds;
}

/**
 * Make a video; if the chosen service fails and this browser has a key for the other one, ask whether to try that
 * one instead (with its price). It never switches by itself. Same arguments and result as generateVideo.
 */
export async function generateVideoOrRetry(args) {
  try { return await generateVideo(args); }
  catch (err) {
    if (err?.name === "AbortError" || err?.kind === "config") throw err;
    const alt = otherVideoProvider();
    if (!alt) throw err;
    const seconds = args.seconds ?? alt.seconds;
    const resolution = /^(360|480)p$/.test(args.resolution ?? "") ? smallestResolution(alt.provider) : (args.resolution ?? alt.resolution);
    const cost = videoCost(alt, { seconds, resolution });
    const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
    const again = await foundry.applications.api.DialogV2.confirm({
      window: { title: "MTA20.Video.Retry.Title", icon: "fa-solid fa-film" }, classes: ["mta20", "mta-dialog"], rejectClose: false,
      content: `<p>${esc(err.message)}</p><p>${t("MTA20.Video.Retry.Body", { name: esc(alt.def.short) })}</p>
        <p class="mta-hint">${t("MTA20.Video.Retry.Cost", { cost: cost.toFixed(2), resolution: esc(resolution) })}</p>`,
      yes: { label: t("MTA20.Video.Retry.TryButton", { name: alt.def.short }), icon: "fa-solid fa-rotate-right" }, no: { label: "MTA20.Common.Cancel", icon: "fa-solid fa-xmark" }
    });
    if (!again) throw err;
    args.onStatus?.(t("MTA20.Video.Retry.Trying", { name: alt.def.short }));
    return generateVideo({ ...args, provider: alt.provider });
  }
}

async function call(cfg, path, { method = "GET", body = null, signal = null, raw = false } = {}) {
  const url = /^https?:/.test(path) ? path : `${cfg.url}${path}`;
  const full = `${url}${url.includes("?") ? "&" : "?"}key=${encodeURIComponent(cfg.apiKey)}`;
  let res;
  try {
    res = await fetch(full, { method, signal, headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  } catch (err) {
    if (signal?.aborted) throw new AiError(t("MTA20.Video.Error.Cancelled"), { kind: "cancelled" });
    throw new AiError(t("MTA20.Video.Error.Network", { name: "Google" }), { kind: "network" });
  }
  if (raw && res.ok) return res;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const m = data?.error?.message ?? data?.error ?? res.statusText;
    { const c = creditError("Google", res.status, data); if (c) throw c; }
    if (res.status === 401 || res.status === 403) throw new AiError(t("MTA20.Video.Error.Auth", { name: "Google", status: res.status }), { kind: "auth" });
    if (res.status === 429) {
      // Google uses 429 both for "too fast" and for "no quota" (a key whose project has no billing: Omni has no free tier).
      const quota = /quota|billing|limit: ?0|RESOURCE_EXHAUSTED/i.test(JSON.stringify(data));
      const message = typeof m === "string" ? m : JSON.stringify(m);
      throw new AiError(quota ? t("MTA20.Video.Error.GoogleNoQuota", { message }) : t("MTA20.Video.Error.GoogleRate", { message }), { kind: "rate", detail: data });
    }
    const e = new AiError(t("MTA20.Video.Error.Http", { name: "Google", status: res.status, message: typeof m === "string" ? m : JSON.stringify(m) }), { kind: "request", detail: data });
    e.status = res.status;
    throw e;
  }
  return data;
}

/** REST helper for xAI (Bearer key). */
async function xcall(cfg, path, { method = "GET", body = null, signal = null } = {}) {
  let res;
  try {
    res = await fetch(`${cfg.url}${path}`, { method, signal, headers: { Authorization: `Bearer ${cfg.apiKey}`, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  } catch (err) {
    if (signal?.aborted) throw new AiError(t("MTA20.Video.Error.Cancelled"), { kind: "cancelled" });
    throw new AiError(t("MTA20.Video.Error.Network", { name: "xAI" }), { kind: "network" });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const m = data?.error?.message ?? data?.error ?? data?.code ?? res.statusText;
    { const c = creditError("xAI", res.status, data); if (c) throw c; }
    if (res.status === 401 || res.status === 403) throw new AiError(t("MTA20.Video.Error.Auth", { name: "xAI", status: res.status }), { kind: "auth" });
    if (res.status === 429) throw new AiError(t("MTA20.Video.Error.XaiRate", { message: typeof m === "string" ? m : JSON.stringify(m) }), { kind: "rate", detail: data });
    const e = new AiError(t("MTA20.Video.Error.Http", { name: "xAI", status: res.status, message: typeof m === "string" ? m : JSON.stringify(m) }), { kind: "request", detail: data });
    e.status = res.status;
    throw e;
  }
  return data;
}

/** xAI: start the job, poll it, download the clip. */
async function grokVideo(cfg, { prompt, images, onStatus, signal, startImage = null }) {
  const refs = startImage ? [] : images.slice(0, 7);
  // The prompt names each reference picture by its token, so the model knows who is who.
  const legend = refs.length ? `Reference images: ${refs.map((r, i) => `<IMAGE_${i}> is ${r.label ?? `reference ${i + 1}`}`).join("; ")}.\n` : "";
  const body = { model: cfg.model, prompt: legend + prompt, duration: cfg.seconds, aspect_ratio: "16:9",
    resolution: refs.length && cfg.resolution === "1080p" ? "720p" : cfg.resolution };
  if (refs.length) body.reference_images = refs.map(r => ({ url: `data:${r.mime};base64,${r.data}` }));
  // Image to video: the clip starts from this picture (its shape sets the frame).
  if (startImage) { body.image = { url: `data:${startImage.mime};base64,${startImage.data}` }; delete body.aspect_ratio; }
  // Keep the clip as an xAI file for a day: its temporary link can't be downloaded by a web page, the Files API can.
  body.storage_options = { filename: `mta20-${Date.now().toString(36)}.mp4`, expires_after: 86400 };
  const started = Date.now();
  let job;
  try { job = await xcall(cfg, "/videos/generations", { method: "POST", body, signal }); }
  catch (err) {
    // Some models (the lite one) take no reference pictures: make it from the words alone.
    if (!refs.length || err.status !== 400 || !/reference_images/i.test(err.message)) throw err;
    onStatus(t("MTA20.Video.Status.NoReferences"));
    ui.notifications?.warn(t("MTA20.Video.Warn.NoReferences", { model: cfg.model }));
    const { reference_images, ...plain } = body;
    job = await xcall(cfg, "/videos/generations", { method: "POST", body: { ...plain, prompt, resolution: cfg.resolution }, signal });
  }
  const id = job?.request_id ?? job?.id;
  if (!id) throw new AiError(t("MTA20.Video.Error.XaiNotStarted"), { kind: "request", detail: job });
  let r;
  for (;;) {
    await sleep(4000);
    r = await xcall(cfg, `/videos/${encodeURIComponent(id)}`, { signal });
    if (r?.status === "done" || r?.video?.url) break;
    if (r?.status === "failed" || r?.status === "expired") {
      throw new AiError(r?.error?.message ? t("MTA20.Video.Error.XaiFailedWhy", { reason: r.error.message }) : t("MTA20.Video.Error.XaiFailed"), { kind: "request", detail: r });
    }
    if (Date.now() - started > 15 * 60000) throw new AiError(t("MTA20.Video.Error.Timeout"), { kind: "request" });
    onStatus(r?.progress ? t("MTA20.Video.Status.MakingPct", { s: Math.round((Date.now() - started) / 1000), pct: r.progress }) : t("MTA20.Video.Status.Making", { s: Math.round((Date.now() - started) / 1000) }));
  }
  if (!r.video?.url) throw new AiError(t("MTA20.Video.Error.XaiNoVideo"), { kind: "request", detail: r });
  onStatus(t("MTA20.Video.Status.Downloading"));
  const ticks = Number(r?.usage?.cost_in_usd_ticks);
  const cost = Number.isFinite(ticks) && ticks > 0 ? ticks / 1e10 : videoCost(cfg);
  const fileId = r.video.file_output?.file_id;
  const get = async url => { try { const res = await fetch(url, { signal, headers: url.startsWith(cfg.url) ? { Authorization: `Bearer ${cfg.apiKey}` } : {} }); return res.ok ? res.blob() : null; } catch { return null; } };
  let blob = fileId ? await get(`${cfg.url}/files/${encodeURIComponent(fileId)}/content`) : null;
  blob ??= await get(r.video.url);
  if (blob?.size) {
    if (fileId) fetch(`${cfg.url}/files/${encodeURIComponent(fileId)}`, { method: "DELETE", headers: { Authorization: `Bearer ${cfg.apiKey}` } }).catch(() => {});
    return { blob: new Blob([blob], { type: "video/mp4" }), cost };
  }
  // The browser may not download it; xAI's own link still plays in a video player, for a while.
  console.warn("mta20 | could not download the xAI video; using its temporary link", r);
  return { url: r.video.url, cost };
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
      if (f.state === "FAILED") throw new AiError(t("MTA20.Video.Error.GoogleFile"), { kind: "request" });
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
 * @param {{data:string, mime:string, label?:string}[]} o.images  Reference images as base64 (JPEG or PNG), at most 6.
 * @param {(s:string)=>void} [o.onStatus]    Progress messages.
 * @returns {Promise<{blob: Blob, cost: number}>}
 */
export async function generateVideo({ prompt, images = [], onStatus = () => {}, signal = null, startImage = null, seconds = null, resolution = null, aspect = "16:9", provider = null, feature = null }) {
  assertAiAllowed("ai");   // (the Basic tier: no AI at all)
  assertSection("video");
  feature ||= featureFromStack();
  const base = videoConfig(provider);
  prompt = eraVisual(prompt, 4000);
  // Callers may ask for a shorter or smaller clip (living portraits); the resolution must be one the provider offers
  // (the smallest sizes differ: 360p at Google, 480p at xAI).
  const sizes = base.def?.sizes ?? ["720p"];
  const res = /^(360|480)p$/.test(resolution ?? "") ? sizes[0] : resolution;
  const okRes = res && sizes.includes(res);
  const cfg = { ...base, ...(seconds ? { seconds } : {}), ...(okRes ? { resolution: res } : {}) };
  if (!cfg.def || !cfg.apiKey) throw new AiError(t("MTA20.Video.Error.NotConfigured"), { kind: "config" });
  if (cfg.provider === "grok") {
    const out = await grokVideo(cfg, { prompt, images, onStatus, signal, startImage });
    addUsage({ provider: cfg.provider, feature, cost: out.cost, videos: 1 });
    return out;
  }
  const pics = startImage ? [startImage] : images.slice(0, 6);
  const input = [...pics.map(i => ({ type: "image", data: i.data, mime_type: i.mime })), { type: "text", text: prompt }];
  const body = { model: cfg.model, input, response_format: { type: "video", aspect_ratio: aspect === "9:16" ? "9:16" : "16:9", resolution: cfg.resolution, duration: `${cfg.seconds}s` },
    ...(startImage ? { generation_config: { video_config: { task: "image_to_video" } } } : {}) };
  const started = Date.now();
  const tick = () => onStatus(t("MTA20.Video.Status.Making", { s: Math.round((Date.now() - started) / 1000) }));
  let result;
  try {
    let it = await call(cfg, "/interactions", { method: "POST", body: { ...body, background: true, store: true }, signal });
    while (it?.status === "in_progress" && it.id) {
      if (Date.now() - started > 15 * 60000) throw new AiError(t("MTA20.Video.Error.Timeout"), { kind: "request" });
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
    const why = (result.errors ?? []).map(e => e.message ?? e.code ?? e).join("; ").replace(/[.\s]+$/, "");
    // Google's "third-party content" guardrail refuses starting pictures it takes for someone else's work.
    const hint = /third[- ]party/i.test(why) ? ` ${t("MTA20.Video.Error.GoogleThirdParty")}` : "";
    throw new AiError(`${why ? t("MTA20.Video.Error.GoogleFailedWhy", { reason: why }) : t("MTA20.Video.Error.GoogleFailed")}${hint}`, { kind: "request", detail: result });
  }
  const part = findVideo(result);
  if (!part) throw new AiError(t("MTA20.Video.Error.GoogleNoVideo"), { kind: "request", detail: result });
  onStatus(t("MTA20.Video.Status.Downloading"));
  const blob = await videoBlob(cfg, part, signal);
  const cost = videoCost(cfg);
  addUsage({ provider: cfg.provider, feature, cost, videos: 1 });
  return { blob, cost };
}

/** A picture (Foundry path or URL) as base64 JPEG for a reference image, at most `max` pixels on its long side. */
export async function referenceImage(src, max = 768) {
  const img = await new Promise((resolve, reject) => {
    const i = new Image(); i.crossOrigin = "anonymous";
    i.onload = () => resolve(i); i.onerror = () => reject(new Error(t("MTA20.Video.Error.LoadImage", { src })));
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
