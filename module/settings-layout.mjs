/**
 * The system's part of Foundry's settings window, made simpler: its settings grouped by purpose under headings, and
 * only the everyday ones shown until "Show advanced settings" is ticked (a client setting; it changes nothing else).
 * No setting is removed or changed: hidden ones keep their values and come back with the switch. A row something else
 * hides (a feature tier, say) stays hidden.
 */
import { t } from "./i18n.mjs";
import { tierAllows } from "./tiers.mjs";

/** The groups, in order, each with its settings and menus (keys). Anything not listed goes under "Other". */
export const GROUPS = {
  start: ["setupWizardMenu", "welcomeMenu", "featureTierMenu", "aiMenu", "pdfLibraryMenu", "stHubMenu"],
  rules: ["era", "autoParadox", "optionalRulesMenu", "whisperHealth", "xpRoteCost", "chantryXpRate", "downtimeRecovery", "nodeQuintessence", "paradoxNudgeAt", "timeTrip", "backwardTravel"],
  table: ["trackerDetails", "helpTips", "uiTheme", "touchMode", "touchWake", "chatZoom", "mageCursor", "sceneColor", "tokenRings", "zoneOutlines", "zoneBands", "mapMinSquares",
    "cameraMarkers", "cameraPortraits", "livingPortraits", "livingTokens", "moodPanel"],
  sound: ["sphereEffects", "sphereSounds", "combatSounds", "paradoxGlitch", "ambienceVolume", "combatSoundMenu", "sphereSoundMenu", "syrinscapeMenu"],
  ai: ["cogmLevel", "cogmBridge", "cogmPort", "cogmSetup", "sttEnabled", "sttSendNow", "filmMaker", "filmStyle", "filmCustomMenu", "advancedMenu"]
};
/** What a new Storyteller sees without the switch: about a dozen everyday settings and the getting-started windows. */
export const EVERYDAY = new Set(["setupWizardMenu", "welcomeMenu", "featureTierMenu", "aiMenu", "pdfLibraryMenu", "era", "autoParadox", "optionalRulesMenu", "whisperHealth",
  "trackerDetails", "helpTips", "uiTheme", "touchMode", "sphereEffects", "sphereSounds", "combatSounds"]);
const SWITCH = "showAdvancedSettings";
/** Settings that only mean something with the AI: hidden at the Basic tier, advanced switch or not. */
export const AI_ONLY = new Set(["cogmLevel", "cogmBridge", "cogmPort", "cogmSetup", "sttEnabled", "sttSendNow", "filmMaker", "filmStyle", "filmCustomMenu"]);

const keyOf = row => {
  const el = row.querySelector('[name^="mta20."], button[data-key^="mta20."]');
  return el ? (el.getAttribute("name") ?? el.dataset.key).slice(6) : null;
};

/** Lay out the system's rows: headings by group, and the advanced ones hidden unless `advanced`. */
export function layoutSettings(root, advanced) {
  const rows = [...root.querySelectorAll(".form-group")].map(r => [keyOf(r), r]).filter(([k]) => k);
  if (!rows.length) return;
  const container = rows[0][1].parentElement;
  container.querySelectorAll(".mta-settings-group").forEach(h => h.remove());
  const byKey = new Map(rows), placed = new Set([SWITCH]);
  const sw = byKey.get(SWITCH);
  if (sw) container.prepend(sw);
  const order = [...Object.entries(GROUPS), ["other", rows.map(([k]) => k).filter(k => k !== SWITCH && !Object.values(GROUPS).flat().includes(k))]];
  for (const [group, keys] of order) {
    const mine = keys.map(k => [k, byKey.get(k)]).filter(([k, r]) => r && !placed.has(k));
    if (!mine.length) continue;
    const head = document.createElement("h3");
    head.className = "mta-settings-group";
    head.textContent = t(`MTA20.SettingsGroups.${group}`);
    container.append(head);
    let shown = 0;
    for (const [k, r] of mine) {
      placed.add(k); container.append(r);
      const tierOff = AI_ONLY.has(k) && !tierAllows("ai");
      const hide = (!advanced && !EVERYDAY.has(k)) || tierOff;
      r.classList.toggle("mta-adv-hidden", !advanced && !EVERYDAY.has(k));
      // Off at this tier: not shown even by the settings search.
      r.classList.toggle("mta-tier-hidden", tierOff);
      if (!hide && r.style.display !== "none" && !r.hidden) shown++;
    }
    head.hidden = !shown;
  }
}

export function registerSettingsLayout() {
  game.settings.register("mta20", SWITCH, {
    name: "MTA20.Settings.showAdvancedSettings.Name", hint: "MTA20.Settings.showAdvancedSettings.Hint",
    scope: "client", config: true, type: Boolean, default: false
  });
  Hooks.on("renderSettingsConfig", (app, html) => {
    const root = html?.nodeType === 1 ? html : html?.[0] ?? app.element;
    if (!root) return;
    let on = false; try { on = game.settings.get("mta20", SWITCH); } catch { /* not yet */ }
    layoutSettings(root, on);
    // Ticking the switch shows the rest at once (it's saved with the window, like any setting).
    root.querySelector(`[name="mta20.${SWITCH}"]`)?.addEventListener("change", ev => layoutSettings(root, ev.target.checked));
  });
}
