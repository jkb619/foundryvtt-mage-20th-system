/**
 * AI cost, shown in a small panel at the bottom left of the screen: this session, and the running total of all sessions.
 *
 * - This session: every AI request (text and images) made from this browser tab. It survives a reload (F5) and starts
 *   again when the tab or browser is closed, or when the reset arrow is clicked.
 * - All sessions: the browser's all-time total (the client setting aiUsageTotals, also shown and reset in the AI
 *   settings). Text requests are added to it in providers.mjs; pictures are added here.
 */
const KEY = "mta20.aiSession";
const blank = () => ({ start: Date.now(), requests: 0, input: 0, cached: 0, cacheWrite: 0, output: 0, reasoning: 0, cost: 0, unpriced: 0, images: 0, videos: 0 });

export function sessionUsage() {
  try { return { ...blank(), ...JSON.parse(sessionStorage.getItem(KEY) ?? "{}") }; } catch { return blank(); }
}
function save(t) { sessionStorage.setItem(KEY, JSON.stringify(t)); Hooks.callAll("mta20AiUsage", t); }

/** The all-time total for this browser (all sessions). */
export function allTimeUsage() {
  try { return { requests: 0, input: 0, cached: 0, cacheWrite: 0, output: 0, reasoning: 0, cost: 0, unpriced: 0, images: 0, videos: 0, ...(game.settings.get("mta20", "aiUsageTotals") ?? {}) }; }
  catch { return blank(); }
}

/** Add one text request ({usage, cost}) to the session total. (providers.mjs adds it to the all-time total.) */
export function addTextUsage(r) {
  const t = sessionUsage();
  t.requests += 1;
  for (const k of ["input", "cached", "cacheWrite", "output", "reasoning"]) t[k] += Number(r?.usage?.[k] ?? 0);
  if (r?.cost != null) t.cost += r.cost; else t.unpriced += 1;
  save(t);
}

/** Add one image request (n pictures, cost in dollars or null) to the session and all-time totals. */
export function addImageUsage(n, cost) {
  const t = sessionUsage();
  t.requests += 1; t.images += n;
  if (cost != null) t.cost += cost; else t.unpriced += 1;
  try {
    const a = foundry.utils.deepClone(game.settings.get("mta20", "aiUsageTotals") ?? {});
    a.since ??= new Date().toISOString();
    a.requests = (a.requests ?? 0) + 1; a.images = (a.images ?? 0) + n;
    if (cost != null) a.cost = (a.cost ?? 0) + cost; else a.unpriced = (a.unpriced ?? 0) + 1;
    game.settings.set("mta20", "aiUsageTotals", a);
  } catch (err) { console.warn("mta20 | usage totals", err); }
  save(t);
}

/** Add n videos (estimated cost in dollars) to the session and all-time totals. */
export function addVideoUsage(n, cost) {
  const t = sessionUsage();
  t.requests += 1; t.videos = (t.videos ?? 0) + n;
  if (cost != null) t.cost += cost; else t.unpriced += 1;
  try {
    const a = foundry.utils.deepClone(game.settings.get("mta20", "aiUsageTotals") ?? {});
    a.since ??= new Date().toISOString();
    a.requests = (a.requests ?? 0) + 1; a.videos = (a.videos ?? 0) + n;
    if (cost != null) a.cost = (a.cost ?? 0) + cost; else a.unpriced = (a.unpriced ?? 0) + 1;
    game.settings.set("mta20", "aiUsageTotals", a);
  } catch (err) { console.warn("mta20 | usage totals", err); }
  save(t);
}

/** Add one spoken passage (characters read) to the session and all-time totals. Speech prices aren't reported, so it counts as unpriced. */
export function addSpeechUsage(chars) {
  const t = sessionUsage();
  t.requests += 1; t.speech = (t.speech ?? 0) + 1; t.unpriced += 1;
  try {
    const a = foundry.utils.deepClone(game.settings.get("mta20", "aiUsageTotals") ?? {});
    a.since ??= new Date().toISOString();
    a.requests = (a.requests ?? 0) + 1; a.speech = (a.speech ?? 0) + 1; a.unpriced = (a.unpriced ?? 0) + 1;
    game.settings.set("mta20", "aiUsageTotals", a);
  } catch (err) { console.warn("mta20 | usage totals", err); }
  save(t);
}

export function resetSessionUsage() { save(blank()); }

const k = v => v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e4 ? `${Math.round(v / 1e3)}k` : v >= 1e3 ? `${(v / 1e3).toFixed(1)}k` : String(v);
const usd = c => !c ? "$0.00" : `$${c < 0.01 ? c.toFixed(4) : c < 1 ? c.toFixed(3) : c.toFixed(2)}`;

function lines(t) {
  return [`${t.requests} request${t.requests === 1 ? "" : "s"}`,
    `Input ${(t.input + t.cached + t.cacheWrite).toLocaleString()} tokens${t.cached ? ` (${t.cached.toLocaleString()} from cache)` : ""}`,
    `Output ${t.output.toLocaleString()} tokens${t.reasoning ? ` (${t.reasoning.toLocaleString()} reasoning)` : ""}`,
    t.images ? `${t.images} picture${t.images === 1 ? "" : "s"}` : "",
    t.videos ? `${t.videos} video${t.videos === 1 ? "" : "s"} (estimated cost)` : "",
    t.speech ? `${t.speech} passage${t.speech === 1 ? "" : "s"} read aloud` : "",
    `Cost ${usd(t.cost)}${t.unpriced ? ` + ${t.unpriced} request${t.unpriced === 1 ? "" : "s"} of unknown price` : ""}`].filter(Boolean);
}

/** The panel at the bottom left: shown to the Storyteller, and to players once they have used the AI. */
export function registerUsageTracker() {
  const draw = () => {
    const t = sessionUsage(), a = allTimeUsage();
    let el = document.getElementById("mta-ai-usage");
    const show = game.user.isGM || t.requests > 0 || a.requests > 0;
    if (!show) return el?.remove();
    if (!el) {
      el = document.createElement("div");
      el.id = "mta-ai-usage";
      const host = document.getElementById("players");
      if (host) host.before(el); else (document.getElementById("ui-left") ?? document.body).append(el);
    }
    const tokens = t.input + t.cached + t.cacheWrite + t.output;
    const since = new Date(t.start).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const allSince = a.since ? new Date(a.since).toLocaleDateString() : "";
    const tip = [`<b>This session</b> (since ${since})`, ...lines(t), "",
      `<b>All sessions</b>${allSince ? ` (since ${allSince})` : ""}`, ...lines(a), "",
      "This browser only. The arrow restarts this session; the all-time total is reset in the AI settings."].join("<br>");
    el.innerHTML = `<i class="fa-solid fa-coins"></i><span class="mta-ai-usage-text"><b>${usd(t.cost)}${t.unpriced ? "+" : ""}</b> session`
      + ` · <b>${usd(a.cost)}${a.unpriced ? "+" : ""}</b> all · ${k(tokens)} tok</span>`
      + `<a class="mta-ai-usage-reset" data-tooltip="Start this session's total again"><i class="fa-solid fa-rotate-left"></i></a>`;
    el.dataset.tooltip = tip;
    el.dataset.tooltipDirection = "UP";
    el.querySelector(".mta-ai-usage-reset").onclick = ev => { ev.stopPropagation(); resetSessionUsage(); };
  };
  Hooks.once("ready", draw);
  Hooks.on("mta20AiUsage", draw);
  Hooks.on("clientSettingChanged", key => { if (key === "mta20.aiUsageTotals") draw(); });
  Hooks.on("renderPlayers", () => { document.getElementById("mta-ai-usage")?.remove(); draw(); });
}
