/**
 * Smoke test: drives a running Foundry world in a browser and runs every main roll path with fixed dice,
 * so a release can't quietly break one. Uses a temporary mage and NPC that it creates and removes; the world's own
 * actors are only read (one token on the active scene is targeted for attacks). Fails on any thrown error, any
 * console error, or any check that doesn't hold.
 *
 *   node dev/smoke-test.mjs [http://localhost:30000] [Gamemaster]
 *
 * The browser is visible so you can watch (SMOKE_HEADLESS=1 to hide it; SMOKE_SLOW=200 slows each step, in ms).
 * Needs Playwright (npm i playwright) and Microsoft Edge or Chromium; set SMOKE_PLAYWRIGHT to a playwright module
 * path if it isn't installed here. Run it against a throwaway world, never one you play in.
 */
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const pw = (() => {
  for (const p of [process.env.SMOKE_PLAYWRIGHT, "playwright", "C:/Users/John/Desktop/TTRPGs/Mage/video-recorder/node_modules/playwright"].filter(Boolean)) {
    try { return require(p); } catch { /* next */ }
  }
  throw new Error("Playwright not found: npm i playwright, or set SMOKE_PLAYWRIGHT.");
})();

const URL = process.argv[2] || "http://localhost:30000";
const USER = process.argv[3] || "Gamemaster";

// A visible browser by default, so you can watch; SMOKE_HEADLESS=1 hides it (headless Edge can crash on Foundry's audio and WebGL).
const headless = process.env.SMOKE_HEADLESS === "1";
const browser = await pw.chromium.launch({ channel: process.env.SMOKE_CHANNEL ?? "msedge", headless,
  args: ["--mute-audio", "--autoplay-policy=no-user-gesture-required", ...(headless ? ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] : ["--window-position=40,40", "--window-size=1600,1000"])], slowMo: headless ? 0 : Number(process.env.SMOKE_SLOW ?? 0) });
const page = await (await browser.newContext({ viewport: { width: 1600, height: 1000 } })).newPage();
const consoleErrors = [];
page.on("console", m => { if (m.type() === "error" && !/favicon|WebSocket|ERR_ABORTED|net::|AudioContext/i.test(m.text())) consoleErrors.push(m.text()); });
page.on("pageerror", e => consoleErrors.push(`pageerror: ${e.message}`));

let failed = 0;
const results = [];
try {
  await page.goto(`${URL}/join`);
  await page.waitForSelector("select[name=userid], select[name=userId]");
  await page.selectOption("select[name=userid], select[name=userId]", { label: USER });
  await page.click("button[name=join]");
  await page.waitForURL(/\/game/);
  await page.waitForFunction(() => window.game?.ready === true, null, { timeout: 120000 });
  await page.waitForTimeout(3000);

  // Install the checks in the page; each runs in its own call, so a crash names the step.
  await page.evaluate(async () => {

    const results = [];
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const R = await import("/systems/mta20/module/dice/rolls.mjs");
    const V = await import("/systems/mta20/module/dice/vehicles.mjs");
    const FDE = foundry.applications.ux.FormDataExtended;
    const lastMsg = () => game.messages.contents.at(-1);
    const text = m => { const d = document.createElement("div"); d.innerHTML = m?.content ?? ""; return d.textContent.replace(/\s+/g, " ").trim(); };
    /** Fixed dice: each die shows the next face of the list (Foundry v14 maps u to ceil((1-u)*10)). */
    const dice = faces => { let i = 0; CONFIG.Dice.randomUniform = () => 1 - (faces[i++ % faces.length] - 0.5) / 10; };
    const realDice = CONFIG.Dice.randomUniform;
    /** The newest open dialog whose title matches; wait for it. */
    const dialog = async re => { for (let i = 0; i < 120; i++) { const d = [...foundry.applications.instances.values()].filter(a => re.test(a.title ?? "") && a.element?.isConnected).pop(); if (d) return d; await sleep(100); } throw new Error(`no dialog ${re}; open: ${[...foundry.applications.instances.values()].map(a => a.title || a.id).join(" | ")}; last notice: ${[...document.querySelectorAll("#notifications li")].map(n => n.textContent).slice(-2).join(" / ")}`); };
    const submit = d => (d.element.querySelector("footer button[data-action=roll], footer button[data-action=ok], footer button.default, footer button") ?? d.element.querySelector("button[type=submit]")).click();
    const set = (d, name, v) => { const el = d.element.querySelector(`[name="${name}"]`); if (!el) throw new Error(`no field ${name}`); if (el.type === "checkbox") el.checked = !!v; else el.value = v; el.dispatchEvent(new Event("change", { bubbles: true })); };
    window.__smokeChecks = [];
    async function check(name, fn) { window.__smokeChecks.push({ name, fn }); }
    async function runOne(name, fn) {
      try { const note = await fn(); results.push({ name, ok: true, note: note ?? "" }); }
      catch (err) { results.push({ name, ok: false, note: String(err?.message ?? err) }); }
      for (const a of [...foundry.applications.instances.values()]) if (/^dialog-|Roll Dice|Cast Magick|Damage|ram or crash/.test(a.id + a.title)) try { await a.close(); } catch { /* gone */ }
    }
    const must = (cond, msg) => { if (!cond) throw new Error(msg); };


    // Leftovers from an earlier run that crashed.
    const old = game.actors.filter(a => /^Smoke Test /.test(a.name)).map(a => a.id);
    if (old.length) await Actor.implementation.deleteDocuments(old);
    const oldToks = canvas.scene?.tokens.filter(t => /^Smoke Test /.test(t.name)).map(t => t.id) ?? [];
    if (oldToks.length) await canvas.scene.deleteEmbeddedDocuments("Token", oldToks);
    await canvas.scene?.unsetFlag("mta20", "chase");
    // A temporary mage and an NPC to work on.
    const [mage, npc] = await Actor.implementation.createDocuments([
      { name: "Smoke Test Mage", type: "mage", system: { arete: 3, spheres: { forces: { value: 3 }, correspondence: { value: 2 }, time: { value: 2 }, mind: { value: 2 } }, abilities: { drive: { value: 2 }, firearms: { value: 2 }, brawl: { value: 2 }, athletics: { value: 2 } } } },
      { name: "Smoke Test NPC", type: "mortal" }]);
    const [gun, knife, car] = await mage.createEmbeddedDocuments("Item", [
      { name: "Smoke pistol", type: "weapon", system: { kind: "ranged", ability: "firearms", difficulty: 6, damage: { base: 4, strength: false, type: "lethal" }, range: 20, rate: 3, clip: 17, ammo: 17 } },
      { name: "Smoke knife", type: "weapon", system: { kind: "melee", ability: "melee", difficulty: 4, damage: { base: 1, strength: true, type: "lethal" } } },
      { name: "Smoke sedan", type: "vehicle", system: V.fromChart("Midsize sedan") }]);
    const startMsgs = game.messages.size;
      await check("Trait roll (Dexterity + Athletics)", async () => {
        dice([8, 8, 3, 3, 3]); const p = R.rollTrait(mage, { first: "attribute.dexterity", second: "ability.athletics", direct: true });
        const d = await dialog(/Roll Dice/); submit(d); await p; await sleep(300);
        must(lastMsg().flags.mta20?.successes === 2, `successes ${lastMsg().flags.mta20?.successes}`); return text(lastMsg()).slice(0, 80);
      });
      await check("Melee attack + damage button", async () => {
        dice([9, 9, 9, 2, 2]); const p = R.rollAttack(mage, knife); const d = await dialog(/Smoke knife/); submit(d); await p; await sleep(300);
        const m = lastMsg(); must(m.flags.mta20?.successes >= 1, "no hit"); must(/Roll Damage/.test(m.content), "no damage button"); return text(m).slice(0, 80);
      });
      await check("Ranged attack: cover, position, range shift", async () => {
        dice([8, 8, 8, 8]); const p = R.rollAttack(mage, gun); const d = await dialog(/Smoke pistol/);
        set(d, "coverId", "wall"); set(d, "shooterId", "moving"); set(d, "range", "short"); submit(d); await p; await sleep(300);
        must(lastMsg().flags.mta20?.diff === 7, `difficulty ${lastMsg().flags.mta20?.diff} (want 6 + 2 wall + 1 moving − 2 point blank = 7)`); return "difficulty 7";
      });
      await check("Cast Magick: successes needed from the charts", async () => {
        dice([9, 9, 9, 9]); const p = R.castMagick(mage); const d = await dialog(/Cast Magick/);
        set(d, "sphere.forces", 2); set(d, "sphere.correspondence", 2); set(d, "need.feat", 3); set(d, "need.corr", 4);
        const need = d.element.querySelector("[data-preview=needN]").textContent; must(/^4/.test(need), `needs ${need}`);
        submit(d); await p; await sleep(400); const t = text(lastMsg()); must(/Needed 4/.test(t), "no Needed line"); must(/Correspondence reaches/.test(t), "no reach line"); return `needed ${need}`;
      });
      await check("Damage roll and soak", async () => {
        dice([8, 8, 8, 1]); const p = R.rollDamage({ actor: mage, pool: 4, type: "bashing", label: "Smoke", targets: [npc.uuid], direct: true }); await p; await sleep(300);
        must(lastMsg().flags.mta20?.successes === 3, `successes ${lastMsg().flags.mta20?.successes}`);
        // Soaking opens its own window (the soak pool, adjustable); press Soak.
        dice([2, 2]); const ps = R.soakAndApply(npc, 3, "bashing", { soak: true, source: "Smoke" });
        const sd = await dialog(/Soak/); submit(sd); await ps; await sleep(400);
        const dmg = JSON.stringify(npc.system.health ?? {}); must(/[1-9]/.test(dmg), "no damage recorded"); return "3 bashing, soak rolled, applied";
      });
      await check("Vehicle: drive capped by Maneuverability, speed penalty", async () => {
        await car.update({ "system.speed": 100 }); dice([8]);
        const p = V.driveVehicle(mage, car, { direct: true }); const d = await dialog(/Roll Dice/); set(d, "dice", 6); submit(d); await p; await sleep(300);
        const f = lastMsg().flags.mta20; must(f.diff === 9, `difficulty ${f.diff}`); must(/5 dice/.test(text(lastMsg())), "pool not capped at 5"); return "5 dice at 9";
      });
      await check("Vehicle: ram, damage to it", async () => {
        dice([7, 7, 7, 7, 7, 3, 3, 3, 3]); const p = V.ramWith(mage, car); const d = await dialog(/ram or crash/); set(d, "mph", 50); submit(d);
        const dd = await dialog(/Damage/); submit(dd); await p; await sleep(400);
        must(/Those inside/.test(text(lastMsg())), "no passenger line");
        await V.hitVehicle(car, 6); await sleep(200); must(car.system.structure.value === 1, `structure ${car.system.structure.value}`); return "9 dice; Structure 4 → 1";
      });
      await check("Chase: start (stock legs), roll, settle", async () => {
        const C = await import("/systems/mta20/module/apps/chase.mjs");
        await canvas.scene.unsetFlag("mta20", "chase");
        const app = C.openChase(); await sleep(800);
        const tok = (await canvas.scene.createEmbeddedDocuments("Token", [await mage.getTokenDocument({ x: 0, y: 0 }), await npc.getTokenDocument({ x: 100, y: 0 })]));
        await sleep(500); canvas.tokens.releaseAll(); for (const t of tok) t.object?.control({ releaseOthers: false });
        const ca = C.ChaseApp.instance; await ca.render(); await sleep(500);
        const form = ca.element.querySelector("form[data-setup]"); must(form, "no setup form");
        const sides = [...form.querySelectorAll("select[name$='.side']")]; must(sides.length >= 2, `${sides.length} participants`);
        sides[0].value = "quarry"; sides[1].value = "pursuer";
        ca.element.querySelector("[data-action=plan]").click(); for (let i = 0; i < 30 && !canvas.scene.getFlag("mta20", "chase"); i++) await sleep(200);
        const st = canvas.scene.getFlag("mta20", "chase"); must(st?.legs?.length >= 2, "no legs");
        dice([9, 9, 9]); await ca.render(); await sleep(300);
        ca.element.querySelector("[data-action=rollOne]").click(); const d = await dialog(/Roll Dice/); submit(d); await sleep(1200);
        const st2 = canvas.scene.getFlag("mta20", "chase"); must(Object.keys(st2.rolls).length === 1, "roll not recorded");
        await ca.render(); await sleep(200);
        ca.element.querySelector("[data-action=resolve]").click(); const cf = await dialog(/Settle/); cf.element.querySelector("footer button[data-action=yes]")?.click(); await sleep(1200);
        const st3 = canvas.scene.getFlag("mta20", "chase"); must(st3.leg === 1 || st3.done, `leg ${st3.leg}`);
        await canvas.scene.unsetFlag("mta20", "chase"); await ca.close(); await canvas.scene.deleteEmbeddedDocuments("Token", tok.map(t => t.id));
        return `lead ${st3.lead}`;
      });
      await check("Windows open: hub, PDF library, optional rules, AI settings", async () => {
        const opened = [];
        for (const k of ["stHubMenu", "pdfLibraryMenu", "optionalRulesMenu", "aiMenu"]) {
          const app = new (game.settings.menus.get(`mta20.${k}`).type)(); await app.render({ force: true }); await sleep(1500);
          must(app.element?.isConnected && app.element.textContent.length > 40, `${k} empty`); opened.push(k); await app.close();
        }
        return opened.join(", ");
      });
      await check("Sheets render: every item type and the actors", async () => {
        const types = Object.keys(CONFIG.Item.dataModels);
        const made = await mage.createEmbeddedDocuments("Item", types.map(t => ({ name: `Smoke ${t}`, type: t })));
        for (const it of made) { await it.sheet.render({ force: true }); await sleep(250); must(it.sheet.element?.isConnected, `${it.type} sheet`); await it.sheet.close(); }
        for (const a of [mage, npc]) { await a.sheet.render({ force: true }); await sleep(800); must(a.sheet.element?.isConnected, `${a.type} sheet`); await a.sheet.close(); }
        return `${types.length} item types`;
      });

    window.__smokeRun = async idx => { const c = window.__smokeChecks[idx]; await runOne(c.name, c.fn); return results.at(-1); };
    window.__smokeCleanup = async () => {
      CONFIG.Dice.randomUniform = realDice;
      await Actor.implementation.deleteDocuments([mage.id, npc.id]);
      const ids = game.messages.contents.slice(startMsgs).map(m => m.id);
      if (ids.length) await ChatMessage.implementation.deleteDocuments(ids);
    };
    window.__smokeCount = window.__smokeChecks.length;
  });
  const count = await page.evaluate(() => window.__smokeCount);
  for (let i = 0; i < count; i++) {
    const name = await page.evaluate(n => window.__smokeChecks[n].name, i);
    process.stdout.write(`…    ${name}\r`);
    // A check that hangs (a window waiting for a click) fails after 60 seconds instead of stalling the run.
    try { const r = await Promise.race([page.evaluate(n => window.__smokeRun(n), i), new Promise((_, no) => setTimeout(() => no(new Error("timed out after 60 s")), 60000))]); results.push(r); console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.note ? `  (${r.note})` : ""}`); }
    catch (err) { results.push({ name, ok: false, note: err.message }); console.log(`FAIL  ${name}  (${err.message})`); if (/crashed|closed/i.test(err.message)) break; }
  }
  await page.evaluate(() => window.__smokeCleanup()).catch(err => results.push({ name: "cleanup", ok: false, note: err.message }));
} catch (err) {
  results.push({ name: "harness", ok: false, note: err.message });
} finally {
  await browser.close();
}
for (const r of results) if (!r.ok) failed++;
for (const r of results.filter(r => ["harness", "cleanup"].includes(r.name))) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}  (${r.note})`);
if (consoleErrors.length) { console.log(`\nConsole errors (${consoleErrors.length}):`); for (const e of [...new Set(consoleErrors)].slice(0, 20)) console.log(`  ${e.slice(0, 300)}`); }
console.log(`\n${results.length - failed} passed, ${failed} failed, ${consoleErrors.length} console errors`);
process.exit(failed || consoleErrors.length ? 1 : 0);
