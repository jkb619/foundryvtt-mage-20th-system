/**
 * Picture generation, shared by the Scene Builder, portraits, items and journals. The provider is chosen in the
 * Pictures part of the AI Assistant settings, separately from the text model:
 *  - xAI (Grok): POST /images/generations (OpenAI-style), with an aspect ratio.
 *  - OpenAI (ChatGPT): POST /images/generations with a size; answers in base64.
 *  - Google (Gemini): Imagen models through :predict, or Gemini image models through :generateContent.
 * The key is the Pictures key, or the text key when both use the same company.
 */
import { aiConfig, AiError, PROVIDERS, creditError, offerProviderSwitch } from "./providers.mjs";
import { addUsage, featureFromStack } from "./session-usage.mjs";
import { eraVisual } from "../era.mjs";
import { tierAllows } from "../tiers.mjs";
import { t } from "../i18n.mjs";

export const IMAGE_PROVIDERS = {
  grok: { get label() { return t("MTA20.Images.Provider.Grok"); }, url: PROVIDERS.grok.url, model: "grok-imagine-image" },
  openai: { get label() { return t("MTA20.Images.Provider.OpenAI"); }, url: "https://api.openai.com/v1", model: "gpt-image-1" },
  gemini: { get label() { return t("MTA20.Images.Provider.Gemini"); }, url: "https://generativelanguage.googleapis.com/v1beta", model: "imagen-4.0-generate-001" }
};
export const DEFAULT_IMAGE_MODEL = IMAGE_PROVIDERS.grok.model;
const S = k => { try { return game.settings.get("mta20", k); } catch { return ""; } };

/** The Pictures settings: provider, key (falls back to the text key for the same company), address and model. */
export function imageConfig() {
  const text = aiConfig();
  // Before the Pictures section existed, pictures always used the xAI text key.
  const provider = S("aiImageProvider") || (text.provider === "grok" ? "grok" : "");
  const def = IMAGE_PROVIDERS[provider] ?? null;
  const apiKey = S("aiImageKey") || (provider && provider === text.provider ? text.apiKey : "");
  const url = (S("aiImageBaseUrl") || (provider === text.provider && text.url ? text.url : "") || def?.url || "").replace(/\/+$/, "");
  return { provider, def, apiKey, url, model: S("aiImageModel") || def?.model || "" };
}

/** True when pictures can be painted: a picture provider chosen and a key for it. */
export function imagesReady() {
  if (!tierAllows("ai")) return false;
  const c = imageConfig();
  return !!(c.def && c.apiKey);
}

/** The picture model to use. */
export function imageModel() { return imageConfig().model || DEFAULT_IMAGE_MODEL; }

/** REST helper for the picture provider. */
async function call(cfg, path, { method = "GET", body = null, signal = null } = {}) {
  const gemini = cfg.provider === "gemini";
  const url = `${cfg.url}${path}${gemini ? `${path.includes("?") ? "&" : "?"}key=${encodeURIComponent(cfg.apiKey)}` : ""}`;
  const name = cfg.def?.label ?? t("MTA20.Images.ServiceFallback");
  let res;
  try {
    res = await fetch(url, { method, signal,
      headers: { ...(gemini ? {} : { Authorization: `Bearer ${cfg.apiKey}` }), ...(body && !(body instanceof FormData) ? { "Content-Type": "application/json" } : {}) },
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
    return (all?.data ?? []).filter(m => /image|dall-e/i.test(m.id)).map(m => ({ id: m.id, label: m.id, price: null }))
      .sort((a, b) => b.id.localeCompare(a.id, undefined, { numeric: true }));
  }
  // Gemini: Imagen models (:predict) and Gemini models that output images (:generateContent).
  const all = await call(cfg, "/models?pageSize=200");
  return (all?.models ?? []).map(m => ({ id: String(m.name).replace(/^models\//, ""), label: m.displayName ? `${m.displayName} (${String(m.name).replace(/^models\//, "")})` : String(m.name), methods: m.supportedGenerationMethods ?? [] }))
    .filter(m => /imagen/i.test(m.id) || (/image/i.test(m.id) && m.methods.includes("generateContent")))
    .map(({ id, label }) => ({ id, label, price: null }));
}

const SIZES = { "16:9": "1536x1024", "1:1": "1024x1024", "9:16": "1024x1536" };
const b64 = (data, mime = "image/png") => `data:${mime};base64,${data}`;

/**
 * Generate n images in the given frame ("16:9" for maps, "1:1" for portraits).
 * @returns {Promise<{images: {src, revised}[], cost: number|null}>}
 */
export async function generateImages(opts) {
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
  // From a reference picture (a data URL): the same person, place or thing, drawn again (xAI and OpenAI edits; Gemini
  // with the picture attached). Imagen has no reference input: it paints from the words alone.
  if (reference && cfg.provider === "grok") {
    for (let i = 0; i < n; i++) {
      const data = await call(cfg, "/images/edits", { method: "POST", signal, body: { model, prompt, image: { url: reference }, response_format: "b64_json" } });
      for (const d of data?.data ?? []) if (d.b64_json || d.url) images.push({ src: d.b64_json ? b64(d.b64_json, d.mime_type ?? "image/jpeg") : d.url, revised: d.revised_prompt ?? "" });
      const ticks = Number(data?.usage?.cost_in_usd_ticks); if (Number.isFinite(ticks) && ticks > 0) cost = (cost ?? 0) + ticks / 1e10;
    }
  } else if (reference && cfg.provider === "openai") {
    const blob = await (await fetch(reference)).blob();
    const form = new FormData();
    form.append("model", /dall-e/i.test(model) ? "gpt-image-1" : model); form.append("prompt", prompt); form.append("n", String(n));
    form.append("size", SIZES[aspect] ?? "1024x1024"); form.append("image[]", new File([blob], "reference.png", { type: blob.type || "image/png" }));
    const data = await call(cfg, "/images/edits", { method: "POST", body: form, signal });
    images = (data?.data ?? []).map(d => ({ src: d.b64_json ? b64(d.b64_json) : d.url, revised: "" })).filter(i => i.src);
  } else if (reference && cfg.provider === "gemini" && !/imagen/i.test(model)) {
    const [, mime, b] = String(reference).match(/^data:([^;]+);base64,(.*)$/) ?? [];
    for (let i = 0; i < n; i++) {
      const data = await call(cfg, `/models/${model}:generateContent`, { method: "POST", signal,
        body: { contents: [{ role: "user", parts: [...(b ? [{ inlineData: { mimeType: mime, data: b } }] : []), { text: prompt }] }], generationConfig: { responseModalities: ["IMAGE"], ...(aspect ? { imageConfig: { aspectRatio: aspect } } : {}) } } });
      for (const part of data?.candidates?.[0]?.content?.parts ?? []) { const d = part.inlineData ?? part.inline_data; if (d?.data) images.push({ src: b64(d.data, d.mimeType ?? d.mime_type ?? "image/png"), revised: "" }); }
    }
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
    const body = { model, prompt, n, size: SIZES[aspect] ?? "1024x1024" };
    if (/dall-e/i.test(model)) body.response_format = "b64_json";
    const data = await call(cfg, "/images/generations", { method: "POST", body, signal });
    images = (data?.data ?? []).map(d => ({ src: d.b64_json ? b64(d.b64_json) : d.url, revised: d.revised_prompt ?? "" })).filter(i => i.src);
  } else if (/imagen/i.test(model)) {
    const data = await call(cfg, `/models/${model}:predict`, { method: "POST", signal,
      body: { instances: [{ prompt }], parameters: { sampleCount: n, ...(aspect ? { aspectRatio: aspect } : {}) } } });
    images = (data?.predictions ?? []).filter(p => p.bytesBase64Encoded).map(p => ({ src: b64(p.bytesBase64Encoded, p.mimeType ?? "image/png"), revised: "" }));
  } else {
    // Gemini image models answer one picture per request.
    for (let i = 0; i < n; i++) {
      const data = await call(cfg, `/models/${model}:generateContent`, { method: "POST", signal,
        body: { contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { responseModalities: ["IMAGE"], ...(aspect ? { imageConfig: { aspectRatio: aspect } } : {}) } } });
      for (const part of data?.candidates?.[0]?.content?.parts ?? []) {
        const d = part.inlineData ?? part.inline_data;
        if (d?.data) images.push({ src: b64(d.data, d.mimeType ?? d.mime_type ?? "image/png"), revised: "" });
      }
    }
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
