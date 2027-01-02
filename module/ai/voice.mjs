/**
 * Text to speech, shared by "Read aloud" on narration cards and NPC voices. Any of four providers can have a key at
 * the same time; the narrator uses one of them, and each character's voice may come from any provider with a key.
 *  - xAI (Grok TTS): POST {url}/tts { text, voice_id, language, speed, output_format } → MP3. Voices: GET /tts/voices.
 *    No delivery instructions; the voice and speed set the tone.
 *  - OpenAI: POST /audio/speech { model, voice, input, instructions, speed, response_format: "mp3" } → MP3.
 *    `instructions` steers accent, emotion and pace in plain words.
 *    OpenAI shuts the Speech API's models down on 6 January 2027 (its successor runs only over the Realtime API).
 *  - Google (Gemini TTS): gemini-3.8-flash-tts through the Interactions API: POST /interactions { model, input:
 *    [{ type: "user_input", content: [{ type: "text", text, annotations: [{ type: "speech_metadata", style }] }] }],
 *    response_format: { type: "audio" }, generation_config: { speech_config: [{ voice }] } } → a WAV (24 kHz, 16-bit)
 *    in steps[].content[]. The delivery notes are the style; there's no speed setting, so pace goes in the style too.
 *    The older gemini-2.5-*-preview-tts models (shut down 30 January 2027) still use :generateContent.
 *    Voice design: POST /voices { store, voice: { model, type: "prompted", display_name, prompted: { input } } } →
 *    { id: "voice_…", sample_audio }; the id is then used as the voice. DELETE /voices/{id} removes one.
 *  - ElevenLabs: POST /text-to-speech/{voice_id}?output_format=mp3_44100_128 (header xi-api-key) { text, model_id,
 *    voice_settings } → MP3. Voices (with accent, age and gender labels): GET /voices.
 * Each provider's key is its Voice key, or a key for the same company from Text, Pictures or Video.
 */
import { sectionOn, assertSection } from "./sections.mjs";
import { aiConfig, AiError, PROVIDERS, creditError } from "./providers.mjs";
import { findPart } from "./images.mjs";
import { addUsage, featureFromStack } from "./session-usage.mjs";
import { sectionKeyFor, providerUrl } from "./defaults.mjs";
import { tierAllows, assertAiAllowed } from "../tiers.mjs";
import { t } from "../i18n.mjs";

export const VOICE_PROVIDERS = {
  grok: { get label() { return t("MTA20.Voice.Provider.Grok"); }, short: "xAI", url: PROVIDERS.grok.url, model: "", voice: "altair", instructions: false, keyHint: "xai-…" },
  openai: { label: "OpenAI", short: "OpenAI", url: "https://api.openai.com/v1", model: "gpt-4o-mini-tts", voice: "onyx", instructions: true, keyHint: "sk-…" },
  gemini: { get label() { return t("MTA20.Voice.Provider.Gemini"); }, short: "Gemini", url: "https://generativelanguage.googleapis.com/v1beta", model: "gemini-3.8-flash-tts", voice: "Charon", instructions: true, keyHint: "AIza…" },
  elevenlabs: { label: "ElevenLabs", short: "ElevenLabs", url: "https://api.elevenlabs.io/v1", model: "eleven_multilingual_v2", voice: "", instructions: false, keyHint: "sk_…" }
};
/** Voices offered before a provider's list is loaded (OpenAI and Google publish fixed sets). Labels help the AI choose. */
export const KNOWN_VOICES = {
  grok: ["altair", "ara", "atlas", "aurora", "carina", "castor", "celeste", "cosmo", "eve", "helios", "helix", "iris", "kepler", "leo", "liora", "lumen", "luna", "lux", "naksh", "orion", "perseus", "rex", "rigel", "sal", "sirius", "ursa", "zagan", "zenith"],
  openai: [["alloy", "neutral, balanced"], ["ash", "male, warm, clear"], ["ballad", "male, soft, emotive"], ["cedar", "male, deep, natural"], ["coral", "female, warm, friendly"],
    ["echo", "male, smooth"], ["fable", "male, British, storyteller"], ["marin", "female, natural, expressive"], ["nova", "female, bright, youthful"], ["onyx", "male, deep, authoritative"],
    ["sage", "female, calm, thoughtful"], ["shimmer", "female, soft, airy"], ["verse", "male, expressive, versatile"]],
  gemini: [["Zephyr", "bright"], ["Puck", "upbeat"], ["Charon", "informative, deep"], ["Kore", "firm"], ["Fenrir", "excitable"], ["Leda", "youthful"], ["Orus", "firm"],
    ["Aoede", "breezy"], ["Callirrhoe", "easy-going"], ["Autonoe", "bright"], ["Enceladus", "breathy"], ["Iapetus", "clear"], ["Umbriel", "easy-going"], ["Algieba", "smooth"],
    ["Despina", "smooth"], ["Erinome", "clear"], ["Algenib", "gravelly"], ["Rasalgethi", "informative"], ["Laomedeia", "upbeat"], ["Achernar", "soft"], ["Alnilam", "firm"],
    ["Schedar", "even"], ["Gacrux", "mature"], ["Pulcherrima", "forward"], ["Achird", "friendly"], ["Zubenelgenubi", "casual"], ["Vindemiatrix", "gentle"],
    ["Sadachbia", "lively"], ["Sadaltager", "knowledgeable"], ["Sulafat", "warm"]],
  elevenlabs: []
};
const S = k => { try { return game.settings.get("mta20", k); } catch { return ""; } };

export function registerVoiceSettings() {
  const reg = (k, o) => game.settings.register("mta20", k, { config: false, scope: "client", ...o });
  reg("aiVoiceProvider", { type: String, default: "" });          // the narrator's provider
  reg("aiVoiceKey", { type: String, default: "" });               // older single key (for aiVoiceProvider)
  for (const p of Object.keys(VOICE_PROVIDERS)) reg(`aiVoiceKey_${p}`, { type: String, default: "" });
  reg("aiVoiceModel", { type: String, default: "" });
  reg("aiVoiceModels", { type: Object, default: {} });            // model per provider
  reg("aiVoiceNarrator", { type: String, default: "" });
  reg("aiVoiceSpeed", { type: Number, default: 1 });
  reg("aiVoiceNotes", { type: String, default: "A calm, low storyteller's voice; measured pace; a little ominous; reads like an audiobook narrator." });
  reg("aiVoiceList", { type: Object, default: {} });
  // Read new narrations aloud as soon as they are written (Storyteller's browser; follows the narration audience).
  game.settings.register("mta20", "aiVoiceAuto", { scope: "world", config: false, type: Boolean, default: false });
  // Characters the AI creates get a voice: "pick" (a voice from the lists, with delivery notes), "design" (a new
  // ElevenLabs voice, when there is an ElevenLabs key; otherwise pick), or "off". This browser's keys make them.
  game.settings.register("mta20", "aiVoiceForNew", { scope: "client", config: false, type: String, default: "pick" });
}

/** The key for a provider under Voice: its own key there (or the older single key for the narrator's provider). */
export function voiceKey(provider) {
  if (!VOICE_PROVIDERS[provider]) return "";
  return sectionKeyFor("voice", provider);
}

/**
 * Estimated price of speaking `chars` characters, in dollars (published prices, Dec 2026), or null when unknown.
 * xAI and OpenAI tts-1 $15 per million characters; ElevenLabs $0.08 per 1,000 (Flash and Turbo $0.04); Gemini 3.8
 * Flash TTS about $0.0045 per 10 s of speech from 2027 (Flash-Lite $0.003), at about 15 characters a second.
 */
export function speechCost(provider, model, chars) {
  const n = Math.max(0, Number(chars) || 0);
  if (provider === "grok") return n * 15 / 1e6;
  if (provider === "openai") return /^tts-1$/.test(model) ? n * 15 / 1e6 : /^tts-1-hd$/.test(model) ? n * 30 / 1e6 : null;
  if (provider === "elevenlabs") return n * (/flash|turbo/i.test(model) ? 0.04 : 0.08) / 1000;
  if (provider === "gemini") { const per10 = /gemini-3\.8-flash-lite-tts/.test(model) ? 0.003 : /gemini-3\.8-flash-tts/.test(model) ? 0.0045 : null; return per10 == null ? null : per10 * n / 150; }
  return null;
}

/** Settings for one provider (default: the narrator's), with the narrator's voice, speed and notes. */
export function voiceConfig(provider = S("aiVoiceProvider")) {
  const def = VOICE_PROVIDERS[provider] ?? null;
  const text = aiConfig();
  const base = provider === "grok" && text.provider === "grok" && text.url ? text.url : providerUrl(provider, def?.url ?? "");
  const narrator = provider === S("aiVoiceProvider");
  const model = S("aiVoiceModels")?.[provider] || (narrator ? S("aiVoiceModel") : "") || def?.model || "";
  return { provider, def, apiKey: voiceKey(provider), url: base.replace(/\/+$/, ""), model,
    voice: (narrator && S("aiVoiceNarrator")) || def?.voice || voiceOptions(provider)[0]?.id || "",
    speed: Math.max(0.5, Math.min(2, Number(S("aiVoiceSpeed")) || 1)), notes: S("aiVoiceNotes") || "" };
}

/** Providers that have a key, narrator's first. */
export function voiceProviders() {
  if (!tierAllows("ai") || !sectionOn("voice")) return [];
  const n = S("aiVoiceProvider");
  return Object.keys(VOICE_PROVIDERS).filter(p => voiceKey(p)).sort((a, b) => (b === n) - (a === n));
}

/** True when the narrator can speak. */
export function voiceReady() { if (!tierAllows("ai") || !sectionOn("voice")) return false; const c = voiceConfig(); return !!(c.def && c.apiKey); }
/** True when any provider can speak (for character voices). */
export function anyVoiceReady() { return voiceProviders().length > 0; }

async function post(cfg, path, body, signal) {
  const gemini = cfg.provider === "gemini", eleven = cfg.provider === "elevenlabs";
  const url = `${cfg.url}${path}${gemini ? `${path.includes("?") ? "&" : "?"}key=${encodeURIComponent(cfg.apiKey)}` : ""}`;
  const auth = gemini ? {} : eleven ? { "xi-api-key": cfg.apiKey } : { Authorization: `Bearer ${cfg.apiKey}` };
  let res;
  try {
    res = await fetch(url, { method: "POST", signal, headers: { "Content-Type": "application/json", ...auth }, body: JSON.stringify(body) });
  } catch {
    if (signal?.aborted) throw new AiError(t("MTA20.Voice.Error.Cancelled"), { kind: "cancelled" });
    throw new AiError(t("MTA20.Voice.Error.Unreachable", { provider: cfg.def.label }), { kind: "network" });
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const m = data?.error?.message ?? data?.detail?.message ?? data?.detail ?? data?.error ?? res.statusText;
    { const c = creditError(cfg.def.label, res.status, data); if (c) throw c; }
    if (res.status === 401 || res.status === 403) throw new AiError(t("MTA20.Voice.Error.KeyRejected", { provider: cfg.def.label, status: res.status, message: typeof m === "string" ? m : JSON.stringify(m) }), { kind: "auth" });
    throw new AiError(t("MTA20.Voice.Error.Request", { provider: cfg.def.label, status: res.status, message: typeof m === "string" ? m : JSON.stringify(m) }), { kind: res.status === 429 ? "rate" : "request", detail: data });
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
 * Speak a text. With no options it uses the narrator; a character passes its provider, voice, notes and speed.
 * @returns {Promise<{blob: Blob, ext: string}>}
 */
export async function speak(text, { provider = null, voice = null, notes = null, speed = null, signal = null, feature = null } = {}) {
  assertAiAllowed("ai");   // (the Basic tier: no AI at all)
  assertSection("voice");
  feature ||= featureFromStack();
  const cfg = voiceConfig(provider || S("aiVoiceProvider"));
  if (!cfg.def || !cfg.apiKey) throw new AiError(cfg.def ? t("MTA20.Voice.Error.NeedsKey", { provider: cfg.def.label }) : t("MTA20.Voice.Error.NeedsProviderKey"), { kind: "config" });
  const v = voice || cfg.voice, sp = speed ?? cfg.speed, how = String(notes ?? cfg.notes ?? "").trim();
  if (!v) throw new AiError(t("MTA20.Voice.Error.ChooseVoice", { provider: cfg.def.label }), { kind: "config" });
  const input = String(text ?? "").trim().slice(0, 4000);
  if (!input) throw new AiError(t("MTA20.Voice.Error.NothingToRead"), { kind: "request" });
  let blob, ext = "mp3";
  if (cfg.provider === "grok") {
    const res = await post(cfg, "/tts", { text: input, voice_id: v, language: "en", speed: sp, output_format: { codec: "mp3", sample_rate: 44100, bit_rate: 128000 } }, signal);
    blob = new Blob([await res.arrayBuffer()], { type: "audio/mpeg" });
  } else if (cfg.provider === "openai") {
    const res = await post(cfg, "/audio/speech", { model: cfg.model, voice: v, input, ...(how ? { instructions: how } : {}), speed: sp, response_format: "mp3" }, signal);
    blob = new Blob([await res.arrayBuffer()], { type: "audio/mpeg" });
  } else if (cfg.provider === "elevenlabs") {
    const res = await post(cfg, `/text-to-speech/${encodeURIComponent(v)}?output_format=mp3_44100_128`, {
      text: input, model_id: cfg.model, voice_settings: { stability: 0.45, similarity_boost: 0.8, style: 0.3, use_speaker_boost: true, speed: Math.max(0.7, Math.min(1.2, sp)) } }, signal);
    blob = new Blob([await res.arrayBuffer()], { type: "audio/mpeg" });
  } else if (!/^gemini-2\.5-/i.test(cfg.model)) {
    // Gemini 3.8 TTS: the Interactions API; delivery and pace are the turn's style.
    const pace = sp < 0.95 ? "Speak a little slowly." : sp > 1.05 ? "Speak a little quickly." : "";
    const style = [how, pace].filter(Boolean).join(" ");
    const res = await post(cfg, "/interactions", { model: cfg.model,
      input: [{ type: "user_input", content: [{ type: "text", text: input, ...(style ? { annotations: [{ type: "speech_metadata", style }] } : {}) }] }],
      response_format: { type: "audio" }, generation_config: { speech_config: [{ voice: v }] } }, signal);
    const data = await res.json();
    const d = findPart(data?.steps ?? data, "audio") ?? findPart(data, "audio");
    if (!d?.data) throw new AiError(t("MTA20.Voice.Error.GoogleNoAudio"), { kind: "request", detail: data });
    const mime = d.mime_type ?? d.mimeType ?? "audio/wav";
    blob = /l16|pcm/i.test(mime) ? pcmToWav(d.data, Number(mime.match(/rate=(\d+)/)?.[1]) || 24000) : new Blob([Uint8Array.from(atob(d.data), c => c.charCodeAt(0))], { type: /mpeg|mp3/.test(mime) ? "audio/mpeg" : "audio/wav" });
    ext = /mpeg|mp3/.test(mime) ? "mp3" : "wav";
  } else {
    const prompt = how ? `Read the following aloud. Delivery: ${how}${sp < 0.95 ? " Speak a little slowly." : sp > 1.05 ? " Speak a little quickly." : ""}\n\n${input}` : input;
    const res = await post(cfg, `/models/${cfg.model}:generateContent`, {
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: v } } } }
    }, signal);
    const data = await res.json();
    const part = (data?.candidates?.[0]?.content?.parts ?? []).find(p => p.inlineData?.data || p.inline_data?.data);
    const d = part?.inlineData ?? part?.inline_data;
    if (!d?.data) throw new AiError(t("MTA20.Voice.Error.GoogleNoAudio"), { kind: "request", detail: data });
    const mime = d.mimeType ?? d.mime_type ?? "";
    const rate = Number(mime.match(/rate=(\d+)/)?.[1]) || 24000;
    blob = /wav|mpeg|mp3/.test(mime) ? new Blob([Uint8Array.from(atob(d.data), c => c.charCodeAt(0))], { type: mime }) : pcmToWav(d.data, rate);
    ext = /mpeg|mp3/.test(mime) ? "mp3" : "wav";
  }
  addUsage({ provider: cfg.provider, feature, cost: speechCost(cfg.provider, cfg.model, input.length), speech: 1 });
  return { blob, ext };
}

/** Ask a provider for its voices (xAI and ElevenLabs list them; OpenAI and Google have fixed sets). Cached. */
export async function loadVoices(provider = S("aiVoiceProvider")) {
  const cfg = voiceConfig(provider);
  let list = null;
  if (provider === "grok" && cfg.apiKey) {
    const res = await fetch(`${cfg.url}/tts/voices`, { headers: { Authorization: `Bearer ${cfg.apiKey}` } }).catch(() => null);
    const data = res?.ok ? await res.json() : null;
    if (data?.voices?.length) list = data.voices.map(v => ({ id: v.voice_id, label: `${v.name ?? v.voice_id}${v.gender ? ` (${v.gender})` : ""}` }));
  } else if (provider === "elevenlabs" && cfg.apiKey) {
    const res = await fetch(`${cfg.url}/voices`, { headers: { "xi-api-key": cfg.apiKey } }).catch(() => null);
    if (res && !res.ok) throw new AiError(t("MTA20.Voice.Error.ElevenLabsNoList", { status: res.status }), { kind: res.status === 401 ? "auth" : "request" });
    const data = res?.ok ? await res.json() : null;
    list = (data?.voices ?? []).map(v => {
      const l = v.labels ?? {};
      const bits = [l.gender, l.age, l.accent, l.description ?? l.descriptive, l.use_case ?? l.use_case].filter(Boolean).join(", ");
      return { id: v.voice_id, label: `${v.name}${bits ? ` (${bits})` : ""}` };
    });
  }
  list ??= voiceOptions(provider);
  const cache = foundry.utils.deepClone(S("aiVoiceList") ?? {});
  cache[provider] = list;
  await game.settings.set("mta20", "aiVoiceList", cache);
  return list;
}

/** Voices to show for a provider ({id, label}). */
export function voiceOptions(provider) {
  const cached = S("aiVoiceList")?.[provider];
  if (cached?.length) return cached;
  return (KNOWN_VOICES[provider] ?? []).map(v => Array.isArray(v) ? { id: v[0], label: `${v[0]} (${v[1]})` } : { id: v, label: v });
}

/* -------------------------------------------- */
/*  Voice design (ElevenLabs, Google)           */
/* -------------------------------------------- */

/** The companies that design voices from a description, with a key here (ElevenLabs first). */
export const designProviders = () => ["elevenlabs", "gemini"].filter(p => voiceKey(p) && tierAllows("ai"));

const audioBlob = (b64data, type) => {
  const bin = atob(b64data); const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
};

/**
 * Design new voices from a description.
 *  - ElevenLabs (text-to-voice): POST /text-to-voice/design returns a few previews, each { generated_voice_id,
 *    audio_base_64, media_type }. `text` (100-1000 characters) is what the previews say; without it ElevenLabs writes its own.
 *  - Google: POST /voices with store: true makes one stored voice and its sample; asked twice for two to choose from.
 *    The ones not kept are deleted again (discardDesignedVoices).
 * Returns { text, provider, previews: [{ id, blob, url }] } (object URLs: revoke them when done).
 */
export async function designVoices(description, { text = "", signal = null, provider = designProviders()[0] ?? "elevenlabs", name = "" } = {}) {
  assertAiAllowed("ai");   // (the Basic tier: no AI at all)
  assertSection("voice");
  const feature = featureFromStack();
  const cfg = voiceConfig(provider);
  if (!cfg.apiKey) throw new AiError(t("MTA20.Voice.Error.DesignNeedsKey"), { kind: "config" });
  const desc = String(description ?? "").trim().slice(0, 1000);
  if (desc.length < 20) throw new AiError(t("MTA20.Voice.Error.DescribeMore"), { kind: "request" });
  const say = String(text ?? "").trim();
  let previews = [], said = say;
  if (provider === "gemini") {
    for (let i = 0; i < 2; i++) {
      const res = await post(cfg, "/voices", { store: true, voice: { model: /^gemini-3\.8-/.test(cfg.model) ? cfg.model : "gemini-3.8-flash-tts", type: "prompted", display_name: String(name || "mta20 voice").slice(0, 60), prompted: { input: desc } } }, signal);
      const v = await res.json();
      if (!v?.id || !v.sample_audio?.data) continue;
      const blob = audioBlob(v.sample_audio.data, v.sample_audio.mime_type || "audio/wav");
      previews.push({ id: v.id, blob, url: URL.createObjectURL(blob) });
    }
  } else {
    const body = { voice_description: desc, model_id: "eleven_multilingual_ttv_v2",
      ...(say.length >= 100 ? { text: say.slice(0, 1000) } : { auto_generate_text: true }) };
    const res = await post(cfg, "/text-to-voice/design?output_format=mp3_44100_128", body, signal);
    const data = await res.json();
    said = data.text ?? say;
    previews = (data?.previews ?? []).filter(p => p.audio_base_64 && p.generated_voice_id).map(p => {
      const blob = audioBlob(p.audio_base_64, p.media_type || "audio/mpeg");
      return { id: p.generated_voice_id, blob, url: URL.createObjectURL(blob) };
    });
  }
  if (!previews.length) throw new AiError(t("MTA20.Voice.Error.DesignNoVoices"), { kind: "request" });
  addUsage({ provider, feature, cost: null, speech: previews.length });
  return { text: said, provider, previews };
}

/** Google's designed voices that weren't kept: deleted from the account again (ElevenLabs previews aren't stored). */
export async function discardDesignedVoices(provider, ids) {
  if (provider !== "gemini" || !ids?.length) return;
  const cfg = voiceConfig("gemini");
  for (const id of ids) await fetch(`${cfg.url}/voices/${encodeURIComponent(id)}`, { method: "DELETE", headers: { "x-goog-api-key": cfg.apiKey } }).catch(() => null);
}

/**
 * Keep one designed voice. ElevenLabs: saved in the account's voice library (POST /text-to-voice). Google: already
 * stored; the others are deleted. Either way it is added to the cached voice list. Returns its voice id.
 */
export async function saveDesignedVoice({ name, description, id, rejected = [], provider = "elevenlabs" }) {
  let voiceId = id, label = name;
  if (provider === "gemini") await discardDesignedVoices("gemini", rejected);
  else {
    const cfg = voiceConfig("elevenlabs");
    const res = await post(cfg, "/text-to-voice", { voice_name: String(name).slice(0, 100), voice_description: String(description).trim().slice(0, 1000),
      generated_voice_id: id, labels: { source: "mta20" }, ...(rejected.length ? { played_not_selected_voice_ids: rejected } : {}) });
    const v = await res.json();
    if (!v?.voice_id) throw new AiError(t("MTA20.Voice.Error.DesignNotSaved"), { kind: "request" });
    voiceId = v.voice_id; label = v.name ?? name;
  }
  const cache = foundry.utils.deepClone(S("aiVoiceList") ?? {});
  const list = cache[provider]?.length ? cache[provider] : voiceOptions(provider);
  cache[provider] = [{ id: voiceId, label: t("MTA20.Voice.DesignedLabel", { name: label }) }, ...list.filter(o => o.id !== voiceId)];
  await game.settings.set("mta20", "aiVoiceList", cache);
  return voiceId;
}
