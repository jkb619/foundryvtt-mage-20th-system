/**
 * Localization helpers. The interface text lives in lang/<code>.json under MTA20.<Area>.<Name>; code asks for it here.
 *
 *  - t(key) / t(key, { name, n }): the text in Foundry's language (game.i18n.localize / format). Before Foundry has
 *    loaded its translations (top-level module code, the "init" hook) there is nothing to look up yet: localize such
 *    text lazily, when it is shown (see lt).
 *  - The AI language line: when Foundry's language isn't English, every AI feature is told to write what people will
 *    read in that language (aiLanguageLine, withLanguage). The instructions themselves stay English.
 */

/** Are the translations loaded (the i18nInit hook has run)? */
export const i18nReady = () => {
  const tr = globalThis.game?.i18n?.translations;
  return !!tr && Object.keys(tr).length > 0;
};

/** The text for a key, with {placeholders} filled in from data. The key itself if there's no text for it. */
export function t(key, data) {
  const i = globalThis.game?.i18n;
  if (!i) return key;
  return data ? i.format(key, data) : i.localize(key);
}

/**
 * The English text for a key, whatever Foundry's language: for the few labels that also go into AI instructions,
 * which stay English. (Foundry keeps the English strings as its fallback when another language is chosen.)
 */
export function tEn(key, data) {
  const i = globalThis.game?.i18n;
  if (!i) return key;
  const get = o => key.split(".").reduce((a, k) => (a && typeof a === "object" ? a[k] : undefined), o);
  const s = /^en\b/i.test(i.lang ?? "en") ? get(i.translations) : (get(i._fallback) ?? get(i.translations));
  if (typeof s !== "string") return key;
  return data ? s.replace(/{[^}]+}/g, k => data[k.slice(1, -1)]) : s;
}

/** Is there text for this key? */
export const hasT = key => !!globalThis.game?.i18n?.has?.(key);

/**
 * A lazily localized value for tables built at load time: an object whose toString() looks the key up when it's shown,
 * so `${lt(key)}` and String(lt(key)) give the text in the current language.
 */
export const lt = (key, data) => ({ key, toString: () => t(key, data), toJSON: () => t(key, data) });

/* ---------------- the AI language line ---------------- */

/** Foundry's language code ("en", "es", "pt-BR"…). */
export const uiLang = () => globalThis.game?.i18n?.lang || "en";
export const isEnglish = (lang = uiLang()) => /^en\b/i.test(String(lang || "en"));

/** The language's name in English ("Spanish", "Brazilian Portuguese", "Japanese"), for the AI instructions. */
export function languageName(lang = uiLang()) {
  const code = String(lang || "en");
  const known = { es: "Spanish", fr: "French", ja: "Japanese", "pt-BR": "Brazilian Portuguese", pt: "Portuguese", de: "German", it: "Italian" };
  if (known[code]) return known[code];
  try {
    const name = new Intl.DisplayNames(["en"], { type: "language" }).of(code);
    if (name && name !== code) return name;
  } catch { /* an unknown code */ }
  const listed = globalThis.game?.system?.languages?.find?.(l => l.lang === code)?.name;
  return listed || code;
}

/**
 * The line added to every AI feature's instructions when Foundry's language isn't English ("" in English). What the
 * players or the Storyteller read is written in that language; tool calls, JSON field names and fixed values stay English.
 */
export function aiLanguageLine(lang = uiLang()) {
  if (isEnglish(lang)) return "";
  const name = languageName(lang);
  return `Write everything the players or the Storyteller will read in ${name}: the names of new things, prose, narration, NPC speech, rumours and the book. Tool calls, JSON field names and the fixed values the schema lists stay in English.`;
}

/** Instructions (an array of system blocks) with the language line added at the end, once; unchanged in English. */
export function withLanguage(system) {
  const line = aiLanguageLine();
  if (!line || !Array.isArray(system) || system.includes(line)) return system;
  return [...system, line];
}
