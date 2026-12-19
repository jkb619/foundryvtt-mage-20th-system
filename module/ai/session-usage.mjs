/**
 * AI cost for this session: every AI request (text and images) made from this browser is added to a running total,
 * shown in a small panel at the bottom left of the screen. "Session" means this browser tab: the total survives a
 * reload (F5) and starts again when the tab or browser is closed, or when the reset button is clicked. The all-time
 * totals in the AI settings are kept separately.
 */
const KEY = "mta20.aiSession";
const blank = () => ({ start: Date.now(), requests: 0, input: 0, cached: 0, cacheWrite: 0, output: 0, reasoning: 0, cost: 0, unpriced: 0, images: 0 });

export function sessionUsage() {
  try { return { ...blank(), ...JSON.parse(sessionStorage.getItem(KEY) ?? "{}") }; } catch { return blank(); }
}
function save(t) { sessionStorage.setItem(KEY, JSON.stringify(t)); Hooks.callAll("mta20AiUsage", t); }

/** Add one text request ({usage, cost}) to the session total. */
export function addTextUsage(r) {
  const t = sessionUsage();
  t.requests += 1;
  for (const k of ["input", "cached", "cacheWrite", "output", "reasoning"]) t[k] += Number(r?.usage?.[k] ?? 0);
  if (r?.cost != null) t.cost += r.cost; else t.unpriced += 1;
  save(t);
}

/** Add one image request (n pictures, cost in dollars or null) to the session total. */
export function addImageUsage(n, cost) {
  const t = sessionUsage();
  t.requests += 1; t.images += n;
  if (cost != null) t.cost += cost; else t.unpriced += 1;
  save(t);
}

export function resetSessionUsage() { save(blank()); }

const k = v => v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e4 ? `${Math.round(v / 1e3)}k` : v >= 1e3 ? `${(v / 1e3).toFixed(1)}k` : String(v);
const usd = c => !c ? "$0.00" : `$${c < 0.01 ? c.toFixed(4) : c < 1 ? c.toFixed(3) : c.toFixed(2)}`;

/** The panel at the bottom left: shown to the Storyteller, and to players once they have used the AI. */
export function registerUsageTracker() {
  const draw = () => {
    const t = sessionUsage();
    let el = document.getElementById("mta-ai-usage");
    const show = game.user.isGM || t.requests > 0;
    if (!show) return el?.remove();
    if (!el) {
      el = document.createElement("div");
      el.id = "mta-ai-usage";
      const host = document.getElementById("players");
      if (host) host.before(el); else (document.getElementById("ui-left") ?? document.body).append(el);
    }
    const tokens = t.input + t.cached + t.cacheWrite + t.output;
    const since = new Date(t.start).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const tip = [`AI this session (since ${since}, this browser)`, `${t.requests} request${t.requests === 1 ? "" : "s"}`,
      `Input ${t.input + t.cached + t.cacheWrite} tokens${t.cached ? ` (${t.cached} from cache)` : ""}`,
      `Output ${t.output} tokens${t.reasoning ? ` (${t.reasoning} reasoning)` : ""}`,
      t.images ? `${t.images} picture${t.images === 1 ? "" : "s"}` : "",
      `Cost ${usd(t.cost)}${t.unpriced ? ` + ${t.unpriced} request${t.unpriced === 1 ? "" : "s"} of unknown price` : ""}`].filter(Boolean).join("<br>");
    el.innerHTML = `<i class="fa-solid fa-coins"></i><span class="mta-ai-usage-text"><b>${usd(t.cost)}${t.unpriced ? "+" : ""}</b> · ${k(tokens)} tokens${t.images ? ` · ${t.images} img` : ""}</span>`
      + `<a class="mta-ai-usage-reset" data-tooltip="Start the session total again"><i class="fa-solid fa-rotate-left"></i></a>`;
    el.dataset.tooltip = tip;
    el.dataset.tooltipDirection = "UP";
    el.querySelector(".mta-ai-usage-reset").onclick = ev => { ev.stopPropagation(); resetSessionUsage(); };
  };
  Hooks.once("ready", draw);
  Hooks.on("mta20AiUsage", draw);
  Hooks.on("renderPlayers", () => { document.getElementById("mta-ai-usage")?.remove(); draw(); });
}
