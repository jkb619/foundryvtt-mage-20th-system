/**
 * Text to speech, shared by "Read aloud" on narration cards (and later by NPC voices). Three providers:
 *  - xAI (Grok TTS): POST {url}/tts { text, voice_id, language, speed, output_format } → MP3 bytes. Voices from
 *    GET {url}/tts/voices. No delivery instructions; the voice and speed set the tone.
 *  - OpenAI: POST /audio/speech { model, voice, input, instructions, speed, response_format: "mp3" } → MP3 bytes.
 *    `instructions` steers accent, emotion and pace in plain words.
 *  - Google (Gemini TTS): :generateContent with responseModalities ["AUDIO"] and a prebuilt voice; the delivery notes
 *    go in front of the text ("Say in a ... voice: ..."). Answers 24 kHz 16-bit PCM, wrapped here as WAV.
 * The key is the Voice key, or a key for the same company from Text, Pictures or Video.
 */
import { aiConfig, AiError, PROVIDERS } from "./providers.mjs";
import { imageConfig } from "./images.mjs";
import { videoConfig } from "./video.mjs";
import { addSpeechUsage } from "./session-usage.mjs";

export const VOICE_PROVIDERS = {
  grok: { label: "xAI (Grok TTS)", url: PROVIDERS.grok.url, model: "", voice: "altair", instructions: false },
  openai: { label: "OpenAI", url: "https://api.openai.com/v1", model: "gpt-4o-mini-tts", voice: "onyx", instructions: true },
  gemini: { label: "Google (Gemini TTS)", url: "https://generativelanguage.googleapis.com/v1beta", model: "gemini-2.5-flash-preview-tts", voice: "Charon", instructions: true }
};
/** Voices to offer before the provider's list is loaded (OpenAI and Google publish fixed sets). */
export const KNOWN_VOICES = {
  grok: ["altair", "ara", "atlas", "aurora", "carina", "castor", "celeste", "cosmo", "eve", "helios", "helix", "iris", "kepler", "leo", "liora", "lumen", "luna", "lux", "naksh", "orion", "perseus", "rex", "rigel", "sal", "sirius", "ursa", "zagan", "zenith"],
  openai: ["alloy", "ash", "ballad", "cedar", "coral", "echo", "fable", "marin", "nova", "onyx", "sage", "shimmer", "verse"],
  gemini: ["Charon", "Kore", "Puck", "Fenrir", "Aoede", "Orus", "Leda", "Zephyr", "Algenib", "Enceladus", "Gacrux", "Sadachbia", "Schedar", "Umbriel"]
};
const S = k => { try { return game.settings.get("mta20", k); } catch { return ""; } };

export function registerVoiceSettings() {
  const reg = (k, o) => game.settings.register("mta20", k, { config: false, scope: "client", ...o });
  reg("aiVoiceProvider", { type: String, default: "" });
  reg("aiVoiceKey", { type: String, default: "" });
  reg("aiVoiceModel", { type: String, default: "" });
  reg("aiVoiceNarrator", { type: String, default: "" });
  reg("aiVoiceSpeed", { type: Number, default: 1 });
  reg("aiVoiceNotes", { type: String, default: "A calm, low storyteller's voice; measured pace; a little ominous; reads like an audiobook narrator." });
  reg("aiVoiceList", { type: Object, default: {} });
  // Read new narrations aloud as soon as they are written (Storyteller's browser; follows the narration audience).
  game.settings.register("mta20", "aiVoiceAuto", { scope: "world", config: false, type: Boolean, default: false });
}

/** The Voice settings: provider, key (falls back to the same company's key elsewhere), model, narrator voice, speed. */
export function voiceConfig() {
  const provider = S("aiVoiceProvider");
  const def = VOICE_PROVIDERS[provider] ?? null;
  const others = [aiConfig(), imageConfig(), videoConfig()];
  const apiKey = S("aiVoiceKey") || (def ? others.find(c => c.provider === provider && c.apiKey)?.apiKey ?? "" : "");
  const text = others[0];
  const base = provider === "grok" && text.provider === "grok" && text.url ? text.url : def?.url ?? "";
  return { provider, def, apiKey, url: base.replace(/\/+$/, ""), model: S("aiVoiceModel") || def?.model || "",
    voice: S("aiVoiceNarrator") || def?.voice || "", speed: Math.max(0.5, Math.min(2, Number(S("aiVoiceSpeed")) || 1)), notes: S("aiVoiceNotes") || "" };
}

/** True when text can be spoken: a voice provider and a key. */
export function voiceReady() { const c = voiceConfig(); return !!(c.def && c.apiKey); }

async function post(cfg, path, body, signal) {
  const gemini = cfg.provider === "gemini";
  const url = `${cfg.url}${path}${gemini ? `?key=${encodeURIComponent(cfg.apiKey)}` : ""}`;
  let res;
  try {
    res = await fetch(url, { method: "POST", signal, headers: { "Content-Type": "application/json", ...(gemini ? {} : { Authorization: `Bearer ${cfg.apiKey}` }) }, body: JSON.stringify(body) });
  } catch {
    if (signal?.aborted) throw new AiError("Cancelled.", { kind: "cancelled" });
    throw new AiError(`Could not reach ${cfg.def.label} (network, or the browser blocked it).`, { kind: "network" });
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const m = data?.error?.message ?? data?.error ?? res.statusText;
    if (res.status === 401 || res.status === 403) throw new AiError(`${cfg.def.label} rejected the voice key (${res.status}).`, { kind: "auth" });
    throw new AiError(`${cfg.def.label} voice error ${res.status}: ${typeof m === "string" ? m : JSON.stringify(m)}`, { kind: res.status === 429 ? "rate" : "request", detail: data });
  }
  return res;
}

/** 16-bit mono PCM (base64) to a WAV Blob. */
function pcmToWav(b64, rate = 24000) {
  const bin = atob(b64); const n = bin.length;
  const buf = new ArrayBuffer(44 + n); const v = new DataView(buf);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, "RIFF"); v.setUint32(4, 36 + n, true); str(8, "WAVE"); str(12, "fmt "); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, "data"); v.setUint32(40, n, true);
  const out = new Uint8Array(buf, 44); for (let i = 0; i < n; i++) out[i] = bin.charCodeAt(i);
  return new Blob([buf], { type: "audio/wav" });
}

/**
 * Speak a text. Options override the narrator settings (for NPC voices later).
 * @returns {Promise<{blob: Blob, ext: string}>}
 */
export async function speak(text, { voice = null, notes = null, speed = null, signal = null } = {}) {
  const cfg = voiceConfig();
  if (!cfg.def || !cfg.apiKey) throw new AiError("Reading aloud needs a voice provider and key: Game Settings → Configure AI Assistant → Voice.", { kind: "config" });
  const v = voice || cfg.voice, sp = speed ?? cfg.speed, how = (notes ?? cfg.notes).trim();
  const input = String(text ?? "").trim().slice(0, 4000);
  if (!input) throw new AiError("Nothing to read.", { kind: "request" });
  let blob, ext = "mp3";
  if (cfg.provider === "grok") {
    const res = await post(cfg, "/tts", { text: input, voice_id: v, language: "en", speed: sp, output_format: { codec: "mp3", sample_rate: 44100, bit_rate: 128000 } }, signal);
    blob = new Blob([await res.arrayBuffer()], { type: "audio/mpeg" });
  } else if (cfg.provider === "openai") {
    const res = await post(cfg, "/audio/speech", { model: cfg.model, voice: v, input, ...(how ? { instructions: how } : {}), speed: sp, response_format: "mp3" }, signal);
    blob = new Blob([await res.arrayBuffer()], { type: "audio/mpeg" });
  } else {
    const prompt = how ? `Read the following aloud. Delivery: ${how}${sp < 0.95 ? " Speak a little slowly." : sp > 1.05 ? " Speak a little quickly." : ""}\n\n${input}` : input;
    const res = await post(cfg, `/models/${cfg.model}:generateContent`, {
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: v } } } }
    }, signal);
    const data = await res.json();
    const part = (data?.candidates?.[0]?.content?.parts ?? []).find(p => p.inlineData?.data || p.inline_data?.data);
    const d = part?.inlineData ?? part?.inline_data;
    if (!d?.data) throw new AiError("Google returned no audio.", { kind: "request", detail: data });
    const rate = Number(String(d.mimeType ?? d.mime_type ?? "").match(/rate=(\d+)/)?.[1]) || 24000;
    blob = /wav|mpeg|mp3/.test(d.mimeType ?? "") ? new Blob([Uint8Array.from(atob(d.data), c => c.charCodeAt(0))], { type: d.mimeType }) : pcmToWav(d.data, rate);
    ext = /mpeg|mp3/.test(d.mimeType ?? "") ? "mp3" : "wav";
  }
  addSpeechUsage(input.length);
  return { blob, ext };
}

/** The voices this key can use (xAI lists them; OpenAI and Google have fixed sets). Cached per provider. */
export async function loadVoices() {
  const cfg = voiceConfig();
  let list = KNOWN_VOICES[cfg.provider] ?? [];
  if (cfg.provider === "grok" && cfg.apiKey) {
    const res = await fetch(`${cfg.url}/tts/voices`, { headers: { Authorization: `Bearer ${cfg.apiKey}` } }).catch(() => null);
    const data = res?.ok ? await res.json() : null;
    if (data?.voices?.length) list = data.voices.map(v => ({ id: v.voice_id, label: `${v.name ?? v.voice_id}${v.gender ? ` (${v.gender})` : ""}` }));
  }
  list = list.map(v => typeof v === "string" ? { id: v, label: v } : v);
  const cache = foundry.utils.deepClone(S("aiVoiceList") ?? {});
  cache[cfg.provider] = list;
  await game.settings.set("mta20", "aiVoiceList", cache);
  return list;
}

/** Voices to show in the settings for a provider. */
export function voiceOptions(provider) {
  const cached = S("aiVoiceList")?.[provider];
  return (cached?.length ? cached : (KNOWN_VOICES[provider] ?? []).map(id => ({ id, label: id })));
}
