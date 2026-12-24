/**
 * Play test: a short scripted game on the throwaway world, played by a Storyteller and two players, each in their own
 * browser context, with no human input. It checks real play across clients and what each person can and can't see:
 * the scene and a hidden token, in-character chat and a co-GM whisper, a roll with the Storyteller's /mod modifier,
 * magick and Paradox, a combat round, a prepared chase, a handout, table playback (and a forged playback message),
 * speech to chat, a week passing with recovery and rumours, and closing the adventure.
 *
 *   node dev/play-test.mjs                         start a private Foundry server, play, stop it
 *   node dev/play-test.mjs http://localhost:30000  play on a server that's already running (dev/release-check.mjs)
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
const GIVEN = process.argv[2] || "";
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
    chatHas: id => [...document.querySelectorAll(`[data-message-id="${id}"]`)].find(el => el.isConnected)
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
  page.on("console", m => { if (m.type() === "error" && !/favicon|WebSocket|ERR_ABORTED|net::|AudioContext|404 \(Not Found\)/i.test(m.text())) consoleErrors[who].push(m.text()); });
  page.on("pageerror", e => consoleErrors[who].push(`pageerror: ${e.message} [${cur?.name?.split(":")[0] ?? ""}] ${String(e.stack ?? "").split("\n").slice(1, 4).map(l => l.trim()).join(" < ")}`));
  await page.goto(`${URL}/join`);
  await page.waitForSelector("select[name=userid], select[name=userId]", { timeout: 60000 });
  await page.selectOption("select[name=userid], select[name=userId]", { label: user });
  const pass = await page.$("input[name=password]"); if (pass) await pass.fill("");
  await page.click("button[name=join]");
  await page.waitForURL(/\/game/, { timeout: 60000 });
  await page.waitForFunction(() => window.game?.ready === true && window.canvas, null, { timeout: 120000 });
  await page.waitForTimeout(1500);
  await page.keyboard.press("Shift");   // the first gesture: Foundry holds sound until there is one
  await page.evaluate(installHelpers);
}

try {
  if (!GIVEN) await startServer();
  else if (!await portBusy(Number(new globalThis.URL(URL).port || 80))) throw new Error(`nothing is listening at ${URL}.`);

  mock = spawn(process.execPath, [join(HERE, "mock_ai.mjs"), join(tmpdir(), "mta20-playtest-mock-log.jsonl")], { env: { ...process.env, MOCK_PORT: String(MOCK_PORT) }, stdio: "ignore" });
  await sleep(800);

  browser = await pw.chromium.launch({ channel: process.env.SMOKE_CHANNEL ?? "msedge", headless,
    args: ["--mute-audio", "--autoplay-policy=no-user-gesture-required", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream",
      ...(headless ? ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] : [])] });
  const ctx = {};
  for (const [i, who] of CLIENTS.entries()) {
    ctx[who] = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ["microphone"] });
    pages[who] = await ctx[who].newPage();
    if (!headless) await pages[who].evaluate(() => 0).catch(() => {});
    void i;
  }

  /* ---------- setup: the Storyteller logs in, makes the players, their characters and the NPCs ---------- */
  await step("0. Setup: the Storyteller logs in; temporary players, characters and NPCs", async () => {
    try { await login("GM", "Gamemaster"); } catch (err) { record("GM", false, `login: ${err.message.split("\n")[0]}`); throw new StepFailed(); }
    Object.assign(S, await check("GM", "logged in; leftovers cleared; two blank-password players and their characters made", async ({ MOCK_PORT }) => {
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
        settings: Object.fromEntries(["featureTier", "sttEnabled", "downtimeRecovery"].map(k => [k, game.settings.get("mta20", k)])),
        ids: Object.fromEntries(["journal", "folders", "items", "actors", "scenes", "combats", "messages", "users"].map(k => [k, game[k].map(d => d.id)])),
        chronicle: cj ? { id: cj.id, flag: foundry.utils.deepClone(cj.getFlag("mta20", "chronicle") ?? null), pages: cj.pages.map(p => ({ _id: p.id, "text.content": p.text?.content ?? "" })) } : null,
        gmStore: G.gmJournal()?.id ?? null,
        street: game.journal.find(x => x.getFlag("mta20", "wordOnTheStreet"))?.id ?? null,
        draft: game.journal.find(x => x.getFlag("mta20", "wordOnTheStreetDraft"))?.id ?? null
      };
      // The play test uses the AI, the co-GM and speech to chat: Custom hides nothing and changes no setting (put back afterwards).
      await game.settings.set("mta20", "featureTier", "custom");
      // This Storyteller browser's AI points at the mock (client settings, in a fresh browser profile).
      for (const [k, v] of Object.entries({ aiProvider: "grok", aiApiKey: "mock-key", aiBaseUrl: `http://localhost:${MOCK_PORT}/v1`, aiModel: "grok-4.7",
        aiSttProvider: "grok", aiSttModel: "", aiSttLanguage: "en", aiImageProvider: "grok", aiImageKey: "mock-key", aiImageBaseUrl: `http://localhost:${MOCK_PORT}/v1`,
        aiImageModel: "grok-imagine-image", aiVoiceProvider: "" })) await game.settings.set("mta20", k, v);

      const made = await Actor.implementation.createDocuments([
        { name: "Play Test Ada", type: "mage", prototypeToken: { actorLink: true }, system: { arete: 3, attributes: { dexterity: { value: 3 } }, abilities: { athletics: { value: 2 } }, spheres: { forces: { value: 2 }, prime: { value: 1 } } } },
        { name: "Play Test Bram", type: "mortal", prototypeToken: { actorLink: true }, system: { attributes: { dexterity: { value: 2 } }, abilities: { athletics: { value: 2 } } } },
        { name: "Play Test Watcher", type: "mortal", prototypeToken: { actorLink: true } },
        { name: "Play Test Nephandus", type: "mage", prototypeToken: { actorLink: true }, system: { arete: 4, attributes: { dexterity: { value: 3 }, strength: { value: 2 } }, abilities: { melee: { value: 2 } }, spheres: { entropy: { value: 3 } } } }]);
      const id = n => made.find(a => a.name === `Play Test ${n}`).id;
      const ada = id("Ada"), bram = id("Bram"), watcher = id("Watcher"), neph = id("Nephandus");
      const [knife] = await game.actors.get(neph).createEmbeddedDocuments("Item", [{ name: "Play Test knife", type: "weapon", system: { kind: "melee", ability: "melee", difficulty: 6, damage: { base: 1, strength: true, type: "lethal" } } }]);
      const users = await User.implementation.createDocuments([
        { name: "Play Test P1", role: CONST.USER_ROLES.PLAYER, password: "", character: ada },
        { name: "Play Test P2", role: CONST.USER_ROLES.PLAYER, password: "", character: bram }]);
      const p1 = users.find(u => u.name === "Play Test P1").id, p2 = users.find(u => u.name === "Play Test P2").id;
      await game.actors.get(ada).update({ [`ownership.${p1}`]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER });
      await game.actors.get(bram).update({ [`ownership.${p2}`]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER });
      return { ada, bram, watcher, neph, knife: knife.id, p1, p2, note: `world time ${game.time.worldTime}, active scene ${game.scenes.active?.name ?? "none"}` };
    }, { MOCK_PORT }));
    for (const [who, user] of [["P1", "Play Test P1"], ["P2", "Play Test P2"]]) {
      try { await login(who, user); record(who, true, `logged in as ${user} (no password)`); }
      catch (err) { record(who, false, `login as ${user}: ${err.message.split("\n")[0]}`); throw new StepFailed(); }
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
  if (ready) await step("2. Chat: in character on every client; the co-GM's whisper reaches one player", async () => {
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
    const wid = await act("GM", "the co-GM whispers to Bram's player", async () => {
      const B = await import("/systems/mta20/module/apps/cogm-bridge.mjs");
      const before = game.messages.size;
      const r = await B.TOOLS.whisper_player({ player: "Play Test Bram", text: "Play test: only you hear the second heartbeat." });
      PT.must(r.whispered === "Play Test P2", `whispered to ${r.whispered}`);
      return (await PT.until(() => game.messages.contents.slice(before).find(x => /second heartbeat/.test(x.content)), "the whisper")).id;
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
    const dmg = await act("GM", "the NPC attacks Ada; the co-GM rolls the damage", async S => {
      const R = await import("/systems/mta20/module/dice/rolls.mjs");
      const B = await import("/systems/mta20/module/apps/cogm-bridge.mjs");
      const neph = game.actors.get(S.neph);
      canvas.tokens.get(S.adaTok).setTarget(true, { releaseOthers: true });
      PT.dice([9]);
      try {
        const p = R.rollAttack(neph, neph.items.get(S.knife), { direct: true });
        const d = await PT.dialog(/Play Test knife/); PT.submit(d); await p;
        await PT.until(() => game.messages.contents.findLast(x => x.getFlag("mta20", "kind") === "attack" && x.speaker?.actor === S.neph), "the attack card");
        PT.dice([8, 8, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3]);   // two successes: Hurt (−1), which a week heals
        const before = game.messages.size;
        await B.TOOLS.roll_damage({ attacker: "Play Test Nephandus" });
        const m = await PT.until(() => game.messages.contents.slice(before).find(x => x.getFlag("mta20", "damage")), "the damage card");
        PT.must(/data-mta-action="apply"/.test(m.content), "no Soak & Apply button");
        return { id: m.id, n: m.flags.mta20.successes };
      } finally { PT.restoreDice(); canvas.tokens.get(S.adaTok)?.setTarget(false); }
    }, S);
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
  if (ready) await step("5. Chase: prepared in the Storyteller's notes, run at the table; players can't open the prep", async () => {
    await act("GM", "prepare a chase for the scene", async S => {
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
      PT.must(st.title === "Play Test chase" && st.legs[0].name === "PT-PREP-LEG tram lines", `chase ${st.title}: ${st.legs.map(l => l.name)}`);
      await PT.sleep(300); await ca.render(); await PT.sleep(300);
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
  if (ready) await step("6. Handout: made hidden, then shown to the players", async () => {
    S.handout = (await check("GM", "makes a handout, hidden from the players", async () => {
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
  if (ready) await step("7. Table playback: a cue plays on every client; a player's forged playback is ignored", async () => {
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
    await act("P1", "send forged table playback (a cue, a video, a narration)", () => {
      game.socket.emit("system.mta20", { action: "cue-play", cue: { id: "ptForged", kind: "image", src: "systems/mta20/assets/tex/cover.webp", name: "forged" } });
      game.socket.emit("system.mta20", { action: "video-play", src: "toolclips/tools/light-reset.webm" });
      game.socket.emit("system.mta20", { action: "narration", op: "play", id: "ptForgedNarration", src: "sounds/notify.wav" });
    });
    for (const who of ["GM", "P2"]) await check(who, "receives P1's forged playback and ignores it", async ({ t0, p1 }) => {
      const Q = await import("/systems/mta20/module/apps/cues.mjs");
      await PT.until(() => PT.log.sys.filter(e => e.at >= t0 && e.sender === p1 && ["cue-play", "video-play", "narration"].includes(e.action)).length === 3, "the forged messages to arrive");
      await PT.sleep(1200);
      PT.must(!Q.playing().includes("ptForged"), "the forged cue played");
      PT.must(!document.getElementById("mta-video-overlay"), "the forged video played");
      PT.must(![...foundry.applications.instances.values()].some(a => a.constructor.name === "ImagePopout" && a.element?.isConnected), "a forged picture is shown");
      return "3 messages from P1, none played";
    }, { t0, p1: S.p1 });
  });

  /* ---------- 8. Speech to chat ---------- */
  if (ready) await step("8. Speech to chat: P1's clip goes to the Storyteller only; P2 gets neither audio nor words", async () => {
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
  if (ready) await step("9. Time: a week passes; recovery and While time passed; rumours a draft until published", async () => {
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
    await check("GM", "While time passed lists Ada's recovery and the scheme; applied (rumours asked for)", async S => {
      const d = await PT.dialog(/While time passed/, 20000);
      const t = d.element.textContent;
      PT.must(/Play Test Ada/.test(t) && /Play Test scheme/.test(t), "the review doesn't list Ada's recovery and the scheme");
      // Only this test's own: other characters' recovery, schemes and consequences are left as they are.
      for (const row of d.element.querySelectorAll("table.mta-downtime tr")) { const cb = row.querySelector("input[name^=d]"); if (cb) cb.checked = /Play Test Ada/.test(row.textContent); }
      for (const cb of d.element.querySelectorAll("input[name^=s]")) cb.checked = /Play Test scheme/.test(cb.closest("tr").textContent);
      for (const sel of d.element.querySelectorAll("select[name^=c]")) sel.value = "keep";
      const rum = d.element.querySelector("input[name=rumours]"); PT.must(rum, "no rumours box"); rum.checked = true;
      d.element.querySelector("footer button").click();
      // The rumours: keep them as a draft.
      const rd = await PT.dialog(/check before the players see it/, 20000);
      rd.element.querySelector('button[data-action="keep"]').click();
      const C = await import("/systems/mta20/module/apps/chronicle.mjs");
      await PT.until(() => C.chronicle().schemes.find(s => s.id === "ptScheme")?.stage === 1, "the scheme to advance");
      await PT.until(() => game.actors.get(S.ada).system.health.lethal < S.before, "Ada's recovery");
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
    await act("GM", "publish the rumours", async () => {
      const C = await import("/systems/mta20/module/apps/chronicle.mjs");
      const j = game.journal.find(x => x.getFlag("mta20", "wordOnTheStreetDraft"));
      const page = j.pages.contents.reduce((a, b) => ((a.sort ?? 0) <= (b.sort ?? 0) ? a : b));
      const d = document.createElement("div"); d.innerHTML = page.text.content;
      const r = await C.publishRumours({ page, title: page.name, rumours: [...d.querySelectorAll("li")].map(li => li.textContent) });
      window.PTstreetPage = r.page.id;
    });
    for (const who of ["P1", "P2"]) await check(who, "can read the published rumours", async () => {
      const j = await PT.until(() => game.journal.find(x => x.getFlag("mta20", "wordOnTheStreet") && x.testUserPermission(game.user, "OBSERVER")), "Word on the street");
      await PT.until(() => /paying cash for old Chantry deeds/.test(j.pages.contents.map(p => p.text?.content ?? "").join(" ")), "the rumours");
      return j.name;
    });
  });

  /* ---------- 10. Closing ---------- */
  if (ready) await step("10. Closing: the adventure's outcome, the Chronicle and a film kit can't be opened by any player", async () => {
    await check("GM", "closes the adventure (notes, outcome, the chronicle's review); makes a film kit", async S => {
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
} catch (err) {
  if (!cur) { cur = { name: "harness", clients: {} }; steps.push(cur); }
  record("GM", false, `harness: ${String(err?.message ?? err).split("\n")[0]}`);
} finally {
  /* ---------- cleanup: players log out, then the Storyteller puts the world back ---------- */
  cur = { name: "Cleanup: everything made is removed; settings, time and the active scene put back", clients: {} }; steps.push(cur);
  console.log(`\n${cur.name}`);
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
        for (const [k, v] of Object.entries(K.settings)) if (game.settings.get("mta20", k) !== v) await game.settings.set("mta20", k, v);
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
  try { await browser?.close(); } catch { /* gone */ }
  try { mock?.kill(); } catch { /* gone */ }
  if (server) await stopServer();
}

/* ---------------- the summary ---------------- */

console.log("\nPlay test summary (per step, per client):");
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
console.log(`\n${steps.length - failed} of ${steps.length} steps passed${nErr ? `, ${nErr} console error(s)` : ""}`);
exitCode = failed || nErr ? 1 : 0;
process.exit(exitCode);
