/**
 * Dev tools only (never shipped): AI keys from environment variables, put into a TEST browser's mta20 AI settings, so
 * a real-AI test needs no key typed into a browser. The variables (set them yourself, e.g. as Windows user variables):
 *
 *   ANTHROPIC_API_KEY   Anthropic (text)
 *   XAI_API_KEY         xAI: Grok text, pictures, voice
 *   OPENAI_API_KEY      OpenAI: text, pictures, voice
 *   GEMINI_API_KEY      Google Gemini: text, pictures, voice, music
 *   ELEVENLABS_API_KEY  ElevenLabs: voice, sound effects, music
 *
 * Keys are never printed, logged, screenshotted, written to files or put in URLs; mask() hides them in error text.
 * They go only into the test browser's own client settings (its throwaway profile), where the AI Assistant window keeps
 * them: the text and picture sections' keys, and each company's key (aiVoiceKey_<company>), which the other sections
 * fall back to. Mock runs never use them (the smoke test's mock, the play test, the release check), so a mock run can't
 * reach a paid API: the smoke test fills them only with SMOKE_MOCK=0 and AI_ENV_KEYS=1, and the release check strips
 * AI_ENV_KEYS from what it runs. One-off real-test scripts call requireKeys() and applyKeys() themselves.
 */
import { execFileSync } from "node:child_process";

export const KEY_VARS = { anthropic: "ANTHROPIC_API_KEY", grok: "XAI_API_KEY", openai: "OPENAI_API_KEY", gemini: "GEMINI_API_KEY", elevenlabs: "ELEVENLABS_API_KEY" };
const TEXT_ORDER = ["anthropic", "grok", "openai", "gemini"], IMAGE_ORDER = ["grok", "openai", "gemini"];

/** A variable from this process, else (Windows) the user's environment, so a variable set after the shell opened is seen. */
function readVar(name) {
  if (process.env[name]) return process.env[name];
  if (process.platform !== "win32") return "";
  try { return execFileSync("powershell.exe", ["-NoProfile", "-Command", `[Environment]::GetEnvironmentVariable('${name}','User')`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); }
  catch { return ""; }
}

/** The keys that are set: { company: key }. */
export function envKeys() {
  return Object.fromEntries(Object.entries(KEY_VARS).map(([p, v]) => [p, readVar(v)]).filter(([, k]) => k));
}

/** Text with any key in it replaced by [key] (the given keys, and anything shaped like a key). */
export function mask(text, keys = {}) {
  let s = String(text ?? "");
  for (const k of Object.values(keys)) if (k && k.length > 6) s = s.split(k).join("[key]");
  return s.replace(/\b(xai-|sk-ant-|sk-|AIza)[A-Za-z0-9_-]{12,}/g, "[key]");
}

/** Stop with the names to set when a needed company has no key (never asks for the key itself). */
export function requireKeys(companies, keys = envKeys()) {
  const missing = companies.filter(p => !keys[p]).map(p => KEY_VARS[p]);
  if (missing.length) { console.error(`Set ${missing.join(" and ")} in your environment (on Windows, a user environment variable), then run this again.`); process.exit(2); }
  return keys;
}

/**
 * Put the keys into the test browser's mta20 AI settings. text / images: the company for the text and picture sections
 * (default: the first with a key). Returns { text, images, companies } (names only).
 */
export async function applyKeys(page, keys, { text = null, images = null } = {}) {
  const pickText = text ?? TEXT_ORDER.find(p => keys[p]) ?? "", pickImg = images ?? IMAGE_ORDER.find(p => keys[p]) ?? "";
  try {
    await page.evaluate(async ({ keys, pickText, pickImg }) => {
      const set = (k, v) => game.settings.set("mta20", k, v);
      const has = k => game.settings.settings.has(`mta20.${k}`);
      for (const [p, key] of Object.entries(keys)) if (has(`aiVoiceKey_${p}`)) await set(`aiVoiceKey_${p}`, key);
      if (pickText) { await set("aiProvider", pickText); await set("aiApiKey", keys[pickText]); await set("aiBaseUrl", ""); }
      if (pickImg) { await set("aiImageProvider", pickImg); await set("aiImageKey", pickImg === pickText ? "" : keys[pickImg]); await set("aiImageBaseUrl", ""); }
    }, { keys, pickText, pickImg });
  } catch (err) { throw new Error(mask(err.message, keys)); }
  return { text: pickText, images: pickImg, companies: Object.keys(keys) };
}

/** Blank every key setting in the test browser (before it closes, though its profile is thrown away anyway). */
export async function clearKeys(page) {
  await page.evaluate(async companies => {
    const set = (k, v) => game.settings.settings.has(`mta20.${k}`) ? game.settings.set("mta20", k, v) : null;
    for (const k of ["aiApiKey", "aiImageKey", "aiVideoKey", "aiVoiceKey", ...companies.map(p => `aiVoiceKey_${p}`)]) await set(k, "");
  }, Object.keys(KEY_VARS)).catch(() => {});
}
