/**
 * Feature tiers: how much of the system the table sees. A world setting, chosen in a small settings window or the
 * setup wizard (apps/setup-wizard.mjs):
 *
 *   basic     a Mage table with no AI: every AI button and AI-only window is hidden
 *   assisted  plus the AI tools the Storyteller drives (generators, narration, voices, pictures, films, the book…)
 *   full      everything: also the co-GM, speech to chat and automatic handouts
 *   custom    nothing hidden by the tier; each setting is as it was set by hand
 *
 * A world that has never chosen (featureTier "") behaves as "custom", exactly as before tiers existed.
 * A tier only hides: keys, voiceprints, drafts and everything made stay where they are, and come back with the tier.
 * The optional rules are never touched. Changing one of a tier's settings by hand makes the world "custom".
 */

import { t } from "./i18n.mjs";

/** What each tier shows (false = hidden) and the existing world settings it sets. Labels and texts are getters, in Foundry's language. */
export const TIERS = {
  basic: {
    get label() { return t("MTA20.Tiers.Basic.Label"); }, icon: "fa-dice-d10",
    get gives() { return t("MTA20.Tiers.Basic.Gives"); },
    get costs() { return t("MTA20.Tiers.Basic.Costs"); },
    shows: { ai: false, cogm: false, stt: false, autoHandouts: false },
    settings: { sttEnabled: false, aiAutoHandouts: false, aiVoiceAuto: false }
  },
  assisted: {
    get label() { return t("MTA20.Tiers.Assisted.Label"); }, icon: "fa-wand-magic-sparkles",
    get gives() { return t("MTA20.Tiers.Assisted.Gives"); },
    get costs() { return t("MTA20.Tiers.Assisted.Costs"); },
    shows: { ai: true, cogm: false, stt: false, autoHandouts: false },
    settings: { sttEnabled: false, aiAutoHandouts: false }
  },
  full: {
    get label() { return t("MTA20.Tiers.Full.Label"); }, icon: "fa-hat-wizard",
    get gives() { return t("MTA20.Tiers.Full.Gives"); },
    get costs() { return t("MTA20.Tiers.Full.Costs"); },
    shows: { ai: true, cogm: true, stt: true, autoHandouts: true },
    settings: { sttEnabled: true, aiAutoHandouts: true }
  }
};
export const CUSTOM = {
  get label() { return t("MTA20.Tiers.Custom.Label"); }, icon: "fa-sliders",
  get gives() { return t("MTA20.Tiers.Custom.Gives"); },
  get costs() { return t("MTA20.Tiers.Custom.Costs"); }
};

const S = k => { try { return game.settings.get("mta20", k); } catch { return undefined; } };

/** "basic", "assisted", "full" or "custom" (also for a world that never chose). */
export function featureTier() {
  const t = S("featureTier");
  return TIERS[t] ? t : "custom";
}
/** Has this world chosen a tier (or "custom") yet? */
export const tierChosen = () => !!S("featureTier");
export const tierLabel = (t = featureTier()) => (TIERS[t] ?? CUSTOM).label;

/** Does the tier show this feature? "ai" (any AI tool), "cogm", "stt" (speech to chat), "autoHandouts". */
export function tierAllows(feature) {
  const t = TIERS[featureTier()];
  return !t || t.shows[feature] !== false;
}

/** The last line of defence for the Basic tier: every call to an AI service (text, pictures, voices, music, sound
 *  effects, video, speech to text) checks this first, so no button or path can reach one while the tier hides the AI. */
export function assertAiAllowed(feature = "ai") {
  if (!tierAllows(feature)) throw new Error(t("MTA20.Tiers.Error.NoAi", { tier: tierLabel() }));
}

/** The settings a tier would change, as [key, from, to] (for the window that offers it). */
export function tierChanges(tier) {
  return Object.entries(TIERS[tier]?.settings ?? {}).map(([k, v]) => [k, S(k), v]).filter(([, from, to]) => from !== to);
}

/** Choose a tier: the tier first, then its settings (so the change isn't mistaken for a hand-made one). */
export async function applyTier(tier) {
  if (!game.user.isGM) throw new Error(t("MTA20.Tiers.Error.NotGM"));
  if (tier !== "custom" && !TIERS[tier]) throw new Error(t("MTA20.Tiers.Error.Unknown", { tier }));
  await game.settings.set("mta20", "featureTier", tier);
  if (TIERS[tier] && S("lastTier") !== tier) await game.settings.set("mta20", "lastTier", tier);
  for (const [k, , v] of tierChanges(tier)) await game.settings.set("mta20", k, v);
  return tier;
}

/** Every setting some tier sets. */
export const TIER_SETTINGS = () => [...new Set(Object.values(TIERS).flatMap(x => Object.keys(x.settings)))];

/**
 * What the tier says a setting should be: { tier, value, current } for the world's tier, or (in a world made Custom by
 * changing one of its settings by hand) the tier it last had, with current false. Null when no tier says.
 */
export function tierDefault(key) {
  const now = featureTier();
  const tier = TIERS[now] ? now : TIERS[S("lastTier")] ? S("lastTier") : null;
  if (!tier || !(key in TIERS[tier].settings)) return null;
  return { tier, value: TIERS[tier].settings[key], current: tier === now };
}

/**
 * Reset to tier default: the setting goes back to what its tier says. In a world made Custom by hand, once every one
 * of the last tier's settings matches it again, the world is back on that tier.
 */
export async function resetToTierDefault(key) {
  if (!game.user.isGM) throw new Error(t("MTA20.Tiers.Error.NotGM"));
  const d = tierDefault(key);
  if (!d) return null;
  if (S(key) !== d.value) await game.settings.set("mta20", key, d.value);
  if (!d.current && tierChanges(d.tier).length === 0) await applyTier(d.tier);
  return d;
}

/** Windows and sidebars whose buttons follow the tier. */
function refreshUi() {
  for (const d of [ui.scenes, ui.journal, ui.items, ui.actors, ui.chat]) d?.render?.();
  for (const app of foundry.applications.instances.values()) if (app.id === "mta20-st-hub" && app.rendered) app.render();
}

export function registerTiers() {
  game.settings.register("mta20", "featureTier", {
    name: "MTA20.Settings.featureTier.Name", scope: "world", config: false, type: String, default: "",
    onChange: v => { refreshUi(); Hooks.callAll("mta20FeatureTier", featureTier(), v); }
  });
  // The last tier the world had (not Custom), for Reset to tier default once a hand-made change made it Custom.
  game.settings.register("mta20", "lastTier", { scope: "world", config: false, type: String, default: "" });
  // "Not now" in the setup wizard: it isn't shown by itself again in this world (the Storyteller tools still have it).
  game.settings.register("mta20", "setupWizardDismissed", { scope: "world", config: false, type: Boolean, default: false });

  // One of the tier's settings changed by hand (here, by this Storyteller) to something else: the world is now custom.
  const watch = (setting, userId) => {
    if (userId !== game.user.id || !game.user.isGM) return;
    const key = String(setting?.key ?? "");
    if (!key.startsWith("mta20.")) return;
    const name = key.slice(6), spec = TIERS[featureTier()]?.settings;
    if (!spec || !(name in spec)) return;
    if (S(name) === spec[name]) return;
    const was = featureTier();
    (async () => {
      if (S("lastTier") !== was) await game.settings.set("mta20", "lastTier", was);
      await game.settings.set("mta20", "featureTier", "custom");
    })().catch(err => console.warn("mta20 | feature tier", err));
  };
  Hooks.on("updateSetting", (setting, changes, options, userId) => watch(setting, userId));
  Hooks.on("createSetting", (setting, options, userId) => watch(setting, userId));
}
