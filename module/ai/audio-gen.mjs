/**
 * Music and sound-effect generation (AI Assistant → Music, Sound effects).
 *  - Music, ElevenLabs: POST https://api.elevenlabs.io/v1/music?output_format=mp3_44100_128
 *    { prompt, music_length_ms (3000–300000), force_instrumental: true, model_id } → MP3 bytes. ~$0.15 a minute.
 *  - Music, Google Lyria: POST {gemini}/v1beta/interactions { model, input, response_format: { type: "audio",
 *    mime_type: "audio/mp3" } } (Google's name for MP3; "audio/mpeg" is refused) → base64 audio in steps[].content[] (type "audio"). lyria-4 (~45 s–5 min, $0.10 a
 *    request) or lyria-3.5 (up to ~3 min). Length is asked for in the prompt.
 *  - Sound effects, ElevenLabs: POST https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128
 *    { text, duration_seconds (0.5–30), loop, prompt_influence, model_id } → MP3 bytes. ~$0.12 a minute.
 *  - Suno has no official public API (checked December 2026), so it isn't offered. Syrinscape is a library, not a
 *    generator: soundscape.mjs drives it through the "Syrinscape Controller" module when that is installed.
 *  - OpenAI, xAI and Anthropic offer no music or sound-effect generation (checked December 2026).
 * Keys come from the other AI sections: the ElevenLabs key from Voice, the Gemini key from Text, Pictures, Video or Voice.
 */
const ELEVEN = () => providerUrl("elevenlabs", "https://api.elevenlabs.io/v1");
const GEMINI = () => providerUrl("gemini", "https://generativelanguage.googleapis.com/v1beta");
import { sectionOn, assertSection } from "./sections.mjs";
import { AiError, creditError } from "./providers.mjs";
import { companyKey as anyKey, providerUrl } from "./defaults.mjs";
import { eraMusic, eraSfx } from "../era.mjs";
import { addUsage, featureFromStack } from "./session-usage.mjs";
import { tierAllows, assertAiAllowed } from "../tiers.mjs";
import { t } from "../i18n.mjs";

export const MUSIC_PROVIDERS = {
  elevenlabs: { get label() { return t("MTA20.AudioGen.Provider.ElevenLabsMusic"); }, models: { music_v1: "music_v1", music_v2: "music_v2", music_v2_5: "music_v2_5" }, model: "music_v1" },
  gemini: { get label() { return t("MTA20.AudioGen.Provider.GoogleLyria"); }, models: { get "lyria-3.5"() { return t("MTA20.AudioGen.Model.Lyria35"); }, get "lyria-4"() { return t("MTA20.AudioGen.Model.Lyria4"); } }, model: "lyria-3.5" }
};
export const SFX_PROVIDERS = { elevenlabs: { get label() { return t("MTA20.AudioGen.Provider.ElevenLabsSfx"); } } };
const S = k => { try { return game.settings.get("mta20", k); } catch { return ""; } };

export function registerAudioGenSettings() {
  const reg = (k, o) => game.settings.register("mta20", k, { config: false, scope: "client", ...o });
  reg("aiMusicProvider", { type: String, default: "" });
  reg("aiMusicModel", { type: String, default: "" });
  reg("aiSfxProvider", { type: String, default: "" });
}

/** The key for a company, from wherever the user entered it. */
export function companyKey(provider) {
  return provider === "elevenlabs" || provider === "gemini" ? anyKey(provider) : "";
}
export const musicConfig = () => { const p = S("aiMusicProvider"); return { provider: p, def: MUSIC_PROVIDERS[p] ?? null, model: S("aiMusicModel") || MUSIC_PROVIDERS[p]?.model || "", apiKey: companyKey(p) }; };
export const sfxConfig = () => { const p = S("aiSfxProvider"); return { provider: p, def: SFX_PROVIDERS[p] ?? null, apiKey: companyKey(p) }; };
export const musicReady = () => { if (!tierAllows("ai") || !sectionOn("music")) return false; const c = musicConfig(); return !!(c.def && c.apiKey); };
export const sfxReady = () => { if (!tierAllows("ai") || !sectionOn("sfx")) return false; const c = sfxConfig(); return !!(c.def && c.apiKey); };

/** Rough prices in dollars, for the confirmation. */
export function musicCost(seconds, cfg = musicConfig()) {
  if (cfg.provider === "gemini") return cfg.model === "lyria-4" ? 0.10 : 0.08;
  return 0.15 * Math.max(3, seconds) / 60;
}
export const sfxCost = seconds => 0.12 * Math.max(0.5, seconds) / 60;

async function post(url, headers, body, label, signal) {
  let res;
  try { res = await fetch(url, { method: "POST", signal, headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) }); }
  catch { if (signal?.aborted) throw new AiError(t("MTA20.AudioGen.Error.Cancelled"), { kind: "cancelled" }); throw new AiError(t("MTA20.AudioGen.Error.Network", { name: label }), { kind: "network" }); }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const m = data?.detail?.message ?? data?.detail?.[0]?.msg ?? data?.detail ?? data?.error?.message ?? data?.error ?? res.statusText;
    { const c = creditError(label, res.status, data); if (c) throw c; }
    throw new AiError(t("MTA20.AudioGen.Error.Http", { name: label, status: res.status, message: typeof m === "string" ? m : JSON.stringify(m) }), { kind: res.status === 401 || res.status === 403 ? "auth" : res.status === 429 ? "rate" : "request", detail: data });
  }
  return res;
}

/** The first audio part in a Gemini interaction (steps[].content[], outputs[]…). */
function findAudio(obj, depth = 0) {
  if (!obj || typeof obj !== "object" || depth > 8) return null;
  const mime = obj.mime_type ?? obj.mimeType ?? "";
  if ((obj.type === "audio" || /^audio\//.test(mime)) && obj.data) return obj;
  for (const v of Array.isArray(obj) ? obj : Object.values(obj)) { const hit = findAudio(v, depth + 1); if (hit) return hit; }
  return null;
}

/** Make an instrumental track. @returns {Promise<Blob>} */
export async function generateMusic(opts) {
  assertAiAllowed("ai");   // (the Basic tier: no AI at all)
  assertSection("music");
  const feature = opts.feature || featureFromStack();
  const blob = await makeMusic(opts);
  const c = musicConfig();
  addUsage({ provider: c.provider, feature, cost: musicCost(opts.seconds ?? 120, c), music: 1 });
  return blob;
}

async function makeMusic({ prompt, seconds = 120, signal = null }) {
  const c = musicConfig();
  prompt = eraMusic(prompt);
  if (!c.def || !c.apiKey) throw new AiError(t("MTA20.AudioGen.Error.MusicNotConfigured"), { kind: "config" });
  if (c.provider === "elevenlabs") {
    const res = await post(`${ELEVEN()}/music?output_format=mp3_44100_128`, { "xi-api-key": c.apiKey },
      { prompt, music_length_ms: Math.round(Math.max(10, Math.min(300, seconds)) * 1000), force_instrumental: true, model_id: c.model }, c.def.label, signal);
    return new Blob([await res.arrayBuffer()], { type: "audio/mpeg" });
  }
  const res = await post(`${GEMINI()}/interactions?key=${encodeURIComponent(c.apiKey)}`, {},
    { model: c.model, input: `${prompt}\nInstrumental only: no vocals, no lyrics. About ${Math.round(seconds)} seconds long, ending where it began so it can loop.`,
      response_format: { type: "audio", mime_type: "audio/mp3" } }, c.def.label, signal);
  const data = await res.json();
  const part = findAudio(data);
  if (!part) throw new AiError(t("MTA20.AudioGen.Error.NoMusic"), { kind: "request", detail: data });
  const bin = atob(part.data), bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  // Saved as .mp3; the browser plays it under its standard type.
  return new Blob([bytes], { type: "audio/mpeg" });
}

/** Make a sound effect (or a seamless loop for ambience). @returns {Promise<Blob>} */
export async function generateSfx(opts) {
  assertAiAllowed("ai");   // (the Basic tier: no AI at all)
  assertSection("sfx");
  const feature = opts.feature || featureFromStack();
  const blob = await makeSfx(opts);
  addUsage({ provider: sfxConfig().provider, feature, cost: sfxCost(opts.seconds ?? 5), sfx: 1 });
  return blob;
}

async function makeSfx({ prompt, seconds = 5, loop = false, signal = null }) {
  const c = sfxConfig();
  prompt = eraSfx(prompt);
  if (!c.def || !c.apiKey) throw new AiError(t("MTA20.AudioGen.Error.SfxNotConfigured"), { kind: "config" });
  const res = await post(`${ELEVEN()}/sound-generation?output_format=mp3_44100_128`, { "xi-api-key": c.apiKey },
    { text: prompt, duration_seconds: Math.max(0.5, Math.min(30, seconds)), loop, prompt_influence: 0.4, model_id: "eleven_text_to_sound_v2" }, c.def.label, signal);
  return new Blob([await res.arrayBuffer()], { type: "audio/mpeg" });
}
