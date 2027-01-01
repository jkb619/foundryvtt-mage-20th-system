/**
 * LLM providers with structured (JSON-schema) output.
 *  - Anthropic: the official @anthropic-ai/sdk (bundled in vendor/), structured outputs via output_config.format,
 *    prompt caching on the static rules block, server-side refusal fallbacks where the model supports them.
 *  - Grok (xAI) and OpenAI (ChatGPT): the Responses API with text.format json_schema (REST; no SDK needed).
 *  - Google Gemini: generateContent with responseJsonSchema (REST; the key goes in the query string).
 * The API key lives in this browser only (client-scoped setting); the browser calls the provider directly.
 */
import { sectionOn, assertSection } from "./sections.mjs";
import { addUsage, featureFromStack } from "./session-usage.mjs";
import { withEra } from "../era.mjs";
import { withLanguage, t } from "../i18n.mjs";
import { tierAllows, assertAiAllowed } from "../tiers.mjs";
import { companyKey } from "./defaults.mjs";
const S = k => game.settings.get("mta20", k);

export const PROVIDERS = {
  anthropic: { label: "Anthropic (Claude)", url: "https://api.anthropic.com", model: "claude-opus-5-5",
    models: { get "claude-opus-5-5"() { return t("MTA20.AI.Provider.Model.ClaudeOpus"); }, get "claude-sonnet-5-5"() { return t("MTA20.AI.Provider.Model.ClaudeSonnet"); },
      get "claude-haiku-5-5"() { return t("MTA20.AI.Provider.Model.ClaudeHaiku"); } } },
  grok: { label: "xAI (Grok)", url: "https://api.grok.com/v1", model: "grok-4.7", models: { "grok-4.7": "Grok 4.7" } },
  // Defaults only; "Load models" (automatic the first time) lists what the key can actually use.
  openai: { label: "OpenAI (ChatGPT)", url: "https://api.openai.com/v1", model: "gpt-5", models: { "gpt-5": "GPT-5", get "gpt-5-mini"() { return t("MTA20.AI.Provider.Model.Gpt5Mini"); } } },
  // Gemini 2.5 Flash and Pro were retired on 1 December 2026 (Google routes them on); their named successors are the defaults.
  gemini: { label: "Google (Gemini)", url: "https://generativelanguage.googleapis.com/v1beta", model: "gemini-3.8-flash",
    models: { "gemini-3.8-flash": "Gemini 3.8 Flash", get "gemini-3.5-flash-lite"() { return t("MTA20.AI.Provider.Model.GeminiFlashLite"); } } }
};
const PROVIDER_NAME = { anthropic: "Anthropic", grok: "Grok", openai: "OpenAI", gemini: "Gemini" };

/** USD per million tokens (input, output, cache read, cache write 5m). Anthropic first-party list prices. */
const PRICES = {
  "claude-opus-5-5": [4, 20, 0.2, 5], "claude-sonnet-5-5": [2, 10, 0.1, 2.5], "claude-haiku-5-5": [0.1, 0.5, 0.01, 0.125]
};
const FALLBACK_MODELS = new Set(["claude-opus-5-5", "claude-sonnet-5-5"]);

export class AiError extends Error {
  constructor(message, { kind = "error", detail = null } = {}) { super(message); this.kind = kind; this.detail = detail; }
}

/**
 * An "out of credit or quota" error when a provider's answer says so (waiting won't fix it), else null. OpenAI and Google
 * send these as 429 like ordinary rate limits, Anthropic as 400 ("credit balance is too low"), others as 402 or 403.
 * Google's per-minute quota messages are rate limits, so those stay "rate".
 */
export function creditError(who, status, body, message = "") {
  const text = `${message} ${typeof body === "string" ? body : JSON.stringify(body ?? {})}`;
  const credit = /insufficient_quota|quota_exceeded|billing_hard_limit|credit balance|out of credits?|no credits|doesn't have any credits|insufficient (credit|balance|funds)|exceeded your current quota|spending limit|payment required|billing (is )?not (enabled|active)|prepa(y|id)|limit: ?0\b|PerDay/i;
  if (status !== 402 && !credit.test(text)) return null;
  if (status === 429 && /PerMinute|per minute/i.test(text) && !/insufficient_quota|limit: ?0\b|PerDay/i.test(text)) return null;
  const raw = body?.error?.message ?? body?.error ?? body?.detail?.message ?? body?.detail ?? message;
  const m = typeof raw === "string" ? raw : raw ? JSON.stringify(raw) : "";
  return new AiError(m ? t("MTA20.AI.Error.CreditWithMessage", { who, status, message: m.slice(0, 300) }) : t("MTA20.AI.Error.Credit", { who, status }), { kind: "credit", detail: body });
}

/** Anthropic SDK errors: the credit check, when the error came from the API. */
function anthropicCredit(err) { return err?.status ? creditError("Anthropic", err.status, err.error, err.message) : null; }

export function aiConfig() {
  const provider = S("aiProvider");
  const def = PROVIDERS[provider] ?? null;
  return {
    provider, def,
    // The Text key, or this company's key from another AI section.
    apiKey: S("aiApiKey") || companyKey(provider),
    url: (S("aiBaseUrl") || def?.url || "").replace(/\/+$/, ""),
    model: S("aiModel") || def?.model || "",
    lightModel: S("aiLightModel") || "",
    effort: S("aiEffort") || "low"
  };
}

export function aiReady() {
  if (!tierAllows("ai") || !sectionOn("text")) return false;   // the Basic tier hides the AI (the keys stay); so does Text's Use box
  const c = aiConfig();
  return !!(c.def && c.apiKey);
}

let _sdk = null;
async function anthropicClient(cfg) {
  _sdk ??= await import("../../vendor/anthropic-sdk.mjs");
  const Anthropic = _sdk.default;
  return { sdk: _sdk, client: new Anthropic({ apiKey: cfg.apiKey, baseURL: cfg.url, dangerouslyAllowBrowser: true, maxRetries: 1, timeout: TIMEOUT_MS }) };
}

/**
 * Ask the configured model for JSON matching `schema`.
 * @param {object} o
 * @param {string[]} o.system     stable system blocks (cached); keep them byte-identical between calls
 * @param {string}   o.context    per-request reference material (retrieved passages, the actor's traits)
 * @param {string}   o.prompt     the user's request
 * @param {object}   o.schema     JSON schema (objects: additionalProperties false, all properties required)
 * @param {string}   o.name       schema name (Grok requires one)
 * @param {number}   [o.maxTokens]
 * @param {string[]} [o.images]   data: URLs of pictures for the model to look at (needs a vision-capable model)
 * @returns {Promise<{data:object, usage:object, cost:number|null, model:string}>}
 */
/** One AI request may take at most this long before it is abandoned with a clear message. */
export const TIMEOUT_MS = 240000;
/** Big requests (a whole character or creature, a story, a recap: anything allowed 6000+ output tokens) may take this long:
 *  a full character can take three minutes or more on a slow day, too close to the ordinary limit. */
export const LONG_TIMEOUT_MS = 600000;
/** The limit for one request: its own, or the long one for big answers. */
function limitFor(maxTokens, timeoutMs) { return timeoutMs ?? (maxTokens >= 6000 ? LONG_TIMEOUT_MS : TIMEOUT_MS); }
/** The time limit, in minutes (a number: each message says "{minutes} minutes" itself). */
const minutes = ms => Math.round(ms / 60000);

export async function generateStructured(opts) {
  assertAiAllowed("ai");   // (the Basic tier: no AI at all)
  assertSection("text");
  const feature = opts.feature || featureFromStack();
  const o = { ...opts, system: withLanguage(withEra(opts.system)) };
  const cfg = _textOverride ?? aiConfig();
  try { return track(await structuredWith(cfg, o), cfg, feature); }
  catch (err) {
    const alt = await offerTextProvider(err, cfg);
    if (!alt) throw err;
    return track(await structuredWith(alt, o), alt, feature);
  }
}

/** Count a finished text request in the cost window, under its provider and the feature that asked. */
function track(r, cfg, feature) {
  try { addUsage({ provider: cfg.provider, feature, cost: r.cost, usage: r.usage }); } catch (err) { console.warn("mta20 | usage", err); }
  return r;
}

async function structuredWith(base, { system, context = "", prompt, schema, name, maxTokens = 16000, signal = null, images = [], light = false, timeoutMs = null }) {
  const limit = limitFor(maxTokens, timeoutMs);
  let cfg = base;
  // Light tasks (narration, map width, finding places, an Effect's first look) may use a cheaper model. A task that sends a
  // picture keeps the main model unless the light model is known to read pictures.
  if (light && cfg.lightModel && cfg.lightModel !== cfg.model) {
    const m = cachedModels(cfg.provider).find(x => x.id === cfg.lightModel || x.aliases?.includes(cfg.lightModel));
    if (!images.length || m?.vision) cfg = { ...cfg, model: cfg.lightModel };
  }
  if (!cfg.def) throw new AiError(t("MTA20.AI.Error.NoProvider"), { kind: "config" });
  if (!cfg.apiKey) throw new AiError(t("MTA20.AI.Error.NoKey"), { kind: "config" });
  if (cfg.provider === "anthropic") return callAnthropic(cfg, { system, context, prompt, schema, maxTokens, signal, images, limit });
  if (cfg.provider === "gemini") return callGemini(cfg, { system, context, prompt, schema, maxTokens, signal, images, limit });
  return callResponses(cfg, { system, context, prompt, schema, name, maxTokens, signal, images, limit });
}

/** A data: URL split into its media type and base64 payload. */
function dataUrlParts(url) {
  const m = /^data:([^;,]+);base64,(.*)$/s.exec(String(url));
  if (!m) throw new AiError(t("MTA20.AI.Error.DataUrl"), { kind: "request" });
  return { media: m[1], data: m[2] };
}

async function callAnthropic(cfg, { system, context, prompt, schema, maxTokens, signal, images = [], limit = TIMEOUT_MS }) {
  const { sdk, client } = await anthropicClient(cfg);
  const params = {
    model: cfg.model,
    max_tokens: maxTokens,
    // Stable blocks first, each marked for caching, so repeat requests pay ~5% for the rules text.
    system: system.map(text => ({ type: "text", text, cache_control: { type: "ephemeral" } })),
    messages: [{ role: "user", content: [
      ...images.map(u => { const { media, data } = dataUrlParts(u); return { type: "image", source: { type: "base64", media_type: media, data } }; }),
      ...(context ? [{ type: "text", text: context }] : []),
      { type: "text", text: prompt }
    ] }],
    output_config: { effort: cfg.effort, format: { type: "json_schema", schema } }
  };
  let msg;
  try {
    if (FALLBACK_MODELS.has(cfg.model) && cfg.url.includes("api.anthropic.com")) {
      msg = await client.beta.messages.create({ ...params, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" }, { signal, timeout: limit });
    } else {
      msg = await client.messages.create(params, { signal, timeout: limit });
    }
  } catch (err) {
    if (err instanceof sdk.APIUserAbortError || signal?.aborted) throw new AiError(t("MTA20.AI.Error.Cancelled"), { kind: "cancelled" });
    if (err instanceof sdk.APIConnectionTimeoutError) throw new AiError(t("MTA20.AI.Error.TimeoutAnthropic", { minutes: minutes(limit) }), { kind: "timeout" });
    { const c = anthropicCredit(err); if (c) throw c; }
    if (err instanceof sdk.AuthenticationError) throw new AiError(t("MTA20.AI.Error.AnthropicKeyRejectedCheck"), { kind: "auth" });
    if (err instanceof sdk.PermissionDeniedError) throw new AiError(t("MTA20.AI.Error.ModelForbidden"), { kind: "auth" });
    if (err instanceof sdk.NotFoundError) throw new AiError(t("MTA20.AI.Error.ModelNotFound", { model: cfg.model }), { kind: "config" });
    if (err instanceof sdk.RateLimitError) throw new AiError(t("MTA20.AI.Error.RateLimited", { who: "Anthropic" }), { kind: "rate" });
    if (err instanceof sdk.BadRequestError) throw new AiError(t("MTA20.AI.Error.AnthropicBadRequest", { message: err.message }), { kind: "request", detail: err.error });
    if (err instanceof sdk.InternalServerError) throw new AiError(t("MTA20.AI.Error.AnthropicServer"), { kind: "server" });
    if (err instanceof sdk.APIConnectionError) throw new AiError(t("MTA20.AI.Error.AnthropicNetworkCheck"), { kind: "network" });
    throw err;
  }
  if (msg.stop_reason === "refusal") throw new AiError(msg.stop_details?.explanation ? t("MTA20.AI.Error.DeclinedBecause", { why: msg.stop_details.explanation }) : t("MTA20.AI.Error.Declined"), { kind: "refusal" });
  if (msg.stop_reason === "max_tokens") throw new AiError(t("MTA20.AI.Error.Truncated"), { kind: "truncated" });
  const text = msg.content.filter(b => b.type === "text").map(b => b.text).join("");
  const data = parseJson(text);
  const u = msg.usage ?? {};
  // Anthropic: input_tokens excludes cache reads/writes; output_tokens includes thinking.
  const usage = { input: u.input_tokens ?? 0, cached: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0,
    output: u.output_tokens ?? 0, reasoning: u.output_tokens_details?.thinking_tokens ?? 0 };
  return record({ data, usage, cost: costOf(cfg.model, usage), model: msg.model ?? cfg.model });
}

/** Grok and OpenAI: the Responses API with a JSON schema. */
async function callResponses(cfg, { system, context, prompt, schema, name, maxTokens, signal, images = [], limit = TIMEOUT_MS }) {
  const who = PROVIDER_NAME[cfg.provider] ?? t("MTA20.AI.Provider.TheAi");
  let res;
  // Abort on Cancel or after the timeout, whichever comes first.
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort("timeout"), limit);
  signal?.addEventListener("abort", () => ctrl.abort("cancel"), { once: true });
  const reasoning = cfg.provider === "openai" ? openaiReasoning(cfg) : grokReasoning(cfg);
  try {
    res = await fetch(`${cfg.url}/responses`, {
      method: "POST", signal: ctrl.signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.apiKey}` },
      body: JSON.stringify({
        model: cfg.model,
        max_output_tokens: maxTokens,
        input: [
          { role: "system", content: system.join("\n\n") },
          { role: "user", content: images.length
            ? [...images.map(u => ({ type: "input_image", image_url: u, detail: "high" })), { type: "input_text", text: [context, prompt].filter(Boolean).join("\n\n") }]
            : [context, prompt].filter(Boolean).join("\n\n") }
        ],
        text: { format: { type: "json_schema", name: name || "result", schema, strict: true } },
        ...(reasoning ? { reasoning: { effort: reasoning } } : {})
      })
    });
  } catch (err) {
    clearTimeout(timer);
    if (ctrl.signal.aborted) {
      if (ctrl.signal.reason === "cancel") throw new AiError(t("MTA20.AI.Error.Cancelled"), { kind: "cancelled" });
      throw new AiError(t("MTA20.AI.Error.TimeoutFaster", { who, minutes: minutes(limit) }), { kind: "timeout" });
    }
    throw new AiError(t("MTA20.AI.Error.NetworkCors", { who }), { kind: "network" });
  }
  const body = await res.json().catch(() => ({}));
  clearTimeout(timer);
  if (!res.ok) {
    const m = body?.error?.message ?? body?.error ?? res.statusText;
    { const c = creditError(who, res.status, body); if (c) throw c; }
    if (res.status === 401 || res.status === 403) throw new AiError(t("MTA20.AI.Error.KeyRejectedStatus", { who, status: res.status }), { kind: "auth" });
    if (res.status === 429) throw new AiError(t("MTA20.AI.Error.RateLimited", { who }), { kind: "rate" });
    throw new AiError(t("MTA20.AI.Error.HttpError", { who, status: res.status, message: typeof m === "string" ? m : JSON.stringify(m) }), { kind: res.status >= 500 ? "server" : "request", detail: body });
  }
  const text = body.output_text ?? (body.output ?? []).flatMap(o => o.content ?? []).filter(c => c.type === "output_text" || c.text).map(c => c.text).join("");
  const u = body.usage ?? {};
  // Grok: input_tokens includes cached tokens; output_tokens includes reasoning.
  const cached = u.input_tokens_details?.cached_tokens ?? 0;
  const usage = { input: Math.max(0, (u.input_tokens ?? 0) - cached), cached, cacheWrite: 0, output: u.output_tokens ?? 0,
    reasoning: u.output_tokens_details?.reasoning_tokens ?? 0 };
  // xAI reports its own charge in "ticks" (1e-10 USD) when available; otherwise estimate from the model's prices.
  const ticks = Number(u.cost_in_usd_ticks ?? u.costInUsdTicks);
  const cost = Number.isFinite(ticks) && ticks > 0 ? ticks / 1e10 : costOf(cfg.model, usage);
  return record({ data: parseJson(text), usage, cost, model: body.model ?? cfg.model, exact: Number.isFinite(ticks) && ticks > 0 });
}

/** OpenAI: reasoning effort for its reasoning models (GPT-5 family, o-series); others take none. */
function openaiReasoning(cfg) {
  return /^(gpt-5|o\d)/i.test(cfg.model) ? (cfg.effort || "low") : null;
}

/** Gemini JSON schema: the same shape, without additionalProperties (not accepted everywhere). */
function geminiSchema(x) {
  if (Array.isArray(x)) return x.map(geminiSchema);
  if (!x || typeof x !== "object") return x;
  const out = {};
  for (const [k, v] of Object.entries(x)) if (k !== "additionalProperties") out[k] = geminiSchema(v);
  return out;
}

/** Google Gemini: generateContent with a JSON response schema. */
async function callGemini(cfg, { system, context, prompt, schema, maxTokens, signal, images = [], limit = TIMEOUT_MS }) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort("timeout"), limit);
  signal?.addEventListener("abort", () => ctrl.abort("cancel"), { once: true });
  const budget = { low: 512, medium: 2048, high: 8192 }[cfg.effort || "low"];
  // Gemini 3 takes a thinking level; Gemini 2.5 a token budget. Older models take neither.
  const thinking = /gemini-3/i.test(cfg.model) ? { thinkingLevel: cfg.effort === "high" ? "high" : "low" } : /gemini-2\.5/i.test(cfg.model) ? { thinkingBudget: budget } : null;
  const parts = [...images.map(u => { const { media, data } = dataUrlParts(u); return { inlineData: { mimeType: media, data } }; }),
    ...(context ? [{ text: context }] : []), { text: prompt }];
  let res;
  try {
    res = await fetch(`${cfg.url}/models/${encodeURIComponent(cfg.model)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`, {
      method: "POST", signal: ctrl.signal, headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system.join("\n\n") }] },
        contents: [{ role: "user", parts }],
        generationConfig: { maxOutputTokens: maxTokens, responseMimeType: "application/json", responseJsonSchema: geminiSchema(schema),
          ...(thinking ? { thinkingConfig: thinking } : {}) }
      })
    });
  } catch (err) {
    clearTimeout(timer);
    if (ctrl.signal.aborted) {
      if (ctrl.signal.reason === "cancel") throw new AiError(t("MTA20.AI.Error.Cancelled"), { kind: "cancelled" });
      throw new AiError(t("MTA20.AI.Error.TimeoutFaster", { who: "Gemini", minutes: minutes(limit) }), { kind: "timeout" });
    }
    throw new AiError(t("MTA20.AI.Error.GeminiNetwork"), { kind: "network" });
  }
  const body = await res.json().catch(() => ({}));
  clearTimeout(timer);
  if (!res.ok) {
    const m = body?.error?.message ?? res.statusText;
    { const c = creditError("Gemini", res.status, body); if (c) throw c; }
    if (res.status === 400 && /API key/i.test(m)) throw new AiError(t("MTA20.AI.Error.GeminiKeyRejected"), { kind: "auth" });
    if (res.status === 401 || res.status === 403) throw new AiError(t("MTA20.AI.Error.KeyRejectedStatus", { who: "Gemini", status: res.status }), { kind: "auth" });
    if (res.status === 429) throw new AiError(t("MTA20.AI.Error.RateLimited", { who: "Gemini" }), { kind: "rate" });
    throw new AiError(t("MTA20.AI.Error.HttpError", { who: "Gemini", status: res.status, message: m }), { kind: res.status >= 500 ? "server" : "request", detail: body });
  }
  const cand = body.candidates?.[0];
  if (!cand) throw new AiError(body.promptFeedback?.blockReason ? t("MTA20.AI.Error.GeminiNoAnswerBlocked", { reason: body.promptFeedback.blockReason }) : t("MTA20.AI.Error.GeminiNoAnswer"), { kind: "refusal" });
  if (cand.finishReason === "MAX_TOKENS") throw new AiError(t("MTA20.AI.Error.Truncated"), { kind: "truncated" });
  if (/SAFETY|PROHIBITED|BLOCKLIST/.test(cand.finishReason ?? "")) throw new AiError(t("MTA20.AI.Error.GeminiDeclined"), { kind: "refusal" });
  const text = (cand.content?.parts ?? []).filter(p => p.text && !p.thought).map(p => p.text).join("");
  const u = body.usageMetadata ?? {};
  // Gemini: promptTokenCount includes cached tokens; thoughts are billed as output.
  const cached = u.cachedContentTokenCount ?? 0;
  const usage = { input: Math.max(0, (u.promptTokenCount ?? 0) - cached), cached, cacheWrite: 0,
    output: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0), reasoning: u.thoughtsTokenCount ?? 0 };
  return record({ data: parseJson(text), usage, cost: costOf(cfg.model, usage), model: body.modelVersion ?? cfg.model });
}

/**
 * Reasoning effort for Grok: the Effort setting when the model accepts it. The model list (Load models)
 * says which efforts a model supports; without a loaded list, the setting is sent to Grok 4-family models.
 */
function grokReasoning(cfg) {
  const want = cfg.effort || "low";
  const m = cachedModels("grok").find(x => x.id === cfg.model || x.aliases?.includes(cfg.model));
  if (Array.isArray(m?.efforts)) return m.efforts.includes(want) ? want : (m.efforts.includes("low") ? "low" : null);
  return /^grok-4/i.test(cfg.model) ? want : null;
}

function parseJson(text) {
  try { return JSON.parse(text); }
  catch { throw new AiError(t("MTA20.AI.Error.BadJson"), { kind: "parse", detail: text?.slice(0, 500) }); }
}

export function costOf(model, u) {
  const p = PRICES[model] ?? cachedModelPrice(model);
  if (!p || !u) return null;
  return ((u.input ?? 0) * p[0] + (u.output ?? 0) * p[1] + (u.cached ?? 0) * (p[2] ?? 0) + (u.cacheWrite ?? 0) * (p[3] ?? p[0])) / 1e6;
}

/** A finished request. (generateStructured and chatWithTools count it in the totals, with its provider and feature.) */
function record(r) { return r; }

const n = v => Number(v ?? 0).toLocaleString();
export const money = c => (c == null ? t("MTA20.AI.Usage.Unknown") : `$${c < 0.01 ? c.toFixed(4) : c.toFixed(c < 1 ? 3 : 2)}`);

/** Structured usage for display: lines of label/value plus a one-line summary. */
export function usageInfo(r) {
  if (!r?.usage) return null;
  const u = r.usage;
  const U = (key, data) => t(`MTA20.AI.Usage.${key}`, data);
  const input = n(u.input + u.cached + u.cacheWrite);
  const rows = [
    [U("Input"), `${U("Tokens", { n: input })}${u.cached ? ` ${U("FromCache", { n: n(u.cached) })}` : ""}${u.cacheWrite ? ` ${U("WrittenToCache", { n: n(u.cacheWrite) })}` : ""}`],
    [U("Output"), u.reasoning ? U("TokensReasoning", { n: n(u.output), reasoning: n(u.reasoning) }) : U("Tokens", { n: n(u.output) })],
    [U("EstimatedCost"), r.cost != null ? (r.exact ? U("BilledByXai", { cost: money(r.cost) }) : money(r.cost)) : U("UnknownCost")]
  ];
  return { model: r.model, rows, summary: U("Summary", { model: r.model, input, output: n(u.output), cost: r.cost != null ? money(r.cost) : U("CostUnknown") }) };
}

export function usageText(r) { return usageInfo(r)?.summary ?? ""; }

/** Cheap connectivity check used by the settings screen. */
export async function testConnection() {
  const r = await generateStructured({
    system: ["Reply with JSON only."], prompt: "Return {\"ok\": true}.",
    schema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false },
    name: "ping", maxTokens: 2000
  });
  return r;
}

/* ------------------------------------------------------------------ */
/*  Model lists                                                        */
/* ------------------------------------------------------------------ */

/** Models remembered from the last "Load models" for this provider (client setting). */
export function cachedModels(provider = aiConfig().provider) {
  const cache = game.settings.get("mta20", "aiModelCache") ?? {};
  return cache[provider]?.models ?? [];
}
function cachedModelPrice(model) {
  for (const list of Object.values(game.settings.get("mta20", "aiModelCache") ?? {})) {
    const m = list.models?.find(x => x.id === model || x.aliases?.includes(model));
    if (m?.price) return m.price;
  }
  return null;
}

/**
 * Ask the provider which models this key can use.
 * Anthropic: the SDK's models.list(). Grok: GET /language-models (text-output chat models only),
 * falling back to GET /models. Grok prices arrive in US cents per 100 million tokens.
 * @returns {Promise<{id, label, aliases?, price?}[]>}
 */
export async function listModels() {
  const cfg = aiConfig();
  if (!cfg.def) throw new AiError(t("MTA20.AI.Error.ChooseProvider"), { kind: "config" });
  if (!cfg.apiKey) throw new AiError(t("MTA20.AI.Error.EnterKey"), { kind: "config" });
  let models = [];
  if (cfg.provider === "anthropic") {
    const { sdk, client } = await anthropicClient(cfg);
    try {
      for await (const m of client.models.list({ limit: 100 })) models.push({ id: m.id, label: m.display_name ?? m.id, price: PRICES[m.id] ?? null });
    } catch (err) {
      if (err instanceof sdk.AuthenticationError) throw new AiError(t("MTA20.AI.Error.AnthropicKeyRejected"), { kind: "auth" });
      if (err instanceof sdk.APIConnectionError) throw new AiError(t("MTA20.AI.Error.NetworkPlain", { who: "Anthropic" }), { kind: "network" });
      throw new AiError(t("MTA20.AI.Error.ListAnthropic", { message: err.message }));
    }
  } else {
    const who = PROVIDER_NAME[cfg.provider] ?? t("MTA20.AI.Provider.TheAi");
    const gemini = cfg.provider === "gemini";
    const get = async path => {
      let res;
      const url = gemini ? `${cfg.url}${path}${path.includes("?") ? "&" : "?"}key=${encodeURIComponent(cfg.apiKey)}` : `${cfg.url}${path}`;
      try { res = await fetch(url, { headers: gemini ? {} : { Authorization: `Bearer ${cfg.apiKey}` } }); }
      catch { throw new AiError(t("MTA20.AI.Error.NetworkList", { who }), { kind: "network" }); }
      if (res.status === 401 || res.status === 403 || (gemini && res.status === 400)) throw new AiError(t("MTA20.AI.Error.KeyRejectedStatus", { who, status: res.status }), { kind: "auth" });
      if (!res.ok) return null;
      return res.json();
    };
    if (cfg.provider === "openai") {
      // OpenAI lists ids only (no prices): keep the chat and reasoning models.
      const all = await get("/models");
      if (!all?.data) throw new AiError(t("MTA20.AI.Error.NoModelList", { who: "OpenAI" }));
      models = all.data.map(m => m.id).filter(id => /^(gpt|o\d|chatgpt)/i.test(id) && !/image|audio|realtime|transcribe|tts|search|embedding|dall-e|whisper/i.test(id))
        .map(id => ({ id, aliases: [], label: id, vision: /^(gpt-4o|gpt-4\.1|gpt-5|o\d|chatgpt)/i.test(id), price: PRICES[id] ?? null }));
    } else if (gemini) {
      const all = await get("/models?pageSize=200");
      if (!all?.models) throw new AiError(t("MTA20.AI.Error.NoModelList", { who: "Gemini" }));
      models = all.models.filter(m => (m.supportedGenerationMethods ?? []).includes("generateContent") && /gemini/i.test(m.name) && !/image|tts|embedding|audio|live/i.test(m.name))
        .map(m => { const id = String(m.name).replace(/^models\//, ""); return { id, aliases: [], label: m.displayName && m.displayName !== id ? `${m.displayName} (${id})` : id, vision: true, price: PRICES[id] ?? null }; });
    }
    if (!models.length && !["openai", "gemini"].includes(cfg.provider)) {
    const perM = v => (typeof v === "number" ? v / 10000 : null); // cents per 100M tokens -> USD per 1M
    const lang = await get("/language-models");
    if (lang?.models) {
      models = lang.models.filter(m => !m.output_modalities || m.output_modalities.includes("text")).map(m => ({
        id: m.id, aliases: m.aliases ?? [], efforts: m.capabilities?.reasoning_effort ?? null, vision: !!m.input_modalities?.includes("image"),
        label: [m.id, m.aliases?.length ? t("MTA20.AI.Provider.Also", { names: m.aliases.join(", ") }) : "", m.input_modalities?.includes("image") ? t("MTA20.AI.Provider.Vision") : ""].filter(Boolean).join(" "),
        price: m.prompt_text_token_price != null ? [perM(m.prompt_text_token_price), perM(m.completion_text_token_price), perM(m.cached_prompt_text_token_price) ?? 0, 0] : null
      }));
    } else {
      const all = await get("/models");
      if (!all?.data) throw new AiError(t("MTA20.AI.Error.NoModelList", { who: "Grok" }));
      models = all.data.filter(m => !/imagine|image|video/i.test(m.id)).map(m => ({
        id: m.id, aliases: m.aliases ?? [], efforts: m.capabilities?.reasoning_effort ?? null, label: m.id + (m.aliases?.length ? ` ${t("MTA20.AI.Provider.Also", { names: m.aliases.join(", ") })}` : ""),
        price: m.prompt_text_token_price != null ? [perM(m.prompt_text_token_price), perM(m.completion_text_token_price), perM(m.cached_prompt_text_token_price) ?? 0, 0] : null
      }));
    }
  }
    }
  // Anthropic already lists newest first; sort the others newest-looking first.
  if (cfg.provider !== "anthropic") models.sort((a, b) => b.id.localeCompare(a.id, undefined, { numeric: true }));
  const cache = foundry.utils.deepClone(game.settings.get("mta20", "aiModelCache") ?? {});
  cache[cfg.provider] = { loaded: new Date().toISOString(), models };
  await game.settings.set("mta20", "aiModelCache", cache);
  return models;
}

/** Options for the model pull-down: loaded models, else the built-in suggestions. */
export function modelOptions(provider) {
  const loaded = cachedModels(provider);
  if (loaded.length) return { loaded: true, options: loaded.map(m => ({ id: m.id, label: m.price ? t("MTA20.AI.Provider.ModelPrice", { label: m.label, input: fmt(m.price[0]), output: fmt(m.price[1]) }) : m.label })) };
  return { loaded: false, options: Object.entries(PROVIDERS[provider]?.models ?? {}).map(([id, label]) => ({ id, label })) };
}
const fmt = n => (n == null ? "?" : n < 1 ? n.toFixed(2) : n.toFixed(n % 1 ? 2 : 0));

/* ------------------------------------------------------------------ */
/*  Conversations with tools (the co-GM)                               */
/* ------------------------------------------------------------------ */

/**
 * One model turn in a conversation where the model may call tools; the caller runs the tools and calls again.
 * The history is provider-neutral, so a session survives switching providers:
 *   { role: "user", text, images?: [dataURL] }
 *   { role: "assistant", text, calls: [{ id, name, args }], raw?: { provider, value } }   (raw: the provider's own reply,
 *     replayed as-is to the same provider so thinking blocks and Gemini's thought signatures go back unchanged)
 *   { role: "tool", id, name, result: string, images?: [dataURL] }
 * @param {object} o
 * @param {string[]} o.system
 * @param {object[]} o.history
 * @param {{name, description, parameters}[]} o.tools   parameters: JSON schema of an object
 * @returns {Promise<{text, calls, raw, usage, cost, model}>}
 */
export async function chatWithTools(opts) {
  assertAiAllowed("ai");   // (the Basic tier: no AI at all)
  assertSection("text");
  const feature = opts.feature || featureFromStack();
  const o = { ...opts, system: withLanguage(withEra(opts.system)) };
  const cfg = _textOverride ?? aiConfig();
  try { return track(await toolsWith(cfg, o), cfg, feature); }
  catch (err) {
    const alt = await offerTextProvider(err, cfg);
    if (!alt) throw err;
    return track(await toolsWith(alt, o), alt, feature);
  }
}

async function toolsWith(cfg, { system, history, tools, maxTokens = 4000, signal = null }) {
  if (!cfg.def) throw new AiError(t("MTA20.AI.Error.NoProvider"), { kind: "config" });
  if (!cfg.apiKey) throw new AiError(t("MTA20.AI.Error.NoKey"), { kind: "config" });
  const o = { system, history, tools, maxTokens, signal };
  if (cfg.provider === "anthropic") return toolsAnthropic(cfg, o);
  if (cfg.provider === "gemini") return toolsGemini(cfg, o);
  return toolsResponses(cfg, o);
}

/** Tool-call ids every provider accepts. */
const safeId = id => String(id ?? "").replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 60) || `call_${foundry.utils.randomID(8)}`;

/** Abort on Cancel or after the time limit. */
function deadline(signal, ms = TIMEOUT_MS) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort("timeout"), ms);
  signal?.addEventListener("abort", () => ctrl.abort("cancel"), { once: true });
  return { ctrl, done: () => clearTimeout(timer) };
}

function httpError(who, res, body) {
  const m = body?.error?.message ?? body?.error ?? res.statusText;
  const c = creditError(who, res.status, body); if (c) return c;
  if (res.status === 401 || res.status === 403) return new AiError(t("MTA20.AI.Error.KeyRejectedStatus", { who, status: res.status }), { kind: "auth" });
  if (res.status === 429) return new AiError(t("MTA20.AI.Error.RateLimited", { who }), { kind: "rate" });
  return new AiError(t("MTA20.AI.Error.HttpError", { who, status: res.status, message: typeof m === "string" ? m : JSON.stringify(m) }), { kind: res.status >= 500 ? "server" : "request", detail: body });
}

async function toolsAnthropic(cfg, { system, history, tools, maxTokens, signal }) {
  const { sdk, client } = await anthropicClient(cfg);
  const messages = [];
  const push = (role, blocks) => { const last = messages.at(-1); if (last?.role === role) last.content.push(...blocks); else messages.push({ role, content: [...blocks] }); };
  const img = u => { const { media, data } = dataUrlParts(u); return { type: "image", source: { type: "base64", media_type: media, data } }; };
  for (const h of history) {
    if (h.role === "user") push("user", [...(h.images ?? []).map(img), { type: "text", text: h.text || "…" }]);
    else if (h.role === "assistant") push("assistant", h.raw?.provider === "anthropic" ? h.raw.value
      : [...(h.text ? [{ type: "text", text: h.text }] : []), ...(h.calls ?? []).map(c => ({ type: "tool_use", id: safeId(c.id), name: c.name, input: c.args ?? {} }))]);
    else if (h.role === "tool") push("user", [{ type: "tool_result", tool_use_id: safeId(h.id), content: [{ type: "text", text: h.result || "{}" }, ...(h.images ?? []).map(img)] }]);
  }
  const params = {
    model: cfg.model, max_tokens: maxTokens,
    system: system.map((text, i) => ({ type: "text", text, ...(i === system.length - 1 ? { cache_control: { type: "ephemeral" } } : {}) })),
    tools: tools.map(t => ({ name: t.name, description: t.description, input_schema: t.parameters })),
    messages, output_config: { effort: cfg.effort }
  };
  let msg;
  try { msg = await client.messages.create(params, { signal, timeout: TIMEOUT_MS }); }
  catch (err) {
    if (err instanceof sdk.APIUserAbortError || signal?.aborted) throw new AiError(t("MTA20.AI.Error.Cancelled"), { kind: "cancelled" });
    if (err instanceof sdk.APIConnectionTimeoutError) throw new AiError(t("MTA20.AI.Error.Timeout", { who: "Anthropic", minutes: minutes(TIMEOUT_MS) }), { kind: "timeout" });
    { const c = anthropicCredit(err); if (c) throw c; }
    if (err instanceof sdk.AuthenticationError) throw new AiError(t("MTA20.AI.Error.AnthropicKeyRejected"), { kind: "auth" });
    if (err instanceof sdk.RateLimitError) throw new AiError(t("MTA20.AI.Error.RateLimited", { who: "Anthropic" }), { kind: "rate" });
    if (err instanceof sdk.InternalServerError) throw new AiError(t("MTA20.AI.Error.AnthropicServer"), { kind: "server" });
    if (err instanceof sdk.APIError) throw new AiError(t("MTA20.AI.Error.AnthropicError", { message: err.message }), { kind: "request" });
    throw err;
  }
  if (msg.stop_reason === "refusal") throw new AiError(t("MTA20.AI.Error.Declined"), { kind: "refusal" });
  const text = msg.content.filter(b => b.type === "text").map(b => b.text).join("");
  const calls = msg.content.filter(b => b.type === "tool_use").map(b => ({ id: b.id, name: b.name, args: b.input ?? {} }));
  const u = msg.usage ?? {};
  const usage = { input: u.input_tokens ?? 0, cached: u.cache_read_input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0, output: u.output_tokens ?? 0, reasoning: 0 };
  return record({ text, calls, raw: { provider: "anthropic", value: msg.content }, usage, cost: costOf(cfg.model, usage), model: msg.model ?? cfg.model });
}

/** Grok and OpenAI: the Responses API with function tools. */
async function toolsResponses(cfg, { system, history, tools, maxTokens, signal }) {
  const who = PROVIDER_NAME[cfg.provider] ?? t("MTA20.AI.Provider.TheAi");
  const input = [{ role: "system", content: system.join("\n\n") }];
  const userImages = (urls, text) => ({ role: "user", content: [...urls.map(u => ({ type: "input_image", image_url: u, detail: "high" })), { type: "input_text", text }] });
  let pending = [];   // pictures returned by tools, sent right after the block of tool results
  const flush = () => { if (pending.length) input.push(userImages(pending, "(Pictures returned by the tools above.)")); pending = []; };
  for (const h of history) {
    if (h.role !== "tool") flush();
    if (h.role === "user") input.push(h.images?.length ? userImages(h.images, h.text || "…") : { role: "user", content: h.text || "…" });
    else if (h.role === "assistant") {
      if (h.text) input.push({ role: "assistant", content: h.text });
      for (const c of h.calls ?? []) input.push({ type: "function_call", call_id: safeId(c.id), name: c.name, arguments: JSON.stringify(c.args ?? {}) });
    } else if (h.role === "tool") {
      input.push({ type: "function_call_output", call_id: safeId(h.id), output: h.result || "{}" });
      pending.push(...(h.images ?? []));
    }
  }
  flush();
  const reasoning = cfg.provider === "openai" ? openaiReasoning(cfg) : grokReasoning(cfg);
  const { ctrl, done } = deadline(signal);
  let res;
  try {
    res = await fetch(`${cfg.url}/responses`, {
      method: "POST", signal: ctrl.signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.apiKey}` },
      body: JSON.stringify({
        model: cfg.model, max_output_tokens: maxTokens, input,
        tools: tools.map(t => ({ type: "function", name: t.name, description: t.description, parameters: t.parameters, strict: false })),
        ...(reasoning ? { reasoning: { effort: reasoning } } : {})
      })
    });
  } catch (err) {
    done();
    if (ctrl.signal.aborted) throw new AiError(ctrl.signal.reason === "cancel" ? t("MTA20.AI.Error.Cancelled") : t("MTA20.AI.Error.Timeout", { who, minutes: minutes(TIMEOUT_MS) }), { kind: ctrl.signal.reason === "cancel" ? "cancelled" : "timeout" });
    throw new AiError(t("MTA20.AI.Error.NetworkPlain", { who }), { kind: "network" });
  }
  const body = await res.json().catch(() => ({}));
  done();
  if (!res.ok) throw httpError(who, res, body);
  const out = body.output ?? [];
  const text = out.filter(o => o.type === "message").flatMap(o => o.content ?? []).filter(c => c.type === "output_text" || c.text).map(c => c.text).join("") || body.output_text || "";
  const calls = out.filter(o => o.type === "function_call").map(o => {
    let args = {}; try { args = JSON.parse(o.arguments || "{}"); } catch { args = {}; }
    return { id: o.call_id ?? o.id, name: o.name, args };
  });
  const u = body.usage ?? {};
  const cached = u.input_tokens_details?.cached_tokens ?? 0;
  const usage = { input: Math.max(0, (u.input_tokens ?? 0) - cached), cached, cacheWrite: 0, output: u.output_tokens ?? 0, reasoning: u.output_tokens_details?.reasoning_tokens ?? 0 };
  const ticks = Number(u.cost_in_usd_ticks ?? u.costInUsdTicks);
  const cost = Number.isFinite(ticks) && ticks > 0 ? ticks / 1e10 : costOf(cfg.model, usage);
  return record({ text, calls, raw: null, usage, cost, model: body.model ?? cfg.model, exact: Number.isFinite(ticks) && ticks > 0 });
}

async function toolsGemini(cfg, { system, history, tools, maxTokens, signal }) {
  const contents = [];
  const push = (role, parts) => { const last = contents.at(-1); if (last?.role === role) last.parts.push(...parts); else contents.push({ role, parts: [...parts] }); };
  const img = u => { const { media, data } = dataUrlParts(u); return { inlineData: { mimeType: media, data } }; };
  for (const h of history) {
    if (h.role === "user") push("user", [...(h.images ?? []).map(img), { text: h.text || "…" }]);
    else if (h.role === "assistant") push("model", h.raw?.provider === "gemini" ? h.raw.value
      : [...(h.text ? [{ text: h.text }] : []), ...(h.calls ?? []).map(c => ({ functionCall: { name: c.name, args: c.args ?? {} } }))]);
    else if (h.role === "tool") {
      let response; try { response = { result: JSON.parse(h.result || "{}") }; } catch { response = { result: h.result }; }
      push("user", [{ functionResponse: { name: h.name, response } }, ...(h.images ?? []).map(img)]);
    }
  }
  const budget = { low: 512, medium: 2048, high: 8192 }[cfg.effort || "low"];
  const thinking = /gemini-3/i.test(cfg.model) ? { thinkingLevel: cfg.effort === "high" ? "high" : "low" } : /gemini-2\.5/i.test(cfg.model) ? { thinkingBudget: budget } : null;
  const { ctrl, done } = deadline(signal);
  let res;
  try {
    res = await fetch(`${cfg.url}/models/${encodeURIComponent(cfg.model)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`, {
      method: "POST", signal: ctrl.signal, headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system.join("\n\n") }] }, contents,
        tools: [{ functionDeclarations: tools.map(t => ({ name: t.name, description: t.description,
          ...(Object.keys(t.parameters?.properties ?? {}).length ? { parameters: geminiSchema(t.parameters) } : {}) })) }],
        generationConfig: { maxOutputTokens: maxTokens, ...(thinking ? { thinkingConfig: thinking } : {}) }
      })
    });
  } catch (err) {
    done();
    if (ctrl.signal.aborted) throw new AiError(ctrl.signal.reason === "cancel" ? t("MTA20.AI.Error.Cancelled") : t("MTA20.AI.Error.Timeout", { who: "Gemini", minutes: minutes(TIMEOUT_MS) }), { kind: ctrl.signal.reason === "cancel" ? "cancelled" : "timeout" });
    throw new AiError(t("MTA20.AI.Error.NetworkPlain", { who: "Gemini" }), { kind: "network" });
  }
  const body = await res.json().catch(() => ({}));
  done();
  if (!res.ok) throw httpError("Gemini", res, body);
  const cand = body.candidates?.[0];
  if (!cand) throw new AiError(body.promptFeedback?.blockReason ? t("MTA20.AI.Error.GeminiNoAnswerBlocked", { reason: body.promptFeedback.blockReason }) : t("MTA20.AI.Error.GeminiNoAnswer"), { kind: "refusal" });
  if (/SAFETY|PROHIBITED|BLOCKLIST/.test(cand.finishReason ?? "")) throw new AiError(t("MTA20.AI.Error.GeminiDeclined"), { kind: "refusal" });
  const parts = cand.content?.parts ?? [];
  const text = parts.filter(p => p.text && !p.thought).map(p => p.text).join("");
  const calls = parts.filter(p => p.functionCall).map((p, i) => ({ id: p.functionCall.id ?? `call_${i}_${foundry.utils.randomID(6)}`, name: p.functionCall.name, args: p.functionCall.args ?? {} }));
  const u = body.usageMetadata ?? {};
  const cached = u.cachedContentTokenCount ?? 0;
  const usage = { input: Math.max(0, (u.promptTokenCount ?? 0) - cached), cached, cacheWrite: 0,
    output: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0), reasoning: u.thoughtsTokenCount ?? 0 };
  return record({ text, calls, raw: { provider: "gemini", value: parts }, usage, cost: costOf(cfg.model, usage), model: body.modelVersion ?? cfg.model });
}

/* -------------------------------------------- */
/*  Another provider, when the chosen one fails  */
/* -------------------------------------------- */

/** Failures another provider might get past. Refusals are left out on purpose: those are the model's judgement. */
const SWITCHABLE = new Set(["credit", "rate", "server", "timeout"]);
/** A text provider the user chose for the rest of this session (until the page reloads); settings stay as they are. */
let _textOverride = null;
/** One question at a time: requests that fail together share the same dialog. */
const _asking = new Map(), _told = new Map();

/** The text providers (other than `current`) that this browser has a key for in any AI section, set up with their default model. */
async function otherTextProviders(current, effort) {
  const { voiceKey } = await import("./voice.mjs");
  return ["grok", "openai", "gemini"].filter(p => p !== current).map(p => ({ p, key: voiceKey(p) })).filter(x => x.key).map(({ p, key }) => ({
    provider: p, def: PROVIDERS[p], apiKey: key, url: PROVIDERS[p].url, model: PROVIDERS[p].model, lightModel: "", effort
  }));
}

/** After a text request fails: offer the other text providers this browser has keys for. Resolves to a config, or null. */
async function offerTextProvider(err, cfg) {
  if (!SWITCHABLE.has(err?.kind)) return null;
  const alts = await otherTextProviders(cfg.provider, cfg.effort);
  const choice = await offerProviderSwitch({ section: "text", what: t("MTA20.AI.Switch.ThisRequest"), err, current: PROVIDER_NAME[cfg.provider] ?? cfg.provider,
    alts: alts.map(a => ({ id: a.provider, label: PROVIDER_NAME[a.provider], detail: a.model })) });
  if (!choice) return null;
  const alt = alts.find(a => a.provider === choice.id);
  if (choice.session) _textOverride = alt;
  return alt;
}

/**
 * Ask whether to try another provider after a failure. It never switches by itself.
 * @param {object} o
 * @param {string} o.section   "text" or "pictures" (requests that fail together share one dialog per section)
 * @param {string} o.what      what is being retried, for the dialog
 * @param {Error}  o.err       the failure
 * @param {string} o.current   the provider that failed
 * @param {{id:string,label:string,detail?:string}[]} o.alts  providers with a key here
 * @returns {Promise<{id:string, session:boolean}|null>}
 */
export async function offerProviderSwitch({ section, what, err, current, alts }) {
  if (!alts.length || !globalThis.foundry?.applications?.api?.DialogV2) return null;
  const k = `${section}:${current}`;
  if (_asking.has(k)) return _asking.get(k);
  const esc = v => foundry.utils.escapeHTML(String(v ?? ""));
  // The AI Game Master playing unattended: nobody is at the Storyteller's browser to answer, and it never switches by
  // itself. The request fails as it would have; the Storyteller gets a note (once a minute at most) for later.
  const { aiGmUnattended, tellStoryteller } = await import("../apps/unattended.mjs");
  if (aiGmUnattended()) {
    if (Date.now() - (_told.get(k) ?? 0) > 60000) {
      _told.set(k, Date.now());
      await tellStoryteller(esc(t("MTA20.AI.Switch.Unattended", { provider: current, error: err.message, providers: alts.map(a => a.label).join(", ") }))).catch(() => {});
    }
    return null;
  }
  const why = ["credit", "rate", "server", "timeout"].includes(err.kind) ? err.kind : "failed";
  const S = (key, data) => t(`MTA20.AI.Switch.${key}`, data);
  const ask = foundry.applications.api.DialogV2.wait({
    window: { title: "MTA20.AI.Switch.Title", icon: "fa-solid fa-shuffle" }, classes: ["mta20", "mta-dialog"], rejectClose: false, position: { width: 560 },
    content: `<p>${S(`Why.${why}`, { provider: `<b>${esc(current)}</b>` })}</p><p class="mta-hint">${esc(err.message)}</p>
      <p>${S("AlsoHas", { providers: alts.map(a => `<b>${esc(a.label)}</b>${a.detail ? ` (${esc(a.detail)})` : ""}`).join(", "), what: esc(what) })}
      ${S("Billing")}</p>
      <label class="mta-check"><input type="checkbox" name="session"> ${S(section === "text" ? "KeepText" : "KeepPictures")}</label>`,
    buttons: [...alts.map((a, i) => ({ action: a.id, label: S("TryButton", { name: a.label }), icon: "fa-solid fa-rotate-right", default: i === 0,
      callback: (_e, btn) => ({ id: a.id, session: !!btn.form?.elements.session?.checked }) })),
      { action: "cancel", label: "MTA20.Common.Cancel", icon: "fa-solid fa-xmark", callback: () => null }]
  }).then(r => (r && typeof r === "object" ? r : null)).catch(() => null).finally(() => _asking.delete(k));
  _asking.set(k, ask);
  return ask;
}
