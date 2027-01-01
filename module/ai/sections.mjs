/**
 * Each AI section's own on/off ("Use" in the AI Assistant settings), per browser, where the keys live. Off keeps the
 * key: the section just counts as not set up. Its readiness helper says no, so its buttons hide (ai/caps.mjs), and
 * its requests refuse before anything is sent. Text off also stops everything built on text (the co-GM, the AI Game
 * Master, writing, rulings), since those all go through aiReady() and the text requests.
 * No imports besides i18n, so every AI module can ask it without a cycle.
 */
import { t } from "../i18n.mjs";

/** The sections, in the settings window's order. */
export const AI_SECTIONS = ["text", "images", "voice", "music", "sfx", "stt", "video"];

const offMap = () => { try { return game.settings.get("mta20", "aiSectionsOff") ?? {}; } catch { return {}; } };

/** Is this section in use in this browser? (true unless its Use box was unticked) */
export const sectionOn = k => !offMap()[k];

/** Tick or untick a section's Use box. */
export async function setSectionOn(k, on) {
  if (!AI_SECTIONS.includes(k)) throw new Error(`Unknown AI section "${k}".`);
  const next = { ...offMap() };
  if (on) delete next[k]; else next[k] = true;
  await game.settings.set("mta20", "aiSectionsOff", next);
  Hooks.callAll("mta20AiSectionsChanged", { section: k, on });
}

/** Refuse a request of a section that's off (before anything is sent). */
export function assertSection(k) {
  if (sectionOn(k)) return;
  const err = new Error(t("MTA20.AI.Sections.Off", { section: t(`MTA20.AI.Sections.Name.${k}`) }));
  err.kind = "config";
  throw err;
}
