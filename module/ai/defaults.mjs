/**
 * Which AI company can do what, a company's key from wherever it was entered, and the default picks.
 *
 * Keys: a key typed once for a company (Text, Pictures, Video, or the company table under Voice) is that company's key
 * for every AI section. A section's own key, where it has one, still comes first.
 *
 * Default picks: a section with no provider that the user has never chosen gets the first company in its preference
 * order that has a key here. It happens only when the AI settings are saved or the setup wizard moves on, never while
 * a feature runs, and never over a provider the user chose (choosing "None" counts as a choice). The orders:
 *   text      Anthropic, OpenAI, Gemini, xAI    (structured output with prompt caching first; all four do tools)
 *   images    xAI, OpenAI, Gemini               (all three draw again from a reference picture; xAI reports its exact cost)
 *   voice     ElevenLabs, Gemini, OpenAI, xAI   (the most voices and voice design first; OpenAI's speech API ends 6 Jan 2027)
 *   stt       xAI, ElevenLabs, OpenAI, Gemini   (dedicated speech-to-text services, cheapest first: $0.10, $0.20, $0.27 an hour)
 *   video     xAI, Gemini                       (xAI names each reference picture and reports its cost; OpenAI's Sora is gone)
 *   music     ElevenLabs, Gemini
 *   sfx       ElevenLabs
 * Nothing here switches provider after a failure: that is only ever offered in a dialog (providers.mjs).
 */
import { tierAllows } from "../tiers.mjs";
import { t } from "../i18n.mjs";

export const COMPANIES = ["anthropic", "openai", "gemini", "grok", "elevenlabs"];
/** Company names for hints (proper names, the same in every language). */
export const COMPANY_NAME = { anthropic: "Anthropic", openai: "OpenAI", gemini: "Google", grok: "xAI", elevenlabs: "ElevenLabs" };

/** What each company offers through an API this system uses (see the README's table). */
export const SUPPORT = {
  text: ["anthropic", "openai", "gemini", "grok"],
  images: ["grok", "openai", "gemini"],
  voice: ["elevenlabs", "gemini", "openai", "grok"],
  design: ["elevenlabs", "gemini"],
  stt: ["grok", "elevenlabs", "openai", "gemini"],
  video: ["grok", "gemini"],
  music: ["elevenlabs", "gemini"],
  sfx: ["elevenlabs"]
};
/** Preference order per section (the first with a key wins). Same lists as SUPPORT, in order. */
export const PREFERENCE = { text: SUPPORT.text, images: SUPPORT.images, voice: SUPPORT.voice, stt: SUPPORT.stt, video: SUPPORT.video, music: SUPPORT.music, sfx: SUPPORT.sfx };
/** The setting that holds each section's provider. */
export const SECTION_SETTING = { text: "aiProvider", images: "aiImageProvider", voice: "aiVoiceProvider", stt: "aiSttProvider", video: "aiVideoProvider", music: "aiMusicProvider", sfx: "aiSfxProvider" };

const S = k => { try { return game.settings.get("mta20", k); } catch { return ""; } };

export function registerDefaultSettings() {
  const reg = (k, o) => game.settings.register("mta20", k, { config: false, scope: "client", ...o });
  // Sections whose provider the user has chosen (or that were filled in once): defaults never touch them again.
  reg("aiChosenSections", { type: Object, default: {} });
  // An API address per company for voice, speech to text, video, music and sound effects (a proxy, or the tests' mock).
  // Empty: each company's own address. Text and Pictures have their own address fields.
  reg("aiProviderUrls", { type: Object, default: {} });
  Hooks.once("ready", () => migrateSectionKeys().catch(err => console.warn("mta20 | AI keys per section", err.message)));
}

/** The address to use for a company in the sections without their own address field. */
export function providerUrl(provider, fallback = "") {
  return String(S("aiProviderUrls")?.[provider] || fallback || "").replace(/\/+$/, "");
}

/** Each section's own key setting, and the setting naming the company it uses (Voice has a key per company). */
export const SECTION_KEYS = {
  text: ["aiProvider", "aiApiKey"], images: ["aiImageProvider", "aiImageKey"], video: ["aiVideoProvider", "aiVideoKey"],
  music: ["aiMusicProvider", "aiMusicKey"], sfx: ["aiSfxProvider", "aiSfxKey"], stt: ["aiSttProvider", "aiSttKey"]
};
const voiceKeySetting = p => game.settings.settings.has(`mta20.aiVoiceKey_${p}`) ? `aiVoiceKey_${p}` : "";
/** The key a section holds for a company ("" when the section uses another company or has no key). */
export function sectionKeyFor(section, provider) {
  if (!provider) return "";
  if (section === "voice") { const k = voiceKeySetting(provider); return (k && S(k)) || (S("aiVoiceProvider") === provider ? S("aiVoiceKey") : "") || ""; }
  const [prov, key] = SECTION_KEYS[section] ?? [];
  return prov && S(prov) === provider ? S(key) || "" : "";
}
/**
 * Whether any section holds a key for a company. Keys are per section (each section uses only its own); this is only
 * for suggestions: which companies to offer, gaps to mention, a "copy from" choice.
 */
export function companyKey(provider) {
  if (!provider) return "";
  for (const s of ["text", "images", "video", "voice", "music", "sfx", "stt"]) { const k = sectionKeyFor(s, provider); if (k) return k; }
  return "";
}
/** Other sections that hold a key for this company: the section's "Copy the key from …" choices. */
export const keySources = (provider, except) => ["text", "images", "video", "voice", "music", "sfx", "stt"].filter(s => s !== except && sectionKeyFor(s, provider));

/**
 * Once per browser, after keys became per section: every section keeps the key it used before (when it fell back to the
 * same company's key from another section), written into its own key. From then on each section uses only its own.
 */
export async function migrateSectionKeys() {
  const rec = { ...(S("aiChosenSections") ?? {}) };
  if (rec._keys) return [];
  const own = (setting, key, p) => S(setting) === p && S(key) ? S(key) : "";
  const legacy = p => !p ? "" : own("aiProvider", "aiApiKey", p) || own("aiImageProvider", "aiImageKey", p) || own("aiVideoProvider", "aiVideoKey", p)
    || (voiceKeySetting(p) && S(voiceKeySetting(p))) || own("aiVoiceProvider", "aiVoiceKey", p) || "";
  const text = S("aiProvider"), textKey = S("aiApiKey") || legacy(text);
  const pics = S("aiImageProvider") || (text === "grok" ? "grok" : ""), picsKey = S("aiImageKey") || (pics && pics === text ? textKey : "") || legacy(pics);
  const vid = S("aiVideoProvider"), vidKey = S("aiVideoKey") || (vid ? (vid === text && textKey) || (vid === pics && picsKey) || legacy(vid) : "");
  const music = S("aiMusicProvider"), sfx = S("aiSfxProvider"), stt = S("aiSttProvider");
  const writes = { aiApiKey: text ? textKey : "", aiImageKey: pics ? picsKey : "", aiVideoKey: vidKey,
    aiMusicKey: ["gemini", "elevenlabs"].includes(music) ? legacy(music) : "", aiSfxKey: ["gemini", "elevenlabs"].includes(sfx) ? legacy(sfx) : "",
    aiSttKey: voiceKeySetting(stt) ? legacy(stt) : "" };
  for (const p of COMPANIES) if (voiceKeySetting(p)) writes[voiceKeySetting(p)] = legacy(p);
  const done = [];
  for (const [k, v] of Object.entries(writes)) if (v && !S(k)) { await game.settings.set("mta20", k, v); done.push(k); }
  rec._keys = 1;
  await game.settings.set("mta20", "aiChosenSections", rec);
  return done;
}

/** The companies this browser has a key for. */
export const keyedCompanies = () => COMPANIES.filter(p => companyKey(p));

/**
 * The default provider per section for a set of companies with keys (pure: no settings read).
 * @param {string[]} keyed  companies with a key
 * @returns {{text, images, voice, stt, video, music, sfx}}  each a company id or ""
 */
export function defaultPicks(keyed) {
  const has = new Set(keyed);
  return Object.fromEntries(Object.entries(PREFERENCE).map(([section, order]) => [section, order.find(p => has.has(p)) ?? ""]));
}

/**
 * The record of chosen sections. The first time it's read in a browser that was already set up before default picks
 * existed (some provider chosen), every section counts as chosen: that set-up stays exactly as the user left it.
 */
async function chosenRecord() {
  const done = { ...(S("aiChosenSections") ?? {}) };
  if (done._v) return done;
  done._v = 1;
  if (Object.values(SECTION_SETTING).some(k => S(k))) for (const s of Object.keys(SECTION_SETTING)) done[s] = true;
  await game.settings.set("mta20", "aiChosenSections", done);
  return done;
}

/** Mark a section as chosen by the user (its provider select changed): defaults leave it alone from now on. */
export async function markChosen(section) {
  if (!SECTION_SETTING[section]) return;
  const done = await chosenRecord();
  if (done[section]) return;
  done[section] = true;
  await game.settings.set("mta20", "aiChosenSections", done);
}

/**
 * Fill each empty, never-chosen section with its default pick for the keys entered here. Sections with a provider,
 * or that the user has chosen (even "None"), are left as they are.
 * @returns {Promise<{section, provider}[]>}  what was set
 */
export async function applyDefaultProviders() {
  if (!tierAllows("ai")) return [];
  const picks = defaultPicks(keyedCompanies());
  const done = await chosenRecord();
  const set = [];
  for (const [section, setting] of Object.entries(SECTION_SETTING)) {
    if (done[section]) continue;
    const current = S(setting);
    if (current) { done[section] = true; continue; }   // already has a provider: it's the user's (or an earlier pick)
    const p = picks[section];
    if (!p) continue;
    await game.settings.set("mta20", setting, p);
    done[section] = true;
    set.push({ section, provider: p });
  }
  await game.settings.set("mta20", "aiChosenSections", done);
  return set;
}

/** Section labels for messages. */
const SECTION_LABEL = { text: "MTA20.Caps.Text", images: "MTA20.Caps.Images", voice: "MTA20.Caps.Voice", stt: "MTA20.AI.Gap.SttLabel", video: "MTA20.Caps.Video", music: "MTA20.Caps.Music", sfx: "MTA20.Caps.Sfx" };
export const sectionLabel = s => t(SECTION_LABEL[s] ?? s);

/** "Text → OpenAI, Pictures → OpenAI…" for a set of picks. */
export function picksText(picks) {
  return Object.entries(picks).filter(([, p]) => p).map(([s, p]) => `${sectionLabel(s)} → ${COMPANY_NAME[p] ?? p}`).join(", ");
}

/**
 * Provider-side gaps to show in a section: for each company with a key here (or the one chosen) that can't do this
 * section's feature, a line saying so. Empty when the section's provider can do it.
 * @param {string} section  images, voice, design, stt, video, music or sfx
 * @param {string} [chosen] the section's provider, if any
 */
export function gapHints(section, chosen = "") {
  const can = SUPPORT[section] ?? [];
  if (chosen && can.includes(chosen)) return [];
  const who = [...new Set([...(chosen ? [chosen] : []), ...keyedCompanies()])].filter(p => !can.includes(p));
  return who.map(p => {
    const special = `MTA20.AI.Gap.${section}_${p}`;
    return game.i18n?.has?.(special) ? t(special) : t(`MTA20.AI.Gap.${section}`, { who: COMPANY_NAME[p] ?? p, can: can.map(c => COMPANY_NAME[c]).join(", ") });
  });
}
