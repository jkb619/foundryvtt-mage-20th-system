/**
 * The Storyteller's hub: every setting and tool of the system in one window, grouped, with the AI tools shown only
 * when the kind of AI they need is set up (a text key doesn't make videos). Opened from System Settings, the token
 * controls, the chat command /st, or game.mta20.hub().
 */
import { aiCaps, AI_KINDS } from "../ai/caps.mjs";
import { tierAllows, featureTier, tierLabel, TIERS } from "../tiers.mjs";
import { browsingPlayers } from "../gm-store.mjs";
import { t, tEn } from "../i18n.mjs";
import { findFeatures, firstSteps, tickStep, runStep, openHelp } from "../help/help.mjs";

const { ApplicationV2 } = foundry.applications.api;
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const M = () => game.mta20;
const menu = key => () => { const m = game.settings.menus.get(`mta20.${key}`); if (m) new m.type().render(true); };

/**
 * A tool's label and hint, localized when shown; `en` is its English label, the button's data-tool (what scripts and
 * the smoke test look for).
 */
const tool = (id, o) => Object.assign({ id, get label() { return t(`MTA20.StHub.Tool.${id}.Label`); }, get hint() { return t(`MTA20.StHub.Tool.${id}.Hint`); },
  get en() { return tEn(`MTA20.StHub.Tool.${id}.Label`); } }, o);
const section = (key, o) => Object.assign({ get title() { return t(key); } }, o);

/** The tools: needs = the AI kind(s) they need ("music|sfx" = either); tier = the feature the feature tier may hide. */
const SECTIONS = [
  section("MTA20.StHub.Section.SetUp", { icon: "fa-gears", tools: [
    tool("Setup", { icon: "fa-route", run: () => import("./setup-wizard.mjs").then(m => m.openSetupWizard()) }),
    tool("Welcome", { icon: "fa-circle-info", run: () => M().welcome() }),
    tool("PdfLibrary", { icon: "fa-book", run: menu("pdfLibraryMenu") }),
    tool("AiAssistant", { icon: "fa-wand-magic-sparkles", run: () => M().aiSettings(), tier: "ai" }),
    tool("OptionalRules", { icon: "fa-scroll", run: menu("optionalRulesMenu") }),
    tool("Advanced", { icon: "fa-screwdriver-wrench", run: menu("advancedMenu") }),
    tool("CogmSetup", { icon: "fa-plug", run: menu("cogmSetup"), tier: "cogm" }),
    tool("SphereSounds", { icon: "fa-volume-high", run: menu("sphereSoundMenu") }),
    tool("CombatSounds", { icon: "fa-gun", run: menu("combatSoundMenu") }),
    tool("Syrinscape", { icon: "fa-music", run: menu("syrinscapeMenu") }),
    tool("SystemSettings", { icon: "fa-sliders", run: () => game.settings.sheet.render(true) }),
    tool("RemoveImported", { icon: "fa-broom", run: () => import("./remove-imported.mjs").then(m => m.openRemoveImported()) }),
    tool("AiCosts", { icon: "fa-coins", noMark: true, run: () => import("../ai/session-usage.mjs").then(m => m.showCostTracker()), needs: "text|images|video|voice|music|sfx", tier: "ai" })
  ] }),
  section("MTA20.StHub.Section.RunScene", { icon: "fa-masks-theater", tools: [
    // explain: shown even before text AI is ready (dimmed, with why): their windows list what's missing and how to fix it.
    tool("AiStoryteller", { icon: "fa-dice-d20", run: () => M().aiStoryteller(), needs: "text", tier: "cogm", explain: true }),
    tool("Cogm", { icon: "fa-hat-wizard", run: () => M().cogm(), needs: "text", tier: "cogm", explain: true }),
    tool("RollMods", { icon: "fa-scale-unbalanced", run: () => import("../dice/st-mods.mjs").then(m => m.openStorytellerMods()) }),
    tool("Chase", { icon: "fa-person-running", run: () => M().chase() }),
    tool("GroupDamage", { icon: "fa-burst", run: () => import("../dice/combat-extras.mjs").then(m => m.openGroupDamage()) }),
    tool("Hazards", { icon: "fa-fire", run: () => import("../dice/combat-extras.mjs").then(m => m.openHazard()) }),
    tool("Ledger", { icon: "fa-scale-balanced", run: () => M().ledger() }),
    tool("RuleLookup", { icon: "fa-magnifying-glass", run: () => ui.notifications.info(t("MTA20.StHub.RuleLookupInfo")) }),
    tool("Cues", { icon: "fa-clapperboard", run: () => M().cues.open() }),
    tool("Soundscape", { icon: "fa-music", run: () => M().soundscape.open() }),
    tool("Recap", { icon: "fa-clock-rotate-left", run: () => M().sessionRecap(), needs: "text" }),
    tool("PreviouslyOn", { icon: "fa-film", run: () => M().previouslyOn() })
  ] }),
  section("MTA20.Common.Create", { icon: "fa-wand-sparkles", tools: [
    tool("Builder", { icon: "fa-user-pen", run: () => M().builder() }),
    tool("Generator", { icon: "fa-user-astronaut", run: () => M().generator() }),
    tool("ItemCreator", { icon: "fa-gem", run: () => M().itemCreator(), needs: "text" }),
    tool("Journal", { icon: "fa-book-open", run: () => M().journal(), needs: "text" }),
    tool("Chronicle", { icon: "fa-timeline", run: () => import("./chronicle.mjs").then(m => m.openChronicle()) }),
    tool("Handout", { icon: "fa-envelope-open-text", run: () => M().handout() }),
    tool("SceneBuilder", { icon: "fa-map", run: () => M().sceneBuilder() }),   // its own image, rescale, rewall and grid work without AI
    tool("Translator", { icon: "fa-language", run: () => M().translator(), needs: "text" }),
    tool("Tarot", { icon: "fa-star", run: () => M().tarot() })
  ] })
];

/**
 * What players can see, for the hub's panel: the live checks that need the Storyteller's attention, each
 * { id, text }. "browse": players who may browse files; "stt": speech to chat on; "voiceLearn": voice learning on
 * in this browser.
 */
export function privacyChecks() {
  const S = k => { try { return game.settings.get("mta20", k); } catch { return false; } };
  const out = [];
  const who = browsingPlayers();
  if (who.length) out.push({ id: "browse", text: t("MTA20.StHub.Privacy.Browse", { names: who.map(esc).join(", ") }) });
  if (S("sttEnabled")) out.push({ id: "stt", text: t("MTA20.StHub.Privacy.Stt") });
  if (S("voiceLearn")) out.push({ id: "voiceLearn", text: t("MTA20.StHub.Privacy.VoiceLearn") });
  return out;
}

/** The "What players can see" panel: the privacy model in short, then the live checks. */
function privacyPanel(open) {
  const checks = privacyChecks();
  const who = browsingPlayers();
  return `<details class="mta-hub-privacy" data-privacy ${open ? "open" : ""}>
    <summary><i class="fa-solid fa-eye"></i> ${t("MTA20.StHub.Privacy.Summary")}${checks.length ? ` <span class="mta-warn-chip" data-privacy-badge><i class="fa-solid fa-triangle-exclamation"></i> ${t("MTA20.StHub.Privacy.ToCheck", { n: checks.length })}</span>` : ` <span class="mta-off-chip">${t("MTA20.StHub.Privacy.NothingChip")}</span>`}</summary>
    <dl>
      <dt>${t("MTA20.StHub.Privacy.HiddenTerm")}</dt>
      <dd>${t("MTA20.StHub.Privacy.HiddenText")}</dd>
      <dt>${t("MTA20.StHub.Privacy.SentTerm")}</dt>
      <dd>${t("MTA20.StHub.Privacy.SentText")}</dd>
      <dt>${t("MTA20.StHub.Privacy.YouTerm")}</dt>
      <dd>${t("MTA20.StHub.Privacy.YouText")}</dd>
      <dt>${t("MTA20.StHub.Privacy.FilesTerm")}</dt>
      <dd>${t("MTA20.StHub.Privacy.FilesText")} ${who.length ? t("MTA20.StHub.Privacy.FilesNow", { names: who.map(esc).join(", ") }) : t("MTA20.StHub.Privacy.FilesNowNone")}</dd>
    </dl>
    <h4>${t("MTA20.StHub.Privacy.CheckNow")}</h4>
    ${checks.length ? `<ul class="mta-hub-checks">${checks.map(c => `<li class="mta-warn" data-check="${c.id}"><i class="fa-solid fa-triangle-exclamation"></i> ${c.text}</li>`).join("")}</ul>` : `<p class="mta-hint" data-check="none">${t("MTA20.StHub.Privacy.NothingToCheck")}</p>`}
  </details>`;
}

export class StorytellerHub extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "mta20-st-hub", classes: ["mta20", "mta-st-hub"],
    window: { title: "MTA20.StHub.Title", icon: "fa-solid fa-chess-king", resizable: true },
    position: { width: 640, height: "auto" },
    actions: { tool: StorytellerHub.#onTool, step: (event, el) => runStep(el.dataset.step, el.dataset.which ?? ""), stepHelp: (event, el) => openHelp(el.dataset.page) }
  };

  /** "What can I do here?": a search over every feature, each result opening its window. */
  #findHtml() {
    return `<section class="mta-hub-sec mta-hub-find" data-help-find-box><h3><i class="fa-solid fa-compass"></i> ${t("MTA20.Help.Hub.FindTitle")}</h3>
      <input type="search" data-help-find placeholder="${esc(t("MTA20.Help.Hub.FindPlaceholder"))}" aria-label="${esc(t("MTA20.Help.Hub.FindTitle"))}" value="${esc(this._find ?? "")}">
      <div class="mta-hub-find-results" data-help-found></div></section>`;
  }

  /** First steps for a new chronicle, ticked from the world where it can tell, by hand otherwise. */
  async #stepsHtml() {
    const steps = await firstSteps();
    const done = steps.filter(s => s.done).length;
    const open = this._stepsOpen ?? done < steps.length;
    return `<details class="mta-hub-steps" data-first-steps ${open ? "open" : ""}><summary><i class="fa-solid fa-list-check"></i> ${t("MTA20.Help.Hub.StepsTitle", { done, n: steps.length })}</summary>
      <ul>${steps.map(s => `<li data-step="${s.id}" class="${s.done ? "done" : ""}${s.aiGm ? " ai-gm mta-ai" : ""}">
        <input type="checkbox" data-step-tick="${s.id}" ${s.done ? "checked" : ""} ${s.auto ? "disabled" : ""} aria-label="${esc(s.label)}"
          data-tooltip="${esc(t(s.aiGm ? "MTA20.Help.Steps.AiGm" : s.auto ? "MTA20.Help.Hub.StepAuto" : "MTA20.Help.Hub.StepManual"))}">
        <span class="mta-step-label"><i class="fa-solid ${s.icon}"></i> ${esc(s.label)} <span class="mta-hint">${esc(s.hint)}</span></span>
        ${s.aiGm ? "" : s.buttons.length ? s.buttons.map(b => `<button type="button" class="mta-btn small" data-action="step" data-step="${s.id}" data-which="${b.key}">${esc(b.label)}</button>`).join("")
          : `<button type="button" class="mta-btn small" data-action="step" data-step="${s.id}">${t("MTA20.Help.Hub.StepOpen")}</button>`}</li>`).join("")}</ul></details>`;
  }

  async _renderHTML() {
    const caps = aiCaps();
    const shown = x => !x.tier || tierAllows(x.tier);
    const can = x => !x.needs || String(x.needs).split("|").some(k => caps[k]);
    const all = SECTIONS.flatMap(s => s.tools);
    const byTier = all.filter(x => !shown(x));
    const hidden = all.filter(x => shown(x) && !can(x) && !x.explain);
    // A tool shown though its AI isn't ready: dimmed, saying what it needs; a click opens its window, which says how to set it up.
    const needsTip = x => String(x.needs).split("|").map(k => t(`MTA20.StHub.Needs.${k}`)).join(" / ");
    const tier = featureTier();
    const div = document.createElement("div");
    div.innerHTML = `${this.#findHtml()}${await this.#stepsHtml()}${SECTIONS.map((s, si) => `<section class="mta-hub-sec"><h3><i class="fa-solid ${s.icon}"></i> ${esc(s.title)}</h3><div class="mta-hub-grid">
      ${s.tools.map((x, ti) => shown(x) && (can(x) || x.explain) ? `<button type="button" class="mta-hub-tool${x.needs && !x.noMark ? " mta-ai" : ""}${can(x) ? "" : " mta-hub-needs"}" data-action="tool" data-s="${si}" data-t="${ti}" data-tool="${esc(x.en)}" data-tooltip="${esc(can(x) ? x.hint : t("MTA20.StHub.Needs.Tip", { what: needsTip(x) }))}"${can(x) ? "" : ` data-needs="${esc(x.needs)}"`}><i class="fa-solid ${x.icon}"></i><span>${esc(x.label)}</span>${can(x) ? "" : `<small class="mta-hub-needs-note">${esc(t("MTA20.StHub.Needs.Short", { what: needsTip(x) }))}</small>`}</button>` : "").join("")}
      </div></section>`).join("")}
      <p class="mta-hint" data-tier="${tier}">${t(`MTA20.StHub.Tier.${TIERS[tier] ? "Line" : "LineCustom"}${byTier.length ? (byTier.length > 1 ? "HidesOther" : "HidesOne") : ""}`, {
        tier: esc(tierLabel(tier)), link: `<a data-action="tool" data-s="0" data-t="0">${esc(SECTIONS[0].tools[0].label)}</a>`, n: byTier.length, list: esc(byTier.map(x => x.label).join(", ")) })}</p>
      ${tierAllows("ai") ? `<p class="mta-hint">${t("MTA20.StHub.Ai.Line", { list: Object.entries(AI_KINDS).map(([k, l]) => `<span class="${caps[k] ? "mta-good" : "mta-off"}">${caps[k] ? "✓" : "–"} ${l}</span>`).join(" · ") })}
      ${hidden.length ? ` ${t(hidden.length > 1 ? "MTA20.StHub.Ai.HiddenOther" : "MTA20.StHub.Ai.HiddenOne", { n: hidden.length, list: esc(hidden.map(x => x.label).join(", ")) })}` : ""}</p>` : ""}
      ${privacyPanel(this._privacyOpen)}`;
    return div;
  }
  _replaceHTML(result, content) { content.replaceChildren(result); }
  _onRender() {
    const d = this.element.querySelector("[data-privacy]");
    d?.addEventListener("toggle", () => { this._privacyOpen = d.open; });
    const steps = this.element.querySelector("[data-first-steps]");
    steps?.addEventListener("toggle", () => { this._stepsOpen = steps.open; });
    for (const box of this.element.querySelectorAll("[data-step-tick]")) box.addEventListener("change", () => tickStep(box.dataset.stepTick, box.checked).then(() => this.render()));
    const input = this.element.querySelector("[data-help-find]"), found = this.element.querySelector("[data-help-found]");
    let n = 0;
    const draw = async () => {
      const q = this._find = input.value, mine = ++n;
      const hits = q.trim() ? await findFeatures(q) : [];
      if (mine !== n) return;
      found.innerHTML = !q.trim() ? "" : hits.length ? hits.map(h => `<span class="mta-hub-found"><button type="button" class="mta-hub-tool" data-found="${h.id}"><span>${esc(h.page.title)}</span></button><a data-action="stepHelp" data-page="${h.id}" data-tooltip="${esc(t("MTA20.Help.ButtonTip"))}"><i class="fa-solid fa-circle-question"></i></a></span>`).join("")
        : `<p class="mta-hint">${t("MTA20.Help.Hub.FindNone")}</p>`;
      for (const b of found.querySelectorAll("[data-found]")) b.addEventListener("click", () => import("../help/pages.mjs").then(m => m.PAGES[b.dataset.found]?.open?.()));
    };
    input?.addEventListener("input", draw);
    if (input?.value) draw();
  }
  static #onTool(event, el) { const x = SECTIONS[el.dataset.s]?.tools[el.dataset.t]; return x?.run(); }
}

export function openHub() {
  if (!game.user.isGM) return ui.notifications.warn(t("MTA20.StHub.OnlyStoryteller"));
  return new StorytellerHub().render({ force: true });
}

export function registerHub() {
  const rerender = () => { for (const app of foundry.applications.instances.values()) if (app instanceof StorytellerHub && app.rendered) app.render(); };
  const watched = st => ["mta20.sttEnabled", "mta20.featureTier", "core.permissions"].includes(st?.key);
  Hooks.on("updateSetting", st => { if (watched(st)) rerender(); });
  Hooks.on("createSetting", st => { if (watched(st)) rerender(); });
  Hooks.on("clientSettingChanged", key => { if (key === "mta20.voiceLearn") rerender(); });
  Hooks.on("mta20AiSectionsChanged", rerender);   // an AI section's Use box: its tools dim, show or hide
  for (const h of ["createUser", "updateUser", "deleteUser"]) Hooks.on(h, rerender);
  game.settings.registerMenu("mta20", "stHubMenu", {
    name: "MTA20.Settings.stHubMenu.Name", label: "MTA20.Settings.stHubMenu.Label", icon: "fa-solid fa-chess-king",
    hint: "MTA20.Settings.stHubMenu.Hint", type: StorytellerHub, restricted: true
  });
  Hooks.on("chatMessage", (log, message) => {
    const text = String(message).replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").trim();
    if (!/^\/(st|storyteller|tools)\b/i.test(text)) return true;
    openHub(); return false;
  });
  Hooks.on("getSceneControlButtons", controls => {
    if (!game.user.isGM) return;
    const tokens = controls.tokens ?? (Array.isArray(controls) ? controls.find(c => c.name === "token" || c.name === "tokens") : null);
    if (!tokens?.tools) return;
    const tool = { name: "mtaHub", order: 90, title: t("MTA20.StHub.ControlTitle"), icon: "fa-solid fa-chess-king", button: true, onChange: () => openHub() };
    if (Array.isArray(tokens.tools)) tokens.tools.push(tool); else tokens.tools.mtaHub = tool;
  });
  // Foundry ignores scene-control tool clicks while the canvas isn't ready (no scene active, or the canvas switched off),
  // so the button would do nothing there: open the window from the button itself in that case.
  Hooks.on("renderSceneControls", (app, html) => {
    const root = html instanceof HTMLElement ? html : html?.[0];
    const b = root?.querySelector?.('button.tool[data-tool="mtaHub"]') ?? document.querySelector('#scene-controls button.tool[data-tool="mtaHub"]');
    if (!b || b.dataset.mtaHubBound) return;
    b.dataset.mtaHubBound = "1";
    b.addEventListener("click", ev => { if (canvas?.ready) return; ev.preventDefault(); ev.stopPropagation(); openHub(); }, { capture: true });
  });
}
