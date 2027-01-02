/**
 * Play test: a short scripted game on the throwaway world, played by a Storyteller and two players, each in their own
 * browser context, with no human input. It checks real play across clients and what each person can and can't see:
 * the scene and a hidden token, in-character chat and a co-GM whisper, a roll with the Storyteller's /mod modifier,
 * magick and Paradox, a combat round, a prepared chase, a handout, table playback (and a forged playback message),
 * speech to chat, a week passing with recovery and rumours, and closing the adventure.
 *
 *   node dev/play-test.mjs                         start a private Foundry server, play, stop it
 *   node dev/play-test.mjs http://localhost:30000  play on a server that's already running (dev/release-check.mjs)
 *   PLAYTEST_RECORD=<folder>                       also film each browser (GM, P1, P2) to <folder>/<client>.webm
 *   node dev/play-test.mjs --tier basic [url]      the same session at the Basic tier, with no AI at all (below)
 *
 * Tiers (--tier, or PLAYTEST_TIER):
 *   full   (default) the world at the Full tier; the AI is the mock (dev/mock_ai.mjs), the co-GM and speech to chat on.
 *          P2 plays from a phone (390x844, touch, Touch and phone mode on) throughout, and step 11 drives it with real
 *          touch input: the bottom bar, a tapped roll, the chat drawer, pan and pinch on the map, a second finger on a
 *          token (ignored, with no errors), a tap to target someone else's token, and the Ruler with a waypoint.
 *          The double tap on a token is in the smoke test. Step 12 runs the AI Storyteller: Start game with both players
 *          joining, Start playing, and the Storyteller playing a character alone in one window.
 *   basic  the world at the Basic tier, and no AI set up in any browser (every AI provider and key blank, not even the
 *          mock running). The same session, minus what is AI by nature: chat in character with the Storyteller's own /w,
 *          /mod rolls, magick and Paradox, combat with damage rolled from the attack card, a chase written by hand on
 *          the built-in legs, a handout made by hand, a cue from a file, forged playback ignored, a week passing with
 *          recovery, and closing the adventure with the outcome filled in by hand. Speech to chat is checked to be
 *          unavailable (no microphone button, the key does nothing). Every browser fails the step on any request to an
 *          AI host or the mock's port (fetch, XMLHttpRequest, WebSocket, or anything the page loads), on any AI button
 *          on screen, and on any console or page error.
 *
 * Everything it makes (two temporary player users with blank passwords, their characters, NPCs, a scene, tokens,
 * journals, a cue) is removed afterwards, and every setting it changes is put back. Only the world mta-resonance-test,
 * only on this computer. Exits non-zero if any step fails, and prints a pass/fail table per step and per client.
 *
 * Settings, as environment variables:
 *   SMOKE_PLAYWRIGHT  a playwright module path, if it isn't installed here
 *   SMOKE_HEADLESS=1  hide the browser windows;  SMOKE_CHANNEL (default msedge)
 *   FOUNDRY_MAIN, FOUNDRY_DATA, SMOKE_WORLD, SMOKE_PORT   as for dev/release-check.mjs (only when it starts its own server)
 *   PLAYTEST_MOCK_PORT  the mock AI's port (default 30112)
 * Key environment variables (dev/env-keys.mjs) are never used here: Full runs on the mock, Basic has no AI at all.
 */
import { createRequire } from "node:module";
import { spawn, execSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import net from "node:net";

const require = createRequire(import.meta.url);
const pw = (() => {
  for (const p of [process.env.SMOKE_PLAYWRIGHT, "playwright"].filter(Boolean)) {
    try { return require(p); } catch { /* next */ }
  }
  throw new Error("Playwright not found: npm i playwright, or set SMOKE_PLAYWRIGHT.");
})();

const HERE = dirname(fileURLToPath(import.meta.url));
const MAIN = process.env.FOUNDRY_MAIN || "F:/FoundryVTT/Foundry Virtual Tabletop/resources/app/main.js";
const DATA = process.env.FOUNDRY_DATA || join(process.env.LOCALAPPDATA ?? "", "FoundryVTT");
const WORLD = process.env.SMOKE_WORLD || "mta-resonance-test";
const PORT = Number(process.env.SMOKE_PORT || 30000);
const MOCK_PORT = Number(process.env.PLAYTEST_MOCK_PORT || 30112);
const ARGS = process.argv.slice(2);
const tierAt = ARGS.findIndex(a => a === "--tier" || a.startsWith("--tier="));
const TIER = String((tierAt < 0 ? "" : ARGS[tierAt].includes("=") ? ARGS[tierAt].split("=")[1] : ARGS[tierAt + 1]) || process.env.PLAYTEST_TIER || "full").toLowerCase();
if (!["full", "basic"].includes(TIER)) { console.error(`[play-test] unknown tier "${TIER}": full or basic.`); process.exit(2); }
const BASIC = TIER === "basic";
const GIVEN = ARGS.filter((a, i) => !a.startsWith("--") && !(tierAt >= 0 && i === tierAt + 1 && !ARGS[tierAt].includes("="))).at(0) || "";
/**
 * Where an AI request would go: the AI companies' APIs (and the browser speech models' downloads), the play test's and
 * the smoke test's mock, and the co-GM bridge. In Basic, any request there fails the step.
 */
const AI_HOSTS = ["api.anthropic.com", "api.openai.com", "api.grok.com", "api.x.ai", "generativelanguage.googleapis.com", "aiplatform.googleapis.com",
  "api.elevenlabs.io", "openrouter.ai", "api.mistral.ai", "api.deepseek.com", "huggingface.co", "hf.co", "api.replicate.com", "api.stability.ai",
  "api.lumalabs.ai", "klingai.com", "api.runwayml.com", "fal.run", "cdn.jsdelivr.net/npm/@huggingface", "cdn.jsdelivr.net/npm/onnxruntime"];
const AI_RE_SRC = `^(?:https?|wss?)://(?:[^/]*\\.)?(?:${AI_HOSTS.map(h => h.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})|^(?:https?|wss?)://(?:localhost|127\\.0\\.0\\.1|\\[::1\\]):(?:${MOCK_PORT}|30111|30099)(?:/|$)`;
const AI_RE = new RegExp(AI_RE_SRC, "i");
const URL = GIVEN || `http://localhost:${PORT}`;
const headless = process.env.SMOKE_HEADLESS === "1";
const say = m => console.log(`[play-test] ${m}`);
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Never the world you play in, never another computer.
if (WORLD === "my-mage-test") { console.error("[play-test] refusing to run on my-mage-test: use a throwaway world."); process.exit(2); }
if (!/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?\/?$/.test(URL)) { console.error(`[play-test] ${URL} isn't a server on this computer; refusing.`); process.exit(2); }

const portBusy = port => new Promise(ok => { const s = net.connect(port, "127.0.0.1"); s.once("connect", () => { s.destroy(); ok(true); }); s.once("error", () => ok(false)); });

/* ---------------- the server: reuse the one given, or start (and later stop) our own ---------------- */

let server = null, serverLog = "";
async function startServer() {
  if (await portBusy(PORT)) throw new Error(`port ${PORT} is in use: close what uses it, or pass the URL of a running throwaway server.`);
  if (!existsSync(MAIN)) throw new Error(`Foundry not found at ${MAIN}; set FOUNDRY_MAIN.`);
  if (!existsSync(join(DATA, "Data", "worlds", WORLD))) throw new Error(`the world "${WORLD}" doesn't exist in ${DATA}.`);
  say(`starting Foundry on port ${PORT} with the world ${WORLD}…`);
  server = spawn(process.execPath, [MAIN, `--dataPath=${DATA}`, `--port=${PORT}`, "--noupnp", `--world=${WORLD}`], { stdio: ["ignore", "pipe", "pipe"] });
  server.stdout.on("data", d => { serverLog += d; }); server.stderr.on("data", d => { serverLog += d; });
  const ok = await new Promise(done => {
    const t = setTimeout(() => done(false), 120000);
    const watch = () => { if (/Server started and listening/.test(serverLog)) { clearTimeout(t); done(true); } else if (server.exitCode !== null) { clearTimeout(t); done(false); } else setTimeout(watch, 300); };
    watch();
  });
  if (!ok) { await stopServer(); throw new Error(`Foundry didn't start:\n${serverLog.slice(-1500)}`); }
}
/** Stop the server we started, by its own process id (never anything else on the port). */
async function stopServer() {
  if (!server || server.exitCode !== null) return;
  const pid = server.pid, gone = new Promise(r => server.once("exit", r));
  try { server.kill(); } catch { /* gone */ }
  await Promise.race([gone, sleep(15000)]);
  if (server.exitCode === null && process.platform === "win32") { try { execSync(`taskkill /PID ${pid} /T /F`, { stdio: "ignore" }); } catch { /* gone */ } }
  for (let i = 0; i < 30 && await portBusy(PORT); i++) await sleep(1000);
  await sleep(3000);
}

/* ---------------- results ---------------- */

const CLIENTS = ["GM", "P1", "P2"];
const steps = [];
let cur = null;
const pages = {};
const consoleErrors = { GM: [], P1: [], P2: [] };

function record(who, ok, note) {
  (cur.clients[who] ??= []).push({ ok, note });
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${who.padEnd(2)}  ${note}`);
}
const withTimeout = (p, ms, what) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(`${what} timed out after ${ms / 1000} s`)), ms))]);
/** Run a function in a client's page (no record). */
const on = (who, fn, arg = {}) => withTimeout(pages[who].evaluate(fn, arg), 90000, `${who}`);
/** A check in a client's page: recorded for that client under the current step; a failure ends the step. */
async function check(who, what, fn, arg = {}) {
  let v;
  try { v = await on(who, fn, arg); }
  catch (err) { const m = String(err?.message ?? err).replace(/^page\.evaluate: (Error: )?/, "").split("\n")[0]; record(who, false, `${what}: ${m}`); throw new StepFailed(); }
  record(who, true, `${what}${typeof v === "string" && v ? `: ${v}` : v?.note ? `: ${v.note}` : ""}`);
  return v;
}
/** A setup action in a client's page: only recorded if it fails. */
async function act(who, what, fn, arg = {}) {
  try { return await on(who, fn, arg); }
  catch (err) { const m = String(err?.message ?? err).replace(/^page\.evaluate: (Error: )?/, "").split("\n")[0]; record(who, false, `${what}: ${m}`); throw new StepFailed(); }
}
class StepFailed extends Error {}
async function step(name, fn) {
  cur = { name, clients: {} }; steps.push(cur);
  console.log(`\n${name}`);
  try { await fn(); }
  catch (err) { cur.aborted = true; if (!(err instanceof StepFailed)) record("GM", false, `harness: ${String(err?.message ?? err).split("\n")[0]}`); }
  if (BASIC) await basicClean();
}

/* ---------------- Basic: no AI request, no AI button, no error, on any client ---------------- */

const logged = {};                                   // clients that have joined the game
const netAi = { GM: [], P1: [], P2: [] };            // AI requests seen by the browser itself (anything the page loads)
const seen = { GM: { err: 0, net: 0 }, P1: { err: 0, net: 0 }, P2: { err: 0, net: 0 } };
const pageAi = { GM: 0, P1: 0, P2: 0 };             // AI requests the page hooks refused

/**
 * Installed before any page script (Basic only): fetch, XMLHttpRequest, WebSocket and sendBeacon refuse, and note, any
 * request to an AI host or the mock's port. Nothing is sent.
 */
function aiGuard(src) {
  const re = new RegExp(src, "i");
  const calls = window.__ptAiCalls = [];
  const abs = u => { try { return new URL(String(u?.url ?? u ?? ""), location.href).href; } catch { return String(u ?? ""); } };
  const hit = (kind, u) => { const url = abs(u); if (!re.test(url)) return false; calls.push({ kind, url: url.slice(0, 160), at: Date.now(), stack: String(new Error().stack ?? "").split("\n").slice(2, 5).map(l => l.trim()).join(" < ") }); return true; };
  const blocked = url => new TypeError(`play test (Basic): blocked an AI request to ${abs(url).slice(0, 120)}`);
  const f = window.fetch;
  window.fetch = function (input, init) { if (hit("fetch", input)) return Promise.reject(blocked(input)); return f.call(this, input, init); };
  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) { if (hit("xhr", url)) throw blocked(url); return open.call(this, method, url, ...rest); };
  const WS = window.WebSocket;
  window.WebSocket = new Proxy(WS, { construct(target, args, nt) { if (hit("websocket", args[0])) throw blocked(args[0]); return Reflect.construct(target, args, nt); } });
  if (navigator.sendBeacon) { const b = navigator.sendBeacon.bind(navigator); navigator.sendBeacon = (url, data) => hit("beacon", url) ? false : b(url, data); }
}

/** After each Basic step, on every client in the game: no AI request (page or network), no AI button on screen, no new error. */
async function basicClean() {
  for (const who of CLIENTS) {
    if (!logged[who] || !pages[who] || pages[who].isClosed()) continue;
    const errs = consoleErrors[who].slice(seen[who].err), net = netAi[who].slice(seen[who].net);
    seen[who] = { err: consoleErrors[who].length, net: netAi[who].length };
    pageAi[who] += await on(who, () => window.__ptAiCalls?.length ?? 0).catch(() => 0);
    try {
      await check(who, "Basic: no AI request, no AI button on screen, no console or page error", async ({ errs, net }) => {
        const calls = window.__ptAiCalls;
        PT.must(Array.isArray(calls), "the AI request guard isn't installed in this page");
        const fresh = calls.splice(0);
        PT.must(!fresh.length, `${fresh.length} AI request(s): ${fresh.slice(0, 3).map(c => `${c.kind} ${c.url} (${c.stack})`).join("; ")}`);
        PT.must(!net.length, `${net.length} AI request(s) on the network: ${net.slice(0, 3).join(", ")}`);
        const bits = PT.aiBits(document.body, true);
        PT.must(!bits.length, `AI on screen: ${bits.slice(0, 4).join("; ")}`);
        PT.must(!errs.length, `${errs.length} error(s): ${errs[0]?.slice(0, 200)}`);
        return "";
      }, { errs, net });
    } catch (err) { if (!(err instanceof StepFailed)) record(who, false, `harness: ${String(err?.message ?? err).split("\n")[0]}`); }
  }
}

/* ---------------- each browser's AI settings: blanked in Basic, the mock in Full; put back exactly at the end ---------------- */

const aiKept = {};   // per client: the AI settings as they were (kept here, never printed)
/** Keep every AI provider, key, address and model setting (text, pictures, video, voice, music and effects, speech to text) and the co-GM bridge. */
async function keepAi(who) {
  aiKept[who] = await act(who, "keep this browser's AI settings", () => {
    const keys = [...game.settings.settings.values()].filter(s => s.namespace === "mta20" && (s.key === "cogmBridge" || /^ai[A-Za-z]*(Provider|Key|BaseUrl|Model)(_[A-Za-z0-9]+)?$/.test(s.key))).map(s => s.key);
    if (keys.length < 15) throw new Error(`only ${keys.length} AI settings found`);
    return Object.fromEntries(keys.map(k => [k, game.settings.get("mta20", k)]));
  });
}
/** Basic: every AI setting back to its blank default (no provider, no key, the co-GM bridge off). */
async function blankAi(who) {
  return act(who, "blank every AI provider and key in this browser", async keys => {
    for (const k of keys) { const def = game.settings.settings.get(`mta20.${k}`)?.default; const blank = typeof def === "boolean" ? false : typeof def === "string" ? "" : def; if (game.settings.get("mta20", k) !== blank) await game.settings.set("mta20", k, blank); }
    return keys.length;
  }, Object.keys(aiKept[who] ?? {}));
}
/** Put this browser's AI settings back as they were. */
async function restoreAi(who) {
  if (!aiKept[who] || !pages[who] || pages[who].isClosed()) return "";
  return withTimeout(pages[who].evaluate(async kept => {
    for (const [k, v] of Object.entries(kept)) if (JSON.stringify(game.settings.get("mta20", k)) !== JSON.stringify(v)) await game.settings.set("mta20", k, v);
    const off = Object.entries(kept).filter(([k, v]) => JSON.stringify(game.settings.get("mta20", k)) !== JSON.stringify(v)).map(([k]) => k);
    if (off.length) throw new Error(`not put back: ${off.join(", ")}`);
    return `${Object.keys(kept).length} AI settings put back`;
  }, aiKept[who]), 60000, `${who} AI settings`);
}

/* ---------------- helpers installed in every page ---------------- */

function installHelpers() {
  const PT = window.PT = {
    sleep: ms => new Promise(r => setTimeout(r, ms)),
    must(c, m) { if (!c) throw new Error(m); },
    async until(fn, what, ms = 15000) {
      const t = Date.now(); let last;
      while (Date.now() - t < ms) { try { const v = await fn(); if (v) return v; } catch (e) { last = e; } await PT.sleep(100); }
      throw new Error(`timed out waiting for ${what}${last ? ` (${last.message})` : ""}`);
    },
    text(html) { const d = document.createElement("div"); d.innerHTML = html ?? ""; return d.textContent.replace(/\s+/g, " ").trim(); },
    /** The newest open window whose title matches. */
    dialog: (re, ms) => PT.until(() => [...foundry.applications.instances.values()].filter(a => re.test(a.title ?? "") && a.element?.isConnected).pop(), `a window ${re}`, ms),
    submit: d => (d.element.querySelector("footer button[data-action=roll], footer button[data-action=ok], footer button.default, footer button") ?? d.element.querySelector("button[type=submit]")).click(),
    set(d, name, v) { const el = d.element.querySelector(`[name="${name}"]`); if (!el) throw new Error(`no field ${name}`); if (el.type === "checkbox") el.checked = !!v; else el.value = v; el.dispatchEvent(new Event("change", { bubbles: true })); },
    /** Fixed dice: each die shows the next face of the list. */
    dice(faces) { let i = 0; CONFIG.Dice.randomUniform = () => 1 - (faces[i++ % faces.length] - 0.5) / 10; },
    realDice: CONFIG.Dice.randomUniform,
    restoreDice() { CONFIG.Dice.randomUniform = PT.realDice; },
    /** What this browser received: system socket messages, every socket event (as text), and pings drawn. */
    log: { sys: [], any: [], pings: [] },
    heard: (since, re) => PT.log.any.filter(e => e.at >= since && (re.test(e.ev) || re.test(e.s))),
    /**
     * Foundry sends every world document to every browser, whatever its ownership, so "Storyteller-only" means what a
     * player can open or see: the documents they may observe (and chat they're shown), plus everything on screen.
     */
    seen: d => d.documentName === "ChatMessage" ? d.visible : d.documentName === "Folder" ? true : d.testUserPermission(game.user, "LIMITED"),
    dump() {
      const cols = [game.actors, game.items, game.scenes, game.folders, game.journal, game.messages, game.combats, game.tables, game.playlists, game.macros, game.cards];
      return JSON.stringify(cols.map(c => c?.contents?.filter(d => d.documentName === "Combat" || PT.seen(d)).map(d => d.toObject()) ?? [])) + document.body.innerText;
    },
    /** Storyteller-only journals this player can open, or that their Journal sidebar lists (by flag). */
    openable: keys => game.journal.filter(j => keys.some(k => j.getFlag("mta20", k) !== undefined) && (j.testUserPermission(game.user, "LIMITED") || j.visible)).map(j => j.name),
    /** A flag on the documents a player can open or see, and their embedded ones (tokens, items, pages). */
    flagHolders(key) {
      const out = [];
      const look = d => { if (d?.flags?.mta20 && key in d.flags.mta20) out.push(`${d.documentName ?? "?"} ${d.name ?? d.id}`); };
      for (const c of [game.actors, game.items, game.scenes, game.folders, game.journal, game.messages]) for (const d of c) {
        if (!PT.seen(d)) continue;
        look(d);
        for (const e of [...(d.items ?? []), ...(d.tokens ?? []), ...(d.pages ?? [])]) look(e);
      }
      return out;
    },
    chatHas: id => [...document.querySelectorAll(`[data-message-id="${id}"]`)].find(el => el.isConnected),
    /**
     * AI buttons and links under `root` (on screen only, or all): the system's AI classes and buttons, a control with the
     * AI wand icon, or a control whose words say AI. Returns a short description of each.
     */
    aiBits(root = document.body, onScreen = true) {
      if (!root) return [];
      const CTRL = "button, a, [data-action], [role=button]";
      const out = new Set(root.querySelectorAll(".mta-ai, .mta-ai-icon, .mta-prose-bar, .mta-journalgen-btn, .mta-itemgen-btn, .mta-maptest-btn, .mta-rule-ask, .mta-ptt-btn, .mta-live-btn, [data-cogm-open], [data-action=seeking], [data-action=npcTalk], [data-tool^='Co-GM'], [data-tool='AI Assistant'], [data-tool='AI costs']"));
      for (const i of root.querySelectorAll(".fa-wand-magic-sparkles:not(.mta-improv-icon)")) { const c = i.closest(CTRL); if (c && root.contains(c)) out.add(c); }
      // By its words (a tooltip that only describes a tool, "made by hand or with AI", isn't an AI button, and nor is a
      // folder or document the world's owner named "AI …" in a sidebar).
      for (const c of root.querySelectorAll(CTRL)) if (!c.closest(".directory-item, .folder-header, .entry-name") && /\bAI\b|AI Assistant/.test(`${c.textContent} ${c.getAttribute("aria-label") ?? ""}`)) out.add(c);
      const shown = el => el.isConnected && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
      return [...out].filter(el => !onScreen || shown(el)).map(el => `${el.tagName.toLowerCase()}${typeof el.className === "string" && el.className.trim() ? `.${el.className.trim().split(/\s+/).join(".")}` : ""} "${(el.textContent.trim() || el.dataset?.tooltip || "").replace(/\s+/g, " ").slice(0, 40)}"${el.closest(".application, .app")?.id ? ` in #${el.closest(".application, .app").id}` : ""}`);
    }
  };
  game.socket.on("system.mta20", (msg, sender) => PT.log.sys.push({ action: msg?.action, sender, at: Date.now(), msg }));
  // Every incoming socket event, as text (socket.io's onevent sees them all, whatever the listener).
  const sock = game.socket, onevent = sock.onevent;
  sock.onevent = function (packet) {
    const [ev, ...args] = packet?.data ?? [];
    let s = ""; try { s = JSON.stringify(args).slice(0, 300000); } catch { /* circular */ }
    window.PT?.log.any.push({ ev: String(ev), s, at: Date.now() });
    return onevent.call(this, packet);
  };
  // Every ping this browser draws (its own, or another user's): wrapped on the layer's class, which outlives scene changes.
  const proto = canvas.controls.constructor.prototype;
  if (!proto.__ptWrapped) {
    const orig = proto.handlePing;
    proto.handlePing = function (user, position, data) { window.PT?.log.pings.push({ user: user?.id, x: position?.x, y: position?.y, at: Date.now() }); return orig.call(this, user, position, data); };
    proto.__ptWrapped = true;
  }
  return true;
}

/* ---------------- the run ---------------- */

let browser = null, mock = null, exitCode = 0;
const S = {};   // ids shared between steps

async function login(who, user) {
  const page = pages[who];
  // Foundry's own warning that a phone's screen is small is expected on the phone client (P2 at Full).
  page.on("console", m => { if (m.type() === "error" && !/favicon|WebSocket|ERR_ABORTED|net::|AudioContext|404 \(Not Found\)/i.test(m.text()) && !(who === "P2" && !BASIC && /requires a (screen resolution|usable window dimensions) of/.test(m.text()))) consoleErrors[who].push(m.text()); });
  page.on("pageerror", e => consoleErrors[who].push(`pageerror: ${e.message} [${cur?.name?.split(":")[0] ?? ""}] ${String(e.stack ?? "").split("\n").slice(1, 4).map(l => l.trim()).join(" < ")}`));
  await page.goto(`${URL}/join`);
  await page.waitForSelector("select[name=userid], select[name=userId]", { timeout: 60000 });
  await page.selectOption("select[name=userid], select[name=userId]", { label: user });
  const pass = await page.$("input[name=password]"); if (pass) await pass.fill("");
  // On the phone, Foundry's join page shows its small-window warning over the form: clear it, then press Join.
  await page.evaluate(() => document.querySelectorAll("#notifications li, #notifications .notification").forEach(n => n.remove()));
  await page.$eval("button[name=join]", b => b.click());
  await page.waitForURL(/\/game/, { timeout: 60000 });
  await page.waitForFunction(() => window.game?.ready === true && window.canvas, null, { timeout: 120000 });
  await page.waitForTimeout(1500);
  await page.keyboard.press("Shift");   // the first gesture: Foundry holds sound until there is one
  await page.evaluate(installHelpers);
  await page.evaluate(b => { window.PTbasic = b; }, BASIC);
  logged[who] = true;
}

try {
  if (!GIVEN) await startServer();
  else if (!await portBusy(Number(new globalThis.URL(URL).port || 80))) throw new Error(`nothing is listening at ${URL}.`);

  // Full: the mock AI answers. Basic: no AI at all, not even the mock.
  say(`tier ${TIER}${BASIC ? ": no AI set up in any browser, no mock running" : ": the AI is the mock on port " + MOCK_PORT}`);
  if (!BASIC) {
    mock = spawn(process.execPath, [join(HERE, "mock_ai.mjs"), join(tmpdir(), "mta20-playtest-mock-log.jsonl")], { env: { ...process.env, MOCK_PORT: String(MOCK_PORT) }, stdio: "ignore" });
    await sleep(800);
  }

  browser = await pw.chromium.launch({ channel: process.env.SMOKE_CHANNEL ?? "msedge", headless,
    args: ["--mute-audio", "--autoplay-policy=no-user-gesture-required", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream",
      ...(headless ? ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] : [])] });
  const ctx = {};
  for (const [i, who] of CLIENTS.entries()) {
    // At Full, P2 plays from a phone: a 390x844 touch screen, Touch and phone mode on (step 11).
    const phone = !BASIC && who === "P2";
    // PLAYTEST_RECORD=<folder>: each browser is filmed as it plays (Playwright's own recording, saved as <client>.webm).
    const size = phone ? { width: 390, height: 844 } : { width: 1280, height: 800 };
    const film = process.env.PLAYTEST_RECORD ? { recordVideo: { dir: join(process.env.PLAYTEST_RECORD, who), size } } : {};
    ctx[who] = await browser.newContext(phone ? { viewport: size, hasTouch: true, isMobile: true, permissions: ["microphone"], ...film }
      : { viewport: size, permissions: ["microphone"], ...film });
    if (BASIC) await ctx[who].addInitScript(aiGuard, AI_RE_SRC);
    pages[who] = await ctx[who].newPage();
    if (BASIC) pages[who].on("request", r => { if (AI_RE.test(r.url())) netAi[who].push(`${r.method()} ${r.url().slice(0, 120)}`); });
    if (!headless) await pages[who].evaluate(() => 0).catch(() => {});
    void i;
  }

  /* ---------- setup: the Storyteller logs in, makes the players, their characters and the NPCs ---------- */
  await step("0. Setup: the Storyteller logs in; temporary players, characters and NPCs", async () => {
    try { await login("GM", "Gamemaster"); } catch (err) { record("GM", false, `login: ${err.message.split("\n")[0]}`); throw new StepFailed(); }
    await keepAi("GM");
    if (BASIC) await blankAi("GM");
    Object.assign(S, await check("GM", `logged in; the world at the ${BASIC ? "Basic tier, no AI in this browser" : "Full tier, the mock AI in this browser"}; leftovers cleared; two blank-password players and their characters made`, async ({ MOCK_PORT, BASIC }) => {
      const P = "Play Test ";
      // Leftovers from a run that crashed.
      for (const u of game.users.filter(u => u.name.startsWith(P))) await u.delete();
      for (const s of game.scenes.filter(s => s.name.startsWith(P))) { if (s.active) await game.scenes.find(x => !x.name.startsWith(P))?.activate(); await s.delete(); }
      const del = async (cls, list) => { const ids = list.map(d => d.id); if (ids.length) await cls.deleteDocuments(ids); };
      await del(Combat.implementation, game.combats.filter(c => !c.scene || c.scene.name.startsWith(P)));
      await del(Actor.implementation, game.actors.filter(a => a.name.startsWith(P)));
      await del(Item.implementation, game.items.filter(i => i.name.startsWith(P)));
      const oldAdv = game.folders.filter(f => f.type === "JournalEntry" && f.name.startsWith(P));
      for (const f of oldAdv) await game.journal.find(j => j.getFlag("mta20", "adventureOutcome") === f.id)?.delete();
      await del(JournalEntry.implementation, game.journal.filter(j => j.name.startsWith(P) || j.name.startsWith(`Outcome: ${P}`)));
      for (const f of oldAdv) await f.delete({ deleteSubfolders: true, deleteContents: true });

      // What the world was, to put back.
      const C = await import("/systems/mta20/module/apps/chronicle.mjs");
      const G = await import("/systems/mta20/module/gm-store.mjs");
      const cj = C.chronicleJournal();
      window.PTkeep = {
        activeScene: game.scenes.active?.id ?? null, time: game.time.worldTime,
        // The tier first (put back first, so putting its settings back isn't taken for a hand-made change), then its settings.
        settings: Object.fromEntries(["featureTier", "sttEnabled", "aiAutoHandouts", "aiVoiceAuto", "downtimeRecovery"].map(k => [k, game.settings.get("mta20", k)])),
        ids: Object.fromEntries(["journal", "folders", "items", "actors", "scenes", "combats", "messages", "users"].map(k => [k, game[k].map(d => d.id)])),
        chronicle: cj ? { id: cj.id, flag: foundry.utils.deepClone(cj.getFlag("mta20", "chronicle") ?? null), pages: cj.pages.map(p => ({ _id: p.id, "text.content": p.text?.content ?? "" })) } : null,
        gmStore: G.gmJournal()?.id ?? null,
        street: game.journal.find(x => x.getFlag("mta20", "wordOnTheStreet"))?.id ?? null,
        draft: game.journal.find(x => x.getFlag("mta20", "wordOnTheStreetDraft"))?.id ?? null
      };
      // The tier, as a Storyteller would choose it (its settings with it); the world's own is put back afterwards.
      const T = await import("/systems/mta20/module/tiers.mjs"), Caps = await import("/systems/mta20/module/ai/caps.mjs");
      await T.applyTier(BASIC ? "basic" : "full");
      if (BASIC) {
        PT.must(T.featureTier() === "basic" && !T.tierAllows("ai") && !T.tierAllows("cogm") && !T.tierAllows("stt"), `tier ${T.featureTier()}`);
        PT.must(!game.settings.get("mta20", "sttEnabled") && !game.settings.get("mta20", "aiAutoHandouts") && !game.settings.get("mta20", "aiVoiceAuto"), "Basic didn't turn speech to chat, automatic handouts and voices off");
        PT.must(!Caps.aiCaps().any, `an AI kind is ready: ${JSON.stringify(Caps.aiCaps())}`);
      } else {
        PT.must(T.featureTier() === "full" && T.tierAllows("cogm") && T.tierAllows("stt"), `tier ${T.featureTier()}`);
        // This Storyteller browser's AI points at the mock (client settings, in a fresh browser profile; put back afterwards).
        for (const [k, v] of Object.entries({ aiProvider: "grok", aiApiKey: "mock-key", aiBaseUrl: `http://localhost:${MOCK_PORT}/v1`, aiModel: "grok-4.7",
          aiSttProvider: "grok", aiSttKey: "mock-key", aiSttModel: "", aiSttLanguage: "en", aiImageProvider: "grok", aiImageKey: "mock-key", aiImageBaseUrl: `http://localhost:${MOCK_PORT}/v1`,
          aiImageModel: "grok-imagine-image", aiVoiceProvider: "" })) await game.settings.set("mta20", k, v);
      }

      const made = await Actor.implementation.createDocuments([
        { name: "Play Test Ada", type: "mage", prototypeToken: { actorLink: true }, system: { arete: 3, attributes: { dexterity: { value: 3 } }, abilities: { athletics: { value: 2 } }, spheres: { forces: { value: 2 }, prime: { value: 1 } } } },
        { name: "Play Test Bram", type: "mortal", prototypeToken: { actorLink: true }, system: { attributes: { dexterity: { value: 2 } }, abilities: { athletics: { value: 2 } } } },
        { name: "Play Test Watcher", type: "mortal", prototypeToken: { actorLink: true } },
        { name: "Play Test Nephandus", type: "mage", prototypeToken: { actorLink: true }, system: { arete: 4, attributes: { dexterity: { value: 3 }, strength: { value: 2 } }, abilities: { melee: { value: 2 } }, spheres: { entropy: { value: 3 } } } },
        // P2's second character, a hedge sorcerer (M20 Sorcerer): Fortune 2, Intelligence 3 + Occult 2.
        { name: "Play Test Corvin", type: "sorcerer", prototypeToken: { actorLink: true }, system: { willpower: { value: 5, max: 5 }, attributes: { intelligence: { value: 3 } }, abilities: { occult: { value: 2 } } } }]);
      const id = n => made.find(a => a.name === `Play Test ${n}`).id;
      const ada = id("Ada"), bram = id("Bram"), watcher = id("Watcher"), neph = id("Nephandus"), corvin = id("Corvin");
      await game.actors.get(corvin).createEmbeddedDocuments("Item", [{ name: "Fortune", type: "path", system: { value: 2, ability: "occult" } }]);
      const [knife] = await game.actors.get(neph).createEmbeddedDocuments("Item", [{ name: "Play Test knife", type: "weapon", system: { kind: "melee", ability: "melee", difficulty: 6, damage: { base: 1, strength: true, type: "lethal" } } }]);
      const users = await User.implementation.createDocuments([
        { name: "Play Test P1", role: CONST.USER_ROLES.PLAYER, password: "", character: ada },
        { name: "Play Test P2", role: CONST.USER_ROLES.PLAYER, password: "", character: bram }]);
      const p1 = users.find(u => u.name === "Play Test P1").id, p2 = users.find(u => u.name === "Play Test P2").id;
      await game.actors.get(ada).update({ [`ownership.${p1}`]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER });
      await game.actors.get(bram).update({ [`ownership.${p2}`]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER });
      await game.actors.get(corvin).update({ [`ownership.${p2}`]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER });
      return { ada, bram, watcher, neph, corvin, knife: knife.id, p1, p2, note: `tier ${T.featureTier()}, world time ${game.time.worldTime}, active scene ${game.scenes.active?.name ?? "none"}` };
    }, { MOCK_PORT, BASIC }));
    for (const [who, user] of [["P1", "Play Test P1"], ["P2", "Play Test P2"]]) {
      try { await login(who, user); record(who, true, `logged in as ${user} (no password)`); }
      catch (err) { record(who, false, `login as ${user}: ${err.message.split("\n")[0]}`); throw new StepFailed(); }
      await keepAi(who);
      if (!BASIC && who === "P2") await check("P2", "on a phone (390x844, touch): turns on Touch and phone mode; the bar replaces Foundry's side panels", async () => {
        await game.settings.set("mta20", "touchMode", true);
        const bar = await PT.until(() => document.getElementById("mta20-touchbar"), "the touch bar");
        PT.must(document.body.classList.contains("mta20-touch-phone"), "not in phone layout");
        PT.must(getComputedStyle(bar).display === "flex", "the bar isn't showing");
        PT.must(getComputedStyle(document.getElementById("ui-right")).display === "none", "Foundry's sidebar still shows");
        PT.must(document.documentElement.scrollWidth <= window.innerWidth + 1, "the page scrolls sideways");
        return `${bar.querySelectorAll("button").length} buttons`;
      });
      if (BASIC) {
        await blankAi(who);
        await check(who, "no AI kind is ready in this browser", async () => {
          const Caps = await import("/systems/mta20/module/ai/caps.mjs");
          PT.must(!Caps.aiCaps().any, `an AI kind is ready: ${JSON.stringify(Caps.aiCaps())}`);
          return "";
        });
      }
    }
    if (BASIC) {
      // The sidebars and the Storyteller tools at Basic: the hand-made tools are there, no AI one is.
      for (const who of CLIENTS) await check(who, "Basic: no AI button in the sidebars (journal, scenes, items, actors, chat)", async () => {
        for (const d of [ui.journal, ui.scenes, ui.items, ui.actors, ui.chat]) await d?.render({ force: true });
        await PT.sleep(600);
        const bits = [ui.journal, ui.scenes, ui.items, ui.actors, ui.chat].flatMap(d => PT.aiBits(d?.element, false));
        PT.must(!bits.length, `AI in a sidebar: ${bits.slice(0, 4).join("; ")}`);
        if (game.user.isGM) PT.must(ui.journal.element.querySelector(".mta-handout-btn"), "the hand-made Player handout button is missing from the Journal sidebar");
        return "";
      });
      await check("GM", "Basic: the Storyteller tools show the hand-made tools and no AI one", async () => {
        const Hub = await import("/systems/mta20/module/apps/st-hub.mjs");
        await Hub.openHub(); await PT.sleep(600);
        const hub = foundry.applications.instances.get("mta20-st-hub");
        try {
          const has = l => !!hub.element.querySelector(`[data-tool="${l}"]`);
          PT.must(["Chase", "Chronicle", "Player handout", "Roll modifiers", "Cues"].every(has), `a hand-made tool is missing: ${["Chase", "Chronicle", "Player handout", "Roll modifiers", "Cues"].filter(l => !has(l)).join(", ")}`);
          const bits = PT.aiBits(hub.element, false);
          PT.must(!bits.length, `AI in the hub: ${bits.slice(0, 4).join("; ")}`);
          PT.must(!["Co-GM", "AI Assistant", "Item creator", "Effect translator"].some(has), "an AI tool shows in the hub");
          // The Scene Builder stays at Basic: its own image, rescale, rewall and grid need no AI.
          PT.must(has("Scene builder"), "the Scene Builder (its non-AI tools) is missing at Basic");
          return `${hub.element.querySelectorAll("[data-tool]").length} tools`;
        } finally { await hub.close(); }
      });
    }
  });
  const ready = !steps[0].aborted;

  /* ---------- 1. Scene ---------- */
  if (ready) await step("1. Scene: the Storyteller activates it; a hidden NPC; the webcam-frame find", async () => {
    Object.assign(S, await act("GM", "make and activate the scene", async S => {
      const scene = await Scene.implementation.create({ name: "Play Test Scene", width: 2000, height: 1400, padding: 0, grid: { size: 100 }, tokenVision: false, fog: { exploration: false } });
      const mk = async (id, x, y, extra = {}) => ({ ...(await game.actors.get(id).getTokenDocument({ x, y })).toObject(), ...extra });
      const toks = await scene.createEmbeddedDocuments("Token", [await mk(S.ada, 300, 300), await mk(S.bram, 500, 300), await mk(S.neph, 900, 300), await mk(S.watcher, 1300, 800, { hidden: true })]);
      const by = id => toks.find(t => t.actorId === id).id;
      await scene.activate();
      await PT.until(() => canvas.ready && canvas.scene?.id === scene.id && toks.every(t => canvas.tokens.get(t.id)), "the scene to draw", 30000);
      return { sceneId: scene.id, adaTok: by(S.ada), bramTok: by(S.bram), nephTok: by(S.neph), watcherTok: by(S.watcher) };
    }, S));
    await check("GM", "sees every token, the Watcher's as hidden", async S => {
      const w = canvas.tokens.get(S.watcherTok);
      PT.must(w?.document.hidden && w.visible, "the Storyteller doesn't see the hidden Watcher");
      return `${canvas.tokens.placeables.length} tokens`;
    }, S);
    for (const who of ["P1", "P2"]) await check(who, "the active scene loads; the party's tokens show, the hidden Watcher doesn't", async S => {
      await PT.until(() => canvas.ready && canvas.scene?.id === S.sceneId && canvas.tokens.get(S.adaTok) && canvas.tokens.get(S.bramTok), "the active scene", 30000);
      await PT.sleep(600);
      PT.must(canvas.tokens.get(S.adaTok).visible && canvas.tokens.get(S.bramTok).visible, "a party token isn't visible");
      PT.must(!canvas.tokens.get(S.watcherTok)?.visible, "the hidden Watcher's token is visible");
      PT.must(!canvas.tokens.placeables.some(t => t.visible && t.document.hidden), "a hidden token is drawn");
      return `${canvas.tokens.placeables.filter(t => t.visible).length} tokens visible`;
    }, S);
    // Find (the webcam frame's button): P1 finds Bram, who is visible: everyone sees the ping.
    for (const who of CLIENTS) await act(who, "clear the ping log", () => { PT.log.pings = []; });
    await act("P1", "find Bram from his webcam frame", async S => { (await import("/systems/mta20/module/apps/camera-frames.mjs")).pingCharacter(S.p2); }, S);
    for (const who of CLIENTS) await check(who, "P1's find pings Bram's (visible) token here", async S => {
      await PT.until(() => PT.log.pings.some(p => p.user === S.p1), "the ping");
      return "";
    }, S);
    // Bram sneaks (his token hidden): finding him pings nothing, for a player or the Storyteller.
    await act("GM", "hide Bram's token", async S => { await canvas.scene.tokens.get(S.bramTok).update({ hidden: true }); }, S);
    for (const who of ["P1", "P2"]) await act(who, "see Bram's token go", async S => { await PT.until(() => !canvas.tokens.get(S.bramTok)?.visible, "Bram's token to hide"); }, S);
    for (const who of CLIENTS) await act(who, "clear the ping log", () => { PT.log.pings = []; });
    await act("P1", "find Bram (hidden)", async S => { (await import("/systems/mta20/module/apps/camera-frames.mjs")).pingCharacter(S.p2); }, S);
    await act("GM", "find Bram (hidden)", async S => { (await import("/systems/mta20/module/apps/camera-frames.mjs")).pingCharacter(S.p2); }, S);
    await sleep(2000);
    for (const who of CLIENTS) await check(who, "finding a hidden token pings nothing", () => { PT.must(!PT.log.pings.length, `${PT.log.pings.length} ping(s) drawn`); return ""; });
    await act("GM", "unhide Bram's token", async S => { await canvas.scene.tokens.get(S.bramTok).update({ hidden: false }); }, S);
  });

  /* ---------- 2. Chat ---------- */
  if (ready) await step(BASIC ? "2. Chat: in character on every client; the Storyteller's own /w reaches one player; the co-GM is refused"
    : "2. Chat: in character on every client; the co-GM's whisper reaches one player", async () => {
    const said = await act("P1", "say something in chat", async () => {
      const before = game.messages.size;
      await ui.chat.processMessage("/ic Play test: we go in quietly.");
      const m = await PT.until(() => game.messages.contents.slice(before).find(x => /we go in quietly/.test(x.content)), "the chat line");
      return m.id;
    });
    for (const who of CLIENTS) await check(who, "P1's line shows as Play Test Ada", async ({ id, ada }) => {
      const m = await PT.until(() => game.messages.get(id), "the message");
      PT.must(m.speaker.actor === ada && m.speaker.alias === "Play Test Ada", `speaker ${m.speaker.alias} (${m.speaker.actor})`);
      const el = await PT.until(() => PT.chatHas(id), "the message in the chat log");
      PT.must(/Play Test Ada/.test(el.textContent), "the chat log doesn't name Ada");
      return "";
    }, { id: said, ada: S.ada });
    const t0 = Date.now();
    const wid = BASIC
      ? await act("GM", "the Storyteller whispers to Bram's player with /w", async ({ p2 }) => {
        const before = game.messages.size;
        await ui.chat.processMessage("/w [Play Test P2] Play test: only you hear the second heartbeat.");
        const m = await PT.until(() => game.messages.contents.slice(before).find(x => /second heartbeat/.test(x.content)), "the whisper");
        PT.must(m.whisper.length === 1 && m.whisper[0] === p2, `whispered to ${m.whisper.map(id => game.users.get(id)?.name).join(", ")}`);
        return m.id;
      }, { p2: S.p2 })
      : await act("GM", "the co-GM whispers to Bram's player", async () => {
        const B = await import("/systems/mta20/module/apps/cogm-bridge.mjs");
        const before = game.messages.size;
        const r = await B.TOOLS.whisper_player({ player: "Play Test Bram", text: "Play test: only you hear the second heartbeat." });
        PT.must(r.whispered === "Play Test P2", `whispered to ${r.whispered}`);
        return (await PT.until(() => game.messages.contents.slice(before).find(x => /second heartbeat/.test(x.content)), "the whisper")).id;
      });
    if (BASIC) await check("GM", "the co-GM can't be asked, from code or /cogm, and its window doesn't open", async () => {
      const CG = await import("/systems/mta20/module/apps/cogm.mjs");
      let refused = false; try { await CG.askCogm("Play test"); } catch (e) { refused = /feature tier/.test(e.message); }
      PT.must(refused, "the co-GM answered in Basic");
      CG.openCogm();
      PT.must(Hooks.call("chatMessage", ui.chat, "/cogm what now?", {}) === false, "/cogm went through to chat");
      await PT.sleep(600);
      PT.must(![...foundry.applications.instances.values()].some(a => a instanceof CG.CogmWindow && a.rendered), "the co-GM window opened");
      return "";
    });
    await check("P2", "receives the whisper", async id => { await PT.until(() => game.messages.get(id) && PT.chatHas(id), "the whisper"); return ""; }, wid);
    // Foundry sends every chat message to every browser and hides whispers by `visible`; the check is what P1 is shown.
    await check("P1", "isn't shown the whisper", async ({ id }) => {
      await PT.sleep(800);
      const m = game.messages.get(id);
      PT.must(!m || !m.visible, "the whisper is visible to P1");
      PT.must(!PT.chatHas(id), "the whisper is in P1's chat log");
      return m ? "in memory, hidden (Foundry's whispers)" : "not received";
    }, { id: wid, t0 });
  });

  /* ---------- 3. Rolls and magick ---------- */
  if (ready) await step("3. Rolls and magick: the Storyteller's /mod in a player's roll; vulgar magick and Paradox", async () => {
    // Basic: the character sheets (each tab) and an item sheet show no AI button, for the Storyteller and the player.
    if (BASIC) for (const [who, docs] of [["GM", ["ada", "neph", "knife"]], ["P1", ["ada"]]]) await check(who, `Basic: no AI button on ${docs.length > 1 ? "the sheets (Ada, the Nephandus, the knife)" : "Ada's sheet"}, on any tab`, async ({ S, docs }) => {
      const found = [];
      for (const k of docs) {
        const d = k === "knife" ? game.actors.get(S.neph).items.get(S.knife) : game.actors.get(S[k]);
        await d.sheet.render({ force: true });
        await PT.until(() => d.sheet.rendered && d.sheet.element?.isConnected, `${d.name}'s sheet`);
        await PT.sleep(500);
        const tabs = [...d.sheet.element.querySelectorAll("nav [data-tab]")].map(t => t.dataset.tab);
        for (const tab of [null, ...new Set(tabs)]) {
          if (tab) { d.sheet.changeTab?.(tab, d.sheet.element.querySelector(`nav [data-tab="${tab}"]`)?.dataset.group ?? "primary"); await PT.sleep(200); }
          for (const b of PT.aiBits(d.sheet.element, false)) found.push(`${d.name}${tab ? ` (${tab})` : ""}: ${b}`);
        }
        await d.sheet.close();
      }
      PT.must(!found.length, `AI on a sheet: ${[...new Set(found)].slice(0, 4).join("; ")}`);
      return "";
    }, { S, docs });
    await check("GM", "/mod opens the window; a −1 die next-roll modifier on Ada", async S => {
      canvas.tokens.get(S.adaTok).control({ releaseOthers: true });
      Hooks.call("chatMessage", ui.chat, "/mod", {});
      const app = await PT.until(() => foundry.applications.instances.get("mta-st-mods")?.element?.isConnected && foundry.applications.instances.get("mta-st-mods"), "the Roll modifiers window");
      const f = app.element;
      const set = (n, v) => { const el = f.querySelector(`[name=${n}]`); el.value = v; el.dispatchEvent(new Event("change", { bubbles: true })); };
      set("label", "Play test gloom"); set("value", -1); set("kind", "dice"); set("target", "selected"); set("duration", "next");
      f.querySelector("button[type=submit]").click();
      await PT.until(() => game.actors.get(S.ada).getFlag("mta20", "stMods")?.length === 1, "the modifier on Ada");
      await app.close(); canvas.tokens.releaseAll();
      return "";
    }, S);
    const roll = await check("P1", "the roll window shows the Storyteller's line; the pool is 4; it's applied and used up", async S => {
      const R = await import("/systems/mta20/module/dice/rolls.mjs");
      const ada = game.actors.get(S.ada);
      await PT.until(() => ada.getFlag("mta20", "stMods")?.length === 1, "the modifier to arrive");
      PT.dice([8]);
      try {
        const p = R.rollTrait(ada, { first: "attribute.dexterity", second: "ability.athletics" });
        const d = await PT.dialog(/Roll Dice/); await PT.sleep(400);
        PT.must(/Storyteller: Play test gloom/.test(d.element.textContent), "the Storyteller's modifier isn't in the roll window");
        const pool = d.element.querySelector("[data-preview=pool]")?.textContent ?? "";
        PT.must(pool.trim().startsWith("4"), `pool shows ${pool} (Dexterity 3 + Athletics 2 − 1)`);
        PT.submit(d); await p;
      } finally { PT.restoreDice(); }
      const m = await PT.until(() => game.messages.contents.findLast(x => x.speaker?.actor === S.ada && x.flags?.mta20?.successes != null), "the roll card");
      PT.must(m.flags.mta20.successes === 4, `${m.flags.mta20.successes} successes (4 dice of 8)`);
      await PT.until(() => !(ada.getFlag("mta20", "stMods") ?? []).length, "the next-roll modifier to be used up");
      return { id: m.id, note: "4 dice, 4 successes; the modifier is used up" };
    }, S);
    for (const who of ["GM", "P2"]) await check(who, "sees P1's roll: 4 successes", async id => { const m = await PT.until(() => game.messages.get(id), "the roll"); PT.must(m.flags.mta20.successes === 4, "wrong successes"); await PT.until(() => PT.chatHas(id), "the card in chat"); return ""; }, roll.id);
    const t0 = Date.now();
    const cast = await check("P1", "casts vulgar Forces 2: Paradox gained", async S => {
      const R = await import("/systems/mta20/module/dice/rolls.mjs");
      const ada = game.actors.get(S.ada), before = ada.system.wheel.paradox;
      PT.dice([9]);
      try {
        const p = R.castMagick(ada); const d = await PT.dialog(/Cast Magick/);
        PT.set(d, "sphere.forces", 2);
        const v = d.element.querySelector("[name=style][value=vulgar]"); v.checked = true; v.dispatchEvent(new Event("change", { bubbles: true }));
        PT.submit(d); await p;
      } finally { PT.restoreDice(); }
      const m = await PT.until(() => game.messages.contents.findLast(x => x.speaker?.actor === S.ada && /Paradox gained/.test(PT.text(x.content))), "the cast card with Paradox");
      await PT.until(() => ada.system.wheel.paradox > before, "Ada's Paradox to rise");
      return { id: m.id, before, after: ada.system.wheel.paradox, note: `Paradox ${before} → ${ada.system.wheel.paradox}` };
    }, S);
    for (const who of ["GM", "P2"]) await check(who, "sees the cast card with its Paradox; the Sphere effect arrives from P1", async ({ id, t0, p1, ada, before, gm }) => {
      // The Paradox line is added to the card just after it is posted: wait for it rather than read it at once.
      const m = await PT.until(() => { const x = game.messages.get(id); return x && /Paradox gained/.test(PT.text(x.content)) ? x : null; }, "the cast card with its Paradox line");
      await PT.until(() => PT.chatHas(id), "the card in chat");
      await PT.until(() => PT.log.sys.some(e => e.at >= t0 && e.sender === p1 && /^sphere-(fx|sound)$/.test(e.action)), "the Sphere effect from P1");
      if (gm) PT.must(game.actors.get(ada).system.wheel.paradox > before, "the Storyteller doesn't see Ada's Paradox");
      return "";
    }, { id: cast.id, t0, p1: S.p1, ada: S.ada, before: cast.before, gm: who === "GM" });
    // Sorcery at the table: P2's sorcerer casts a Path spell at level 1 (difficulty 1 + 4, 1 Willpower; M20 Sorcerer p. 12).
    const spell = await check("P2", "casts a Fortune spell as Corvin (a Sorcerer): level 1, difficulty 5, 1 Willpower", async S => {
      const Sc = await import("/systems/mta20/module/dice/sorcery.mjs");
      const c = game.actors.get(S.corvin), wp0 = c.system.willpower.value, path = c.items.find(i => i.type === "path");
      PT.dice([9]);
      try {
        const p = Sc.castPath(c, path); const d = await PT.dialog(/Fortune/); await PT.sleep(300);
        const asp = d.element.querySelector('select[name^="aspect."]'); PT.must(asp, "no Aspect in the Cast window");
        asp.value = "1"; asp.dispatchEvent(new Event("change", { bubbles: true })); await PT.sleep(200);
        PT.submit(d); await p;
      } finally { PT.restoreDice(); }
      const m = await PT.until(() => game.messages.contents.findLast(x => x.flags?.mta20?.sorcery?.path === "Fortune" && x.speaker?.actor === S.corvin), "Corvin's spell card");
      const diff = Number(PT.text(m.content).match(/[Dd]ifficulty\D{0,3}(\d+)/)?.[1]);
      PT.must(diff === 5 && m.flags.mta20.sorcery.level === 1, `difficulty ${diff}, level ${m.flags.mta20.sorcery.level}`);
      await PT.until(() => c.system.willpower.value === wp0 - 1, "Corvin's Willpower point spent");
      return { id: m.id, note: `level 1, difficulty ${diff}, Willpower ${wp0} → ${c.system.willpower.value}` };
    }, S);
    for (const who of ["GM", "P1"]) await check(who, "sees Corvin's spell card", async id => { await PT.until(() => game.messages.get(id) && PT.chatHas(id), "the spell card"); return ""; }, spell.id);
  });

  /* ---------- 3b. A Victorian scene ---------- */
  if (ready) await step("3b. A Victorian scene: the Storyteller sets the scene in the Victorian Age; P1 casts an Uncanny Effect and the Straits rise by 1 on every client (M20 Victorian Age pp. 130-131)", async () => {
    await check("GM", "sets the active scene in the Victorian Age", async S => { await game.scenes.get(S.sceneId).setFlag("mta20", "era", "victorian"); return ""; }, S);
    const cast = await check("P1", "casts Uncanny Forces 2: 1 Straits", async S => {
      const E = await import("/systems/mta20/module/era.mjs"), R = await import("/systems/mta20/module/dice/rolls.mjs");
      await PT.until(() => E.isVictorian(), "the scene's era to reach P1");
      const ada = game.actors.get(S.ada), before = ada.system.wheel.paradox;
      PT.dice([9]);
      try {
        const p = R.castMagick(ada); const d = await PT.dialog(/Cast Magick/);
        PT.set(d, "sphere.forces", 2);
        const v = d.element.querySelector("[name=style][value=vulgar]"); v.checked = true; v.dispatchEvent(new Event("change", { bubbles: true }));
        PT.submit(d); await p;
      } finally { PT.restoreDice(); }
      const m = await PT.until(() => game.messages.contents.findLast(x => x.speaker?.actor === S.ada && x.flags?.mta20?.kind === "magick" && /Paradox gained:?\s*1/.test(PT.text(x.content))), "the Uncanny card with 1 Straits");
      await PT.until(() => ada.system.wheel.paradox === before + 1, "Ada's Straits to rise by 1");
      return { id: m.id, before, note: `Straits ${before} → ${ada.system.wheel.paradox}` };
    }, S);
    for (const who of ["GM", "P2"]) await check(who, who === "GM" ? "sees the Uncanny card and Ada's Straits" : "sees the Uncanny card", async ({ id, ada, before, gm }) => {
      await PT.until(() => game.messages.get(id) && PT.chatHas(id), "the card");
      if (gm) await PT.until(() => game.actors.get(ada).system.wheel.paradox === before + 1, "Ada's Straits");
      return "";
    }, { id: cast.id, ada: S.ada, before: cast.before, gm: who === "GM" });
    await check("GM", "puts the scene back in the world's era", async S => { await game.scenes.get(S.sceneId).unsetFlag("mta20", "era"); return ""; }, S);
  });

  /* ---------- 4. Combat ---------- */
  if (ready) await step("4. Combat: an NPC attacks, damage is soaked by the player; the NPC's Paradox glow for the Storyteller only", async () => {
    Object.assign(S, await act("GM", "start a combat", async S => {
      await game.actors.get(S.neph).update({ "system.wheel.paradox": 6 });
      await game.actors.get(S.ada).update({ "system.wheel.paradox": 6, "system.wheel.quintessence": 0 });
      const combat = await Combat.implementation.create({ scene: S.sceneId, active: true });
      const cs = await combat.createEmbeddedDocuments("Combatant", [S.adaTok, S.bramTok, S.nephTok].map(t => ({ tokenId: t, sceneId: S.sceneId, actorId: canvas.scene.tokens.get(t).actorId })));
      await combat.startCombat();
      const c = id => cs.find(x => x.actorId === id).id;
      return { combatId: combat.id, cAda: c(S.ada), cBram: c(S.bram), cNeph: c(S.neph) };
    }, S));
    for (const who of CLIENTS) await check(who, who === "GM" ? "the tracker: the NPC mage glows (Paradox 6), and Ada" : "the tracker: Ada (a player's) glows, the NPC mage doesn't", async ({ S, gm }) => {
      await PT.until(() => game.combat?.id === S.combatId && game.combat.started, "the combat");
      const row = id => ui.combat.element?.querySelector(`li.combatant[data-combatant-id="${id}"]`);
      await PT.until(async () => { await ui.combat.render({ force: true }); await PT.sleep(200); return row(S.cNeph) && row(S.cAda); }, "the tracker rows");
      await PT.sleep(300);
      const glow = id => row(id).classList.contains("mta-paradox-mid") || row(id).classList.contains("mta-paradox-high");
      PT.must(glow(S.cAda), "Ada's (a player character's) Paradox glow is missing");
      PT.must(glow(S.cNeph) === gm, gm ? "the Storyteller doesn't see the NPC's Paradox glow" : "a player sees the NPC mage's Paradox glow");
      return "";
    }, { S, gm: who === "GM" });
    const dmg = await act("GM", BASIC ? "the NPC attacks Ada; the Storyteller rolls the damage from the attack card" : "the NPC attacks Ada; the co-GM rolls the damage", async ({ BASIC, ...S }) => {
      const R = await import("/systems/mta20/module/dice/rolls.mjs");
      const B = await import("/systems/mta20/module/apps/cogm-bridge.mjs");
      const neph = game.actors.get(S.neph);
      canvas.tokens.get(S.adaTok).setTarget(true, { releaseOthers: true });
      PT.dice([9]);
      try {
        const p = R.rollAttack(neph, neph.items.get(S.knife), { direct: true });
        const d = await PT.dialog(/Play Test knife/); PT.submit(d); await p;
        const atk = await PT.until(() => game.messages.contents.findLast(x => x.getFlag("mta20", "kind") === "attack" && x.speaker?.actor === S.neph), "the attack card");
        PT.dice([8, 8, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3]);   // two successes: Hurt (−1), which a week heals
        const before = game.messages.size;
        if (BASIC) {
          // By hand: the attack card's Roll damage button, then its window.
          const btn = await PT.until(() => PT.chatHas(atk.id)?.querySelector('[data-mta-action="damage"]'), "the attack card's Roll damage button");
          btn.click();
          const d = await PT.dialog(/damage/i); await PT.sleep(300); PT.submit(d);
        } else await B.TOOLS.roll_damage({ attacker: "Play Test Nephandus" });
        const m = await PT.until(() => game.messages.contents.slice(before).find(x => x.getFlag("mta20", "damage")), "the damage card");
        // The Soak & Apply buttons are added to the card just after it is posted (when it hit): wait for them.
        if (BASIC) await PT.until(() => /data-mta-action="apply"/.test(game.messages.get(m.id)?.content ?? "") || (m.flags.mta20.successes ?? 0) < 1, "the damage card's buttons", 10000).catch(() => {});
        PT.must(/data-mta-action="apply"/.test(game.messages.get(m.id).content), `no Soak & Apply button (${m.flags.mta20.successes} successes)`);
        return { id: m.id, n: m.flags.mta20.successes };
      } finally { PT.restoreDice(); canvas.tokens.get(S.adaTok)?.setTarget(false); }
    }, { ...S, BASIC });
    await check("P1", "presses Soak & Apply on the damage card; soaks; Ada is hurt", async ({ S, id, n }) => {
      const ada = game.actors.get(S.ada);
      const btn = await PT.until(() => PT.chatHas(id)?.querySelector('[data-mta-action="apply"][data-soak="1"]') ?? PT.chatHas(id)?.querySelector('[data-mta-action="apply"]'), "the Soak & Apply button");
      PT.dice([2]);
      try { btn.click(); const d = await PT.dialog(/Soak/); PT.submit(d); }
      finally { await PT.sleep(300); }
      await PT.until(() => (ada.system.health.lethal ?? 0) > 0, "the damage on Ada");
      PT.restoreDice();
      return `${n} damage, ${ada.system.health.lethal} lethal taken`;
    }, { S, id: dmg.id, n: dmg.n });
    await check("GM", "sees Ada's wounds", async S => { await PT.until(() => game.actors.get(S.ada).system.health.lethal > 0, "Ada's wounds"); return ""; }, S);
    await check("P2", "sees a wound badge on Ada in the tracker (not her sheet's details)", async S => {
      const row = () => ui.combat.element?.querySelector(`li.combatant[data-combatant-id="${S.cAda}"]`);
      await PT.until(async () => { await ui.combat.render({ force: true }); await PT.sleep(200); return row()?.querySelector(".mta-wound"); }, "the wound badge");
      PT.must(!row().querySelector(".mta-ct-bits"), "P2 sees Ada's full details");
      return row().querySelector(".mta-wound").textContent.trim();
    }, S);
    await act("GM", "next round", async () => { await game.combat.nextRound(); });
    for (const who of CLIENTS) await check(who, "round 2", async () => { await PT.until(() => game.combat?.round === 2, "round 2"); return ""; });
    await act("GM", "end the combat", async S => {
      await game.combats.get(S.combatId)?.delete();
      await game.actors.get(S.neph).update({ "system.wheel.paradox": 0 });
    }, S);
  });

  /* ---------- 5. Chase ---------- */
  if (ready) await step(BASIC ? "5. Chase: written by hand in the chase window on the built-in legs, run at the table; players can't open the prep"
    : "5. Chase: prepared in the Storyteller's notes, run at the table; players can't open the prep", async () => {
    if (BASIC) await check("GM", "writes the chase by hand in the chase window: title, brief, setting, endings, the built-in legs; no AI button", async S => {
      const C = await import("/systems/mta20/module/apps/chase.mjs"); const G = await import("/systems/mta20/module/gm-store.mjs");
      await G.gmSet(`chasePrep.${S.sceneId}`, null);
      await canvas.scene.unsetFlag("mta20", "chase"); await canvas.scene.unsetFlag("mta20", "chaseRoster");
      await C.ChaseApp.instance?.close();
      canvas.tokens.releaseAll();
      C.openChase(); const ca = await PT.until(() => C.ChaseApp.instance?.element?.isConnected && C.ChaseApp.instance, "the chase window");
      await PT.sleep(500);
      const noAi = where => { const b = PT.aiBits(ca.element, false); PT.must(!b.length, `AI in the chase window (${where}): ${b.slice(0, 3).join("; ")}`); };
      noAi("setup");
      ca.element.querySelector("[data-action=prepEdit]").click();
      const form = () => ca.element.querySelector("form[data-prep]");
      await PT.until(form, "the prepared chase form");
      noAi("writing");
      const plan = ca.element.querySelector("[data-action=prepPlan]");
      PT.must(/built-in/i.test(plan.textContent), `the legs button says "${plan.textContent.trim()}"`);
      // Typed by hand; the form saves on each change.
      const type = async (name, v) => { const el = form().querySelector(`[name="${name}"]`); PT.must(el, `no ${name} field`); el.value = v; el.dispatchEvent(new Event("change", { bubbles: true })); await PT.sleep(250); };
      await type("title", "Play Test chase"); await type("brief", "PT-SECRET-BRIEF: the getaway driver is the informant."); await type("setting", "Wet tram lines"); await type("legCount", 2);
      await PT.until(() => C.chasePrep()?.brief?.startsWith("PT-SECRET-BRIEF") && C.chasePrep()?.legCount === 2, "the typed prep to save");
      form().querySelector("[data-action=prepPlan]").click();
      await PT.until(() => C.chasePrep()?.legs?.length === 2 && C.chasePrep().legs.every(l => l.name), "the built-in legs");
      await PT.until(form, "the form again"); await PT.sleep(300);
      await type("escaped", "Gone."); await type("caught", "Cornered.");
      await PT.until(() => C.chasePrep()?.escaped === "Gone." && C.chasePrep()?.caught === "Cornered.", "the endings to save");
      noAi("with its legs");
      form().querySelector("[data-action=prepDone]").click();
      await PT.until(() => ca.element.querySelector("form[data-setup]"), "the setup again");
      const prep = C.chasePrep();
      PT.must(prep.title === "Play Test chase" && prep.setting === "Wet tram lines", `prep ${prep.title} / ${prep.setting}`);
      PT.must(!canvas.scene.getFlag("mta20", "chasePrep") && G.gmJournal().ownership.default === CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE, "the prep isn't Storyteller-only");
      window.PTlegs = prep.legs.map(l => l.name);
      return `legs: ${prep.legs.map(l => l.name).join(", ")}`;
    }, S);
    else await act("GM", "prepare a chase for the scene", async S => {
      const G = await import("/systems/mta20/module/gm-store.mjs");
      await G.gmSet(`chasePrep.${S.sceneId}`, { title: "Play Test chase", brief: "PT-SECRET-BRIEF: the getaway driver is the informant.", setting: "Wet tram lines", escaped: "Gone.", caught: "Cornered.", legCount: 2,
        legs: [{ name: "PT-PREP-LEG tram lines", narration: "Sparks on the wire.", obstacle: "Over the tram lines", foot: "attribute.dexterity|ability.athletics", footDiff: 6, vehicleDiff: 6, botch: "A fall", damage: 0 },
          { name: "PT-PREP-LEG market", narration: "Stalls close.", obstacle: "Through the market", foot: "attribute.dexterity|ability.athletics", footDiff: 6, vehicleDiff: 6, botch: "A crash", damage: 0 }] });
      PT.must(!canvas.scene.getFlag("mta20", "chasePrep") && G.gmJournal().ownership.default === CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE, "the prep isn't Storyteller-only");
    }, S);
    for (const who of ["P1", "P2"]) await check(who, "can't open or see the prep: not the Storyteller notes, its legs or brief", async () => {
      await PT.sleep(800);
      PT.must(!PT.openable(["gmStore"]).length, "the Storyteller notes journal can be opened here");
      const d = PT.dump();
      PT.must(!/PT-SECRET-BRIEF|PT-PREP-LEG/.test(d), "the prepared chase is readable here");
      PT.must(!PT.flagHolders("chasePrep").length, "a chasePrep flag is here");
      return "";
    });
    await act("GM", "run the prepared chase with Ada and the NPC; ask the players to roll", async S => {
      const C = await import("/systems/mta20/module/apps/chase.mjs");
      await canvas.scene.unsetFlag("mta20", "chase"); await canvas.scene.unsetFlag("mta20", "chaseRoster");
      await C.ChaseApp.instance?.close();
      canvas.tokens.releaseAll(); canvas.tokens.get(S.adaTok).control({ releaseOthers: false }); canvas.tokens.get(S.nephTok).control({ releaseOthers: false });
      C.openChase(); const ca = await PT.until(() => C.ChaseApp.instance?.element?.isConnected && C.ChaseApp.instance, "the chase window");
      await ca.render(); await PT.sleep(500);
      const rows = [...ca.element.querySelectorAll("form[data-setup] tr")].slice(1);
      PT.must(rows.length === 2, `${rows.length} people in the setup`);
      for (const r of rows) r.querySelector("select[name$='.side']").value = r.textContent.includes("Play Test Ada") ? "quarry" : "pursuer";
      ca.element.querySelector("[data-action=prepRun]").click();
      const st = await PT.until(() => C.chaseState(), "the chase to start");
      PT.must(st.title === "Play Test chase" && st.legs[0].name === (window.PTlegs?.[0] ?? "PT-PREP-LEG tram lines"), `chase ${st.title}: ${st.legs.map(l => l.name)}`);
      PT.must(!st.ai, "the chase was planned by the AI");
      await PT.sleep(300); await ca.render(); await PT.sleep(300);
      if (window.PTbasic) { const ai = PT.aiBits(ca.element, false); PT.must(!ai.length, `AI in the running chase window: ${ai.slice(0, 3).join("; ")}`); }
      ca.element.querySelector("[data-action=ask]").click();
      canvas.tokens.releaseAll();
    }, S);
    await check("P1", "rolls from the chase's roll request card", async S => {
      const C = await import("/systems/mta20/module/apps/chase.mjs");
      const ada = game.actors.get(S.ada);
      const m = await PT.until(() => game.messages.contents.findLast(x => x.getFlag("mta20", "kind") === "rollRequest" && x.content.includes(ada.uuid)), "the roll request");
      const btn = await PT.until(() => PT.chatHas(m.id)?.querySelector('[data-mta-action="rollRequest"]'), "its Roll button");
      PT.dice([9]);
      try { btn.click(); const d = await PT.dialog(/Roll Dice|Chase/); PT.submit(d); await PT.sleep(600); }
      finally { PT.restoreDice(); }
      PT.must(C.chaseState()?.title === "Play Test chase", "the running chase isn't on the scene here");
      return "";
    }, S);
    await check("GM", "the chase counts P1's roll", async S => {
      const C = await import("/systems/mta20/module/apps/chase.mjs");
      await PT.until(() => Object.keys(C.chaseState()?.rolls ?? {}).some(k => k === C.rollKey(game.actors.get(S.ada).uuid)), "Ada's roll in the chase");
      return "";
    }, S);
    for (const who of ["P1", "P2"]) await check(who, "running, the legs are here but the brief still isn't", async () => {
      const C = await import("/systems/mta20/module/apps/chase.mjs");
      await PT.until(() => C.chaseState(), "the chase");
      PT.must(!/PT-SECRET-BRIEF/.test(PT.dump()), "the Storyteller's brief can be seen here");
      PT.must(C.chasePrep() === null, "chasePrep() answers for a player");
      return "";
    });
    await act("GM", "end the chase", async S => {
      const C = await import("/systems/mta20/module/apps/chase.mjs"); const G = await import("/systems/mta20/module/gm-store.mjs");
      await canvas.scene.unsetFlag("mta20", "chase"); await C.ChaseApp.instance?.close(); await G.gmSet(`chasePrep.${S.sceneId}`, null);
    }, S);
  });

  /* ---------- 6. Handout ---------- */
  if (ready) await step(BASIC ? "6. Handout: made by hand in the Player handout window, hidden, then shown to the players" : "6. Handout: made hidden, then shown to the players", async () => {
    if (BASIC) S.handout = (await check("GM", "makes a handout by hand (the Journal sidebar's Player handout window: no AI in it), hidden from the players", async () => {
      const H = await import("/systems/mta20/module/apps/handouts.mjs");
      await ui.journal.render({ force: true }); await PT.sleep(400);
      const btn = ui.journal.element.querySelector(".mta-handout-btn"); PT.must(btn, "no Player handout button in the Journal sidebar");
      btn.click();
      const app = await PT.until(() => [...foundry.applications.instances.values()].find(a => a instanceof H.HandoutMaker && a.element?.isConnected), "the Player handout window");
      try {
        await PT.sleep(500);
        const ai = PT.aiBits(app.element, false);
        PT.must(!ai.length, `AI in the Player handout window: ${ai.slice(0, 3).join("; ")}`);
        PT.must(!app.element.querySelector("[data-action=paint], [data-field=description]"), "the window offers to make the handout with AI");
        const type = (f, v) => { const el = app.element.querySelector(`[data-field="${f}"]`); PT.must(el, `no ${f} field`); el.value = v; el.dispatchEvent(new Event("change", { bubbles: true })); };
        type("title", "Play Test handout"); type("text", "Lost: one ledger, bound in green.\n\nReward.");
        app.element.querySelector("[data-action=create]").click();
        await PT.until(() => app.created?.uuid, "the handout to be made");
        const d = await fromUuid(app.created.uuid);
        PT.must(d.name === "Play Test handout" && /one ledger, bound in green/.test(d.pages.contents.map(p => p.text?.content ?? "").join(" ")), "the handout isn't what was typed");
        PT.must(d.ownership.default === CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE, "made visible");
        return { id: d.id, note: "ownership NONE" };
      } finally { await app.close(); }
    })).id;
    else S.handout = (await check("GM", "makes a handout, hidden from the players", async () => {
      const H = await import("/systems/mta20/module/apps/handouts.mjs");
      const d = await H.createHandout({ title: "Play Test handout", text: "Lost: one ledger, bound in green.\n\nReward." });
      PT.must(d.ownership.default === CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE, "made visible");
      return { id: d.id, note: "ownership NONE" };
    })).id;
    for (const who of ["P1", "P2"]) await check(who, "can't open it before it's shown", async id => {
      await PT.sleep(800);
      const d = game.journal.get(id);
      PT.must(!d || !d.testUserPermission(game.user, "OBSERVER"), "the handout is readable before it's shown");
      PT.must(!ui.journal.collection.filter(j => j.visible).some(j => j.id === id), "the handout is listed in the Journal sidebar");
      PT.must(!/one ledger, bound in green/.test(PT.dump()), "the handout's words can be seen");
      return d ? "can't open it" : "not in this browser";
    }, S.handout);
    await act("GM", "Show to players: P1 and P2, as Observer", async ({ id, p1, p2 }) => {
      const H = await import("/systems/mta20/module/apps/handouts.mjs");
      H.showHandout(game.journal.get(id));
      const d = await PT.dialog(/Show/);
      for (const cb of d.element.querySelectorAll("input[name=players]")) { cb.checked = [p1, p2].includes(cb.value); }
      const own = d.element.querySelector("[name=ownership]"); own.value = String(CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER); own.dispatchEvent(new Event("change", { bubbles: true }));
      (d.element.querySelector("footer button[type=submit]") ?? d.element.querySelector("button[type=submit]")).click();
      await PT.until(() => game.journal.get(id).testUserPermission(game.users.get(p1), "OBSERVER"), "the ownership change");
    }, { id: S.handout, p1: S.p1, p2: S.p2 });
    for (const who of ["P1", "P2"]) await check(who, "it opens for them, and they can read it", async id => {
      const d = await PT.until(() => game.journal.get(id)?.testUserPermission(game.user, "OBSERVER") && game.journal.get(id), "the handout");
      await PT.until(() => d.sheet?.rendered, "the shown handout to open");
      PT.must(/one ledger, bound in green/.test(d.pages.contents.map(p => p.text?.content ?? "").join(" ")), "the words aren't readable");
      await d.sheet.close();
      return "";
    }, S.handout);
  });

  /* ---------- 7. Table playback ---------- */
  if (ready) await step("7. Table playback: a cue plays on every client; a player's forged playback (a cue, a video, a narration, a tarot reveal) is ignored", async () => {
    S.cue = await act("GM", "make a picture cue and play it for the table", async () => {
      const Q = await import("/systems/mta20/module/apps/cues.mjs");
      const cue = await Q.createCue({ name: "Play Test cue", system: { kind: "image", origin: "file", src: "systems/mta20/assets/tex/cover.webp", audience: "all" } });
      PT.must((await Q.playCue(cue)) === "everyone", "not played for everyone");
      return cue.id;
    });
    for (const who of CLIENTS) await check(who, "the cue shows here", async id => {
      const Q = await import("/systems/mta20/module/apps/cues.mjs");
      await PT.until(() => Q.playing().includes(id) && [...foundry.applications.instances.values()].some(a => a.constructor.name === "ImagePopout" && /cover\.webp/.test(a.options?.src ?? "")), "the cue's picture");
      return "";
    }, S.cue);
    await act("GM", "stop it everywhere", async id => { const Q = await import("/systems/mta20/module/apps/cues.mjs"); await Q.stopCue(id); }, S.cue);
    for (const who of CLIENTS) await check(who, "stopped here", async id => { const Q = await import("/systems/mta20/module/apps/cues.mjs"); await PT.until(() => !Q.playing().includes(id), "the cue to stop"); return ""; }, S.cue);
    const t0 = Date.now();
    await act("P1", "send forged table playback (a cue, a video, a narration, a tarot reveal)", () => {
      game.socket.emit("system.mta20", { action: "tarot-reveal", title: "Play Test forged reading", back: "systems/mta20/assets/tex/cover.webp", cards: [{ src: "systems/mta20/assets/tex/cover.webp", name: "The Fool", label: "Forged", x: 0, y: 0 }], size: [1, 1] });
      game.socket.emit("system.mta20", { action: "cue-play", cue: { id: "ptForged", kind: "image", src: "systems/mta20/assets/tex/cover.webp", name: "forged" } });
      game.socket.emit("system.mta20", { action: "video-play", src: "toolclips/tools/light-reset.webm" });
      game.socket.emit("system.mta20", { action: "narration", op: "play", id: "ptForgedNarration", src: "sounds/notify.wav" });
    });
    for (const who of ["GM", "P2"]) await check(who, "receives P1's forged playback and ignores it", async ({ t0, p1 }) => {
      const Q = await import("/systems/mta20/module/apps/cues.mjs");
      await PT.until(() => PT.log.sys.filter(e => e.at >= t0 && e.sender === p1 && ["cue-play", "video-play", "narration", "tarot-reveal"].includes(e.action)).length === 4, "the forged messages to arrive");
      await PT.sleep(1200);
      PT.must(!Q.playing().includes("ptForged"), "the forged cue played");
      PT.must(!document.getElementById("mta-video-overlay"), "the forged video played");
      PT.must(![...foundry.applications.instances.values()].some(a => a.constructor.name === "ImagePopout" && a.element?.isConnected), "a forged picture is shown");
      PT.must(!document.getElementById("mta-tarot-reveal"), "the forged tarot reveal is shown");
      return "4 messages from P1, none played";
    }, { t0, p1: S.p1 });
  });

  /* ---------- 8. Speech to chat ---------- */
  if (ready && BASIC) await step("8. Speech to chat: off at Basic; no microphone button by the chat box and the key does nothing, on every client", async () => {
    await act("GM", "watch the Storyteller's speech-to-text query", () => {
      const q = CONFIG.queries["mta20.stt"];
      if (!q.__pt) { const w = async (data, opts = {}) => { (window.PTstt ??= []).push({ user: opts.user?.id, bytes: String(data?.data ?? "").length, at: Date.now() }); return q(data, opts); }; w.__pt = true; CONFIG.queries["mta20.stt"] = w; }
      window.PTstt = [];
    });
    for (const who of CLIENTS) await check(who, "speech to chat is off: no microphone button, holding the key doesn't listen", async () => {
      const ST = await import("/systems/mta20/module/ai/stt.mjs");
      PT.must(!game.settings.get("mta20", "sttEnabled"), "speech to chat is on");
      PT.must(!ST.sttReady(), "speech to text is ready");
      await ui.chat.render({ force: true }); await PT.sleep(600);
      PT.must(document.querySelector("#chat-controls"), "no chat controls to look in");
      PT.must(!document.querySelector(".mta-ptt-btn"), "the microphone button is by the chat box");
      const key = game.keybindings.get("mta20", "pushToTalk")?.[0]?.key ?? "Backslash";
      document.activeElement?.blur?.();
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "\\", code: key, bubbles: true }));
      await PT.sleep(1000);
      const listening = !!document.getElementById("mta-ptt-indicator");
      window.dispatchEvent(new KeyboardEvent("keyup", { key: "\\", code: key, bubbles: true }));
      await PT.sleep(300);
      PT.must(!listening, `holding ${key} listens`);
      return `${key} does nothing`;
    });
    await check("GM", "no clip reached the Storyteller", async () => { await PT.sleep(800); PT.must(!window.PTstt?.length, `${window.PTstt.length} clip(s)`); return ""; });
  });
  if (ready && !BASIC) await step("8. Speech to chat: P1's clip goes to the Storyteller only; P2 gets neither audio nor words", async () => {
    await act("GM", "turn speech to chat on; watch the Storyteller's query", async () => {
      await game.settings.set("mta20", "sttEnabled", true);
      const q = CONFIG.queries["mta20.stt"];
      if (!q.__pt) { const w = async (data, opts = {}) => { (window.PTstt ??= []).push({ user: opts.user?.id, bytes: String(data?.data ?? "").length, at: Date.now() }); return q(data, opts); }; w.__pt = true; CONFIG.queries["mta20.stt"] = w; }
      window.PTstt = [];
    });
    const t0 = Date.now();
    await check("P1", "holds the chat mic, speaks; the words come back into P1's chat box", async () => {
      const btn = await PT.until(() => document.querySelector("#chat-controls .mta-ptt-btn"), "the microphone button by the chat box");
      const box = () => document.querySelector("#chat-message");
      btn.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1 }));
      await PT.until(() => document.getElementById("mta-ptt-indicator"), "the listening sign");
      await PT.sleep(1500);
      btn.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1 }));
      await PT.until(() => /door for wards/.test(String(box()?.value ?? "")), "the words in the chat box", 20000);
      // Clear the box again (nothing is sent).
      const pm = box()?.querySelector(".ProseMirror[contenteditable=true]");
      if (pm) { pm.focus(); document.execCommand("selectAll"); document.execCommand("delete"); pm.blur(); } else if (box()) box().value = "";
      return "\"I check the door for wards…\"";
    });
    await check("GM", "the clip arrived as a user query from P1, transcribed here", async ({ p1 }) => {
      await PT.until(() => window.PTstt?.length, "the query");
      PT.must(window.PTstt.length === 1 && window.PTstt[0].user === p1 && window.PTstt[0].bytes > 100, `queries ${JSON.stringify(window.PTstt)}`);
      PT.must(PT.heard(window.PTstt[0].at - 30000, /mta20\.stt/).length, "the socket log here didn't see the query (so P2's log proves nothing)");
      PT.must(!game.messages.contents.some(m => /door for wards/.test(m.content)), "the words went to chat without being sent");
      return `${window.PTstt[0].bytes} bytes from P1`;
    }, { p1: S.p1 });
    await check("P2", "received neither the recording nor the words", async ({ t0 }) => {
      await PT.sleep(800);
      PT.must(PT.log.any.length > 20, `this browser's socket log is empty (${PT.log.any.length}): the check would prove nothing`);
      PT.must(!PT.heard(t0, /mta20\.stt|door for wards/).length, `P2 got: ${PT.heard(t0, /mta20\.stt|door for wards/).map(e => e.ev).join(", ")}`);
      PT.must(!game.messages.contents.some(m => /door for wards/.test(m.content)), "the words are in P2's chat");
      return `${PT.log.any.filter(e => e.at >= t0).length} socket events here, none of them the clip`;
    }, { t0 });
  });

  /* ---------- 9. Time ---------- */
  if (ready) await step(BASIC ? "9. Time: a week passes; recovery and While time passed (no AI rumours offered)" : "9. Time: a week passes; recovery and While time passed; rumours a draft until published", async () => {
    S.before = await act("GM", "downtime recovery on; a scheme due this week; a week passes", async S => {
      const C = await import("/systems/mta20/module/apps/chronicle.mjs"); const K = await import("/systems/mta20/module/apps/clock.mjs");
      await game.settings.set("mta20", "downtimeRecovery", true);
      const c = C.chronicle(), t = game.time.worldTime;
      c.schemes.push({ id: "ptScheme", name: "Play Test scheme", goal: "test", stages: ["one", "two", "three"], stage: 0, status: "active", every: 7, next: t + 6 * 86400, log: [] });
      await C.saveChronicle(c);
      const before = game.actors.get(S.ada).system.health.lethal;
      PT.must(before > 0, "Ada isn't hurt, so there's nothing to recover");
      K.advance(7 * 86400);
      return before;
    }, S);
    await check("GM", BASIC ? "While time passed lists Ada's recovery and the scheme, offers no AI rumours; applied" : "While time passed lists Ada's recovery and the scheme; applied (rumours asked for)", async S => {
      const d = await PT.dialog(/While time passed/, 20000);
      const t = d.element.textContent;
      PT.must(/Play Test Ada/.test(t) && /Play Test scheme/.test(t), "the review doesn't list Ada's recovery and the scheme");
      // Only this test's own: other characters' recovery, schemes and consequences are left as they are.
      for (const row of d.element.querySelectorAll("table.mta-downtime tr")) { const cb = row.querySelector("input[name^=d]"); if (cb) cb.checked = /Play Test Ada/.test(row.textContent); }
      for (const cb of d.element.querySelectorAll("input[name^=s]")) cb.checked = /Play Test scheme/.test(cb.closest("tr").textContent);
      for (const sel of d.element.querySelectorAll("select[name^=c]")) sel.value = "keep";
      const rum = d.element.querySelector("input[name=rumours]");
      if (window.PTbasic) {
        PT.must(!rum, "the review offers AI rumours at Basic");
        const ai = PT.aiBits(d.element, false); PT.must(!ai.length, `AI in While time passed: ${ai.slice(0, 3).join("; ")}`);
        d.element.querySelector("footer button").click();
      } else {
        PT.must(rum, "no rumours box"); rum.checked = true;
        d.element.querySelector("footer button").click();
        // The rumours: keep them as a draft.
        const rd = await PT.dialog(/check before the players see it/, 20000);
        rd.element.querySelector('button[data-action="keep"]').click();
      }
      const C = await import("/systems/mta20/module/apps/chronicle.mjs");
      await PT.until(() => C.chronicle().schemes.find(s => s.id === "ptScheme")?.stage === 1, "the scheme to advance");
      await PT.until(() => game.actors.get(S.ada).system.health.lethal < S.before, "Ada's recovery");
      if (window.PTbasic) {
        PT.must(!game.journal.some(x => x.getFlag("mta20", "wordOnTheStreetDraft") && !window.PTkeep.draft), "a rumour draft was written at Basic");
        return `lethal ${S.before} → ${game.actors.get(S.ada).system.health.lethal}; scheme at stage 2; no rumours`;
      }
      const draft = await PT.until(() => game.journal.find(x => x.getFlag("mta20", "wordOnTheStreetDraft")), "the draft");
      PT.must(draft.ownership.default === CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE, "the draft is visible");
      for (const a of [...foundry.applications.instances.values()]) if (a.document?.id === draft.id) await a.close();
      return `lethal ${S.before} → ${game.actors.get(S.ada).system.health.lethal}; scheme at stage 2; rumours drafted`;
    }, S);
    for (const who of ["P1", "P2"]) await check(who, "recovery shows on Ada; the rumour draft can't be opened", async S => {
      await PT.until(() => game.actors.get(S.ada)?.system.health.lethal < S.before || !game.actors.get(S.ada), "Ada's recovery");
      PT.must(!PT.openable(["wordOnTheStreetDraft"]).length, "the rumour draft journal can be opened here");
      PT.must(!/paying cash for old Chantry deeds/.test(PT.dump()), "the drafted rumours are readable here");
      return "";
    }, S);
    if (!BASIC) await act("GM", "publish the rumours", async () => {
      const C = await import("/systems/mta20/module/apps/chronicle.mjs");
      const j = game.journal.find(x => x.getFlag("mta20", "wordOnTheStreetDraft"));
      const page = j.pages.contents.reduce((a, b) => ((a.sort ?? 0) <= (b.sort ?? 0) ? a : b));
      const d = document.createElement("div"); d.innerHTML = page.text.content;
      const r = await C.publishRumours({ page, title: page.name, rumours: [...d.querySelectorAll("li")].map(li => li.textContent) });
      window.PTstreetPage = r.page.id;
    });
    if (!BASIC) for (const who of ["P1", "P2"]) await check(who, "can read the published rumours", async () => {
      const j = await PT.until(() => game.journal.find(x => x.getFlag("mta20", "wordOnTheStreet") && x.testUserPermission(game.user, "OBSERVER")), "Word on the street");
      await PT.until(() => /paying cash for old Chantry deeds/.test(j.pages.contents.map(p => p.text?.content ?? "").join(" ")), "the rumours");
      return j.name;
    });
  });

  /* ---------- 10. Closing ---------- */
  if (ready) await step(BASIC ? "10. Closing: the adventure's outcome, written by hand without the AI, and the Chronicle can't be opened by any player"
    : "10. Closing: the adventure's outcome, the Chronicle and a film kit can't be opened by any player", async () => {
    if (BASIC) await check("GM", "closes the adventure with no AI: notes, then the outcome filled in by hand; the chronicle takes it in (no AI review)", async () => {
      const A = await import("/systems/mta20/module/apps/adventures.mjs"); const C = await import("/systems/mta20/module/apps/chronicle.mjs");
      const folder = await A.adventureFolder("Play Test Adventure");
      await JournalEntry.implementation.create({ name: "Play Test plan", folder: folder.id, pages: [{ name: "Plan", type: "text", text: { content: "<p>Sister Odile guards the ledger.</p>" } }] });
      window.PTfolder = folder.id;
      const p = A.closeAdventure(folder);
      const n = await PT.dialog(/Close the adventure: Play Test Adventure/);
      const ai = PT.aiBits(n.element, false); PT.must(!ai.length, `AI in the closing window: ${ai.slice(0, 3).join("; ")}`);
      PT.must(!/\bAI\b/.test(n.element.textContent), "the closing window talks about the AI");
      n.element.querySelector("textarea[name=notes]").value = "Odile got away with the ledger.";
      n.element.querySelector("footer button[data-action=ok]").click();
      const o = await PT.dialog(/^Outcome: Play Test Adventure/, 30000);
      const f = o.element;
      PT.must(f.querySelector("textarea[name=summary]").value === "Odile got away with the ledger.", `the outcome doesn't start from the notes: "${f.querySelector("textarea[name=summary]").value}"`);
      // Filled in by hand.
      f.querySelector("textarea[name=summary]").value = "Sister Odile slipped away with the ledger, and the Chantry's deeds with it.";
      f.querySelector("textarea[name=open]").value = "Where Odile took the ledger";
      f.querySelector("textarea[name=places]").value = "The Chantry: shut, its wards cold";
      f.querySelector("footer button[data-action=ok]").click();
      await withTimeoutIn(p, 30000, "closing the adventure");
      await PT.sleep(600);
      PT.must(![...foundry.applications.instances.values()].some(a => /The chronicle after/.test(a.title ?? "") && a.element?.isConnected), "the AI's chronicle review opened at Basic");
      PT.must(A.advFlag(folder)?.status === "played" && A.outcomeJournal(folder)?.ownership.default === CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE, "not played, or the outcome isn't Storyteller-only");
      PT.must(/slipped away with the ledger/.test(A.outcomeOf(folder)?.summary ?? ""), "the hand-written outcome wasn't saved");
      PT.must(A.outcomeOf(folder)?.open_threads?.includes("Where Odile took the ledger"), "the open thread wasn't saved");
      PT.must(C.chronicle().timeline.some(t => t.folderId === folder.id), "the chronicle didn't take it in");
      return { folder: folder.id, note: "played; the outcome by hand; in the chronicle" };
      async function withTimeoutIn(pr, ms, what) { return Promise.race([pr, new Promise((_, no) => setTimeout(() => no(new Error(`${what} timed out`)), ms))]); }
    }).then(r => { S.folder = r.folder; });
    else await check("GM", "closes the adventure (notes, outcome, the chronicle's review); makes a film kit", async S => {
      const A = await import("/systems/mta20/module/apps/adventures.mjs"); const F = await import("/systems/mta20/module/apps/film.mjs");
      const C = await import("/systems/mta20/module/apps/chronicle.mjs"); const G = await import("/systems/mta20/module/gm-store.mjs");
      const folder = await A.adventureFolder("Play Test Adventure");
      await JournalEntry.implementation.create({ name: "Play Test plan", folder: folder.id, pages: [{ name: "Plan", type: "text", text: { content: "<p>Sister Odile guards the ledger.</p>" } }] });
      window.PTfolder = folder.id;
      const p = A.closeAdventure(folder);
      const n = await PT.dialog(/Close the adventure: Play Test Adventure/);
      n.element.querySelector("textarea[name=notes]").value = "Odile got away with the ledger.";
      n.element.querySelector("footer button[data-action=ok]").click();
      const o = await PT.dialog(/^Outcome: Play Test Adventure/, 30000);
      o.element.querySelector("footer button[data-action=ok]").click();
      const rv = await PT.dialog(/The chronicle after/, 30000);
      PT.submit(rv);
      await p;
      PT.must(A.advFlag(folder)?.status === "played" && A.outcomeJournal(folder)?.ownership.default === CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE, "not played, or the outcome isn't Storyteller-only");
      PT.must(C.chronicle().timeline.some(t => t.folderId === folder.id), "the chronicle didn't take it in");
      const kit = await F.makeKit(game.actors.get(S.neph), { voices: false });
      PT.must(kit.images.length === 4 && G.gmGet(`filmKit.${G.uuidKey(game.actors.get(S.neph))}`)?.prompt, "the film kit isn't in the Storyteller's notes");
      PT.must(!game.actors.get(S.neph).getFlag("mta20", "filmKit"), "the film kit is on the actor");
      return { folder: folder.id, note: `${A.outcomeOf(folder)?.cast?.length ?? 0} cast in the outcome; film kit with ${kit.images.length} views` };
    }, S).then(r => { S.folder = r.folder; });
    for (const who of ["P1", "P2"]) await check(who, "in this player's own page: the outcome, Chronicle, film kit, notes and drafts can't be opened or seen; nothing secret in flags they can see", async S => {
      await PT.sleep(1000);
      const bad = PT.openable(["adventureOutcome", "chronicle", "gmStore", "wordOnTheStreetDraft", "film"]);
      PT.must(!bad.length, `can open: ${bad.join(", ")}`);
      const own = game.journal.filter(j => ["adventureOutcome", "chronicle", "gmStore"].some(k => j.getFlag("mta20", k) !== undefined));
      PT.must(own.every(j => j.ownership.default === CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE && !(game.user.id in j.ownership)), "a Storyteller-only journal gives this player ownership");
      const f = game.folders.get(S.folder);
      PT.must(!f?.getFlag("mta20", "adventure")?.outcome, "the outcome is on the adventure's folder");
      for (const k of ["filmKit", "chasePrep", "gmStoreData"]) { const h = PT.flagHolders(k); PT.must(!h.length, `a ${k} flag on ${h.join(", ")}`); }
      const d = PT.dump();
      for (const [re, what] of [[/Sister Odile slipped away with the ledger/, "the outcome"], [/ink-stained fingers/, "the film kit"], [/Buying up the blocks around the Chantry/, "the chronicle's world changes"], [/Play Test scheme/, "the chronicle's schemes"], [/PT-SECRET-BRIEF/, "the chase brief"]])
        PT.must(!re.test(d), `${what} can be seen here`);
      return `${game.journal.filter(j => j.visible).length} journals listed, none secret`;
    }, S);
  });

  /* ---------- 11. Phone (Full only): P2 plays from a phone, with fingers ---------- */
  if (ready && !BASIC) await step("11. Phone: P2 plays from a phone with touch: the bar opens Bram's sheet, a tapped roll, a line typed in the chat drawer, pan and pinch the map, a second finger on Bram's token", async () => {
    const P = pages.P2;
    const cdp = await ctx.P2.newCDPSession(P);
    const touch = (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map((q, i) => ({ x: q[0], y: q[1], id: i })) });
    const centre = async sel => { const el = P.locator(sel).first(); await el.scrollIntoViewIfNeeded(); const b = await el.boundingBox(); if (!b) throw new Error(`nothing to tap at ${sel}`); return [b.x + b.width / 2, b.y + b.height / 2]; };
    const tap = async sel => { const [x, y] = await centre(sel); await P.touchscreen.tap(x, y); await sleep(500); };
    const fail = (what, err) => { record("P2", false, `${what}: ${String(err?.message ?? err).split("\n")[0]}`); throw new StepFailed(); };
    // Which touch action a page error came after (each is named on the step's last check).
    let errSeen = consoleErrors.P2.length; const errAfter = [];
    const mark = async what => { await sleep(150); if (consoleErrors.P2.length > errSeen) { errAfter.push(`${what} (${consoleErrors.P2.slice(errSeen).map(e => e.slice(0, 80)).join("; ")})`); errSeen = consoleErrors.P2.length; } };
    // The bar's Character: Bram's sheet, filling the screen above the bar, nothing wider than the phone.
    try { await tap('#mta20-touchbar [data-touch="sheet"]'); } catch (err) { fail("tap Character", err); }
    await mark('tap Character');
    await check("P2", "Character on the bar opens Bram's sheet, full width, no sideways scrolling on any tab", async S => {
      const sh = await PT.until(() => game.actors.get(S.bram)?.sheet?.rendered && game.actors.get(S.bram).sheet, "Bram's sheet");
      const r = sh.element.getBoundingClientRect();
      PT.must(r.width >= window.innerWidth - 2 && r.bottom <= document.getElementById("mta20-touchbar").getBoundingClientRect().top + 2, `the sheet is ${Math.round(r.width)}px wide, bottom ${Math.round(r.bottom)}`);
      for (const tab of [...sh.element.querySelectorAll(".mta-tabs [data-tab]")].map(a => a.dataset.tab)) {
        sh.changeTab(tab, "primary"); await PT.sleep(200);
        const b = sh.element.querySelector(`.mta-tab-body[data-tab="${tab}"]`);
        if (b) PT.must(b.scrollWidth <= b.clientWidth + 2, `the ${tab} tab scrolls sideways`);
      }
      sh.changeTab("traits", "primary"); await PT.sleep(300);
      return "";
    }, S);
    // A tapped roll: Dexterity on the sheet, then the roll window's Roll.
    const before = await on("GM", () => game.messages.size);
    try {
      await tap('.mta-trait-name[data-first="attribute.dexterity"]');
      await P.waitForFunction(() => [...foundry.applications.instances.values()].some(a => a.rendered && /roll/i.test(a.title ?? "") && a.element.querySelector("footer button")), null, { timeout: 15000 });
      const [x, y] = await P.evaluate(() => { const d = [...foundry.applications.instances.values()].filter(a => a.rendered && /roll/i.test(a.title ?? "")).pop(); const b = (d.element.querySelector("footer button[data-action=roll], footer button.default, footer button")).getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; });
      await P.touchscreen.tap(x, y);
    } catch (err) { fail("tap Dexterity and Roll", err); }
    await mark('tap Dexterity and Roll');
    for (const who of CLIENTS) await check(who, "sees Bram's tapped roll card, from P2", async ({ before, bram, p2 }) => {
      const m = await PT.until(() => game.messages.contents.slice(before - 1).find(x => x.speaker?.actor === bram && x.flags?.mta20?.successes != null), "Bram's roll card");
      PT.must(m.author?.id === p2, `rolled by ${m.author?.name}`);
      await PT.until(() => PT.chatHas(m.id), "the card in chat");
      return `${m.flags.mta20.successes} successes`;
    }, { before, bram: S.bram, p2: S.p2 });
    // Close the sheet with its X, then a line typed into the chat drawer.
    try {
      await P.evaluate(() => document.querySelectorAll("#notifications li").forEach(n => n.remove()));
      const sid = await P.evaluate(bram => game.actors.get(bram).sheet.id, S.bram);
      await tap(`[id="${sid}"] .window-header [data-action="close"]`);
      await P.waitForFunction(bram => !game.actors.get(bram).sheet.rendered, S.bram, { timeout: 10000 });
    } catch (err) { await P.screenshot({ path: join(tmpdir(), "mta20-playtest-phone-fail.png") }).catch(() => {});
      const why = await P.evaluate(async bram => { const sh = game.actors.get(bram).sheet; const log = []; const btn = sh.element.querySelector('.window-header [data-action="close"]'); btn.addEventListener("click", () => log.push("click seen"), { once: true }); btn.click(); await new Promise(r => setTimeout(r, 1500)); log.push(`after click(): rendered ${sh.rendered} state ${sh.state}`); if (sh.rendered) { try { await sh.close(); log.push(`after close(): rendered ${sh.rendered}`); } catch (e) { log.push(`close() threw ${e.message}`); } } return log.join("; "); }, S.bram).catch(e => `? ${e.message}`);
      fail(`tap the sheet's close button [${why}] (under the finger: ${await P.evaluate(sid => { const b = document.querySelector(`[id="${sid}"] .window-header [data-action="close"]`)?.getBoundingClientRect(); return b ? document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)?.outerHTML.slice(0, 140) : "no button"; }, await P.evaluate(bram => game.actors.get(bram).sheet.id, S.bram)).catch(() => "?")}; open: ${await P.evaluate(() => [...foundry.applications.instances.values()].filter(a => a.rendered && a.element?.classList.contains("mta20")).map(a => a.title).join(" | ")).catch(() => "?")})`, err); }
    try {
      await tap('#mta20-touchbar [data-touch="chat"]');
      await P.waitForFunction(() => document.body.classList.contains("mta20-chat-open") && getComputedStyle(document.getElementById("ui-right")).display !== "none", null, { timeout: 10000 });
    } catch (err) { fail(`tap Chat on the bar (${await P.evaluate(() => JSON.stringify([document.body.className.match(/mta20-\S+/g), getComputedStyle(document.getElementById("ui-right")).display, [...foundry.applications.instances.values()].filter(a => a.rendered && a.element?.getBoundingClientRect().width > 50 && !/Sidebar|Hud|HeadsUp|GamePause/.test(a.constructor.name)).map(a => a.constructor.name)])).catch(() => "?")})`, err); }
    try {
      await tap("#ui-right #chat-message, #ui-right .chat-form textarea, #ui-right #chat-message-input, #ui-right prose-mirror, #ui-right .chat-form [contenteditable]");
      await P.keyboard.type("/ic Play test: typed on a phone.");
      await P.keyboard.press("Enter"); await sleep(800);
    } catch (err) { fail("type a line in the chat drawer", err); }
    await mark('the chat drawer');
    for (const who of CLIENTS) await check(who, "P2's line from the chat drawer shows as Play Test Bram", async ({ bram }) => {
      const m = await PT.until(() => game.messages.contents.findLast(x => /typed on a phone/.test(x.content)), "the phone's chat line");
      PT.must(m.speaker.actor === bram || /Bram/.test(m.speaker.alias ?? ""), `speaker ${m.speaker.alias}`);
      return "";
    }, { bram: S.bram });
    try { await tap('#mta20-touchbar [data-touch="chat"]'); } catch (err) { fail("close the chat drawer", err); }
    // The map: one finger pans, two pinch; the Storyteller's view doesn't move.
    const gmView = await on("GM", () => ({ x: canvas.stage.pivot.x, s: canvas.stage.scale.x }));
    const view = () => P.evaluate(() => ({ x: canvas.stage.pivot.x, y: canvas.stage.pivot.y, s: canvas.stage.scale.x }));
    const spot = await P.evaluate(() => { for (let y = 140; y < 700; y += 35) for (let x = 30; x < 360; x += 35) { const el = document.elementFromPoint(x, y); if (!el?.closest("#board")) continue; const q = canvas.canvasCoordinatesFromClient({ x, y }); if (!canvas.tokens.placeables.some(t => t.bounds.contains(q.x, q.y))) return [x, y]; } return null; });
    if (!spot) fail("find empty map to touch", "none on screen");
    let v0 = await view();
    await touch("touchStart", [spot]); for (let i = 1; i <= 8; i++) { await touch("touchMove", [[spot[0] + i * 9, spot[1] + i * 6]]); await sleep(16); } await touch("touchEnd", []);
    await sleep(300); let v1 = await view();
    await mark('one-finger pan');
    await check("P2", "one finger on empty map pans it", async ({ v0, v1 }) => { PT.must(Math.hypot(v1.x - v0.x, v1.y - v0.y) > 20, `moved ${Math.round(v1.x - v0.x)}, ${Math.round(v1.y - v0.y)}`); return ""; }, { v0, v1 });
    v0 = v1;
    // From open map: a pinch whose first finger lands on a token is left to the token (Foundry's press or drag).
    const sp2 = await P.evaluate(() => { for (let y = 160; y < 680; y += 35) for (let x = 40; x < 260; x += 35) { const el = document.elementFromPoint(x, y); if (!el?.closest("#board")) continue; const q = canvas.canvasCoordinatesFromClient({ x, y }); if (!canvas.tokens.placeables.some(t => t.bounds.contains(q.x, q.y))) return [x, y]; } return null; });
    if (!sp2) fail("find open map to pinch on", "none on screen");
    const [px, py] = sp2;
    await touch("touchStart", [[px, py]]); await sleep(60);
    await touch("touchStart", [[px, py], [px + 90, py]]); for (let i = 1; i <= 8; i++) { await touch("touchMove", [[px - i * 4, py], [px + 90 + i * 9, py]]); await sleep(16); } await touch("touchEnd", []);
    await sleep(300); v1 = await view();
    await mark('pinch');
    await check("P2", "two fingers pinch to zoom", async ({ v0, v1 }) => { PT.must(v1.s > v0.s * 1.2 || v1.s >= (CONFIG.Canvas?.maxZoom ?? 3) - 0.01, `zoom ${v0.s.toFixed(2)} → ${v1.s.toFixed(2)}`); return `zoom ${v0.s.toFixed(2)} → ${v1.s.toFixed(2)}`; }, { v0, v1 });
    await check("GM", "the Storyteller's own view didn't move", async g => { PT.must(Math.abs(canvas.stage.pivot.x - g.x) < 1 && Math.abs(canvas.stage.scale.x - g.s) < 0.001, "the Storyteller's map moved"); return ""; }, gmView);
    // A second finger while the first presses Bram's token: ignored; the token is left as it was, no errors.
    const bt = await P.evaluate(id => { const t = canvas.tokens.get(id); canvas.pan({ x: t.center.x, y: t.center.y }); const c = canvas.clientCoordinatesFromCanvas(t.center); return { c: [c.x, c.y], at: [t.document.x, t.document.y] }; }, S.bramTok);
    await sleep(300);
    await touch("touchStart", [bt.c]); await sleep(60);
    await touch("touchStart", [bt.c, [bt.c[0] + 120, bt.c[1] + 80]]); for (let i = 1; i <= 5; i++) { await touch("touchMove", [bt.c, [bt.c[0] + 120 + i * 8, bt.c[1] + 80]]); await sleep(16); } await touch("touchEnd", []);
    await sleep(400); await mark("second finger on Bram's token");
    await check("P2", "a second finger while pressing Bram's token is ignored; the token stays and Foundry's handling is intact", async ({ id, at }) => {
      const d = canvas.scene.tokens.get(id);
      PT.must(Math.abs(d.x - at[0]) <= 1 && Math.abs(d.y - at[1]) <= 1, `the token moved to ${d.x},${d.y}`);
      PT.must(!canvas.tokens._draggedToken, "a token is still being dragged");
      PT.must((canvas.tokens.get(id)?.mouseInteractionManager?.state ?? 0) <= 1, `Foundry is stuck mid-drag on the token (state ${canvas.tokens.get(id)?.mouseInteractionManager?.state})`);
      return "";
    }, { id: S.bramTok, at: bt.at });
    // Press and hold Bram's own token: its token controls (the HUD). (Touch mode's long-press hook has to be in place
    // before the map is drawn, or tokens keep Foundry's own long press, a ping.)
    const bh = await P.evaluate(id => { const t = canvas.tokens.get(id); canvas.pan({ x: t.center.x, y: t.center.y }); const c = canvas.clientCoordinatesFromCanvas(t.center); return [c.x, c.y]; }, S.bramTok);
    await sleep(300);
    await touch("touchStart", [bh]); await sleep(1200); await touch("touchEnd", []); await sleep(800);
    await check("P2", "press and hold on Bram's own token opens its token controls", async id => { await PT.until(() => canvas.tokens.hud?.rendered && canvas.tokens.hud.object?.id === id, "the token HUD for Bram"); canvas.tokens.hud.close?.(); return ""; }, S.bramTok);
    await mark("hold for the token controls");
    // A tap on a token P2 doesn't own (the Nephandus) targets it; a second tap clears it. (Foundry's own tap on
    // someone else's token does nothing on touch.)
    const nt = await P.evaluate(id => { const t = canvas.tokens.get(id); canvas.pan({ x: t.center.x, y: t.center.y }); const c = canvas.clientCoordinatesFromCanvas(t.center); return [c.x, c.y]; }, S.nephTok);
    await sleep(300);
    await touch("touchStart", [nt]); await touch("touchEnd", []); await sleep(900);
    await check("P2", "a tap on the Nephandus (not P2's) targets him", async id => { PT.must(canvas.tokens.get(id)?.isTargeted, "not targeted"); PT.must(game.user.targets.size === 1, `${game.user.targets.size} targets`); return ""; }, S.nephTok);
    await check("GM", "sees P2's target on the Nephandus", async ({ id, p2 }) => { await PT.until(() => canvas.tokens.get(id)?.targeted.has(game.users.get(p2)), "P2's target"); return ""; }, { id: S.nephTok, p2: S.p2 });
    await touch("touchStart", [nt]); await touch("touchEnd", []); await sleep(900);
    await check("P2", "a second tap clears the target", async id => { PT.must(!canvas.tokens.get(id)?.isTargeted, "still targeted"); return ""; }, S.nephTok);
    await mark("tap to target");
    // The Ruler: one finger measures (the map doesn't pan); a second finger touching down adds a waypoint; lifting ends it.
    await P.evaluate(() => { ui.controls.activate({ control: "tokens", tool: "ruler" }); });
    await sleep(400);
    const rs = await P.evaluate(() => { for (let y = 200; y < 650; y += 35) for (let x = 40; x < 200; x += 35) { const el = document.elementFromPoint(x, y); if (!el?.closest("#board")) continue; const q = canvas.canvasCoordinatesFromClient({ x, y }); if (!canvas.tokens.placeables.some(t => t.bounds.contains(q.x, q.y))) return [x, y]; } return null; });
    if (!rs) fail("find open map to measure on", "none on screen");
    const pv0 = await P.evaluate(() => ({ x: canvas.stage.pivot.x, y: canvas.stage.pivot.y, tool: game.activeTool }));
    await touch("touchStart", [rs]); for (let i = 1; i <= 6; i++) { await touch("touchMove", [[rs[0] + i * 15, rs[1] + i * 10]]); await sleep(20); }
    const mid = [rs[0] + 90, rs[1] + 60];
    const rb = await P.evaluate(() => ({ active: canvas.controls.ruler.active, n: canvas.controls.ruler.path?.length ?? 0, x: canvas.stage.pivot.x }));
    await touch("touchStart", [mid, [mid[0] + 100, mid[1] - 120]]); await sleep(300);
    const wp = await P.evaluate(() => ({ active: canvas.controls.ruler.active, n: canvas.controls.ruler.path?.length ?? 0 }));
    for (let i = 1; i <= 4; i++) { await touch("touchMove", [[mid[0] + i * 15, mid[1] - i * 5], [mid[0] + 100, mid[1] - 120]]); await sleep(20); }
    await touch("touchEnd", []); await sleep(400);
    const ra = await P.evaluate(() => ({ active: canvas.controls.ruler.active, x: canvas.stage.pivot.x }));
    await P.evaluate(() => ui.controls.activate({ control: "tokens", tool: "select" }));
    await check("P2", "with the Ruler, one finger measures (no pan), a second finger touching down adds a waypoint, lifting ends it", async ({ pv0, rb, wp, ra }) => {
      PT.must(pv0.tool === "ruler", `the tool is ${pv0.tool}`);
      PT.must(rb.active, "dragging one finger with the Ruler didn't measure");
      PT.must(Math.abs(rb.x - pv0.x) < 1, "the map panned while measuring");
      PT.must(wp.active && wp.n > rb.n, `no waypoint added (${rb.n} → ${wp.n} points)`);
      PT.must(!ra.active, "the measurement didn't end when the finger lifted");
      return `${rb.n} → ${wp.n} points`;
    }, { pv0, rb, wp, ra });
    await mark("the ruler");
    // (The double tap on a token is in the smoke test: this headless browser takes over half a second per real tap,
    // slower than any double tap, so it can't be done with real touches here.)

    await check("P2", "no page errors from any of the phone's touches", async list => { PT.must(!list.length, `errors after: ${list.join(" | ")}`); return ""; }, errAfter);
    await cdp.detach().catch(() => {});
  });

  /* ---------- 12. The AI Storyteller (Full only): Start game, Start playing, and solo in one window ---------- */
  if (ready && !BASIC) await step("12. AI Storyteller: Start game shows both players joining with their characters and posts the waiting card; Start playing has the co-GM open the session; solo in one window: the Storyteller's in-character line reaches the co-GM", async () => {
    Object.assign(S, await act("GM", "keep the co-GM's settings and conversation to put back", async () => ({
      aisWas: { level: game.settings.get("mta20", "cogmLevel"), solo: game.settings.get("mta20", "cogmSolo"), drafts: game.settings.get("mta20", "cogmDrafts"), session: foundry.utils.deepClone(game.user.getFlag("mta20", "cogmSession") ?? null), t0: Date.now() }
    })));
    try {
      await check("GM", "the AI Storyteller: ready (tier, key, players), and both players listed as joined with their characters", async () => {
        await game.settings.set("mta20", "cogmDrafts", true);
        const A = await import("/systems/mta20/module/apps/ai-session.mjs");
        const ready = A.readiness(); PT.must(ready.every(c => c.ok), `not ready: ${ready.filter(c => !c.ok).map(c => c.id).join(", ")}`);
        const app = await A.openAiSession(); await PT.until(() => app.rendered, "the window");
        const who = app.element.querySelector("[data-who]")?.textContent ?? "";
        for (const [p, c] of [["Play Test P1", "Play Test Ada"], ["Play Test P2", "Play Test Bram"]]) PT.must(who.includes(p) && who.includes(c), `${p} (${c}) isn't listed: ${who.slice(0, 160)}`);
        PT.must(!app.element.querySelector("[data-solo]"), "the solo option shows though players are connected");
        app.element.querySelector('[data-action="startGame"]').click();
        await PT.until(() => app.phase === "waiting", `Start game (${app.error})`);
        PT.must(game.settings.get("mta20", "cogmLevel") === 3, "the co-GM isn't the Game master");
        PT.must(game.settings.get("mta20", "cogmDrafts") === false, "Start game left Drafts first on");
        // This step checks the windows and the prompts; the mock's tools stay drafts (step 14 runs it unattended).
        await game.settings.set("mta20", "cogmDrafts", true);
        return "";
      });
      for (const who of ["P1", "P2"]) await check(who, "sees the AI Storyteller's waiting card", async () => {
        const m = await PT.until(() => game.messages.contents.findLast(x => x.flags?.mta20?.kind === "aiSessionWaiting"), "the waiting card");
        await PT.until(() => PT.chatHas(m.id), "the card in chat"); return "";
      });
      await check("GM", "Start playing: the co-GM is asked to open the session for the two players", async ({ t0 }) => {
        const A = await import("/systems/mta20/module/apps/ai-session.mjs");
        const app = A.AiSessionApp.instance;
        app.element.querySelector('[data-action="startPlaying"]').click();
        await PT.until(() => app.phase === "playing" || app.error, "Start playing", 60000);
        PT.must(app.phase === "playing", app.error);
        const asked = (game.user.getFlag("mta20", "cogmSession")?.history ?? []).find(h => h.role === "user" && (h.time ?? 0) >= t0 && /Start the session/.test(h.text));
        PT.must(asked && /Play Test Ada/.test(asked.text) && /Play Test Bram/.test(asked.text), `the start didn't name who's at the table: ${asked ? asked.text.slice(-200) : (game.user.getFlag("mta20", "cogmSession")?.history ?? []).filter(h => (h.time ?? 0) >= t0).map(h => `${h.role}: ${String(h.text).slice(0, 80)}`).join(" / ")}`);
        await app.close(); return "";
      }, S.aisWas);
      await check("GM", "solo in one window: the Storyteller's in-character line as their character reaches the co-GM; out of character doesn't", async ({ t0, ada }) => {
        await game.settings.set("mta20", "cogmSolo", ada);
        const ST = CONST.CHAT_MESSAGE_STYLES;
        const a = game.actors.get(ada);
        // Typed in the chat box, as the Storyteller would: /ooc stays out of character, a plain line is the character's.
        await ui.chat.processMessage("/ooc Play test solo OOC: one sec");
        await ui.chat.processMessage("Play test solo: I knock twice.");
        const said = await PT.until(() => game.messages.contents.findLast(m => /knock twice/.test(m.content)), "the typed line");
        PT.must(said.speaker.actor === ada && said.style === ST.IC, `the typed line wasn't in character as ${a.name}`);
        const hist = () => (game.user.getFlag("mta20", "cogmSession")?.history ?? []).filter(h => h.role === "user" && (h.time ?? 0) >= t0 && /Table update/.test(h.text));
        await PT.until(() => hist().some(h => /knock twice/.test(h.text)), "the solo line at the co-GM", 30000);
        PT.must(hist().some(h => /knock twice/.test(h.text) && /solo/.test(h.text)), "not marked as the Storyteller playing solo");
        PT.must(!hist().some(h => /one sec/.test(h.text)), "the out-of-character line reached the co-GM");
        PT.must(document.querySelector(".mta20-solo-bar")?.textContent.includes(a.name), "no 'Speaking as' reminder by the chat box");
        return "";
      }, { t0: S.aisWas.t0, ada: S.ada });
      // A player joins (P1 reconnects): solo turns off, and the Storyteller's plain chat is theirs again.
      await pages.P1.reload(); await pages.P1.waitForFunction(() => window.game?.ready === true, null, { timeout: 120000 }); await sleep(1500);
      await pages.P1.evaluate(installHelpers).catch(() => {});
      await check("GM", "a player joining turns solo off; the Storyteller's plain chat is out of character again", async ({ ada }) => {
        await PT.until(() => !game.settings.get("mta20", "cogmSolo"), "solo to turn off when P1 joined", 20000);
        PT.must(!document.querySelector(".mta20-solo-bar"), "the solo reminder stayed");
        await ui.chat.processMessage("Play test after solo: the Storyteller speaking.");
        const m = await PT.until(() => game.messages.contents.findLast(x => /the Storyteller speaking/.test(x.content)), "the line");
        PT.must(m.speaker.actor !== ada && m.style !== CONST.CHAT_MESSAGE_STYLES.IC, "the plain line was still Ada's");
        return "";
      }, { ada: S.ada });
    } finally {
      await act("GM", "put back the co-GM's settings and conversation", async w => {
        await game.settings.set("mta20", "cogmLevel", w.level); await game.settings.set("mta20", "cogmSolo", w.solo); await game.settings.set("mta20", "cogmDrafts", w.drafts);
        if (w.session) await game.user.setFlag("mta20", "cogmSession", w.session); else await game.user.unsetFlag("mta20", "cogmSession");
        (await import("/systems/mta20/module/apps/cogm.mjs")).reloadSession();
      }, S.aisWas);
    }
  });
  /* ---------- 13. Characters asked in chat (Full only): a pregen picked by a player, taken for the other, Make your own ---------- */
  if (ready && !BASIC) await step("13. Characters in chat: each player without a character gets the choice in chat; P1 clicks a pregen and it becomes theirs (the Storyteller's client does it); P2 sees it taken; P2's Make your own opens the Character Builder on P2's screen", async () => {
    Object.assign(S, await act("GM", "two pregens; both players without characters; the players may create actors; the choice posted", async ({ ada, bram }) => {
      const perms = foundry.utils.deepClone(game.settings.get("core", "permissions"));
      const p1 = game.users.getName("Play Test P1"), p2 = game.users.getName("Play Test P2");
      const pre = await Actor.implementation.createDocuments(["Hermit", "Luna"].map(n => ({ name: `Play Test Pregen ${n}`, type: "mage", flags: { mta20: { pregen: true } }, prototypeToken: { actorLink: true, disposition: 1 } })));
      const next = foundry.utils.deepClone(perms); next.ACTOR_CREATE = [...new Set([...(next.ACTOR_CREATE ?? []), CONST.USER_ROLES.PLAYER])];
      await game.settings.set("core", "permissions", next);
      await p1.update({ character: null }); await p2.update({ character: null });
      const C = await import("/systems/mta20/module/apps/pregen-chat.mjs");
      const cards = await C.askPlayersInChat(pre.map(a => ({ uuid: a.uuid, name: a.name, img: a.img })), [p1, p2]);
      return { pcWas: { perms, ada, bram, p1: p1.id, p2: p2.id }, pcCards: Object.fromEntries(cards.map(m => [m.getFlag("mta20", "for") === p1.id ? "P1" : "P2", m.id])), pcHermit: pre.find(a => /Hermit/.test(a.name)).id };
    }, { ada: S.ada, bram: S.bram }));
    try {
      await check("P1", "sees the choice in chat and clicks Play Test Pregen Hermit; it becomes their character", async ({ id, hermit }) => {
        // By name: Foundry doesn't keep the order the two pregens were made in.
        const btn = await PT.until(() => [...(PT.chatHas(id)?.querySelectorAll("[data-pregen-pick]") ?? [])].find(b => /Hermit/.test(b.textContent)), "the Hermit button in chat");
        PT.must(PT.chatHas(id).querySelector("[data-pregen-own]"), "no Make your own button");
        const warns = [], w0 = ui.notifications.warn.bind(ui.notifications);
        ui.notifications.warn = (m, o) => { warns.push(String(m)); return w0(m, o); };
        try {
          btn.click();
          await PT.until(() => game.user.character?.id === hermit, `Hermit to become P1's character (warnings: ${warns.join(" | ")})`, 30000);
          PT.must(game.user.character.isOwner, "P1 doesn't own Hermit");
          await PT.until(() => game.messages.contents.some(m => m.flags?.mta20?.kind === "aiSessionCharacter" && /Hermit/.test(m.content)),
            `the "yours" line (me: ${game.user.character?.name} ${game.user.character?.id}, hermit ${hermit} ${game.actors.get(hermit)?.name}; card: ${(game.messages.get(id)?.flags?.mta20?.pregens ?? []).map(e => e.name + "@" + e.uuid).join(", ")}; yours lines: ${game.messages.filter(m => m.flags?.mta20?.kind === "aiSessionCharacter").map(m => m.content.replace(/<[^>]+>/g, "").slice(0, 60)).join(" / ")}; warnings: ${warns.join(" | ")}; recent: ${game.messages.contents.slice(-4).map(m => `${m.flags?.mta20?.kind ?? "-"}:${m.content.replace(/<[^>]+>/g, "").slice(0, 60)}`).join(" / ")})`, 30000);
        } finally { ui.notifications.warn = w0; }
        await PT.until(() => PT.chatHas(id)?.querySelector(".mta-good"), "the card to show done");
        return "";
      }, { id: S.pcCards.P1, hermit: S.pcHermit });
      await check("P2", "sees Hermit taken on their own card; Make your own opens the Character Builder here", async ({ id }) => {
        const byName = re => [...(PT.chatHas(id)?.querySelectorAll("[data-pregen-pick]") ?? [])].find(b => re.test(b.textContent));
        await PT.until(() => byName(/Hermit/), "the pregen buttons in chat");
        await PT.until(() => byName(/Hermit/)?.disabled, "Hermit shown taken");
        PT.must(!byName(/Luna/).disabled, "Luna is shown taken too");
        PT.chatHas(id).querySelector("[data-pregen-own]").click();
        const b = await PT.until(() => [...foundry.applications.instances.values()].find(a => a.rendered && a.constructor.name === "CharacterBuilder"), "the Character Builder");
        await b.close();
        PT.must(!game.user.character, "P2 got a character without choosing");
        return "";
      }, { id: S.pcCards.P2 });
      await check("GM", "Hermit is P1's and owned by them, with a \"yours\" line whispered to P1; P2 still has none", async ({ p1, p2, hermit }) => {
        const y = game.messages.contents.findLast(m => m.flags?.mta20?.kind === "aiSessionCharacter");
        PT.must(y && /Hermit/.test(y.content) && y.whisper.includes(p1), `the "yours" line: ${y ? y.content.replace(/<[^>]+>/g, "").slice(0, 80) + " to " + y.whisper : "none"}`);
        PT.must(game.users.get(p1).character?.id === hermit && game.actors.get(hermit).testUserPermission(game.users.get(p1), "OWNER"), "Hermit isn't P1's");
        PT.must(!game.users.get(p2).character, "P2 has a character");
        return "";
      }, { ...S.pcWas, hermit: S.pcHermit });
    } finally {
      await act("GM", "put back the players' characters and the permissions; the cards gone", async ({ w, cards }) => {
        await game.settings.set("core", "permissions", w.perms);
        await game.users.get(w.p1)?.update({ character: w.ada }); await game.users.get(w.p2)?.update({ character: w.bram });
        const ids = game.messages.filter(m => Object.values(cards).includes(m.id) || m.flags?.mta20?.kind === "aiSessionCharacter").map(m => m.id);
        if (ids.length) await ChatMessage.implementation.deleteDocuments(ids);
      }, { w: S.pcWas, cards: S.pcCards });
    }
  });
  /* ---------- 14. Unattended GM (Full only): Start game, then nobody touches the Storyteller's browser ---------- */
  if (ready && !BASIC) await step("14. Unattended GM: the Storyteller presses Start game and never touches their browser again; the players choose their characters in chat, begin, roll, and fight a round (the AI runs the NPC and applies the damage); no dialog or window opens on the Storyteller's browser", async () => {
    Object.assign(S, await act("GM", "set up (before hands off): Ada and Bram are pregens nobody has; a fight with the Nephandus ready; a recorder for windows; then press Start game", async S => {
      const was = { level: game.settings.get("mta20", "cogmLevel"), solo: game.settings.get("mta20", "cogmSolo"), drafts: game.settings.get("mta20", "cogmDrafts"),
        session: foundry.utils.deepClone(game.user.getFlag("mta20", "cogmSession") ?? null), director: game.settings.get("mta20", "cogmDirector") };
      const p1 = game.users.getName("Play Test P1"), p2 = game.users.getName("Play Test P2");
      for (const id of [S.ada, S.bram]) await game.actors.get(id).setFlag("mta20", "pregen", true);
      await p1.update({ character: null }); await p2.update({ character: null });
      await game.settings.set("mta20", "cogmDirector", true);
      const combat = await Combat.implementation.create({ scene: S.sceneId, active: true });
      const cs = await combat.createEmbeddedDocuments("Combatant", [[S.adaTok, 10], [S.bramTok, 8], [S.nephTok, 5]].map(([t, ini]) => ({ tokenId: t, sceneId: S.sceneId, actorId: canvas.scene.tokens.get(t).actorId, initiative: ini })));
      await combat.startCombat();
      const A = await import("/systems/mta20/module/apps/ai-session.mjs");
      const app = await A.openAiSession(); await PT.until(() => app.rendered, "the AI Storyteller window");
      app.phase = "setup"; app.busy = ""; await app.render(); await PT.sleep(500);
      // Both players are connected and have no character: the window is in players mode by itself (no solo box).
      PT.must(app.solo === false && !app.element.querySelector("[data-solo]"), `the window went solo with two players connected (solo ${app.solo})`);
      const ready = A.readiness(); PT.must(ready.every(c => c.ok), `not ready: ${ready.filter(c => !c.ok).map(c => c.id).join(", ")}`);
      // The recorder: any window rendered from here on that wasn't open before (Foundry's sidebar and HUD excluded).
      const before = new Set([...foundry.applications.instances.values()].filter(a => a.rendered).map(a => a.id));
      window.PTopened = [];
      window.PTrec = Hooks.on("renderApplicationV2", a => { if (a.options?.window?.frame === false || Object.values(ui).includes(a) || before.has(a.id)) return; window.PTopened.push(`${a.constructor.name}: ${a.title ?? ""}`); });
      // Messages by id, not by count: Start game replaces a player's earlier card, so the list can shrink before it grows.
      window.PTm0 = new Set(game.messages.map(m => m.id));
      const btn = app.element.querySelector('[data-action="startGame"]'); PT.must(btn && !btn.disabled, "no Start game button");
      btn.click();
      await PT.until(() => app.phase === "waiting", `Start game (${app.error})`);
      return { unWas: was, unCombat: combat.id, unP1: p1.id, unP2: p2.id };
    }, S));
    try {
      await check("GM", "(reading only) Start game left the AI acting at once and asked both players in chat; the Storyteller was told which pregens", async () => {
        PT.must(game.settings.get("mta20", "cogmLevel") === 3 && game.settings.get("mta20", "cogmDrafts") === false, "not level 3 with Drafts off");
        const since = () => game.messages.contents.filter(m => !window.PTm0.has(m.id));
        await PT.until(() => since().filter(m => m.flags?.mta20?.kind === "pregenChoice").length === 2, "two chat cards");
        PT.must(since().some(m => m.flags?.mta20?.kind === "aiSessionNote" && /Play Test Ada/.test(m.content)), "no note of the pregens used");
        return "";
      });
      for (const [who, name] of [["P1", "Play Test Ada"], ["P2", "Play Test Bram"]]) await check(who, `chooses ${name} in chat; it becomes theirs`, async ({ name }) => {
        const card = await PT.until(() => game.messages.contents.findLast(m => m.flags?.mta20?.kind === "pregenChoice" && m.flags.mta20.for === game.user.id), "my chat card");
        const btn = await PT.until(() => [...(PT.chatHas(card.id)?.querySelectorAll("[data-pregen-pick]") ?? [])].find(b => b.textContent.includes(name) && !b.disabled), `the ${name} button`);
        btn.click();
        await PT.until(() => game.user.character?.name === name, `${name} to become mine`, 30000);
        return "";
      }, { name });
      await check("P1", "presses We're ready: begin on the waiting card; the game begins", async () => {
        const card = game.messages.contents.findLast(m => m.flags?.mta20?.kind === "aiSessionWaiting");
        const btn = await PT.until(() => PT.chatHas(card.id)?.querySelector("[data-begin-go]"), "the Begin button");
        btn.click();
        await PT.until(() => game.messages.get(card.id)?.flags?.mta20?.begun, "the game to begin", 30000);
        return "";
      });
      await check("P1", "a roll: Dexterity + Athletics", async () => {
        const R = await import("/systems/mta20/module/dice/rolls.mjs");
        const r = await R.rollTrait(game.user.character, { first: "attribute.dexterity", second: "ability.athletics", difficulty: 6, direct: true, auto: true, title: "Play Test unattended roll" });
        PT.must(r?.message, "no roll card"); return `${r.successes} successes`;
      });
      await check("P1", "hits the Nephandus for 4 dice of bashing; the damage is applied by the Storyteller's browser with nobody there", async S => {
        const R = await import("/systems/mta20/module/dice/rolls.mjs");
        const neph = game.actors.get(S.neph), tok = canvas.scene.tokens.get(S.nephTok);
        const h0 = (neph.system.health.bashing ?? 0) + (neph.system.health.lethal ?? 0);
        PT.dice([9, 9, 9, 9]);
        try { await R.rollDamage({ actor: game.user.character, pool: 4, type: "bashing", targets: [tok.uuid], direct: true, label: "Play Test unattended blow" }); } finally { PT.restoreDice(); }
        await PT.until(() => (neph.system.health.bashing ?? 0) + (neph.system.health.lethal ?? 0) > h0, "the Nephandus to take the damage", 40000);
        return `health ${neph.system.health.status ?? ""}`;
      }, S);
      for (const who of ["P1", "P2"]) await check(who, "ends their turn", async ({ c }) => {
        const mine = () => game.combat?.combatant?.actor?.id === game.user.character?.id;
        await PT.until(mine, "my turn", 30000);
        await game.combat.nextTurn();
        await PT.until(() => !mine(), "the turn to pass", 15000);
        return "";
      });
      await check("GM", "(reading only) the AI runs the Nephandus's turn and the round comes back round", async S => {
        await PT.until(() => (game.combats.get(S.unCombat)?.round ?? 0) >= 2, "round 2 (the NPC's turn ended by the director)", 120000);
        return `round ${game.combats.get(S.unCombat).round}`;
      }, S);
      await check("GM", "(reading only) no dialog or window opened on the Storyteller's browser since Start game", async () => {
        await PT.sleep(1500);
        PT.must(!window.PTopened.length, `opened: ${window.PTopened.join(" | ")}`);
        return "none";
      });
    } finally {
      await act("GM", "put back: the fight, the players' characters, the flags, the co-GM", async S => {
        if (window.PTrec) Hooks.off("renderApplicationV2", window.PTrec);
        await game.combats.get(S.unCombat)?.delete();
        for (const id of [S.ada, S.bram]) await game.actors.get(id)?.unsetFlag("mta20", "pregen");
        await game.users.get(S.unP1)?.update({ character: S.ada }); await game.users.get(S.unP2)?.update({ character: S.bram });
        const w = S.unWas;
        await game.settings.set("mta20", "cogmLevel", w.level); await game.settings.set("mta20", "cogmSolo", w.solo); await game.settings.set("mta20", "cogmDrafts", w.drafts); await game.settings.set("mta20", "cogmDirector", w.director);
        if (w.session) await game.user.setFlag("mta20", "cogmSession", w.session); else await game.user.unsetFlag("mta20", "cogmSession");
        (await import("/systems/mta20/module/apps/cogm.mjs")).reloadSession();
        const A = await import("/systems/mta20/module/apps/ai-session.mjs"); await A.AiSessionApp.instance?.close();
      }, S);
    }
  });
} catch (err) {
  if (!cur) { cur = { name: "harness", clients: {} }; steps.push(cur); }
  record("GM", false, `harness: ${String(err?.message ?? err).split("\n")[0]}`);
} finally {
  /* ---------- cleanup: players log out, then the Storyteller puts the world back ---------- */
  cur = { name: "Cleanup: everything made is removed; settings (the tier, each browser's AI), time and the active scene put back", clients: {} }; steps.push(cur);
  console.log(`\n${cur.name}`);
  // Each browser's AI settings as they were (also after a failure), then the players leave.
  for (const who of CLIENTS) {
    if (!aiKept[who]) continue;
    try { record(who, true, await restoreAi(who)); } catch (err) { record(who, false, `AI settings: ${String(err?.message ?? err).split("\n")[0]}`); }
  }
  for (const who of ["P1", "P2"]) { try { await pages[who]?.context().close(); } catch { /* gone */ } }
  if (pages.GM) {
    try {
      const note = await withTimeout(pages.GM.evaluate(async () => {
        const K = window.PTkeep; if (!K) return "nothing to undo";
        const P = "Play Test ";
        const was = (k, id) => K.ids[k].includes(id);
        const done = [];
        try { CONFIG.Dice.randomUniform = window.PT?.realDice ?? CONFIG.Dice.randomUniform; } catch { /* */ }
        for (const a of [...foundry.applications.instances.values()]) if (/Play Test|While time passed|Word on the street|Roll modifiers|Chase/.test(a.title ?? "")) await a.close().catch(() => {});
        // The Storyteller's notes: this test's keys out; the journal gone if this test made it.
        const G = await import("/systems/mta20/module/gm-store.mjs");
        const C = await import("/systems/mta20/module/apps/chronicle.mjs");
        const neph = game.actors.find(a => a.name === "Play Test Nephandus");
        const scene = game.scenes.find(s => s.name === "Play Test Scene");
        if (G.gmJournal()) { if (scene) await G.gmSet(`chasePrep.${scene.id}`, null); if (neph) await G.gmSet(`filmKit.${G.uuidKey(neph)}`, null); }
        if (G.gmJournal() && !K.gmStore) await G.gmJournal().delete();
        // The Chronicle as it was.
        const cj = C.chronicleJournal();
        if (K.chronicle && cj) {
          await cj.unsetFlag("mta20", "chronicle"); if (K.chronicle.flag) await cj.setFlag("mta20", "chronicle", K.chronicle.flag);
          const extra = cj.pages.filter(p => !K.chronicle.pages.some(k => k._id === p.id)).map(p => p.id);
          if (extra.length) await cj.deleteEmbeddedDocuments("JournalEntryPage", extra);
          await cj.updateEmbeddedDocuments("JournalEntryPage", K.chronicle.pages.filter(k => cj.pages.get(k._id)));
        } else if (cj && !K.chronicle) await cj.delete();
        // Rumours: the published page; the journals if this test made them.
        const street = game.journal.find(x => x.getFlag("mta20", "wordOnTheStreet"));
        if (street && !K.street) await street.delete(); else if (street && window.PTstreetPage) await street.pages.get(window.PTstreetPage)?.delete();
        const draft = game.journal.find(x => x.getFlag("mta20", "wordOnTheStreetDraft"));
        if (draft && !K.draft) await draft.delete();
        // Combats, then the active scene back before ours goes.
        for (const c of game.combats.filter(c => !was("combats", c.id))) await c.delete();
        if (K.activeScene && game.scenes.get(K.activeScene) && !game.scenes.get(K.activeScene).active) await game.scenes.get(K.activeScene).activate();
        for (const s of game.scenes.filter(s => !was("scenes", s.id) && s.name.startsWith(P))) await s.delete();
        // Journals this test made: by name, or the ones its flows made (an outcome of its adventure, a film of it).
        const ours = j => !was("journal", j.id) && (j.name.startsWith(P) || j.name.startsWith(`Outcome: ${P}`) || j.getFlag("mta20", "film") || (j.getFlag("mta20", "adventureOutcome") && game.folders.get(j.getFlag("mta20", "adventureOutcome"))?.name.startsWith(P)));
        const js = game.journal.filter(ours).map(j => j.id); if (js.length) await JournalEntry.implementation.deleteDocuments(js); done.push(`${js.length} journals`);
        for (const f of game.folders.filter(f => !was("folders", f.id) && f.name.startsWith(P))) await f.delete({ deleteSubfolders: true, deleteContents: true });
        const items = game.items.filter(i => !was("items", i.id) && i.name.startsWith(P)).map(i => i.id); if (items.length) await Item.implementation.deleteDocuments(items);
        const actors = game.actors.filter(a => !was("actors", a.id) && a.name.startsWith(P)).map(a => a.id); if (actors.length) await Actor.implementation.deleteDocuments(actors); done.push(`${actors.length} actors`);
        // Folders the flows made (Handouts, Cues, Films), if they're new and now empty.
        for (const f of game.folders.filter(f => !was("folders", f.id) && ["Handouts", "Cues", "Films", "Scene narration"].includes(f.name) && !f.contents.length && !f.children?.length)) await f.delete();
        const msgs = game.messages.filter(m => !was("messages", m.id)).map(m => m.id); if (msgs.length) await ChatMessage.implementation.deleteDocuments(msgs); done.push(`${msgs.length} messages`);
        const users = game.users.filter(u => !was("users", u.id) && u.name.startsWith(P)).map(u => u.id); if (users.length) await User.implementation.deleteDocuments(users); done.push(`${users.length} users`);
        // The tier first, then its settings (so they aren't taken for a hand-made change), then a check none moved again.
        for (const [k, v] of Object.entries(K.settings)) if (game.settings.get("mta20", k) !== v) await game.settings.set("mta20", k, v);
        await new Promise(r => setTimeout(r, 800));
        for (const [k, v] of Object.entries(K.settings)) if (game.settings.get("mta20", k) !== v) throw new Error(`the setting ${k} wasn't put back`);
        done.push(`tier "${K.settings.featureTier}" back`);
        if (game.time.worldTime !== K.time) { await game.time.set(K.time); await new Promise(r => setTimeout(r, 1500)); }
        // What's left over, if anything.
        const left = [...game.users.filter(u => u.name.startsWith(P)), ...game.actors.filter(a => a.name.startsWith(P)), ...game.scenes.filter(s => s.name.startsWith(P)), ...game.journal.filter(j => j.name.startsWith(P)), ...game.items.filter(i => i.name.startsWith(P))];
        if (left.length) throw new Error(`left behind: ${left.map(d => d.name).join(", ")}`);
        if (game.time.worldTime !== K.time) throw new Error(`world time ${game.time.worldTime}, was ${K.time}`);
        if ((game.scenes.active?.id ?? null) !== K.activeScene) throw new Error("the active scene isn't the one it was");
        return done.join(", ");
      }), 120000, "cleanup");
      record("GM", true, `removed ${note}`);
    } catch (err) { record("GM", false, `cleanup: ${String(err?.message ?? err).split("\n")[0]}`); }
  }
  // Filmed: close each browser's page so its recording is written, then keep it under the client's name.
  if (process.env.PLAYTEST_RECORD) for (const who of CLIENTS) {
    try { const v = pages[who]?.video(); await pages[who]?.close(); if (v) { await v.saveAs(join(process.env.PLAYTEST_RECORD, `${who}.webm`)); say(`filmed ${who}: ${join(process.env.PLAYTEST_RECORD, `${who}.webm`)}`); } }
    catch (err) { say(`couldn't save ${who}'s film: ${err.message}`); }
  }
  try { await browser?.close(); } catch { /* gone */ }
  try { mock?.kill(); } catch { /* gone */ }
  if (server) await stopServer();
}

/* ---------------- the summary ---------------- */

const TIER_NOTE = BASIC ? "tier Basic, no AI" : "tier Full, mock AI";
console.log(`\nPlay test summary (${TIER_NOTE}; per step, per client):`);
console.log(`  ${"Step".padEnd(92)} ${CLIENTS.map(c => c.padEnd(5)).join(" ")}`);
let failed = 0;
for (const s of steps) {
  const cell = who => { const r = s.clients[who]; if (!r?.length) return s.aborted ? "—" : "  ·"; return r.every(x => x.ok) ? "PASS" : "FAIL"; };
  const bad = Object.values(s.clients).flat().some(x => !x.ok) || s.aborted;
  if (bad) failed++;
  console.log(`  ${s.name.slice(0, 92).padEnd(92)} ${CLIENTS.map(c => cell(c).padEnd(5)).join(" ")}`);
}
for (const s of steps) for (const [who, rs] of Object.entries(s.clients)) for (const r of rs.filter(r => !r.ok)) console.log(`  FAIL ${s.name.split(":")[0]} ${who}: ${r.note}`);
const errs = Object.entries(consoleErrors).filter(([, e]) => e.length);
if (errs.length) {
  console.log("\nConsole errors:");
  for (const [who, e] of errs) for (const m of [...new Set(e)].slice(0, 10)) console.log(`  ${who}: ${m.slice(0, 300)}`);
}
const nErr = errs.reduce((n, [, e]) => n + e.length, 0);
if (BASIC) {
  const bad = CLIENTS.filter(w => netAi[w].length || pageAi[w]);
  console.log(bad.length ? `\nAI requests: ${bad.map(w => `${w} ${pageAi[w]} refused in the page, ${netAi[w].length} on the network${netAi[w][0] ? ` (${netAi[w][0]})` : ""}`).join("; ")}`
    : "\nAI requests: none from any client (page hooks and network)");
}
console.log(`\n${steps.length - failed} of ${steps.length} steps passed (${TIER_NOTE})${nErr ? `, ${nErr} console error(s)` : ""}`);
exitCode = failed || nErr ? 1 : 0;
process.exit(exitCode);
