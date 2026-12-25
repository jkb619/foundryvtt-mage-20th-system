/**
 * AI cost, in a small window (bottom left at first): this session, and the running total of all sessions, each broken
 * down by provider and by the feature that asked (Effect Translator, Scene Builder, Co-GM...).
 *
 * - This session: every AI request (text, pictures, video, speech, music, sound effects) made from this browser tab.
 *   It survives a reload (F5) and starts again when the tab or browser is closed, or when the reset arrow is clicked.
 * - All sessions: the browser's all-time total (the client setting aiUsageTotals, also shown and reset in the AI settings).
 * - The feature is found from the code that made the request (the first file outside the AI plumbing on the call stack),
 *   unless the caller names one.
 * - The window can be minimized (its title still shows the cost), moved to its own browser window (Detach, in the header
 *   menu), or closed; "/cost" in chat, or the button in the AI settings, opens it again. Open or closed and where it was
 *   are remembered per browser.
 */
import { tierAllows } from "../tiers.mjs";
import { t as tr } from "../i18n.mjs";

const KEY = "mta20.aiSession";
const blank = () => ({ start: Date.now(), requests: 0, input: 0, cached: 0, cacheWrite: 0, output: 0, reasoning: 0, cost: 0, unpriced: 0,
  images: 0, videos: 0, speech: 0, music: 0, sfx: 0, by: {} });

/** Company names for the breakdown. */
export const PROVIDER_LABEL = { anthropic: "Anthropic", grok: "xAI", openai: "OpenAI", gemini: "Google", elevenlabs: "ElevenLabs" };

/** Feature names by source file (module/.../<file>.mjs). Files not listed get their name tidied up. */
const FEATURES = {
  translator: "Effect Translator", "scene-builder": "Scene Builder", cogm: "Co-GM", "cogm-bridge": "Co-GM", generator: "Character generator",
  "item-generator": "Item generator", "journal-generator": "Journal generator", "journal-build": "Journal generator", "paint-art": "Paint art",
  portrait: "Portraits", "living-portrait": "Living portraits", narrate: "Narration", "narrate-video": "Narration video",
  "narrate-voice": "Read aloud", "npc-voice": "NPC voices", ambience: "Ambience", soundscape: "Soundscape", diaries: "Diaries",
  paradox: "Paradox", "rule-lookup": "Rule lookup", seeking: "Seekings", "session-recap": "Session recap", tarot: "Tarot",
  "tarot-draw": "Tarot", sorcery: "Sorcery", settings: "AI settings (tests)", cues: "Cues", describe: "Descriptions and narration", help: "Help"
};
/** The AI plumbing: never the feature. */
const PLUMBING = new Set(["providers", "images", "video", "voice", "audio-gen", "session-usage", "retrieval", "knowledge", "era"]);

/** The feature that is making the current AI request, found from the call stack. Call it before the first await. */
export function featureFromStack() {
  const stack = new Error().stack ?? "";
  for (const m of stack.matchAll(/\/module\/(?:[\w-]+\/)*([\w-]+)\.mjs/g)) {
    if (PLUMBING.has(m[1])) continue;
    // The co-GM's tools (apps/cogm-tools/*.mjs) are the co-GM, whichever file holds them.
    if (m[0].includes("/cogm-tools/")) return "Co-GM";
    return FEATURES[m[1]] ?? m[1].replace(/-/g, " ").replace(/^./, c => c.toUpperCase());
  }
  return "Other";
}

/**
 * Feature and provider names are stored in English in the totals (and keyed by them): shown in Foundry's language
 * where the system knows the name (MTA20.Usage.Feature.<id>, MTA20.Usage.Provider.<label>), else as stored.
 */
const FEATURE_ID = Object.fromEntries([...Object.entries(FEATURES), ["other", "Other"], ["earlier", "Earlier"]].reverse()
  .map(([file, name]) => [name, file.replace(/(^|-)(.)/g, (m, a, c) => c.toUpperCase())]));   // the first file of a name
const featureLabel = name => FEATURE_ID[name] ? tr(`MTA20.Usage.Feature.${FEATURE_ID[name]}`) : name;
const providerLabel = name => name === "Earlier" ? tr("MTA20.Usage.Earlier") : name === "Unknown" ? tr("MTA20.Usage.UnknownProvider") : name;

export function sessionUsage() {
  try { return { ...blank(), ...JSON.parse(sessionStorage.getItem(KEY) ?? "{}") }; } catch { return blank(); }
}
function save(t) { sessionStorage.setItem(KEY, JSON.stringify(t)); Hooks.callAll("mta20AiUsage", t); }

/** The all-time total for this browser (all sessions). */
export function allTimeUsage() {
  try { return { ...blank(), start: null, ...(game.settings.get("mta20", "aiUsageTotals") ?? {}) }; }
  catch { return blank(); }
}

/** Add one request to a total (session or all-time). */
function addTo(t, { provider, feature, cost, usage, images, videos, speech, music, sfx }) {
  t.requests = (t.requests ?? 0) + 1;
  for (const k of ["input", "cached", "cacheWrite", "output", "reasoning"]) t[k] = (t[k] ?? 0) + Number(usage?.[k] ?? 0);
  for (const [k, v] of Object.entries({ images, videos, speech, music, sfx })) if (v) t[k] = (t[k] ?? 0) + v;
  if (cost != null) t.cost = (t.cost ?? 0) + cost; else t.unpriced = (t.unpriced ?? 0) + 1;
  const tokens = ["input", "cached", "cacheWrite", "output"].reduce((s, k) => s + Number(usage?.[k] ?? 0), 0);
  t.by ??= {};
  const b = t.by[`${provider}|${feature}`] ??= { provider, feature, requests: 0, cost: 0, unpriced: 0, tokens: 0 };
  b.requests += 1; b.tokens += tokens;
  if (cost != null) b.cost += cost; else b.unpriced += 1;
}

/**
 * Add one AI request to this session's and the all-time totals.
 * @param {object} o
 * @param {string} o.provider   anthropic, grok, openai, gemini, elevenlabs
 * @param {string} [o.feature]  what asked (default "Other"; use featureFromStack() before the first await)
 * @param {number|null} [o.cost]  dollars, or null when the price isn't known
 * @param {object} [o.usage]    tokens: {input, cached, cacheWrite, output, reasoning}
 * @param {number} [o.images]   counts of what was made: images, videos, speech, music, sfx
 */
export function addUsage(o) {
  const entry = { feature: "Other", cost: null, ...o, provider: PROVIDER_LABEL[o.provider] ?? o.provider ?? "Unknown" };
  const t = sessionUsage();
  addTo(t, entry);
  try {
    const a = foundry.utils.deepClone(game.settings.get("mta20", "aiUsageTotals") ?? {});
    a.since ??= new Date().toISOString();
    addTo(a, entry);
    game.settings.set("mta20", "aiUsageTotals", a);
  } catch (err) { console.warn("mta20 | usage totals", err); }
  save(t);
}

export function resetSessionUsage() { save(blank()); }

const k = v => v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e4 ? `${Math.round(v / 1e3)}k` : v >= 1e3 ? `${(v / 1e3).toFixed(1)}k` : String(v);
const usd = c => !c ? "$0.00" : `$${c < 0.01 ? c.toFixed(4) : c < 1 ? c.toFixed(3) : c.toFixed(2)}`;
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
/** "1 picture" / "3 pictures": MTA20.Usage.Count.<what>.One / .Other, each a whole phrase with {n}. */
const plural = (n, what) => tr(`MTA20.Usage.Count.${what}.${n === 1 ? "One" : "Other"}`, { n });
const costText = r => `${usd(r.cost)}${r.unpriced ? "+" : ""}`;

/** What was made, in a line. */
function madeLine(t) {
  return [t.images ? plural(t.images, "Picture") : "", t.videos ? plural(t.videos, "Video") : "", t.speech ? plural(t.speech, "ReadAloud") : "",
    t.music ? plural(t.music, "MusicTrack") : "", t.sfx ? plural(t.sfx, "SoundEffect") : ""].filter(Boolean).join(" · ");
}

/** Rows of the breakdown, summed by provider, by feature, or by both; costliest first. Use from before the breakdown began shows as "Earlier". */
function breakdown(t, by = "both") {
  const rows = new Map();
  for (const b of Object.values(t.by ?? {})) {
    const key = by === "provider" ? b.provider : by === "feature" ? b.feature : `${b.provider}|${b.feature}`;
    const r = rows.get(key) ?? rows.set(key, { provider: b.provider, feature: b.feature, requests: 0, cost: 0, unpriced: 0, tokens: 0 }).get(key);
    r.requests += b.requests; r.cost += b.cost; r.unpriced += b.unpriced; r.tokens += b.tokens;
  }
  const sum = [...rows.values()].reduce((s, r) => ({ requests: s.requests + r.requests, cost: s.cost + r.cost }), { requests: 0, cost: 0 });
  if ((t.requests ?? 0) > sum.requests) rows.set("earlier", { provider: "Earlier", feature: "Earlier", requests: t.requests - sum.requests,
    cost: Math.max(0, (t.cost ?? 0) - sum.cost), unpriced: Math.max(0, (t.unpriced ?? 0) - [...rows.values()].reduce((s, r) => s + r.unpriced, 0)), tokens: 0, earlier: true });
  return [...rows.values()].sort((a, b) => (b.cost - a.cost) || (b.requests - a.requests));
}

const { ApplicationV2 } = foundry.applications.api;

/** The cost window. One instance; reopened by /cost or the AI settings. */
export class AiCostTracker extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "mta-ai-cost",
    classes: ["mta20", "mta-ai-cost"],
    window: { title: "MTA20.Usage.WindowTitle", icon: "fa-solid fa-coins", minimizable: true, resizable: true },
    position: { width: 340, height: "auto" },
    actions: {
      scope: AiCostTracker.#onScope,
      group: AiCostTracker.#onGroup,
      reset: AiCostTracker.#onReset
    }
  };

  /** "session" or "all"; "provider", "feature" or "both". Remembered per browser. */
  get view() { return { scope: "session", group: "provider", ...(game.settings.get("mta20", "aiCostView") ?? {}) }; }

  static #instance = null;
  static get instance() { return (this.#instance ??= new this()); }

  /** Open (or bring forward) the window and remember that it is open. */
  static async open() {
    await game.settings.set("mta20", "aiCostOpen", true);
    const app = this.instance;
    if (app.rendered && app.inClosedWindow) return app.close();   // its own browser window was closed: back to the main window
    if (app.rendered) { app.minimized && await app.maximize(); app.bringToFront?.(); return app; }
    const pos = game.settings.get("mta20", "aiCostPosition") ?? {};
    return app.render({ force: true, position: pos.left != null ? { left: pos.left, top: pos.top, ...(pos.width ? { width: pos.width } : {}) } : this.#defaultPosition() });
  }

  /** Bottom left, just above the player list. */
  static #defaultPosition() {
    const players = document.getElementById("players")?.getBoundingClientRect();
    return { left: 12, top: Math.max(60, (players?.top ?? window.innerHeight - 120) - 230) };
  }

  /** Title: the costs, so a minimized window still shows them. */
  get title() {
    const t = sessionUsage(), a = allTimeUsage();
    return tr("MTA20.Usage.Title", { session: `${usd(t.cost)}${t.unpriced ? "+" : ""}`, all: `${usd(a.cost)}${a.unpriced ? "+" : ""}` });
  }

  async _renderHTML() {
    const { scope, group } = this.view;
    const t = scope === "all" ? allTimeUsage() : sessionUsage();
    const since = scope === "all" ? (t.since ? tr("MTA20.Usage.Since", { when: new Date(t.since).toLocaleDateString() }) : "")
      : tr("MTA20.Usage.Since", { when: new Date(t.start).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) });
    const rows = breakdown(t, group);
    const tokens = t.input + t.cached + t.cacheWrite + t.output;
    const btn = (action, value, label, on) => `<button type="button" data-action="${action}" data-value="${value}" class="${on ? "active" : ""}">${label}</button>`;
    const head = group === "both" ? `<th>${tr("MTA20.Usage.Provider")}</th><th>${tr("MTA20.Usage.FeatureHead")}</th>` : `<th>${group === "provider" ? tr("MTA20.Usage.Provider") : tr("MTA20.Usage.FeatureHead")}</th>`;
    const cells = r => group === "both" ? `<td>${esc(r.earlier ? "" : providerLabel(r.provider))}</td><td>${esc(featureLabel(r.feature))}</td>` : `<td>${esc(group === "provider" ? providerLabel(r.provider) : featureLabel(r.feature))}</td>`;
    const html = `
      <div class="mta-cost-tabs">${btn("scope", "session", tr("MTA20.Usage.ThisSession"), scope === "session")}${btn("scope", "all", tr("MTA20.Usage.AllSessions"), scope === "all")}</div>
      <div class="mta-cost-sum"><b>${costText(t)}</b> <span>${tr(since ? "MTA20.Usage.SumSince" : "MTA20.Usage.Sum", { requests: plural(t.requests, "Request"), tokens: k(tokens), since })}</span>
        ${scope === "session" ? `<a data-action="reset" data-tooltip="${tr("MTA20.Usage.ResetTip")}"><i class="fa-solid fa-rotate-left"></i></a>` : ""}</div>
      ${madeLine(t) ? `<div class="mta-cost-made">${madeLine(t)}</div>` : ""}
      <div class="mta-cost-tabs mta-cost-group">${tr("MTA20.Usage.By", { provider: btn("group", "provider", tr("MTA20.Usage.ByProvider"), group === "provider"), feature: btn("group", "feature", tr("MTA20.Usage.ByFeature"), group === "feature"), both: btn("group", "both", tr("MTA20.Usage.ByBoth"), group === "both") })}</div>
      ${rows.length ? `<table class="mta-cost-table"><thead><tr>${head}<th>${tr("MTA20.Usage.Requests")}</th><th>${tr("MTA20.Usage.Cost")}</th></tr></thead><tbody>`
        + rows.map(r => `<tr>${cells(r)}<td>${r.requests}</td><td>${costText(r)}</td></tr>`).join("") + `</tbody></table>`
        : `<p class="mta-hint">${tr(scope === "all" ? "MTA20.Usage.NoneYet" : "MTA20.Usage.NoneThisSession")}</p>`}
      <p class="mta-hint">${tr(scope === "all" ? "MTA20.Usage.FootAll" : "MTA20.Usage.Foot")}</p>`;
    const div = document.createElement("div");
    div.innerHTML = html;
    return div;
  }

  _replaceHTML(result, content) { content.replaceChildren(result); }

  _onRender(context, options) {
    super._onRender?.(context, options);
    if (this.window?.title) this.window.title.textContent = this.title;
    // While it is in its own browser window, check every second whether that window was closed (Foundry's own signal
    // doesn't always come), and bring it back to the main window when it has been.
    clearInterval(this._watch);
    if (this.element?.ownerDocument !== document) this._watch = setInterval(() => { if (this.inClosedWindow) { clearInterval(this._watch); this.close(); } }, 1000);
  }

  _onPosition(position) {
    super._onPosition?.(position);
    // Remember where it was (main window only; a detached window places itself).
    if (this.window?.windowId) return;
    clearTimeout(this._posTimer);
    this._posTimer = setTimeout(() => game.settings.set("mta20", "aiCostPosition", { left: position.left, top: position.top, width: position.width }), 400);
  }

  /** True when the window was moved to its own browser window and that window has been closed. */
  get inClosedWindow() {
    const doc = this.element?.ownerDocument;
    if (!doc || doc === document) return false;
    const w = doc.defaultView;   // null once that browser window has closed
    return !w || w.closed;
  }

  async close(options = {}) {
    // Closing its own browser window brings it back to the main window; closing the cost window itself keeps it closed
    // (here and after a reload) until /cost.
    clearInterval(this._watch);
    const gone = this.inClosedWindow;
    if (!gone && !options.keepOpenState) await game.settings.set("mta20", "aiCostOpen", false).catch(() => {});
    try { return await super.close(gone ? { ...options, animate: false } : options); }
    catch (err) { if (!gone) throw err; }
    finally {
      if (gone) { AiCostTracker.#instance = null; setTimeout(() => AiCostTracker.open(), 200); }
    }
  }

  /** After a detached browser window closes: if the cost window was in it, bring it back. */
  static redock() { const app = this.#instance; if (app?.rendered && app.inClosedWindow) app.close(); }

  static async #setView(patch) { await game.settings.set("mta20", "aiCostView", { ...this.instance.view, ...patch }); this.instance.render(); }
  static #onScope(_e, el) { return AiCostTracker.#setView({ scope: el.dataset.value }); }
  static #onGroup(_e, el) { return AiCostTracker.#setView({ group: el.dataset.value }); }
  static #onReset() { resetSessionUsage(); }
}

/** Open the cost window (for /cost, the AI settings, and macros). */
export function showCostTracker() { return AiCostTracker.open(); }

/** The cost window: open at start for the Storyteller (and for players once they have used the AI) unless closed; /cost opens it. */
export function registerUsageTracker() {
  const reg = (key, o) => game.settings.register("mta20", key, { config: false, scope: "client", ...o });
  reg("aiCostOpen", { type: Boolean, default: true });
  reg("aiCostPosition", { type: Object, default: {} });
  reg("aiCostView", { type: Object, default: {} });
  const refresh = () => {
    const app = AiCostTracker.instance;
    // The Basic tier hides it (whether it was open is kept for when the tier shows it again).
    if (!tierAllows("ai")) { if (app.rendered) app.close({ keepOpenState: true }); return; }
    if (app.rendered) return app.render();
    const used = sessionUsage().requests > 0 || allTimeUsage().requests > 0;
    if (game.settings.get("mta20", "aiCostOpen") && (game.user.isGM || used)) AiCostTracker.open();
  };
  Hooks.once("ready", refresh);
  Hooks.on("closeDetachedWindow", () => setTimeout(() => AiCostTracker.redock(), 300));
  Hooks.on("mta20AiUsage", refresh);
  Hooks.on("mta20FeatureTier", refresh);
  Hooks.on("clientSettingChanged", key => { if (key === "mta20.aiUsageTotals" && AiCostTracker.instance.rendered) AiCostTracker.instance.render(); });
  Hooks.on("chatMessage", (log, message) => {
    const text = String(message).replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").trim();
    if (!/^\/(ai)?cost\b/i.test(text)) return true;
    showCostTracker();
    return false;
  });
}
