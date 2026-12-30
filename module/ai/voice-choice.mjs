/**
 * "Give them a voice": the creation windows' own, unticked choice (paid AI only when asked). Offered when the text AI
 * and a voice service are both ready (never at the Basic tier). What it does follows Configure AI Assistant → Voice →
 * "Characters the AI creates": pick a voice from the lists (one short text request) or design one (ElevenLabs, paid).
 */
import { aiReady } from "./providers.mjs";
import { voiceProviders, designProviders } from "./voice.mjs";
import { t } from "../i18n.mjs";

/** { tip } when the choice can be offered, else null. */
export function voiceOffer() {
  if (!aiReady() || !voiceProviders().length) return null;
  let mode = "pick";
  try { mode = game.settings.get("mta20", "aiVoiceForNew") || "pick"; } catch { /* default */ }
  if (mode === "off") return null;
  return { tip: t(mode === "design" && designProviders().length ? "MTA20.VoiceChoice.TipDesign" : "MTA20.VoiceChoice.TipPick") };
}

/** What a spoken passage (about 600 characters) costs with the narrator's voice service, in words. */
export async function passageCostText() {
  const { voiceConfig, speechCost } = await import("./voice.mjs");
  const { money } = await import("./providers.mjs");
  const c = voiceConfig();
  const v = speechCost(c.provider, c.model, 600);
  return v == null ? t("MTA20.VoiceCost.Unknown") : t("MTA20.VoiceCost.Passage", { cost: money(v) });
}
