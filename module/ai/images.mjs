/**
 * Picture generation, shared by the Scene Builder, portraits, items and journals. The provider is chosen in the
 * Pictures part of the AI Assistant settings, separately from the text model:
 *  - xAI (Grok): POST /images/generations (OpenAI-style), with an aspect ratio; /images/edits from a reference.
 *  - OpenAI (ChatGPT): POST /images/generations with a size; answers in base64 with token usage (priced below).
 *    From a reference: POST /images/edits, multipart with image[]. gpt-image-1 was shut down on 23 October 2026 and
 *    DALL-E on 12 May 2026; gpt-image-2.6-flare is the default.
 *  - Google (Gemini): the Nano Banana image models through the Interactions API (POST /interactions, input: text and
 *    image items, response_format { type: "image", aspect_ratio, image_size }), the reference picture as an image item.
 *    Gemini 2.5 Flash Image still answers through :generateContent, and the retired Imagen models through :predict
 *    (Imagen 4 was shut down on 17 August 2026; it never took a reference, so a reference goes to the edit model).
 * The key is the Pictures key, or that company's key from another AI section.
 */
import { sectionOn, assertSection } from "./sections.mjs";
import { aiConfig, AiError, PROVIDERS, creditError, offerProviderSwitch } from "./providers.mjs";
import { companyKey } from "./defaults.mjs";
import { addUsage, featureFromStack } from "./session-usage.mjs";
import { eraVisual } from "../era.mjs";
import { tierAllows, assertAiAllowed } from "../tiers.mjs";
import { t } from "../i18n.mjs";

export const IMAGE_PROVIDERS = {
  grok: { get label() { return t("MTA20.Images.Provider.Grok"); }, url: PROVIDERS.grok.url, model: "grok-imagine-image" },
  openai: { get label() { return t("MTA20.Images.Provider.OpenAI"); }, url: "https://api.openai.com/v1", model: "gpt-image-2.6-flare", editModel: "gpt-image-2.6-flare" },
  gemini: { get label() { return t("MTA20.Images.Provider.Gemini"); }, url: "https://generativelanguage.googleapis.com/v1beta", model: "gemini-nano-banana-3", editModel: "gemini-nano-banana-3" }
};
/** OpenAI GPT Image prices, USD per million tokens: [text input, image input, image output] (pricing page, Dec 2026). */
const OPENAI_IMAGE_PRICES = { "gpt-image-2.6-flare": [5, 8, 30], "gpt-image-2": [5, 8, 30] };
/** Gemini image models, USD per 1K picture (pricing page, Dec 2026). */
const GEMINI_IMAGE_PRICES = { "gemini-nano-banana-3": 0.0336, "gemini-nano-banana-2.1": 0.0336, "gemini-3.1-flash-image": 0.067, "gemini-3.1-flash-lite-image": 0.0336, "gemini-3-pro-image": 0.134 };
/** Estimated cost of a picture from OpenAI's token usage, or null when the model's prices aren't known. */
export function openaiImageCost(model, usage) {
  const p = OPENAI_IMAGE_PRICES[model];
  if (!p || !usage) return null;
  const inImg = usage.input_tokens_details?.image_tokens ?? 0, inText = usage.input_tokens_details?.text_tokens ?? Math.max(0, (usage.input_tokens ?? 0) - inImg);
  return (inText * p[0] + inImg * p[1] + (usage.output_tokens ?? 0) * p[2]) / 1e6;
}
/** Estimated cost of n Gemini pictures at 1K, or null. */
export const geminiImageCost = (model, n = 1) => GEMINI_IMAGE_PRICES[model] != null ? GEMINI_IMAGE_PRICES[model] * n : null;
export const DEFAULT_IMAGE_MODEL = IMAGE_PROVIDERS.grok.model;
const S = k => { try { return game.settings.get("mta20", k); } catch { return ""; } };

/** The Pictures settings: provider, key (falls back to the text key for the same company), address and model. */
export function imageConfig() {
  const text = aiConfig();
  // Before the Pictures section existed, pictures always used the xAI text key.
  const provider = S("aiImageProvider") || (text.provider === "grok" ? "grok" : "");
  const def = IMAGE_PROVIDERS[provider] ?? null;
  const apiKey = S("aiImageKey") || (provider && provider === text.provider ? text.apiKey : "") || companyKey(provider);
  const url = (S("aiImageBaseUrl") || (provider === text.provider && text.url ? text.url : "") || def?.url || "").replace(/\/+$/, "");
  return { provider, def, apiKey, url, model: S("aiImageModel") || def?.model || "" };
}

/** True when pictures can be painted: a picture provider chosen and a key for it. */
export function imagesReady() {
  if (!tierAllows("ai") || !sectionOn("images")) return false;
  const c = imageConfig();
  return !!(c.def && c.apiKey);
}

/** The picture model to use. */
export function imageModel() { return imageConfig().model || DEFAULT_IMAGE_MODEL; }

/** The first part of a kind ("image", "audio", "video", "text") in a Gemini interaction (steps[].content[], output_image…). */
export function findPart(obj, kind, depth = 0) {
  if (!obj || typeof obj !== "object" || depth > 8) return null;
  const mime = obj.mime_type ?? obj.mimeType ?? "";
  if (kind === "text" ? (obj.type === "text" && typeof obj.text === "string") : ((obj.type === kind || mime.startsWith(`${kind}/`)) && (obj.data || obj.uri))) return obj;
  for (const v of Array.isArray(obj) ? obj : Object.values(obj)) { const hit = findPart(v, kind, depth + 1); if (hit) return hit; }
  return null;
}

/** REST helper for the picture provider. */
async function call(cfg, path, { method = "GET", body = null, signal = null, headers: extra = {} } = {}) {
  const gemini = cfg.provider === "gemini";
  const url = `${cfg.url}${path}${gemini ? `${path.includes("?") ? "&" : "?"}key=${encodeURIComponent(cfg.apiKey)}` : ""}`;
  const name = cfg.def?.label ?? t("MTA20.Images.ServiceFallback");
  let res;
  try {
    res = await fetch(url, { method, signal,
      headers: { ...extra, ...(gemini ? {} : { Authorization: `Bearer ${cfg.apiKey}` }), ...(body && !(body instanceof FormData) ? { "Content-Type": "application/json" } : {}) },
      body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined });
  } catch (err) {
    if (signal?.aborted) throw new AiError(t("MTA20.Images.Error.Cancelled"), { kind: "cancelled" });
    throw new AiError(t("MTA20.Images.Error.Network", { name }), { kind: "network" });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const m = data?.error?.message ?? data?.error ?? res.statusText;
    { const c = creditError(name, res.status, data); if (c) throw c; }
    if (res.status === 401 || res.status === 403) throw new AiError(t("MTA20.Images.Error.Auth", { name, status: res.status }), { kind: "auth" });
    if (res.status === 429) throw new AiError(t("MTA20.Images.Error.Rate", { name }), { kind: "rate" });
    const e = new AiError(t("MTA20.Images.Error.Http", { name, status: res.status, message: typeof m === "string" ? m : JSON.stringify(m) }), { kind: res.status >= 500 ? "server" : "request", detail: data });
    e.status = res.status;
    throw e;
  }
  return data;
}

/** xAI REST helper kept for older callers: the xAI picture settings. */
export function xai(path, opts) { return call(imageConfig(), path, opts); }

/** The picture models this key can use, for the chosen provider. */
export async function imageModels(cfg = imageConfig()) {
  if (!cfg.def) throw new AiError(t("MTA20.Images.Error.NoProvider"), { kind: "config" });
  if (!cfg.apiKey) throw new AiError(t("MTA20.Images.Error.NoKey"), { kind: "config" });
  if (cfg.provider === "grok") {
    try {
      const d = await call(cfg, "/image-generation-models");
      if (d?.models?.length) return d.models.map(m => ({ id: m.id, label: m.aliases?.length ? t("MTA20.Images.ModelAlso", { id: m.id, aliases: m.aliases.join(", ") }) : m.id, price: m.image_price ?? null }));
    } catch (err) { if (err.kind === "auth" || err.kind === "network") throw err; }
    const all = await call(cfg, "/models");
    return (all?.data ?? []).filter(m => /image|imagine/i.test(m.id) && !/video/i.test(m.id)).map(m => ({ id: m.id, label: m.id, price: null }));
  }
  if (cfg.provider === "openai") {
    const all = await call(cfg, "/models");
    return (all?.data ?? []).filter(m => /image/i.test(m.id) && !/dall-e|^gpt-image-1$/i.test(m.id)).map(m => ({ id: m.id, label: m.id, price: null }))
      .sort((a, b) => b.id.localeCompare(a.id, undefined, { numeric: true }));
  }
  // Gemini: Imagen models (:predict) and Gemini models that output images (:generateContent).
  const all = await call(cfg, "/models?pageSize=200");
  return (all?.models ?? []).map(m => ({ id: String(m.name).replace(/^models\//, ""), label: m.displayName ? `${m.displayName} (${String(m.name).replace(/^models\//, "")})` : String(m.name), methods: m.supportedGenerationMethods ?? [] }))
    .filter(m => /banana|image/i.test(m.id) && !/imagen/i.test(m.id))
    .map(({ id, label }) => ({ id, label, price: null }));
}

const SIZES = { "16:9": "1536x1024", "1:1": "1024x1024", "9:16": "1024x1536" };
const b64 = (data, mime = "image/png") => `data:${mime};base64,${data}`;

/**
 * Generate n images in the given frame ("16:9" for maps, "1:1" for portraits).
 * @returns {Promise<{images: {src, revised}[], cost: number|null}>}
 */
export async function generateImages(opts) {
  assertAiAllowed("ai");   // (the Basic tier: no AI at all)
  assertSection("images");
  const o = { ...opts, prompt: eraVisual(opts.prompt), feature: opts.feature || featureFromStack() };
  const cfg = _imageOverride ?? imageConfig();
  try { return await paint(cfg, { ...o, model: o.model || cfg.model || DEFAULT_IMAGE_MODEL }); }
  catch (err) {
    const alt = await offerImageProvider(err, cfg);
    if (!alt) throw err;
    return paint(alt, { ...o, model: alt.model });
  }
}

/** A picture provider the user chose for the rest of this session (until reload); settings stay as they are. */
let _imageOverride = null;

/** After a picture request fails (credit, rate limit, server trouble): offer the other picture services this browser has keys for. */
async function offerImageProvider(err, cfg) {
  if (!["credit", "rate", "server", "timeout"].includes(err?.kind)) return null;
  const { voiceKey } = await import("./voice.mjs");
  const alts = Object.keys(IMAGE_PROVIDERS).filter(p => p !== cfg.provider).map(p => ({ p, key: voiceKey(p) })).filter(x => x.key)
    .map(({ p, key }) => ({ provider: p, def: IMAGE_PROVIDERS[p], apiKey: key, url: IMAGE_PROVIDERS[p].url, model: IMAGE_PROVIDERS[p].model }));
  const choice = await offerProviderSwitch({ section: "pictures", what: t("MTA20.Images.SwitchWhat"), err, current: cfg.def?.label ?? cfg.provider,
    alts: alts.map(a => ({ id: a.provider, label: a.def.label, detail: a.model })) });
  if (!choice) return null;
  const alt = alts.find(a => a.provider === choice.id);
  if (choice.session) _imageOverride = alt;
  return alt;
}

async function paint(cfg, { model, prompt, n = 1, aspect = "16:9", signal = null, feature = "Other", reference = null }) {
  if (!cfg.def || !cfg.apiKey) throw new AiError(t("MTA20.Images.Error.NotConfigured"), { kind: "config" });
  let images = [], cost = null;
  const gem = cfg.provider === "gemini";
  // Imagen never took a reference picture: a picture drawn from one goes to the provider's edit model.
  if (reference && gem && /imagen/i.test(model)) model = cfg.def.editModel;
  // From a reference picture (a data URL): the same person, place or thing, drawn again.
  if (reference && cfg.provider === "grok") {
    for (let i = 0; i < n; i++) {
      const data = await call(cfg, "/images/edits", { method: "POST", signal, body: { model, prompt, image: { url: reference }, response_format: "b64_json" } });
      for (const d of data?.data ?? []) if (d.b64_json || d.url) images.push({ src: d.b64_json ? b64(d.b64_json, d.mime_type ?? "image/jpeg") : d.url, revised: d.revised_prompt ?? "" });
      const ticks = Number(data?.usage?.cost_in_usd_ticks); if (Number.isFinite(ticks) && ticks > 0) cost = (cost ?? 0) + ticks / 1e10;
    }
  } else if (reference && cfg.provider === "openai") {
    const blob = await (await fetch(reference)).blob();
    const form = new FormData();
    const m = /dall-e|^gpt-image-1$/i.test(model) ? cfg.def.editModel : model;
    form.append("model", m); form.append("prompt", prompt); form.append("n", String(n));
    form.append("size", SIZES[aspect] ?? "1024x1024"); form.append("image[]", new File([blob], "reference.png", { type: blob.type || "image/png" }));
    const data = await call(cfg, "/images/edits", { method: "POST", body: form, signal });
    images = (data?.data ?? []).map(d => ({ src: d.b64_json ? b64(d.b64_json) : d.url, revised: "" })).filter(i => i.src);
    cost = openaiImageCost(m, data?.usage);
  } else if (cfg.provider === "grok") {
    // If the API refuses the aspect option, ask again without it.
    const base = { model, prompt, n, response_format: "b64_json" };
    let data;
    try { data = await call(cfg, "/images/generations", { method: "POST", body: aspect ? { ...base, aspect_ratio: aspect } : base, signal }); }
    catch (err) {
      if (!aspect || err.kind !== "request" || err.status !== 400 || !/aspect|ratio|unknown|unrecognized|invalid/i.test(err.message)) throw err;
      data = await call(cfg, "/images/generations", { method: "POST", body: base, signal });
    }
    images = (data?.data ?? []).map(d => ({ src: d.b64_json ? b64(d.b64_json, d.mime_type ?? "image/jpeg") : d.url, revised: d.revised_prompt ?? "" })).filter(i => i.src);
    const ticks = Number(data?.usage?.cost_in_usd_ticks ?? data?.usage?.costInUsdTicks);
    cost = Number.isFinite(ticks) && ticks > 0 ? ticks / 1e10 : null;
  } else if (cfg.provider === "openai") {
    // GPT Image models always answer in base64 (response_format is only for the retired DALL-E models).
    const body = { model, prompt, n, size: SIZES[aspect] ?? "1024x1024" };
    if (/dall-e/i.test(model)) body.response_format = "b64_json";
    const data = await call(cfg, "/images/generations", { method: "POST", body, signal });
    images = (data?.data ?? []).map(d => ({ src: d.b64_json ? b64(d.b64_json) : d.url, revised: d.revised_prompt ?? "" })).filter(i => i.src);
    cost = openaiImageCost(model, data?.usage);
  } else if (/imagen/i.test(model)) {
    const data = await call(cfg, `/models/${model}:predict`, { method: "POST", signal,
      body: { instances: [{ prompt }], parameters: { sampleCount: n, ...(aspect ? { aspectRatio: aspect } : {}) } } });
    images = (data?.predictions ?? []).filter(p => p.bytesBase64Encoded).map(p => ({ src: b64(p.bytesBase64Encoded, p.mimeType ?? "image/png"), revised: "" }));
  } else if (/^gemini-2\.5-/i.test(model)) {
    // Gemini 2.5 Flash Image: :generateContent, one picture per request, the reference attached as inline data.
    const [, mime, data64] = String(reference ?? "").match(/^data:([^;]+);base64,(.*)$/) ?? [];
    for (let i = 0; i < n; i++) {
      const data = await call(cfg, `/models/${model}:generateContent`, { method: "POST", signal,
        body: { contents: [{ role: "user", parts: [...(data64 ? [{ inlineData: { mimeType: mime, data: data64 } }] : []), { text: prompt }] }],
          generationConfig: { responseModalities: ["IMAGE"], ...(aspect ? { imageConfig: { aspectRatio: aspect } } : {}) } } });
      for (const part of data?.candidates?.[0]?.content?.parts ?? []) {
        const d = part.inlineData ?? part.inline_data;
        if (d?.data) images.push({ src: b64(d.data, d.mimeType ?? d.mime_type ?? "image/png"), revised: "" });
      }
    }
  } else {
    // Nano Banana and newer: the Interactions API, one picture per request; the reference goes in as an image item.
    const [, mime, data64] = String(reference ?? "").match(/^data:([^;]+);base64,(.*)$/) ?? [];
    for (let i = 0; i < n; i++) {
      const data = await call(cfg, "/interactions", { method: "POST", signal, headers: { "Api-Revision": "2026-05-20" },
        body: { model, input: [{ type: "text", text: prompt }, ...(data64 ? [{ type: "image", mime_type: mime, data: data64 }] : [])],
          response_format: { type: "image", image_size: "1K", ...(aspect ? { aspect_ratio: aspect } : {}) } } });
      const part = findPart(data, "image");
      if (part?.data) images.push({ src: b64(part.data, part.mime_type ?? part.mimeType ?? "image/png"), revised: "" });
    }
    cost = geminiImageCost(model, images.length);
  }
  if (!images.length) throw new AiError(t("MTA20.Images.Error.NoPictures", { name: cfg.def.label }), { kind: "request" });
  addUsage({ provider: cfg.provider, feature, cost, images: images.length });
  return { images, cost };
}

/**
 * Shrink a picture to WebP: a centred square of `square` pixels, or at most `maxSide` pixels on its long side.
 * @returns {Promise<Blob>}
 */
export async function shrinkImage(src, { square = 0, maxSide = 1280, quality = 0.88, type = "image/webp" } = {}) {
  const img = await new Promise((resolve, reject) => {
    const i = new Image(); i.crossOrigin = "anonymous";
    i.onload = () => resolve(i); i.onerror = () => reject(new Error(t("MTA20.Images.Error.LoadPicture")));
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
  return new Promise(resolve => c.toBlob(resolve, type, type === "image/png" ? undefined : quality));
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
