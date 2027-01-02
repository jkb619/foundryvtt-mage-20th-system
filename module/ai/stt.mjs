/**
 * Speech to text (AI Assistant → Speech to text): turns a short recording into words, so a player can talk to the table
 * (and the co-GM) instead of typing. The Storyteller's browser does the transcribing, with its own key.
 *  - xAI:        POST {grok}/stt, multipart: options first, `file` last; model grok-voice-transcribe-2.0 → { text }. ~$0.10 an hour.
 *  - OpenAI:     POST https://api.openai.com/v1/audio/transcriptions, multipart: file, model (gpt-transcribe) → { text }.
 *                gpt-transcribe takes no single `language` field (it detects the language): the names and the language go
 *                in `prompt`. Older models (whisper-1, gpt-4o-*-transcribe; shut down 26 Feb 2027) take `language`.
 *                $0.0045 a minute (gpt-transcribe).
 *  - Gemini:     POST {gemini}/interactions { model: gemini-3.5-flash-lite, input: [text item, { type: "audio", data,
 *                mime_type }] } → the text item in steps[].content[]. Audio is 32 tokens a second at $0.30 per million.
 *  - ElevenLabs: POST https://api.elevenlabs.io/v1/speech-to-text, multipart: model_id (scribe_v2), file; xi-api-key → { text }.
 *                $0.20 an hour.
 * All four take the WebM/Opus audio browsers record. Anthropic's models don't take audio, so Claude isn't offered.
 * Keys come from the other AI sections (Text, Pictures, Video or Voice), as for music and sound effects.
 */
import { sectionOn, assertSection } from "./sections.mjs";
import { aiConfig, AiError, creditError, PROVIDERS } from "./providers.mjs";
import { voiceKey, VOICE_PROVIDERS } from "./voice.mjs";
import { addUsage, featureFromStack } from "./session-usage.mjs";
import { providerUrl } from "./defaults.mjs";
import { tierAllows, assertAiAllowed } from "../tiers.mjs";
import { t } from "../i18n.mjs";

export const STT_PROVIDERS = {
  grok: { get label() { return t("MTA20.Stt.Provider.Grok"); }, model: "grok-voice-transcribe-2.0", perHour: 0.10 },
  openai: { get label() { return t("MTA20.Stt.Provider.OpenAI"); }, model: "gpt-transcribe", perHour: 0.27 },
  // Audio only (32 tokens a second at $0.30 per million); the few words of text it writes back add a little.
  gemini: { get label() { return t("MTA20.Stt.Provider.Gemini"); }, model: "gemini-3.5-flash-lite", perHour: 0.035 },
  elevenlabs: { label: "ElevenLabs Scribe", model: "scribe_v2", perHour: 0.20 }
};
/** OpenAI's price per hour by model (pricing page, Dec 2026): the chosen model's, else the default's. */
const OPENAI_PER_HOUR = { "gpt-transcribe": 0.27, "gpt-4o-transcribe": 0.36, "gpt-4o-mini-transcribe": 0.18, "whisper-1": 0.36 };
export const sttPerHour = cfg => cfg.provider === "openai" ? (OPENAI_PER_HOUR[cfg.model] ?? null) : (cfg.model === cfg.def?.model ? cfg.def?.perHour ?? null : cfg.provider === "grok" || cfg.provider === "elevenlabs" ? cfg.def?.perHour ?? null : null);
const S = k => { try { return game.settings.get("mta20", k); } catch { return ""; } };

export function registerSttSettings() {
  const reg = (k, o) => game.settings.register("mta20", k, { config: false, scope: "client", ...o });
  reg("aiSttProvider", { type: String, default: "" });
  reg("aiSttModel", { type: String, default: "" });
  reg("aiSttKey", { type: String, default: "" });   // the section's own key (never another section's)
  // ISO 639-1 (en, de, fr…); empty lets the provider detect it.
  reg("aiSttLanguage", { type: String, default: "en" });
}

/** Where each company's key came from, for the settings window. */
const KEY_NOTES = { grok: "MTA20.Stt.KeyNote.Grok", openai: "MTA20.Stt.KeyNote.OpenAI", gemini: "MTA20.Stt.KeyNote.Gemini", elevenlabs: "MTA20.Stt.KeyNote.ElevenLabs" };
export const sttKeyNote = p => KEY_NOTES[p] ? t(KEY_NOTES[p]) : "";

export function sttConfig() {
  const provider = S("aiSttProvider"), def = STT_PROVIDERS[provider] ?? null;
  const text = aiConfig();
  // xAI follows the text model's address when that's xAI too (a proxy, or the test's mock).
  const url = provider === "grok" ? (text.provider === "grok" && text.url ? text.url : providerUrl("grok", PROVIDERS.grok.url))
    : VOICE_PROVIDERS[provider] ? providerUrl(provider, VOICE_PROVIDERS[provider].url) : "";
  return { provider, def, apiKey: def ? S("aiSttKey") || "" : "", url: String(url).replace(/\/+$/, ""), model: S("aiSttModel") || def?.model || "",
    language: String(S("aiSttLanguage") ?? "").trim().toLowerCase() };
}
export const sttReady = () => { if (!tierAllows("stt") || !sectionOn("stt")) return false; const c = sttConfig(); return !!(c.def && c.apiKey); };

const b64 = async blob => { const buf = new Uint8Array(await blob.arrayBuffer()); let s = ""; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000)); return btoa(s); };
const baseType = blob => String(blob.type || "audio/webm").split(";")[0];
const ext = blob => ({ "audio/webm": "webm", "audio/ogg": "ogg", "audio/mp4": "m4a", "audio/mpeg": "mp3", "audio/wav": "wav" }[baseType(blob)] ?? "webm");

async function send(url, init, label, signal) {
  let res;
  try { res = await fetch(url, { method: "POST", signal, ...init }); }
  catch { if (signal?.aborted) throw new AiError(t("MTA20.Stt.Error.Cancelled"), { kind: "cancelled" }); throw new AiError(t("MTA20.Stt.Error.Unreachable", { provider: label }), { kind: "network" }); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const m = data?.detail?.message ?? data?.detail?.[0]?.msg ?? data?.detail ?? data?.error?.message ?? data?.error ?? res.statusText;
    { const c = creditError(label, res.status, data); if (c) throw c; }
    throw new AiError(t("MTA20.Stt.Error.Request", { provider: label, status: res.status, message: typeof m === "string" ? m : JSON.stringify(m) }), { kind: res.status === 401 || res.status === 403 ? "auth" : res.status === 429 ? "rate" : "request", detail: data });
  }
  return data;
}

/**
 * The words in a recording.
 * @param {Blob} blob     audio (WebM/Opus from MediaRecorder, or ogg, m4a, mp3, wav)
 * @param {object} [o]
 * @param {number} [o.seconds]  its length, for the cost
 * @param {string[]} [o.hints]  words it should listen for (the characters' names: invented names are easily misheard)
 * @param {AbortSignal} [o.signal]
 * @returns {Promise<string>}
 */
export async function transcribe(blob, { seconds = null, signal, hints = [], cfg = sttConfig() } = {}) {
  assertAiAllowed("stt");   // (the Basic tier: no AI at all)
  assertSection("stt");
  hints = [...new Set(hints.map(h => String(h ?? "").trim()).filter(h => h.length >= 2))].slice(0, 40);
  const feature = featureFromStack();
  if (!cfg.def) throw new AiError(t("MTA20.Stt.Error.NoProvider"), { kind: "config" });
  if (!cfg.apiKey) throw new AiError(t("MTA20.Stt.Error.NeedsKey", { key: sttKeyNote(cfg.provider) }), { kind: "config" });
  const label = cfg.def.label;
  let text = "";
  if (cfg.provider === "gemini") {
    const ask = `Transcribe this recording exactly as spoken${cfg.language ? ` (language: ${cfg.language})` : ""}.${hints.length ? ` Names that may be said: ${hints.join(", ")}.` : ""} Reply with the words only: no quotes, labels or notes. If nothing is said, reply with nothing.`;
    const audio = { mime_type: baseType(blob), data: await b64(blob) };
    if (/^gemini-2\.5-/i.test(cfg.model)) {
      // Gemini 2.5 models: :generateContent.
      const data = await send(`${cfg.url}/models/${cfg.model}:generateContent`, {
        headers: { "Content-Type": "application/json", "x-goog-api-key": cfg.apiKey },
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ inline_data: audio }, { text: ask }] }], generationConfig: { temperature: 0 } })
      }, label, signal);
      text = (data.candidates?.[0]?.content?.parts ?? []).map(p => p.text ?? "").join("");
    } else {
      const data = await send(`${cfg.url}/interactions`, {
        headers: { "Content-Type": "application/json", "x-goog-api-key": cfg.apiKey },
        body: JSON.stringify({ model: cfg.model, input: [{ type: "text", text: ask }, { type: "audio", ...audio }] })
      }, label, signal);
      text = data.output_text ?? (data.steps ?? []).filter(st => st.type === "model_output").flatMap(st => st.content ?? []).filter(c => c.type === "text").map(c => c.text).join("");
    }
  } else {
    const form = new FormData();
    if (cfg.provider === "elevenlabs") {
      form.append("model_id", cfg.model);
      if (cfg.language) form.append("language_code", cfg.language);
      form.append("tag_audio_events", "false");
    } else {
      form.append("model", cfg.model);
      // gpt-transcribe detects the language and takes no `language` field: it goes in the prompt instead.
      const oneLanguage = !(cfg.provider === "openai" && /^gpt-transcribe/.test(cfg.model));
      if (cfg.language && oneLanguage) form.append("language", cfg.language);
      // xAI: key terms to listen for; OpenAI: a prompt with the names in it.
      if (cfg.provider === "grok") for (const h of hints) form.append("keyterm", h);
      else if (hints.length || (cfg.language && !oneLanguage)) form.append("prompt", [cfg.language && !oneLanguage ? `Language: ${cfg.language}.` : "", hints.length ? `Names: ${hints.join(", ")}.` : ""].filter(Boolean).join(" "));
    }
    // xAI wants the file last.
    form.append("file", blob, `speech.${ext(blob)}`);
    const path = cfg.provider === "grok" ? "/stt" : cfg.provider === "openai" ? "/audio/transcriptions" : "/speech-to-text";
    const headers = cfg.provider === "elevenlabs" ? { "xi-api-key": cfg.apiKey } : { Authorization: `Bearer ${cfg.apiKey}` };
    const data = await send(`${cfg.url}${path}`, { headers, body: form }, label, signal);
    text = data.text ?? data.transcripts?.map(t => t.text).join(" ") ?? "";
    if (seconds == null && Number(data.duration)) seconds = Number(data.duration);
    if (seconds == null && data.usage?.type === "duration" && Number(data.usage.seconds)) seconds = Number(data.usage.seconds);
  }
  const rate = sttPerHour(cfg);
  addUsage({ provider: cfg.provider, feature, cost: rate != null && seconds != null ? rate * seconds / 3600 : null });
  return String(text).trim();
}

/** Can this page use the microphone? (Browsers allow it only on https or localhost.) */
export function micProblem() {
  if (!window.isSecureContext) return t("MTA20.Stt.Mic.Insecure");
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") return t("MTA20.Stt.Mic.Unsupported");
  return "";
}

/**
 * Record from the microphone until stopped (or `maxSeconds`).
 * @returns {{ stop: () => Promise<{blob: Blob, seconds: number}>, cancel: () => void }}
 */
export async function startRecording({ maxSeconds = 30 } = {}) {
  const problem = micProblem(); if (problem) throw new AiError(problem, { kind: "config" });
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const type = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/webm", "audio/mp4"].find(t => MediaRecorder.isTypeSupported?.(t)) ?? "";
  const rec = new MediaRecorder(stream, type ? { mimeType: type } : {});
  const chunks = [], t0 = performance.now();
  rec.ondataavailable = e => { if (e.data?.size) chunks.push(e.data); };
  const done = new Promise(resolve => { rec.onstop = () => { stream.getTracks().forEach(t => t.stop()); resolve(); }; });
  rec.start(250);
  const timer = setTimeout(() => { if (rec.state === "recording") rec.stop(); }, maxSeconds * 1000);
  return {
    async stop() {
      clearTimeout(timer); if (rec.state === "recording") rec.stop(); await done;
      return { blob: new Blob(chunks, { type: rec.mimeType || type || "audio/webm" }), seconds: (performance.now() - t0) / 1000 };
    },
    cancel() { clearTimeout(timer); chunks.length = 0; if (rec.state === "recording") rec.stop(); }
  };
}
