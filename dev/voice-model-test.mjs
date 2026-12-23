/**
 * The real voice-learning model, end to end (not part of the release check: it downloads ~100 MB the first time).
 *   node dev/voice-model-test.mjs <folder of .wav clips> [http://localhost:30000]
 * Clips are named <Speaker><n>.wav (e.g. David1.wav, David2.wav, Zira1.wav, Zira2.wav): at least two speakers with two
 * clips each. With Foundry running a world, it logs in as Gamemaster in a browser profile kept in the OS temp folder
 * (so the model is downloaded once), loads the model through the system, makes a voiceprint of each clip, and checks
 * that clips by the same speaker are more alike than clips by different speakers, then that the learning recognises
 * a speaker's second clip after learning from the first.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";

const DIR = process.argv[2];
const URL = process.argv[3] || "http://localhost:30000";
if (!DIR) { console.error("usage: node dev/voice-model-test.mjs <folder of .wav clips> [url]"); process.exit(2); }
const require = createRequire(import.meta.url);
const pw = (() => {
  for (const p of [process.env.SMOKE_PLAYWRIGHT, "playwright", "C:/Users/John/Desktop/TTRPGs/Mage/video-recorder/node_modules/playwright"].filter(Boolean)) {
    try { return require(p); } catch { /* next */ }
  }
  throw new Error("Playwright not found: npm i playwright, or set SMOKE_PLAYWRIGHT.");
})();

const clips = readdirSync(DIR).filter(f => /\.wav$/i.test(f)).map(f => ({ name: f.replace(/\.wav$/i, ""), speaker: f.replace(/\d*\.wav$/i, ""), b64: readFileSync(join(DIR, f)).toString("base64") }));
const ctx = await pw.chromium.launchPersistentContext(join(tmpdir(), "mta20-voice-model-profile"), { channel: "msedge", headless: false, args: ["--mute-audio"], viewport: { width: 1400, height: 900 } });
const page = ctx.pages()[0] ?? await ctx.newPage();
page.on("pageerror", e => console.log("[pageerror]", e.message));
page.on("console", m => { if (/^model /.test(m.text()) || m.type() === "error") console.log(`[browser] ${m.text().slice(0, 200)}`); });
let code = 0;
try {
  await page.goto(`${URL}/join`);
  if (!/\/game/.test(page.url())) {
    await page.waitForSelector("select[name=userid], select[name=userId]");
    await page.selectOption("select[name=userid], select[name=userId]", { label: "Gamemaster" });
    await page.click("button[name=join]");
  }
  await page.waitForURL(/\/game/);
  await page.waitForFunction(() => window.game?.ready === true, null, { timeout: 120000 });
  const r = await page.evaluate(async clips => {
    const L = await import("/systems/mta20/module/apps/voice-learn.mjs");
    const wasOn = game.settings.get("mta20", "voiceLearn"), wasPrints = game.settings.get("mta20", "voicePrints");
    const out = { load: null, prints: {}, errors: [] };
    try {
      await game.settings.set("mta20", "voiceLearn", true);
      const t0 = performance.now();
      let last = -1;
      await L.loadModel((pct, file) => { if (pct >= last + 25 || pct === 100) { last = pct; console.log(`model ${pct}% ${file ?? ""}`); } });
      out.load = Math.round(performance.now() - t0);
      for (const c of clips) {
        const blob = new Blob([Uint8Array.from(atob(c.b64), ch => ch.charCodeAt(0))], { type: "audio/wav" });
        const t = performance.now();
        const p = await L.voiceprint(blob, 5);
        if (!p) { out.errors.push(`no voiceprint for ${c.name}`); continue; }
        out.prints[c.name] = { speaker: c.speaker, p, ms: Math.round(performance.now() - t) };
      }
      const cos = (a, b) => { let s = 0, na = 0, nb = 0; for (let i = 0; i < a.length; i++) { s += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; } return s / Math.sqrt(na * nb); };
      const names = Object.keys(out.prints);
      out.pairs = [];
      for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
        const a = out.prints[names[i]], b = out.prints[names[j]];
        out.pairs.push({ a: names[i], b: names[j], same: a.speaker === b.speaker, sim: Math.round(1000 * cos(a.p, b.p)) / 1000 });
      }
      // Learning: learn each speaker's first clip (as stand-in characters: the first two actors), then recognise the rest.
      await L.forgetVoices();
      const speakers = [...new Set(Object.values(out.prints).map(x => x.speaker))];
      const actors = game.actors.contents.slice(0, speakers.length);
      if (actors.length === speakers.length) {
        const as = Object.fromEntries(speakers.map((s, i) => [s, actors[i]]));
        // Three lines each to pass the minimum: the first clip, three times (with the real model, the same clip is the same print).
        for (const [n, x] of Object.entries(out.prints)) if (/1$/.test(n)) for (let k = 0; k < L.MIN_LINES; k++) await L.learn(as[x.speaker], x.p);
        out.recognised = Object.entries(out.prints).filter(([n]) => !/1$/.test(n)).map(([n, x]) => {
          const g = L.recognise(x.p);
          return { clip: n, expected: as[x.speaker].name, got: g?.name ?? null, score: g ? Math.round(100 * g.score) : null, sure: !!g?.sure };
        });
      }
      for (const v of Object.values(out.prints)) delete v.p;
    } catch (err) { out.errors.push(String(err?.stack ?? err).slice(0, 600)); }
    finally { await game.settings.set("mta20", "voicePrints", wasPrints); await game.settings.set("mta20", "voiceLearn", wasOn); }
    return out;
  }, clips);
  console.log(JSON.stringify(r, null, 1));
  const same = r.pairs?.filter(p => p.same).map(p => p.sim) ?? [], diff = r.pairs?.filter(p => !p.same).map(p => p.sim) ?? [];
  const ok = !r.errors.length && same.length && diff.length && Math.min(...same) > Math.max(...diff) && (r.recognised ?? []).every(x => x.got === x.expected);
  console.log(ok ? `OK: same speaker ${Math.min(...same)}–${Math.max(...same)}, different ${Math.min(...diff)}–${Math.max(...diff)}` : "FAILED");
  code = ok ? 0 : 1;
} catch (err) { console.error(err); code = 2; }
finally { await ctx.close(); }
process.exit(code);
