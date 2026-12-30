/**
 * The setup wizard: shown to the Storyteller the first time a world loads without a feature tier (in place of the
 * welcome guide), and from Storyteller tools → Setup… or System Settings. Four steps: choose a tier, AI keys (for the
 * AI tiers), the PDF library, then what to try first. "Not now" (or closing it) stops it opening by itself in this
 * world. Also the small Feature tier window in System Settings. Both work in a detached window (all buttons are
 * actions on the window's own element).
 */
import { TIERS, CUSTOM, featureTier, tierChosen, applyTier, tierChanges, tierLabel } from "../tiers.mjs";
import { aiCaps, AI_KINDS } from "../ai/caps.mjs";
import { applyDefaultProviders, defaultPicks, keyedCompanies, picksText, SECTION_SETTING, COMPANY_NAME } from "../ai/defaults.mjs";
import { t } from "../i18n.mjs";

const { ApplicationV2 } = foundry.applications.api;
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const S = k => { try { return game.settings.get("mta20", k); } catch { return undefined; } };

/** The settings a tier changes, in words. */
const SETTING_NAMES = { sttEnabled: "MTA20.Setup.Change.sttEnabled", aiAutoHandouts: "MTA20.Setup.Change.aiAutoHandouts", aiVoiceAuto: "MTA20.Setup.Change.aiVoiceAuto" };
const change = (k, to) => t(to ? "MTA20.Setup.Change.On" : "MTA20.Setup.Change.Off", { name: esc(SETTING_NAMES[k] ? t(SETTING_NAMES[k]) : k) });

/** The tier cards: Basic, AI-assisted, Full co-GM, and Custom (keep things as they are). */
function tierCards(selected) {
  const card = (id, t) => `<button type="button" class="mta-tier-card${selected === id ? " active" : ""}" data-action="pick" data-tier="${id}" aria-pressed="${selected === id}">
      <span class="mta-tier-name"><i class="fa-solid ${t.icon}"></i> ${esc(t.label)}</span>
      <span class="mta-tier-gives">${esc(t.gives)}</span>
      <span class="mta-tier-costs"><i class="fa-solid fa-coins"></i> ${esc(t.costs)}</span>
    </button>`;
  const changes = TIERS[selected] ? tierChanges(selected) : [];
  return `<div class="mta-tier-cards">${Object.entries(TIERS).map(([id, t]) => card(id, t)).join("")}${card("custom", CUSTOM)}</div>
    ${selected ? `<p class="mta-hint" data-tier-changes>${changes.length ? t("MTA20.Setup.AlsoTurns", { list: changes.map(([k, , to]) => change(k, to)).join(", ") }) : t("MTA20.Setup.NoSettingsChange")}
      ${t("MTA20.Setup.TierOnlyHides")}</p>` : ""}`;
}

/** What to try first: [label key, icon, run, show?]. */
const TRY = [
  ["MTA20.Setup.Try.Build", "fa-user-pen", () => game.mta20.builder()],
  ["MTA20.Setup.Try.Roll", "fa-dice-d10", () => game.mta20.quickRoll()],
  ["MTA20.Setup.Try.Generate", "fa-user-astronaut", () => game.mta20.generator()],   // Roll randomly works without AI
  ["MTA20.Setup.Try.Chronicle", "fa-timeline", () => game.mta20.chronicle(), () => !aiCaps().text],
  ["MTA20.Setup.Try.Hub", "fa-chess-king", () => game.mta20.hub()]
];

export function shouldShowWizard() {
  return game.user.isGM && !tierChosen() && !S("setupWizardDismissed");
}

export class SetupWizard extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "mta20-setup-wizard", classes: ["mta20", "mta-setup-wizard"],
    window: { title: "MTA20.Setup.Title", icon: "fa-solid fa-route", resizable: true },
    position: { width: 620, height: "auto" },
    actions: {
      pick: SetupWizard.#onPick, next: SetupWizard.#onNext, back: SetupWizard.#onBack, notNow: SetupWizard.#onNotNow, finish: SetupWizard.#onFinish,
      ai: () => game.mta20.aiSettings(), library: SetupWizard.#onLibrary, welcome: () => game.mta20.welcome(),
      try: (event, el) => TRY[el.dataset.i]?.[2]()
    }
  };

  constructor(options = {}) {
    super(options);
    this.step = 1;
    this.tier = tierChosen() ? featureTier() : null;
    // A preset also sets the rules: the book's core rules only, ticked for a new world, left as they are in one that chose before.
    this.coreRules = !tierChosen();
  }

  /** The steps for the chosen tier: Basic has no AI keys step. */
  get steps() { return this.tier === "basic" ? [1, 3, 4] : [1, 2, 3, 4]; }

  async _renderHTML() {
    const steps = this.steps, at = steps.indexOf(this.step) + 1;
    const div = document.createElement("div");
    div.className = "mta-wizard";
    div.dataset.step = this.step;
    let body = "", footer = "";
    const notNow = tierChosen() ? "" : `<button type="button" class="mta-btn" data-action="notNow"><i class="fa-solid fa-clock"></i> ${t("MTA20.Setup.NotNow")}</button>`;
    const back = `<button type="button" class="mta-btn" data-action="back"><i class="fa-solid fa-arrow-left"></i> ${t("MTA20.Common.Back")}</button>`;
    if (this.step === 1) {
      body = `<h2>${t("MTA20.Setup.Step1.Heading")}</h2>
        <p>${t("MTA20.Setup.Step1.Intro")}</p>
        ${tierCards(this.tier)}
        <label class="mta-check" data-tooltip="${esc(t("MTA20.Setup.CoreRulesTip"))}"><input type="checkbox" data-core-rules ${this.coreRules ? "checked" : ""}/><span>${t("MTA20.Setup.CoreRules")}</span></label>`;
      footer = `${notNow}<button type="button" class="mta-btn active" data-action="next" ${this.tier ? "" : "disabled"}>${t("MTA20.Common.Next")} <i class="fa-solid fa-arrow-right"></i></button>`;
    } else if (this.step === 2) {
      const caps = aiCaps();
      body = `<h2>${t("MTA20.Setup.Step2.Heading")}</h2>
        <p>${t("MTA20.Setup.Step2.Need")}</p>
        <p>${t("MTA20.Setup.Step2.Keys")}</p>
        <p><button type="button" class="mta-btn" data-action="ai"><i class="fa-solid fa-wand-magic-sparkles"></i> ${t("MTA20.Setup.Step2.OpenAi")}</button></p>
        ${(() => {
          // What the keys entered so far would set up, for the sections still empty (the user's own picks stay).
          const keyed = keyedCompanies(), picks = defaultPicks(keyed);
          const open = Object.fromEntries(Object.entries(picks).filter(([sec, p]) => p && !S(SECTION_SETTING[sec])));
          return keyed.length ? `<p class="mta-hint" data-defaults>${t("MTA20.Setup.Step2.Keyed", { list: esc(keyed.map(k => COMPANY_NAME[k]).join(", ")) })}
            ${Object.keys(open).length ? t("MTA20.Setup.Step2.Defaults", { list: esc(picksText(open)) }) : ""}</p>` : "";
        })()}
        <p class="mta-hint" data-caps>${t("MTA20.Setup.Step2.SetUpNow", { list: Object.entries(AI_KINDS).map(([k, l]) => `<span class="${caps[k] ? "mta-good" : "mta-off"}">${caps[k] ? "✓" : "–"} ${l}</span>`).join(" · ") })}</p>`;
      footer = `${back}<button type="button" class="mta-btn active" data-action="next">${caps.any ? t("MTA20.Common.Next") : t("MTA20.Setup.SkipForNow")} <i class="fa-solid fa-arrow-right"></i></button>`;
    } else if (this.step === 3) {
      body = `<h2>${t("MTA20.Setup.Step3.Heading")}</h2>
        <p>${t("MTA20.Setup.Step3.Intro")}</p>
        <ul><li>${t("MTA20.Setup.Step3.Supplements")}</li>
          <li>${t("MTA20.Setup.Step3.Rule")}</li>
          ${this.tier === "basic" ? "" : `<li>${t("MTA20.Setup.Step3.AiReads")}</li>`}</ul>
        <p class="mta-hint">${t("MTA20.Setup.Step3.Private")}</p>
        <p><button type="button" class="mta-btn" data-action="library"><i class="fa-solid fa-book"></i> ${t("MTA20.Setup.Step3.OpenLibrary")}</button></p>`;
      footer = `${back}<button type="button" class="mta-btn active" data-action="next">${t("MTA20.Common.Next")} <i class="fa-solid fa-arrow-right"></i></button>`;
    } else {
      body = `<h2>${t("MTA20.Setup.Step4.Heading")}</h2>
        <p>${t("MTA20.Setup.Step4.Tier", { tier: esc(tierLabel()) })}</p>
        <div class="mta-wizard-try">${TRY.map(([label, icon, , show], i) => !show || show() ? `<button type="button" class="mta-hub-tool" data-action="try" data-i="${i}"><i class="fa-solid ${icon}"></i><span>${esc(t(label))}</span></button>` : "").join("")}</div>
        <p class="mta-hint">${t("MTA20.Setup.Step4.Everything", { link: `<a data-action="welcome">${t("MTA20.Setup.Step4.WelcomeLink")}</a>` })}</p>`;
      footer = `${back}<button type="button" class="mta-btn active" data-action="finish"><i class="fa-solid fa-check"></i> ${t("MTA20.Setup.Finish")}</button>`;
    }
    div.innerHTML = `<p class="mta-kicker">${t("MTA20.Setup.StepOf", { n: at, total: steps.length })}</p>${body}<footer class="mta-wizard-footer">${footer}</footer>`;
    return div;
  }
  _replaceHTML(result, content) { content.replaceChildren(result); }

  _onClose(options) {
    super._onClose(options);
    // Closed without choosing: it doesn't open by itself again (the Storyteller tools still have it).
    if (game.user.isGM && !tierChosen() && !S("setupWizardDismissed")) game.settings.set("mta20", "setupWizardDismissed", true);
  }

  static #onPick(event, el) { this.tier = el.dataset.tier; this.render(); }
  static async #onNext() {
    if (this.step === 2) {
      // Fill the empty AI sections with the best provider for the keys entered (never one the user chose).
      const picked = await applyDefaultProviders();
      if (picked.length) ui.notifications.info(t("MTA20.AI.Settings.DefaultsPicked", { list: picksText(Object.fromEntries(picked.map(p => [p.section, p.provider]))) }));
    }
    if (this.step === 1) {
      if (!this.tier) return;
      this.coreRules = !!this.element.querySelector("[data-core-rules]")?.checked;
      if (this.tier !== S("featureTier")) {
        await applyTier(this.tier);
        ui.notifications.info(t("MTA20.Setup.Info.TierSet", { tier: tierLabel(this.tier) }));
      }
      if (this.coreRules) {
        const { coreRulesOnly } = await import("../rules/optional-rules.mjs");
        if (await coreRulesOnly()) ui.notifications.info(t("MTA20.Setup.Info.CoreRules"));
      }
    }
    const steps = this.steps;
    this.step = steps[Math.min(steps.indexOf(this.step) + 1, steps.length - 1)];
    this.render();
  }
  static #onBack() {
    const steps = this.steps;
    this.step = steps[Math.max(steps.indexOf(this.step) - 1, 0)];
    this.render();
  }
  static #onLibrary() { const m = game.settings.menus.get("mta20.pdfLibraryMenu"); if (m) new m.type().render(true); }
  static async #onNotNow() {
    await game.settings.set("mta20", "setupWizardDismissed", true);
    const welcome = !S("welcomeShown");
    await this.close();
    // The welcome guide wasn't shown in its place yet: show it now.
    if (welcome) game.mta20.welcome();
  }
  static async #onFinish() {
    if (!S("welcomeShown")) await game.settings.set("mta20", "welcomeShown", true);
    await this.close();
  }
}

/** Open the wizard (or bring the open one forward), at step 1. */
export function openSetupWizard() {
  if (!game.user.isGM) return ui.notifications.warn(t("MTA20.Setup.Warn.GmOnly"));
  const open = foundry.applications.instances.get("mta20-setup-wizard");
  if (open?.rendered) { open.bringToFront?.(); return open; }
  return new SetupWizard().render({ force: true });
}

/** The small Feature tier window (System Settings). */
export class FeatureTierApp extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "mta20-feature-tier", classes: ["mta20", "mta-setup-wizard"],
    window: { title: "MTA20.Setup.TierTitle", icon: "fa-solid fa-layer-group", resizable: true },
    position: { width: 560, height: "auto" },
    actions: {
      pick: FeatureTierApp.#onPick,
      save: FeatureTierApp.#onSave, wizard: () => openSetupWizard()
    }
  };
  async _renderHTML() {
    this.pick ??= featureTier();
    const div = document.createElement("div");
    div.className = "mta-wizard";
    div.innerHTML = `<p>${t(tierChosen() ? "MTA20.Setup.TierNow" : "MTA20.Setup.TierNowUnchosen", { tier: esc(tierLabel()) })}</p>
      ${tierCards(this.pick)}
      <footer class="mta-wizard-footer"><button type="button" class="mta-btn" data-action="wizard"><i class="fa-solid fa-route"></i> ${t("MTA20.Setup.WizardButton")}</button>
        <button type="button" class="mta-btn active" data-action="save" ${this.pick === S("featureTier") ? "disabled" : ""}><i class="fa-solid fa-check"></i> ${t("MTA20.Setup.UseTier")}</button></footer>`;
    return div;
  }
  _replaceHTML(result, content) { content.replaceChildren(result); }
  static #onPick(event, el) { this.pick = el.dataset.tier; this.render(); }
  static async #onSave() {
    await applyTier(this.pick);
    ui.notifications.info(t("MTA20.Setup.Info.TierSet", { tier: tierLabel(this.pick) }));
    this.close();
  }
}

export function registerSetupWizard() {
  game.settings.registerMenu("mta20", "featureTierMenu", {
    name: "MTA20.Settings.featureTierMenu.Name", label: "MTA20.Settings.featureTierMenu.Label", icon: "fa-solid fa-layer-group",
    hint: "MTA20.Settings.featureTierMenu.Hint",
    type: FeatureTierApp, restricted: true
  });
  game.settings.registerMenu("mta20", "setupWizardMenu", {
    name: "MTA20.Settings.setupWizardMenu.Name", label: "MTA20.Settings.setupWizardMenu.Label", icon: "fa-solid fa-route",
    hint: "MTA20.Settings.setupWizardMenu.Hint",
    type: SetupWizard, restricted: true
  });
}
