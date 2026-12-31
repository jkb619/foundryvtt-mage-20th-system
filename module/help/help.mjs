/**
 * Help (module/help/pages.mjs holds the pages):
 *
 *  - A ? button in the title bar of every system window and dialog opens that window's page in the Help window. Class
 *    windows are found by class (CLASS_PAGES); dialogs by the system file that made them (FILE_PAGES, read from the
 *    call stack when the dialog is created). Players reading a Storyteller window's ? get the player guide.
 *  - The Help window: a page, links between pages, Back, a search box, the index. It works detached (all its buttons
 *    are actions on its own element).
 *  - /help: on its own, the commands and windows this user can use (by feature tier, and Storyteller or player);
 *    /help <words> opens a page (and its window) that the words name, or whispers the pages that match. With an AI
 *    text key and a tier that allows AI, a question is answered from the matching pages only, linking the page used.
 *    Without AI the keyword search is the whole answer, so Basic tables lose nothing.
 *  - First-time tips on the main windows (TIPS), once per user (a user flag), off with the helpTips setting.
 *  - Settings: a search box in System Settings (the Mage tab) and the system's own settings windows; a mark beside
 *    each setting a feature tier controls, with Reset to tier default.
 *  - The Storyteller tools' "What can I do here?" search and the first-steps checklist (firstSteps, findFeatures).
 */
import { PAGES, COMMANDS, CLASS_PAGES, FILE_PAGES, PASS_THROUGH, TIPS, PLAYER_START, STOP_WORDS, GROUPS } from "./pages.mjs";
import { t } from "../i18n.mjs";
import { tierAllows, featureTier, tierLabel, TIERS, tierDefault, resetToTierDefault, TIER_SETTINGS } from "../tiers.mjs";
import { onEveryDocument } from "../detached.mjs";

const { ApplicationV2 } = foundry.applications.api;
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const S = k => { try { return game.settings.get("mta20", k); } catch { return undefined; } };
const M = () => game.mta20;

/* ---------------- who may see what ---------------- */

/** The viewer: { isGM, allows } (allows = the feature tier's tierAllows). Tests pass their own. */
const viewer = (o = {}) => ({ isGM: o.isGM ?? !!game.user?.isGM, allows: o.allows ?? tierAllows });

/** May this viewer see the page (in /help, the index and the search)? */
export function pageAllowed(p, o = {}) {
  const v = viewer(o);
  if (!p) return false;
  if (p.gm && !v.isGM) return false;
  if (p.tier && !v.allows(p.tier)) return false;
  return true;
}
/** The pages this viewer may see, as [id, page]. */
export const pagesFor = (o = {}) => Object.entries(PAGES).filter(([, p]) => pageAllowed(p, o));
/** The chat commands this viewer may use. */
export function commandsFor(o = {}) {
  const v = viewer(o);
  return COMMANDS.filter(c => (!c.gm || v.isGM) && (!c.tier || v.allows(c.tier)));
}
/** Can this user open the page's window? (Storyteller windows for the Storyteller; an AI window only when its kind is set up.) */
async function canOpen(p) {
  if (!p?.open || (p.gm && !game.user.isGM) || (p.tier && !tierAllows(p.tier))) return false;
  if (!p.needs) return true;
  const { aiCan } = await import("../ai/caps.mjs");
  return aiCan(p.needs);
}

/* ---------------- text ---------------- */

/** A setting's or settings menu's name, as Foundry shows it. Some settings are named only where they're shown. */
const LABELS = { aiAutoHandouts: "MTA20.AI.Settings.AutoHandouts", aiVoiceAuto: "MTA20.AI.Settings.VoiceAuto", voiceLearn: "MTA20.AI.Settings.VoiceLearn.Title", featureTier: "MTA20.Settings.featureTier.Name" };
/** Where a setting that isn't in System Settings is changed (a settings menu key). */
const WHERE = { aiAutoHandouts: "aiMenu", aiVoiceAuto: "aiMenu", voiceLearn: "aiMenu", featureTier: "featureTierMenu", paradoxRule: "optionalRulesMenu", dividingSuccesses: "optionalRulesMenu", sorcSimplifiedAspects: "optionalRulesMenu", initiativeEachTurn: "optionalRulesMenu", doMasters: "optionalRulesMenu", xpBackgrounds: "optionalRulesMenu" };
export function settingInfo(key) {
  const s = game.settings?.settings?.get?.(`mta20.${key}`), m = game.settings?.menus?.get?.(`mta20.${key}`);
  if (!s && !m) return null;
  const name = t(LABELS[key] ?? (m ?? s).name ?? "");
  const hint = (m ?? s).hint ? t((m ?? s).hint) : "";
  const where = m ? t("MTA20.Help.Page.WhereMenu") : s.config ? t(s.scope === "client" ? "MTA20.Help.Page.WhereClient" : "MTA20.Help.Page.WhereWorld")
    : WHERE[key] ? t("MTA20.Help.Page.WhereIn", { menu: t(game.settings.menus?.get?.(`mta20.${WHERE[key]}`)?.name ?? "") }) : "";
  return { key, name: name && !/^MTA20\./.test(name) ? name : key, hint, where, menu: !!m };
}

/** A page's text with its [[page:]], [[cmd:]] and [[setting:]] marks drawn: links in the Help window (data-action). */
export function renderText(s, { link = id => `<a data-action="page" data-page="${id}">` } = {}) {
  return esc(s).replace(/\[\[(page|cmd|setting):([^\]|]+)(?:\|([^\]]+))?\]\]/g, (m, kind, v, label) => {
    if (kind === "page") return PAGES[v] ? `${link(v)}${esc(label ?? PAGES[v].title)}</a>` : esc(label ?? v);
    if (kind === "cmd") return `<code>${v}</code>`;
    return `<em>${esc(settingInfo(v)?.name ?? v)}</em>`;
  });
}
/** A page as plain text (for the AI and for searching). */
export function pageText(id) {
  const p = PAGES[id]; if (!p) return "";
  const plain = s => String(s ?? "").replace(/\[\[(?:page|cmd|setting):([^\]|]+)(?:\|([^\]]+))?\]\]/g, (m, v, l) => l ?? (PAGES[v]?.title ?? v));
  const parts = [p.title, plain(p.purpose), ...(p.steps ?? []).map(s => `- ${plain(s)}`)];
  for (const sec of p.sections ?? []) parts.push(sec.heading, ...(sec.text ? [plain(sec.text)] : []), ...(sec.list ?? []).map(s => `- ${plain(s)}`));
  for (const k of p.settings ?? []) { const i = settingInfo(k); if (i) parts.push(`Setting: ${i.name}. ${i.hint}`); }
  for (const c of p.commands ?? []) { const cmd = COMMANDS.find(x => x.cmd === c); parts.push(`Chat command ${c}${cmd ? `: ${cmd.text}` : ""}`); }
  return parts.filter(Boolean).join("\n");
}

/* ---------------- search ---------------- */

const words = q => String(q ?? "").toLowerCase().replace(/[^\p{L}\p{N}\s/-]/gu, " ").split(/\s+/).map(w => w.replace(/^\/+/, "")).filter(w => w && !STOP_WORDS.has(w));
const stem = w => w.replace(/(ies|es|s|ing|ed)$/, "") || w;
const has = (text, w) => { const s = stem(w); return text.includes(w) || (s.length > 2 && text.includes(s)); };

/** The pages that match the words, best first: [{ id, page, score }]. */
export function searchPages(query, o = {}) {
  const ws = words(query);
  if (!ws.length) return [];
  const out = [];
  for (const [id, p] of pagesFor(o)) {
    const title = p.title.toLowerCase(), keys = `${id} ${p.keys ?? ""} ${(p.commands ?? []).join(" ")}`.toLowerCase(), body = pageText(id).toLowerCase();
    let score = 0;
    for (const w of ws) score += (has(title, w) ? 6 : 0) + (has(keys, w) ? 4 : 0) + (has(body, w) ? 1 : 0);
    if (score) out.push({ id, page: p, score });
  }
  return out.sort((a, b) => b.score - a.score || a.page.title.localeCompare(b.page.title)).slice(0, o.limit ?? 6);
}

/** The page the words name outright ("chase", "/chase", "the chronicle", "roll modifiers"), or null. */
export function exactPage(query, o = {}) {
  const q = String(query ?? "").toLowerCase().trim().replace(/^\/+/, "").replace(/^(the|a|an)\s+/, "").replace(/[?.!]+$/, "").trim();
  if (!q) return null;
  const norm = s => s.toLowerCase().replace(/^(the|a|an)\s+/, "").trim();
  for (const [id, p] of pagesFor(o)) {
    const names = [id, id.replace(/-/g, " "), norm(p.title), norm(p.title).replace(/s$/, ""), ...(p.commands ?? []).map(c => c.slice(1))];
    if (names.includes(q)) return id;
  }
  const cmd = commandsFor(o).find(c => c.cmd.slice(1) === q);
  return cmd ? cmd.page : null;
}

/* ---------------- the Help window ---------------- */

export class HelpWindow extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "mta20-help", classes: ["mta20", "mta20-help-window"],
    window: { title: "MTA20.Help.Title", icon: "fa-solid fa-circle-question", resizable: true },
    position: { width: 560, height: 640 },
    actions: {
      page: HelpWindow.#onPage, back: HelpWindow.#onBack, index: function () { this.show("index"); },
      guide: function () { this.show("player-guide"); }, openWindow: HelpWindow.#onOpenWindow, openSetting: HelpWindow.#onOpenSetting
    }
  };
  static get instance() { return foundry.applications.instances.get("mta20-help"); }

  page = "help";
  history = [];

  /** Show a page (or "index"), remembering the last one for Back. */
  show(id) {
    if (id !== "index" && !PAGES[id]) id = "index";
    if (this.rendered && id !== this.page) this.history.push(this.page);
    this.page = id; this.query = "";
    return this.render({ force: true });
  }

  async _renderHTML() {
    const id = this.page, p = PAGES[id];
    const div = document.createElement("div");
    div.className = "mta20-help";
    const nav = `<nav class="mta20-help-nav">
      <button type="button" class="mta-btn small" data-action="back" ${this.history.length ? "" : "disabled"}><i class="fa-solid fa-arrow-left"></i> ${t("MTA20.Help.Back")}</button>
      <button type="button" class="mta-btn small" data-action="index"><i class="fa-solid fa-list"></i> ${t("MTA20.Help.AllPages")}</button>
      <button type="button" class="mta-btn small" data-action="guide"><i class="fa-solid fa-user"></i> ${t("MTA20.Help.PlayerGuide")}</button>
      <input type="search" data-help-search placeholder="${esc(t("MTA20.Help.SearchPlaceholder"))}" aria-label="${esc(t("MTA20.Help.SearchPlaceholder"))}" value="${esc(this.query ?? "")}">
    </nav><div class="mta20-help-results" data-help-results hidden></div>`;
    div.innerHTML = nav + (p ? await this.#pageHtml(id, p) : this.#indexHtml());
    return div;
  }
  _replaceHTML(result, content) { content.replaceChildren(result); content.scrollTop = 0; }

  _onRender() {
    const input = this.element.querySelector("[data-help-search]"), box = this.element.querySelector("[data-help-results]");
    const draw = () => {
      this.query = input.value;
      const hits = searchPages(input.value);
      box.hidden = !input.value.trim();
      box.innerHTML = hits.length ? hits.map(h => `<a data-action="page" data-page="${h.id}">${esc(h.page.title)}</a>`).join("")
        : `<span class="mta-hint">${t("MTA20.Help.NoMatch")}</span>`;
    };
    input?.addEventListener("input", draw);
    input?.addEventListener("keydown", ev => { if (ev.key === "Enter") { ev.preventDefault(); const top = searchPages(input.value)[0]; if (top) this.show(top.id); } });
    if (input?.value) draw();
  }

  #indexHtml() {
    const all = pagesFor();
    return `<article class="mta20-help-page" data-help-page="index">${startHereHtml()}<h2>${t("MTA20.Help.IndexTitle")}</h2>
      <p class="mta-hint">${t("MTA20.Help.IndexHint", { tier: esc(tierLabel()) })}</p>
      ${GROUPS.map(g => { const list = all.filter(([, p]) => p.group === g); return list.length ? `<h3>${t(`MTA20.Help.Group.${g}`)}</h3><ul class="mta20-help-index">${list.map(([id, p]) => `<li><a data-action="page" data-page="${id}">${esc(p.title)}</a></li>`).join("")}</ul>` : ""; }).join("")}</article>`;
  }

  async #pageHtml(id, p) {
    const chips = [p.gm ? `<span class="mta-off-chip">${t("MTA20.Help.Page.GmOnly")}</span>` : "",
      p.tier ? `<span class="mta-off-chip">${t(p.tier === "cogm" ? "MTA20.Help.Page.NeedsCogm" : p.tier === "stt" ? "MTA20.Help.Page.NeedsStt" : "MTA20.Help.Page.NeedsAi")}</span>` : ""].join(" ");
    const hidden = p.tier && !tierAllows(p.tier) ? `<p class="mta-hint mta-warn">${t("MTA20.Help.Page.HiddenByTier", { tier: esc(tierLabel()) })}</p>` : "";
    const list = (items, tag = "ul") => items?.length ? `<${tag}>${items.map(s => `<li>${renderText(s)}</li>`).join("")}</${tag}>` : "";
    const settings = (p.settings ?? []).map(settingInfo).filter(Boolean);
    const cmds = (p.commands ?? []).map(c => COMMANDS.find(x => x.cmd === c)).filter(Boolean).filter(c => commandsFor().includes(c));
    const links = (p.links ?? []).filter(l => pageAllowed(PAGES[l]));
    const open = await canOpen(p);
    return `<article class="mta20-help-page" data-help-page="${id}">
      <h2>${esc(p.title)} ${chips}</h2>${hidden}
      <p class="mta20-help-purpose">${renderText(p.purpose)}</p>
      ${p.steps?.length ? `<h3>${t("MTA20.Help.Page.Steps")}</h3>${list(p.steps, "ol")}` : ""}
      ${(p.sections ?? []).map(s => `<h3>${esc(s.heading)}</h3>${s.text ? `<p>${renderText(s.text)}</p>` : ""}${list(s.list)}`).join("")}
      ${settings.length ? `<h3>${t("MTA20.Help.Page.Settings")}</h3><ul class="mta20-help-settings">${settings.map(s => `<li data-help-setting="${s.key}"><b>${esc(s.name)}</b>${s.where ? ` <small>(${esc(s.where)})</small>` : ""}${s.menu && game.user.isGM ? ` <a data-action="openSetting" data-key="${s.key}"><i class="fa-solid fa-up-right-from-square"></i></a>` : ""}${s.hint ? `<br><span class="mta-hint">${esc(s.hint)}</span>` : ""}</li>`).join("")}</ul>` : ""}
      ${cmds.length ? `<h3>${t("MTA20.Help.Page.Commands")}</h3><ul>${cmds.map(c => `<li><code>${c.cmd}</code> ${esc(c.text)}</li>`).join("")}</ul>` : ""}
      ${links.length ? `<h3>${t("MTA20.Help.Page.SeeAlso")}</h3><p class="mta20-help-links">${links.map(l => `<a data-action="page" data-page="${l}">${esc(PAGES[l].title)}</a>`).join(" · ")}</p>` : ""}
      ${open ? `<footer class="mta-form-footer"><button type="button" class="mta-btn active" data-action="openWindow" data-page="${id}"><i class="fa-solid fa-up-right-from-square"></i> ${t("MTA20.Help.OpenWindow")}</button></footer>` : ""}
    </article>`;
  }

  static #onPage(event, el) { return this.show(el.dataset.page); }
  static #onBack() { const prev = this.history.pop(); if (prev) { this.page = prev; this.render(); } }
  static async #onOpenWindow(event, el) { const p = PAGES[el.dataset.page]; if (await canOpen(p)) return p.open(); }
  static #onOpenSetting(event, el) { const m = game.settings.menus.get(`mta20.${el.dataset.key}`); if (m) new m.type().render({ force: true }); }
}

/** Open the Help window at a page (the open one moves to it; a detached one stays where it is). */
export function openHelp(id = "help") {
  const app = HelpWindow.instance ?? new HelpWindow();
  return app.show(id);
}

/** Open a page and, if this user may, its window ("/help chase"). */
export async function openPageAndWindow(id) {
  const p = PAGES[id];
  await openHelp(id);
  if (await canOpen(p)) await p.open();
  return id;
}

/* ---------------- which page a window has ---------------- */

/** The page for a file on a call stack (dialogs): the first listed file that isn't a shared helper. */
export function pageFromStack(stack) {
  let fallback = null;
  for (const m of String(stack ?? "").matchAll(/\/systems\/mta20\/module\/([\w/-]+\.mjs)/g)) {
    const f = m[1], p = FILE_PAGES[f];
    if (!p) continue;
    if (PASS_THROUGH.has(f)) { fallback ??= p; continue; }
    return p;
  }
  return fallback;
}

/** The page for an open window: its own (a dialog's, from where it was made), else its class's. Null if it isn't the system's. */
export function helpPageFor(app) {
  let id = app?.options?.mta20Help ?? null;
  for (let c = app?.constructor; !id && c?.name; c = Object.getPrototypeOf(c)) {
    if (CLASS_PAGES[c.name]) id = CLASS_PAGES[c.name];
    if (c.name === "ApplicationV2") break;
  }
  if (!PAGES[id]) return null;
  // A player at a Storyteller window (a picture a cue shows them): the player guide.
  return PAGES[id].gm && !game.user.isGM ? "player-guide" : id;
}

/** Dialogs and picture pop-outs remember which system file made them (the stack, read once, as they're created). */
function patchDialogs() {
  for (const C of [foundry.applications.api.DialogV2, foundry.applications.apps?.ImagePopout].filter(Boolean)) {
    if (Object.hasOwn(C.prototype, "_initializeApplicationOptions") && C.prototype._initializeApplicationOptions.__mta20) continue;
    const orig = C.prototype._initializeApplicationOptions;
    const wrapped = function (options) {
      const o = orig.call(this, options);
      if (!o.mta20Help) {
        const lim = Error.stackTraceLimit; Error.stackTraceLimit = 50;
        const stack = new Error().stack; Error.stackTraceLimit = lim;
        const id = pageFromStack(stack);
        if (id) o.mta20Help = id;
      }
      return o;
    };
    wrapped.__mta20 = true;
    C.prototype._initializeApplicationOptions = wrapped;
  }
}

/** The ? button in a window's title bar. */
function addHelpButton(app, element) {
  if (!app?.hasFrame) return;
  const root = element ?? app.element;
  const header = root?.querySelector?.(":scope > .window-header") ?? app.window?.header;
  if (!header || header.querySelector(".mta20-help-btn")) return;
  const id = helpPageFor(app);
  if (!id) return;
  const b = header.ownerDocument.createElement("button");
  b.type = "button";
  b.className = "header-control icon fa-solid fa-circle-question mta20-help-btn";
  b.dataset.helpPage = id;
  b.dataset.tooltip = t("MTA20.Help.ButtonTip");
  b.setAttribute("aria-label", t("MTA20.Help.ButtonTip"));
  b.addEventListener("click", ev => { ev.preventDefault(); ev.stopPropagation(); openHelp(id); });
  header.insertBefore(b, header.querySelector("[data-action=toggleControls], [data-action=close]"));
}

/* ---------------- first-time tips ---------------- */

const seenTips = () => game.user?.getFlag("mta20", "tipsSeen") ?? {};

/** Show the window's tip if it has one, tips are on, and this user hasn't seen it. Returns true when shown. */
export async function maybeTip(app, id) {
  if (!TIPS.includes(id) || !S("helpTips") || seenTips()[id]) return false;
  const header = app.element?.querySelector(":scope > .window-header");
  if (!header || app.element.querySelector(".mta20-help-tip")) return false;
  const doc = header.ownerDocument;
  const tip = doc.createElement("div");
  tip.className = "mta20-help-tip";
  tip.dataset.tip = id;
  tip.innerHTML = `<i class="fa-solid fa-lightbulb"></i><span class="mta20-tip-text">${t(`MTA20.Help.Tip.${id}`)}</span>
    <a data-tip-more>${t("MTA20.Help.TipMore")}</a>
    <button type="button" class="mta-btn small" data-tip-off>${t("MTA20.Help.TipOff")}</button>
    <button type="button" class="mta20-tip-close" data-tip-close aria-label="${esc(t("MTA20.Help.TipClose"))}" data-tooltip="${esc(t("MTA20.Help.TipClose"))}"><i class="fa-solid fa-xmark"></i></button>`;
  tip.querySelector("[data-tip-close]").addEventListener("click", () => tip.remove());
  tip.querySelector("[data-tip-more]").addEventListener("click", ev => { ev.preventDefault(); openHelp(id); });
  tip.querySelector("[data-tip-off]").addEventListener("click", async () => { tip.remove(); await game.settings.set("mta20", "helpTips", false); });
  header.after(tip);
  await game.user.update({ [`flags.mta20.tipsSeen.${id}`]: true }).catch(err => console.warn("mta20 | help tip", err));
  return true;
}

/* ---------------- settings: search, tier marks ---------------- */

const ROWS = ".form-group, .mta-form-row, .mta-check, .mta-adv-field, .mta-key-row, tr";
const BLOCKS = "fieldset, details, table, .mta-voice-keys";
/** The system's own settings windows that get a search box (by class). */
const SEARCHABLE = new Set(["AdvancedSettingsApp", "AiSettingsApp", "SphereSoundApp", "CombatSoundApp"]);

/** Show only the rows whose text has every word; hide boxes left empty. Returns how many rows show. */
export function filterSettings(root, query) {
  const ws = String(query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  const rows = [...root.querySelectorAll(ROWS)].filter(r => !r.closest(".mta20-setting-find") && !r.querySelector(ROWS));
  let shown = 0;
  // A row matches by its own words, its field names, or the title of the box it's in ("chase" finds the Chases fieldset).
  const titles = r => { const out = []; for (let b = r.parentElement?.closest(BLOCKS); b && root.contains(b); b = b.parentElement?.closest(BLOCKS)) out.push(b.querySelector(":scope > legend, :scope > summary")?.textContent ?? ""); return out.join(" "); };
  for (const r of rows) {
    const text = `${r.textContent} ${[...r.querySelectorAll("[name]")].map(n => n.getAttribute("name")).join(" ")} ${titles(r)}`.toLowerCase();
    const hit = ws.every(w => text.includes(w));
    r.classList.toggle("mta20-find-hidden", !hit);
    if (hit) shown++;
  }
  for (const b of root.querySelectorAll(BLOCKS)) {
    const inner = [...b.querySelectorAll(ROWS)];
    if (inner.length) b.classList.toggle("mta20-find-hidden", !!ws.length && inner.every(r => r.classList.contains("mta20-find-hidden")));
    if (ws.length && b.tagName === "DETAILS" && !b.classList.contains("mta20-find-hidden")) b.open = true;
  }
  return shown;
}

/** The search box: in the Mage tab of System Settings, or under the title bar of the system's settings windows. */
function addSettingsSearch(app) {
  const el = app.element; if (!el) return;
  const isConfig = app.constructor?.name === "SettingsConfig";
  const root = isConfig ? el.querySelector('section[data-category="system"]') : el.querySelector(":scope > .window-content");
  if (!root) return;
  let bar = el.querySelector(".mta20-setting-find");
  if (!bar) {
    bar = el.ownerDocument.createElement("div");
    bar.className = "mta20-setting-find";
    bar.innerHTML = `<i class="fa-solid fa-magnifying-glass"></i><input type="text" inputmode="search" autocomplete="off" data-setting-find placeholder="${esc(t("MTA20.Help.Settings.Find"))}" aria-label="${esc(t("MTA20.Help.Settings.Find"))}"><span class="mta-hint" data-setting-none hidden>${t("MTA20.Help.Settings.None")}</span>`;
    if (isConfig) root.prepend(bar); else (el.querySelector(":scope > .mta20-help-tip") ?? el.querySelector(":scope > .window-header")).after(bar);
    const input = bar.querySelector("input");
    input.value = app._mta20Find ?? "";
    // Enter in a settings form would submit it: here it only searches.
    input.addEventListener("keydown", ev => { if (ev.key === "Enter") ev.preventDefault(); });
    input.addEventListener("input", () => { app._mta20Find = input.value; root.classList.toggle("mta20-searching", !!input.value.trim()); bar.querySelector("[data-setting-none]").hidden = filterSettings(root, input.value) > 0 || !input.value.trim(); });
  }
  // A search finds advanced settings too, even while "Show advanced settings" is off.
  root.classList.toggle("mta20-searching", !!app._mta20Find?.trim());
  if (app._mta20Find) filterSettings(root, app._mta20Find);
}

const onOff = v => typeof v === "boolean" ? t(v ? "MTA20.Help.Settings.On" : "MTA20.Help.Settings.Off") : String(v);

/** Beside each setting a feature tier controls: what the tier recommends, and Reset to tier default when it differs. */
export function tierMarks(root) {
  for (const key of TIER_SETTINGS()) {
    const input = root.querySelector(`[name="mta20.${key}"], [name="${key}"]`);
    if (!input) continue;
    const row = input.closest(".form-group, .mta-form-row, .mta-check, label") ?? input;
    const holder = row.tagName === "LABEL" ? row.parentElement : row;
    holder.querySelector(`:scope > [data-tier-mark="${key}"]`)?.remove();
    const d = tierDefault(key);
    if (!d) continue;
    const mark = root.ownerDocument.createElement("div");
    mark.className = "mta20-tier-mark";
    mark.dataset.tierMark = key;
    const differs = S(key) !== d.value;
    mark.innerHTML = `<i class="fa-solid fa-layer-group"></i> ${t(d.current ? "MTA20.Help.Settings.Recommends" : "MTA20.Help.Settings.RecommendsLast", { tier: esc(tierLabel(d.tier)), value: esc(onOff(d.value)) })}
      ${differs ? `<button type="button" class="mta-btn small" data-tier-reset="${key}"><i class="fa-solid fa-rotate-left"></i> ${t("MTA20.Help.Settings.Reset")}</button>` : `<span class="mta-good"><i class="fa-solid fa-check"></i></span>`}`;
    mark.querySelector("[data-tier-reset]")?.addEventListener("click", async ev => {
      ev.preventDefault(); ev.stopPropagation();
      await resetToTierDefault(key);
      // Show the new value in place: re-rendering the window would throw away anything typed but not yet saved.
      if (input.type === "checkbox") input.checked = !!S(key); else input.value = S(key);
      tierMarks(root);
    });
    if (row.tagName === "LABEL") row.after(mark); else row.append(mark);
  }
}

/* ---------------- /help in chat ---------------- */

const helpLink = (id, label, { open = true } = {}) => `<a class="mta20-help-link" data-mta-help="${id}"${open ? " data-mta-help-open" : ""}>${esc(label ?? PAGES[id]?.title ?? id)}</a>`;
const post = content => ChatMessage.implementation.create({ content, whisper: [game.user.id], speaker: { alias: t("MTA20.Help.Speaker") }, flags: { mta20: { kind: "help" } } });

/**
 * "Start here": five steps for a new player or Storyteller (install, make a character, roll, cast, fight), each with its
 * help page and the tutorial video chapter that shows it (named: the videos' links aren't set). One screen; shown in the
 * welcome window and at the top of the help window's page list.
 */
export const START_HERE = [
  { step: "install", page: "setup", video: "tour", time: "0:14" },
  { step: "character", page: "builder", video: "tour", time: "0:39" },
  { step: "roll", page: "rolling", video: "tour", time: "2:09" },
  { step: "cast", page: "casting", video: "tour", time: "2:35" },
  { step: "fight", page: "combat", video: "combat", time: "1:58" }
];
export function startHereHtml() {
  return `<section class="mta20-start-here"><h3><i class="fa-solid fa-flag-checkered"></i> ${t("MTA20.StartHere.Title")}</h3><ol>${START_HERE.map(s =>
    `<li data-start-step="${s.step}"><b>${t(`MTA20.StartHere.Step.${s.step}`)}</b> ${helpLink(s.page, null, { open: false })}
      <span class="mta-hint">${t("MTA20.StartHere.Video", { video: t(`MTA20.StartHere.Videos.${s.video}`), chapter: t(`MTA20.StartHere.Chapter.${s.step}`), time: s.time })}</span></li>`).join("")}</ol></section>`;
}

/** /help alone: the commands and windows this user can use. */
export async function postHelpIndex(o = {}) {
  const v = viewer(o);
  const cmds = commandsFor(v);
  const pages = pagesFor(v).filter(([, p]) => p.open);
  const start = v.isGM ? "" : `<p><i class="fa-solid fa-user"></i> ${t("MTA20.Help.Chat.PlayerStart", { link: helpLink("player-guide", null, { open: false }) })}</p>
    <p class="mta20-help-start">${PLAYER_START.slice(1).filter(id => pageAllowed(PAGES[id], v)).map(id => helpLink(id, null, { open: false })).join(" · ")}</p>`;
  return post(`<div class="mta-card mta20-help-card" data-help-index><h3><i class="fa-solid fa-circle-question"></i> ${t("MTA20.Help.Chat.IndexTitle")}</h3>
    <p class="mta-hint">${t(v.isGM ? "MTA20.Help.Chat.ForGm" : "MTA20.Help.Chat.ForPlayer", { tier: esc(tierLabel()) })}</p>${start}
    <h4>${t("MTA20.Help.Chat.Commands")}</h4><ul class="mta20-help-cmds">${cmds.map(c => `<li data-help-cmd="${c.cmd}"><code>${c.cmd}</code> ${esc(c.text)}</li>`).join("")}</ul>
    <h4>${t("MTA20.Help.Chat.Windows")}</h4><p class="mta20-help-wins">${pages.map(([id, p]) => helpLink(id, p.title)).join(" · ")}</p>
    <p class="mta-hint">${t("MTA20.Help.Chat.SearchHint")}</p></div>`);
}

/** Is an AI answer possible here? (A text key, and a tier that allows AI.) */
async function aiHelpReady() {
  try { const { aiReady } = await import("../ai/providers.mjs"); return aiReady(); } catch { return false; }
}

const AI_RULES = `You answer questions about a Foundry VTT game system for Mage: The Ascension, using ONLY the help pages given.
Answer in plain, short English (at most four sentences), as steps if it's a how-to. Name buttons and windows as the pages do.
If the pages don't answer the question, say so in one sentence and suggest the closest page. Never use outside knowledge of Foundry or Mage.
Return the id of the one page your answer used most.`;
const AI_SCHEMA = (ids) => ({ type: "object", additionalProperties: false, required: ["help_answer", "page"],
  properties: { help_answer: { type: "string" }, page: { type: "string", enum: ids } } });

/** The AI's answer from the matching pages only. */
export async function aiAnswer(question, hits) {
  const ids = hits.slice(0, 3).map(h => h.id);
  const { generateStructured } = await import("../ai/providers.mjs");
  const r = await generateStructured({ system: [AI_RULES], name: "help_answer", schema: AI_SCHEMA(ids), maxTokens: 500, light: true,
    context: ids.map(id => `PAGE id=${id}\n${pageText(id)}`).join("\n\n---\n\n"), prompt: `Question: ${question}` });
  const page = ids.includes(r?.data?.page) ? r.data.page : ids[0];
  return { answer: String(r?.data?.help_answer ?? "").trim(), page, ids };
}

/**
 * /help <words>: a page the words name opens (with its window); otherwise the AI answers from the matching pages when
 * it can, else the matching pages are listed. Returns what it did: { opened } | { answered, page } | { results }.
 */
export async function helpCommand(arg = "") {
  const q = String(arg ?? "").trim();
  if (!q) { await postHelpIndex(); return { index: true }; }
  const exact = exactPage(q);
  if (exact) { await openPageAndWindow(exact); return { opened: exact }; }
  const hits = searchPages(q);
  const more = list => list.length ? `<p class="mta20-help-results">${list.map(h => helpLink(h.id, h.page.title)).join(" · ")}</p>` : "";
  if (hits.length && await aiHelpReady()) {
    try {
      const a = await aiAnswer(q, hits);
      if (a.answer) {
        await post(`<div class="mta-card mta20-help-card" data-help-answer data-help-page="${a.page}"><h3><i class="fa-solid fa-circle-question"></i> ${esc(q)}</h3>
          <p>${esc(a.answer)}</p><p>${t("MTA20.Help.Chat.FromPage", { link: helpLink(a.page) })}</p>
          <p class="mta-hint">${t("MTA20.Help.Chat.AiNote")}</p>${hits.length > 1 ? `<h4>${t("MTA20.Help.Chat.OtherPages")}</h4>${more(hits.filter(h => h.id !== a.page))}` : ""}</div>`);
        return { answered: true, page: a.page };
      }
    } catch (err) { console.warn("mta20 | help answer", err); }
  }
  await post(`<div class="mta-card mta20-help-card" data-help-search><h3><i class="fa-solid fa-magnifying-glass"></i> ${esc(q)}</h3>
    ${hits.length ? `<p>${t("MTA20.Help.Chat.Matches")}</p>${more(hits)}` : `<p>${t("MTA20.Help.Chat.NoMatch", { link: helpLink("help", null, { open: false }) })}</p>`}</div>`);
  return { results: hits.map(h => h.id) };
}

/* ---------------- the Storyteller tools: find a feature, first steps ---------------- */

/** Features matching the words that this Storyteller can open now (their window's AI kind set up), best first. */
export async function findFeatures(query) {
  const out = [];
  for (const h of searchPages(query, { limit: 20 })) if (await canOpen(h.page)) out.push(h);
  return out.slice(0, 8);
}

let pdfSeen = null;
const hasMap = s => !!(s.background?.src || [...(s.levels ?? [])].some(l => l?.background?.src));
/** First steps for a new chronicle: each knows when the world shows it's done (check), and what opens it. */
export const FIRST_STEPS = [
  { id: "tier", icon: "fa-layer-group", check: () => !!S("featureTier"), open: () => M().setup() },
  { id: "pdf", icon: "fa-book", check: async () => {
    // The library is browsed at most every half minute (the tools redraw often).
    if (pdfSeen && Date.now() - pdfSeen.at < 30000) return pdfSeen.has;
    let has = false; try { const { libraryStatus } = await import("../ai/retrieval.mjs"); has = !!(await libraryStatus())?.pdfs?.length; } catch { /* no library */ }
    pdfSeen = { at: Date.now(), has }; return has; },
    open: () => { const m = game.settings.menus.get("mta20.pdfLibraryMenu"); if (m) new m.type().render({ force: true }); } },
  // Player characters: made with the Builder, or an adventure's pregens (Use pregens confirms, then imports them).
  { id: "characters", icon: "fa-user-pen", check: async () => game.actors.some(a => a.hasPlayerOwner) || (await import("../apps/pregens.mjs")).worldHasPregens(), open: () => M().builder(),
    buttons: [{ key: "builder", run: () => M().builder() }, { key: "pregens", run: () => import("../apps/pregens.mjs").then(m => m.usePregens()) }] },
  { id: "players", icon: "fa-users", check: () => { const ps = game.users.filter(u => !u.isGM); return ps.length > 0 && ps.every(u => u.character); }, open: () => openHelp("player-guide") },
  { id: "clock", icon: "fa-clock", check: () => (game.time?.worldTime ?? 0) > 0, open: () => M().chronicle() },
  { id: "scene", icon: "fa-map", check: () => game.scenes.some(hasMap), open: async () => (await canOpen(PAGES["scene-builder"])) ? M().sceneBuilder() : ui.sidebar?.changeTab?.("scenes", "primary") },
  { id: "npcs", icon: "fa-user-astronaut", check: () => game.actors.some(a => !a.hasPlayerOwner), open: async () => (await canOpen(PAGES.generator)) ? M().generator() : M().builder() },
  { id: "adventure", icon: "fa-book-open", check: async () => { try { const { adventures } = await import("../apps/adventures.mjs"); return adventures().length > 0; } catch { return false; } },
    open: async () => (await canOpen(PAGES["journal-generator"])) ? M().journal() : openHelp("adventures") },
  { id: "roll", icon: "fa-dice-d10", check: () => game.messages.some(m => m.getFlag?.("mta20", "successes") !== undefined), open: () => M().quickRoll() },
  { id: "guide", icon: "fa-user", check: () => false, open: () => openHelp("player-guide") }
];

/** The steps the AI Game Master takes on when it runs an adventure (an adventure in progress, a text AI, the Full tier). */
export const AI_GM_STEPS = ["characters", "players", "clock", "roll", "guide"];
export async function aiGmRuns() {
  try {
    const { tierAllows } = await import("../tiers.mjs"), { aiReady } = await import("../ai/providers.mjs"), { currentAdventure } = await import("../apps/cogm-tools/story.mjs");
    return !!(tierAllows("cogm") && aiReady() && currentAdventure());
  } catch { return false; }
}

/**
 * The steps with their state: { id, icon, label, hint, auto (the world shows it), done, aiGm (the AI Game Master does it),
 * buttons }. Ticks kept by hand are a world setting.
 */
export async function firstSteps() {
  const ticked = S("helpChecklist") ?? {};
  const gm = await aiGmRuns();
  const out = [];
  for (const s of FIRST_STEPS) {
    const label = t(`MTA20.Help.Steps.${s.id}.Label`);
    const buttons = (s.buttons ?? []).map(b => ({ key: b.key, label: t(`MTA20.Help.Steps.${s.id}.Buttons.${b.key}`) }));
    if (gm && AI_GM_STEPS.includes(s.id)) { out.push({ id: s.id, icon: s.icon, label, hint: t("MTA20.Help.Steps.AiGm"), auto: true, done: true, aiGm: true, buttons: [] }); continue; }
    let auto = false;
    try { auto = !!(await s.check()); } catch { /* unknown: by hand */ }
    out.push({ id: s.id, icon: s.icon, label, hint: t(`MTA20.Help.Steps.${s.id}.Hint`), auto, done: auto || !!ticked[s.id], aiGm: false, buttons });
  }
  return out;
}
export async function tickStep(id, on) {
  const ticked = { ...(S("helpChecklist") ?? {}) };
  if (on) ticked[id] = true; else delete ticked[id];
  await game.settings.set("mta20", "helpChecklist", ticked);
}
export const runStep = (id, which = "") => { const s = FIRST_STEPS.find(x => x.id === id); const b = which ? s?.buttons?.find(x => x.key === which) : null; return (b?.run ?? s?.open)?.(); };

/* ---------------- registering ---------------- */

export function registerHelp() {
  game.settings.register("mta20", "helpTips", {
    name: "MTA20.Settings.helpTips.Name", hint: "MTA20.Settings.helpTips.Hint",
    scope: "client", config: true, type: Boolean, default: true
  });
  game.settings.register("mta20", "helpChecklist", { scope: "world", config: false, type: Object, default: {} });
  patchDialogs();

  Hooks.on("renderApplicationV2", (app, element, context, options) => {
    try {
      addHelpButton(app, element);
      const name = app.constructor?.name;
      if (options?.isFirstRender && !app.options?.mta20Help) { const id = helpPageFor(app); if (id) maybeTip(app, id); }
      if (SEARCHABLE.has(name) || name === "SettingsConfig") {
        addSettingsSearch(app);
        tierMarks(name === "SettingsConfig" ? (element.querySelector('section[data-category="system"]') ?? element) : element);
      }
    } catch (err) { console.warn("mta20 | help", err); }
  });

  Hooks.on("chatMessage", (log, message) => {
    const text = String(message).replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
    const m = text.match(/^\/help\b\s*(.*)$/i);
    if (!m) return true;
    helpCommand(m[1]).catch(err => ui.notifications.error(t("MTA20.Help.Error", { error: err.message })));
    return false;
  });

  // Help links in chat (from /help): the page, and its window when the link says so.
  onEveryDocument("click", ev => {
    const a = ev.target.closest?.("[data-mta-help]");
    if (!a) return;
    ev.preventDefault();
    const id = a.dataset.mtaHelp;
    if ("mtaHelpOpen" in a.dataset) openPageAndWindow(id); else openHelp(id);
  });
}
