/**
 * Release check: runs the rules tests (dev/rules-test.mjs), syncs this repo into the local Foundry install, starts a private Foundry server on a throwaway
 * world, runs dev/smoke-test.mjs against it (with the compendium on, then off), then dev/play-test.mjs twice (a scripted
 * game: a Storyteller and two players in their own browsers; at the Full tier with the mock AI, then at the Basic tier
 * with no AI at all), stops the server, and exits non-zero if anything failed. Run it
 * before tagging a release:
 *
 *   node dev/release-check.mjs            sync, test, report
 *   node dev/release-check.mjs --no-sync  test what's installed as it is
 *
 * It refuses to run while Foundry is already running (your own game would be disturbed, and Foundry allows one
 * Gamemaster session). Settings, as environment variables:
 *   FOUNDRY_MAIN   Foundry's main.js         (default F:/FoundryVTT/Foundry Virtual Tabletop/resources/app/main.js)
 *   FOUNDRY_DATA   the user data folder      (default %LOCALAPPDATA%/FoundryVTT)
 *   SMOKE_WORLD    the throwaway world id    (default mta-resonance-test; never a world you play in)
 *   SMOKE_PORT     the port for the server   (default 30000)
 *   SMOKE_PASSES   1 to run the smoke test once (default: twice when the compendium is installed: with it on, then off,
 *                  switched in the world's settings between two server starts, because the system must work without it)
 *   PLAYTEST       0 to skip both play tests (default: they run after the smoke passes, with the compendium off: Full
 *                  with the mock AI, then Basic with no AI; each on a fresh server start, both summaries printed at the end)
 * plus the smoke test's own SMOKE_HEADLESS, SMOKE_SLOW and SMOKE_PLAYWRIGHT.
 */
import { spawn, execSync } from "node:child_process";
import { cpSync, existsSync, readdirSync, statSync, readFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import net from "node:net";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MAIN = process.env.FOUNDRY_MAIN || "F:/FoundryVTT/Foundry Virtual Tabletop/resources/app/main.js";
const DATA = process.env.FOUNDRY_DATA || join(process.env.LOCALAPPDATA ?? "", "FoundryVTT");
const WORLD = process.env.SMOKE_WORLD || "mta-resonance-test";
const PORT = Number(process.env.SMOKE_PORT || 30000);
const INSTALL = join(DATA, "Data", "systems", "mta20");
const SYNC = !process.argv.includes("--no-sync");
const say = m => console.log(`[release-check] ${m}`);
const fail = m => { console.error(`[release-check] ${m}`); process.exit(2); };

/** Is something listening on the port already? */
const portBusy = port => new Promise(ok => { const s = net.connect(port, "127.0.0.1"); s.once("connect", () => { s.destroy(); ok(true); }); s.once("error", () => ok(false)); });

/** A Foundry process already running (the app, or a server)? */
function foundryRunning() {
  try {
    if (process.platform === "win32") {
      const out = execSync(`powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.Name -match 'Foundry' -or ($_.Name -eq 'node.exe' -and $_.CommandLine -match 'resources[\\\\/]app[\\\\/]main.js') } | Select-Object -ExpandProperty ProcessId"`, { encoding: "utf8" });
      return out.trim().split(/\s+/).filter(Boolean);
    }
    return execSync("pgrep -f 'resources/app/main.js|foundryvtt' || true", { encoding: "utf8" }).trim().split(/\s+/).filter(Boolean);
  } catch { return []; }
}

/** Copy the system's runtime files from the repo into the local install (dev/ and git files stay out). */
function sync() {
  // Not packs/: those are LevelDB databases; copying single files over a live one could corrupt it.
  const parts = ["module", "templates", "styles", "lang", "assets", "fonts", "vendor", "licenses", "mta20.mjs", "system.json", "LICENSE", "README.md"];
  let n = 0;
  const walk = (rel) => {
    const src = join(REPO, rel), dst = join(INSTALL, rel);
    if (!existsSync(src)) return;
    if (statSync(src).isDirectory()) { for (const f of readdirSync(src)) if (!/^(LOCK|LOG(\.old)?)$/.test(f)) walk(join(rel, f)); return; }
    if (existsSync(dst) && statSync(dst).size === statSync(src).size && readFileSync(dst).equals(readFileSync(src))) return;
    cpSync(src, dst); n++;
  };
  for (const p of parts) walk(p);
  return n;
}

// 1. Nothing else may be running.
const running = foundryRunning();
if (running.length) fail(`Foundry is running (process ${running.join(", ")}). Close it first: this check starts its own server.`);
if (await portBusy(PORT)) fail(`Port ${PORT} is in use. Close whatever uses it, or set SMOKE_PORT.`);
if (!existsSync(MAIN)) fail(`Foundry not found at ${MAIN}; set FOUNDRY_MAIN.`);
if (!existsSync(join(DATA, "Data", "worlds", WORLD))) fail(`The world "${WORLD}" doesn't exist in ${DATA}; set SMOKE_WORLD to a throwaway world.`);

// 2. The rules tests (plain Node, seconds): no point starting Foundry if the maths is wrong.
say("running the rules tests…");
const rules = await new Promise(ok => spawn(process.execPath, ["--test", join(REPO, "dev", "rules-test.mjs")], { stdio: "inherit" }).on("exit", c => ok(c ?? 1)));
if (rules !== 0) fail("the rules tests failed. Don't release.");

// 3. The install matches the repo.
if (SYNC) say(`synced ${sync()} changed file(s) into ${INSTALL}`);

// 4. A private server on the throwaway world, started fresh for each smoke pass.
let server = null, log = "";
const stop = () => { try { server?.kill(); } catch { /* gone */ } };
process.on("exit", stop); process.on("SIGINT", () => { stop(); process.exit(130); });
async function startServer(retry = true) {
  log = "";
  server = spawn(process.execPath, [MAIN, `--dataPath=${DATA}`, `--port=${PORT}`, "--noupnp", `--world=${WORLD}`], { stdio: ["ignore", "pipe", "pipe"] });
  server.stdout.on("data", d => { log += d; }); server.stderr.on("data", d => { log += d; });
  const ok = await new Promise(done => {
    const t = setTimeout(() => done(false), 120000);
    const watch = () => { if (/Server started and listening/.test(log)) { clearTimeout(t); done(true); } else if (server.exitCode !== null) { clearTimeout(t); done(false); } else setTimeout(watch, 300); };
    watch();
  });
  if (!ok) {
    stop();
    // A server that just stopped can hold its data lock a little longer: wait, then try once more.
    if (retry) { say("Foundry didn't start; trying again in 15 seconds…"); await new Promise(r => setTimeout(r, 15000)); return startServer(false); }
    throw new Error(`Foundry didn't start:\n${log.slice(-1500)}`);
  }
  if (/error/i.test(log.split("\n").filter(l => /migrat|system|mta20/i.test(l)).join("\n"))) say("note: the server log mentions errors while loading the system; see below if the test fails.");
}
async function stopServer() {
  if (!server || server.exitCode !== null) return;
  const gone = new Promise(r => server.once("exit", r));
  stop(); await Promise.race([gone, new Promise(r => setTimeout(r, 15000))]);
  for (let i = 0; i < 30 && await portBusy(PORT); i++) await new Promise(r => setTimeout(r, 1000));
  await new Promise(r => setTimeout(r, 5000));   // Foundry lets go of its data lock a moment after it exits
}

/**
 * Switch the compendium module on or off in the throwaway world's saved settings, with the server stopped: Foundry
 * loads a world's compendium packs at launch, so switching it in a running game isn't the same as a world without it.
 * Returns what it was, or null when the world has no module settings to change.
 */
async function setWorldCompendium(on) {
  const { ClassicLevel } = createRequire(import.meta.url)(join(dirname(MAIN), "node_modules", "classic-level"));
  const db = new ClassicLevel(join(DATA, "Data", "worlds", WORLD, "data", "settings"), { valueEncoding: "json" });
  try {
    for await (const [k, doc] of db.iterator()) {
      if (doc?.key !== "core.moduleConfiguration") continue;
      const cfg = JSON.parse(doc.value || "{}");
      const was = !!cfg["mta-compendium"];
      if (was !== on) { cfg["mta-compendium"] = on; await db.put(k, { ...doc, value: JSON.stringify(cfg) }); }
      return was;
    }
    return null;
  } finally { await db.close(); }
}

// 5. The smoke test: with the compendium, then without it (the system must stand on its own with only the core book).
const hasComp = existsSync(join(DATA, "Data", "modules", "mta-compendium"));
const passes = hasComp && process.env.SMOKE_PASSES !== "1" ? [true, false] : [null];
const compWas = passes[0] === null ? null : await setWorldCompendium(true);
if (compWas === null && passes[0] !== null) say("note: the world has no module settings yet; running once, as it is.");
let code = 0, stage = "smoke test";
const playSummaries = [];
try {
  for (const comp of compWas === null ? [null] : passes) {
    if (comp !== null) await setWorldCompendium(comp);
    say(`starting Foundry on port ${PORT} with the world ${WORLD}${comp === null ? "" : `, the compendium ${comp ? "on" : "off"}`}…`);
    await startServer();
    say(`running the smoke test${comp === null ? "" : ` with the compendium ${comp ? "on" : "off"}`}…`);
    const c = await new Promise(ok => {
      const t = spawn(process.execPath, [join(REPO, "dev", "smoke-test.mjs"), `http://localhost:${PORT}`], { stdio: "inherit", env: { ...process.env, AI_ENV_KEYS: "" } });
      t.on("exit", x => ok(x ?? 1));
    });
    await stopServer();
    if (c !== 0) { code = c; say(`the smoke test failed${comp === null ? "" : ` with the compendium ${comp ? "on" : "off"}`}.`); break; }
  }
  // 6. The play test (dev/play-test.mjs): a scripted game with a Storyteller and two players, each in their own
  // browser, checking what each one sees. Without the compendium: the core book alone must be enough. Twice: at the
  // Full tier with the mock AI, then at the Basic tier with no AI at all (each on a fresh server start).
  if (code === 0 && process.env.PLAYTEST !== "0") {
    if (compWas !== null) await setWorldCompendium(false);
    const failedTiers = [];
    for (const [tier, what] of [["full", "Full, mock AI"], ["basic", "Basic, no AI"]]) {
      say(`starting Foundry on port ${PORT} for the play test at ${what}${compWas === null ? "" : ", the compendium off"}…`);
      await startServer();
      say(`running the play test at ${what} (a Storyteller and two players)…`);
      let out = "";
      const c = await new Promise(ok => {
        const t = spawn(process.execPath, [join(REPO, "dev", "play-test.mjs"), "--tier", tier, `http://localhost:${PORT}`], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, AI_ENV_KEYS: "" } });
        t.stdout.on("data", d => { out += d; process.stdout.write(d); }); t.stderr.on("data", d => { out += d; process.stderr.write(d); });
        t.on("exit", x => ok(x ?? 1));
      });
      await stopServer();
      const at = out.lastIndexOf("Play test summary");
      playSummaries.push({ what, code: c, text: at >= 0 ? out.slice(at).trimEnd() : `(no summary: the play test exited ${c})` });
      if (c !== 0) { code = c; failedTiers.push(what); say(`the play test at ${what} failed.`); }
    }
    if (failedTiers.length) stage = `play test (${failedTiers.join("; ")})`;
  }
} catch (err) {
  say(err.message); code = 2;
} finally {
  await stopServer();
  if (compWas !== null) await setWorldCompendium(compWas);   // the world as it was
}

// 7. Done: both play tests' summaries together.
for (const s of playSummaries) console.log(`\n[release-check] play test at ${s.what}: ${s.code === 0 ? "passed" : `FAILED (exit ${s.code})`}\n${s.text}`);
if (code !== 0) { say(`FAILED (${stage} exit ${code}). Don't release.`); if (/error/i.test(log)) console.log(log.split("\n").filter(l => /error/i.test(l)).slice(-10).join("\n")); process.exit(1); }
say("all checks passed. OK to release.");
process.exit(0);
