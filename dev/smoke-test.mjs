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
  for (const p of [process.env.SMOKE_PLAYWRIGHT, "playwright"].filter(Boolean)) {
    try { return require(p); } catch { /* next */ }
  }
  throw new Error("Playwright not found: npm i playwright, or set SMOKE_PLAYWRIGHT.");
})();

const URL = process.argv[2] || "http://localhost:30000";
// The AI features run against dev/mock_ai.mjs (fixed answers, no cost); SMOKE_MOCK=0 skips them. With SMOKE_MOCK=0 and
// AI_ENV_KEYS=1, the test browser's AI settings are filled from the key environment variables (dev/env-keys.mjs; never
// printed). A mock run never uses them.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
const MOCK = process.env.SMOKE_MOCK !== "0";
const MOCK_PORT = Number(process.env.MOCK_PORT || 30111);
const mock = MOCK ? spawn(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), "mock_ai.mjs"), join(tmpdir(), "mta20-mock-ai-log.jsonl")], { env: { ...process.env, MOCK_PORT: String(MOCK_PORT) }, stdio: "ignore" }) : null;
process.on("exit", () => { try { mock?.kill(); } catch { /* gone */ } });
await new Promise(r => setTimeout(r, MOCK ? 800 : 0));
const USER = process.argv[3] || "Gamemaster";

// A visible browser by default, so you can watch; SMOKE_HEADLESS=1 hides it (headless Edge can crash on Foundry's audio and WebGL).
const headless = process.env.SMOKE_HEADLESS === "1";
// SMOKE_CDP=http://localhost:9333 drives a browser that's already open and logged in as the Storyteller (for filming
// the test); its AI settings are put back afterwards.
const CDP = process.env.SMOKE_CDP;
let smokeWorld = null;
const browser = CDP ? await pw.chromium.connectOverCDP(CDP) : await pw.chromium.launch({ channel: process.env.SMOKE_CHANNEL ?? "msedge", headless,
  // A fake microphone (a tone), allowed without asking: push-to-talk records from it.
  args: ["--mute-audio", "--autoplay-policy=no-user-gesture-required", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", ...(headless ? ["--use-gl=swiftshader", "--enable-unsafe-swiftshader"] : ["--window-position=40,40", "--window-size=1600,1000"])], slowMo: headless ? 0 : Number(process.env.SMOKE_SLOW ?? 0) });
const page = CDP ? browser.contexts()[0].pages().find(p => /\/game/.test(p.url())) ?? browser.contexts()[0].pages()[0]
  : await (await browser.newContext({ viewport: { width: 1600, height: 1000 } })).newPage();
const AI_KEYS = ["aiProvider", "aiApiKey", "aiBaseUrl", "aiModel"];
const consoleErrors = [];
page.on("console", m => { if (m.type() === "error" && !/favicon|WebSocket|ERR_ABORTED|net::|AudioContext/i.test(m.text())) consoleErrors.push(`${m.text()}${m.location()?.url ? ` (${m.location().url})` : ""}`); });
// Where it came from (the first frames), and which check was running.
page.on("pageerror", async e => consoleErrors.push(`pageerror: ${e.message} [${await page.evaluate(() => window.__smokeCheck ?? "").catch(() => "")}] ${String(e.stack ?? "").split("\n").slice(1, 4).map(l => l.trim().replace(/^at /, "")).join(" < ")}`));

let failed = 0;
const results = [];
try {
  if (!/\/game/.test(page.url())) {
    await page.goto(`${URL}/join`);
    await page.waitForSelector("select[name=userid], select[name=userId]");
    await page.selectOption("select[name=userid], select[name=userId]", { label: USER });
    await page.click("button[name=join]");
  }
  await page.waitForURL(/\/game/);
  // This browser's own AI settings, kept in the page (never printed) and put back at the end.
  if (CDP) await page.evaluate(keys => { window.__smokeAiWas = Object.fromEntries(keys.map(k => [k, game.settings.get("mta20", k)])); }, AI_KEYS);
  await page.waitForFunction(() => window.game?.ready === true, null, { timeout: 120000 });
  await page.waitForTimeout(3000);
  // dev/release-check.mjs runs this once with the compendium module on and once with it off.
  console.log(`Compendium (mta-compendium): ${await page.evaluate(() => game.modules.get("mta-compendium")?.active ? "on" : "off")} for this run`);
  // Real keys from the environment, only when asked for and never with the mock (names only are printed).
  if (!MOCK && process.env.AI_ENV_KEYS === "1") {
    const EK = await import("./env-keys.mjs");
    const keys = EK.envKeys();
    if (!Object.keys(keys).length) { console.error(`AI_ENV_KEYS=1 but no key is set: set one of ${Object.values(EK.KEY_VARS).join(", ")}.`); process.exit(2); }
    const got = await EK.applyKeys(page, keys);
    console.log(`AI keys from the environment: ${got.companies.join(", ")} (text: ${got.text || "none"}, pictures: ${got.images || "none"})`);
  }
  // A key press counts as the user's first gesture: Foundry holds sound until there is one.
  await page.keyboard.press("Shift"); await page.waitForTimeout(300);

  // Install the checks in the page; each runs in its own call, so a crash names the step.
  // Film kits made by the checks go under a temporary root, removed at the end (nothing test-made stays in mta20-films).
  smokeWorld = await page.evaluate(() => { CONFIG.MTA20 = { ...(CONFIG.MTA20 ?? {}), filmRoot: `worlds/${game.world.id}/mta20-films-smoke` }; return game.world.id; });
  await page.evaluate(async ({ MOCK, MOCK_PORT }) => {
    window.MOCK = MOCK;
    // This test browser's own AI settings (client settings, in its fresh profile) point at the mock.
    if (MOCK) for (const [k, v] of Object.entries({ aiProvider: "anthropic", aiApiKey: "mock-key", aiBaseUrl: `http://localhost:${MOCK_PORT}`, aiModel: "claude-opus-5-5" })) await game.settings.set("mta20", k, v);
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
    /** Start an action that opens a window; a failure before the window shows up is reported by dialog(). */
    let started = null;
    const go = p => { started = { err: null }; const st = started; p?.catch?.(e => { st.err = e; }); return p; };
    const dialog = async re => { for (let i = 0; i < 120; i++) { if (started?.err) throw new Error(`failed before its window: ${started.err?.message ?? started.err}${started.err?.stack ? ` [at ${String(started.err.stack).split("\n").slice(1, 4).map(l => l.trim().replace(/^at /, "").replace(/https?:\/\/[^/]+/, "")).join(" < ")}]` : ""}`); const d = [...foundry.applications.instances.values()].filter(a => re.test(a.title ?? "") && a.element?.isConnected).pop(); if (d) return d; await sleep(100); } throw new Error(`no dialog ${re}; open: ${[...foundry.applications.instances.values()].map(a => a.title || a.id).join(" | ")}; last notice: ${[...document.querySelectorAll("#notifications li")].map(n => n.textContent).slice(-2).join(" / ")}`); };
    const submit = d => (d.element.querySelector("footer button[data-action=roll], footer button[data-action=ok], footer button.default, footer button") ?? d.element.querySelector("button[type=submit]")).click();
    const set = (d, name, v) => { const el = d.element.querySelector(`[name="${name}"]`); if (!el) throw new Error(`no field ${name}`); if (el.type === "checkbox") el.checked = !!v; else el.value = v; el.dispatchEvent(new Event("change", { bubbles: true })); };
    window.__smokeChecks = [];
    async function check(name, fn) { window.__smokeChecks.push({ name, fn }); }
    async function runOne(name, fn) {
      try { const note = await fn(); results.push({ name, ok: true, note: note ?? "" }); }
      // A code error (not a failed expectation) carries where it happened, so a rare one can be traced.
      catch (err) { const where = err instanceof TypeError || err instanceof ReferenceError ? ` [at ${String(err.stack ?? "").split("\n").slice(1, 4).map(l => l.trim().replace(/^at /, "").replace(/https?:\/\/[^/]+/, "")).join(" < ")}]` : ""; results.push({ name, ok: false, note: String(err?.message ?? err) + where }); }
      for (const a of [...foundry.applications.instances.values()]) if (/^dialog-|Roll Dice|Cast Magick|Damage|ram or crash/.test(a.id + a.title)) try { await a.close(); } catch { /* gone */ }
    }
    const must = (cond, msg) => { if (!cond) throw new Error(msg); };
    /** Put actors' tokens on the scene and wait until each is drawn on the map (so it can be selected or targeted). */
    const place = async (...specs) => {
      const docs = await canvas.scene.createEmbeddedDocuments("Token", await Promise.all(specs.map(([a, x, y]) => a.getTokenDocument({ x, y }))));
      for (let i = 0; i < 50 && !docs.every(d => d.object?.visible !== undefined && canvas.tokens.get(d.id)); i++) await sleep(100);
      await sleep(200); return docs;
    };
    const select = docs => { canvas.tokens.releaseAll(); for (const d of docs) canvas.tokens.get(d.id)?.control({ releaseOthers: false }); };


    // Leftovers from an earlier run that crashed.
    const old = game.actors.filter(a => /^Smoke Test /.test(a.name)).map(a => a.id);
    if (old.length) await Actor.implementation.deleteDocuments(old);
    const oldToks = canvas.scene?.tokens.filter(t => /^Smoke Test /.test(t.name)).map(t => t.id) ?? [];
    if (oldToks.length) await canvas.scene.deleteEmbeddedDocuments("Token", oldToks);
    await canvas.scene?.unsetFlag("mta20", "chase");
    const oldCues = game.items.filter(i => /^Smoke Test /.test(i.name)).map(i => i.id);
    if (oldCues.length) await Item.implementation.deleteDocuments(oldCues);
    /** Remove the cue folders a check made, if it left them empty. */
    const tidyFolders = async had => { for (const f of game.folders.filter(f => f.type === "Item" && ["Cues", "Scene narration"].includes(f.name) && !had.includes(f.id) && !f.contents.length)) await f.delete(); };
    // A temporary mage and an NPC to work on.
    // Found by name afterwards: createDocuments doesn't promise to return them in the order asked.
    const created = await Actor.implementation.createDocuments([
      { name: "Smoke Test Mage", type: "mage", system: { arete: 3, spheres: { forces: { value: 3 }, correspondence: { value: 2 }, time: { value: 2 }, mind: { value: 2 } }, abilities: { drive: { value: 2 }, firearms: { value: 2 }, brawl: { value: 2 }, athletics: { value: 2 } } } },
      { name: "Smoke Test NPC", type: "mortal" }]);
    const mage = created.find(a => a.name === "Smoke Test Mage"), npc = created.find(a => a.name === "Smoke Test NPC");
    const made = await mage.createEmbeddedDocuments("Item", [
      { name: "Smoke pistol", type: "weapon", system: { kind: "ranged", ability: "firearms", difficulty: 6, damage: { base: 4, strength: false, type: "lethal" }, range: 20, rate: 3, clip: 17, ammo: 17 } },
      { name: "Smoke knife", type: "weapon", system: { kind: "melee", ability: "melee", difficulty: 4, damage: { base: 1, strength: true, type: "lethal" } } },
      { name: "Smoke sedan", type: "vehicle", system: V.fromChart("Midsize sedan") }]);
    // Look each up by name: the created documents don't always come back in the order given.
    const [gun, knife, car] = ["Smoke pistol", "Smoke knife", "Smoke sedan"].map(n => made.find(i => i.name === n));
    const startMsgs = game.messages.size;
    const runStart = Date.now();
      await check("Trait roll (Dexterity + Athletics)", async () => {
        // Every die shows 8 (other code may draw random numbers in between, so no sequences).
        dice([8]); const p = go(R.rollTrait(mage, { first: "attribute.dexterity", second: "ability.athletics", direct: true }));
        const d = await dialog(/Roll Dice/); submit(d); await p; await sleep(300);
        const f = lastMsg().flags.mta20; must(f?.successes === 3, `successes ${f?.successes} (3 dice of 8 at difficulty 6)`); return text(lastMsg()).slice(0, 80);
      });
      await check("Melee attack + damage button", async () => {
        dice([9]); const p = go(R.rollAttack(mage, knife)); const d = await dialog(/Smoke knife/); submit(d); await p; await sleep(300);
        const m = lastMsg(); must(m.flags.mta20?.successes >= 1, "no hit"); must(/Roll Damage/.test(m.content), "no damage button"); return text(m).slice(0, 80);
      });
      await check("Ranged attack: cover, position, range shift", async () => {
        dice([8]); const p = go(R.rollAttack(mage, gun)); const d = await dialog(/Smoke pistol/);
        set(d, "coverId", "wall"); set(d, "shooterId", "moving"); set(d, "range", "short"); submit(d); await p; await sleep(300);
        must(lastMsg().flags.mta20?.diff === 7, `difficulty ${lastMsg().flags.mta20?.diff} (want 6 + 2 wall + 1 moving − 2 point blank = 7): ${text(lastMsg()).slice(0, 500)}; scene mods ${JSON.stringify(canvas.scene?.getFlag("mta20", "stMods") ?? null)}`); return "difficulty 7";
      });
      await check("Cast Magick: successes needed from the charts", async () => {
        dice([9]); const p = go(R.castMagick(mage)); const d = await dialog(/Cast Magick/);
        set(d, "sphere.forces", 2); set(d, "sphere.correspondence", 2); set(d, "need.feat", 3); set(d, "need.corr", 4);
        const need = d.element.querySelector("[data-preview=needN]").textContent; must(/^4/.test(need), `needs ${need}`);
        submit(d); await p; await sleep(400); const t = text(lastMsg()); must(/Needed 4/.test(t), "no Needed line"); must(/Correspondence reaches/.test(t), "no reach line"); return `needed ${need}`;
      });
      await check("Damage roll and soak", async () => {
        dice([8]); const p = R.rollDamage({ actor: mage, pool: 4, type: "bashing", label: "Smoke", targets: [npc.uuid], direct: true }); await p; await sleep(300);
        must(lastMsg().flags.mta20?.successes === 4, `successes ${lastMsg().flags.mta20?.successes} (4 dice of 8)`);
        // Soaking opens its own window (the soak pool, adjustable); press Soak.
        dice([2, 2]); const ps = go(R.soakAndApply(npc, 3, "bashing", { soak: true, source: "Smoke" }));
        const sd = await dialog(/Soak/); submit(sd); await ps; await sleep(400);
        const dmg = JSON.stringify(npc.system.health ?? {}); must(/[1-9]/.test(dmg), "no damage recorded"); return "3 bashing, soak rolled, applied";
      });
      await check("Combat sounds: an attack plays its kind, a weapon's On a hit leaves its status; the window lists the six attack sounds", async () => {
        const CS = await import("/systems/mta20/module/apps/combat-sound.mjs");
        globalThis.__mtaLastCombatSound = null;
        dice([9]); const p = go(R.rollAttack(mage, gun)); const d = await dialog(/Smoke pistol/); submit(d); await p; await sleep(400);
        must(globalThis.__mtaLastCombatSound?.slot === "gunfire", `attack sound ${JSON.stringify(globalThis.__mtaLastCombatSound)}`);
        dice([2]); const p2 = go(R.rollAttack(mage, knife)); const d2 = await dialog(/Smoke knife/); submit(d2); await p2; await sleep(900);
        must(globalThis.__mtaLastCombatSound?.slot === "blade", `a missed blade still sounds once: ${JSON.stringify(globalThis.__mtaLastCombatSound)}`);
        await R.soakAndApply(npc, 1, "bashing", { soak: false, source: "Smoke dart", onHit: "sedated" }); await sleep(400);
        must(npc.statuses?.has("sedated"), "the dart didn't leave Sedated");
        await npc.toggleStatusEffect("sedated", { active: false });
        const app = new (game.settings.menus.get("mta20.combatSoundMenu").type)(); await app.render({ force: true }); await sleep(800);
        must(app.element?.querySelectorAll("[data-action=preview][data-k]").length === 6, "the window doesn't list the 6 attack sounds");
        app.element.querySelector("[data-action=preview][data-k=blunt]").click(); await sleep(200); must(globalThis.__mtaLastCombatSound?.slot === "blunt", "preview didn't play"); await app.close();
        must(CS.attackSlot({ kind: "ranged", base: 7 }) === "heavy", "heavy weapon slot");
        return "gunfire, blade, Sedated, window";
      });
      await check("Defence: a dodge that cancels every success leaves no hit and no damage button; one that doesn't still offers damage", async () => {
        const C = await import("/systems/mta20/module/dice/combat.mjs");
        // A fresh, unhurt defender (the shared NPC carries earlier checks' wounds), Dexterity 4 + Athletics 3.
        const [dg] = await Actor.implementation.createDocuments([{ name: "Smoke Test Dodger", type: "mortal" }]);
        try {
          await dg.update({ "system.attributes.dexterity.value": 4, "system.abilities.athletics.value": 3 });
          const tryDodge = async (attackHits, faces) => {
            await dg.update({ "flags.mta20.defence": { reserved: [{ type: "dodge", dice: 3 }], desperate: 0 }, "flags.mta20.defended": [] });
            dice(faces); const p = go(C.onDefend({ target: dg.uuid, attack: `smoke${attackHits}${faces.join("")}`, successes: String(attackHits), label: "Smoke pistol", kind: "attack", type: "dodge", weapon: gun.uuid, wkind: "ranged" }, mage));
            const d = await dialog(/Roll Dice/); submit(d); await p; await sleep(500);
            const m = game.messages.contents.filter(x => x.flags?.mta20?.kind === "defence").at(-1);
            return m;
          };
          const all = await tryDodge(1, [9]);
          must(all?.flags.mta20.defence.left === 0, `the dodge left ${all?.flags.mta20.defence.left} (want 0): ${text(all).slice(0, 120)}`);
          must(!/Still a hit/.test(text(all)) && !all.content.includes('data-mta-action="damage"'), "a fully dodged attack still says it hit or offers damage");
          const some = await tryDodge(3, [9, 2, 2]);
          must(some?.flags.mta20.defence.left === 2, `the dodge left ${some?.flags.mta20.defence.left} (want 2)`);
          must(/Still a hit/.test(text(some)) && some.content.includes('data-mta-action="damage"'), "a partly dodged attack offers no damage");
          return "avoided: no damage; 3 - 1 = 2 left: damage offered";
        } finally { await sleep(600); await dg.delete(); }
      });
      await check("Status resistance: a dart's sedative offers a Stamina roll (a success shrugs it off, a failure sedates); equipment used on a target offers the same", async () => {
        const SR = await import("/systems/mta20/module/dice/status-resist.mjs");
        const [vic] = await Actor.implementation.createDocuments([{ name: "Smoke Test Victim", type: "mortal" }]);
        try {
          await vic.update({ "system.attributes.stamina.value": 3 });
          const offerCard = () => game.messages.contents.filter(m => m.flags?.mta20?.kind === "statusResist").at(-1);
          const resist = async faces => {
            const m = offerCard(); must(m, "no resistance card");
            const b = Object.fromEntries(Object.entries(new DOMParser().parseFromString(m.content, "text/html").querySelector('[data-mta-action="resistStatus"]').dataset).filter(([k]) => k !== "mtaAction"));
            dice(faces); const p = go(SR.resistStatus(b, m)); const d = await dialog(/Roll Dice|Resist/); submit(d); await p; await sleep(500);
          };
          await R.soakAndApply(vic, 1, "bashing", { soak: false, source: "Smoke dart", onHit: "sedated|attribute.stamina|7" }); await sleep(400);
          must(!vic.statuses.has("sedated"), "sedated before the victim could resist");
          await resist([9]); must(!vic.statuses.has("sedated"), "a success didn't shrug it off");
          await R.soakAndApply(vic, 1, "bashing", { soak: false, source: "Smoke dart", onHit: "sedated|attribute.stamina|7" }); await sleep(400);
          await resist([2]); must(vic.statuses.has("sedated"), "a failure didn't sedate");
          await vic.toggleStatusEffect("sedated", { active: false });
          const [vial] = await mage.createEmbeddedDocuments("Item", [{ name: "Smoke Sleep Gas", type: "gear", system: { status: "sleep", statusResist: "attribute.stamina", statusDiff: 8, delivery: "inhaled" } }]);
          const [tk] = await place([vic, 300, 300]);
          try {
            tk.object?.setTarget(true, { releaseOthers: true }); await sleep(300);
            await vial.use(); await sleep(500);
            must(offerCard()?.content.includes("difficulty 8"), "using the gas on a target didn't offer the roll at its difficulty");
            // A gas mask (protects against breathed-in, −2) makes it difficulty 6 and says why.
            await vic.createEmbeddedDocuments("Item", [{ name: "Smoke Gas Mask", type: "gear", system: { protects: "inhaled", protectBy: 2 } }]);
            await vial.use(); await sleep(500);
            must(offerCard()?.content.includes("difficulty 6") && /Smoke Gas Mask/.test(offerCard().content), "the gas mask didn't make it easier");
            // Armour that shocks whoever strikes it in melee: a knife hit offers the striker a roll.
            await vic.createEmbeddedDocuments("Item", [{ name: "Smoke Shock Harness", type: "armor", system: { rating: 1, equipped: true, status: "shock", statusOn: "striker", statusResist: "attribute.stamina", statusDiff: 6 } }]);
            dice([9]); const p = go(R.rollAttack(mage, knife)); const d = await dialog(/Smoke knife/); submit(d); await p; await sleep(900);
            const shock = offerCard();
            must(shock && shock.speaker?.alias === mage.name && /Smoke Shock Harness/.test(shock.content), "striking the harness didn't offer the striker a roll");
            tk.object?.setTarget(false);
          } finally { await canvas.scene.deleteEmbeddedDocuments("Token", [tk.id]); await vial.delete(); }
          // Sedated is "two dice off every roll", magick included (wounds don't cut Arete, but this does).
        const castDice = async () => { dice([9]); const p = go(R.castMagick(mage)); const d = await dialog(/Cast Magick/); set(d, "sphere.forces", 1); submit(d); await p; await sleep(400); return Number((text(lastMsg()).match(/(\d+) dic?e\b/) ?? [])[1]); };
        const plain = await castDice();
        await mage.toggleStatusEffect("sedated", { active: true });
        try { const drugged = await castDice(); must(drugged === plain - 2, `a sedated casting rolled ${drugged} dice (want ${plain} − 2)`); }
        finally { await mage.toggleStatusEffect("sedated", { active: false }); }
        return "dart: resisted, then sedated; gas: 8, with a mask 6; harness shocks the striker; sedated casting −2 dice";
        } finally { await sleep(600); await vic.delete(); }
      });
      await check("Attack without the window (co-GM, a planned turn): the conditions the window would tick still count (a stunned target is −2)", async () => {
        const [st] = await Actor.implementation.createDocuments([{ name: "Smoke Test Stunned", type: "mortal" }]);
        const [tk] = await place([st, 400, 300]);
        try {
          dice([9]); await R.rollAttack(mage, gun, { form: {}, targets: [tk] }); await sleep(400);
          const plain = lastMsg().flags.mta20?.diff;
          await st.toggleStatusEffect("stun", { active: true }); await sleep(300);
          dice([9]); await R.rollAttack(mage, gun, { form: {}, targets: [tk] }); await sleep(400);
          const stunned = lastMsg().flags.mta20?.diff;
          must(stunned === plain - 2, `difficulty ${stunned} against a stunned target (want ${plain} − 2)`);
          return `${plain} → ${stunned}`;
        } finally { await canvas.scene.deleteEmbeddedDocuments("Token", [tk.id]); await sleep(300); await st.delete(); }
      });
      await check("Co-GM NPC actions: an NPC uses a gadget (its own Arete), casts an Effect, holds a dodge and rolls it against an attack, takes a player's hit and resists a status, and an Effect countered below its successes fizzles, all without a window", async () => {
        const B = await import("/systems/mta20/module/apps/cogm-bridge.mjs");
        const [npcm] = await Actor.implementation.createDocuments([{ name: "Smoke NPC Tech", type: "mage", system: { arete: 2, technocratic: true } }]);
        try {
          await npcm.update({ "system.spheres.forces.value": 1, "system.attributes.dexterity.value": 3, "system.abilities.athletics.value": 2 });
          await npcm.createEmbeddedDocuments("Item", [{ name: "Smoke Stim Gun", type: "wonder", system: { kind: "device", technocratic: true, rating: 3, arete: 3, spheres: { life: 2 } } },
            { name: "Smoke Zapper", type: "weapon", system: { kind: "ranged", ability: "firearms", attribute: "dexterity", difficulty: 6, damage: { base: 2, strength: false, type: "bashing" }, equipped: true } }]);
          const toks = await place([npcm, 200, 200], [mage, 330, 200]);
          const nt = toks.find(x => x.actorId === npcm.id), mt = toks.find(x => x.actorId === mage.id);
          try {
            const lethal0 = mage.system.health.lethal; await mage.update({ "system.health.lethal": lethal0 + 2 });
            dice([9]); const used = await B.TOOLS.npc_use_item({ name: nt.name, item: "Smoke Stim Gun", targets: [mt.name], heal: true }); await sleep(400);
            must(used.successes === 3 && /Smoke Stim Gun's Arete/.test(text(game.messages.contents.filter(m => /Smoke Stim Gun/.test(m.content)).at(-1))), `use: ${JSON.stringify(used)}`);
            must(used.healed?.healed === 6 && mage.system.health.lethal <= lethal0, `heal: ${JSON.stringify(used.healed)}, lethal ${mage.system.health.lethal}`);
            // No Sphere above the NPC's own rating (Forces 1 here).
            let over = ""; try { await B.TOOLS.npc_cast({ name: nt.name, spheres: { forces: 5 }, style: "vulgar", effect: "a thunderbolt", targets: [mt.name] }); } catch (e) { over = e.message; }
            must(/knows Forces 1|knows .*1: cast/.test(over), `an NPC cast Forces 5 with Forces 1: ${over}`);
            dice([9]); const cast = await B.TOOLS.npc_cast({ name: nt.name, spheres: { forces: 1 }, style: "coincidental", effect: "a shove", targets: [mt.name] }); await sleep(400);
            must(cast.successes >= 1, `cast: ${JSON.stringify(cast)}`);
            const held = await B.TOOLS.npc_defend({ name: nt.name, defence: "dodge", when: "hold" });
            must(held.held === "dodge", `hold: ${JSON.stringify(held)}`);
            // Holding a dodge and attacking in the same turn: the attack takes its share of the split pool.
            dice([9]); const shot = await B.TOOLS.npc_attack({ attacker: nt.name, target: mt.name, attack: "Smoke Zapper" }); await sleep(400);
            must(/shared dice/.test(text(lastMsg())), `the held dodge and the attack didn't split the dice: ${text(lastMsg()).slice(0, 160)}`);
            dice([8]); const p = go(R.rollAttack(mage, knife, { targets: [nt] })); const d = await dialog(/Smoke knife/); submit(d); await p; await sleep(500);
            dice([9]); const def = await B.TOOLS.npc_defend({ name: nt.name, defence: "dodge" }); await sleep(400);
            must(def.defended === "dodge" && def.left != null, `defend: ${JSON.stringify(def)}`);
            // A defence nothing offers is refused with what is offered (so a draft can't fail later).
            let refused = ""; try { await B.TOOLS.npc_defend({ name: nt.name, defence: "countermagick" }); } catch (e) { refused = e.message; }
            must(/offers|can't|Nothing aimed/.test(refused), `an unavailable defence wasn't refused: ${refused}`);
            // A burst is a fire mode, not bonus dice.
            dice([9]); await B.TOOLS.npc_attack({ attacker: nt.name, target: mt.name, attack: "Smoke Zapper", mode: "burst" }); await sleep(400);
            must(/burst/i.test(text(lastMsg())), `no burst on the card: ${text(lastMsg()).slice(0, 160)}`);
            // The attacker's own cover (firing from behind a wall) is its own field too.
            dice([9]); await B.TOOLS.npc_attack({ attacker: nt.name, target: mt.name, attack: "Smoke Zapper", shooter_cover: "wall" }); await sleep(400);
            must(/behind a wall \+1/i.test(text(lastMsg())), `no shooter's cover on the card: ${text(lastMsg()).slice(0, 200)}`);
            // A player's own attack: their damage is theirs to roll, not the co-GM's.
            const pl = game.users.find(u => !u.isGM);
            if (pl) {
              const own0 = foundry.utils.deepClone(mage.ownership);
              await mage.update({ [`ownership.${pl.id}`]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER });
              dice([9, 9]); await R.rollAttack(mage, knife, { form: {}, targets: [nt] }); await sleep(400);
              let rd = ""; try { await B.TOOLS.roll_damage({ attacker: mt.name }); } catch (e) { rd = e.message; }
              await mage.update({ ownership: own0 }, { recursive: false });
              must(/player's character/.test(rd), `the co-GM rolled a player's damage: ${rd}`);
            }
            // A player's hit on the NPC: the NPC soaks and takes it (npc_take_damage), once; then a status it may resist (npc_resist).
            const CB = await import("/systems/mta20/module/dice/combat.mjs"), SR = await import("/systems/mta20/module/dice/status-resist.mjs");
            const hurt = () => nt.actor.system.health.bashing + nt.actor.system.health.lethal, h0 = hurt();
            dice([9, 9, 9]); await CB.rollDamage({ actor: mage, pool: 3, type: "lethal", label: "Smoke blade", targets: [nt.uuid], direct: true }); await sleep(400);
            dice([2, 2, 2]); const took = await B.TOOLS.npc_take_damage({ name: nt.name }); await sleep(500);
            must(took.of === 3 && took.took === 3 && hurt() === h0 + 3, `npc_take_damage: ${JSON.stringify(took)}, health ${h0} → ${hurt()}`);
            let again = ""; try { await B.TOOLS.npc_take_damage({ name: nt.name }); } catch (e) { again = e.message; }
            must(/No damage/.test(again), `the same hit was applied twice: ${again}`);
            await SR.offerStatus(nt.actor, "sedated", { resist: "attribute.stamina", difficulty: 7, source: "Smoke dart" }); await sleep(400);
            dice([2]); const rs = await B.TOOLS.npc_resist({ name: nt.name }); await sleep(500);
            must(rs.resisted === false && nt.actor.statuses.has("sedated"), `npc_resist (a failed roll): ${JSON.stringify(rs)}, ${[...nt.actor.statuses]}`);
            await nt.actor.toggleStatusEffect("sedated", { active: false });
            if (nt.actor.statuses.has("stun")) await nt.actor.toggleStatusEffect("stun", { active: false });   // the blade's 3 levels stunned it
            // A player's Effect that needed 2 successes, countered down to 1: it fizzles (M20 p. 545), with no damage to apply.
            const { castMagick } = await import("/systems/mta20/module/dice/cast.mjs");
            const T2 = await import("/systems/mta20/module/dice/turn.mjs"); T2.clear(npcm);
            await B.TOOLS.npc_defend({ name: nt.name, defence: "countermagick", when: "hold" });
            dice([9, 9, 2]); await castMagick(mage, { targets: [nt], form: { spheres: { forces: 2 }, style: "coincidental", effect: "a smoke shove" } }); await sleep(400);
            must(/data-mta-action="magickDamage"/.test(lastMsg().content), `the 2-success shove offers no damage: ${text(lastMsg()).slice(0, 200)}`);
            dice([9, 2]); await B.TOOLS.npc_defend({ name: nt.name, defence: "countermagick" }); await sleep(500);
            must(/fizzles/.test(text(lastMsg())) && !/magickDamage/.test(lastMsg().content), `a countered Effect short of its successes: ${text(lastMsg()).slice(0, 240)}`);
            let fz = ""; try { await B.TOOLS.npc_take_damage({ name: nt.name }); } catch (e) { fz = e.message; }
            must(/No damage/.test(fz), `npc_take_damage applied a fizzled Effect from its cast card: ${fz}`);
            // A spell's damage the Storyteller already applied by hand isn't applied again.
            T2.clear(npcm); const CA = await import("/systems/mta20/module/dice/cast.mjs");
            dice([9, 9, 9]); await castMagick(mage, { targets: [nt], form: { spheres: { forces: 2 }, style: "coincidental", effect: "a smoke bolt" } }); await sleep(400);
            const castMsg = lastMsg(); const tplM = document.createElement("template"); tplM.innerHTML = castMsg.content;
            const mb = tplM.content.querySelector('[data-mta-action="magickDamage"]'); must(mb, "the 3-success bolt offers no damage");
            let ag = ""; try { await B.TOOLS.npc_take_damage({ name: nt.name, type: "aggravated" }); } catch (e) { ag = e.message; }
            must(/doesn't do aggravated/.test(ag), `a kinetic bolt applied as aggravated: ${ag}`);
            dice([2, 2, 2]); const pm = go(CA.magickDamage({ ...mb.dataset }, castMsg)); const dm = await dialog(/smoke bolt/i); submit(dm); const sk2 = await dialog(/Soak/); submit(sk2); await pm; await sleep(500);
            let twice = ""; try { await B.TOOLS.npc_take_damage({ name: nt.name }); } catch (e) { twice = e.message; }
            must(/No damage/.test(twice), `npc_take_damage applied a spell the Storyteller had already applied: ${twice}`);
            return `used (3), cast (${cast.successes}), held and rolled a dodge (left ${def.left})`;
          } finally { const T = await import("/systems/mta20/module/dice/turn.mjs"); T.clear(npcm); await canvas.scene.deleteEmbeddedDocuments("Token", [nt.id, mt.id]); }
        } finally { await sleep(600); await npcm.delete(); }
      });
      await check("Countermagick gadget: a mortal carrying a Wonder with Arete 3 and Prime 2 holds countermagick with its dice, untouched by wounds; with its Counters magick box off, none", async () => {
        const Turn = await import("/systems/mta20/module/dice/turn.mjs");
        const [op] = await Actor.implementation.createDocuments([{ name: "Smoke Test Operative", type: "mortal" }]);
        try {
          must(!Turn.defencesFor(op).countermagick, "a mortal with no gadget can counter magick");
          const [nf] = await op.createEmbeddedDocuments("Item", [{ name: "Smoke Null-Field", type: "wonder", system: { kind: "device", technocratic: true, rating: 3, arete: 3, spheres: { prime: 2 } } }]);
          const cm = Turn.defencesFor(op).countermagick;
          must(cm && cm.first === `item.${nf.id}`, `countermagick ${JSON.stringify(cm)}`);
          // The roll window can show the gadget as the trait (not "—" with no dice).
          const Tr = await import("/systems/mta20/module/dice/traits.mjs");
          must(Tr.traitChoices(op).other.some(o => o.key === `item.${nf.id}` && o.value === 3), "the roll window's traits don't include the gadget");
          must(Turn.addDefence(op, "countermagick"), "couldn't reserve it");
          const held = Turn.plan(op).actions.find(a => a.defence === "countermagick");
          must(held?.full === 3, `reserved ${held?.full} dice (want the gadget's Arete 3)`);
          Turn.clear(op);
          // A Prime Wonder not made for it (its "Counters magick" box off) gives no countermagick.
          await nf.update({ "system.counters": false }); await sleep(200);
          must(!Turn.defencesFor(op).countermagick, "a Wonder with Counters magick off still counters");
          await nf.update({ "system.counters": true }); await sleep(200);
          // Wounds don't touch an Arete roll, a gadget's included (M20 p. 406).
          await op.update({ "system.health.lethal": 3 }); await sleep(200);
          dice([9, 9, 9]); await game.mta20.rolls.rollTrait(op, { first: `item.${nf.id}`, difficulty: 7, auto: true, direct: true }); await sleep(400);
          const wt = text(game.messages.contents.at(-1));
          must(!/Wounded|wounds/i.test(wt) && /3 dice/.test(wt), `the gadget's roll took a wound penalty: ${wt.slice(0, 200)}`);
          return `${cm.label}: 3 dice`;
        } finally { await sleep(800); await op.delete(); }   // let the held-defence flag updates land first
      });
      await check("Item sounds: gear plays its own sound when used, a rote's replaces the Sphere sound, armour's plays when it soaks; the Items sidebar shows the button", async () => {
        const snd = CONFIG.sounds.dice;   // a file Foundry ships, so nothing is missing
        const madeIt = await mage.createEmbeddedDocuments("Item", [
          { name: "Smoke Stim", type: "gear", system: { sound: snd } },
          { name: "Smoke Chime", type: "rote", system: { spheres: { forces: 1 }, style: "coincidental", sound: snd } },
          { name: "Smoke Vest", type: "armor", system: { rating: 3, equipped: true, sound: snd } }]);
        // By name: the created documents don't always come back in the order given.
        const [gearIt, rote, armour] = ["Smoke Stim", "Smoke Chime", "Smoke Vest"].map(n => madeIt.find(i => i.name === n));
        const [world] = await Item.implementation.createDocuments([{ name: "Smoke Sidebar Gear", type: "gear", system: { sound: snd } }]);
        try {
          globalThis.__mtaLastItemSound = null; await gearIt.use(); await sleep(400);
          must(globalThis.__mtaLastItemSound?.item === gearIt.uuid, `gear: ${JSON.stringify(globalThis.__mtaLastItemSound)}`);
          globalThis.__mtaLastItemSound = null; globalThis.__mtaLastSphereSound = null;
          dice([9]); const p = go(R.castMagick(mage, { rote })); const d = await dialog(/Cast Magick/); submit(d); await p;
          for (let i = 0; i < 30 && !globalThis.__mtaLastItemSound; i++) await sleep(100);
          must(globalThis.__mtaLastItemSound?.item === rote.uuid, `rote: ${JSON.stringify(globalThis.__mtaLastItemSound)}`);
          must(!globalThis.__mtaLastSphereSound, "the Sphere sound played as well");
          globalThis.__mtaLastItemSound = null;
          dice([8]); const ps = go(R.soakAndApply(mage, 1, "bashing", { soak: true, source: "Smoke" })); const sd = await dialog(/Soak/); submit(sd); await ps; await sleep(400);
          must(globalThis.__mtaLastItemSound?.item === armour.uuid, `armour: ${JSON.stringify(globalThis.__mtaLastItemSound)}`);
          // A Syrinscape sound: at a table without Syrinscape the file plays; with it, the Syrinscape sound is what plays.
          await gearIt.update({ "system.syrinscape": "e:999999", "system.syrinscapeName": "Smoke hiss" });
          const before = game.settings.get("mta20", "syrinscapeEnabled");
          try {
            await game.settings.set("mta20", "syrinscapeEnabled", false);
            globalThis.__mtaLastItemSound = null; await gearIt.use(); await sleep(300);
            must(globalThis.__mtaLastItemSound?.file === snd && !globalThis.__mtaLastItemSound?.syrinscape, `no Syrinscape table: ${JSON.stringify(globalThis.__mtaLastItemSound)}`);
            const CS = await import("/systems/mta20/module/apps/combat-sound.mjs");
            await game.settings.set("mta20", "syrinscapeEnabled", true);
            must(CS.usesSyrinscape(gearIt), "the item doesn't use its Syrinscape sound at a Syrinscape table");
          } finally { await game.settings.set("mta20", "syrinscapeEnabled", before); }
          ui.items.render({ force: true }); await sleep(800);
          const li = document.querySelector(`#items [data-entry-id="${world.id}"], .items-sidebar [data-entry-id="${world.id}"], [data-entry-id="${world.id}"]`);
          must(li?.querySelector(".mta-item-sound-btn.has"), "no sound button on the item in the Items sidebar");
          return "gear, rote (no Sphere sound), armour; sidebar button";
        } finally {
          await mage.deleteEmbeddedDocuments("Item", [gearIt.id, rote.id, armour.id]); await world.delete();
        }
      });
      await check("Vehicle: drive capped by Maneuverability, speed penalty", async () => {
        await car.update({ "system.speed": 100 }); dice([8]);
        const p = go(V.driveVehicle(mage, car, { direct: true })); const d = await dialog(/Roll Dice/); set(d, "dice", 6); submit(d); await p; await sleep(300);
        const f = lastMsg().flags.mta20; must(f.diff === 9, `difficulty ${f.diff}`); must(/5 dice/.test(text(lastMsg())), "pool not capped at 5"); return "5 dice at 9";
      });
      await check("Vehicle: ram, damage to it", async () => {
        dice([7]); const p = go(V.ramWith(mage, car)); const d = await dialog(/ram or crash/); set(d, "mph", 50); submit(d);
        const dd = await dialog(/Damage/); submit(dd); await p; await sleep(400);
        must(/Those inside/.test(text(lastMsg())), "no passenger line");
        await V.hitVehicle(car, 6); await sleep(200); must(car.system.structure.value === 1, `structure ${car.system.structure.value}`); return "9 dice; Structure 4 → 1";
      });
      await check("Chase: start (stock legs), roll, settle", async () => {
        const C = await import("/systems/mta20/module/apps/chase.mjs");
        await canvas.scene.unsetFlag("mta20", "chase");
        await C.ChaseApp.instance?.close(); const app = C.openChase(); await sleep(800);
        await canvas.scene.unsetFlag("mta20", "chaseRoster");
        const tok = await place([mage, 0, 0], [npc, 100, 0]); select(tok);
        const ca = C.ChaseApp.instance; await ca.render(); await sleep(500);
        const form = ca.element.querySelector("form[data-setup]"); must(form, "no setup form");
        const sides = [...form.querySelectorAll("select[name$='.side']")]; must(sides.length >= 2, `${sides.length} participants`);
        sides[0].value = "quarry"; sides[1].value = "pursuer";
        ca.element.querySelector("[data-action=plan]").click(); for (let i = 0; i < 30 && !C.chaseState(); i++) await sleep(200);
        const st = C.chaseState(); must(st?.legs?.length >= 2, "no legs");
        dice([9, 9, 9]); await ca.render(); await sleep(300);
        ca.element.querySelector("[data-action=rollOne]").click(); const d = await dialog(/Roll Dice/); submit(d); await sleep(1200);
        const st2 = C.chaseState();
        // The roll counts for that participant: the window shows it, and only the other one is left to roll.
        must(Object.keys(st2.rolls).length === 1 && st2.participants.some(p => st2.rolls[C.rollKey(p.actor)]), `roll not recorded for a participant: ${JSON.stringify(st2.rolls)}`);
        await ca.render(); await sleep(200); must(ca.element.querySelectorAll("[data-action=rollOne]").length === 1, "the window still asks both to roll");
        await ca.render(); await sleep(200);
        ca.element.querySelector("[data-action=resolve]").click(); const cf = await dialog(/Settle/); cf.element.querySelector("footer button[data-action=yes]")?.click(); await sleep(1200);
        const st3 = C.chaseState(); must(st3.leg === 1 || st3.done, `leg ${st3.leg}`);
        await canvas.scene.unsetFlag("mta20", "chase"); await ca.close(); await canvas.scene.deleteEmbeddedDocuments("Token", tok.map(t => t.id));
        return `lead ${st3.lead}`;
      });
      await check("Chase: prepared for the scene ahead (legs written, one edited); at the table, people from their tokens, then run it", async () => {
        const C = await import("/systems/mta20/module/apps/chase.mjs");
        const G = await import("/systems/mta20/module/gm-store.mjs");
        const kept = C.chasePrep();
        let toks = [];
        try {
          await canvas.scene.unsetFlag("mta20", "chase"); await G.gmSet(`chasePrep.${canvas.scene.id}`, null); await canvas.scene.unsetFlag("mta20", "chaseRoster");
          canvas.tokens.releaseAll(); for (const t of [...game.user.targets]) t.setTarget(false, { releaseOthers: false });
          await C.ChaseApp.instance?.close(); C.openChase(); await sleep(800); let ca = C.ChaseApp.instance; await ca.render(); await sleep(400);
          // Before the game: no one in it, no tokens; write the chase.
          must(!ca.element.querySelector("[data-action=prepRun]"), "a Run button with nothing prepared");
          ca.element.querySelector("[data-action=prepEdit]").click(); await sleep(700);
          must(ca.element.querySelector("form[data-prep]"), "no editor");
          must(!ca.element.querySelector("form[data-prep] select[name$='.side']"), "the editor asks who's in it");
          const title = ca.element.querySelector("input[name=title]"); title.value = "Down to the docks"; title.dispatchEvent(new Event("change", { bubbles: true })); await sleep(500);
          ca.element.querySelector("[data-action=prepPlan]").click(); for (let i = 0; i < 30 && !C.chasePrep()?.legs?.length; i++) await sleep(200);
          await sleep(500); must(C.chasePrep().legs.length >= 2, "no legs filled in");
          // Kept in the Storyteller's notes, never on the scene (every player's browser receives the scene).
          must(!canvas.scene.getFlag("mta20", "chasePrep") && G.gmJournal()?.ownership.default === CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE && G.gmGet(`chasePrep.${canvas.scene.id}`)?.legs?.length >= 2, "the prepared chase isn't Storyteller-only");
          const name = ca.element.querySelector("input[name='leg.0.name']"); name.value = "Over the canal bridge"; name.dispatchEvent(new Event("change", { bubbles: true })); await sleep(500);
          must(C.chasePrep().legs[0].name === "Over the canal bridge", `leg 0 is ${C.chasePrep().legs[0].name}`);
          const n = C.chasePrep().legs.length; ca.element.querySelector("[data-action=prepAddLeg]").click(); await sleep(600);
          const last = ca.element.querySelector(`input[name='leg.${n}.name']`); must(last, "no new leg"); last.value = "The ferry ramp";
          const ob = ca.element.querySelector(`input[name='leg.${n}.obstacle']`); ob.value = "Jump the gap"; ob.dispatchEvent(new Event("change", { bubbles: true })); await sleep(500);
          ca.element.querySelector("[data-action=prepDone]").click(); await sleep(600);
          // Close the window: the scene keeps it.
          await ca.close(); C.openChase(); await sleep(800); ca = C.ChaseApp.instance;
          must(/Down to the docks/.test(ca.element.querySelector(".mta-chase-prepared")?.textContent ?? ""), "the setup doesn't show the prepared chase");
          // At the table: the people come from their tokens, as for any chase; then run the prepared one.
          toks = await place([mage, 200, 200], [npc, 300, 200]); select(toks); await ca.render(); await sleep(500);
          const rows = [...ca.element.querySelectorAll("form[data-setup] tr")].slice(1);
          must(rows.length === 2, `${rows.length} people`);
          for (const r of rows) r.querySelector("select[name$='.side']").value = r.textContent.includes(mage.name) ? "quarry" : "pursuer";
          ca.element.querySelector("[data-action=prepRun]").click(); for (let i = 0; i < 30 && !C.chaseState(); i++) await sleep(200);
          const st = C.chaseState(); must(st, "the chase didn't start");
          must(st.title === "Down to the docks" && st.legs.length === n + 1 && st.legs[0].name === "Over the canal bridge" && st.legs[n].name === "The ferry ramp", `${st.title}: ${st.legs.map(l => l.name).join(" / ")}`);
          must(st.participants.length === 2 && st.participants.every(p => toks.some(t => t.uuid === p.token)), "not the chosen tokens");
          must(st.participants.find(p => p.token === toks.find(t => t.actorId === mage.id)?.uuid)?.side === "quarry", `sides: ${JSON.stringify(st.participants.map(p => [p.name, p.side]))}`);
          must(C.chasePrep()?.legs?.length === n + 1, "the prepared chase was used up");
          await sleep(300); must(ca.element.querySelector(".mta-chase-run"), "the window didn't switch to the running chase");
          return `${st.legs.length} written legs, run with 2 tokens`;
        } finally {
          await canvas.scene.unsetFlag("mta20", "chase");
          await G.gmSet(`chasePrep.${canvas.scene.id}`, kept);
          await C.ChaseApp.instance?.close(); if (toks.length) await canvas.scene.deleteEmbeddedDocuments("Token", toks.map(t => t.id));
        }
      });
      /* ---------- combat ---------- */
      // The NPC is hurt by the damage check above, so it gets bonus dice to outweigh its wound penalty.
      await check("Combat: dodge (a reserved defence roll)", async () => {
        dice([8]); const p = go(R.rollTrait(npc, { first: "attribute.dexterity", second: "ability.athletics", defence: "dodge", dice: 3, direct: true }));
        const d = await dialog(/Roll Dice/); submit(d); const r = await p; await sleep(300);
        const m = r?.message ?? game.messages.contents.slice(-3).reverse().find(x => x.speaker?.actor === npc.id);
        must(m?.flags.mta20?.successes >= 1, `dodge successes ${m?.flags.mta20?.successes} (${text(m).slice(0, 80)})`); return text(m).slice(0, 60);
      });
      await check("Combat: ambush against a targeted token", async () => {
        const C2 = await import("/systems/mta20/module/dice/combat-extras.mjs");
        const placed = await place([mage, 0, 0], [npc, 200, 0]);
        const tm = placed.find(x => x.actorId === mage.id), tn = placed.find(x => x.actorId === npc.id);
        try {
          canvas.tokens.get(tn.id).setTarget(true, { releaseOthers: true });
          dice([9]); const p = go(C2.rollAmbush(mage)); const d = await dialog(/Roll Dice/); submit(d); await p; await sleep(500);
          must(/Ambush:/.test(text(lastMsg())), "no ambush card"); return text(lastMsg()).slice(0, 90);
        } finally { canvas.tokens.get(tn.id)?.setTarget(false); await mage.unsetFlag("mta20", "ambushDice"); await canvas.scene.deleteEmbeddedDocuments("Token", [tm.id, tn.id]); }
      });
      await check("Combat: group damage, each soaking", async () => {
        const C2 = await import("/systems/mta20/module/dice/combat-extras.mjs");
        const [tn] = await place([npc, 300, 0]);
        try {
          for (const t of [...game.user.targets]) t.setTarget(false, { releaseOthers: false });
          select([tn]);
          dice([2]); const p = go(C2.openGroupDamage()); const d = await dialog(/Damage the selected/); set(d, "amount", 2); set(d, "type", "bashing"); submit(d);
          const sd = await dialog(/Soak/); submit(sd); await p; await sleep(500);
          return "applied with a soak roll";
        } finally { await canvas.scene.deleteEmbeddedDocuments("Token", [tn.id]); }
      });

      /* ---------- magick ---------- */
      await check("Magick: a rote, cast vulgar, gains Paradox", async () => {
        const [rote] = await mage.createEmbeddedDocuments("Item", [{ name: "Smoke Bolt", type: "rote", system: { spheres: { forces: 2 }, style: "vulgar" } }]);
        dice([9]); const p = go(R.castMagick(mage, { rote })); const d = await dialog(/Cast Magick/);
        const v = d.element.querySelector("[name=style][value=vulgar]"); v.checked = true; v.dispatchEvent(new Event("change", { bubbles: true }));
        submit(d); await p; await sleep(500);
        must(/Smoke Bolt/.test(text(lastMsg())), "card isn't the rote's"); must(/Paradox gained/.test(text(lastMsg())), "no Paradox line");
        return text(lastMsg()).match(/Paradox gained[^A-Z]*/)?.[0]?.slice(0, 40) ?? "Paradox gained";
      });
      await check("Sphere sounds: a cast plays its lead Sphere's sound; the settings open", async () => {
        globalThis.__mtaLastSphereSound = null;
        dice([9]); const p = go(R.castMagick(mage)); const d = await dialog(/Cast Magick/); set(d, "sphere.mind", 2); submit(d); await p;
        for (let i = 0; i < 30 && !globalThis.__mtaLastSphereSound; i++) await sleep(100);
        must(globalThis.__mtaLastSphereSound?.slot === "mind", `sound ${JSON.stringify(globalThis.__mtaLastSphereSound)}`);
        const app = new (game.settings.menus.get("mta20.sphereSoundMenu").type)(); await app.render({ force: true }); await sleep(800);
        must(app.element?.querySelectorAll("[data-action=preview][data-k]:not([data-k*=':'])").length === 11, "the window doesn't list the 11 Sphere sounds");
        app.element.querySelector("[data-action=preview][data-k=forces]").click(); await sleep(300); must(globalThis.__mtaLastSphereSound?.slot === "forces", "preview didn't play"); await app.close();
        return "mind on the cast, forces on preview";
      });
      await check("Sorcery: a psychic power plays ripples and its own sound (not a Sphere's)", async () => {
        const [sorc] = await Actor.implementation.createDocuments([{ name: "Smoke Test Psychic", type: "sorcerer", system: { willpower: { value: 6, max: 6 } } }]);
        const [tok] = await place([sorc, 400, 200]);
        try {
          const [tele] = await sorc.createEmbeddedDocuments("Item", [{ name: "Telepathy", type: "phenomenon", system: { value: 2, levels: ["Surface thoughts", "Deeper"] } }]);
          const Sc = await import("/systems/mta20/module/dice/sorcery.mjs");
          globalThis.__mtaLastSorcerySound = null; globalThis.__mtaLastSphereSound = null; globalThis.__mtaLastSorceryFx = null;
          dice([9]); const p = go(Sc.usePhenomenon(sorc, tele)); const d = await dialog(/Telepathy/); submit(d); await p; await sleep(800);
          const snd = globalThis.__mtaLastSorcerySound, fx = globalThis.__mtaLastSorceryFx;
          must(snd?.slot === "psychic:telepathy" && snd.base === "psychic", `sound ${JSON.stringify(snd)}`);
          must(fx?.kind === "psychic" && fx.drawn, `look ${JSON.stringify(fx)}`);
          must(!globalThis.__mtaLastSphereSound, "a Sphere sound played too");
          return "psychic ripples + ring and heartbeat";
        } finally { await canvas.scene.deleteEmbeddedDocuments("Token", [tok.id]); await sorc.delete(); }
      });
      await check("Sorcery: a Path spell and a ritual draw sigils and play hedge sounds", async () => {
        const [sorc] = await Actor.implementation.createDocuments([{ name: "Smoke Test Sorcerer", type: "sorcerer" }]);
        const [tok] = await place([sorc, 500, 200]);
        try {
          const out = [];
          for (const [kind, name] of [["path", "Hellfire"], ["ritual", "Conveyance"]]) {
            globalThis.__mtaLastSorcerySound = null; globalThis.__mtaLastSorceryFx = null;
            Hooks.callAll("mta20Sorcery", { actor: sorc, kind, name, level: 2, outcome: "success", looks: game.mta20.config.sorcerer.looks[name.toLowerCase()], targets: [] });
            for (let i = 0; i < 20 && !globalThis.__mtaLastSorcerySound; i++) await sleep(100);
            const snd = globalThis.__mtaLastSorcerySound, fx = globalThis.__mtaLastSorceryFx;
            must(snd?.base === "hedge" && snd.slot === `path:${name.toLowerCase()}`, `${name} sound ${JSON.stringify(snd)}`);
            must(fx?.drawn && fx.kind === kind, `${name} look ${JSON.stringify(fx)}`);
            out.push(`${name}: ${snd.accent}`);
          }
          const app = new (game.settings.menus.get("mta20.sphereSoundMenu").type)(); await app.render({ force: true }); await sleep(800);
          const rows = app.element.querySelectorAll("[data-action=preview]").length; await app.close();
          must(rows === 11 + game.mta20.config.sorcerer.pathNames.length + game.mta20.config.sorcerer.phenomenonNames.length, `${rows} rows in the sounds window`);
          return `${out.join(", ")}; ${rows} sounds listed`;
        } finally { await canvas.scene.deleteEmbeddedDocuments("Token", [tok.id]); await sorc.delete(); }
      });
      await check("Sorcery: hung spells weigh on a trait roll; hanging needs Quintessence or Tass and spends it; a ritual can be hung (its Cast window detached too)", async () => {
        const Sc = await import("/systems/mta20/module/dice/sorcery.mjs");
        const two = [{ id: "smokeh1", name: "Smoke A", path: "Fortune", level: 1, successes: 1 }, { id: "smokeh2", name: "Smoke B", path: "Fortune", level: 1, successes: 1 }];
        // The hanging and Quintessence complications are optional rules (Sorcerer pp. 14-15): on for this check, put back after.
        const hedge0 = { hedgeHanging: game.settings.get("mta20", "hedgeHanging"), hedgeQuintessence: game.settings.get("mta20", "hedgeQuintessence") };
        for (const k of Object.keys(hedge0)) await game.settings.set("mta20", k, true);
        const [sorc] = await Actor.implementation.createDocuments([{ name: "Smoke Test Hedge", type: "sorcerer", system: { willpower: { value: 6, max: 6 }, quintessence: 0, abilities: { occult: { value: 3 } }, hung: two } }]);
        const [tok] = await place([sorc, 600, 200]);
        const away = app => app.element && app.element.ownerDocument !== document;
        const until = async (f, what) => { for (let i = 0; i < 100; i++) { if (f()) return; await sleep(150); } throw new Error(what); };
        let d2 = null;
        try {
          const made = await sorc.createEmbeddedDocuments("Item", [{ name: "Fortune", type: "path", system: { value: 3, ability: "occult" } },
            { name: "Smoke Rite", type: "ritual", system: { path: "Fortune", level: 2, boost: "successes" } }]);
          // By name: the created documents don't always come back in the order given (this check used to fail now and then).
          const rite = made.find(i => i.name === "Smoke Rite");
          // Two hung spells: +1 difficulty in an ordinary trait roll's Conditions box (M20 Sorcerer p. 15).
          const p1 = go(R.rollTrait(sorc, { first: "attribute.wits", second: "ability.alertness" })); const d1 = await dialog(/Smoke Test Hedge: Roll Dice/); await sleep(300);
          const row = [...d1.element.querySelectorAll(".mta-cond")].find(r => /Hung spells: 2 held/.test(r.textContent));
          must(row, "no hung-spell row in the Conditions box");
          const diff = d1.element.querySelector("[data-preview=diff]")?.textContent.trim();
          must(diff === "7", `the roll's difficulty shows ${diff}`);
          await d1.close(); await p1;
          // No Quintessence or Tass: the ritual's Cast window offers Hang it, warns (detached too), and the casting is refused.
          const before = game.messages.size;
          const p2 = go(Sc.castRitual(sorc, rite)); d2 = await dialog(/Smoke Rite/); await sleep(300);
          must(d2.element.querySelector("[name=hang]"), "the ritual's Cast window has no Hang it");
          await d2.detachWindow(); await until(() => away(d2), "the Cast window didn't move to its own window"); await sleep(400);
          set(d2, "hang", true); await sleep(200);
          must(/has no Quintessence or Tass/.test(d2.element.querySelector("[data-summary]")?.textContent ?? ""), "no warning in the detached Cast window");
          await d2.attachWindow(); await until(() => d2.element?.ownerDocument === document, "the Cast window didn't come back");
          submit(d2); await p2; d2 = null; await sleep(300);
          must(game.messages.size === before && sorc.system.willpower.value === 6 && sorc.system.hung.length === 2, "hanging without Quintessence went ahead");
          // With 1: hung, the point spent, 1 Willpower + 1 to hang it.
          await sorc.update({ "system.quintessence": 1 });
          dice([10]); const p3 = go(Sc.castRitual(sorc, rite)); const d3 = await dialog(/Smoke Rite/); set(d3, "hang", true); await sleep(200); submit(d3); await p3; await sleep(500);
          const h = sorc.system.hung.at(-1);
          must(sorc.system.hung.length === 3 && h?.ritual === rite.id && sorc.system.quintessence === 0 && sorc.system.willpower.value === 4,
            `hung ${sorc.system.hung.length}, ritual ${h?.ritual}, Quintessence ${sorc.system.quintessence}, Willpower ${sorc.system.willpower.value}`);
          return "+1 difficulty for 2 hung spells; refused without Quintessence (warned detached); ritual hung for 1 Quintessence and 2 Willpower";
        } finally {
          if (d2) { if (away(d2)) await d2.attachWindow().catch(() => {}); await d2.close().catch(() => {}); }
          await canvas.scene.deleteEmbeddedDocuments("Token", [tok.id]); await sorc.delete();
          for (const [k, v] of Object.entries(hedge0)) await game.settings.set("mta20", k, v);
        }
      });
      await check("Sorcery in play: a Path spell from the sheet (Cast window, difficulty level + 4, 1 Willpower, the card), a ritual at its level + 4, and a phenomenon rolling Willpower at level + 3 (M20 Sorcerer pp. 12, 14, 54)", async () => {
        const Sc = await import("/systems/mta20/module/dice/sorcery.mjs");
        const [sorc] = await Actor.implementation.createDocuments([{ name: "Smoke Test Diviner", type: "sorcerer", system: { willpower: { value: 6, max: 6 }, quintessence: 0, attributes: { intelligence: { value: 3 } }, abilities: { occult: { value: 3 } } } }]);
        const [tok] = await place([sorc, 700, 200]);
        const out = [];
        const lastCard = () => game.messages.contents.at(-1);
        const cardDiff = m => Number((m?.content ?? "").replace(/<[^>]+>/g, " ").match(/[Dd]ifficulty\D{0,3}(\d+)/)?.[1]);
        try {
          const made = await sorc.createEmbeddedDocuments("Item", [{ name: "Fortune", type: "path", system: { value: 3, ability: "occult" } },
            { name: "Smoke Ward of Luck", type: "ritual", system: { path: "Fortune", level: 2, boost: "unique", successes: 1 } },
            { name: "Psychokinesis", type: "phenomenon", system: { value: 2 } }]);
          const path = made.find(i => i.type === "path"), rite = made.find(i => i.type === "ritual"), phen = made.find(i => i.type === "phenomenon");
          // A Path spell at level 2 (one Aspect at 2): difficulty 6, 1 Willpower, Intelligence + Occult.
          let n = game.messages.size;
          dice([8, 8, 8]); const p1 = go(Sc.castPath(sorc, path)); const d1 = await dialog(/Fortune/); await sleep(300);
          const asp = d1.element.querySelector('select[name^="aspect."]'); must(asp, "no Aspect in the Path's Cast window");
          asp.value = "2"; asp.dispatchEvent(new Event("change", { bubbles: true })); await sleep(250);
          const sum = d1.element.querySelector("[data-summary]")?.textContent ?? "";
          must(/6/.test(sum.match(/[Dd]ifficulty\D{0,3}\d+/)?.[0] ?? ""), `the window's summary: ${sum.slice(0, 200)}`);
          submit(d1); await p1; await sleep(500);
          let m = game.messages.contents.slice(n).find(x => x.getFlag("mta20", "sorcery")?.path === "Fortune");
          must(m && m.getFlag("mta20", "sorcery").level === 2 && cardDiff(m) === 6 && sorc.system.willpower.value === 5, `Path card: level ${m?.getFlag("mta20", "sorcery")?.level}, difficulty ${cardDiff(m)}, Willpower ${sorc.system.willpower.value}`);
          out.push("Path spell 2: difficulty 6, 1 Willpower");
          // The ritual: its level 2 + 4 = 6, 1 Willpower.
          n = game.messages.size;
          dice([8, 8, 8]); const p2 = go(Sc.castRitual(sorc, rite)); const d2 = await dialog(/Smoke Ward of Luck/); await sleep(300); submit(d2); await p2; await sleep(500);
          m = game.messages.contents.slice(n).find(x => x.getFlag("mta20", "sorcery")?.ritual === "Smoke Ward of Luck");
          must(m && cardDiff(m) === 6 && sorc.system.willpower.value === 4, `ritual card: difficulty ${cardDiff(m)}, Willpower ${sorc.system.willpower.value}`);
          out.push("ritual 2: difficulty 6");
          // The phenomenon at level 2: Willpower 6 dice at 2 + 3 = 5, 1 Willpower.
          n = game.messages.size;
          dice([8, 8, 8, 8, 8, 8]); const p3 = go(Sc.usePhenomenon(sorc, phen)); const d3 = await dialog(/Psychokinesis/); await sleep(300); set(d3, "level", "2"); submit(d3); await p3; await sleep(500);
          m = game.messages.contents.slice(n).find(x => x.getFlag("mta20", "sorcery")?.phenomenon === "Psychokinesis");
          must(m && cardDiff(m) === 5 && sorc.system.willpower.value === 3 && m.rolls?.[0]?.dice?.[0]?.number === 6, `phenomenon card: difficulty ${cardDiff(m)}, Willpower ${sorc.system.willpower.value}, dice ${m?.rolls?.[0]?.dice?.[0]?.number}`);
          out.push("phenomenon 2: 6 dice at 5");
          return out.join("; ");
        } finally { await canvas.scene.deleteEmbeddedDocuments("Token", [tok.id]); await sorc.delete(); }
      });
      await check("Sorcery options: the complications' fields follow their optional rules (Sorcerer pp. 13-15); a specialty box at 4+ (p. 106); phenomena take wound penalties (p. 107)", async () => {
        const Sc = await import("/systems/mta20/module/dice/sorcery.mjs");
        const keys = ["hedgeWitness", "hedgeHanging", "hedgeQuintessence", "hedgeFastCasting"];
        const was = Object.fromEntries(keys.map(k => [k, game.settings.get("mta20", k)]));
        const [sorc] = await Actor.implementation.createDocuments([{ name: "Smoke Test Hedge Options", type: "sorcerer", system: { willpower: { value: 6, max: 6 }, quintessence: 2, attributes: { intelligence: { value: 4 } }, abilities: { occult: { value: 3 } } } }]);
        const out = [];
        try {
          const made = await sorc.createEmbeddedDocuments("Item", [{ name: "Fortune", type: "path", system: { value: 3, ability: "occult" } }, { name: "Psychokinesis", type: "phenomenon", system: { value: 2 } }]);
          const path = made.find(i => i.type === "path"), phen = made.find(i => i.type === "phenomenon");
          const fields = el => ["witnesses", "hang", "quint", "fast"].filter(n => el.querySelector(`[name="${n}"]`));
          for (const k of keys) await game.settings.set("mta20", k, true);
          let p = go(Sc.castPath(sorc, path)); let d = await dialog(/Fortune/); await sleep(300);
          const on = fields(d.element), spec = !!d.element.querySelector('[name="specialty"]');
          await d.close(); await p.catch(() => null);
          must(on.length === 4, `with the rules on, fields shown: ${on.join(", ")}`);
          must(spec, "no specialty box with Intelligence 4");
          for (const k of keys) await game.settings.set("mta20", k, false);
          p = go(Sc.castPath(sorc, path)); d = await dialog(/Fortune/); await sleep(300);
          const off = fields(d.element); await d.close(); await p.catch(() => null);
          must(!off.length, `with the rules off, fields still shown: ${off.join(", ")}`);
          out.push("4 fields on, none off; specialty box at Intelligence 4");
          // Wounded (Injured: −1): a phenomenon rolls Willpower 6 − 1 = 5 dice.
          await sorc.update({ "system.health.bashing": 3 }); await sleep(200);
          const pen = sorc.system.woundPenalty ?? 0;
          const n = game.messages.size;
          dice([8, 8, 8, 8, 8, 8]); p = go(Sc.usePhenomenon(sorc, phen)); d = await dialog(/Psychokinesis/); await sleep(300); submit(d); await p; await sleep(500);
          const m = game.messages.contents.slice(n).find(x => x.getFlag("mta20", "sorcery")?.phenomenon === "Psychokinesis");
          must(pen < 0 && m?.rolls?.[0]?.dice?.[0]?.number === 6 + pen, `wound penalty ${pen}, dice ${m?.rolls?.[0]?.dice?.[0]?.number}`);
          out.push(`phenomenon wounded: ${6 + pen} dice`);
          return out.join("; ");
        } finally { for (const k of keys) await game.settings.set("mta20", k, was[k]); await sorc.delete(); }
      });
      await check("Victorian era in play (a scene set in the Victorian Age): Elegant / Uncanny / Catastrophic at +3 / +4 / +5 with 0 / 1 / 2 Straits and an Elegant botch's 1, the era's labels on the card and in the guardrail note, Finance on the sheet and in the builder, the Victorian prose voice (M20 Victorian Age pp. 120, 130-131)", async () => {
        const E = await import("/systems/mta20/module/era.mjs"), Bk = await import("/systems/mta20/module/rules/books.mjs"), GR = await import("/systems/mta20/module/rules/guardrails.mjs");
        const Ad = await import("/systems/mta20/module/advanced.mjs"), PV = await import("/systems/mta20/module/prose-voice.mjs");
        const sc = canvas.scene, era0 = sc.getFlag("mta20", "era") ?? null, styleKey = Ad.STYLE_KEYS.narration, style0 = Ad.adv(styleKey);
        const made = [], toks = [], out = [];
        let restore = null;
        try {
          Bk.BOOKS.override = new Set(["M20 Sorcerer", "M20 Victorian Age"]);
          // The scene set in the Victorian Age: its labels follow by themselves (and go when it's modern again, below).
          await sc.setFlag("mta20", "era", "victorian"); await sleep(400);
          must(game.mta20.config.castingStyles.vulgar.label !== "Vulgar" && game.mta20.config.abilityLabels.computer !== "Computer", `labels didn't follow the scene: ${game.mta20.config.castingStyles.vulgar.label}, ${game.mta20.config.abilityLabels.computer}`);
          const st = game.mta20.config.castingStyles;
          must(E.isVictorian() && [st.coincidental.base, st.vulgar.base, st.witnessed.base].join() === "3,4,5", `era ${E.isVictorian()}, bases ${[st.coincidental.base, st.vulgar.base, st.witnessed.base]}`);
          must(/Forces 2, Uncanny/.test(GR.checkMagickDifficulty({ spheres: { forces: 2 }, style: "vulgar", claimed: 5 }).note ?? ""), "the guardrail note doesn't name Uncanny");
          // Casting with Forces 2 (Arete 3): each style's difficulty and Straits, from the card.
          const [vm] = await Actor.implementation.createDocuments([{ name: "Smoke Test Gaslight Mage", type: "mage", system: { arete: 3, spheres: { forces: { value: 2 } }, willpower: { value: 5, max: 5 } } }]); made.push(vm);
          toks.push(...await place([vm, 800, 200]));
          const cast = async (style, faces) => {
            const n = game.messages.size; dice(faces); const p = go(R.castMagick(vm)); const d = await dialog(/Cast Magick/);
            set(d, "sphere.forces", 2); const r = d.element.querySelector(`[name=style][value=${style}]`); must(r, `no ${style} style`); r.checked = true; r.dispatchEvent(new Event("change", { bubbles: true }));
            submit(d); await p; await sleep(700);
            const m = game.messages.contents.slice(n).find(x => x.flags.mta20?.kind === "magick");
            const plain = (m?.content ?? "").replace(/<[^>]+>/g, " ");
            const shown = document.querySelector(`[data-message-id="${m?.id}"]`)?.textContent ?? "";
            return { diff: Number(plain.match(/[Dd]ifficulty\D{0,3}(\d+)/)?.[1]), straits: Number(plain.match(/Paradox gained:?\s*(\d+)/)?.[1] ?? 0), shown, m };
          };
          for (const [style, diff, straits, label] of [["coincidental", 5, 0, "Elegant"], ["vulgar", 6, 1, "Uncanny"], ["witnessed", 7, 2, "Catastrophic"]]) {
            const c = await cast(style, [9, 9, 9]);
            must(c.diff === diff && c.straits === straits, `${label}: difficulty ${c.diff} (want ${diff}), Straits ${c.straits} (want ${straits})`);
            must(c.shown.includes(label) && (!straits || /Straits/.test(c.shown)) && !/Paradox/.test(c.shown), `${label} card reads: ${c.shown.replace(/\s+/g, " ").slice(0, 200)}`);
            out.push(`${label} ${diff}/${straits}`);
          }
          const b = await cast("coincidental", [1, 1, 1]);
          must(b.straits === 1, `an Elegant botch gave ${b.straits} Straits`); out.push("Elegant botch 1");
          // Finance takes Computer's place: on the sheet and in the builder's Abilities step (p. 120).
          await vm.sheet.render({ force: true }); await sleep(900);
          const sheetText = vm.sheet.element.textContent; await vm.sheet.close();
          must(sheetText.includes("Finance") && !/\bComputer\b/.test(sheetText), "the sheet doesn't show Finance in Computer's place");
          // The builder's affiliations are the era's: Traditions, the Order of Reason's Conventions (Technocratic, Enlightenment) and the Crafts.
          {
            const Cr = await import("/systems/mta20/module/rules/creation.mjs");
            const { CharacterBuilder } = await import("/systems/mta20/module/apps/builder.mjs");
            const bb = new CharacterBuilder(); await bb.render({ force: true }); await sleep(700);
            try {
              const opts = [...bb.element.querySelectorAll('select[data-bind="affiliation"] option')].map(o => o.value).filter(Boolean);
              must(["Ahl-i-Batin", "Sahajiya", "Guild of Electrodyne Engineers", "Void Seekers", "Bata'a", "Hollow Ones"].every(n => opts.includes(n)) && !opts.some(n => ["Virtual Adepts", "Society of Ether", "Iteration X", "Orphans"].includes(n)), `affiliations offered: ${opts.join(", ")}`);
              const sel = bb.element.querySelector('select[data-bind="affiliation"]'); sel.value = "Void Seekers"; sel.dispatchEvent(new Event("change", { bubbles: true })); await sleep(300);
              must(bb.spec.technocratic && ["spirit", "correspondence", "prime"].includes(bb.spec.affinity), `a Convention: technocratic ${bb.spec.technocratic}, affinity ${bb.spec.affinity}`);
              bb.step = "magick"; await bb.render(); await sleep(400);
              must(bb.element.textContent.includes(game.i18n.localize("MTA20.Builder.P.Enlightenment")), "a Convention's builder doesn't say Enlightenment");
              // The Batini can't learn Entropy (p. 48): a dot of it is an error in the Rules check.
              bb.step = "concept"; await bb.render(); await sleep(400);
              const sel2 = bb.element.querySelector('select[data-bind="affiliation"]'); sel2.value = "Ahl-i-Batin"; sel2.dispatchEvent(new Event("change", { bubbles: true })); await sleep(300);
              bb.step = "magick"; await bb.render(); await sleep(400);
              bb.element.querySelector('[data-path="spheres.entropy"] [data-value="1"]').click(); await sleep(400);
              const bad = [...bb.element.querySelectorAll(".mta-issues.bad li")].map(x => x.textContent);
              must(bad.some(e => /cannot learn Entropy/.test(e)), `no Entropy error for a Batini: ${bad.join(" | ")}`);
            } finally { await bb.close(); }
            // The Character Generator offers the era's factions too: no modern-only ones; a random Technocrat is a Convention.
            {
              const { CharacterGenerator } = await import("/systems/mta20/module/apps/generator.mjs");
              const g = new CharacterGenerator(); g.inputs.type = "mage"; await g.render({ force: true }); await sleep(700);
              try {
                const affOpts = () => [...g.element.querySelectorAll('select[data-field="affiliation"] option')].map(o => o.value).filter(Boolean);
                const mageOpts = affOpts(), modernOnly = ["Virtual Adepts", "Society of Ether", "Cult of Ecstasy", "Celestial Chorus", "Dreamspeakers", "Euthanatos", "Iteration X", "Orphans", "Disparate / Other"];
                must(mageOpts.includes("Sahajiya") && mageOpts.includes("Bata'a") && !mageOpts.some(n => modernOnly.includes(n) || Cr.isTechnocratic(n)), `the generator's mage factions: ${mageOpts.join(", ")}`);
                g.inputs.type = "technocrat"; g.inputs.affiliation = ""; await g.render(); await sleep(500);
                const techOpts = affOpts();
                must(techOpts.length === Cr.VICTORIAN_CONVENTIONS.length && techOpts.every(n => Cr.VICTORIAN_CONVENTIONS.includes(n)), `the generator's Technocrat factions: ${techOpts.join(", ")}`);
                g.result = null; g.element.querySelector('[data-action="random"]').click();
                for (let i = 0; i < 40 && !g.result; i++) await sleep(150);
                must(Cr.VICTORIAN_CONVENTIONS.includes(g.result?.spec.affiliation) && g.result.spec.technocratic, `a random Technocrat: ${g.result?.spec.affiliation}, technocratic ${g.result?.spec.technocratic}`);
                // A name given is kept (a homebrew faction); a modern-only one too, with a warning that the era doesn't have it.
                const roll = async (type, name) => { g.inputs.type = type; g.inputs.affiliation = name; await g.render(); await sleep(300); g.result = null; g.element.querySelector('[data-action="random"]').click(); for (let i = 0; i < 40 && !g.result; i++) await sleep(150); return g.result?.spec; };
                must((await roll("mage", "Smoke Homebrew Coven"))?.affiliation === "Smoke Homebrew Coven", "a homebrew faction was replaced");
                const warned = []; const w0 = ui.notifications.warn; ui.notifications.warn = (m, o) => { warned.push(String(m)); return w0.call(ui.notifications, m, o); };
                let va; try { va = await roll("mage", "Virtual Adepts"); } finally { ui.notifications.warn = w0; }
                must(va?.affiliation === "Virtual Adepts" && warned.some(m => /isn't a Victorian Age faction/.test(m)), `a modern-only faction: ${va?.affiliation}, warned ${warned.join(" | ")}`);
              } finally { await g.close(); }
              out.push("the generator's factions too");
            }
            // On the sheet: raising a Batini's Entropy warns.
            const warned = []; const warn0 = ui.notifications.warn;
            ui.notifications.warn = (m, o) => { warned.push(String(m)); return warn0.call(ui.notifications, m, o); };
            try {
              const [bat] = await Actor.implementation.createDocuments([{ name: "Smoke Test Batini", type: "mage", system: { arete: 2, identity: { affiliation: "Ahl-i-Batin" } } }]); made.push(bat);
              await bat.update({ "system.spheres.entropy.value": 1 }); await sleep(200);
            } finally { ui.notifications.warn = warn0; }
            must(warned.some(m => /cannot learn Entropy/.test(m)), `no warning on the sheet: ${warned.join(" | ")}`);
            // The compendium's Victorian factions agree with the built-in list (names and Affinity Spheres).
            const pack = game.packs.get("mta-compendium.vic-factions");
            if (pack) {
              const idx = await pack.getIndex({ fields: ["type", "system.affinity"] });
              const diff = [];
              for (const e of idx.filter(x => x.type === "affiliation")) {
                const ours = Cr.VICTORIAN_AFFINITY[e.name], theirs = e.system?.affinity ?? [];
                if (ours === undefined) diff.push(`${e.name}: not in the builder's list`);
                else if ((ours ?? []).slice().sort().join() !== [...theirs].sort().join()) diff.push(`${e.name}: builder ${ours ?? "any"} / compendium ${theirs.join("/") || "any"}`);
              }
              must(!diff.length, `vic-factions disagrees: ${diff.join("; ")}`);
            }
            out.push("the era's affiliations in the builder");
          }
          // The builder walked for a Victorian Hermetic: same template (15 freebies, M20 VA p. 118), Finance 2 among her Knowledges.
          const h = await builderWalk({ kind: "mage", concept: { name: "Smoke Walk Hermetic", concept: "Museum scholar", nature: "Pedagogue", demeanor: "Traditionalist", affiliation: "Order of Hermes", essence: "Pattern", affinity: "forces" },
            attributes: { strength: 3, dexterity: 4, stamina: 3, charisma: 3, manipulation: 2, appearance: 3, perception: 2, intelligence: 2, wits: 2 },
            abilities: { alertness: 3, athletics: 3, awareness: 3, brawl: 3, empathy: 1, craft: 3, meditation: 3, stealth: 3, occult: 3, medicine: 2, computer: 2 },
            backgrounds: [["Avatar", 3], ["Mentor", 2], ["Resources", 3]], willpower: 7, arete: 3, spheres: { forces: 3, prime: 2, correspondence: 1 } });
          made.push(h.actor);
          must(h.actor.system.abilities.computer.value === 2 && game.mta20.config.abilityLabels.computer === "Finance", "Finance didn't come through the builder");
          const { CharacterBuilder } = await import("/systems/mta20/module/apps/builder.mjs");
          const bw = new CharacterBuilder(); bw.step = "abilities"; await bw.render({ force: true }); await sleep(700);
          const bt = bw.element.textContent; await bw.close();
          must(bt.includes("Finance") && !/\bComputer\b/.test(bt), "the builder's Abilities step doesn't show Finance");
          out.push("Finance on the sheet and in the builder");
          // The table's prose: the Victorian voice when the Storyteller has no house style of their own; a narration runs with it.
          await Ad.setAdvanced(styleKey, "");
          must(Ad.houseStyle("narration").includes(PV.VICTORIAN_VOICE.slice(0, 60)), "narration isn't in the Victorian voice");
          if (window.MOCK) {
            const N = await import("/systems/mta20/module/apps/narrate.mjs"), G = await import("/systems/mta20/module/apps/generator.mjs");
            const n = game.messages.size; await N.narrate(b.m); await sleep(800);
            must(game.messages.contents.slice(n).some(m => /Vex came in low/.test(m.content)), "no Victorian narration posted");
            // The Character Generator in the era: a Victorian Hermetic with Finance (the computer key).
            const { spec } = await G.aiCharacter({ type: "mage", description: "A Hermetic scholar at the British Museum" });
            must(spec.name === "Lavinia Ashcombe" && spec.abilities.computer === 2 && spec.affiliation === "Order of Hermes", `generated: ${spec.name}, Finance ${spec.abilities.computer}, ${spec.affiliation}`);
            out.push("Victorian narration and generator");
          }
          // Back to the world's era: the modern labels and Computer return.
          if (!era0) {
            await sc.unsetFlag("mta20", "era"); await sleep(400);
            must(!E.isVictorian() && game.mta20.config.castingStyles.vulgar.label !== game.i18n.localize("MTA20.Era.Style.vulgar") && game.mta20.config.abilityLabels.computer !== game.i18n.localize("MTA20.Era.Finance"), `the era's labels stayed: ${game.mta20.config.castingStyles.vulgar.label}, ${game.mta20.config.abilityLabels.computer}`);
            out.push("labels follow the scene there and back");
          }
          return out.join("; ");
        } finally {
          await Ad.setAdvanced(styleKey, style0);
          if (era0) await sc.setFlag("mta20", "era", era0); else await sc.unsetFlag("mta20", "era");
          Bk.BOOKS.override = null;
          if (toks.length) await sc.deleteEmbeddedDocuments("Token", toks.map(t => t.id));
          if (made.length) await Actor.implementation.deleteDocuments(made.map(a => a.id));
        }
      });
      await check("Magick: a botch (Paradox 1 + highest)", async () => {
        dice([1]); const p = go(R.castMagick(mage)); const d = await dialog(/Cast Magick/);
        set(d, "sphere.forces", 3); const v = d.element.querySelector("[name=style][value=vulgar]"); v.checked = true; v.dispatchEvent(new Event("change", { bubbles: true }));
        submit(d); await p; await sleep(800);
        // The casting card, not the "Reality pushes back" card a botch adds after it.
        const cast = game.messages.contents.slice(-4).reverse().find(m => m.flags.mta20?.kind === "magick");
        must(cast?.flags.mta20?.botch, "not a botch"); must(/Paradox gained:?\s*4/.test(text(cast)), `Paradox line: ${text(cast).match(/Paradox gained[^.]*/)?.[0]}`);
        return "botch: 4 Paradox";
      });
      await check("Magick: an extended ritual counts successes", async () => {
        dice([9]); const p = go(R.castMagick(mage)); const d = await dialog(/Cast Magick/);
        set(d, "sphere.forces", 2); set(d, "extended", true); set(d, "target", 6); submit(d); await p; await sleep(500);
        must(/Extended:\s*3\s*\/\s*6/.test(text(lastMsg())), `no progress line: ${text(lastMsg()).slice(0, 160)}`); must(/Continue Ritual/.test(lastMsg().content), "no Continue button");
        return "3 / 6, continue offered";
      });
      await check("Magick: a talisman casts with its own Arete", async () => {
        const [tal] = await mage.createEmbeddedDocuments("Item", [{ name: "Smoke Talisman", type: "wonder", system: { kind: "talisman", rating: 3, arete: 5, spheres: { forces: 2 } } }]);
        dice([9]); const p = go(R.useWonder(mage, tal)); const d = await dialog(/Cast Magick/); set(d, "sphere.forces", 2); submit(d); await p; await sleep(500);
        must(/Smoke Talisman's Arete/.test(text(lastMsg())), "pool isn't the talisman's Arete"); must(lastMsg().flags.mta20?.successes === 5, `successes ${lastMsg().flags.mta20?.successes}`);
        // A casting through a Wonder isn't remembered as the caster's own improvised Effect (which would cast with their Arete).
        must(!(mage.getFlag("mta20", "improvised") ?? []).some(e => e.title === "Smoke Talisman"), "the talisman's casting was saved as the mage's improvised Effect");
        return "5 dice from the talisman, not remembered as improvised";
      });

      /* ---------- characters ---------- */
      await check("Characters: builder, and every actor type's sheet", async () => {
        game.mta20.builder(); await sleep(2500);
        const b = [...foundry.applications.instances.values()].find(a => /builder/i.test(a.constructor.name)); must(b?.element?.isConnected, "no builder"); await b.close();
        const made = await Actor.implementation.createDocuments(Object.keys(CONFIG.Actor.dataModels).map(t => ({ name: `Smoke Test ${t}`, type: t })));
        try { for (const a of made) { await a.sheet.render({ force: true }); await sleep(900); must(a.sheet.element?.isConnected, `${a.type} sheet`); await a.sheet.close(); } }
        finally { await Actor.implementation.deleteDocuments(made.map(a => a.id)); }
        return `builder + ${made.length} actor types`;
      });
      // The Character Builder walked end to end through its own controls: each step filled with legal picks (M20 pp. 249-257;
      // M20 Sorcerer pp. 104-105), no errors in its Rules check, every freebie spent, and the actor it makes.
      const builderWalk = async (plan) => {
        const { CharacterBuilder } = await import("/systems/mta20/module/apps/builder.mjs");
        const b = new CharacterBuilder(); await b.render({ force: true }); await sleep(700);
        const el = () => b.element, settle = () => sleep(220);
        const change = async (q, v) => { const x = el().querySelector(q); must(x, `builder: no ${q} on ${b.step}`); if (x.type === "checkbox") x.checked = !!v; else x.value = v; x.dispatchEvent(new Event("change", { bubbles: true })); await settle(); };
        const bind = (path, v) => change(`[data-bind="${path}"]`, v);
        const dot = async (path, v) => { const d = el().querySelector(`[data-path="${path}"] [data-value="${v}"]`); must(d, `builder: no ${path} dot ${v} on ${b.step}`); if (!d.classList.contains("on") || el().querySelector(`[data-path="${path}"] [data-value="${v + 1}"].on`)) d.click(); await settle(); };
        const add = async (list, name, value) => { const btn = el().querySelector(`[data-action="addCustom"][data-list="${list}"]`); must(btn, `builder: no add row for ${list}`); const row = btn.closest(".mta-add-row");
          const n = row.querySelector("input[data-name], select[data-name]"); n.value = name; const vIn = row.querySelector("input[data-value]"); if (vIn && value != null) vIn.value = value; btn.click(); await settle();
          // A row added without a number (Backgrounds start at one dot): its dots set the rating.
          if (!vIn && value > 1) await dot(`${list}.${b.spec[list].length - 1}.value`, value); };
        const next = async () => { el().querySelector('[data-action="next"]').click(); await settle(); };
        const visited = [];
        try {
          if (plan.kind !== "mage") await change("select[data-kind-select]", plan.kind);
          for (const [k, v] of Object.entries(plan.concept)) await bind(k, v);
          visited.push(b.step); await next();
          for (const [k, v] of Object.entries(plan.attributes)) await dot(`attributes.${k}`, v);
          visited.push(b.step); await next();
          for (const [k, v] of Object.entries(plan.abilities)) await dot(`abilities.${k}`, v);
          visited.push(b.step); await next();
          for (const [n, v] of plan.backgrounds) await add("backgrounds", n, v);
          await dot("willpower", plan.willpower);
          visited.push(b.step); await next();
          if (plan.kind === "mage") {
            if (plan.enlightenment) must(el().textContent.includes(game.i18n.localize("MTA20.Builder.P.Enlightenment")), "a Technocrat's builder doesn't say Enlightenment");
            await dot("arete", plan.arete);
            for (const [k, v] of Object.entries(plan.spheres)) await dot(`spheres.${k}`, v);
          } else for (const [n, v] of plan.paths) await add("paths", n, v);
          visited.push(b.step); await next();
          for (const [k, v] of Object.entries(plan.focus ?? {})) await bind(k, v);
          visited.push(b.step); await next();
          must(b.step === "review", `ended on ${b.step}, not the review`);
          const bad = [...el().querySelectorAll(".mta-issues.bad li")].map(x => x.textContent);
          must(!bad.length, `the Rules check has errors: ${bad.join(" | ")}`);
          must(el().querySelector(".mta-budget .big")?.textContent.trim() === "0", `freebies left: ${el().querySelector(".mta-budget .big")?.textContent}`);
          const n0 = game.actors.size;
          el().querySelector('[data-action="finish"]').click();
          for (let i = 0; i < 60 && game.actors.size === n0; i++) await sleep(150);
          const actor = game.actors.getName(plan.concept.name);
          must(actor, `no actor ${plan.concept.name} was made`);
          for (const a of [...foundry.applications.instances.values()]) if (a.document === actor) await a.close();
          return { actor, visited };
        } finally { if (b.rendered) await b.close(); }
      };
      await check("Builder walk: a Tradition mage (Verbenae), a Technocrat (Iteration X, Enlightenment) and a Sorcerer (Paths; a ritual on the sheet), each step filled, no rules errors, every freebie spent, the actor matches", async () => {
        const Bk = await import("/systems/mta20/module/rules/books.mjs");
        const made = [], out = [];
        try {
          Bk.BOOKS.override = new Set(["M20 Sorcerer", "M20 Victorian Age"]);
          // A Verbena: 7/5/3, 13/9/5, 7 Backgrounds (Avatar 3), Arete 3, Spheres Life 3 Forces 2 Spirit 1, Willpower 7: 15 freebies.
          const m = await builderWalk({ kind: "mage", concept: { name: "Smoke Walk Verbena", concept: "Herbalist", nature: "Caregiver", demeanor: "Loner", affiliation: "Verbenae", essence: "Dynamic", affinity: "life" },
            attributes: { strength: 3, dexterity: 4, stamina: 3, charisma: 3, manipulation: 2, appearance: 3, perception: 2, intelligence: 2, wits: 2 },
            abilities: { alertness: 3, athletics: 3, awareness: 3, brawl: 3, empathy: 1, craft: 3, meditation: 3, stealth: 3, occult: 3, medicine: 2, cosmology: 2 },
            backgrounds: [["Avatar", 3], ["Mentor", 2], ["Resources", 3]], willpower: 7, arete: 3, spheres: { life: 3, forces: 2, spirit: 1 },
            focus: { "focus.paradigm": "All things are alive and connected.", "focus.practice": "Witchcraft", "focus.instruments": "Herbs, blood, a knife" } });
          made.push(m.actor); const ms = m.actor.system;
          must(m.visited.join(",") === "concept,attributes,abilities,advantages,magick,focus", `steps: ${m.visited}`);
          must(ms.arete === 3 && ms.spheres.life.value === 3 && ms.spheres.forces.value === 2 && ms.attributes.dexterity.value === 4 && ms.abilities.occult.value === 3 && ms.willpower.max === 7 && ms.wheel.quintessence === 3 && !ms.technocratic && ms.identity.affiliation === "Verbenae",
            `Verbena traits: ${JSON.stringify({ arete: ms.arete, life: ms.spheres.life.value, q: ms.wheel.quintessence, wp: ms.willpower.max })}`);
          must(m.actor.items.find(i => i.type === "background" && /^Avatar/i.test(i.name))?.system.value === 3, `the Avatar background didn't come through: ${m.actor.items.filter(i => i.type === "background").map(i => `${i.name} ${i.system.value}`)}`);
          out.push("Verbena");
          // A Technocrat: Iteration X marks it so; Forces 3 Matter 2 Time 1 (its Affinity Forces).
          const t = await builderWalk({ kind: "mage", enlightenment: true, concept: { name: "Smoke Walk Technocrat", concept: "Field engineer", nature: "Architect", demeanor: "Director", affiliation: "Iteration X", essence: "Pattern", affinity: "forces" },
            attributes: { strength: 2, dexterity: 3, stamina: 3, charisma: 2, manipulation: 2, appearance: 2, perception: 3, intelligence: 4, wits: 3 },
            abilities: { technology: 3, research: 3, firearms: 3, drive: 2, computer: 3, science: 3, academics: 3, investigation: 2, law: 2, alertness: 3, athletics: 2 },
            backgrounds: [["Avatar", 2], ["Requisitions", 3], ["Allies", 2]], willpower: 8, arete: 3, spheres: { forces: 3, matter: 2, time: 1 } });
          made.push(t.actor);
          must(t.actor.system.technocratic && t.actor.system.spheres.forces.value === 3 && t.actor.system.identity.affiliation === "Iteration X", "the Technocrat isn't one");
          out.push("Technocrat");
          // A Sorcerer: 6/4/3, 11/7/4, 5 Backgrounds, Divination 3 and Conjuration 3 (one Numina dot over: 7), 21 freebies.
          const sc = await builderWalk({ kind: "sorcerer", concept: { name: "Smoke Walk Sorcerer", concept: "Antiquarian", nature: "Scholar", demeanor: "Curmudgeon" },
            attributes: { strength: 2, dexterity: 3, stamina: 2, charisma: 2, manipulation: 2, appearance: 2, perception: 3, intelligence: 4, wits: 3 },
            abilities: { occult: 3, academics: 3, investigation: 3, esoterica: 2, alertness: 3, awareness: 2, empathy: 2, athletics: 2, research: 3, meditation: 1 },
            backgrounds: [["Library", 2], ["Mentor", 3], ["Resources", 2]], willpower: 8, paths: [["Divination", 3], ["Conjuration", 3]] });
          made.push(sc.actor);
          const paths = sc.actor.items.filter(i => i.type === "path");
          must(sc.actor.type === "sorcerer" && paths.length === 2 && paths.find(p => p.name === "Divination")?.system.value === 3 && sc.actor.system.willpower.max === 8, `sorcerer: ${sc.actor.type}, ${paths.map(p => `${p.name} ${p.system.value}`)}`);
          // Rituals go on the sheet (the builder says so): one at level 1 of Divination, and the sheet shows it.
          await sc.actor.createEmbeddedDocuments("Item", [{ name: "Smoke Rite of the Open Eye", type: "ritual", system: { path: "Divination", level: 1 } }]);
          await sc.actor.sheet.render({ force: true }); await sleep(900);
          must(sc.actor.sheet.element.textContent.includes("Smoke Rite of the Open Eye"), "the ritual isn't on the sorcerer's sheet"); await sc.actor.sheet.close();
          out.push("Sorcerer");
          return out.join(", ");
        } finally { Bk.BOOKS.override = null; if (made.length) await Actor.implementation.deleteDocuments(made.map(a => a.id)); }
      });
      await check("Settings: the system's settings grouped by purpose; only the everyday ones until Show advanced settings is ticked, then all of them (nothing removed or changed)", async () => {
        const L = await import("/systems/mta20/module/settings-layout.mjs");
        const was = game.settings.get("mta20", "showAdvancedSettings");
        const sc = game.settings.sheet; await sc.render({ force: true }); await sleep(1500);
        try {
          const row = k => sc.element.querySelector(`[name="mta20.${k}"], button[data-key="mta20.${k}"]`)?.closest(".form-group");
          const shown = k => { const r = row(k); return !!r && getComputedStyle(r).display !== "none"; };
          if (!was) {
            must(shown("era") && shown("autoParadox") && row("cameraMarkers") && !shown("cameraMarkers") && !shown("mapMinSquares"), `without the switch: era ${shown("era")}, camera markers ${shown("cameraMarkers")}`);
            const heads = [...sc.element.querySelectorAll("h3.mta-settings-group")].filter(h => !h.hidden).map(h => h.textContent);
            must(heads.includes(game.i18n.localize("MTA20.SettingsGroups.rules")) && heads.includes(game.i18n.localize("MTA20.SettingsGroups.start")), `headings: ${heads.join(", ")}`);
          }
          const box = sc.element.querySelector('[name="mta20.showAdvancedSettings"]'); must(box, "no Show advanced settings switch");
          box.checked = true; box.dispatchEvent(new Event("change", { bubbles: true })); await sleep(300);
          must(shown("cameraMarkers") && shown("mapMinSquares") && shown("era"), "the switch doesn't show the advanced settings");
          box.checked = false; box.dispatchEvent(new Event("change", { bubbles: true })); await sleep(300);
          must(!shown("cameraMarkers") && shown("era"), "unticking doesn't hide them again");
          // A search finds an advanced setting even with the switch off.
          const find = sc.element.querySelector("[data-setting-find]");
          if (find) {
            find.value = row("mapMinSquares").querySelector("label")?.textContent.trim().slice(0, 14) ?? "map"; find.dispatchEvent(new Event("input", { bubbles: true })); await sleep(300);
            must(shown("mapMinSquares"), "a search doesn't find an advanced setting");
            find.value = ""; find.dispatchEvent(new Event("input", { bubbles: true })); await sleep(200);
          }
          must(L.EVERYDAY.size <= 16, `${L.EVERYDAY.size} everyday settings`);
          return `${L.EVERYDAY.size} everyday; the rest behind the switch`;
        } finally { await sc.close(); }
      });
      await check("Start here: five steps (install, make a character, roll, cast, fight), each linked to its help page and named with its video chapter, in the welcome window and the help window", async () => {
        const Hp = await import("/systems/mta20/module/help/help.mjs");
        must(Hp.START_HERE.length === 5, "not five steps");
        const W = (await import("/systems/mta20/module/ai/settings.mjs")).WelcomeApp;
        const w = new W(); await w.render({ force: true }); await sleep(800);
        try {
          const items = [...w.element.querySelectorAll(".mta20-start-here li")];
          must(items.length === 5 && items.every(li => li.querySelector("[data-mta-help]")) && items.every(li => /Video: .+ at \d+:\d\d/.test(li.textContent)), `welcome: ${items.length} steps`);
          const pages = items.map(li => li.querySelector("[data-mta-help]").dataset.mtaHelp);
          must(pages.join() === "setup,builder,rolling,casting,combat", `pages: ${pages}`);
        } finally { await w.close(); }
        await Hp.openHelp(null); await sleep(600);
        const hw = Hp.HelpWindow.instance;
        try { must(hw?.element?.querySelectorAll(".mta20-start-here li").length === 5, "no Start here in the help window's page list"); } finally { await hw?.close(); }
        return "5 steps in both";
      });
      await check("Phone width: the character sheet and the Cast Magick dialog at 400px stack to one column, no sideways scrolling, 44px dots (and at full width they don't)", async () => {
        const sheet = mage.sheet; await sheet.render({ force: true, position: { width: 860, height: 820 } }); await sleep(900);
        const cols = el => getComputedStyle(el).gridTemplateColumns.split(" ").filter(Boolean).length;
        const wide = sheet.element.querySelector(".mta-columns.three"); must(wide && cols(wide) === 3, `at 860px the traits aren't three columns (${wide && cols(wide)})`);
        const out = [];
        try {
          sheet.setPosition({ width: 400 }); await sleep(500);
          const tabs = [...sheet.element.querySelectorAll(".mta-tabs [data-tab]")].map(a => a.dataset.tab);
          for (const tab of tabs) {
            sheet.changeTab(tab, "primary"); await sleep(250);
            const body = sheet.element.querySelector(`.mta-tab-body[data-tab="${tab}"]`); if (!body) continue;
            must(body.scrollWidth <= body.clientWidth + 2, `${tab} tab scrolls sideways at 400px (${body.scrollWidth} > ${body.clientWidth})`);
          }
          sheet.changeTab("traits", "primary"); await sleep(250);
          must(cols(sheet.element.querySelector(".mta-columns.three")) === 1, "traits aren't one column at 400px");
          const dots = [...sheet.element.querySelector(".mta-trait .mta-dots").querySelectorAll(".mta-dot")].map(d => d.getBoundingClientRect());
          must(dots[1].left - dots[0].left >= 43, `dots ${Math.round(dots[1].left - dots[0].left)}px apart (want 44)`);
          out.push(`sheet: ${tabs.length} tabs fit`);
        } finally { await sheet.close(); }
        const p = go(R.castMagick(mage)); const d = await dialog(/Cast Magick/);
        try {
          d.setPosition({ width: 400 }); await sleep(500);
          const c = d.element.querySelector(".window-content");
          must(c.scrollWidth <= c.clientWidth + 2, `the Cast Magick dialog scrolls sideways at 400px (${c.scrollWidth} > ${c.clientWidth})`);
          const ins = d.element.querySelector(".mta-sphere-inputs"); must(ins && cols(ins) <= 2, "Sphere inputs aren't stacked");
          out.push("Cast Magick fits");
        } finally { await d.close(); await p.catch(() => {}); }
        return out.join("; ");
      });
      await check("Accessibility: dot ratings are sliders (\"Forces 3 of 5\"), arrow keys set them and keep focus, Enter adds one and stops at the top; icon buttons have names; the roll card's dice say what they are", async () => {
        const sheet = mage.sheet; await sheet.render({ force: true }); await sleep(900);
        try {
          sheet.changeTab("magick", "primary"); await sleep(300);
          const row = () => sheet.element.querySelector('.mta-dots[data-path="system.spheres.forces.value"]');
          must(row()?.getAttribute("role") === "slider", "Forces isn't a slider");
          must(/Forces 3 of 5/.test(row().getAttribute("aria-valuetext") ?? ""), `Forces reads "${row().getAttribute("aria-valuetext")}"`);
          const unnamed = [...sheet.element.querySelectorAll("[role=slider]")].filter(r => !r.getAttribute("aria-label")).length;
          must(!unnamed, `${unnamed} sliders have no name`);
          row().focus(); row().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
          for (let i = 0; i < 30 && mage.system.spheres.forces.value !== 4; i++) await sleep(100);
          must(mage.system.spheres.forces.value === 4, `ArrowRight left Forces at ${mage.system.spheres.forces.value}`);
          await sleep(400); must(document.activeElement === row(), "focus didn't come back to Forces after the redraw");
          row().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
          for (let i = 0; i < 30 && mage.system.spheres.forces.value !== 3; i++) await sleep(100);
          must(mage.system.spheres.forces.value === 3, "ArrowLeft didn't take Forces back to 3");
          // Enter (or Space) on a full row stays at the top: it never wraps round and clears the rating.
          await mage.update({ "system.spheres.forces.value": 5 }); await sleep(500);
          row().focus(); row().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); await sleep(600);
          must(mage.system.spheres.forces.value === 5, `Enter on a full Forces row changed it to ${mage.system.spheres.forces.value}`);
          row().dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true })); await sleep(600);
          must(mage.system.spheres.forces.value === 5, `Space on a full Forces row changed it to ${mage.system.spheres.forces.value}`);
          await mage.update({ "system.spheres.forces.value": 3 }); await sleep(500);
          row().focus(); row().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
          for (let i = 0; i < 30 && mage.system.spheres.forces.value !== 4; i++) await sleep(100);
          must(mage.system.spheres.forces.value === 4, `Enter on Forces 3 left it at ${mage.system.spheres.forces.value}`);
          await mage.update({ "system.spheres.forces.value": 3 }); await sleep(500);
          const iconOnly = [...sheet.element.querySelectorAll("a, button")].filter(b => b.offsetParent && !b.textContent.trim() && !b.getAttribute("aria-label"));
          must(!iconOnly.length, `icon-only controls with no name: ${iconOnly.slice(0, 4).map(b => b.outerHTML.slice(0, 80)).join(" | ")}`);
          must(sheet.element.getAttribute("aria-label") || sheet.element.querySelector(".window-title")?.textContent, "the sheet window has no title");
        } finally { await sheet.close(); }
        dice([8]); const p = go(R.rollTrait(mage, { first: "attribute.dexterity", second: "ability.athletics", direct: true }));
        const d = await dialog(/Roll Dice/); submit(d); await p; await sleep(500);
        const li = document.querySelector(`#chat [data-message-id="${lastMsg().id}"], .chat-log [data-message-id="${lastMsg().id}"]`);
        const die = li?.querySelector(".mta-die"); must(die, "no die in the chat card");
        must(/success/.test(die.getAttribute("aria-label") ?? ""), `the die reads "${die.getAttribute("aria-label")}"`);
        return `Forces slider, keys, focus; die "${die.getAttribute("aria-label")}"`;
      });
      await check("Touch and phone mode: off by default (no bar, no gestures); on, one finger pans the map, two pinch to zoom, a double tap opens a sheet, a long press right-clicks (clears a dot row) and a swipe changes tab; on a phone the bar opens the sheet, chat and map tools; off again leaves nothing", async () => {
        const Tm = await import("/systems/mta20/module/touch.mjs");
        const S = (k, v) => game.settings.set("mta20", k, v);
        must(game.settings.settings.get("mta20.touchMode")?.default === false, "touchMode isn't off by default");
        const wasOn = game.settings.get("mta20", "touchMode");
        if (wasOn) await S("touchMode", false);
        must(!document.body.classList.contains("mta20-touch") && !document.getElementById("mta20-touchbar") && !Tm._test.listening(), "touch mode left something behind while off");
        const board = document.querySelector("#board");
        const ptr = (type, el, x, y, id = 1) => el.dispatchEvent(new PointerEvent(type, { pointerType: "touch", pointerId: id, isPrimary: id === 1, clientX: x, clientY: y, bubbles: true, cancelable: true }));
        const rect = board.getBoundingClientRect();
        const emptyAt = () => { for (let y = rect.top + 60; y < rect.bottom - 60; y += 30) for (let x = rect.left + 60; x < rect.right - 60; x += 30) { const p = canvas.canvasCoordinatesFromClient({ x, y }); if (!canvas.tokens.placeables.some(t => t.bounds.contains(p.x, p.y))) return [x, y]; } return null; };
        const out = [];
        let sheet;
        try {
          await S("touchMode", true); await sleep(300);
          must(document.body.classList.contains("mta20-touch") && Tm._test.listening(), "touch mode didn't turn on");
          canvas.tokens.activate();
          const e = emptyAt(); must(e, "no empty map to touch");
          const before = { x: canvas.stage.pivot.x, y: canvas.stage.pivot.y };
          ptr("pointerdown", board, e[0], e[1]); for (let i = 1; i <= 6; i++) ptr("pointermove", board, e[0] + i * 12, e[1] + i * 8); ptr("pointerup", board, e[0] + 72, e[1] + 48);
          await sleep(100); must(Math.abs(canvas.stage.pivot.x - before.x) > 20, `one finger didn't pan (pivot ${Math.round(before.x)} → ${Math.round(canvas.stage.pivot.x)})`); out.push("pan");
          const e2 = emptyAt(); must(e2, "no empty map to pinch on");
          const s0 = canvas.stage.scale.x, cx = e2[0] + 40, cy = e2[1];
          ptr("pointerdown", board, cx - 40, cy, 1); ptr("pointerdown", board, cx + 40, cy, 2);
          for (let i = 1; i <= 6; i++) { ptr("pointermove", board, cx - 40 - i * 10, cy, 1); ptr("pointermove", board, cx + 40 + i * 10, cy, 2); }
          ptr("pointerup", board, cx - 100, cy, 1); ptr("pointerup", board, cx + 100, cy, 2); await sleep(100);
          must(canvas.stage.scale.x > s0 * 1.3 || canvas.stage.scale.x >= (CONFIG.Canvas?.maxZoom ?? 3) - 0.01, `pinch didn't zoom (${s0.toFixed(2)} → ${canvas.stage.scale.x.toFixed(2)})`); out.push("pinch");
          // Lock View's scene locks (a stand-in: the module isn't installed here): a locked pan isn't taken, a locked zoom doesn't zoom.
          try {
            Tm._test.locks({ pan: true, zoom: false });
            const e3 = emptyAt(); const px0 = canvas.stage.pivot.x;
            ptr("pointerdown", board, e3[0], e3[1], 21); for (let i = 1; i <= 5; i++) ptr("pointermove", board, e3[0] + i * 12, e3[1], 21); ptr("pointerup", board, e3[0] + 60, e3[1], 21);
            await sleep(100); must(!Tm._test.state().pan && Math.abs(canvas.stage.pivot.x - px0) < 1, "a one-finger drag panned with Lock View's pan lock on");
            Tm._test.locks({ pan: false, zoom: true });
            const sz = canvas.stage.scale.x;
            ptr("pointerdown", board, e3[0], e3[1], 22); ptr("pointerdown", board, e3[0] + 60, e3[1], 23);
            for (let i = 1; i <= 5; i++) { ptr("pointermove", board, e3[0] - i * 10, e3[1], 22); ptr("pointermove", board, e3[0] + 60 + i * 10, e3[1], 23); }
            ptr("pointerup", board, e3[0] - 50, e3[1], 22); ptr("pointerup", board, e3[0] + 110, e3[1], 23); await sleep(100);
            must(Math.abs(canvas.stage.scale.x - sz) < 0.001, `a pinch zoomed with Lock View's zoom lock on (${sz.toFixed(2)} → ${canvas.stage.scale.x.toFixed(2)})`);
            out.push("Lock View locks");
          } finally { Tm._test.locks(null); }
          // Chat zoom on touch: a quick tap shows a card, a second tap hides it; a long press or a scroll never zooms.
          const zoomWas = game.settings.get("mta20", "chatZoom");
          const zmsg = await ChatMessage.implementation.create({ content: "<p>Smoke Test zoom: a card long enough to read in the zoom, with a few words more than that.</p>" });
          try {
            await game.settings.set("mta20", "chatZoom", "all"); await sleep(500);
            const el = await (async () => { for (let i = 0; i < 30; i++) { const e = document.querySelector(`#chat [data-message-id="${zmsg.id}"] .message-content, .chat-log [data-message-id="${zmsg.id}"] .message-content`); if (e) return e; await sleep(100); } return null; })();
            must(el, "the zoom test card isn't in chat"); el.scrollIntoView({ block: "center" }); await sleep(200);
            const r = el.getBoundingClientRect(), zx = r.x + 20, zy = r.y + r.height / 2;
            const shown = () => !!document.querySelector(".mta-card-zoom.show");
            ptr("pointerdown", el, zx, zy, 31); await sleep(80); ptr("pointerup", el, zx, zy, 31); await sleep(300);
            must(shown(), "a quick tap on a chat card didn't zoom it");
            ptr("pointerdown", el, zx, zy, 32); await sleep(80); ptr("pointerup", el, zx, zy, 32); await sleep(300);
            must(!shown(), "a second tap didn't hide the zoom");
            ptr("pointerdown", el, zx, zy, 33); await sleep(700); ptr("pointerup", el, zx, zy, 33); await sleep(300);
            must(!shown(), "a long press zoomed the card (it's a right-click)");
            ptr("pointerdown", el, zx, zy, 34); for (let i = 1; i <= 4; i++) ptr("pointermove", el, zx, zy - i * 12, 34); ptr("pointerup", el, zx, zy - 48, 34); await sleep(300);
            must(!shown(), "a scroll through the chat zoomed the card");
            out.push("chat zoom on touch");
          } finally { await game.settings.set("mta20", "chatZoom", zoomWas); await zmsg.delete(); document.querySelector(".mta-card-zoom.show")?.classList.remove("show"); }
          // Double tap a token: its sheet.
          const [doc] = await place([mage, 300, 300]); await sleep(300);
          const tk = canvas.tokens.get(doc.id); canvas.animatePan?.({ x: tk.center.x, y: tk.center.y, duration: 0 }); canvas.pan({ x: tk.center.x, y: tk.center.y }); await sleep(200);
          const c = canvas.clientCoordinatesFromCanvas(tk.center);
          for (let n = 0; n < 2; n++) { ptr("pointerdown", board, c.x, c.y, 5); ptr("pointerup", board, c.x, c.y, 5); await sleep(60); }
          for (let i = 0; i < 30 && !mage.sheet.rendered; i++) await sleep(100);
          must(mage.sheet.rendered, "a double tap on the token didn't open its sheet"); out.push("double tap");

          await canvas.scene.deleteEmbeddedDocuments("Token", [doc.id]);
          // Long press on a dot row: a right-click, which clears it to its lowest.
          sheet = mage.sheet; await sheet.render({ force: true }); sheet.changeTab("traits", "primary"); await sleep(500);
          const str = mage.system.attributes.strength.value;
          await mage.update({ "system.attributes.strength.value": 3 }); await sleep(500);
          const dot = sheet.element.querySelector('.mta-dots[data-path="system.attributes.strength.value"] .mta-dot'); dot.scrollIntoView({ block: "center" });
          const q = dot.getBoundingClientRect();
          ptr("pointerdown", dot, q.x + 5, q.y + 5, 7); await sleep(800); ptr("pointerup", dot, q.x + 5, q.y + 5, 7); await sleep(600);
          must(mage.system.attributes.strength.value === 1, `a long press didn't clear Strength (${mage.system.attributes.strength.value})`); out.push("long press");
          await mage.update({ "system.attributes.strength.value": str }); await sleep(500);
          const name = sheet.element.querySelector('.mta-tab-body.active .mta-trait-name'); const nq = name.getBoundingClientRect();
          ptr("pointerdown", name, nq.x + 120, nq.y + 4, 8); for (let i = 1; i <= 5; i++) ptr("pointermove", name, nq.x + 120 - i * 25, nq.y + 5, 8); ptr("pointerup", name, nq.x - 5, nq.y + 5, 8); await sleep(400);
          must(sheet.tabGroups.primary === "magick", `a swipe left didn't move to the next tab (${sheet.tabGroups.primary})`); out.push("swipe");
          await sheet.close();
          // A phone: the bar.
          Tm._test.phone(true); await sleep(200);
          const bar = document.getElementById("mta20-touchbar");
          must(bar && getComputedStyle(bar).display === "flex", "no bottom bar on a phone");
          must(getComputedStyle(document.getElementById("ui-right")).display === "none", "the sidebar still shows on a phone");
          const press = async id => { bar.querySelector(`[data-touch="${id}"]`).click(); await sleep(500); };
          const char = game.user.character; await game.user.update({ character: mage.id });
          try { canvas.tokens.releaseAll(); await sleep(100); await press("sheet"); for (let i = 0; i < 20 && !mage.sheet.rendered; i++) await sleep(100); must(mage.sheet.rendered, `the bar's Character didn't open the sheet (my actor: ${Tm.myActor()?.name}; user character ${game.user.character?.name}; controlled ${canvas.tokens.controlled.map(t => t.name)}; sheet state ${mage.sheet._state ?? mage.sheet.state})`); await mage.sheet.close(); }
          finally { await game.user.update({ character: char?.id ?? null }); }
          await press("chat"); must(document.body.classList.contains("mta20-chat-open") && getComputedStyle(document.getElementById("ui-right")).display !== "none" && ui.sidebar.tabGroups?.primary === "chat", "the chat drawer didn't open on chat");
          await press("tools"); must(document.body.classList.contains("mta20-tools-open") && !document.body.classList.contains("mta20-chat-open"), "the map tools didn't replace the chat drawer");
          await press("tools"); out.push(`bar (${bar.querySelectorAll("button").length} buttons)`);
          // A closing window animates away (Foundry shrinks its max-height); held full-screen it would linger a second, catching taps.
          const dlg = new foundry.applications.api.DialogV2({ window: { title: "Smoke Test closing" }, classes: ["mta20"], content: "<p>closing</p>", buttons: [{ action: "ok", label: "OK", default: true }] });
          await dlg.render({ force: true }); await sleep(400);
          const t0 = performance.now(); await dlg.close(); const took = Math.round(performance.now() - t0);
          must(took < 900, `a closing window took ${took} ms to go on a phone (its closing animation was blocked)`); out.push(`closes in ${took} ms`);
          must([...bar.querySelectorAll("button")].every(b => b.textContent.trim()), "a bar button has no label");
        } finally {
          Tm._test.phone(null);
          try { await mage.sheet.close(); } catch { /* closed */ }
          await S("touchMode", wasOn); await sleep(200);
          canvas.pan({ scale: 1 });
        }
        must(wasOn || (!document.getElementById("mta20-touchbar") && !document.body.className.includes("mta20-touch") && !Tm._test.listening()), "turning touch mode off left the bar, a class or the listeners");
        return out.join(", ");
      });
      await check("Characters: a Secondary Ability from the Book of Secrets list, offered only with the book and its optional rule (BoS pp. 18-34)", async () => {
        const B = await import("/systems/mta20/module/rules/books.mjs");
        const rules0 = foundry.utils.deepClone(game.settings.get("mta20", "optionalRules") ?? {});
        const listed = async () => {
          await mage.sheet.render({ force: true }); await sleep(1200);
          mage.sheet.element.querySelector('[data-action=itemCreate][data-type=ability][data-group=skill]').click();
          const d = await dialog(/Secondary Skill/);
          return { d, pilot: !!d.element.querySelector('select[name="name"] option[value="Pilot"]') };
        };
        try {
          B.BOOKS.override = new Set();   // without the book: only the player's own
          await game.settings.set("mta20", "optionalRules", { ...rules0, "bos-expanded-abilities": true });
          let r = await listed(); must(!r.pilot, "the Book of Secrets list offered without the book"); await r.d.close(); await mage.sheet.close();
          B.BOOKS.override = new Set(["Book of Secrets"]);
          r = await listed(); must(r.pilot, "no Book of Secrets list with the book and its rule on");
          set(r.d, "name", "Pilot"); submit(r.d); await sleep(800); await mage.sheet.close();
          must(mage.items.some(i => i.type === "ability" && i.name === "Pilot"), "no Pilot ability");
          return "not listed without the book; Pilot added with it";
        } finally { B.BOOKS.override = null; await game.settings.set("mta20", "optionalRules", rules0); }
      });
      await check("Books: Sorcerers and the Victorian era only with their PDFs in the library", async () => {
        const B = await import("/systems/mta20/module/rules/books.mjs");
        /** The type choices in the Create Actor or Create Item dialog. */
        const createTypes = async cls => {
          const p = cls.implementation.createDialog(); let d = null;
          for (let i = 0; i < 60 && !d; i++) { d = [...foundry.applications.instances.values()].find(a => a.element?.querySelector?.('select[name="type"]')); if (!d) await sleep(100); }
          must(d, `no Create ${cls.documentName} dialog`);
          const types = [...d.element.querySelectorAll('select[name="type"] option')].map(o => o.value); await d.close(); await p.catch(() => null); return types;
        };
        const eraOptions = async () => {
          const sc = game.settings.sheet; await sc.render({ force: true }); await sleep(1800);
          const sel = sc.element.querySelector('select[name="mta20.era"]'); must(sel, "no Era setting");
          const v = [...sel.options].map(o => o.value); await sc.close(); return v;
        };
        try {
          B.BOOKS.override = new Set();   // the core book only
          must(!(await createTypes(Actor)).includes("sorcerer"), "Sorcerer offered without M20 Sorcerer");
          must(!(await createTypes(Item)).some(t => B.SORCERER_ITEMS.includes(t)), "Sorcerer items offered without M20 Sorcerer");
          must(game.settings.get("mta20", "era") === "victorian" || !(await eraOptions()).includes("victorian"), "the Victorian era offered without its book");
          B.BOOKS.override = new Set(["M20 Sorcerer", "M20 Victorian Age"]);
          must((await createTypes(Actor)).includes("sorcerer"), "no Sorcerer with M20 Sorcerer");
          must((await createTypes(Item)).includes("path"), "no Sorcerer Path with M20 Sorcerer");
          must((await eraOptions()).includes("victorian"), "no Victorian era with its book");
          return "hidden without the books, offered with them";
        } finally { B.BOOKS.override = null; }
      });
      await check("Books: a supplement's content, rules and options appear only with its PDF (audit A6)", async () => {
        const B = await import("/systems/mta20/module/rules/books.mjs");
        const SA = await import("/systems/mta20/module/rules/spec-actor.mjs");
        const Nat = await import("/systems/mta20/module/dice/natural.mjs");
        const IG = await import("/systems/mta20/module/apps/item-generator.mjs");
        const OR = await import("/systems/mta20/module/rules/optional-rules.mjs");
        const comp = !!game.modules.get("mta-compendium")?.active;
        const kinds = async () => { const g = new IG.ItemGenerator(); await g.render({ force: true }); await sleep(800);
          const v = [...g.element.querySelectorAll('select[data-field="type"] option')].map(o => o.value); await g.close(); return v; };
        const orBooks = async () => { const a = new OR.OptionalRulesApp(); await a.render({ force: true }); await sleep(1200);
          const h = [...a.element.querySelectorAll(".mta-or-book h3")].map(e => e.textContent.replace(/\s*\(.*$/, "").trim()); await a.close(); return h; };
        const supplements = async () => {
          const all = [];
          for (const type of ["merit", "flaw", "background", "rote", "practice", "instrument"]) all.push(...(await SA.listItems(type)));
          return all.filter(e => B.bookOfSource(e.source) !== B.CORE);
        };
        try {
          B.BOOKS.override = new Set();   // the core book only
          must(!(await supplements()).length, `supplement entries listed without their books: ${(await supplements()).slice(0, 3).map(e => e.name).join(", ")}`);
          must(!Nat.naturalAttack("gores with its horns") || Nat.naturalAttack("gores with its horns").maneuver !== "Gore", "Gore offered without Gods & Monsters");
          must(!(await kinds()).includes("path"), "the Item Generator offers sorcerer kinds without M20 Sorcerer");
          const coreOnly = await orBooks();
          must(coreOnly.every(b => b === "M20 core" || b === "Your own rules") || !coreOnly.includes("Book of Secrets"), `Optional rules show supplement books without them: ${coreOnly.join(", ")}`);
          let note = "";
          if (comp) {
            const pack = game.packs.find(p => p.documentName === "Item" && p.collection.startsWith("mta-compendium") && p.index.some(e => /Book of Secrets|How Do You|Gods/.test(e.system?.source ?? "")))
              ?? game.packs.find(p => p.documentName === "Item" && p.collection.startsWith("mta-compendium"));
            if (pack) {
              await pack.render(true); await sleep(1800);
              const el = pack.apps?.[0]?.element ?? Object.values(ui.windows).find(w => w.collection === pack)?.element ?? foundry.applications.instances?.get?.(`compendium-${pack.collection.replace(/\./g, "_")}`)?.element;
              const hid = el?.querySelectorAll?.(".mta-book-hidden").length ?? 0;
              note = `; ${hid} hidden in ${pack.metadata.label}`;
              for (const a of [...(foundry.applications.instances?.values?.() ?? [])]) if (a.collection === pack) await a.close();
            }
          }
          // A core focus entry carries only the core book's text; a supplement's take is its own entry (compendium A3).
          if (comp && game.packs.get("mta-compendium.m20-focus")) {
            const prac = async () => (await SA.listItems("practice")).filter(e => /^alchemy\b/i.test(e.name));
            const core = await prac();
            must(core.length === 1 && core[0].name === "Alchemy" && B.bookOfSource(core[0].source) === B.CORE, `core-only Alchemy: ${core.map(e => `${e.name} [${e.source}]`).join(", ")}`);
            B.BOOKS.override = new Set(["Prism of Focus"]);
            const withPrism = await prac();
            must(withPrism[0]?.name === "Alchemy", `with Prism of Focus the core Alchemy should still win: ${withPrism.map(e => e.name).join(", ")}`);
            must((await SA.findItem("practice", "Alchemy"))?.name === "Alchemy", "findItem picked a supplement's Alchemy over the core one");
            note += "; core Alchemy clean, Prism's apart";
          }
          B.BOOKS.override = new Set(B.BOOK_LIST.map(b => b[0]));   // every book
          must(!!Nat.naturalAttack("gores with its horns"), "no Gore with Gods & Monsters");
          must((await kinds()).includes("path"), "no sorcerer kinds with M20 Sorcerer");
          if (comp) must((await supplements()).length > 0, "no supplement entries with every book");
          return `core only: none listed, no gore or sorcerer kinds${note}; with the books: offered`;
        } finally { B.BOOKS.override = null; }
      });
      await check("Create Actor asks how: Builder, Generator, Tarot (AI and the deck) or a blank sheet, each with the type preset; the portrait box is marked AI and hidden without a picture AI", async () => {
        const keys = ["aiApiKey", "aiImageProvider", "aiImageKey"];
        const was = Object.fromEntries(keys.map(k => [k, game.settings.get("mta20", k)]));
        const comp = !!game.modules.get("mta-compendium")?.active;
        const chooser = async () => { const p = Actor.implementation.createDialog(); let d = null;
          for (let i = 0; i < 60 && !d; i++) { d = [...foundry.applications.instances.values()].find(a => a.element?.classList?.contains("mta-create-chooser-dialog")); if (!d) await sleep(100); }
          must(d, "Create Actor didn't ask how"); return { d, p }; };
        const shown = d => [...d.element.querySelectorAll("footer button[data-action]")].filter(b => !b.hidden).map(b => b.dataset.action).sort().join(",");
        const closeAll = async cls => { for (const a of [...foundry.applications.instances.values()]) if (a instanceof cls) await a.close(); };
        const out = [];
        try {
          // AI off: Builder, Generator and a blank sheet.
          await game.settings.set("mta20", "aiApiKey", "");
          let { d, p } = await chooser();
          must(shown(d) === "blank,builder,generator", `AI off: ${shown(d)}`); await d.close(); await p;
          await game.settings.set("mta20", "aiApiKey", was.aiApiKey);
          ({ d, p } = await chooser());
          if (window.MOCK) must(shown(d) === (comp ? "blank,builder,generator,tarot" : "blank,builder,generator"), `AI on, compendium ${comp}: ${shown(d)}`);
          if (comp && window.MOCK) must(d.element.querySelector('button[data-action="tarot"]').classList.contains("mta-ai"), "the Tarot button isn't marked AI");
          const sel = d.element.querySelector("select[name=type]"); sel.value = "creature"; sel.dispatchEvent(new Event("change"));
          must(!shown(d).includes("builder"), `creature: ${shown(d)}`);
          // Each choice opens its window with the type preset (a mortal is a "sleeper" there).
          sel.value = "mortal"; sel.dispatchEvent(new Event("change"));
          d.element.querySelector('button[data-action="generator"]').click(); await p; await sleep(800);
          const GEN = (await import("/systems/mta20/module/apps/generator.mjs")).CharacterGenerator;
          const g = [...foundry.applications.instances.values()].find(a => a instanceof GEN);
          must(g?.inputs?.type === "sleeper", `the Generator's type: ${g?.inputs?.type}`); out.push("Generator");
          // The portrait box: marked AI with a picture AI, gone without one.
          await game.settings.set("mta20", "aiImageProvider", "grok"); await game.settings.set("mta20", "aiImageKey", "mock-key"); await g.render(); await sleep(400);
          must(g.element.querySelector('input[data-field="portrait"]')?.closest("label")?.classList.contains("mta-ai"), "the portrait box isn't marked AI");
          await game.settings.set("mta20", "aiImageProvider", ""); await game.settings.set("mta20", "aiImageKey", ""); await g.render(); await sleep(400);
          const keyLeft = (await import("/systems/mta20/module/ai/images.mjs")).imagesReady();
          must(keyLeft || !g.element.querySelector('input[data-field="portrait"]'), "the portrait box shows without a picture AI");
          await g.close(); out.push("portrait AI-marked, hidden without one");
          ({ d, p } = await chooser()); d.element.querySelector("select[name=type]").value = "mortal";
          d.element.querySelector('button[data-action="builder"]').click(); await p; await sleep(800);
          const BLD = (await import("/systems/mta20/module/apps/builder.mjs")).CharacterBuilder;
          const bld = [...foundry.applications.instances.values()].find(a => a instanceof BLD);
          must(bld?.spec?.kind === "sleeper", `the Builder's kind: ${bld?.spec?.kind}`); await bld.close(); out.push("Builder");
          if (comp && window.MOCK) {
            ({ d, p } = await chooser()); d.element.querySelector("select[name=type]").value = "mortal"; d.element.querySelector("select[name=type]").dispatchEvent(new Event("change"));
            d.element.querySelector('button[data-action="tarot"]').click(); await p; await sleep(1200);
            const TR = (await import("/systems/mta20/module/apps/tarot.mjs")).TarotReader;
            const tr = [...foundry.applications.instances.values()].find(a => a instanceof TR);
            must(tr?.opts?.create === "actor" && tr?.opts?.actorType === "sleeper", `the Tarot's preset: ${JSON.stringify(tr?.opts)}`); await closeAll(TR); out.push("Tarot");
          }
          // A blank sheet: Foundry's own dialog, the type preset.
          ({ d, p } = await chooser()); d.element.querySelector("select[name=type]").value = "mortal";
          d.element.querySelector('button[data-action="blank"]').click(); let fd = null;
          for (let i = 0; i < 60 && !fd; i++) { await sleep(100); fd = [...foundry.applications.instances.values()].find(a => !a.element?.classList?.contains("mta-create-chooser-dialog") && a.element?.querySelector?.('select[name="type"]')); }
          must(fd && fd.element.querySelector('select[name="type"]').value === "mortal", `the blank dialog's type: ${fd?.element?.querySelector('select[name="type"]')?.value}`);
          await fd.close(); await p.catch(() => null); out.push("blank");
          return out.join(", ");
        } finally { for (const k of keys) await game.settings.set("mta20", k, was[k]); }
      });
      await check("AI controls: hidden at the Basic tier and with no AI service set up, marked AI when they show; creating an actor never picks a voice unasked", async () => {
        const KEYS = ["featureTier", "aiProvider", "aiApiKey", "aiImageProvider", "aiImageKey", "aiVoiceProvider", "aiVoiceKey", "aiVoiceKey_grok", "aiVoiceKey_openai", "aiVoiceKey_gemini", "aiVoiceKey_elevenlabs",
          "aiMusicProvider", "aiSfxProvider", "aiVideoProvider", "aiVideoKey", "aiSttProvider"];
        const was = Object.fromEntries(KEYS.map(k => [k, game.settings.get("mta20", k)]));
        const vis = el => !!el && el.offsetParent !== null && !el.hidden && getComputedStyle(el).display !== "none";
        // (A Storyteller tool shown dimmed with what it needs, .mta-hub-needs, is an explanation, not a working AI control.)
        const aiIn = el => [...(el?.querySelectorAll?.(".mta-ai") ?? [])].filter(x => vis(x) && !x.classList.contains("mta-hub-needs")).map(x => x.dataset.action ?? x.dataset.tool ?? x.className).slice(0, 6);
        const win = async (open, cls) => { await open(); await sleep(1200); const a = [...foundry.applications.instances.values()].filter(x => x.element?.classList?.contains(cls)).pop(); return a; };
        const [cue] = await Item.implementation.createDocuments([{ name: "Smoke Test AI Cue", type: "cue", system: { kind: "voice", origin: "ai", text: "Hello there." } }]);
        const pass = async label => {
          const bad = [];
          const look = async (name, open, cls) => { const a = await win(open, cls); if (!a) return; const hits = aiIn(a.element); if (hits.length) bad.push(`${name}: ${hits.join(", ")}`); await a.close(); };
          await look("hub", () => game.mta20.hub(), "mta-st-hub");
          await look("chronicle", () => game.mta20.chronicle(), "mta-chronicle");
          await look("cues", () => game.mta20.cues.open(), "mta-cues");
          await look("generator", () => game.mta20.generator(), "mta-generator");
          await look("tarot", () => game.mta20.tarot(), "mta-tarot");
          await look("scene builder", () => game.mta20.sceneBuilder(), "mta-maptest");
          await look("AI settings", () => game.mta20.aiSettings(), "mta-ai-settings");
          // The chooser: no Tarot button showing.
          const p = Actor.implementation.createDialog(); let d = null;
          for (let i = 0; i < 60 && !d; i++) { d = [...foundry.applications.instances.values()].find(a => a.element?.classList?.contains("mta-create-chooser-dialog")); if (!d) await sleep(100); }
          if (d && vis(d.element.querySelector('button[data-action="tarot"]'))) bad.push("chooser: Tarot");
          await d?.close(); await p;
          return bad.length ? `${label}: ${bad.join("; ")}` : "";
        };
        try {
          await game.settings.set("mta20", "featureTier", "basic"); await sleep(300);
          const basic = await pass("Basic");
          await game.settings.set("mta20", "featureTier", was.featureTier);
          for (const k of KEYS.filter(k => k !== "featureTier")) await game.settings.set("mta20", k, "");
          await sleep(300);
          const caps = (await import("/systems/mta20/module/ai/caps.mjs")).aiCaps();
          const none = await pass("no AI");
          // The Co-GM window without a text AI: no question box.
          const CG = await import("/systems/mta20/module/apps/cogm.mjs");
          CG.openCogm(); await sleep(1200);
          const cw = [...foundry.applications.instances.values()].find(a => a.element?.querySelector?.(".cg-msgs, .cg-input, .cg-empty"));
          const cgBox = !!cw?.element?.querySelector(".cg-input"); await cw?.close();
          must(!basic && !none && !cgBox, [basic, none, cgBox ? "Co-GM: the question box shows without a text AI" : ""].filter(Boolean).join(" | ") + ` (caps ${JSON.stringify(caps)})`);
          for (const k of KEYS) await game.settings.set("mta20", k, was[k]);
          // With the (mock) AI: the controls show, marked.
          let marked = "";
          if (window.MOCK) {
            const g = await win(() => game.mta20.generator(), "mta-generator");
            must(g?.element?.querySelector('[data-action="ai"]')?.classList.contains("mta-ai"), "Generate with AI isn't marked"); await g?.close();
            const c = await win(() => game.mta20.chronicle(), "mta-chronicle");
            must(!c?.element?.querySelector('[data-action="rumours"]') || c.element.querySelector('[data-action="rumours"]').classList.contains("mta-ai"), "the Chronicle's rumours aren't marked"); await c?.close();
            marked = "; with the AI: marked";
          }
          // Creating an actor from a spec: no voice unless asked.
          const src = await (await fetch("/systems/mta20/module/rules/spec-actor.mjs")).text();
          must(/voice = false/.test(src) && /if \(actor && voice && game\.user\.isGM\)/.test(src), "createActorFromSpec gives a voice unasked");
          return `Basic and no-AI: no AI controls (hub, Chronicle, cues, Generator, Tarot, Scene Builder, AI settings, chooser, Co-GM)${marked}; no voice unasked`;
        } finally { for (const k of KEYS) await game.settings.set("mta20", k, was[k]); await cue.delete(); }
      });
      await check("Tarot reveal API: game.mta20.tarot.reveal turns a module's own card over on screen, no compendium needed; game.mta20.tarot still opens the reader", async () => {
        must(typeof game.mta20.tarot === "function" && typeof game.mta20.tarot.reveal === "function", "no game.mta20.tarot.reveal");
        document.getElementById("mta-tarot-reveal")?.remove();
        await game.mta20.tarot.reveal({ title: "Smoke Test Reveal", back: "systems/mta20/assets/icons/wonder.svg", cards: [{ src: "systems/mta20/assets/icons/wonder.svg", name: "Smoke Card", label: "One", reversed: false, x: 0.07, y: 0.1 }], size: [1.2, 1.2], interval: 200 });
        await sleep(1500);
        const el = document.getElementById("mta-tarot-reveal");
        must(el && /Smoke Test Reveal/.test(el.textContent) && el.querySelector("img"), "the reveal didn't show");
        el.remove();
        return "shown";
      });
      await check("Tarot: the deck loads and the reader opens", async () => {
        const T = await import("/systems/mta20/module/apps/tarot.mjs");
        if (!game.modules.get("mta-compendium")?.active) {
          // Without the compendium there's no deck: the reader must still open and say where the cards come from.
          must(!(await T.loadDeck()), "a deck without the compendium");
          const app = new T.TarotReader(); await app.render({ force: true }); await sleep(1500);
          must(app.element?.isConnected && /compendium/i.test(app.element.textContent), "the reader doesn't explain the missing deck"); await app.close();
          return "no compendium: the reader opens and explains the deck comes with it";
        }
        const deck = await T.loadDeck(); must(deck?.cards?.length >= 22, `deck: ${deck ? deck.cards?.length + " cards" : "not found (needs the compendium's tarot art)"}`);
        const app = new T.TarotReader(); await app.render({ force: true }); await sleep(1500); must(app.element?.isConnected, "no reader"); await app.close();
        return `${deck.cards.length} cards`;
      });

      await check("Cues: a sound, a video and a picture play from files; the board, a journal link", async () => {
        const Q = await import("/systems/mta20/module/apps/cues.mjs");
        const had = game.folders.map(f => f.id);
        const made = [];
        for (const [kind, src] of [["sound", "sounds/notify.wav"], ["video", "toolclips/tools/light-reset.webm"], ["image", "systems/mta20/assets/tex/cover.webp"]])
          made.push(await Q.createCue({ name: `Smoke Test cue ${kind}`, system: { kind, origin: "file", src, volume: 0.3 } }));
        try {
          const [snd, vid, pic] = made;
          // Sound waits for the browser's first click; the test browser may not have had one.
          const audio = await Promise.race([Q.playCue(snd).then(() => "played"), sleep(4000).then(() => "locked")]);
          if (audio === "played") must(Q.playing().includes(snd.id), "the sound isn't playing");
          await Q.playCue(vid); await sleep(500); must(document.getElementById("mta-video-overlay"), "no video over the map");
          await Q.playCue(pic); await sleep(1200);
          must([...foundry.applications.instances.values()].some(a => a.constructor.name === "ImagePopout" && a.options.src === pic.system.src), "the picture isn't shown");
          await Q.stopCue(); await sleep(400);
          must(!document.getElementById("mta-video-overlay") && !Q.playing().length, "Stop all left something playing");
          // The sheet, the board, and a play link in a journal.
          await vid.sheet.render({ force: true }); await sleep(600); must(vid.sheet.element.querySelector("video[src]"), "no preview on the sheet"); await vid.sheet.close();
          const board = await Q.openCues(); await sleep(600);
          must(board.element.querySelectorAll(".mta-cue-row").length >= 3, "the board doesn't list the cues"); await board.close();
          const html = await foundry.applications.ux.TextEditor.implementation.enrichHTML(`@Cue[${snd.uuid}]{The door}`);
          must(/mta-cue-link/.test(html) && /The door/.test(html), "no journal play link");
          return `sound ${audio}, video and picture shown, board and link`;
        } finally { await Item.implementation.deleteDocuments(made.map(c => c.id)); await tidyFolders(had); }
      });

      await check("Cues: the Mage Cues pack: one example of each kind, ready, every file there", async () => {
        const pack = game.packs.get("mta20.mta20-cues"); must(pack, "no Mage Cues pack");
        const docs = await pack.getDocuments(); must(docs.length >= 40 && docs.every(d => d.type === "cue"), `${docs.length} cues`);
        const C = await import("/systems/mta20/module/apps/cue-plan.mjs");
        const ex = docs.filter(d => d.folder?.name === "Examples, ready to play");
        const kinds = new Set(ex.map(d => d.system.kind));
        must(["voice", "sound", "music", "video", "image"].every(k => kinds.has(k)), `example kinds: ${[...kinds]}`);
        must(ex.every(d => C.cueStatus(d.system) === "ready"), `not ready: ${ex.filter(d => C.cueStatus(d.system) !== "ready").map(d => d.name)}`);
        const files = [...new Set(docs.map(d => d.system.src).filter(Boolean))];
        const missing = (await Promise.all(files.map(async f => (await fetch(f, { method: "HEAD" })).ok ? null : f))).filter(Boolean);
        must(!missing.length, `missing files: ${missing.join(", ")}`);
        return `${docs.length} cues, ${ex.length} examples, ${files.length} files`;
      });

      await check("Windows detach to their own window (another monitor) and keep working there", async () => {
        const Q = await import("/systems/mta20/module/apps/cues.mjs");
        const H = await import("/systems/mta20/module/apps/st-hub.mjs");
        const had = game.folders.map(f => f.id);
        const cue = await Q.createCue({ name: "Smoke Test cue detach", system: { kind: "sound", origin: "file", src: "sounds/notify.wav", volume: 0.2, loop: true } });
        const journal = await JournalEntry.implementation.create({ name: "Smoke Test journal detach", pages: [{ name: "Cue", type: "text", text: { content: `<p>@Cue[${cue.uuid}]{Play it}</p>` } }] });
        const away = app => app.element && app.element.ownerDocument !== document;
        const until = async (f, what) => { for (let i = 0; i < 100; i++) { if (f()) return; await sleep(150); } throw new Error(what); };
        const done = [];
        try {
          const apps = [["Storyteller tools", new H.StorytellerHub()], ["Cues board", Q.CueBoard.instance ?? new Q.CueBoard()], ["cue sheet", cue.sheet], ["character sheet", mage.sheet], ["journal", journal.sheet]];
          for (const [label, app] of apps) {
            await app.render({ force: true }); await sleep(600);
            must(app.element.querySelector(".window-header [data-action=detach]") || app._canDetach?.(), `${label}: no Detach control`);
            await app.detachWindow(); await until(() => away(app), `${label}: didn't move to its own window`);
            await sleep(500); must(app.element.isConnected && app.element.textContent.trim().length > 10, `${label}: empty in its own window`);
            if (label === "cue sheet") {
              app.element.querySelector("[data-action=preview]").click(); await sleep(800);
              must(Q.playing().includes(cue.id), "the cue sheet's Preview didn't play from its own window"); await Q.stopCue(cue);
            }
            if (label === "journal") {
              const link = app.element.querySelector("a.mta-cue-link"); must(link, "no cue link in the detached journal");
              link.click(); await sleep(800); must(Q.playing().includes(cue.id), "the journal's cue link didn't play from its own window"); await Q.stopCue(cue);
            }
            await app.attachWindow(); await until(() => app.element?.ownerDocument === document, `${label}: didn't come back`);
            await app.close(); done.push(label);
          }
          return done.join(", ");
        } finally {
          for (const a of [...foundry.applications.instances.values()]) if (away(a)) try { await a.close(); } catch { /* gone */ }
          await journal.delete(); await cue.delete(); await tidyFolders(had);
        }
      });

      /* ---------- AI features, answered by the mock AI ---------- */
      if (window.MOCK) {
        await check("AI (mock): the Effect Translator", async () => {
          const Tr = await import("/systems/mta20/module/apps/translator.mjs");
          const app = new Tr.EffectTranslator(); await app.render({ force: true }); await sleep(1200);
          app.element.querySelector("textarea[data-field=description]").value = "Make the guard forget us";
          app.element.querySelector("[data-action=translate]").click();
          for (let i = 0; i < 100 && !/Forgotten Footsteps/.test(app.element?.textContent ?? ""); i++) await sleep(200);
          must(/Forgotten Footsteps/.test(app.element.textContent), "no translation shown"); await app.close(); return "Forgotten Footsteps";
        });
        await check("AI (mock): the Character Generator", async () => {
          const G = await import("/systems/mta20/module/apps/generator.mjs");
          const r = await G.aiCharacter({ type: "mage", description: "A retired stage magician" });
          must(/Vivian/.test(JSON.stringify(r ?? {})), "no character"); return "Vivian Okafor";
        });
        await check("AI (mock): a generated mage always has an Essence: the schema asks for one (no blank), a blank or odd-cased answer becomes one that fits, a Sleeper or sorcerer is left without", async () => {
          const G = await import("/systems/mta20/module/apps/generator.mjs");
          const K = await import("/systems/mta20/module/ai/knowledge.mjs");
          const E = ["Dynamic", "Pattern", "Primordial", "Questing"];
          const sch = l => K.generateSchema(l).properties.essence;
          must(JSON.stringify(sch({ mage: true }).enum) === JSON.stringify(E), `the mage schema without essence items: ${JSON.stringify(sch({ mage: true }))}`);
          must(!sch({ mage: true, essences: [...E, "Infinite"] }).enum.includes(""), "the mage schema still allows a blank Essence");
          must(sch({ essences: E }).enum.includes(""), "a Sleeper's schema should still allow none");
          const base = { name: "Smoke Essence", concept: "Long-haul trucker", nature: "Loner", demeanor: "Caregiver", affiliation: "Hollow Ones", attributes: {}, abilities: [] };
          const one = G.aiToSpec({ ...base, essence: "" }, "mage", {}, [], {}).essence, two = G.aiToSpec({ ...base, essence: "" }, "mage", {}, [], {}).essence;
          must(E.includes(one) && one === two, `a blank Essence: ${one} / ${two}`);
          must(G.aiToSpec({ ...base, essence: "dynamic" }, "mage", {}, [], {}).essence === "Dynamic", "an odd-cased Essence isn't kept");
          must(G.aiToSpec({ ...base, concept: "Vintage-car mechanic and inventor", nature: "Maverick", essence: "" }, "mage", {}, [], {}).essence === "Dynamic", "a Maverick inventor doesn't lean Dynamic");
          must(G.aiToSpec({ ...base, essence: "" }, "sleeper", {}, [], {}).essence === "", "a Sleeper got an Essence");
          const C = await import("/systems/mta20/module/rules/creation.mjs");
          const rolled = Array.from({ length: 6 }, () => C.randomSpec("mage").essence);
          must(rolled.every(e => E.includes(e)), `rolled mages: ${rolled}`);
          must(!C.randomSpec("sleeper").essence && !C.randomSpec("sorcerer").essence, "a rolled Sleeper or sorcerer got an Essence");
          // The Character Builder doesn't force one, but its check says so.
          const w = C.analyze(C.blankSpec("mage")).warnings, msg = game.i18n.localize("MTA20.Creation.Warn.NoEssence");
          must(w.includes(msg) && !C.analyze({ ...C.blankSpec("mage"), essence: "Pattern" }).warnings.includes(msg) && !C.analyze(C.blankSpec("sleeper")).warnings.includes(msg), "the Builder's check about a missing Essence");
          const r = await G.aiCharacter({ type: "mage", description: "A retired stage magician" });
          must(E.includes(r.spec.essence), `the Generator's mage: ${r.spec.essence}`);
          return `trucker ${one}; rolled ${rolled.join(", ")}; generated ${r.spec.essence}`;
        });
        await check("AI (mock): every generated mage has two or three rotes it can cast (rolled, with and without library rotes, and by the AI); Sleepers and sorcerers get none", async () => {
          const C = await import("/systems/mta20/module/rules/creation.mjs");
          const SA = await import("/systems/mta20/module/rules/spec-actor.mjs");
          const G = await import("/systems/mta20/module/apps/generator.mjs");
          const ok = sp => sp.rotes.length >= 2 && sp.rotes.length <= 3 && sp.rotes.every(r => Object.entries(r.spheres ?? {}).every(([k, v]) => (Number(v) || 0) <= (sp.spheres[k] ?? 0)) && Object.values(r.spheres ?? {}).some(v => v > 0));
          const lib = await SA.listItems("rote");
          const out = [];
          for (let i = 0; i < 6; i++) {
            const a = await SA.fillRotes(C.randomSpec("mage")), b = await SA.fillRotes(C.randomSpec("mage"), []);
            must(ok(a), `a rolled mage's rotes: ${a.rotes.map(r => `${r.name} ${JSON.stringify(r.spheres)}`)} with ${JSON.stringify(a.spheres)}`);
            must(ok(b) && b.rotes.every(r => r.invented && r.description), `with no library rotes: ${b.rotes.map(r => r.name)}`);
            if (!i) out.push(`library: ${a.rotes.map(r => r.name).join(", ")}`, `none in library: ${b.rotes.map(r => r.name).join(", ")}`);
          }
          // Too many, or ones it can't cast, from the AI: trimmed to castable ones, three at most.
          const sp = C.randomSpec("mage"); const k = Object.keys(sp.spheres).find(x => sp.spheres[x] > 0);
          sp.rotes = [{ name: "Smoke Too High", spheres: { [k]: 5 } }, ...Array.from({ length: 5 }, (_, i) => ({ name: `Smoke Fine ${i}`, spheres: { [k]: 1 } }))];
          await SA.fillRotes(sp, lib);
          must(ok(sp) && sp.rotes.length === 3 && !sp.rotes.some(r => r.name === "Smoke Too High"), `trimming: ${sp.rotes.map(r => r.name)}`);
          for (const kind of ["sleeper", "sorcerer"]) { const x = C.randomSpec(kind); await SA.fillRotes(x, lib); must(!(x.rotes ?? []).length, `a ${kind} got rotes`); }
          const r = await G.aiCharacter({ type: "mage", description: "A retired stage magician" });
          must(ok(r.spec), `the AI's mage: ${r.spec.rotes.map(x => x.name)}`);
          out.push(`AI: ${r.spec.rotes.map(x => x.name).join(", ")}`);
          return out.join("; ");
        });
        await check("AI (mock): the Character Generator makes a Sorcerer: its Paths, rituals on the ladder and casting Path, repaired to the 21-freebie template (M20 Sorcerer pp. 104-105)", async () => {
          const G = await import("/systems/mta20/module/apps/generator.mjs"), Cr = await import("/systems/mta20/module/rules/creation.mjs"), Bk = await import("/systems/mta20/module/rules/books.mjs");
          try {
            Bk.BOOKS.override = new Set(["M20 Sorcerer"]);
            const { spec, fixes } = await G.aiCharacter({ type: "sorcerer", description: "A bookbinder who reads fortunes" });
            const a = Cr.analyze(spec);
            must(spec.kind === "sorcerer" && spec.name === "Marta Kessel", `kind ${spec.kind}, ${spec.name}`);
            must(spec.paths.find(p => p.name === "Divination")?.value === 3 && spec.rituals.length === 3 && spec.casting.affinity === "Divination", `paths ${JSON.stringify(spec.paths)}, rituals ${spec.rituals.length}`);
            must(!a.errors.length && a.freebies.spent <= a.freebies.available, `rules: ${a.errors.join(" | ")} (${a.freebies.spent}/${a.freebies.available})`);
            must(spec.willpower <= 9 && Array.isArray(fixes), "no repair result");
            return `${spec.name}: ${spec.paths.map(p => `${p.name} ${p.value}`).join(", ")}; ${spec.rituals.length} rituals; ${a.freebies.spent}/${a.freebies.available} freebies`;
          } finally { Bk.BOOKS.override = null; }
        });
        await check("AI (mock): the Item Creator makes a vehicle", async () => {
          const I = await import("/systems/mta20/module/apps/item-generator.mjs");
          const r = await I.aiItem({ description: "a courier van", type: "vehicle" });
          must(r.data.type === "vehicle" && r.data.system.cls === "truck" && r.data.system.structure.max === 7, JSON.stringify(r.data.system).slice(0, 120)); return r.data.name;
        });
        await check("AI (mock): narration of a roll", async () => {
          const N = await import("/systems/mta20/module/apps/narrate.mjs");
          dice([8]); const p = go(R.rollTrait(mage, { first: "attribute.dexterity", second: "ability.athletics", direct: true })); const d = await dialog(/Roll Dice/); submit(d); await p; await sleep(400);
          await N.narrate(lastMsg()); await sleep(800);
          must(game.messages.contents.slice(-3).some(m => /Vex came in low/.test(m.content)), "no narration posted"); return "prose posted";
        });
        await check("AI Storyteller (mock): what's missing and its fixes; Start game (level 3, the waiting card, who's here, read-aloud left off); Start playing (the co-GM starts the session); solo in one window: the Storyteller's in-character line as their character reaches the co-GM, while out of character, whispers, commands and the AI's own posts don't", async () => {
          const A = await import("/systems/mta20/module/apps/ai-session.mjs");
          const C = await import("/systems/mta20/module/apps/cogm.mjs");
          const was = { level: game.settings.get("mta20", "cogmLevel"), solo: game.settings.get("mta20", "cogmSolo"), drafts: game.settings.get("mta20", "cogmDrafts"), voice: game.settings.get("mta20", "aiVoiceAuto"), session: foundry.utils.deepClone(game.user.getFlag("mta20", "cogmSession") ?? null) };
          const made = [];
          const out = [];
          const director0 = game.settings.get("mta20", "cogmDirector");
          try {
            await game.settings.set("mta20", "cogmDrafts", true);
            // Start game turns Drafts first off; a fight left running in this world would then be the director's, and the
            // co-GM doesn't listen to chat during it. This check is about the table's lines, so the director stays out.
            await game.settings.set("mta20", "cogmDirector", false);
            const t0 = Date.now();
            const ready = A.readiness();
            must(ready.length === 3 && ready.find(c => c.id === "tier") && ready.find(c => c.id === "key")?.ok, `readiness: ${JSON.stringify(ready.map(c => [c.id, c.ok]))}`);
            out.push(`checks ${ready.map(c => `${c.id}:${c.ok ? "ok" : "missing"}`).join(" ")}`);
            const app = await A.openAiSession(); await sleep(900);
            for (let i = 0; i < 20 && !app.rendered; i++) await sleep(100);
            const players = A.playersWithCharacters();
            app.solo = !players.length;
            if (app.solo) await game.settings.set("mta20", "cogmSolo", mage.id);
            await app.render(); await sleep(500);
            must(app.element.querySelector("[data-who]"), "no list of who's here");
            await game.settings.set("mta20", "aiVoiceAuto", false);   // read-aloud costs voice credits: Start game leaves it off
            const n0 = game.messages.size;
            app.element.querySelector('[data-action="startGame"]')?.click();
            for (let i = 0; i < 30 && app.phase !== "waiting"; i++) await sleep(100);
            must(app.phase === "waiting", `Start game didn't start (phase ${app.phase}, ${app.error})`);
            must(game.settings.get("mta20", "cogmLevel") === 3, "the co-GM isn't the Game master (level 3)");
            must(!game.settings.get("mta20", "aiVoiceAuto"), "Start game turned read-aloud on");
            must(game.settings.get("mta20", "cogmDrafts") === false, "Start game left Drafts first on (the game runs unattended)");
            // From here the mock AI's answers would run their tools at once (building an adventure, say) and outlive this
            // check: Drafts first back on keeps them as drafts.
            await game.settings.set("mta20", "cogmDrafts", true);
            const card = game.messages.contents.slice(n0).find(m => m.flags?.mta20?.kind === "aiSessionWaiting"); must(card, "no waiting card in chat"); made.push(card);
            out.push("Start game");
            app.element.querySelector('[data-action="startPlaying"]')?.click();
            for (let i = 0; i < 150 && app.phase !== "playing" && !app.error; i++) await sleep(100);
            must(app.phase === "playing", `Start playing: ${app.error || app.phase}`);
            const hist = () => (game.user.getFlag("mta20", "cogmSession")?.history ?? []).filter(h => (h.time ?? 0) >= t0);
            must(hist().some(h => h.role === "user" && /Start the session/.test(h.text)), "the co-GM wasn't asked to start the session");
            out.push("Start playing");
            // Solo: the Storyteller plays the mage in this window.
            await game.settings.set("mta20", "cogmSolo", mage.id);
            const ST = CONST.CHAT_MESSAGE_STYLES;
            const say = async (content, extra = {}) => { const m = await ChatMessage.implementation.create({ speaker: { actor: mage.id, alias: mage.name }, style: ST.IC, content, ...extra }); made.push(m); return m; };
            // Typed in the chat box: a plain line is spoken in character as the solo character; /ooc stays out of character.
            const nT = game.messages.size;
            await ui.chat.processMessage("Smoke solo typed: I listen at the door.");
            await ui.chat.processMessage("/ooc Smoke solo typed: one sec");
            await ui.chat.processMessage("<p>Smoke solo typed: as the chat box sends it</p>");
            await ui.chat.processMessage("<p>/ooc Smoke solo typed: html ooc</p>");
            await sleep(600);
            const typed = game.messages.contents.slice(nT); made.push(...typed);
            const plain = typed.find(m => /I listen at the door/.test(m.content)), ooc = typed.find(m => /one sec/.test(m.content));
            must(plain && plain.speaker.actor === mage.id && plain.style === ST.IC, `a plain typed line wasn't in character as the solo character (${plain?.speaker?.alias}, style ${plain?.style})`);
            must(ooc && ooc.style === ST.OOC && ooc.speaker.actor !== mage.id, "an /ooc line was turned into the character's");
            const html = typed.find(m => /as the chat box sends it/.test(m.content));
            must(html && html.speaker.actor === mage.id && !/&lt;|<\/?p>.*<\/?p>.*<\/?p>/.test(html.content), `the chat box's HTML line was mangled: ${html?.content}`);
            const hooc = typed.find(m => /html ooc/.test(m.content));
            must(!hooc || hooc.speaker.actor !== mage.id, "an /ooc line in the chat box's HTML was turned into the character's");
            const ic = await say("Smoke solo: I check the back door.");
            must(C.soloLine(ic), "the Storyteller's in-character line as their character isn't a solo line");
            for (const [what, m] of [
              ["out of character", await say("Smoke solo OOC: brb", { style: ST.OOC })],
              ["a whisper", await say("Smoke solo whisper", { whisper: [game.user.id] })],
              ["a command", await say("/roll 1d10")],
              ["the AI's own post", await say("Smoke solo: the AI's own line", { flags: { mta20: { cogm: true } } })]]) {
              must(!(C.soloLine(m) && !m.flags?.mta20?.cogm), `${what} counted as a solo line`);
            }
            for (let i = 0; i < 120 && !hist().some(h => h.role === "user" && /Table update/.test(h.text) && /check the back door/.test(h.text)); i++) await sleep(100);
            const upd = hist().filter(h => h.role === "user" && /Table update/.test(h.text));
            must(upd.some(h => /check the back door/.test(h.text) && /played by the Storyteller, solo/.test(h.text)), "the solo line didn't reach the co-GM");
            must(!upd.some(h => /brb|whisper|AI's own line/.test(h.text)), "an out-of-character line, a whisper or the AI's own post reached the co-GM");
            out.push("solo in one window");
            // The reminder by the chat box; a player joining turns solo off and the Storyteller's chat is theirs again.
            const bar = await (async () => { for (let i = 0; i < 20; i++) { const b = document.querySelector(".mta20-solo-bar"); if (b) return b; await sleep(100); } return null; })();
            must(bar && bar.textContent.includes(mage.name), "no 'Speaking as' reminder by the chat box while solo is on");
            const joiner = game.users.find(u => !u.isGM);
            if (joiner) {
              Hooks.callAll("userConnected", joiner, true);
              for (let i = 0; i < 30 && game.settings.get("mta20", "cogmSolo"); i++) await sleep(100);
              must(!game.settings.get("mta20", "cogmSolo"), "a player joining didn't turn solo off");
              await sleep(300); must(!document.querySelector(".mta20-solo-bar"), "the solo reminder stayed after solo turned off");
              const nA = game.messages.size;
              await ui.chat.processMessage("Smoke after solo: just me talking.");
              await sleep(500);
              const after = game.messages.contents.slice(nA); made.push(...after);
              const mine = after.find(m => /just me talking/.test(m.content));
              must(mine && mine.speaker.actor !== mage.id && mine.style !== ST.IC, "after solo ended, the Storyteller's plain chat was still the character's");
              out.push("a player joining turns solo off");
            }
            await app.close();
          } finally {
            await game.settings.set("mta20", "cogmLevel", was.level); await game.settings.set("mta20", "cogmSolo", was.solo); await game.settings.set("mta20", "cogmDrafts", was.drafts); await game.settings.set("mta20", "aiVoiceAuto", was.voice); await game.settings.set("mta20", "cogmDirector", director0);
            if (was.session) await game.user.setFlag("mta20", "cogmSession", was.session); else await game.user.unsetFlag("mta20", "cogmSession");
            C.reloadSession();
            for (const m of made) await m.delete().catch(() => {});
          }
          return out.join(", ");
        });
        await check("AI (mock): the co-GM drafts a narration", async () => {
          const G = await import("/systems/mta20/module/apps/cogm.mjs"); const B = await import("/systems/mta20/module/apps/cogm-bridge.mjs");
          await game.settings.set("mta20", "cogmDrafts", true);
          G.newSession(); await G.askCogm("Describe the scene for the players.");
          const drafts = B.draftList().filter(d => d.status === "pending");
          must(drafts.some(d => d.tool === "narrate"), `drafts: ${JSON.stringify(drafts.map(d => d.tool))}`);
          for (const d of drafts) B.discardDraft(d.id);
          return "narration draft";
        });
        await check("AI (mock): rules guardrails in the Effect Translator: the AI's wrong difficulty becomes the system's with a note, missing Spheres are flagged (and it all works detached)", async () => {
          const Tr = await import("/systems/mta20/module/apps/translator.mjs");
          const app = new Tr.EffectTranslator(); await app.render({ force: true }); await sleep(1200);
          const away = () => app.element && app.element.ownerDocument !== document;
          const until = async (f, what) => { for (let i = 0; i < 100; i++) { if (f()) return; await sleep(150); } throw new Error(what); };
          try {
            // The mock answers this with Correspondence 2 + Prime 2, vulgar, and says difficulty 5 (the rules: 6).
            app.element.querySelector("textarea[data-field=description]").value = "Patch and Pull test: heal Pip's gunshot wound and teleport us both home";
            app.element.querySelector("[data-action=translate]").click();
            for (let i = 0; i < 100 && !/Patch and Pull/.test(app.element?.querySelector(".mta-tr-result")?.textContent ?? ""); i++) await sleep(200);
            const look = () => {
              const el = app.element, txt = el.textContent.replace(/\s+/g, " ");
              must(/Patch and Pull/.test(el.querySelector(".mta-tr-result")?.textContent ?? ""), "no translation shown");
              const note = el.querySelector("[data-guard=difficulty]")?.textContent.replace(/\s+/g, " ").trim() ?? "";
              must(note === "The AI said difficulty 5; by the rules it's 6 (Correspondence 2, vulgar).", `difficulty note: "${note}"`);
              must(el.querySelector(".mta-magick-summary .final b")?.textContent.trim() === "6", `the window shows difficulty ${el.querySelector(".mta-magick-summary .final b")?.textContent}`);
              const fit = [...el.querySelectorAll("[data-guard=fit] li")].map(l => l.dataset.fit).sort().join(",");
              must(fit === "Heal,Teleport", `Sphere flags: ${fit}`);
              must(/Healing needs Life; this Effect has none: add Life 2 to heal yourself, Life 3 for others/.test(txt), "no healing flag text");
              must(/Teleporting needs Correspondence 3; this Effect has Correspondence 2/.test(txt), "no teleport flag text");
            };
            look();
            // Flags only: the AI's Spheres stay as they were.
            must(app.result.spheres.map(x => `${x.sphere} ${x.rank}`).join(", ") === "correspondence 2, prime 2", "the Spheres were changed");
            await app.detachWindow(); await until(away, "the translator didn't move to its own window"); await sleep(500);
            look();
            await app.attachWindow(); await until(() => app.element?.ownerDocument === document, "the translator didn't come back");
            return "difficulty 5 → 6 with the note; Life and Correspondence 3 flagged; detached too";
          } finally { if (away()) await app.attachWindow().catch(() => {}); await app.close(); }
        });
        await check("AI (mock): rules guardrails in the co-GM: a wrong roll difficulty becomes the system's with a note; rulings show their source, Judgement call or the Storyteller's call (window, detached, chat card and the MCP bridge)", async () => {
          const G = await import("/systems/mta20/module/apps/cogm.mjs"); const B = await import("/systems/mta20/module/apps/cogm-bridge.mjs");
          await game.settings.set("mta20", "cogmDrafts", true);
          const had = new Set(game.messages.contents.map(m => m.id));
          const away = app => app.element && app.element.ownerDocument !== document;
          const until = async (f, what) => { for (let i = 0; i < 100; i++) { if (f()) return; await sleep(150); } throw new Error(what); };
          let win = null;
          try {
            G.newSession();
            // The mock asks for Perception + Alertness at 9 with only Heavy rain +1 named (the rules: 7), uncited, and gives three rulings.
            const { rulings } = await G.askCogm(`[mock:rules:${mage.name}] Can ${mage.name} spot the watcher in the rain?`);
            must(rulings?.length === 3, `rulings: ${rulings?.length}`);
            const d = B.draftList().find(x => x.status === "pending" && x.tool === "request_roll");
            must(d, `drafts: ${JSON.stringify(B.draftList().filter(x => x.status === "pending").map(x => x.tool))}`);
            must(/difficulty 7$/.test(d.title), `draft title: ${d.title}`);
            G.openCogm(); win = G.CogmWindow.instance; await sleep(900);
            const look = () => {
              const el = win.element, txt = el.textContent.replace(/\s+/g, " ");
              const note = el.querySelector(`[data-draft="${d.id}"] [data-guard=difficulty]`)?.textContent.replace(/\s+/g, " ").trim() ?? "";
              must(note === "The AI said difficulty 9; by the rules it's 7 (standard 6, Heavy rain +1).", `draft note: "${note}"`);
              must(/difficulty 7/.test(el.querySelector(`[data-draft="${d.id}"]`)?.textContent ?? ""), "the draft doesn't show the system's 7");
              must(/Difficulty: Judgement call/.test(el.querySelector(`[data-draft="${d.id}"] [data-guard=source]`)?.textContent ?? ""), "the uncited difficulty isn't a Judgement call");
              must(el.querySelectorAll(".mta-ruling.cited").length === 1 && /Source: Mage Reference: Magick › Difficulty/.test(txt), "the cited ruling doesn't show its source");
              must(el.querySelectorAll(".mta-ruling.judgement").length === 1 && /Does the rain hide the sigil\?.*Judgement call/.test(txt), "the uncited ruling isn't a Judgement call");
              must(el.querySelectorAll(".mta-ruling.storyteller").length === 1 && /The AI's view: I'd call it coincidental.*Storyteller's call/.test(txt), "the Storyteller's call isn't flagged as theirs");
            };
            look();
            await win.detachWindow(); await until(() => away(win), "the Co-GM window didn't move to its own window"); await sleep(500);
            look();
            await win.attachWindow(); await until(() => win.element?.ownerDocument === document, "the Co-GM window didn't come back");
            // Posted, the roll asks for the system's 7, with the note on the card.
            await B.postDraft(d.id); await sleep(300);
            const card = game.messages.contents.filter(m => !had.has(m.id) && m.getFlag("mta20", "kind") === "rollRequest").at(-1);
            must(card && /data-difficulty="7"/.test(card.content) && /by the rules it's 7/.test(card.content), `roll card: ${card?.content?.slice(0, 200)}`);
            // A difficulty the Storyteller typed into the draft stands as theirs.
            must(B.prepareRoll({ character: mage.name, traits: ["Perception", "Alertness"], difficulty: 9, st_difficulty: true }).diff === 9, "the Storyteller's own difficulty was replaced");
            // Through the bridge (Claude Desktop): a ruling is whispered to the Storyteller, labelled.
            await B.runTool("give_ruling", { question: "Smoke ruling", ruling: "The fog lifts at dawn.", source: "" }, { source: "claude" });
            await B.runTool("give_ruling", { question: "Smoke cited ruling", ruling: "Six is standard.", source: "M20 p. 386" }, { source: "claude" });
            const notes = game.messages.contents.filter(m => !had.has(m.id) && m.getFlag("mta20", "kind") === "cogmNote");
            must(notes.length === 2 && notes.every(m => m.whisper?.length), `whispers: ${notes.length}`);
            must(/Judgement call/.test(notes[0].content) && /Source: M20 p\. 386/.test(notes[1].content) && !/Judgement call/.test(notes[1].content), "the bridge's rulings aren't labelled");
            return "9 → 7 with the note; cited, Judgement call and Storyteller's call shown; detached; card at 7; bridge whispers labelled";
          } finally {
            if (win && away(win)) await win.attachWindow().catch(() => {});
            await win?.close();
            for (const x of B.draftList().filter(x => x.status === "pending")) B.discardDraft(x.id);
            G.newSession();
            const mine = game.messages.contents.filter(m => !had.has(m.id)).map(m => m.id);
            if (mine.length) await ChatMessage.implementation.deleteDocuments(mine);
          }
        });
        await check("AI (mock): an AI-planned chase", async () => {
          const C = await import("/systems/mta20/module/apps/chase.mjs");
          await canvas.scene.unsetFlag("mta20", "chaseRoster");
          const toks = await place([mage, 0, 100], [npc, 100, 100]);
          try {
            select(toks);
            await C.ChaseApp.instance?.close(); C.openChase(); await sleep(800); const ca = C.ChaseApp.instance; await ca.render(); await sleep(500);
            const sides = [...ca.element.querySelectorAll("select[name$='.side']")]; sides[0].value = "quarry"; sides[1].value = "pursuer";
            ca.element.querySelector("[data-action=plan]").click();
            for (let i = 0; i < 60 && !C.chaseState(); i++) await sleep(200);
            const st = C.chaseState(); must(st?.title === "Through the Night Market", `title ${st?.title}`); must(st.legs.length === 4, `${st.legs.length} legs`);
            await ca.close(); return `${st.legs.length} AI legs`;
          } finally { await canvas.scene.unsetFlag("mta20", "chase"); await canvas.scene.deleteEmbeddedDocuments("Token", toks.map(t => t.id)); }
        });
        await check("AI (mock): speech to text is set up in AI Assistant and transcribes a recording", async () => {
          const T = await import("/systems/mta20/module/ai/stt.mjs");
          const { AiSettingsApp } = await import("/systems/mta20/module/ai/settings.mjs");
          const keys = ["aiProvider", "aiApiKey", "aiBaseUrl", "aiModel", "aiSttProvider", "aiSttModel", "aiSttLanguage", "aiSttKey"];
          const kept = Object.fromEntries(keys.map(k => [k, game.settings.get("mta20", k)]));
          let app;
          try {
            // xAI as the text model (pointed at the mock): speech to text uses its own key and the same address.
            for (const [k, v] of Object.entries({ aiProvider: "grok", aiApiKey: "mock-key", aiBaseUrl: `http://localhost:${MOCK_PORT}/v1`, aiModel: "grok-4.7", aiSttProvider: "grok", aiSttKey: "mock-key", aiSttModel: "", aiSttLanguage: "en" })) await game.settings.set("mta20", k, v);
            app = new AiSettingsApp(); await app.render(true); await sleep(1200);
            const fs = app.element.querySelector("details[data-stt]"); must(fs, "no Speech to text section");
            const opts = [...fs.querySelectorAll("select[name=aiSttProvider] option")].map(o => o.value).filter(Boolean);
            must(["grok", "openai", "gemini", "elevenlabs"].every(p => opts.includes(p)) && !opts.includes("anthropic"), `providers ${opts.join(",")}`);
            must(fs.querySelector('input[name="aiSttKey"]')?.value === "mock-key" && fs.querySelector("[data-company-status] .mta-good"), "the section's own xAI key isn't shown");
            must(!fs.querySelector("[data-action=micTest]")?.disabled, "the microphone test is off");
            must(T.sttReady(), "not ready");
            const text = await T.transcribe(new Blob([new Uint8Array([26, 69, 223, 163, 1, 2, 3, 4])], { type: "audio/webm;codecs=opus" }), { seconds: 2.5 });
            must(/door for wards/.test(text), `heard "${text}"`);
            return `"${text}"`;
          } finally {
            await app?.close();
            for (const [k, v] of Object.entries(kept)) await game.settings.set("mta20", k, v);
          }
        });
        /* ---------- Every provider path, each against its mock endpoint shaped like that company's API ---------- */
        const M = `http://localhost:${MOCK_PORT}`;
        const URLS = { grok: `${M}/v1`, openai: `${M}/openai/v1`, gemini: `${M}/gemini/v1beta`, elevenlabs: `${M}/elevenlabs/v1` };
        const AI_ALL = ["aiProvider", "aiApiKey", "aiBaseUrl", "aiModel", "aiLightModel", "aiImageProvider", "aiImageKey", "aiImageBaseUrl", "aiImageModel", "aiVideoProvider", "aiVideoKey", "aiVideoModel",
          "aiVideoResolution", "aiVideoSeconds", "aiVoiceProvider", "aiVoiceKey", "aiVoiceKey_grok", "aiVoiceKey_openai", "aiVoiceKey_gemini", "aiVoiceKey_elevenlabs", "aiVoiceModels", "aiVoiceNarrator",
          "aiVoiceList", "aiSttProvider", "aiSttModel", "aiSttLanguage", "aiSttKey", "aiMusicProvider", "aiMusicModel", "aiMusicKey", "aiSfxProvider", "aiSfxKey", "aiProviderUrls", "aiChosenSections", "aiVoiceForNew"];
        /** Run with these AI settings (every company's address pointed at the mock), then put everything back. */
        const withAi = async (vals, fn) => {
          const kept = Object.fromEntries(AI_ALL.map(k => [k, game.settings.get("mta20", k)]));
          try {
            await game.settings.set("mta20", "aiProviderUrls", URLS);
            for (const [k, v] of Object.entries(vals)) await game.settings.set("mta20", k, v);
            return await fn();
          } finally { for (const [k, v] of Object.entries(kept)) await game.settings.set("mta20", k, v); }
        };
        const REF = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
        await check("AI (mock): pictures through each provider (xAI, OpenAI GPT Image, Google Nano Banana and Gemini 2.5 Flash Image), from words and from a reference picture, with costs", async () => {
          const I = await import("/systems/mta20/module/ai/images.mjs");
          const out = [];
          for (const [p, model] of [["grok", ""], ["openai", ""], ["gemini", ""], ["gemini", "gemini-2.5-flash-image"], ["gemini", "imagen-4.0-generate-001"]]) await withAi({ aiImageProvider: p, aiImageKey: "mock-key", aiImageBaseUrl: URLS[p], aiImageModel: model }, async () => {
            must(I.imagesReady(), `${p}: not ready`);
            const plain = model.startsWith("imagen") ? null : await I.generateImages({ prompt: "A rain-soaked laundromat at midnight", n: 1, aspect: "16:9", feature: "Smoke" });
            if (plain) must(plain.images[0]?.src?.startsWith("data:image/"), `${p} ${model}: no picture`);
            const ref = await I.generateImages({ prompt: "The same person, three-quarter view", n: 1, aspect: "1:1", reference: REF, feature: "Smoke" });
            must(ref.images[0]?.src?.startsWith("data:image/"), `${p} ${model}: no picture from the reference`);
            if (p === "openai") must(plain.cost > 0 && ref.cost > 0, `OpenAI: no cost estimate (${plain.cost}, ${ref.cost})`);
            if (p === "gemini" && !model) must(Math.abs(plain.cost - 0.0336) < 1e-6, `Nano Banana: cost ${plain.cost}`);
            if (p === "grok") must(plain.cost > 0, "xAI: no billed cost");
            out.push(`${p}${model ? ` ${model}` : ""}${plain?.cost != null ? ` $${plain.cost.toFixed(3)}` : ""}`);
          });
          return out.join("; ");
        });
        await check("AI (mock): a section's Use box: Voice off with its key kept hides read-aloud, says not ready and sends nothing; ticking it again restores it; collapsed sections still show their Use box and status", async () => {
          const Vo = await import("/systems/mta20/module/ai/voice.mjs");
          const SEC = await import("/systems/mta20/module/ai/sections.mjs");
          const Caps = await import("/systems/mta20/module/ai/caps.mjs");
          const off0 = foundry.utils.deepClone(game.settings.get("mta20", "aiSectionsOff")), open0 = localStorage.getItem("mta20.aiSectionsOpen"), auto0 = game.settings.get("mta20", "aiVoiceAuto");
          const sent = [], fetch0 = window.fetch;
          window.fetch = (u, ...a) => { const url = String(u?.url ?? u); if (url.includes(`:${MOCK_PORT}`)) sent.push(url); return fetch0(u, ...a); };
          let app = null;
          try {
            localStorage.removeItem("mta20.aiSectionsOpen");
            return await withAi({ aiVoiceKey_grok: "mock-key", aiVoiceProvider: "grok", aiVoiceModels: {}, aiVoiceList: {} }, async () => {
              await game.settings.set("mta20", "aiVoiceAuto", true);
              must(Vo.voiceReady() && Caps.aiCaps().voice, "voice isn't ready with its key");
              await SEC.setSectionOn("voice", false);
              must(!Vo.voiceReady() && !Caps.aiCaps().voice && !Vo.voiceProviders().length, "voice still counts as ready with its Use box off");
              must(game.settings.get("mta20", "aiVoiceKey_grok") === "mock-key", "the key was removed");
              sent.length = 0;
              let refused = false; try { await Vo.speak("Smoke: this must not be sent.", { provider: "grok", voice: "altair" }); } catch { refused = true; }
              must(refused && !sent.length, `a voice request was sent with Voice off (${sent.join(", ")})`);
              // The AI Storyteller window offers no read-aloud.
              const AS = await import("/systems/mta20/module/apps/ai-session.mjs");
              const w = await AS.openAiSession(); for (let i = 0; i < 30 && !w.rendered; i++) await sleep(100);
              await w.render(); await sleep(400);
              must(!w.element.querySelector("[data-read-aloud]"), "the AI Storyteller still offers read-aloud");
              await w.close();
              // The settings window: every section collapsed, each header showing its Use box and status.
              const { AiSettingsApp } = await import("/systems/mta20/module/ai/settings.mjs");
              app = await new AiSettingsApp().render({ force: true }); await sleep(600);
              const secs = [...app.element.querySelectorAll("details[data-section]")];
              must(secs.length === SEC.AI_SECTIONS.length, `${secs.length} sections`);
              must(secs.every(d => !d.open), "a section starts open");
              for (const d of secs) {
                const cb = d.querySelector("summary input[data-section-use]"), st = d.querySelector("summary [data-section-status]");
                must(cb && cb.offsetParent && st && st.offsetParent && st.textContent.trim(), `${d.dataset.section}: its Use box or status isn't shown collapsed`);
              }
              const voice = app.element.querySelector('details[data-section="voice"]');
              const vcb = voice.querySelector("input[data-section-use]"), vst = voice.querySelector("[data-section-status]");
              must(!vcb.checked && vst.dataset.state === "off", `voice header: checked ${vcb.checked}, ${vst.dataset.state}`);
              // Ticking it again (in the header) restores it, with the same key, and doesn't open the section.
              vcb.click(); await sleep(500);
              must(SEC.sectionOn("voice") && Vo.voiceReady(), "ticking Use didn't restore voice");
              must(vst.dataset.state === "ready", `the status after ticking: ${vst.dataset.state}`);
              must(!voice.open, "clicking the Use box opened the section");
              // Open or closed is remembered.
              voice.querySelector("summary .mta-ai-section-name").click(); await sleep(200);
              must(voice.open && JSON.parse(localStorage.getItem("mta20.aiSectionsOpen") || "{}").voice === true, "opening the section isn't remembered");
              // Narrow (detached or a small screen): the header wraps, nothing spills out.
              app.setPosition({ width: 340 }); await sleep(300);
              const hd = voice.querySelector("summary"); must(hd.scrollWidth <= hd.clientWidth + 2, "the header spills at a narrow width");
              return `voice off: hidden, not ready, nothing sent; ticked: ready; ${secs.length} collapsed headers with their boxes`;
            });
          } finally {
            window.fetch = fetch0;
            await app?.close();
            await game.settings.set("mta20", "aiSectionsOff", off0); await game.settings.set("mta20", "aiVoiceAuto", auto0);
            if (open0 == null) localStorage.removeItem("mta20.aiSectionsOpen"); else localStorage.setItem("mta20.aiSectionsOpen", open0);
          }
        });
        await check("AI (mock): keys are per section: a Gemini key in Music makes Music ready but not Speech to text (which offers to copy it), an ElevenLabs key in Sound effects leaves Voice alone, Text stays on xAI; the one-time move keeps a shared set-up working", async () => {
          const SEC = await import("/systems/mta20/module/ai/sections.mjs");
          const AG = await import("/systems/mta20/module/ai/audio-gen.mjs");
          const ST = await import("/systems/mta20/module/ai/stt.mjs");
          const PR = await import("/systems/mta20/module/ai/providers.mjs");
          const IM = await import("/systems/mta20/module/ai/images.mjs");
          const Vo = await import("/systems/mta20/module/ai/voice.mjs");
          const D = await import("/systems/mta20/module/ai/defaults.mjs");
          const { AiSettingsApp } = await import("/systems/mta20/module/ai/settings.mjs");
          const off0 = foundry.utils.deepClone(game.settings.get("mta20", "aiSectionsOff")), tier0 = game.settings.get("mta20", "featureTier");
          let app = null;
          const typeKey = async (el, v) => { el.value = v; el.dispatchEvent(new Event("change", { bubbles: true })); await sleep(900); };
          try {
            await game.settings.set("mta20", "featureTier", "full");
            for (const k of ["text", "images", "voice", "music", "sfx", "stt"]) await SEC.setSectionOn(k, true);
            const blank = { aiProvider: "grok", aiApiKey: "mock-key", aiImageProvider: "", aiImageKey: "", aiVideoProvider: "", aiVideoKey: "", aiVoiceProvider: "", aiVoiceKey: "",
              aiVoiceKey_grok: "", aiVoiceKey_openai: "", aiVoiceKey_gemini: "", aiVoiceKey_elevenlabs: "", aiMusicProvider: "gemini", aiMusicModel: "", aiMusicKey: "",
              aiSttProvider: "gemini", aiSttModel: "", aiSttKey: "", aiSfxProvider: "elevenlabs", aiSfxKey: "" };
            const out = await withAi(blank, async () => {
              must(!AG.musicReady() && !ST.sttReady() && !AG.sfxReady(), "ready before any key");
              app = await new AiSettingsApp().render({ force: true }); await sleep(600);
              const sec = k => app.element.querySelector(`details[data-section="${k}"]`);
              for (const [k, n] of [["music", "aiMusicKey"], ["stt", "aiSttKey"], ["sfx", "aiSfxKey"]]) {
                must(sec(k).querySelector(`input[name="${n}"]`), `${k} has no key box`);
                must(sec(k).querySelector("[data-company-status] .mta-warn") && sec(k).querySelector("[data-section-status]").dataset.state === "nokey", `${k} doesn't say it needs a key`);
              }
              must(!/Text, Pictures, Video or Voice|ElevenLabs key in Voice/.test(app.element.textContent), "an old 'needs the key elsewhere' line is still there");
              await typeKey(sec("music").querySelector('input[name="aiMusicKey"]'), "mock-gemini-music");
              must(AG.musicReady() && !ST.sttReady(), `a key in Music: music ${AG.musicReady()}, speech to text ${ST.sttReady()}`);
              must(PR.aiConfig().provider === "grok" && PR.aiConfig().apiKey === "mock-key", "Text changed");
              // Speech to text offers to copy it (only on a click).
              const copy = sec("stt").querySelector('[data-action="copyKey"][data-from="music"]');
              must(copy && sec("stt").querySelector("[data-section-status]").dataset.state === "nokey", "Speech to text doesn't offer Music's key, or took it");
              copy.click(); await sleep(900);
              must(ST.sttReady() && game.settings.get("mta20", "aiSttKey") === "mock-gemini-music", "copying the key didn't make Speech to text ready");
              // Changing Music's key afterwards leaves Speech to text's copy alone.
              await typeKey(sec("music").querySelector('input[name="aiMusicKey"]'), "mock-gemini-music-2");
              must(game.settings.get("mta20", "aiSttKey") === "mock-gemini-music", "Speech to text followed Music's key");
              await typeKey(sec("sfx").querySelector('input[name="aiSfxKey"]'), "mock-eleven-sfx");
              must(AG.sfxReady() && !Vo.voiceKey("elevenlabs") && !game.settings.get("mta20", "aiVoiceKey_elevenlabs"), "a key in Sound effects touched Voice, or didn't make them ready");
              // Pictures on the Text company with no key of its own isn't ready.
              await game.settings.set("mta20", "aiImageProvider", "grok");
              must(!IM.imageConfig().apiKey, "Pictures used the Text key");
              return "Music alone ready; Speech to text by an explicit copy; Sound effects without Voice; Pictures not from Text";
            });
            await app?.close(); app = null;
            // The move to per-section keys, for a set-up that relied on sharing: every section keeps working.
            const moved = await withAi({ ...blank, aiVoiceKey_gemini: "mock-gemini-shared", aiVoiceKey_elevenlabs: "mock-eleven-shared", aiChosenSections: { _v: 1 } }, async () => {
              must(!AG.musicReady() && !ST.sttReady() && !AG.sfxReady(), "before the move, the sections shouldn't count shared keys");
              const done = await D.migrateSectionKeys();
              must(game.settings.get("mta20", "aiMusicKey") === "mock-gemini-shared" && game.settings.get("mta20", "aiSttKey") === "mock-gemini-shared" && game.settings.get("mta20", "aiSfxKey") === "mock-eleven-shared", `after the move: ${done}`);
              must(game.settings.get("mta20", "aiImageKey") === "mock-key" && IM.imageConfig().provider === "grok" && IM.imageConfig().apiKey, "Pictures on xAI lost the Text key it used");
              must(game.settings.get("mta20", "aiVoiceKey_grok") === "mock-key", "Voice's xAI key wasn't kept from Text");
              must(AG.musicReady() && ST.sttReady() && AG.sfxReady(), "a section stopped working after the move");
              must(game.settings.get("mta20", "aiChosenSections")._keys === 1 && !(await D.migrateSectionKeys()).length, "the move runs more than once");
              return `moved ${done.length} keys`;
            });
            return `${out}; ${moved}`;
          } finally { await app?.close(); await game.settings.set("mta20", "aiSectionsOff", off0); await game.settings.set("mta20", "featureTier", tier0); }
        });
        await check("AI (mock): voices through each provider (xAI, OpenAI, Google Gemini 3.8 TTS and 2.5 TTS, ElevenLabs): speech, voice lists, costs", async () => {
          const Vo = await import("/systems/mta20/module/ai/voice.mjs");
          return withAi({ aiVoiceKey_grok: "mock-key", aiVoiceKey_openai: "mock-key", aiVoiceKey_gemini: "mock-key", aiVoiceKey_elevenlabs: "mock-key", aiVoiceProvider: "gemini", aiVoiceModels: {}, aiVoiceList: {} }, async () => {
            must(Vo.voiceProviders().length === 4, `providers with a key: ${Vo.voiceProviders().join(",")}`);
            must((await Vo.loadVoices("elevenlabs")).some(v => /female/.test(v.label)), "ElevenLabs voices have no labels");
            must((await Vo.loadVoices("grok")).some(v => /\(male\)/.test(v.label)), "xAI voices have no gender");
            const out = [];
            for (const [p, voice] of [["grok", "altair"], ["openai", "onyx"], ["gemini", "Charon"], ["elevenlabs", "el_mock_ada"]]) {
              const { blob, ext } = await Vo.speak("The dryers never stop turning.", { provider: p, voice, notes: "low and slow", speed: 0.9, feature: "Smoke" });
              must(blob.size > 4, `${p}: no audio`); out.push(`${p} .${ext}`);
            }
            await game.settings.set("mta20", "aiVoiceModels", { gemini: "gemini-2.5-flash-preview-tts" });
            const old = await Vo.speak("Older Gemini TTS.", { provider: "gemini", voice: "Kore" });
            must(old.ext === "wav" && old.blob.size > 44, "Gemini 2.5 TTS: no WAV");
            const near = (a, b) => Math.abs(a - b) < 1e-9;
            must(near(Vo.speechCost("grok", "", 1e6), 15) && near(Vo.speechCost("elevenlabs", "eleven_multilingual_v2", 1000), 0.08) && near(Vo.speechCost("gemini", "gemini-3.8-flash-tts", 150), 0.0045) && Vo.speechCost("openai", "gpt-4o-mini-tts", 100) === null, "speech prices");
            return `${out.join(", ")}; gemini 2.5 .wav`;
          });
        });
        await check("AI (mock): voice design through ElevenLabs and Google: previews, keep one, Google's others deleted; a taken voice's stand-in keeps the gender", async () => {
          const Vo = await import("/systems/mta20/module/ai/voice.mjs");
          const NV = await import("/systems/mta20/module/apps/npc-voice.mjs");
          const desc = "A woman in her sixties with a soft Louisiana drawl; low, smoky and unhurried.";
          const r = await withAi({ aiVoiceKey_elevenlabs: "mock-key", aiVoiceKey_gemini: "mock-key", aiVoiceList: {} }, async () => {
            must(Vo.designProviders().join(",") === "elevenlabs,gemini", `design providers ${Vo.designProviders()}`);
            const el = await Vo.designVoices(desc, { provider: "elevenlabs" });
            must(el.previews.length === 3 && el.provider === "elevenlabs", `ElevenLabs previews ${el.previews.length}`);
            const elId = await Vo.saveDesignedVoice({ name: "Smoke", description: desc, id: el.previews[0].id, provider: "elevenlabs" });
            const go = await Vo.designVoices(desc, { provider: "gemini", name: "Smoke" });
            must(go.previews.length === 2 && go.previews.every(p => /^voice_/.test(p.id)), "Google previews");
            const gId = await Vo.saveDesignedVoice({ name: "Smoke", description: desc, id: go.previews[0].id, rejected: [go.previews[1].id], provider: "gemini" });
            must(Vo.voiceOptions("gemini")[0].id === gId && Vo.voiceOptions("elevenlabs")[0].id === elId, "designed voices not in the lists");
            for (const p of [...el.previews, ...go.previews]) URL.revokeObjectURL(p.url);
            return `${elId}, ${gId}`;
          });
          const pool = [{ provider: "gemini", id: "Kore", label: "Kore (firm)" }, { provider: "openai", id: "coral", label: "coral (female, warm, friendly)" }, { provider: "grok", id: "luna", label: "Luna (female)" }];
          must(NV.nearestVoice({ provider: "openai", label: "nova (female, bright)" }, pool).id === "coral", "OpenAI label: gender not matched");
          must(NV.nearestVoice({ provider: "grok", label: "Eve (female)" }, pool).id === "luna", "xAI label: gender and company not matched");
          must(NV.nearestVoice({ provider: "gemini", label: "Puck (upbeat)" }, pool).id === "Kore", "no gender: same company not preferred");
          return `${r}; stand-ins by gender across providers`;
        });
        await check("AI (mock): speech to text through each provider (xAI, OpenAI, Google via Interactions and 2.5 generateContent, ElevenLabs), with costs", async () => {
          const T = await import("/systems/mta20/module/ai/stt.mjs");
          const clip = new Blob([new Uint8Array([26, 69, 223, 163, 1, 2, 3, 4])], { type: "audio/webm;codecs=opus" });
          const out = [];
          for (const [p, model] of [["grok", ""], ["openai", ""], ["gemini", ""], ["gemini", "gemini-2.5-flash"], ["elevenlabs", ""]]) await withAi({ aiVoiceKey_grok: "mock-key", aiVoiceKey_openai: "mock-key", aiVoiceKey_gemini: "mock-key", aiVoiceKey_elevenlabs: "mock-key", aiSttKey: "mock-key", aiSttProvider: p, aiSttModel: model, aiSttLanguage: "en" }, async () => {
            must(T.sttReady(), `${p}: not ready`);
            const text = await T.transcribe(clip, { seconds: 2.5, hints: ["Pip", "Sera"] });
            must(/door for wards/.test(text), `${p} ${model}: heard "${text}"`);
            const rate = T.sttPerHour(T.sttConfig());
            if (!model) must(rate > 0, `${p}: no price`);
            out.push(`${p}${model ? ` ${model}` : ""}${rate ? ` $${rate}/h` : ""}`);
          });
          return out.join("; ");
        });
        await check("AI (mock): video through each provider (xAI Grok Imagine, Google Gemini Omni); the smallest size follows the provider", async () => {
          const Vd = await import("/systems/mta20/module/ai/video.mjs");
          const out = [];
          for (const p of ["grok", "gemini"]) await withAi({ aiVideoProvider: p, aiVideoKey: "mock-key", aiVideoModel: "", aiVideoResolution: "720p", aiVideoSeconds: 4 }, async () => {
            must(Vd.videoReady(), `${p}: not ready`);
            must(Vd.smallestResolution() === (p === "grok" ? "480p" : "360p"), `${p}: smallest ${Vd.smallestResolution()}`);
            const r = await Vd.generateVideo({ prompt: "Rain on the laundromat window.", images: [], seconds: 4, resolution: "360p", feature: "Smoke" });
            must((r.blob?.size ?? 0) > 8 || r.url, `${p}: no clip`);
            must(r.cost > 0, `${p}: no cost`);
            out.push(`${p} $${r.cost.toFixed(2)}`);
          });
          return out.join("; ");
        });
        await check("AI (mock): music (ElevenLabs, Google Lyria) and sound effects (ElevenLabs) through each provider", async () => {
          const A = await import("/systems/mta20/module/ai/audio-gen.mjs");
          const out = [];
          for (const p of ["elevenlabs", "gemini"]) await withAi({ aiVoiceKey_elevenlabs: "mock-key", aiVoiceKey_gemini: "mock-key", aiMusicProvider: p, aiMusicKey: "mock-key", aiMusicModel: "", aiSfxProvider: "elevenlabs", aiSfxKey: "mock-key" }, async () => {
            must(A.musicReady() && A.sfxReady(), `${p}: not ready`);
            const music = await A.generateMusic({ prompt: "Low strings, rain", seconds: 20 });
            must(music.size > 4, `${p}: no music`); out.push(`music ${p}`);
            if (p === "elevenlabs") { const sfx = await A.generateSfx({ prompt: "A dryer door slams", seconds: 2 }); must(sfx.size > 4, "no sound effect"); out.push("sfx elevenlabs"); }
          });
          return out.join(", ");
        });
        await check("AI (mock): default picks follow the keys entered (one key, two keys), never change a provider the user chose, leave an older set-up alone, and the settings and wizard say so (detached too)", async () => {
          const D = await import("/systems/mta20/module/ai/defaults.mjs");
          const { AiSettingsApp } = await import("/systems/mta20/module/ai/settings.mjs");
          const W = await import("/systems/mta20/module/apps/setup-wizard.mjs");
          const P = D.defaultPicks;
          const eq = (a, b, what) => must(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)}`);
          eq(P(["openai"]), { text: "openai", images: "openai", voice: "openai", stt: "openai", video: "", music: "", sfx: "" }, "OpenAI only");
          eq(P(["anthropic", "elevenlabs"]), { text: "anthropic", images: "", voice: "elevenlabs", stt: "elevenlabs", video: "", music: "elevenlabs", sfx: "elevenlabs" }, "Anthropic and ElevenLabs");
          eq(P(["grok", "gemini"]), { text: "gemini", images: "grok", voice: "gemini", stt: "grok", video: "grok", music: "gemini", sfx: "" }, "xAI and Google");
          eq(P(["gemini"]), { text: "gemini", images: "gemini", voice: "gemini", stt: "gemini", video: "gemini", music: "gemini", sfx: "" }, "Google only");
          const empty = Object.fromEntries([...Object.values(D.SECTION_SETTING), "aiApiKey", "aiImageKey", "aiVideoKey", "aiVoiceKey", "aiVoiceKey_grok", "aiVoiceKey_openai", "aiVoiceKey_gemini", "aiVoiceKey_elevenlabs"].map(k => [k, ""]));
          const prov = () => Object.fromEntries(Object.entries(D.SECTION_SETTING).map(([s, k]) => [s, game.settings.get("mta20", k)]));
          const notes = [];
          // 1. Only an OpenAI key (in the company table): every section OpenAI can do gets OpenAI, with its key.
          await withAi({ ...empty, aiChosenSections: { _v: 1 }, aiVoiceKey_openai: "mock-key" }, async () => {
            const set = await D.applyDefaultProviders();
            eq(prov(), { text: "openai", images: "openai", voice: "openai", stt: "openai", video: "", music: "", sfx: "" }, "applied, OpenAI only");
            const C = await import("/systems/mta20/module/ai/providers.mjs"), I = await import("/systems/mta20/module/ai/images.mjs");
            // Keys are per section: the Voice key chose the company, but Text and Pictures wait for their own key (or a copy).
            must(!C.aiConfig().apiKey && !I.imageConfig().apiKey, "the Voice key was used for Text or Pictures");
            notes.push(`OpenAI key: ${set.length} sections`);
            // Applying again changes nothing.
            must(!(await D.applyDefaultProviders()).length, "a second pass changed something");
          });
          // 2. Two keys, a provider chosen and a section set to None by the user: those stay.
          await withAi({ ...empty, aiChosenSections: { _v: 1 }, aiVoiceKey_openai: "mock-key", aiVoiceKey_grok: "mock-key", aiImageProvider: "openai" }, async () => {
            await D.markChosen("stt");   // chose None
            await D.applyDefaultProviders();
            const now = prov();
            must(now.images === "openai" && now.stt === "" && now.text === "openai" && now.video === "grok" && now.voice === "openai", `chosen ones changed: ${JSON.stringify(now)}`);
            notes.push("chosen kept");
          });
          // 3. A browser set up before default picks: nothing is filled in.
          await withAi({ ...empty, aiChosenSections: {}, aiProvider: "grok", aiApiKey: "mock-key" }, async () => {
            must(!(await D.applyDefaultProviders()).length && game.settings.get("mta20", "aiImageProvider") === "", "an older set-up was changed");
            notes.push("older set-up untouched");
          });
          // 4. Hints in the settings (detached) and the wizard's preview, with an Anthropic key only.
          await withAi({ ...empty, aiChosenSections: { _v: 1 }, aiProvider: "anthropic", aiApiKey: "mock-key", aiBaseUrl: `http://localhost:${MOCK_PORT}` }, async () => {
            const app = new AiSettingsApp();
            try {
              await app.render(true); await sleep(900);
              if (app.detachWindow) { await app.detachWindow(); for (let i = 0; i < 60 && app.element.ownerDocument === document; i++) await sleep(150); }
              const gap = s => app.element.querySelector(`[data-gap=${s}]`)?.textContent ?? "";
              must(/Anthropic has no image model: choose another provider for pictures/.test(gap("images")), `pictures hint "${gap("images")}"`);
              must(/Anthropic/.test(gap("video")) && /audio/.test(gap("stt")), "no video or speech-to-text hint");
              must(!app.element.querySelector("[data-gap=text]"), "a text hint for a company that does text");
              notes.push("hints shown (detached)");
            } finally { await app.close(); }
            await game.settings.set("mta20", "aiVoiceKey_elevenlabs", "mock-key");
            const dismissed = game.settings.get("mta20", "setupWizardDismissed");
            const w = await W.openSetupWizard();
            try {
              w.step = 2; await w.render(); await sleep(400);
              must(/Voice → ElevenLabs/.test(w.element.querySelector("[data-defaults]")?.textContent ?? ""), `wizard preview: ${w.element.querySelector("[data-defaults]")?.textContent}`);
              w.element.querySelector("[data-action=next]").click();
              for (let i = 0; i < 30 && game.settings.get("mta20", "aiVoiceProvider") !== "elevenlabs"; i++) await sleep(100);
              must(game.settings.get("mta20", "aiVoiceProvider") === "elevenlabs" && game.settings.get("mta20", "aiSfxProvider") === "elevenlabs" && game.settings.get("mta20", "aiProvider") === "anthropic", "the wizard didn't set the defaults");
              notes.push("wizard set Voice, Music, Sound effects → ElevenLabs");
            } finally { await w.close(); await game.settings.set("mta20", "setupWizardDismissed", dismissed); }
          });
          return notes.join("; ");
        });
        await check("AI (mock): speech to chat: hold the key (not Foundry's voice-chat key) or the chat mic, speak, and it's words in chat as the character", async () => {
          const V = await import("/systems/mta20/module/apps/voice-input.mjs");
          const keys = ["aiProvider", "aiApiKey", "aiBaseUrl", "aiModel", "aiSttProvider", "aiSttModel", "aiSttLanguage", "aiSttKey", "sttEnabled", "sttSendNow"];
          const kept = Object.fromEntries(keys.map(k => [k, game.settings.get("mta20", k)]));
          let toks = [], msg;
          const box = () => document.querySelector("#chat-message");
          const clearBox = () => { const pm = box()?.querySelector(".ProseMirror[contenteditable=true]"); if (pm) { pm.focus(); document.execCommand("selectAll"); document.execCommand("delete"); pm.blur(); } else if (box()) box().value = ""; };
          try {
            for (const [k, v] of Object.entries({ aiProvider: "grok", aiApiKey: "mock-key", aiBaseUrl: `http://localhost:${MOCK_PORT}/v1`, aiModel: "grok-4.7", aiSttProvider: "grok", aiSttKey: "mock-key", aiSttModel: "", aiSttLanguage: "en", sttEnabled: true, sttSendNow: false }))
              await game.settings.set("mta20", k, v);
            must(game.keybindings.actions.has("mta20.pushToTalk"), "no speech-to-chat key");
            const ours = game.keybindings.get("mta20", "pushToTalk")?.[0]?.key, voice = game.keybindings.get("core", "pushToTalk")?.[0]?.key;
            must(ours && ours !== voice, `the key ${ours} is also Foundry's voice-chat push-to-talk`);
            await ui.chat.render(); await sleep(600);
            const btn = document.querySelector("#chat-controls .mta-ptt-btn"); must(btn, "no microphone button by the chat box");
            // 1. Hold the key: the words land in the chat box to check.
            clearBox(); document.activeElement?.blur?.();
            window.dispatchEvent(new KeyboardEvent("keydown", { key: "\\", code: ours, bubbles: true }));
            for (let i = 0; i < 20 && !document.getElementById("mta-ptt-indicator"); i++) await sleep(100);
            must(document.getElementById("mta-ptt-indicator"), "no listening sign while the key is held");
            await sleep(1200);
            window.dispatchEvent(new KeyboardEvent("keyup", { key: "\\", code: ours, bubbles: true }));
            for (let i = 0; i < 50 && !/door for wards/.test(String(box()?.value ?? "")); i++) await sleep(100);
            must(/door for wards/.test(String(box()?.value ?? "")), `chat box has "${box()?.value}"`);
            must(!document.getElementById("mta-ptt-indicator"), "the listening sign stayed");
            clearBox();
            // 2. Send at once, from the chat mic button, with the mage's token selected: a spoken line as the mage.
            await game.settings.set("mta20", "sttSendNow", true);
            toks = await place([mage, 0, 300]); select(toks);
            const before = game.messages.size;
            btn.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1 })); await sleep(1200);
            btn.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 1 }));
            for (let i = 0; i < 50 && !(msg = game.messages.contents.slice(before).find(m => m.getFlag("mta20", "spoken"))); i++) await sleep(100);
            must(msg, "no spoken chat line");
            must(/door for wards/.test(msg.content) && msg.speaker.actor === mage.id, `"${msg.content}" from ${msg.speaker.alias}`);
            // 3. A player's clip, as the Storyteller's browser gets it: a Foundry user query (point to point; the sender
            // is the one Foundry's server reports), never broadcast on the system socket.
            const clip = { type: "audio/webm", seconds: 1, data: btoa("\x1a\x45\xdf\xa3fake") };
            must(typeof CONFIG.queries["mta20.stt"] === "function", "no mta20.stt query");
            const reply = await CONFIG.queries["mta20.stt"](clip, { user: game.user });
            must(/door for wards/.test(reply.text ?? "") && !("to" in reply), `reply ${JSON.stringify(reply)}`);
            // No sender (or one not connected): refused. Over the limit: refused, without a transcription.
            must(/connected player/.test((await V.answerRequest(clip, { user: null })).error ?? ""), "a clip with no sender was transcribed");
            const offline = game.users.find(u => !u.active);
            if (offline) must(/connected player/.test((await V.answerRequest(clip, { user: offline })).error ?? ""), "a clip from an offline user was transcribed");
            const keptLimit = game.settings.get("mta20", "advSttPerMinute"); await game.settings.set("mta20", "advSttPerMinute", 1);
            try { must(/recordings? in a minute/.test((await V.answerRequest(clip, { user: game.user })).error ?? ""), "the per-minute limit didn't hold"); }
            finally { await game.settings.set("mta20", "advSttPerMinute", keptLimit); }
            // The socket carries no recordings any more: a broadcast stt-request is ignored.
            must(!/stt-request|stt-result/.test(await (await fetch("/systems/mta20/module/apps/voice-input.mjs")).text()), "voice-input still uses the socket");
            return `chat box, then "${msg.speaker.alias}" said it`;
          } finally {
            clearBox();
            // Foundry's chat pop-up animates a new message in; deleting it mid-way throws inside Foundry.
            if (msg) { await sleep(800); await msg.delete(); }
            if (toks.length) await canvas.scene.deleteEmbeddedDocuments("Token", toks.map(t => t.id));
            for (const [k, v] of Object.entries(kept)) await game.settings.set("mta20", k, v);
          }
        });
        await check("Speech to chat at a shared computer: a line that starts with a character's name is theirs; \"I…\" alone is flagged", async () => {
          const V = await import("/systems/mta20/module/apps/voice-input.mjs");
          const kept = { sttSendNow: game.settings.get("mta20", "sttSendNow") };
          let player, toks = [], msgs = [];
          const box = () => document.querySelector("#chat-message");
          const clearBox = () => { const pm = box()?.querySelector(".ProseMirror[contenteditable=true]"); if (pm) { pm.focus(); document.execCommand("selectAll"); document.execCommand("delete"); pm.blur(); } };
          try {
            // The mage is a player's character; the NPC's token is called "Guard".
            player = await User.implementation.create({ name: "Smoke Test Player", role: CONST.USER_ROLES.PLAYER });
            await mage.update({ [`ownership.${player.id}`]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER });
            toks = await place([mage, 0, 400], [npc, 100, 400]); await toks.find(t => t.actorId === npc.id).update({ name: "Guard" }); canvas.tokens.releaseAll();
            const a = V.detectSpeaker("Smoke Test Mage: I attack the alligator");
            must(a?.actor?.id === mage.id && a.text === "I attack the alligator", `full name: ${JSON.stringify({ actor: a?.actor?.name, text: a?.text })}`);
            const b = V.detectSpeaker("smoke attacks the alligator");
            must(b?.actor?.id === mage.id && b.text === "smoke attacks the alligator", `first name: ${JSON.stringify({ actor: b?.actor?.name, text: b?.text })}`);
            must(!V.detectSpeaker("I attack the alligator"), "\"I…\" was given to someone");
            const nick = V.namesOf('Dr. Philippa "Pip" Quillfeather'); must(nick.includes("Pip") && nick.includes("Philippa") && !nick.includes("Dr"), `names: ${nick.join(", ")}`);
            // Misheard as an address ("Smook, I…" for Smoke): the same sound and first letter, only before a comma or colon.
            must(V.detectSpeaker("Smook, I open the door")?.actor?.id === mage.id && !V.detectSpeaker("Smook opens the door"), "a misheard name said as an address isn't matched (or a plain word is)");
            must(V.soundsLike("Sarah") === V.soundsLike("Sera"), "Sarah and Sera don't sound alike");
            must(!V.detectSpeaker("Guard the door!"), "an NPC token's name took the line");
            // Send at once, nothing selected: the named line goes to the mage's token, without the "Name,".
            await game.settings.set("mta20", "sttSendNow", true);
            const m1 = await V.deliver("Smoke Test Mage, I climb the fence"); msgs.push(m1);
            must(m1.speaker.actor === mage.id && m1.speaker.token === toks.find(t => t.actorId === mage.id).id && /^<p>I climb the fence<\/p>$/.test(m1.content) && m1.getFlag("mta20", "spoken"), `sent: ${m1.speaker.alias} "${m1.content}"`);
            if (!game.user.character) {
              const m2 = await V.deliver("I look around"); msgs.push(m2);
              must(m2.getFlag("mta20", "unnamed"), "an unnamed \"I…\" isn't flagged");
            }
            // Check first: the line sent from the chat box is spoken and goes to the named character too.
            await game.settings.set("mta20", "sttSendNow", false);
            clearBox(); await V.deliver("Smoke Test Mage: I jump the gap"); await sleep(200);
            const m3 = await ChatMessage.implementation.create({ content: "<p>Smoke Test Mage: I jump the gap</p>", speaker: ChatMessage.implementation.getSpeaker() }); msgs.push(m3);
            must(m3.getFlag("mta20", "spoken") && m3.speaker.actor === mage.id && /^<p>I jump the gap<\/p>$/.test(m3.content), `from the box: ${m3.speaker.alias} "${m3.content}"`);
            return `"${a.text}" as ${a.actor.name}; unnamed lines flagged`;
          } finally {
            clearBox();
            await sleep(800); for (const m of msgs) await m?.delete();
            if (toks.length) await canvas.scene.deleteEmbeddedDocuments("Token", toks.map(t => t.id));
            if (player) { const o = { ...mage.ownership }; delete o[player.id]; await mage.update({ ownership: o }, { diff: false, recursive: false }).catch(() => {}); }
            await player?.delete();
            await game.settings.set("mta20", "sttSendNow", kept.sttSendNow);
          }
        });
        await check("Voice learning (off by default): learns a voice from named lines, then gives an unnamed \"I…\" to it; a stranger stays unnamed; a correction teaches", async () => {
          const V = await import("/systems/mta20/module/apps/voice-input.mjs");
          const L = await import("/systems/mta20/module/apps/voice-learn.mjs");
          const { AiSettingsApp } = await import("/systems/mta20/module/ai/settings.mjs");
          must(!game.settings.get("mta20", "voiceLearn"), "voice learning is on by default");
          const kept = { sttSendNow: game.settings.get("mta20", "sttSendNow"), voicePrints: game.settings.get("mta20", "voicePrints"), aiSttProvider: game.settings.get("mta20", "aiSttProvider") };
          let player, toks = [], msgs = [], app;
          // Stand-in voices: two directions in 512 numbers, with a little noise each time (the real model isn't downloaded here).
          const voice = k => Array.from({ length: 512 }, (_, i) => (i % 2 === k ? 1 : 0) + (Math.random() - 0.5) * 0.15);
          let speaking = 0;
          L.EMBED.fn = async () => voice(speaking);
          const say = async text => { const m = await V.deliver(text, { print: await L.voiceprint(new Blob([new Uint8Array(8)]), 3) }); msgs.push(m); await sleep(250); return m; };
          try {
            await game.settings.set("mta20", "aiSttProvider", "grok");
            app = new AiSettingsApp(); await app.render(true); await sleep(1000);
            must(/Turn on voice learning/.test(app.element.querySelector("[data-voice-learn]")?.textContent ?? ""), "no voice learning switch in AI Assistant");
            await app.close(); app = null;
            await game.settings.set("mta20", "voiceLearn", true); await L.forgetVoices();
            await game.settings.set("mta20", "sttSendNow", true);
            player = await User.implementation.create({ name: "Smoke Test Player", role: CONST.USER_ROLES.PLAYER });
            await mage.update({ [`ownership.${player.id}`]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER });
            toks = await place([mage, 0, 500]); canvas.tokens.releaseAll();
            // The mage's player names themselves three times: their voice is learned.
            speaking = 0;
            for (const t of ["Smoke Test Mage: I check the window", "Smoke Test Mage: I listen at the door", "Smoke Test Mage, I light a candle"]) await say(t);
            const k = L.known(); must(k.length === 1 && k[0].lines === 3 && k[0].name === mage.name, `learned ${JSON.stringify(k)}`);
            // Then an unnamed "I…" in the same voice: given to the mage, marked as recognised.
            const m1 = await say("I draw my knife");
            must(m1.speaker.actor === mage.id && m1.getFlag("mta20", "voice")?.sure && !m1.getFlag("mta20", "unnamed"), `same voice: ${m1.speaker.alias} ${JSON.stringify(m1.flags.mta20)}`);
            // A voice it doesn't know: not given to anyone.
            speaking = 1;
            const m2 = await say("I run for the car");
            if (!game.user.character) must(m2.getFlag("mta20", "unnamed") && !m2.getFlag("mta20", "voice")?.sure, `stranger: ${m2.speaker.alias} ${JSON.stringify(m2.flags.mta20)}`);
            // Corrected with "Spoken by…": the line is the mage's, and that voice is learned for them too.
            await L.setSpeaker(m2, mage); await sleep(300);
            must(game.messages.get(m2.id).speaker.actor === mage.id && L.known()[0].lines === 4, `after the correction: ${game.messages.get(m2.id).speaker.alias}, ${L.known()[0]?.lines} lines`);
            await L.forgetVoices(); must(!L.known().length, "voices not forgotten");
            return `learned from 3 named lines; "I draw my knife" → ${m1.speaker.alias} (${m1.flags.mta20.voice.score}%)`;
          } finally {
            L.EMBED.fn = null; await app?.close();
            await sleep(800); for (const m of msgs) await m?.delete?.();
            if (toks.length) await canvas.scene.deleteEmbeddedDocuments("Token", toks.map(t => t.id));
            if (player) { const o = { ...mage.ownership }; delete o[player.id]; await mage.update({ ownership: o }, { diff: false, recursive: false }).catch(() => {}); await player.delete(); }
            await game.settings.set("mta20", "voiceLearn", false);
            for (const [k2, v] of Object.entries(kept)) await game.settings.set("mta20", k2, v);
          }
        });
        await check("AI (mock): close an adventure (outcome), then a new one follows it: own folder, linked, a returning NPC reuses their actor", async () => {
          const A = await import("/systems/mta20/module/apps/adventures.mjs");
          const J = await import("/systems/mta20/module/apps/journal-generator.mjs");
          const made = [];
          let gen;
          try {
            // A played-to-be adventure: its journal folder, a plan, and its Actors folder with Sister Odile.
            const folder = await Folder.implementation.create({ name: "Smoke Test Adventure A", type: "JournalEntry" }); made.push(folder);
            await JournalEntry.implementation.create({ name: "Smoke Test plan", folder: folder.id, pages: [{ name: "Plan", type: "text", text: { content: "<p>Sister Odile guards the ledger in the Chantry.</p>" } }] });
            const af = await Folder.implementation.create({ name: "Smoke Test Adventure A", type: "Actor" }); made.push(af);
            const odile = await Actor.implementation.create({ name: "Sister Odile", type: "mortal", folder: af.id });
            // The folder's right-click menu offers Close the adventure.
            await ui.journal.render(); await sleep(300);
            const opts = []; Hooks.callAll("getFolderContextOptions", ui.journal, opts);
            const header = ui.journal.element.querySelector(`[data-uuid="${folder.uuid}"] .folder-header`);
            const close = opts.find(o => /Close the adventure/.test(game.i18n.localize(o.label))); must(close && header && close.visible(header), "no Close the adventure in the folder menu");
            must(!A.playedAdventures().includes(folder), "played before it was closed");
            // Following it isn't allowed yet: it hasn't been played.
            let refused = false; try { await J.composeJournal({ kind: "story", description: "", follow: folder.id }); } catch { refused = true; }
            must(refused, "an unplayed adventure was followed");
            // Close it: the outcome is drafted, saved in the folder, and it counts as played.
            const { outcome, recaps } = await A.draftOutcome(folder, "Odile got away with the ledger.");
            must(outcome.cast?.some(c => c.name === "Sister Odile" && c.return === "bring"), `cast ${JSON.stringify(outcome.cast)}`);
            await A.saveOutcome(folder, outcome, recaps);
            must(A.playedAdventures().some(f => f.id === folder.id), "not played after closing");
            must(game.journal.some(j => j.folder?.id === folder.id && j.getFlag("mta20", "adventureOutcome") === folder.id), "no Outcome journal in the folder");
            // The Journal Generator: Follow adventure seed lists it, with Odile to bring back.
            gen = new J.JournalGenerator(); gen.inputs.kind = "story"; gen.inputs.seed = "follow"; await gen.render(true); await sleep(600);
            const sel = gen.element.querySelector("select[data-field=follow]");
            must(sel && [...sel.options].some(o => o.value === folder.id), "the adventure isn't offered to follow");
            const pick = gen.element.querySelector('select[data-pick="Sister Odile"]'); must(pick?.value === "bring", `Odile: ${pick?.value}`);
            await gen.close(); gen = null;
            // A follow-up: its own adventure folder, following A; Odile is the same actor, with what happened in her notes.
            const { doc, folder: nf } = await J.composeJournal({ kind: "story", description: "", follow: folder.id, picture: false }); made.unshift(nf);
            must(A.advFlag(nf)?.follows === folder.id && A.advFlag(nf).status === "running" && doc.folder?.id === nf.id, `new folder ${JSON.stringify(A.advFlag(nf))}`);
            const row = doc.getFlag("mta20", "aiJournal").npcs.find(n => n.name === "Sister Odile");
            must(row?.uuid === odile.uuid && row.returning, `Odile's row: ${JSON.stringify(row)}`);
            must(/Since Smoke Test Adventure A/.test(game.actors.get(odile.id).system.notes), "her notes don't say what happened");
            return `"${doc.name}" follows "${folder.name}"; Odile returns as herself`;
          } finally {
            await gen?.close();
            for (const f of made) await f.delete({ deleteSubfolders: true, deleteContents: true }).catch(() => {});
          }
        });
        await check("AI (mock): the Chronicle: closing an adventure adds it (timeline, cast, places), the reviewed world changes go in, follow-ups read it, rumours for the players", async () => {
          const A = await import("/systems/mta20/module/apps/adventures.mjs");
          const C = await import("/systems/mta20/module/apps/chronicle.mjs");
          const J = await import("/systems/mta20/module/apps/journal-generator.mjs");
          const keptJ = C.chronicleJournal(), keptData = keptJ ? foundry.utils.deepClone(keptJ.getFlag("mta20", "chronicle")) : null;
          const street = () => game.journal.find(x => x.getFlag("mta20", "wordOnTheStreet"));
          const hadStreet = !!street(), hadDraft = !!game.journal.find(x => x.getFlag("mta20", "wordOnTheStreetDraft"));
          const made = [];
          try {
            if (keptJ) { await keptJ.unsetFlag("mta20", "chronicle"); await keptJ.setFlag("mta20", "chronicle", {}); }
            const folder = await Folder.implementation.create({ name: "Smoke Test Adventure C", type: "JournalEntry" }); made.push(folder);
            await JournalEntry.implementation.create({ name: "Smoke Test plan C", folder: folder.id, pages: [{ name: "Plan", type: "text", text: { content: "<p>Odile and the ledger.</p>" } }] });
            const { outcome, recaps } = await A.draftOutcome(folder, "Odile escaped.");
            await A.saveOutcome(folder, outcome, recaps);
            // Taken in without review first: the timeline, cast and places.
            let c = (await C.chronicleAfterClose(folder, outcome, { review: false }), C.chronicle());
            must(c.timeline.some(t => t.folderId === folder.id) && c.cast.some(p => p.name === "Sister Odile" && p.fate === "escaped") && c.places.some(p => p.name === "The Chantry"), `merged: ${JSON.stringify({ t: c.timeline.length, cast: c.cast.map(p => p.name), places: c.places.map(p => p.name) })}`);
            must(C.chronicleJournal()?.ownership?.default === CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE && C.chronicleJournal().pages.getName("Timeline"), "the Chronicle journal isn't Storyteller-only with its pages");
            // The world changes: proposed, then approved as reviewed (all ticked; the new scheme too).
            const u = await C.proposeUpdate(folder, outcome, c);
            C.applyUpdate(c, folder, { timeline: u.timeline, factions: u.factions, schemes: [], new_schemes: u.new_schemes, new_consequences: u.new_consequences, old: {} });
            await C.saveChronicle(c); c = C.chronicle();
            must(c.factions.some(f => f.name === "The Syndicate") && c.schemes.some(s => s.name === "The Ledger Gambit" && s.stage === 0) && c.consequences.some(x => x.status === "pending" && x.when === "next"), "the world changes didn't go in");
            // The review form opens with the proposal (closed without saving).
            const rp = C.reviewUpdate(folder, u, c); let dlg;
            for (let i = 0; i < 30 && !(dlg = [...foundry.applications.instances.values()].find(a => /The chronicle after/.test(a.title))); i++) await sleep(100);
            must(dlg?.element.querySelector("input[name=c0effect]")?.value?.includes("Syndicate buyer"), "the review doesn't show the new consequence");
            await dlg.close(); await rp;
            // A follow-up reads it: the consequence that's due is in what the writer is told.
            const fc = A.followContext(folder, {});
            must(/<chronicle>/.test(fc.text) && /Syndicate buyer approaches/.test(fc.text) && /Ledger Gambit/.test(fc.text), "the follow-up isn't told the chronicle");
            // The window: its tabs, the timeline with the adventure.
            const app = await C.openChronicle(); await sleep(500); app.tab = "timeline"; await app.render(); await sleep(300);
            must(app.element.textContent.includes("Smoke Test Adventure C"), "the timeline doesn't list it");
            app.tab = "schemes"; await app.render(); await sleep(200);
            app.element.querySelector("[data-action=stage][data-d='1']").click(); await sleep(500);
            must(C.chronicle().schemes[0].stage === 1, "the scheme didn't advance");
            await app.close();
            // Word on the street: drafted where only the Storyteller sees it, then published (edited) to the players' journal.
            const d = await C.wordOnTheStreet();
            must(d.draft && d.rumours.length >= 2 && d.journal.ownership.default === CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE && !d.journal.getFlag("mta20", "wordOnTheStreet"), "the rumours didn't start as a Storyteller-only draft");
            const rv = C.reviewRumours(d); let rdlg;
            for (let i = 0; i < 30 && !(rdlg = [...foundry.applications.instances.values()].find(a => /check before the players see it/.test(a.title))); i++) await sleep(100);
            must(rdlg?.element.querySelector("textarea[name=r0]")?.value === d.rumours[0], "the review doesn't show the rumours");
            rdlg.element.querySelector("textarea[name=r0]").value = "Edited by the Storyteller.";
            rdlg.element.querySelector("textarea[name=r1]").value = "";
            rdlg.element.querySelector('button[data-action="publish"]').click();
            const r = await rv;
            must(r.published && r.journal.ownership.default >= CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER && r.rumours[0] === "Edited by the Storyteller." && r.rumours.length === d.rumours.length - 1 && !d.journal.pages.get(d.page.id), `not published as edited: ${JSON.stringify(r.rumours)}`);
            // Dated in the story, not the real world.
            const K = await import("/systems/mta20/module/apps/clock.mjs");
            const pg = r.journal.pages.contents.reduce((a, b) => ((a.sort ?? 0) <= (b.sort ?? 0) ? a : b));
            must(pg.name.startsWith(`${K.fmtDay()}:`), `rumours page not dated in the story: ${pg.name} (story: ${K.fmtDay()})`);
            return `${c.consequences.length} consequence(s), ${c.schemes.length} scheme(s); ${r.rumours.length} rumours`;
          } finally {
            for (const f of made) await f.delete({ deleteSubfolders: true, deleteContents: true }).catch(() => {});
            const j = C.chronicleJournal();
            if (keptJ) { await keptJ.unsetFlag("mta20", "chronicle"); if (keptData) await keptJ.setFlag("mta20", "chronicle", keptData); }
            else await j?.delete();
            if (!hadStreet) await street()?.delete();
            if (!hadDraft) await game.journal.find(x => x.getFlag("mta20", "wordOnTheStreetDraft"))?.delete();
          }
        });
        await check("AI (mock): Write it as a book: the chain from the first seed, a chapter each; again adds only what's new; the players can read it", async () => {
          const A = await import("/systems/mta20/module/apps/adventures.mjs");
          const B = await import("/systems/mta20/module/apps/book.mjs");
          const made = [];
          let book;
          try {
            // A played first adventure, and a second that follows it and is still being played.
            const a = await Folder.implementation.create({ name: "Smoke Test Book A", type: "JournalEntry", flags: { mta20: { adventure: { status: "running", follows: null, startedAt: Date.now() - 1000 } } } }); made.push(a);
            await JournalEntry.implementation.create({ name: "Smoke plan A", folder: a.id, pages: [{ name: "Plan", type: "text", text: { content: "<p>Odile guards the ledger.</p>" } }] });
            const { outcome, recaps } = await A.draftOutcome(a, "Odile escaped."); await A.saveOutcome(a, outcome, recaps);
            const b = await A.adventureFolder("Smoke Test Book B", { follows: a.id }); made.push(b);
            await JournalEntry.implementation.create({ name: "Smoke plan B", folder: b.id, pages: [{ name: "Plan", type: "text", text: { content: "<p>Odile calls in a debt.</p>" } }] });
            must(B.chainOf(b).map(f => f.id).join() === `${a.id},${b.id}`, "the chain isn't first seed first");
            // The folder menu offers it.
            await ui.journal.render(); await sleep(300);
            const opts = []; Hooks.callAll("getFolderContextOptions", ui.journal, opts);
            const header = ui.journal.element.querySelector(`[data-uuid="${b.uuid}"] .folder-header`);
            must(opts.find(o => /Write it as a book/.test(game.i18n.localize(o.label)))?.visible(header), "no Write it as a book in the folder menu");
            const r = await B.writeBook(b, { players: true });
            book = r.journal;
            const pages = book.pages.contents.sort((x, y) => x.sort - y.sort).map(p => p.name);
            must(r.written.length === 2 && pages.length === 2 && /^Chapter 1: /.test(pages[0]) && /^Chapter 2: .*\(so far\)$/.test(pages[1]), `pages: ${pages.join(" | ")}`);
            must(book.ownership.default >= CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER && /The Book of Smoke Test Book A/.test(book.name), "not the players' book of the first adventure");
            // A book the players read is written player-safe: what the characters learned, never the plan's secrets.
            must(B.chapterTask(true).some(t => /Leave out the plan's secrets/.test(t)) && !B.chapterTask(false).some(t => /Leave out the plan's secrets/.test(t)), "no player-safe instructions for the players' book");
            // Again, with nothing new: no chapter is rewritten.
            const again = await B.writeBook(b, {});
            must(again.written.length === 0 && again.skipped.length === 2, `again: wrote ${again.written.join(", ")}`);
            return `${pages.length} chapters in "${book.name}"`;
          } finally {
            await book?.delete();
            for (const f of made) await f.delete({ deleteSubfolders: true, deleteContents: true }).catch(() => {});
          }
        });
        await check("The clock: in-game dates; when time passes, scheme stages and dated consequences that came due are reviewed and applied", async () => {
          const K = await import("/systems/mta20/module/apps/clock.mjs");
          const C = await import("/systems/mta20/module/apps/chronicle.mjs");
          const t0 = game.time.worldTime, start = game.settings.get("mta20", "chronicleStart");
          const keptJ = C.chronicleJournal(), keptData = keptJ ? foundry.utils.deepClone(keptJ.getFlag("mta20", "chronicle")) : null;
          let app;
          try {
            await game.settings.set("mta20", "chronicleStart", "2026-12-23T20:00");
            must(/2026/.test(K.fmt(0)) && /Dec/.test(K.fmt(0)), `the start reads ${K.fmt(0)}`);
            must(K.parseSpan("2 weeks") === 14 * 86400 && K.parseSpan("+6h") === 21600 && K.parseSpan("soon") === null, "amounts of time aren't read");
            // A scheme that moves a stage a week, a consequence due in three days.
            const c = C.chronicle();
            c.schemes = [{ id: "smk1", name: "Smoke Test Scheme", goal: "test", stages: ["one", "two", "three", "four"], stage: 0, status: "active", every: 7, next: t0 + 7 * 86400, log: [] }];
            c.consequences = [{ id: "smk2", effect: "Smoke test: the ferry stops", from: "test", when: "date", due: t0 + 3 * 86400, condition: "", status: "pending" }];
            c.timeline = []; await C.saveChronicle(c);
            const due = K.dueBetween(C.chronicle(), t0, t0 + 8 * 86400);
            must(due.schemes[0]?.steps === 1 && due.consequences.length === 1, `due: ${JSON.stringify(due)}`);
            // Eight days pass: the review appears; apply it.
            await K.advance(8 * 86400);
            let d; for (let i = 0; i < 50 && !(d = [...foundry.applications.instances.values()].find(a => /While time passed/.test(a.title))); i++) await sleep(100);
            must(d, "no review of what came due");
            must(/Smoke Test Scheme/.test(d.element.textContent) && /the ferry stops/.test(d.element.textContent), "the review doesn't list them");
            d.element.querySelector("footer button")?.click();
            for (let i = 0; i < 30 && C.chronicle().schemes[0]?.stage !== 1; i++) await sleep(100);
            const after = C.chronicle();
            must(after.schemes[0].stage === 1 && after.schemes[0].next === t0 + 14 * 86400 && after.consequences[0].status === "landed", `after: ${JSON.stringify({ s: after.schemes[0], c: after.consequences[0] })}`);
            // The window: the clock bar moves it on.
            app = await C.openChronicle(); await sleep(500);
            must(app.element.querySelector(".mta-chron-clock"), "no clock in the Chronicle");
            const before = game.time.worldTime; app.element.querySelector('[data-action=tick][data-s="3600"]').click(); await sleep(800);
            must(game.time.worldTime === before + 3600, "+1 hour didn't move the clock");
            // /time.
            const n = game.messages.size; Hooks.call("chatMessage", ui.chat, "/time", {}); await sleep(600);
            must(game.messages.contents.slice(n).some(m => /2027|2026/.test(m.content)), "/time didn't say the date");
            return `${K.fmt()}: the scheme moved to stage 2, the ferry consequence landed`;
          } finally {
            await app?.close();
            for (const a of [...foundry.applications.instances.values()]) if (/While time passed/.test(a.title)) await a.close();
            await game.time.set(t0); await sleep(1200);
            if (keptJ) { await keptJ.unsetFlag("mta20", "chronicle"); if (keptData) await keptJ.setFlag("mta20", "chronicle", keptData); } else await C.chronicleJournal()?.delete();
            await game.settings.set("mta20", "chronicleStart", start);
          }
        });
        await check("Ages and downtime recovery: an age becomes a birth date; healing by the M20 chart (its own example), Willpower, Paradox, a Node", async () => {
          const K = await import("/systems/mta20/module/apps/clock.mjs");
          const t0 = game.time.worldTime, start = game.settings.get("mta20", "chronicleStart");
          const kept = foundry.utils.deepClone(mage.system), node = [];
          try {
            await game.settings.set("mta20", "chronicleStart", "2026-12-23T20:00");
            // Ages: typing 30 makes a birth date; a year on, they're 31; "doesn't age" keeps it.
            await mage.update({ "flags.mta20.setAge": 30 });
            must(mage.system.identity.born === K.bornForAge(30) && /^19\d\d-/.test(mage.system.identity.born) && K.ageOf(mage) === 30, `born ${mage.system.identity.born}, age ${K.ageOf(mage)}`);
            must(K.ageOf(mage, t0 + 366 * 86400) === 31, "a year on isn't 31");
            await mage.sheet.render(true); await sleep(700); mage.sheet.changeTab?.("bio", "primary"); await sleep(300);
            must(/30 on/.test(mage.sheet.element.querySelector(".mta-age")?.textContent ?? ""), "the Bio tab doesn't show the age");
            await mage.update({ "system.identity.ageless": true });
            must(mage.system.identity.ageFixed === 30 && K.ageOf(mage, t0 + 5 * 366 * 86400) === 30, "doesn't age, but did");
            // Ticked first, age typed after: the typed age is the one kept; and it shows with no birth date at all.
            await mage.update({ "flags.mta20.setAge": 81 });
            must(mage.system.identity.ageFixed === 81 && K.ageOf(mage, t0 + 5 * 366 * 86400) === 81, `typed after ticking: fixed ${mage.system.identity.ageFixed}`);
            await mage.update({ "system.identity.born": "" });
            must(K.ageOf(mage) === 81, `no birth date: ${K.ageOf(mage)}`);
            await mage.update({ "system.identity.born": K.bornForAge(30) });
            await mage.update({ "system.identity.ageless": false, "system.identity.ageFixed": 0 });
            await mage.sheet.close();
            // M20 p. 409's example: three lethal and two bashing heal in four hours (the bashing) plus eleven days.
            await mage.update({ "system.health.lethal": 3, "system.health.bashing": 2, "system.health.aggravated": 0, "flags.mta20.healProgress": 0,
              "system.willpower.value": 2, "system.willpower.max": 5, "system.wheel.paradox": 3, "system.wheel.permanent": 0, "system.wheel.quintessence": 1 });
            const h4 = K.downtimeFor(mage, 4 * 3600);
            must(h4.heal.bashing === 2 && h4.heal.lethal === 0, `4 hours: ${JSON.stringify(h4.heal)}`);
            const all = K.downtimeFor(mage, 4 * 3600 + 11 * 86400);
            must(all.heal.bashing === 2 && all.heal.lethal === 3, `4 hours + 11 days: ${JSON.stringify(all.heal)}`);
            const alone = K.downtimeFor(mage, 30 * 86400, { care: false });
            must(alone.heal.bashing === 0 && /needs medical care/.test(alone.blocked ?? ""), `without care: ${JSON.stringify(alone)}`);
            // Willpower a night, Paradox under 5 a week, a Node's Quintessence.
            // A Node pays out; the Avatar rating is how much Quintessence the mage can hold (M20 p. 332): 1 held, room for 4.
            node.push(...await mage.createEmbeddedDocuments("Item", [{ name: "Node", type: "background", system: { value: 2 } }, { name: "Avatar", type: "background", system: { value: 5 } }]));
            const wk = K.downtimeFor(mage, 14 * 86400);
            must(wk.wp === 3 && wk.paradox === 2 && wk.quint === 4 && wk.tass === 4, `two weeks: ${JSON.stringify({ wp: wk.wp, px: wk.paradox, q: wk.quint, t: wk.tass })}`);
            await K.applyDowntime(mage, wk);
            must(mage.system.health.lethal === 0 && mage.system.willpower.value === 5 && mage.system.wheel.paradox === 1 && mage.system.wheel.quintessence === 5, "the recovery wasn't applied");
            return "age 30 → 31; healed as the book's example; +3 Willpower, −2 Paradox, +4 Quintessence";
          } finally {
            if (node.length) await mage.deleteEmbeddedDocuments("Item", node.map(i => i.id));
            await mage.update({ "system.health": kept.health, "system.willpower": kept.willpower, "system.wheel": kept.wheel, "system.identity.born": "", "system.identity.ageless": false, "system.identity.ageFixed": 0, "flags.mta20.healProgress": 0 });
            await game.time.set(t0); await game.settings.set("mta20", "chronicleStart", start);
          }
        });
        await check("Time travel: a scene's own era; a trip to 1888 holds home time; home again (two ways), ages follow lived time; backward travel can be forbidden", async () => {
          const K = await import("/systems/mta20/module/apps/clock.mjs");
          const T = await import("/systems/mta20/module/apps/timetravel.mjs");
          const C = await import("/systems/mta20/module/apps/chronicle.mjs");
          const E = await import("/systems/mta20/module/era.mjs");
          const t0 = game.time.worldTime, start = game.settings.get("mta20", "chronicleStart"), back = game.settings.get("mta20", "backwardTravel");
          const keptJ = C.chronicleJournal(), keptData = keptJ ? foundry.utils.deepClone(keptJ.getFlag("mta20", "chronicle")) : null;
          let app;
          const closeReviews = async () => { for (const a of [...foundry.applications.instances.values()]) if (/While time passed/.test(a.title)) await a.close(); };
          try {
            await game.settings.set("mta20", "chronicleStart", "2026-12-23T20:00");
            // A scene's own era, and its Set in fields.
            const world = E.isVictorian();
            await canvas.scene.setFlag("mta20", "era", world ? "modern" : "victorian");
            must(E.isVictorian() === !world, "the scene's era doesn't win");
            await canvas.scene.unsetFlag("mta20", "era");
            must(E.isVictorian() === world, "the world's era didn't come back");
            await canvas.scene.sheet.render(true); await sleep(900);
            must(canvas.scene.sheet.element.querySelector(".mta-scene-time input[name='flags.mta20.setIn']"), "no Set in on Configure Scene");
            await canvas.scene.sheet.close();
            // A mage of the Storyteller's on the scene can send the players (the Travel window offers the best Time).
            const master = await Actor.implementation.create({ name: "Smoke Test Time Master", type: "mage", system: { spheres: { time: { value: 5 } } } });
            const [mt] = await place([master, 300, 300]);
            T.travelDialog();
            let tw; for (let i = 0; i < 30 && !(tw = [...foundry.applications.instances.values()].find(x => x.title === "Travel in time")); i++) await sleep(100);
            const opt = tw?.element.querySelector(`select[name=caster] option[value="${master.uuid}"]`);
            const chosen = tw?.element.querySelector("select[name=caster] option:checked");
            must(opt && /Time 5/.test(opt.textContent) && /Time 5/.test(chosen?.textContent ?? ""), `the scene's time master isn't offered, or the best Time isn't chosen: ${tw?.element.querySelector("select[name=caster]")?.innerHTML}`);
            await tw.close(); await sleep(300);
            await canvas.scene.deleteEmbeddedDocuments("Token", [mt.id]); await master.delete();
            // A home scheme due tomorrow; the mage is 30.
            const c = C.chronicle();
            c.schemes = [{ id: "tt1", name: "Smoke Test Home Scheme", goal: "test", stages: ["a", "b", "c"], stage: 0, status: "active", every: 1, next: t0 + 86400, log: [] }];
            c.consequences = []; c.trips = []; await C.saveChronicle(c);
            await mage.update({ "flags.mta20.setAge": 30, "flags.mta20.timeShift": 0 });
            // Away to 1888: the clock follows them; the mage is still 30; home is held.
            const dest = K.timeOf("1888-10-12T21:00");
            await T.startTrip({ travellers: [mage.uuid], dest });
            must(game.time.worldTime === dest && K.tripNow()?.home === t0, "the trip didn't start");
            must(K.ageOf(mage) === 30, `age in 1888: ${K.ageOf(mage)}`);
            app = await C.openChronicle(); await sleep(500);
            must(/Here:/.test(app.element.querySelector(".mta-chron-clock")?.textContent ?? "") && app.element.querySelector("[data-action=home]"), "the clock bar doesn't show the trip");
            await K.advance(3 * 86400); await sleep(1600);
            must(![...foundry.applications.instances.values()].some(a => /While time passed/.test(a.title)) && C.chronicle().schemes[0].stage === 0, "home schemes moved while home was held");
            // Home, as much later as they spent: the trip is on the Chronicle, the home scheme comes due.
            await T.returnHome({ mode: "spent" }); await sleep(1600);
            must(game.time.worldTime === t0 + 3 * 86400 && !K.tripNow() && C.chronicle().trips.length === 1, "didn't come home 3 days later");
            must([...foundry.applications.instances.values()].some(a => /While time passed/.test(a.title) && /Home Scheme/.test(a.element.textContent)), "the home span wasn't reviewed");
            await closeReviews();
            must(K.ageOf(mage) === 30, `age after: ${K.ageOf(mage)}`);
            // Away 400 days, home the moment they left: a year older than everyone expects.
            const left = game.time.worldTime;
            await T.startTrip({ travellers: [mage.uuid], dest: left + 1000 * 86400 }); await K.advance(400 * 86400); await sleep(1200); await closeReviews();
            await T.returnHome({ mode: "left" }); await sleep(1400); await closeReviews();
            must(game.time.worldTime === left && K.ageOf(mage) === 31, `home at ${K.fmt()}, age ${K.ageOf(mage)}`);
            // Forbidden.
            await game.settings.set("mta20", "backwardTravel", "forbidden");
            let refused = false; try { await T.startTrip({ travellers: [mage.uuid], dest }); } catch { refused = true; }
            must(refused && !K.tripNow(), "backward travel wasn't refused");
            await game.settings.set("mta20", "backwardTravel", back);
            // To a scene set in another time: the travellers arrive on it; home brings the view back where they left.
            const homeScene = canvas.scene, wasActive = game.scenes.active;
            const there = await Scene.implementation.create({ name: "Smoke Test 1888", width: 1000, height: 800, flags: { mta20: { setIn: "1888-10-01T21:00" } } });
            try {
              await T.startTrip({ travellers: [mage.uuid], dest: T.sceneTime(there), scene: there });
              for (let i = 0; i < 50 && canvas.scene?.id !== there.id; i++) await sleep(100);
              must(there.active && there.tokens.some(t => t.actorId === mage.id), `the traveller isn't on the scene: active ${there.active}, tokens ${there.tokens.size}`);
              await T.returnHome({ mode: "left" }); await closeReviews();
              for (let i = 0; i < 150 && canvas.scene?.id !== homeScene.id; i++) await sleep(100);
              must(canvas.scene?.id === homeScene.id, `home didn't bring the view back: viewing ${canvas.scene?.name}, home ${homeScene.name} (was active: ${wasActive?.id === homeScene.id}), active now ${game.scenes.active?.name}`);
            } finally {
              // As it was: the same scene active, the same one viewed.
              if (wasActive && !wasActive.active) await wasActive.activate();
              if (canvas.scene?.id !== homeScene.id) await homeScene.view();
              for (let i = 0; i < 50 && canvas.scene?.id !== homeScene.id; i++) await sleep(100);
              await there.delete(); await sleep(500);
            }
            return `1888 and back; ${C.chronicle().trips.length} trips on the Chronicle; the mage is ${K.ageOf(mage)}`;
          } finally {
            await app?.close(); await closeReviews();
            if (K.tripNow()) await game.settings.set("mta20", "timeTrip", {});
            await mage.update({ "system.identity.born": "", "flags.mta20.timeShift": 0 });
            await game.settings.set("mta20", "backwardTravel", back);
            K.holdNextJump({ ignore: true }); await game.time.set(t0); await sleep(300);
            if (keptJ) { await keptJ.unsetFlag("mta20", "chronicle"); if (keptData) await keptJ.setFlag("mta20", "chronicle", keptData); } else await C.chronicleJournal()?.delete();
            await game.settings.set("mta20", "chronicleStart", start);
            await canvas.scene.unsetFlag("mta20", "era");
          }
        });
        await check("Initiative each turn: a new round's reroll starts with whoever now rolled highest", async () => {
          const kept = game.settings.get("mta20", "initiativeEachTurn"), ru = CONFIG.Dice.randomUniform;
          let toks = [], combat;
          try {
            await game.settings.set("mta20", "initiativeEachTurn", true);
            toks = await place([mage, 0, 700], [npc, 100, 700]);
            combat = await Combat.implementation.create({ scene: canvas.scene.id, active: true });
            await combat.createEmbeddedDocuments("Combatant", toks.map(t => ({ tokenId: t.id, sceneId: canvas.scene.id, actorId: t.actorId })));
            // Round one: whoever rolls first in the reroll goes last now; the reroll gives it a 10 and the other a 1.
            const [first, second] = combat.combatants.contents;
            await combat.updateEmbeddedDocuments("Combatant", [{ _id: first.id, initiative: 1 }, { _id: second.id, initiative: 30 }]);
            await combat.startCombat(); await sleep(200);
            must(combat.combatant?.id === second.id, `round one starts with ${combat.combatant?.name}`);
            let i = 0; CONFIG.Dice.randomUniform = () => (i++ === 0 ? 0.001 : 0.999);
            await combat.nextRound(); await sleep(300);
            must(combat.round === 2 && combat.turns[0].id === first.id, `reroll order: ${combat.turns.map(t => `${t.name} ${t.initiative}`)}`);
            must(combat.combatant?.id === first.id && combat.turn === 0, `round two's current is ${combat.combatant?.name} (turn ${combat.turn}), not the top roll`);
          } finally {
            CONFIG.Dice.randomUniform = ru;
            await combat?.delete(); await canvas.scene.deleteEmbeddedDocuments("Token", toks.map(t => t.id));
            await game.settings.set("mta20", "initiativeEachTurn", kept);
          }
        });
        await check("Co-GM fights: a fight waiting on initiative starts by itself at the last roll; next_turn for someone whose turn is over does nothing", async () => {
          const B = await import("/systems/mta20/module/apps/cogm-bridge.mjs");
          let toks = [], combat;
          try {
            toks = await place([mage, 0, 900], [npc, 100, 900]);
            combat = await Combat.implementation.create({ scene: canvas.scene.id, active: true });
            await combat.createEmbeddedDocuments("Combatant", toks.map(t => ({ tokenId: t.id, sceneId: canvas.scene.id, actorId: t.actorId })));
            const [a, b] = combat.combatants.contents;
            await combat.updateEmbeddedDocuments("Combatant", [{ _id: a.id, initiative: 12 }]);
            await combat.setFlag("mta20", "autoStart", true); await sleep(200);
            must(!combat.started, "the fight started before everyone had initiative");
            await combat.updateEmbeddedDocuments("Combatant", [{ _id: b.id, initiative: 8 }]);
            for (let i = 0; i < 30 && !combat.started; i++) await sleep(100);
            must(combat.started && combat.combatant?.id === a.id && !combat.getFlag("mta20", "autoStart"), `after the last roll: started ${combat.started}, turn ${combat.combatant?.name}`);
            const wrong = await B.TOOLS.next_turn({ current: b.name });
            must(wrong.moved === false && combat.combatant?.id === a.id, `next_turn for someone else moved the fight: ${JSON.stringify(wrong)}`);
            await B.TOOLS.next_turn({ current: a.name }); await sleep(200);
            must(combat.combatant?.id === b.id, `next_turn for the current one didn't move it: ${combat.combatant?.name}`);
          } finally { await combat?.delete(); await canvas.scene.deleteEmbeddedDocuments("Token", toks.map(t => t.id)); }
        });
        await check("Co-GM: an NPC with nothing held aborts to dodge without a window (a Willpower point), then can't act that round; no abort once its turn has passed", async () => {
          const B = await import("/systems/mta20/module/apps/cogm-bridge.mjs"), R = game.mta20.rolls;
          const [ab] = await Actor.implementation.createDocuments([{ name: "Smoke Abort NPC", type: "mortal", system: { willpower: { value: 3, max: 3 } } }]);
          let toks = [], combat;
          try {
            await ab.update({ "system.attributes.dexterity.value": 3, "system.abilities.dodge.value": 2 });
            toks = await place([mage, 0, 1000], [ab, 100, 1000]);
            const at = toks.find(x => x.actorId === ab.id);
            combat = await Combat.implementation.create({ scene: canvas.scene.id, active: true });
            await combat.createEmbeddedDocuments("Combatant", toks.map(t => ({ tokenId: t.id, sceneId: canvas.scene.id, actorId: t.actorId })));
            await combat.startCombat(); await sleep(200);
            dice([8]); const p = go(R.rollAttack(mage, knife, { targets: [at] })); const d = await dialog(/Smoke knife/); submit(d); await p; await sleep(500);
            const wp0 = at.actor.system.willpower.value;
            dice([9]); const res = await Promise.race([B.TOOLS.npc_defend({ name: at.name, defence: "dodge" }), sleep(8000).then(() => "timeout")]); await sleep(400);
            must(res !== "timeout" && res.defended === "dodge" && at.actor.system.willpower.value === wp0 - 1, `abort to dodge: ${JSON.stringify(res)}, Willpower ${wp0} → ${at.actor.system.willpower.value}`);
            // Damage rolled for a hit the dodge took entirely is never applied to the NPC.
            if (res.left === 0) {
              const atkMsg = [...game.messages.contents].reverse().find(m => m.getFlag("mta20", "kind") === "attack" && m.speaker?.actor === mage.id);
              const CBd = await import("/systems/mta20/module/dice/combat.mjs");
              dice([9, 9]); await CBd.rollDamage({ actor: mage, pool: 2, type: "lethal", label: "Smoke knife", targets: [at.uuid], exchange: atkMsg.id, direct: true }); await sleep(400);
              let dodged = ""; try { await B.TOOLS.npc_take_damage({ name: at.name }); } catch (e) { dodged = e.message; }
              must(/No damage/.test(dodged), `damage for a dodged hit was applied: ${dodged}`);
            }
            // The aborted action is gone this round (M20 p. 411): the co-GM can't attack with it.
            let gone = ""; try { await B.TOOLS.npc_attack({ attacker: at.name, target: toks.find(x => x.actorId === mage.id).name }); } catch (e) { gone = e.message; }
            must(/gave up this round's action/.test(gone), `an NPC attacked after aborting: ${gone}`);
            // Next round, its turn already over: no abort (and the card doesn't offer one).
            const Tn = await import("/systems/mta20/module/dice/turn.mjs");
            await combat.nextRound(); await sleep(300);
            const ac = combat.combatants.find(c => c.actorId === ab.id), mc = combat.combatants.find(c => c.actorId === mage.id);
            await combat.updateEmbeddedDocuments("Combatant", [{ _id: ac.id, initiative: 25 }, { _id: mc.id, initiative: 5 }]); await sleep(200);
            await combat.update({ turn: combat.turns.findIndex(c => c.id === mc.id) }); await sleep(300);
            must(!Tn.abortedThisRound(at.actor) && !Tn.canAbort(at.actor), `after its turn: aborted ${Tn.abortedThisRound(at.actor)}, can abort ${Tn.canAbort(at.actor)}`);
            dice([8]); const p3 = go(R.rollAttack(mage, knife, { targets: [at] })); const d3 = await dialog(/Smoke knife/); submit(d3); await p3; await sleep(500);
            must(!/data-type="dodge"/.test(game.messages.contents.at(-1).content), "the card offers an abort after the NPC's turn");
          } finally { await combat?.delete(); await canvas.scene.deleteEmbeddedDocuments("Token", toks.map(t => t.id)); await sleep(300); await ab.delete(); }
        });
        await check("Co-GM level 3 guards: in a fight a player's attack can't be requested as a roll; a player's damage on an NPC is applied by itself if the AI doesn't", async () => {
          const B = await import("/systems/mta20/module/apps/cogm-bridge.mjs"), CB = await import("/systems/mta20/module/dice/combat.mjs");
          const pl = game.users.find(u => !u.isGM), own0 = foundry.utils.deepClone(mage.ownership);
          const keep = Object.fromEntries(["cogmLevel", "cogmDrafts"].map(k => [k, game.settings.get("mta20", k)]));
          let toks = [], combat;
          try {
            if (pl) await mage.update({ [`ownership.${pl.id}`]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER });
            toks = await place([mage, 0, 1100], [npc, 100, 1100]);
            const mt = toks.find(x => x.actorId === mage.id), nt = toks.find(x => x.actorId === npc.id);
            combat = await Combat.implementation.create({ scene: canvas.scene.id, active: true });
            await combat.createEmbeddedDocuments("Combatant", toks.map(t => ({ tokenId: t.id, sceneId: canvas.scene.id, actorId: t.actorId, initiative: t.actorId === mage.id ? 12 : 8 })));
            await combat.startCombat(); await sleep(200);
            if (pl) {
              let rq = ""; try { await B.TOOLS.request_roll({ character: mt.name, traits: ["Dexterity", "Brawl"], difficulty: 6, reason: "a punch" }); } catch (e) { rq = e.message; }
              must(/own sheet/.test(rq), `a player's attack was requested as a roll: ${rq}`);
              const ok = await B.TOOLS.request_roll({ character: mt.name, traits: ["Perception", "Alertness"], difficulty: 6, reason: "spot the door" });
              must(ok.requested, `a non-combat roll was refused: ${JSON.stringify(ok)}`);
            }
            await game.settings.set("mta20", "cogmLevel", 3); await game.settings.set("mta20", "cogmDrafts", false);
            const hurt = () => nt.actor.system.health.bashing + nt.actor.system.health.lethal, h0 = hurt();
            dice([9, 9]); await CB.rollDamage({ actor: mage, pool: 2, type: "bashing", label: "Smoke punch", targets: [nt.uuid], direct: true });
            dice([2, 2, 2]); for (let i = 0; i < 120 && hurt() === h0; i++) await sleep(100);
            must(hurt() === h0 + 2, `the player's damage on the NPC wasn't applied by itself: ${h0} → ${hurt()}`);
            await sleep(1500);
            must(hurt() === h0 + 2, `the damage was applied twice: ${h0} → ${hurt()}`);
          } finally {
            for (const [k, v] of Object.entries(keep)) await game.settings.set("mta20", k, v);
            if (pl) await mage.update({ ownership: own0 }, { recursive: false });
            await combat?.delete(); await canvas.scene.deleteEmbeddedDocuments("Token", toks.map(t => t.id));
          }
        });
        await check("Bonuses: an item's bonus shows on the rolls it applies to only (dodge, a trait, soak, initiative; casting by difficulty only, all-rolls dice optional there), a Storyteller or co-GM scene modifier can be scoped, the item generator fills bonuses, an unarmed NPC improvises", async () => {
          const Bn = await import("/systems/mta20/module/dice/bonuses.mjs"), SM = await import("/systems/mta20/module/dice/st-mods.mjs"), CB = await import("/systems/mta20/module/dice/combat.mjs");
          const [charm] = await mage.createEmbeddedDocuments("Item", [{ name: "Smoke Ghost-step Charm", type: "gear", system: { bonuses: [
            { applies: "dodge", kind: "dice", value: 2, when: "always" }, { applies: "trait:perception", kind: "diff", value: -1, when: "always" }, { applies: "soak", kind: "dice", value: 2, when: "always" }, { applies: "initiative", kind: "dice", value: 2, when: "always" }] } }]);
          const mods0 = foundry.utils.deepClone(mage.getFlag("mta20", "stMods") ?? []);
          let toks = [];
          try {
            const has = (ctx, re) => Bn.itemBonuses(mage, ctx).some(r => re.test(r.label));
            must(has({ kind: "defence", defence: "dodge" }, /Ghost-step/) && !has({ kind: "attack", weapon: "melee" }, /Ghost-step.*Dodge/), "the dodge bonus is on the wrong rolls");
            must(Bn.itemBonuses(mage, { kind: "trait", traits: ["attribute.perception", "ability.alertness"] }).some(r => r.kind === "diff" && r.value === -1)
              && !Bn.itemBonuses(mage, { kind: "trait", traits: ["attribute.wits"] }).some(r => r.kind === "diff"), "the Perception bonus");
            // A real dodge roll shows it in its card.
            dice([9, 9, 9, 9, 9, 9, 9, 9]); await game.mta20.rolls.rollTrait(mage, { first: "attribute.dexterity", second: "ability.athletics", difficulty: 6, auto: true, direct: true, ctx: { kind: "defence", defence: "dodge" } }); await sleep(400);
            must(/Ghost-step/.test(text(lastMsg())), `the dodge card has no charm line: ${text(lastMsg()).slice(0, 200)}`);
            // Soak gets its dice (no Conditions box: in the pool and its breakdown).
            const ex = await Bn.extraFor(mage, { kind: "soak" });
            must(ex.dice === 2 && ex.parts.some(p => /Ghost-step/.test(p.label)), `soak extra: ${JSON.stringify(ex)}`);
            // A Storyteller modifier scoped to dodge: only on dodges.
            await mage.setFlag("mta20", "stMods", [...mods0, { id: "smkScope", label: "Smoke wary", kind: "dice", value: 1, duration: "always", applies: "dodge" }]);
            must(SM.storytellerConditions(mage, { kind: "defence", defence: "dodge" }).some(r => r.stId === "smkScope") && !SM.storytellerConditions(mage, { kind: "trait", traits: ["attribute.wits"] }).some(r => r.stId === "smkScope")
              && !SM.storytellerConditions(mage, null).some(r => r.stId === "smkScope"), "the scoped Storyteller modifier");
            // Initiative: the charm's +2 and a Storyteller modifier for initiative add to the rating; nothing else does.
            const baseIni = mage.system.initiative.rating;
            must(mage.getRollData().initiative.rating === baseIni + 2, `initiative with the charm: ${mage.getRollData().initiative.rating} (base ${baseIni})`);
            await mage.setFlag("mta20", "stMods", [...mods0, { id: "smkIni", label: "Smoke quick", kind: "dice", value: 1, duration: "always", applies: "initiative" }]);
            must(mage.getRollData().initiative.rating === baseIni + 3, `the Storyteller initiative modifier: ${mage.getRollData().initiative.rating} (base ${baseIni}); rows ${JSON.stringify(SM.storytellerConditions(mage, { kind: "initiative" }).map(r => [r.label, r.applies, r.value]))}`);
            await mage.setFlag("mta20", "stMods", mods0);
            // Casting takes no item dice (Arete isn't raised by gear): an "all rolls" die skips it, a difficulty bonus counts, and a dice bonus for casting becomes difficulty.
            const [focus] = await mage.createEmbeddedDocuments("Item", [{ name: "Smoke Focus", type: "gear", system: { bonuses: [{ applies: "all", kind: "dice", value: 1, when: "always" }, { applies: "cast", kind: "diff", value: -1, when: "always" }] } }]);
            try {
              const castRows = Bn.itemBonuses(mage, { kind: "cast" }).filter(r => r.item === focus.id), plainRows = Bn.itemBonuses(mage, { kind: "trait", traits: ["attribute.wits"] }).filter(r => r.item === focus.id);
              must(castRows.length === 1 && castRows[0].kind === "diff" && castRows[0].value === -1 && plainRows.some(r => r.kind === "dice"), `cast rows ${JSON.stringify(castRows.map(r => [r.kind, r.value]))}`);
              must(JSON.stringify(Bn.castAsDiff({ applies: "cast", kind: "dice", value: 2, when: "always" })) === JSON.stringify({ applies: "cast", kind: "diff", value: -2, when: "always" }), "a casting dice bonus isn't turned into difficulty");
            } finally { await focus.delete(); }
            // A Storyteller all-rolls dice modifier is offered unticked on casting (optional there); a difficulty one stays ticked.
            await mage.setFlag("mta20", "stMods", [...mods0, { id: "smkAllD", label: "Smoke smoke", kind: "dice", value: -1, duration: "always", applies: "all" }, { id: "smkAllF", label: "Smoke glare", kind: "diff", value: 1, duration: "always", applies: "all" }]);
            const castSt = SM.storytellerConditions(mage, { kind: "cast" }), plainSt = SM.storytellerConditions(mage, { kind: "trait", traits: ["attribute.wits"] });
            must(castSt.find(r => r.stId === "smkAllD")?.off === true && !castSt.find(r => r.stId === "smkAllF")?.off && !plainSt.find(r => r.stId === "smkAllD")?.off, `casting rows ${JSON.stringify(castSt.map(r => [r.stId, r.off]))}`);
            await mage.setFlag("mta20", "stMods", mods0);
            // The item generator: bonuses checked (a trait by name, a bad one dropped, values capped, not on rotes).
            const IG = await import("/systems/mta20/module/apps/item-generator.mjs");
            const gen = IG.itemFromAnswer({ type: "gear", name: "Smoke Lucky Coin", description: "x", bonuses: [{ applies: "initiative", trait: "", kind: "dice", value: 1, when: "fight" },
              { applies: "trait", trait: "Perception", kind: "diff", value: -9, when: "always" }, { applies: "nonsense", trait: "", kind: "dice", value: 2, when: "always" }, { applies: "cast", trait: "", kind: "dice", value: 1, when: "always" }] });
            must(JSON.stringify(gen.system.bonuses) === JSON.stringify([{ applies: "initiative", kind: "dice", value: 1, when: "fight" }, { applies: "trait:perception", kind: "diff", value: -3, when: "always" }, { applies: "cast", kind: "diff", value: -1, when: "always" }]), `generated bonuses: ${JSON.stringify(gen.system.bonuses)}`);
            must(!("bonuses" in IG.itemFromAnswer({ type: "rote", name: "R", description: "x", bonuses: [{ applies: "dodge", trait: "", kind: "dice", value: 1, when: "always" }] }).system), "a rote got bonuses");
            // An unarmed NPC: bare hands, or the object it grabs.
            const B = await import("/systems/mta20/module/apps/cogm-bridge.mjs");
            const [bare] = await Actor.implementation.createDocuments([{ name: "Smoke Unarmed NPC", type: "mortal" }]);
            try {
              const g = canvas.grid.size, dm = canvas.dimensions;   // side by side on the map (bare hands are hand to hand: in reach)
              toks = await place([bare, dm.sceneX, dm.sceneY + 3 * g], [mage, dm.sceneX + g, dm.sceneY + 3 * g]);
              const bt = toks.find(x => x.actorId === bare.id), mt = toks.find(x => x.actorId === mage.id);
              dice([9, 9]); const r1 = await B.TOOLS.npc_attack({ attacker: bt.name, target: mt.name }); await sleep(300);
              dice([9, 9]); const r2 = await B.TOOLS.npc_attack({ attacker: bt.name, target: mt.name, improvised: "mop handle" }); await sleep(300);
              must(/Bare hands/.test(r1.attack) && /mop handle/.test(r2.attack) && bt.actor.items.some(i => /mop handle/.test(i.name) && i.system.damage.base === 1), `improvised: ${r1.attack} / ${r2.attack}`);
              // The co-GM's scene modifiers can be scoped too: a slick floor on Athletics only; a made-up kind is refused in the draft.
              const MP = await import("/systems/mta20/module/apps/cogm-tools/map.mjs");
              let bad = ""; try { MP.checks.set_roll_modifiers({ modifiers: [{ label: "x", value: 1, kind: "diff", who: "all", applies: "juggling" }] }); } catch (e) { bad = e.message; }
              must(/isn't a kind of roll/.test(bad), `a bad applies was drafted: ${bad}`);
              const scMods0 = foundry.utils.deepClone(canvas.scene.getFlag("mta20", "stMods") ?? []);
              try {
                await B.TOOLS.set_roll_modifiers({ modifiers: [{ label: "Smoke slick floor", value: 1, kind: "diff", who: "all", applies: "trait:athletics" }], replace: false }); await sleep(200);
                const on = ctx => SM.storytellerConditions(mage, ctx).some(r => /Smoke slick floor/.test(r.label));
                must(on({ kind: "trait", traits: ["attribute.dexterity", "ability.athletics"] }) && !on({ kind: "trait", traits: ["attribute.wits", "ability.alertness"] }), "the scoped scene modifier");
              } finally { await canvas.scene.setFlag("mta20", "stMods", scMods0); }
            } finally { await canvas.scene.deleteEmbeddedDocuments("Token", toks.map(t => t.id)); toks = []; await sleep(300); await bare.delete(); }
          } finally {
            await mage.setFlag("mta20", "stMods", mods0);
            await charm.delete();
          }
        });
        await check("Initiative with another pair: the tracker's menu offers it, Dexterity + Stealth rolls and names the pair, it stays for later rolls and breaks ties, Dexterity + Wits clears it, the co-GM can ambush with an NPC", async () => {
          const I = await import("/systems/mta20/module/dice/initiative.mjs");
          let toks = [], combat;
          const st0 = mage.system.abilities.stealth.value;
          try {
            await mage.update({ "system.abilities.stealth.value": 3 });
            toks = await place([mage, 0, 1500], [npc, 100, 1500]);
            combat = await Combat.implementation.create({ scene: canvas.scene.id, active: true });
            await combat.createEmbeddedDocuments("Combatant", toks.map(t => ({ tokenId: t.id, sceneId: canvas.scene.id, actorId: t.actorId })));
            const mc = combat.combatants.find(c => c.actorId === mage.id);
            await ui.combat.render(); await sleep(300);
            const opts = []; Hooks.callAll("getCombatantContextOptions", ui.combat, opts);
            must(opts.some(o => o.label === "MTA20.Initiative.With.Menu"), "no Roll initiative with… in the tracker's menu");
            const dex = mage.system.attributes.dexterity.value, bonus = mage.getRollData().initiative.bonus ?? 0;
            dice([7]); const n = game.messages.size;
            await I.rollInitiativeWith(mc, { first: "attribute.dexterity", second: "ability.stealth" }); await sleep(300);
            must(mc.initiative === 7 + dex + 3 + bonus, `initiative ${mc.initiative}, wanted ${7 + dex + 3 + bonus}`);
            const msg = game.messages.contents.slice(n).find(m => m.rolls?.length);
            must(/\[Dexterity \+ Stealth\]/.test(msg?.rolls?.[0]?.formula ?? ""), `formula: ${msg?.rolls?.[0]?.formula}`);
            // Foundry's own reroll keeps the pair; it breaks ties too.
            dice([2]); await combat.rollInitiative([mc.id]); await sleep(200);
            must(mc.initiative === 2 + dex + 3 + bonus && I.initiativeRating(mc) === dex + 3 + bonus, `reroll ${mc.initiative}, rating ${I.initiativeRating(mc)}`);
            // Dexterity + Wits clears it.
            dice([5]); await I.rollInitiativeWith(mc, I.DEFAULT_POOL); await sleep(200);
            must(!I.poolOf(mc) && mc.initiative === 5 + mage.getRollData().initiative.rating, `back to Dex + Wits: ${mc.initiative}`);
            await combat.delete(); combat = null;
            // The co-GM: an NPC opening from hiding; a player's character is refused (players pick their own).
            const B = await import("/systems/mta20/module/apps/cogm-bridge.mjs"), MP = await import("/systems/mta20/module/apps/cogm-tools/map.mjs");
            const nt = toks.find(t => t.actorId === npc.id), mt = toks.find(t => t.actorId === mage.id);
            let bad = ""; try { MP.checks.start_combat({ tokens: [nt.name, mt.name], ambush: [{ token: nt.name, attribute: "dexterity", ability: "juggling" }] }); } catch (e) { bad = e.message; }
            must(/isn't a pair/.test(bad), `a made-up trait was drafted: ${bad}`);
            dice([6]); await B.TOOLS.start_combat({ tokens: [nt.name, mt.name], ambush: [{ token: nt.name, attribute: "Dexterity", ability: "Stealth" }] }); await sleep(300);
            combat = game.combats.find(c => c.scene?.id === canvas.scene.id);
            const ncb = combat.combatants.find(c => c.actorId === npc.id);
            must(I.poolOf(ncb)?.second === "ability.stealth" && ncb.initiative === 6 + npc.system.attributes.dexterity.value + (npc.system.abilities.stealth?.value ?? 0) + (npc.getRollData().initiative.bonus ?? 0), `ambush: ${JSON.stringify(I.poolOf(ncb))} ${ncb.initiative}`);
          } finally {
            await combat?.delete(); await canvas.scene.deleteEmbeddedDocuments("Token", toks.map(t => t.id)); await sleep(300);
            await mage.update({ "system.abilities.stealth.value": st0 });
          }
        });
        await check("Reach: a hand-to-hand attack or a touch-only item moves the NPC next to its target first (its draft says so), and is refused when the target is out of reach this turn; the director's step closes in", async () => {
          const R = await import("/systems/mta20/module/apps/cogm-tools/reach.mjs"), B = await import("/systems/mta20/module/apps/cogm-bridge.mjs");
          const RL = await import("/systems/mta20/module/apps/cogm-tools/rolls.mjs");
          const g = canvas.grid.size, h0 = foundry.utils.deepClone(npc.toObject().system.health), dm = canvas.dimensions, X = dm.sceneX, Y = dm.sceneY + 2 * g;   // on the map, on the grid
          let toks = [], made = [];
          try {
            made = await npc.createEmbeddedDocuments("Item", [{ name: "Smoke Knife", type: "weapon", system: { kind: "melee", ability: "melee", attribute: "dexterity", difficulty: 4, damage: { base: 1, strength: true, type: "lethal" }, equipped: true } },
              { name: "Smoke Injector", type: "gear", system: { touch: true, status: "sedated", statusResist: "attribute.stamina", statusDiff: 6 } }]);
            toks = await place([npc, X, Y], [mage, X + 3 * g, Y]);
            const nt = toks.find(t => t.actorId === npc.id), mt = toks.find(t => t.actorId === mage.id);
            must(!R.inReach(nt, mt) && R.moveYards(npc) > 0, "the test tokens start apart");
            must(/moves next to/.test(RL.checks.npc_attack({ attacker: nt.name, target: mt.name, attack: "Smoke Knife" })), "the draft doesn't say it moves first");
            dice([9, 9, 9, 9, 9]); const r = await B.TOOLS.npc_attack({ attacker: nt.name, target: mt.name, attack: "Smoke Knife" }); await sleep(300);
            must(r.moved && R.inReach(nt, mt), `didn't step in: ${JSON.stringify(r)}`);
            // A touch-only item: back off, then use it; it steps in too.
            await nt.update({ x: X, y: Y }); await sleep(300);
            const u = await B.TOOLS.npc_use_item({ name: nt.name, item: "Smoke Injector", targets: [mt.name] }); await sleep(300);
            must(u.moved && R.inReach(nt, mt), `the injector didn't step in: ${JSON.stringify(u)}`);
            // Crippled: one yard a turn, so three squares off is out of reach; the tool refuses, the director's step closes in.
            await nt.update({ x: X, y: Y }); await npc.update({ "system.health.lethal": 6 }); await sleep(300);
            must(R.moveYards(npc) <= 1, `crippled moves ${R.moveYards(npc)}`);
            let far = ""; try { await B.TOOLS.npc_attack({ attacker: nt.name, target: mt.name, attack: "Smoke Knife" }); } catch (e) { far = e.message; }
            must(/can't reach/.test(far) && !R.inReach(nt, mt), `out of reach wasn't refused: ${far}`);
            await npc.update({ system: { health: h0 } }); await sleep(200);
            const x0 = nt.x; await R.closeIn(nt, mt); await sleep(300);
            must(nt.x > x0, "the director's step didn't close in");
          } finally {
            await npc.update({ system: { health: h0 } });
            await canvas.scene.deleteEmbeddedDocuments("Token", toks.map(t => t.id)); await sleep(300);
            if (made.length) await npc.deleteEmbeddedDocuments("Item", made.map(i => i.id));
          }
        });
        await check("Primium: a bearer's dice roll by themselves (no action) at difficulty 7 against an Effect on them, take successes away, and make it fizzle below what it needed; the sheet warns a non-Technocrat (M20 pp. 545, 659)", async () => {
          const g = canvas.grid.size, dm = canvas.dimensions;
          const [agent] = await Actor.implementation.createDocuments([{ name: "Smoke Test HIT Mark", type: "mortal" }]);
          let toks = [];
          try {
            const [plate] = await agent.createEmbeddedDocuments("Item", [{ name: "Smoke Primium plating", type: "armor", system: { rating: 2, primium: 3, equipped: true } }]);
            toks = await place([mage, dm.sceneX, dm.sceneY + 4 * g], [agent, dm.sceneX + 2 * g, dm.sceneY + 4 * g]);
            const at = toks.find(t => t.actorId === agent.id);
            const cast = async faces => {
              const n = game.messages.size; dice(faces); const p = go(R.castMagick(mage, { targets: [at] })); const d = await dialog(/Cast Magick/);
              set(d, "sphere.forces", 2); submit(d); await p; await sleep(800);
              const m = game.messages.contents.slice(n).find(x => x.flags.mta20?.kind === "magick");
              return { m, txt: (m?.content ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " "), primium: game.messages.contents.slice(n).find(x => x.flags.mta20?.primium) };
            };
            // 3 successes cast (2 needed on another); Primium 3 dice at 7 roll 9, 4, 4: 1 taken away, 2 left (it holds).
            const a = await cast([9, 9, 9, 9, 4, 4]);
            must(a.primium && a.primium.rolls?.[0]?.dice?.[0]?.number === 3 && /Primium on Smoke Test HIT Mark/.test(a.txt) && /1 of the Effect's successes taken away, 2 left/.test(a.txt), `Primium line: ${a.txt.match(/Primium on[^.]*\./)?.[0]}`);
            // All three cancel: nothing left of the 1 needed: it fizzles.
            const b = await cast([9, 9, 9, 9, 9, 9]);
            must(/the Effect fizzles/.test(b.txt), `no fizzle: ${b.txt.match(/Primium on[^:]*:[^.]*\./)?.[0]}`);
            // The item sheet: Primium on a non-Technocrat's item warns (it isn't stopped).
            await plate.sheet.render({ force: true }); await sleep(700);
            must(/only for a Technocrat in good standing/.test(plate.sheet.element.textContent), "no Technocrat warning on the item sheet"); await plate.sheet.close();
            return "3 dice: 1 taken away, holds; all 3: fizzles; warned";
          } finally { await canvas.scene.deleteEmbeddedDocuments("Token", toks.map(t => t.id)); await sleep(300); await agent.delete(); }
        });
        await check("Devices: a mortal operative fires a vulgar Device (its own Arete) and the Paradox goes on their wheel; a Silent Wonder makes none unless a Sleeper witnesses it (M20 pp. 651-652)", async () => {
          const B = await import("/systems/mta20/module/apps/cogm-bridge.mjs");
          const g = canvas.grid.size, dm = canvas.dimensions;
          const [op] = await Actor.implementation.createDocuments([{ name: "Smoke Test Operative", type: "mortal" }]);
          let toks = [];
          const auto0 = game.settings.get("mta20", "autoParadox");
          const Bk = await import("/systems/mta20/module/rules/books.mjs");
          try {
            Bk.BOOKS.override = new Set();   // the core book's rule (without M20 Book of Secrets): the user takes it
            await game.settings.set("mta20", "autoParadox", true);
            await op.createEmbeddedDocuments("Item", [{ name: "Smoke Shock Baton", type: "wonder", system: { kind: "device", technocratic: true, rating: 2, arete: 3, spheres: { forces: 2 }, vulgar: true } },
              { name: "Smoke Quiet Lens", type: "wonder", system: { kind: "device", technocratic: true, rating: 2, arete: 3, spheres: { forces: 2 }, vulgar: true, silent: true } }]);
            toks = await place([op, dm.sceneX, dm.sceneY + 5 * g], [mage, dm.sceneX + 3 * g, dm.sceneY + 5 * g]);
            const ot = toks.find(t => t.actorId === op.id), mt = toks.find(t => t.actorId === mage.id), oa = ot.actor;   // (the token's own actor: its wheel)
            // The co-GM fires it for the NPC (no "isn't a mage" refusal any more): vulgar, unwitnessed: 1 Paradox on the operative.
            dice([9, 9, 9]); await B.TOOLS.npc_use_item({ name: ot.name, item: "Smoke Shock Baton", targets: [mt.name] }); await sleep(600);
            must(oa.system.wheel.paradox === 1, `the operative's Paradox: ${oa.system.wheel.paradox}`);
            // A Silent Wonder, unwitnessed: no Paradox.
            dice([9, 9, 9]); await B.TOOLS.npc_use_item({ name: ot.name, item: "Smoke Quiet Lens", targets: [mt.name] }); await sleep(600);
            must(oa.system.wheel.paradox === 1, `a Silent Wonder made Paradox unwitnessed: ${oa.system.wheel.paradox}`);
            // The same Silent Wonder seen by a Sleeper (the Cast window's witnessed style): its Paradox after all (1 for a vulgar success, M20 p. 546).
            dice([9, 9, 9]); const p = go(R.castMagick(oa, { wonder: oa.items.getName("Smoke Quiet Lens") })); const d = await dialog(/Cast Magick/);
            const w = d.element.querySelector("[name=style][value=witnessed]"); w.checked = true; w.dispatchEvent(new Event("change", { bubbles: true })); submit(d); await p; await sleep(600);
            must(oa.system.wheel.paradox === 2, `a Silent Wonder witnessed: ${oa.system.wheel.paradox}`);
            // The sheet shows the operative's Paradox.
            await oa.sheet.render({ force: true }); await sleep(800);
            must(oa.sheet.element.querySelector('[name="system.wheel.paradox"]')?.value === "2", "the mortal's sheet has no Paradox"); await oa.sheet.close();
            return "vulgar 1; silent unwitnessed 0, witnessed 1; on the sheet";
          } finally { Bk.BOOKS.override = null; await game.settings.set("mta20", "autoParadox", auto0); await canvas.scene.deleteEmbeddedDocuments("Token", toks.map(t => t.id)); await sleep(300); await op.delete(); }
        });
        await check("Devices with M20 Book of Secrets (p. 150): an unAwakened user's Paradox goes into the Wonder, up to its Quintessence, then it backlashes and is destroyed; a mage chooses before use (the Wonder, or herself)", async () => {
          const B = await import("/systems/mta20/module/apps/cogm-bridge.mjs"), Bk = await import("/systems/mta20/module/rules/books.mjs");
          const g = canvas.grid.size, dm = canvas.dimensions;
          const [op] = await Actor.implementation.createDocuments([{ name: "Smoke Test Operative BoS", type: "mortal", prototypeToken: { actorLink: true } }]);
          let toks = [];
          const auto0 = game.settings.get("mta20", "autoParadox"), px0 = mage.system.wheel.paradox;
          try {
            Bk.BOOKS.override = new Set(["Book of Secrets"]);
            await game.settings.set("mta20", "autoParadox", true);
            const [dev] = await op.createEmbeddedDocuments("Item", [{ name: "Smoke Arc Gun", type: "wonder", system: { kind: "device", technocratic: true, rating: 2, arete: 3, spheres: { forces: 2 }, vulgar: true, quintessence: { value: 1, max: 1 } } }]);
            toks = await place([op, dm.sceneX, dm.sceneY + 6 * g], [mage, dm.sceneX + 3 * g, dm.sceneY + 6 * g]);
            const ot = toks.find(t => t.actorId === op.id), mt = toks.find(t => t.actorId === mage.id);
            dice([9, 9, 9]); await B.TOOLS.npc_use_item({ name: ot.name, item: "Smoke Arc Gun", targets: [mt.name] }); await sleep(600);
            must(op.system.wheel.paradox === 0 && dev.getFlag("mta20", "paradox") === 1 && !dev.getFlag("mta20", "destroyed"), `first use: wheel ${op.system.wheel.paradox}, Wonder ${dev.getFlag("mta20", "paradox")}`);
            dice([9, 9, 9]); await B.TOOLS.npc_use_item({ name: ot.name, item: "Smoke Arc Gun", targets: [mt.name] }); await sleep(600);
            must(dev.getFlag("mta20", "destroyed") && /backlashes and is destroyed/.test(game.messages.contents.at(-1)?.content ?? game.messages.contents.slice(-3).map(m => m.content).join("")), "past its Quintessence it wasn't destroyed");
            let refused = ""; try { await B.TOOLS.npc_use_item({ name: ot.name, item: "Smoke Arc Gun", targets: [mt.name] }); } catch (e) { refused = e.message; }
            must(/destroyed by Paradox/.test(refused), `a destroyed Wonder wasn't refused: ${refused}`);
            // A mage: the Cast window asks; "I take it myself" puts it on her wheel, and the choice is remembered.
            const [mdev] = await mage.createEmbeddedDocuments("Item", [{ name: "Smoke Mage Lantern", type: "wonder", system: { kind: "talisman", rating: 2, arete: 3, spheres: { forces: 2 }, vulgar: true, quintessence: { value: 3, max: 3 } } }]);
            try {
              dice([9, 9, 9]); const p = go(R.castMagick(mage, { wonder: mdev })); const d = await dialog(/Cast Magick/);
              const self = d.element.querySelector("[name=absorb][value=self]"); must(self, "the Cast window doesn't ask who takes the Paradox");
              self.checked = true; submit(d); await p; await sleep(600);
              must(mage.system.wheel.paradox === px0 + 1 && !(mdev.getFlag("mta20", "paradox") > 0) && mdev.getFlag("mta20", "absorbChoice") === "self", `mage took it: ${mage.system.wheel.paradox - px0}, Wonder ${mdev.getFlag("mta20", "paradox")}`);
            } finally { await mage.update({ "system.wheel.paradox": px0 }); await mdev.delete(); }
            return `absorbed 1/1, then destroyed${refused ? " and refused" : ""}; a mage's own choice`;
          } finally { Bk.BOOKS.override = null; await game.settings.set("mta20", "autoParadox", auto0); await canvas.scene.deleteEmbeddedDocuments("Token", toks.map(t => t.id)); await sleep(300); await op.delete(); }
        });
        await check("Hazards by the book: the window lists fire, electrocution, a fall, ramming, an explosion and suffocation; fire is a Stamina roll each; a fall's armour counts half; electrocution and suffocation aren't soaked (M20 pp. 437-441, 454-455)", async () => {
          const HZ = await import("/systems/mta20/module/dice/combat-extras.mjs");
          const [v] = await Actor.implementation.createDocuments([{ name: "Smoke Test Bystander", type: "mortal", system: { attributes: { stamina: { value: 2 } } } }]);
          try {
            await v.createEmbeddedDocuments("Item", [{ name: "Smoke vest", type: "armor", system: { rating: 2, soaks: "lethal", equipped: true } }]);
            const p0 = HZ.openHazard(); let d = null; for (let i = 0; i < 40 && !d; i++) { await sleep(100); d = [...foundry.applications.instances.values()].find(a => a.element?.querySelector?.("[data-hz]")); }
            must(d && d.element.querySelectorAll("select[name=kind] option").length === 9, "the Hazard window doesn't list the nine hazards"); await d.close(); await p0;
            const filled = () => v.system.health.filled;
            // Fire: Stamina 2 at the campfire's 5; 9s: a minor burn, nothing taken. 2s: the bonfire's 2 aggravated.
            dice([9, 9]); await HZ.applyHazard({ kind: "fire", size: "bonfire", heat: "campfire" }, [v], { direct: true }); await sleep(300);
            must(filled() === 0, `fire after a good Stamina roll: ${filled()}`);
            dice([2, 2]); await HZ.applyHazard({ kind: "fire", size: "bonfire", heat: "campfire" }, [v], { direct: true }); await sleep(300);
            must(v.system.health.aggravated === 2, `fire after a failed roll: ${v.system.health.aggravated} aggravated`);
            await v.update({ "system.health.aggravated": 0 });
            // A fall of 35 feet: 3 dice of bashing; the vest counts 1 of its 2 (half, rounded down): soak 2 + 1.
            const n = game.messages.size; dice([9, 9, 9, 2, 2, 2]); await HZ.applyHazard({ kind: "fall", feet: 35 }, [v], { direct: true }); await sleep(400);
            const soak = game.messages.contents.slice(n).find(m => m.flags.mta20?.kind === "soak" || /Soak/.test(m.flavor ?? "") || /half for a fall/.test(m.content));
            must(soak && /half for a fall/.test(soak.content) && soak.rolls?.[0]?.dice?.[0]?.number === 3, `fall soak: ${soak?.rolls?.[0]?.dice?.[0]?.number} dice, ${/half for a fall/.test(soak?.content ?? "")}`);
            await v.update({ "system.health.bashing": 0, "system.health.lethal": 0 });
            // Electrocution, minor: 2 lethal, no soak, stunned. Suffocation, 2 turns: 2 bashing, no soak.
            await HZ.applyHazard({ kind: "shock", source: "minor" }, [v], { direct: true }); await sleep(300);
            must(v.system.health.lethal === 2 && v.statuses.has("stun"), `electrocution: ${v.system.health.lethal} lethal, stunned ${v.statuses.has("stun")}`);
            await HZ.applyHazard({ kind: "suffocation", turns: 2 }, [v], { direct: true }); await sleep(300);
            must(v.system.health.bashing === 2, `suffocation: ${v.system.health.bashing} bashing`);
            return "nine hazards; fire by Stamina; fall armour half; shock and suffocation unsoaked";
          } finally { await v.delete(); }
        });
        await check("Co-GM hazards: apply_hazard knows starvation, weather and toxins; a player's character gets its own soak button and Stamina cards, an NPC's rolls are made; the prompts tell the AI to use it (M20 pp. 435-442)", async () => {
          const MP = await import("/systems/mta20/module/apps/cogm-tools/map.mjs"), SC = await import("/systems/mta20/module/apps/cogm-tools/schemas.mjs");
          const spec = SC.TOOL_DEFS?.find?.(x => x.name === "apply_hazard") ?? Object.values(SC).flat().find?.(x => x?.name === "apply_hazard");
          must(spec && ["privation", "weather", "toxin"].every(k => spec.parameters.properties.kind.enum.includes(k)) && spec.parameters.properties.power && spec.parameters.properties.toxin, "apply_hazard's schema lacks the new kinds or fields");
          const cg = await (await fetch("/systems/mta20/module/apps/cogm.mjs")).text(), cd = await (await fetch("/systems/mta20/module/apps/combat-director.mjs")).text();
          must((cg.match(/use apply_hazard with the right kind and size instead of inventing damage/g) ?? []).length >= 2 && /Hurting someone with the surroundings is the hazard action/.test(cd), "the hazard line isn't in the level 2 and 3 prompts and the director's");
          let player = null, made = [], toks = [], fight = null;
          try {
            player = await User.implementation.create({ name: "Smoke Test Hazard Player", role: CONST.USER_ROLES.PLAYER });
            made = await Actor.implementation.createDocuments([{ name: "Smoke Test Hazard PC", type: "mortal", ownership: { [player.id]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER }, system: { attributes: { stamina: { value: 2 } } } },
              { name: "Smoke Test Hazard NPC", type: "mortal", system: { attributes: { stamina: { value: 1 } } } }]);
            const pc = made.find(a => a.name === "Smoke Test Hazard PC"), npc2 = made.find(a => a.name === "Smoke Test Hazard NPC");
            toks = await place([pc, 300, 900], [npc2, 400, 900]);
            must(pc.hasPlayerOwner && !npc2.hasPlayerOwner, "the test PC isn't a player's character");
            // Damage lands on the token's actor (an unlinked token has its own).
            const pcA = () => toks.find(t => t.actorId === pc.id).actor, npcA = () => toks.find(t => t.actorId === npc2.id).actor;
            // A fall of 30 feet: 3 dice; the PC gets the Soak button (armour half), nothing applied for them.
            let n = game.messages.size; dice([9, 9, 9]);
            const fr = await MP.tools.apply_hazard({ kind: "fall", targets: ["Smoke Test Hazard PC"], feet: 30 }); await sleep(400);
            const soakCard = game.messages.contents.slice(n).find(m => m.flags.mta20?.kind === "hazardSoak");
            must(soakCard && /data-mta-action="apply"/.test(soakCard.content) && soakCard.content.includes(toks.find(t => t.actorId === pc.id).uuid) && /data-armorhalf="1"/.test(soakCard.content), "no Soak button for the PC after a fall");
            must(pcA().system.health.bashing === 0 && /the player soaks from the card/.test(fr.result.join(" ")), `the PC's soak was rolled for them: ${pcA().system.health.bashing} bashing, ${fr.result}`);
            // Thirst: the PC rolls Stamina from a card; the NPC's roll is made (a 2 fails: 1 lethal).
            n = game.messages.size; dice([2]);
            await MP.tools.apply_hazard({ kind: "privation", need: "water", day: 1, targets: ["Smoke Test Hazard PC", "Smoke Test Hazard NPC"] }); await sleep(500);
            must(game.messages.contents.slice(n).some(m => m.flags.mta20?.kind === "statusResist" && m.content.includes("Smoke Test Hazard PC")), "no Stamina card for the PC's thirst");
            must(pcA().system.health.lethal === 0 && npcA().system.health.lethal === 1, `thirst: PC ${pcA().system.health.lethal}, NPC ${npcA().system.health.lethal} lethal`);
            // A toxin: the same for Belladonna (3 lethal), the NPC's roll at 7 made at once.
            n = game.messages.size; dice([2]);
            await MP.tools.apply_hazard({ kind: "toxin", toxin: "belladonna", targets: ["Smoke Test Hazard PC", "Smoke Test Hazard NPC"] }); await sleep(600);
            must(game.messages.contents.slice(n).filter(m => m.flags.mta20?.kind === "statusResist").length === 2, "the toxin's resist cards");
            must(pcA().system.health.lethal === 0 && npcA().system.health.lethal === 4, `toxin: PC ${pcA().system.health.lethal}, NPC ${npcA().system.health.lethal} lethal`);
            // Mid-fight, the combat director plays an NPC's hazard decision itself: a shove off a 20-foot drop gives the PC a Soak card.
            const CD = await import("/systems/mta20/module/apps/combat-director.mjs");
            const wait0 = CD.DIRECTOR.waitSoak; CD.DIRECTOR.waitSoak = 500;
            fight = await Combat.implementation.create({ scene: canvas.scene.id, active: true });
            await fight.createEmbeddedDocuments("Combatant", toks.map(t => ({ tokenId: t.id, sceneId: canvas.scene.id, actorId: t.actorId })));
            await fight.startCombat(); await sleep(300);
            const nc = fight.combatants.find(x => x.actorId === npc2.id);
            n = game.messages.size; dice([9, 9]);
            await CD.actOn(fight, nc, { hold: "none", action: "hazard", hazard_kind: "fall", hazard_amount: 20, target: "Smoke Test Hazard PC", intent: "shove them off the ledge", say: "" });
            CD.DIRECTOR.waitSoak = wait0; await sleep(400);
            must(game.messages.contents.slice(n).some(m => m.flags.mta20?.kind === "hazardSoak" && m.content.includes("Smoke Test Hazard PC")), "the director's hazard gave the PC no Soak card mid-fight");
            return "schema and prompts; fall: the PC's Soak button; thirst and toxin: PC cards, NPC rolled; the director's shove mid-fight: the PC's Soak card";
          } finally {
            await fight?.delete();
            if (toks.length) await canvas.scene.deleteEmbeddedDocuments("Token", toks.map(t => t.id));
            if (made.length) await Actor.implementation.deleteDocuments(made.map(a => a.id));
            await player?.delete();
          }
        });
        await check("Core rules added for the 2026-12-29 baseline: starvation and thirst, weather, toxins on the resist card, the Familiar, Night-Folk countermagick, aggravated healing's Quintessence, Martial Arts and Do maneuvers (M20 pp. 315-316, 407-409, 424-430, 435-442, 449, 456, 546)", async () => {
          const HZ = await import("/systems/mta20/module/dice/combat-extras.mjs"), SR = await import("/systems/mta20/module/dice/status-resist.mjs");
          const F = await import("/systems/mta20/module/rules/familiar.mjs"), CL = await import("/systems/mta20/module/apps/clock.mjs");
          const TU = await import("/systems/mta20/module/dice/turn.mjs"), CA = await import("/systems/mta20/module/dice/cast.mjs");
          const made = await Actor.implementation.createDocuments([
            { name: "Smoke Test Castaway", type: "mortal", system: { attributes: { stamina: { value: 1 } }, willpower: { value: 3, max: 3 } } },
            { name: "Smoke Test Witch", type: "mage", system: { willpower: { value: 5, max: 5 }, wheel: { quintessence: 3, paradox: 3, permanent: 0 }, attributes: { dexterity: { value: 3 } }, abilities: { martialarts: { value: 1 } } } },
            { name: "Smoke Test Ghoul", type: "creature", system: { willpower: { value: 2, max: 2 }, attributes: { wits: { value: 4 } }, abilities: { occult: { value: 4 } } } }]);
          // By name: createDocuments doesn't promise its order.
          const byName = n => made.find(a => a.name === n), cast = byName("Smoke Test Castaway"), witch = byName("Smoke Test Witch"), ghoul = byName("Smoke Test Ghoul"), out = [];
          try {
            // Starvation: day 4 at Stamina 1 is past 3 days a dot: 1 bashing without a roll. Thirst day 1: Stamina at 6, failed: 1 lethal.
            await HZ.applyHazard({ kind: "privation", need: "food", day: 4 }, [cast], { direct: true }); await sleep(300);
            must(cast.system.health.bashing === 1, `starvation past the limit: ${cast.system.health.bashing} bashing`);
            dice([2]); await HZ.applyHazard({ kind: "privation", need: "water", day: 1 }, [cast], { direct: true }); await sleep(300);
            must(cast.system.health.lethal === 1, `thirst after a failed Stamina roll: ${cast.system.health.lethal} lethal`);
            await cast.update({ "system.willpower.value": 3 }); const wp0 = cast.system.willpower.value, bash0 = cast.system.health.bashing;
            await HZ.applyHazard({ kind: "privation", need: "food", day: 9, wp: true }, [cast], { direct: true }); await sleep(300);
            must(cast.system.willpower.value === wp0 - 1 && cast.system.health.bashing === bash0, `a Willpower point should hold off hunger: WP ${wp0} → ${cast.system.willpower.value}, bashing ${bash0} → ${cast.system.health.bashing}`);
            out.push("starvation/thirst");
            // Deadly conditions, 2 intervals: 2 lethal, no roll.
            await HZ.applyHazard({ kind: "weather", severity: "deadly", intervals: 2 }, [cast], { direct: true }); await sleep(300);
            must(cast.system.health.lethal === 3, `deadly weather: ${cast.system.health.lethal} lethal`);
            await cast.update({ "system.health.bashing": 0, "system.health.lethal": 0 });
            out.push("weather");
            // A toxin: the resist card, then a failed Stamina roll at 7 takes Belladonna's 3 lethal levels.
            const n0 = game.messages.size;
            await HZ.applyHazard({ kind: "toxin", toxin: "belladonna" }, [cast]); await sleep(300);
            const tcard = game.messages.contents.slice(n0).find(m => m.flags.mta20?.kind === "statusResist");
            must(tcard && /3 lethal levels/.test(tcard.content), `no toxin resist card: ${tcard?.content?.slice(0, 120)}`);
            dice([2]); await SR.resistStatus({ target: cast.uuid, resist: "attribute.stamina", difficulty: 7, harm: "3|lethal|1", source: "Belladonna" }, tcard, { auto: true }); await sleep(400);
            must(cast.system.health.lethal === 3, `toxin after a failed roll: ${cast.system.health.lethal} lethal`);
            await cast.update({ "system.health.lethal": 0 });
            out.push("toxin card");
            // The Familiar: absorbs 3 off the wheel, bursts past 10, clears and eats when time passes, and its death costs.
            await witch.createEmbeddedDocuments("Item", [{ name: "Familiar", type: "background", system: { value: 2, max: 5 } }]);
            await F.familiarAbsorb(witch, 3, { onWheel: true }); await sleep(200);
            let fam = F.familiarOf(witch);
            must(witch.system.wheel.paradox === 0 && F.familiarHeld(fam) === 3, `absorb: wheel ${witch.system.wheel.paradox}, held ${F.familiarHeld(fam)}`);
            await F.familiarAbsorb(witch, 8, { onWheel: false }); await sleep(200);
            must(F.familiarHeld(F.familiarOf(witch)) === 0 && game.messages.contents.at(-1).content.includes("11"), "past 10 it should burst with all 11");
            await F.familiarOf(witch).setFlag("mta20", "familiarParadox", 2);
            const r = CL.downtimeFor(witch, 14 * CL.DAY);
            must(r.famCleared === 2 && r.famFeed === 4, `two weeks: cleared ${r.famCleared}, feed ${r.famFeed}`);
            await CL.applyDowntime(witch, r); await sleep(200);
            must(F.familiarHeld(F.familiarOf(witch)) === 0, `held after the weeks: ${F.familiarHeld(F.familiarOf(witch))}`);
            await witch.update({ "system.wheel.quintessence": 1, "system.wheel.paradox": 0 }); const wpMax0 = witch.system.willpower.max;
            await F.familiarDies(witch); await sleep(300);
            // Familiar 2: a permanent Willpower point and 4 Quintessence; holding 1, the 3 short become Paradox (M20 p. 316).
            must(witch.system.willpower.max === Math.max(1, wpMax0 - 1) && witch.system.wheel.quintessence === 0 && witch.system.wheel.paradox === 3, `death: WP max ${wpMax0} → ${witch.system.willpower.max}, Q ${witch.system.wheel.quintessence}, Paradox ${witch.system.wheel.paradox}`);
            out.push("Familiar");
            // Night-Folk countermagick: Wits 4 + Occult 4, capped at Willpower 2.
            const nf = TU.defencesFor(ghoul).countermagick;
            must(nf?.nightFolk && nf.cap === 2 && nf.first === "attribute.wits", `ghoul countermagick: ${JSON.stringify(nf)}`);
            const n1 = game.messages.size; dice([8, 8, 8, 8, 8, 8, 8, 8]);
            await game.mta20.rolls.rollTrait(ghoul, { first: nf.first, second: nf.second, cap: nf.cap, difficulty: nf.difficulty, direct: true, auto: true, title: nf.label }); await sleep(300);
            const nm = game.messages.contents.slice(n1).find(m => m.rolls?.length);
            must(nm?.rolls?.[0]?.dice?.[0]?.number === 2, `the capped pool rolled ${nm?.rolls?.[0]?.dice?.[0]?.number} dice`);
            // Offered on an Effect's card whatever its Spheres, never on a physical (immediate-damage) one; a caster's Arete 8 sets 8.
            const CB = await import("/systems/mta20/module/dice/combat.mjs");
            await ghoul.update({ "flags.mta20.defence": { reserved: [{ type: "countermagick", dice: 2 }], desperate: 0 } });
            const gu = ghoul.uuid;
            must(CB.defenceButtons([gu], ["countermagick"], { spheres: "forces", arete: 8 }).length === 1, "no Night-Folk countermagick button on the Effect's card");
            must(CB.defenceButtons([gu], ["dodge", "countermagick"], { spheres: "forces", arete: 8, phys: 1 }).every(x => x.data.type !== "countermagick"), "Night-Folk countermagick offered against a physical attack");
            const n2 = game.messages.size; dice([8, 8]);
            await TU.useDefence(ghoul, "countermagick", { auto: true, attackerArete: 8 }); await sleep(300);
            const dm = game.messages.contents.slice(n2).find(m => m.rolls?.length);
            must(/\b8\b/.test((dm?.content ?? "").replace(/<[^>]+>/g, " ").match(/[Dd]ifficulty\D{0,3}\d+/)?.[0] ?? ""), `difficulty against Arete 8: ${(dm?.content ?? "").replace(/<[^>]+>/g, " ").match(/[Dd]ifficulty\D{0,3}\d+/)?.[0]}`);
            out.push("Night-Folk cap, offer and difficulty");
            // Aggravated healing: 3 levels wanted, the healer holds 2 Quintessence: 2 healed, 2 spent.
            await witch.update({ "system.wheel.quintessence": 2, "system.wheel.paradox": 0 }); await cast.update({ "system.health.aggravated": 3 });
            const hp = go(CA.magickHeal({ actor: witch.uuid, successes: 3, targets: cast.uuid, label: "Smoke Mending" })); const hd = await dialog(/Smoke Mending/);
            set(hd, "amount", "3"); set(hd, "type", "aggravated"); submit(hd); await hp; await sleep(400);
            must(cast.system.health.aggravated === 1 && witch.system.wheel.quintessence === 0, `aggravated heal: ${cast.system.health.aggravated} left, Q ${witch.system.wheel.quintessence}`);
            out.push("aggravated heal");
            // The maneuver list: Martial Arts always, Do techniques only from Do 2.
            const groups = async () => { const p = go(HZ.openManeuver(witch)); const d = await dialog(/Smoke Test Witch/); const g = [...d.element.querySelectorAll("optgroup")].map(o => o.label); await d.close(); await p.catch(() => null); return g; };
            let g = await groups(); must(g.some(x => /Martial Arts/.test(x)) && !g.some(x => /Do techniques/i.test(x)), `without Do: ${g.join(" | ")}`);
            await witch.createEmbeddedDocuments("Item", [{ name: "Do", type: "ability", system: { value: 2 } }]);
            g = await groups(); must(g.some(x => /Do techniques/i.test(x)), `with Do 2: ${g.join(" | ")}`);
            out.push("maneuvers");
            return out.join(", ");
          } finally { await Actor.implementation.deleteDocuments(made.map(a => a.id)); }
        });
        await check("Stunned: the stunned one's turn says they only stagger, the stun lasts through the next round, and the co-GM's NPC tools refuse it", async () => {
          let toks = [], combat;
          try {
            toks = await place([mage, 0, 800], [npc, 100, 800]);
            combat = await Combat.implementation.create({ scene: canvas.scene.id, active: true });
            await combat.createEmbeddedDocuments("Combatant", toks.map(t => ({ tokenId: t.id, sceneId: canvas.scene.id, actorId: t.actorId })));
            const cm = combat.combatants.contents, mc = cm.find(c => c.actorId === mage.id), nc = cm.find(c => c.actorId === npc.id);
            await combat.updateEmbeddedDocuments("Combatant", [{ _id: mc.id, initiative: 20 }, { _id: nc.id, initiative: 5 }]);
            await combat.startCombat(); await sleep(200);
            const na = nc.actor; await na.toggleStatusEffect("stun", { active: true });
            const npcTok = toks.find(t => t.actorId === npc.id);
            const { tools } = await import("/systems/mta20/module/apps/cogm-tools/rolls.mjs");
            let refused = ""; try { await tools.npc_attack({ attacker: npcTok.name, target: toks.find(t => t.actorId === mage.id).name }); } catch (e) { refused = e.message; }
            must(/stunned/.test(refused), `a stunned NPC attacked: ${refused}`);
            const n = game.messages.size;
            await combat.nextTurn(); await sleep(400);
            must(combat.combatant?.id === nc.id && na.statuses.has("stun") && game.messages.contents.slice(n).some(m => /stagger this turn/.test(m.content)), `the stunned turn: ${combat.combatant?.name}, ${[...na.statuses]}`);
            // Through the end of the next round (M20 p. 416), gone after it.
            await combat.nextRound(); await sleep(400);
            must(na.statuses.has("stun"), `the stun ended before the end of the next round: ${[...na.statuses]}`);
            // Stunned again in round 2: the stun now runs through round 3.
            const CBs = await import("/systems/mta20/module/dice/combat.mjs");
            await CBs.soakAndApply(na, Math.max(1, na.system.attributes.stamina.value), "bashing", { soak: false }); await sleep(300);
            must(na.getFlag("mta20", "stunTurn")?.round === combat.round, `a second stun didn't restart it: ${JSON.stringify(na.getFlag("mta20", "stunTurn"))}`);
            await combat.nextRound(); await sleep(400);
            must(na.statuses.has("stun"), `the renewed stun ended a round early: ${[...na.statuses]}`);
            await combat.nextRound(); await sleep(400);
            must(!na.statuses.has("stun") && !na.getFlag("mta20", "stunTurn"), `still stunned two rounds on: ${[...na.statuses]}`);
          } finally {
            for (const t of toks) { const a = t.actor; if (a?.statuses?.has("stun")) await a.toggleStatusEffect("stun", { active: false }); }
            await combat?.delete(); await canvas.scene.deleteEmbeddedDocuments("Token", toks.map(t => t.id));
          }
        });
        await check("AI (mock): the combat director runs an NPC's turn at level 3 (its choice, the system's rolls, narration checked against the cards) and hands the turn on", async () => {
          const D = await import("/systems/mta20/module/apps/combat-director.mjs");
          // The checker: narration may not invent a dodge, a miss, a death or an element.
          const facts = ["Kaede Lin: Bare hands 2 Successes", "Dr. Sabine Roux: Dr. Sabine Roux takes 2 bashing damage from Kaede Lin's Bare hands."];
          must(D.checkNarration("Kaede's palm lands under the ribs.", facts).length === 0, "true narration was refused");
          must(D.checkNarration("Sabine dodges aside and the blow misses.", facts).length === 2, `invented dodge and miss passed: ${D.checkNarration("Sabine dodges aside and the blow misses.", facts)}`);
          must(D.checkNarration("Lightning cracks and she falls dead.", facts).length === 2, "invented element and death passed");
          must(D.checkNarration("The burst stitches the wall.", facts).length === 1, "an invented burst passed");
          must(D.checkNarration("Her strike lands with two successes after a called shot.", facts).length >= 1, "game terms in narration passed");
          const keys = ["aiProvider", "aiApiKey", "aiBaseUrl", "aiModel", "cogmLevel", "cogmDrafts", "cogmDirector"];
          const kept = Object.fromEntries(keys.map(k => [k, game.settings.get("mta20", k)]));
          const waits = { ...D.DIRECTOR };
          const pl = game.users.find(u => !u.isGM), own0 = foundry.utils.deepClone(mage.ownership);
          const warns = [], warn0 = console.warn;
          let toks = [], combat;
          try {
            if (!pl) return "no player user in this world: checker only";
            Object.assign(D.DIRECTOR, { settle: 300, waitDefence: 1200, waitSoak: 1500, waitResist: 800 });
            for (const [k, v] of Object.entries({ aiProvider: "grok", aiApiKey: "mock-key", aiBaseUrl: `http://localhost:${MOCK_PORT}/v1`, aiModel: "grok-4.7", cogmLevel: 3, cogmDrafts: false, cogmDirector: true })) await game.settings.set("mta20", k, v);
            await mage.update({ [`ownership.${pl.id}`]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER });
            // Both fit to fight (earlier checks may have left the NPC out of action: then the director rightly ends the fight).
            for (const a of [mage, npc]) await a.update({ "system.health.bashing": 0, "system.health.lethal": 0, "system.health.aggravated": 0 });
            const [gunD] = await npc.createEmbeddedDocuments("Item", [{ name: "Smoke Director Pistol", type: "weapon", system: { kind: "ranged", ability: "firearms", attribute: "dexterity", difficulty: 6, damage: { base: 2, strength: false, type: "bashing" }, range: 20, equipped: true } }]);
            warns.length = 0; console.warn = (...a) => { if (/director/.test(String(a[0]))) warns.push(a.map(String).join(" ").slice(0, 200)); return warn0(...a); };
            toks = await place([mage, 0, 1200], [npc, 100, 1200]);
            combat = await Combat.implementation.create({ scene: canvas.scene.id, active: true });
            await combat.createEmbeddedDocuments("Combatant", toks.map(t => ({ tokenId: t.id, sceneId: canvas.scene.id, actorId: t.actorId })));
            await combat.updateEmbeddedDocuments("Combatant", combat.combatants.map(c => ({ _id: c.id, initiative: c.actorId === npc.id ? 20 : 5 })));
            const n0 = game.messages.size;
            dice([9, 9, 8, 7, 3, 2]);
            await combat.startCombat();
            const firstName = combat.combatant?.name;
            const mc = combat.combatants.find(c => c.actorId === mage.id);
            for (let i = 0; i < 300 && combat.combatant?.id !== mc.id; i++) await sleep(100);
            const after = game.messages.contents.slice(n0);
            must(combat.combatant?.id === mc.id, `the director didn't hand the turn on: ${combat.combatant?.name}`);
            must(after.some(m => m.getFlag("mta20", "kind") === "attack" && m.speaker?.actor === npc.id), `no NPC attack: ${after.map(m => m.getFlag("mta20", "kind")).join(",")}; director on ${D.directorOn()}, combat kept ${!!game.combats.get(combat.id)}, npc ${npc.system.health?.status}/${npc.hasPlayerOwner}, weapons ${npc.items.filter(i => i.type === "weapon").map(i => i.name)}; token hidden ${toks.find(t => t.actorId === npc.id)?.hidden}, statuses ${[...(toks.find(t => t.actorId === npc.id)?.actor?.statuses ?? [])]}, defeated ${combat.combatants.find(c => c.actorId === npc.id)?.isDefeated}, first ${firstName}; warnings: ${warns.join(" | ")}`);
            must(after.some(m => m.getFlag("mta20", "cogm") && /narrat|prose/i.test(String(m.getFlag("mta20", "kind") ?? "prose"))), "no narration from the cards");
            return `${after.length} cards; NPC attacked, narrated, turn handed to ${mc.name}`;
          } finally {
            console.warn = warn0;
            for (const i of npc.items.filter(i => i.name === "Smoke Director Pistol")) await i.delete();
            Object.assign(D.DIRECTOR, waits);
            for (const [k, v] of Object.entries(kept)) await game.settings.set("mta20", k, v);
            await mage.update({ ownership: own0 }, { recursive: false });
            await combat?.delete(); await canvas.scene.deleteEmbeddedDocuments("Token", toks.map(t => t.id)); await sleep(500);
          }
        });
        await check("AI (mock): a fight's film: the end-of-fight card, reference kits (4 views, prompt, 6 voice samples), shot prompts with references and lines, in the world's folder", async () => {
          const F = await import("/systems/mta20/module/apps/film.mjs");
          const keys = ["aiProvider", "aiApiKey", "aiBaseUrl", "aiModel", "aiImageProvider", "aiImageKey", "aiImageBaseUrl", "aiImageModel", "aiVoiceProvider", "aiVoiceKey_grok", "filmMaker"];
          const kept = Object.fromEntries(keys.map(k => [k, game.settings.get("mta20", k)]));
          let toks = [], combat, journal;
          // A world on the old Dreamina / Seedance profile moves to Higgsfield (which runs Seedance with the same layout).
          try {
            await game.settings.set("mta20", "filmMaker", "kling"); await F.migrateFilmMaker();
            must(game.settings.get("mta20", "filmMaker") === "higgsfield", "a Kling world didn't move to Higgsfield");
            await game.settings.set("mta20", "filmMaker", "seedance"); await F.migrateFilmMaker();
            must(game.settings.get("mta20", "filmMaker") === "higgsfield" && !("seedance" in F.MAKERS) && !("kling" in F.MAKERS), `filmMaker after the move: ${game.settings.get("mta20", "filmMaker")}`);
            for (const [k, v] of Object.entries({ aiProvider: "grok", aiApiKey: "mock-key", aiBaseUrl: `http://localhost:${MOCK_PORT}/v1`, aiModel: "grok-4.7",
              aiImageProvider: "grok", aiImageKey: "mock-key", aiImageBaseUrl: `http://localhost:${MOCK_PORT}/v1`, aiImageModel: "grok-imagine-image", aiVoiceProvider: "grok", aiVoiceKey_grok: "mock-key" })) await game.settings.set("mta20", k, v);
            // A fight ends: the card for the film.
            toks = await place([mage, 0, 600], [npc, 100, 600]);
            combat = await Combat.implementation.create({ scene: canvas.scene.id, active: true });
            await combat.createEmbeddedDocuments("Combatant", toks.map(t => ({ tokenId: t.id, sceneId: canvas.scene.id, actorId: t.actorId })));
            await combat.startCombat(); await sleep(300);
            const n = game.messages.size; await combat.delete(); combat = null;
            let card; for (let i = 0; i < 30 && !(card = game.messages.contents.slice(n).find(m => m.getFlag("mta20", "filmFight"))); i++) await sleep(100);
            const fight = card?.getFlag("mta20", "filmFight");
            must(fight && fight.actors.includes(mage.uuid) && fight.actors.includes(npc.uuid), `no film card: ${JSON.stringify(fight)}`);
            // A reference kit: four views, a description, six voice samples, in the world's folder.
            const kit = await F.makeKit(mage);
            must(kit.images.length === 4 && kit.voices.length === 7 && kit.voices.some(p => /voice-profile/.test(p)) && kit.images.every(p => p.startsWith(`${F.filmRoot()}/kits/`)) && /mta20-films-smoke$/.test(F.filmRoot()), `kit: ${JSON.stringify({ i: kit.images, v: kit.voices })}`);
            must(kit.images.every(p => /\.png$/.test(p)), `kit views aren't lossless PNG: ${kit.images}`);
            // A kit from before voice profiles gets one (from voice.txt) when it's used.
            const old = { ...kit, voices: kit.voices.filter(p => !/voice-profile/.test(p)) };
            const fixed = await F.ensureVoiceProfile(mage, old);
            must(fixed.voices.length === 7 && fixed.voices.some(p => /voice-profile/.test(p)) && F.kitOf(mage).voices.some(p => /voice-profile/.test(p)), `older kit: ${JSON.stringify(fixed.voices)}`);
            // The film: the other kits made, shot prompts with the look, references within the limit, the lines spoken.
            const film = await F.makeFightFilm(fight, { makeKits: true, voices: true }); journal = film.journal;
            must(film.shots.length === 2 && film.dir.startsWith(`${F.filmRoot()}/`) && /\/\d{4}-\d\d-\d\d_\d{4}(-\d+)?$/.test(film.dir), `film: ${film.dir}, ${film.shots.length} shots`);
            // Each make is a dated take in the film's folder; LATEST.txt names the newest, the README says which take it is.
            const take = film.dir.split("/").pop(), latest = await (await fetch(`${film.dir.split("/").slice(0, -1).join("/")}/LATEST.txt`)).text();
            must(latest.startsWith(`${take}\n`) && /Use the kit in the folder named here; older folders are earlier takes/.test(latest), `LATEST.txt: ${latest}`);
            must(new RegExp(`This is the take ${take}\\.`).test(await (await fetch(`${film.dir}/README.txt`)).text()), "the README doesn't say which take");
            const next = await F.takeDir(film.dir.split("/").slice(0, -1).join("/"));   // (the same minute: -2; a minute later: the new time)
            must(next === `${film.dir}-2` || next.split("/").pop() > take, `the next take would overwrite this one: ${next}`);
            const txt = await (await fetch(`${film.dir}/shots/01.txt`)).text();
            must(/World and look \(identical in every shot\)/.test(txt) && /laundromat at midnight/.test(txt) && /Attach these references/.test(txt) && /subjects\/smoke-test-mage\//.test(txt), `shot 01: ${txt.slice(0, 300)}`);
            must(film.shots[0].refs.length <= 12 && film.shots[0].audio.length === 1, `refs ${film.shots[0].refs.length}, audio ${film.shots[0].audio.length}`);
            must(film.shots[0].refs.length && film.shots[0].refs.every(p => /\.png$/.test(p)), `references aren't PNG (lossless; some makers refuse WebP): ${film.shots[0].refs}`);
            // The prompt leads with the story (who does what to whom, by name), then the camera, who and the timed beats; blocking and
            // what is in whose hand follow; the world look comes after.
            const pr = txt.split(/PROMPT \(paste this[^)]*\):\n/)[1] ?? "";
            must(/^STORY: Smoke Test Mage and Smoke Test NPC square up/.test(pr) && /In hand from the first frame: a pool cue in Smoke Test NPC's right hand\./.test(pr) && /only the objects named, in the hands named; the events in exactly the order written/.test(pr), `story and props: ${pr.slice(0, 600)}`);
            must(/\nslow push in, low angle on Smoke Test Mage and Smoke Test NPC\. 0-3s: The mage plants her feet\./.test(pr) && /FIRST FRAME: Both already squared up.*Blocking: The mage frame left/.test(pr) && pr.indexOf("FIRST FRAME") < pr.indexOf("World and look"), `prompt order: ${pr.slice(0, 300)}`);
            // Sections from the film workflow: what each reference controls (by its Element id), acting, physics, what must hold.
            must(/REFERENCES: char_smoke_mage_v1 = Smoke Test Mage: face, hair, build and clothes 100% as the reference/.test(pr) && /ACTING: The mage: calm/.test(pr) && /PHYSICS: Wet floor/.test(pr) && /MUST HOLD: Exactly 2 named people \(Smoke Test Mage, Smoke Test NPC\), no one else/.test(pr), `sections: ${pr.slice(0, 900)}`);
            // Each kind of shot gets its own recipe (a dialogue shot: camera rules, not a shot plan).
            must(/DIALOGUE SHOT: Camera rules, not a shot plan/.test(pr), `no dialogue recipe: ${pr.slice(0, 600)}`);
            const t2f = await (await fetch(`${film.dir}/shots/02.txt`)).text();
            must(/FIGHT SHOT: Each move lands on its named target/.test(t2f), `no fight recipe: ${t2f.slice(0, 600)}`);
            // Clips (Higgsfield, set for Seedance): both shots in one multi-shot prompt, timed cuts, a start frame; the score as a timed map.
            const clip = await (await fetch(`${film.dir}/clips/01.txt`)).text();
            must(/Multi-shot video, 10 seconds, 2 shots, hard cut at 6 s\./.test(clip) && /^Shot 2 \(6–10 s\): /m.test(clip) && /START FRAME/.test(clip) && clip.split("\n\nATTACH")[0].length < 1800, `clip: ${clip.slice(0, 500)}`);
            // Each clip is short: who is who, what is in whose hand from the start, each shot's story by name, then its camera.
            must(/^Cast, each exactly as their reference: char_smoke_mage_v1 is Smoke Test Mage/m.test(clip) && /^In hand from the start: a pool cue in Smoke Test NPC's right hand\.\n/m.test(clip) && /Now held: a folding knife in Smoke Test Mage's left hand\./.test(clip) && /^Shot 2 \(6–10 s\): Smoke Test NPC lunges with the pool cue[^\n]*Action: The NPC lunges, then The mage sidesteps; he stumbles past\. Camera: handheld close-up\. Ends: Smoke Test NPC slams into a dryer, which rocks, and turns back dazed\./m.test(clip) && !/\.;|…\./.test(clip) && /In hand: a pool cue/.test(clip) && !/MUST HOLD|REFERENCES:/.test(clip), `clip story and props: ${clip.slice(0, 900)}`);
            // A line that only repeats one already said in the clip (the overlap kept for separate takes) is said once: not in the
            // clip's prompt and not in its audio, though shot 02 alone keeps it.
            // One place: the clip carries the place's layout from its kit.
            must(/^Place: loc_[a-z0-9_]+, [^:\n]+: \S/m.test(clip) && !/^Place:[^\n]*Element id/m.test(clip), `one place: ${clip.slice(0, 900)}`);
            must(/only the quoted lines are spoken, each once/.test(clip) && /everyone keeps their eyes on who they act on, never on the lens/.test(clip) && /no words spoken but the lines in quotes; the shot ends on the result of its action/.test(pr), `words and endings: ${clip.slice(0, 1400)}`);
            must(/Smoke Test Mage \(quiet\), once: "Walk away\."/.test(clip) && !/"Away\."/.test(clip) && !/02-1-smoke-test-mage/.test(clip) && /01-1-smoke-test-mage/.test(clip), `echo: ${clip.slice(0, 1400)}`);
            must(/"Away\."/.test(t2f), "shot 02 alone lost its line");
            const music = await (await fetch(`${film.dir}/music.txt`)).text();
            must(/0:00–0:06\s+\(shot 01, dialogue\)/.test(music) && /0:06–0:10/.test(music), `music map: ${music.slice(0, 300)}`);
            const vs = await (await fetch(`${film.dir}/subjects/smoke-test-mage/element-video.txt`)).text();
            must(/char_smoke_mage_v1: video character sheet/.test(vs) && /voice-profile\.mp3/.test(vs) && /This is how I look, and this is how I sound/.test(vs), `element video: ${vs.slice(0, 200)}`);
            must(/Rinse Cycle/.test(await (await fetch(`${film.dir}/script.md`)).text()) && (await fetch(`${film.dir}/README.txt`)).ok, "no script or README");
            const sNote = /A starting point: the story, the fight and its beats.*Edit it to your own taste/;
            const rmd = await (await fetch(`${film.dir}/README.txt`)).text(), smd = await (await fetch(`${film.dir}/script.md`)).text();
            must(sNote.test(txt) && sNote.test(clip) && sNote.test(smd) && /The prompts are a starting point, not a finished film\..*the creative choices are yours/.test(rmd), "the kit doesn't say its prompts are a starting point to edit");
            return `${film.shots.length} shots in Data/${film.dir}`;
          } finally {
            await combat?.delete().catch(() => {});
            if (toks.length) await canvas.scene.deleteEmbeddedDocuments("Token", toks.map(t => t.id));
            await journal?.delete(); const ff = game.folders.find(f => f.type === "JournalEntry" && f.name === "Films"); if (ff && !ff.contents.length) await ff.delete();
            await (await import("/systems/mta20/module/gm-store.mjs")).gmSet(`filmKit.${canvas.scene.uuid.replace(/\./g, "_")}`, null);
            for (const [k, v] of Object.entries(kept)) await game.settings.set("mta20", k, v);
          }
        });
        await check("AI (mock): an adventure's film kit: a trailer from its sources, its cast's kits, the voiceover, under the story's folder", async () => {
          const F = await import("/systems/mta20/module/apps/film.mjs");
          const A = await import("/systems/mta20/module/apps/adventures.mjs");
          const keys = ["aiProvider", "aiApiKey", "aiBaseUrl", "aiModel", "aiImageProvider", "aiImageKey", "aiImageBaseUrl", "aiImageModel", "aiVoiceProvider", "aiVoiceKey_grok", "filmMaker"];
          const kept = Object.fromEntries(keys.map(k => [k, game.settings.get("mta20", k)]));
          const npcFolder = npc.folder?.id ?? null;
          const keptCustom = foundry.utils.deepClone(game.settings.get("mta20", "filmCustom"));
          // A maker that saves characters as elements with a bound voice (set up as Custom: the elements path is generic).
          await game.settings.set("mta20", "filmCustom", { label: "Smoke Elements", grouping: "elements", maxRefs: 9, views: 4, voice: "bind", nameMax: 20, promptMax: 2500, lengths: "3-30", clipMax: 30, clipShots: 2, clipLines: "spoken", notes: "" });
          await game.settings.set("mta20", "filmMaker", "custom");
          let adv, af, journal;
          try {
            for (const [k, v] of Object.entries({ aiProvider: "grok", aiApiKey: "mock-key", aiBaseUrl: `http://localhost:${MOCK_PORT}/v1`, aiModel: "grok-4.7",
              aiImageProvider: "grok", aiImageKey: "mock-key", aiImageBaseUrl: `http://localhost:${MOCK_PORT}/v1`, aiImageModel: "grok-imagine-image", aiVoiceProvider: "grok", aiVoiceKey_grok: "mock-key" })) await game.settings.set("mta20", k, v);
            adv = await A.adventureFolder("Smoke Test Film Story");
            await JournalEntry.implementation.create({ name: "Smoke plan film", folder: adv.id, pages: [{ name: "Plan", type: "text", text: { content: "<p>Smoke Test NPC runs the laundromat drop.</p>" } }] });
            af = await Folder.implementation.create({ name: adv.name, type: "Actor" }); await npc.update({ folder: af.id });
            // The folder's menu offers it.
            await ui.journal.render(); await sleep(300);
            const opts = []; Hooks.callAll("getFolderContextOptions", ui.journal, opts);
            const header = ui.journal.element.querySelector(`[data-uuid="${adv.uuid}"] .folder-header`);
            must(opts.find(o => /Make a film kit \(trailer or episode\)/.test(game.i18n.localize(o.label)))?.visible(header), "no film kit in the adventure folder's menu");
            const film = await F.makeStoryFilm(adv, { form: "trailer" }); journal = film.journal;
            must(film.dir.startsWith(`${F.filmRoot()}/${F.slug(adv.name)}/trailer-`), `dir ${film.dir}`);
            must(film.shots.length === 2 && film.shots[1].audio.some(p => /voiceover/.test(p)), `voiceover: ${JSON.stringify(film.shots.map(s => s.audio))}`);
            must(F.kitOf(npc)?.images.length === 4, "the cast's kit wasn't made");
            const txt = await (await fetch(`${film.dir}/shots/02.txt`)).text();
            must(/Voiceover \(narrator\): "Some nights/.test(txt), `shot 02: ${txt.slice(0, 200)}`);
            must(/Elements to use/.test(txt) && /Smoke Test NPC\s+\(subjects\/smoke-test-npc\/\)/.test(txt), `elements: ${txt.slice(txt.indexOf("Elements"), txt.indexOf("Elements") + 200)}`);
            const krm = await (await fetch(`${film.dir}/README.txt`)).text();
            must(/reusable character \/ element in Smoke Elements/.test(krm) && /bind their voice: voices\/<name>\/voice-profile\.mp3/.test(krm) && /New video with your saved elements/.test(krm), `the README isn't the elements one: ${krm.slice(0, 600)}`);
            // Element clips: every shot of a clip is in its prompt (nothing cut off at the prompt limit).
            const k1 = await (await fetch(`${film.dir}/clips/01.txt`)).text();
            const said = Number(k1.match(/(\d+) shots?[,.]/)?.[1] ?? 0), lim = k1.match(/; (\d+) of (\d+) characters/);
            must(said >= 1 && said <= F.filmProfile().clipShots && [...k1.matchAll(/^Shot \d+ \(/gm)].length === said && /^Shot 1 \([^)]*\): \S/m.test(k1) && lim && Number(lim[1]) <= Number(lim[2]) && !/…\n\nATTACH/.test(k1), `clip cut off: ${k1.slice(0, 400)}`);
            // Element clips speak their lines (each once), and list each line in the game's voice with the second it starts: the backup.
            must(/only the quoted lines are spoken, each once/.test(k1) && /Smoke Test Mage \(quiet\), once: "Walk away\."/.test(k1) && /Each line in the game's voice, from the start of the clip: the backup[^\n]*\n  0 s  [^\n]*01-1-smoke-test-mage/.test(k1) && /The maker speaks each clip's lines itself/.test(krm), `clip speech: ${k1.slice(0, 1600)}`);
            return `${film.shots.length} shots in Data/${film.dir}`;
          } finally {
            await game.settings.set("mta20", "filmCustom", keptCustom);
            await npc.update({ folder: npcFolder });
            await journal?.delete(); const ff = game.folders.find(f => f.type === "JournalEntry" && f.name === "Films"); if (ff && !ff.contents.length) await ff.delete();
            await af?.delete(); await adv?.delete({ deleteSubfolders: true, deleteContents: true });
            for (const [k, v] of Object.entries(kept)) await game.settings.set("mta20", k, v);
          }
        });
        await check("AI (mock): a story arc's film kit: going back up the timeline tree (this adventure, one before, or to the seed), its sources oldest first, the dialog offers each", async () => {
          const F = await import("/systems/mta20/module/apps/film.mjs");
          const A = await import("/systems/mta20/module/apps/adventures.mjs");
          const keys = ["aiProvider", "aiApiKey", "aiBaseUrl", "aiModel", "aiImageProvider", "aiImageKey", "aiImageBaseUrl", "aiImageModel", "aiVoiceProvider", "aiVoiceKey_grok", "filmMaker"];
          const kept = Object.fromEntries(keys.map(k => [k, game.settings.get("mta20", k)]));
          const advs = [], journals = [];
          try {
            for (const [k, v] of Object.entries({ aiProvider: "grok", aiApiKey: "mock-key", aiBaseUrl: `http://localhost:${MOCK_PORT}/v1`, aiModel: "grok-4.7",
              aiImageProvider: "grok", aiImageKey: "mock-key", aiImageBaseUrl: `http://localhost:${MOCK_PORT}/v1`, aiImageModel: "grok-imagine-image", aiVoiceProvider: "grok", filmMaker: "higgsfield" })) await game.settings.set("mta20", k, v);
            for (const [i, nm] of ["Smoke Arc One", "Smoke Arc Two", "Smoke Arc Three"].entries()) {
              const f = await A.adventureFolder(nm, { follows: advs[i - 1]?.id ?? null }); advs.push(f);
              await JournalEntry.implementation.create({ name: `${nm} plan`, folder: f.id, pages: [{ name: "Plan", type: "text", text: { content: `<p>Plan of ${nm}: the drop at the laundromat.</p>` } }] });
            }
            const [one, two, three] = advs;
            must((await F.storyChain(three)).map(f => f.name).join(",") === "Smoke Arc One,Smoke Arc Two,Smoke Arc Three", "the chain isn't oldest first");
            const s0 = await F.storySources(three), s1 = await F.storySources(three, { back: 1 }), sAll = await F.storySources(three, { back: Infinity });
            must(s0.chain.length === 1 && /Plan of Smoke Arc Three/.test(s0.plan) && !/Smoke Arc Two/.test(s0.plan) && !/<adventure /.test(s0.plan), `just this: ${s0.plan.slice(0, 200)}`);
            must(s1.chain.length === 2 && s1.plan.indexOf('<adventure n="1" name="Smoke Arc Two">') >= 0 && s1.plan.indexOf("Plan of Smoke Arc Two") < s1.plan.indexOf("Plan of Smoke Arc Three") && !/Smoke Arc One/.test(s1.plan), `one back: ${s1.plan.slice(0, 300)}`);
            must(sAll.chain.length === 3 && /Plan of Smoke Arc One/.test(sAll.plan) && (await F.storySources(two, { back: Infinity })).chain.length === 2, "to the seed");
            // The kit: named for the arc, under the latest adventure's story folder.
            const film = await F.makeStoryFilm(three, { form: "episode", back: 2, makeKits: false, voices: false }); journals.push(film.journal);
            must(film.dir.startsWith(`${F.filmRoot()}/${F.slug(three.name)}/episode-arc-3-`), `dir ${film.dir}`);
            const md = await (await fetch(`${film.dir}/script.md`)).text();
            must(/Episodes · Smoke Arc One → Smoke Arc Three \(3 adventures\)/.test(md), `script header: ${md.slice(0, 300)}`);
            // The dialog lists how far back it can go.
            const p = F.storyFilmDialog(three); let dlg = null;
            for (let i = 0; i < 40 && !dlg; i++) { await sleep(100); dlg = [...foundry.applications.instances.values()].find(a => /A film kit: Smoke Arc Three/.test(a.title ?? "")); }
            must(dlg, "no story film dialog");
            const radios = [...dlg.element.querySelectorAll("input[name=back]")].map(r => r.closest("label").textContent.replace(/\s+/g, " ").trim());
            must(radios.length === 3 && /Just this adventure/.test(radios[0]) && /Back to Smoke Arc Two: 2 adventures/.test(radios[1]) && /Back to Smoke Arc One \(where the story began\): 3 adventures/.test(radios[2]), `back choices: ${JSON.stringify(radios)}`);
            await dlg.close(); await p;
            return `${film.shots.length} shots; choices: ${radios.length}`;
          } finally {
            for (const j of journals) await j?.delete();
            const ff = game.folders.find(f => f.type === "JournalEntry" && f.name === "Films"); if (ff && !ff.contents.length) await ff.delete();
            for (const f of advs.reverse()) await f?.delete({ deleteSubfolders: true, deleteContents: true });
            for (const [k, v] of Object.entries(kept)) await game.settings.set("mta20", k, v);
          }
        });
        await check("AI (mock): video-maker profiles: Higgsfield built in; a custom maker (its window, 3 references, 2 views, no audio, a 600-character prompt, 5 s shots, one shot per clip) shapes the kit", async () => {
          const F = await import("/systems/mta20/module/apps/film.mjs");
          const A = await import("/systems/mta20/module/apps/adventures.mjs");
          const keys = ["aiProvider", "aiApiKey", "aiBaseUrl", "aiModel", "aiImageProvider", "aiImageKey", "aiImageBaseUrl", "aiImageModel", "aiVoiceProvider", "aiVoiceKey_grok", "filmMaker", "filmCustom"];
          const kept = Object.fromEntries(keys.map(k => [k, game.settings.get("mta20", k)]));
          const npcFolder = npc.folder?.id ?? null;
          let adv, af, journal, win;
          try {
            const h = F.filmProfile("higgsfield");
            must(h.label === "Higgsfield" && h.grouping === "files" && h.maxRefs === 12 && /Seedance/.test(h.notes), `higgsfield: ${JSON.stringify(h)}`);
            must(F.snapLength(20, "4-15").sec === 15 && F.snapLength(7, "5,10").sec === 5 && F.snapLength(9, "").sec === 9, "length snapping");
            // The time of day comes from the story's clock, not from how dark the map is.
            const Kc = await import("/systems/mta20/module/apps/clock.mjs");
            const hr = Kc.dateAt().getUTCHours(), tod = F.baseLook().time_of_day;
            must((hr >= 20 || hr < 5) ? /night/.test(tod) : hr < 12 ? /morning|dawn/.test(tod) : hr < 17 ? /afternoon/.test(tod) : /evening/.test(tod), `time of day ${tod} at ${hr}:00`);
            // Element ids fit a 20-character name box, using a nickname when there is one.
            must(F.elementId('Dr. Philippa "Pip" Quillfeather') === "char_pip_v1" && F.elementId("Midnight Suds", "place") === "loc_midnight_suds_v1" && F.elementId("A Very Long Name Indeed For Testing").length <= 20, `ids: ${F.elementId("A Very Long Name Indeed For Testing")}`);
            // The flow brief every film is written with: the hook first, escalation and a turn, rhythm, cutting on movement, ending on a turn.
            must(/Open on the hook/.test(F.FLOW) && /End on a turn/.test(F.FLOW) && /Carry the energy across every cut/.test(F.FLOW), "no flow brief");
            // The film style: neo-noir (anamorphic, low-key practical light) by default, natural when chosen.
            const st = game.settings.get("mta20", "filmStyle");
            try {
              await game.settings.set("mta20", "filmStyle", "noir");
              must(/anamorphic/.test(F.styleText()) && /own sources/.test(F.lookText(F.baseLook())), "the neo-noir style isn't in the look");
              await game.settings.set("mta20", "filmStyle", "natural");
              must(!/anamorphic lenses/.test(F.styleText()) && /real-world lighting/.test(F.lookText(F.baseLook())), "the natural style isn't in the look");
            } finally { await game.settings.set("mta20", "filmStyle", st); }
            // The window: fill it in and save; it becomes the world's maker.
            await game.settings.set("mta20", "filmMaker", "higgsfield");
            win = new F.FilmCustomMaker(); await win.render(true); await sleep(300);
            const f = win.element.elements;
            f.label.value = "Smoke Maker"; f.grouping.value = "files"; f.maxRefs.value = "3"; f.views.value = "2"; f.voice.value = "none"; f.promptMax.value = "600"; f.clipMax.value = "30"; f.clipShots.value = "1"; f.lengths.value = "5"; f.notes.value = "Smoke notes."; f.use.checked = true;
            win.element.requestSubmit(); for (let i = 0; i < 20 && game.settings.get("mta20", "filmMaker") !== "custom"; i++) await sleep(100);
            must(game.settings.get("mta20", "filmMaker") === "custom" && F.filmProfile().maxRefs === 3, `custom not saved: ${JSON.stringify(game.settings.get("mta20", "filmCustom"))}`);
            for (const [k, v] of Object.entries({ aiProvider: "grok", aiApiKey: "mock-key", aiBaseUrl: `http://localhost:${MOCK_PORT}/v1`, aiModel: "grok-4.7",
              aiImageProvider: "grok", aiImageKey: "mock-key", aiImageBaseUrl: `http://localhost:${MOCK_PORT}/v1`, aiImageModel: "grok-imagine-image", aiVoiceProvider: "grok", aiVoiceKey_grok: "mock-key" })) await game.settings.set("mta20", k, v);
            adv = await A.adventureFolder("Smoke Test Custom Film");
            await JournalEntry.implementation.create({ name: "Smoke plan custom", folder: adv.id, pages: [{ name: "Plan", type: "text", text: { content: "<p>Smoke Test NPC runs the laundromat drop.</p>" } }] });
            af = await Folder.implementation.create({ name: adv.name, type: "Actor" }); await npc.update({ folder: af.id });
            const film = await F.makeStoryFilm(adv, { form: "trailer" }); journal = film.journal;
            must(film.shots.every(s => s.refs.length <= 3 && s.seconds === 5), `refs/lengths: ${JSON.stringify(film.shots.map(s => [s.refs.length, s.seconds]))}`);
            const txt = await (await fetch(`${film.dir}/shots/01.txt`)).text();
            const prompt = txt.split(/PROMPT \(paste this[^)]*\):\n/)[1]?.split("\n\nATTACH")[0] ?? "";
            must(prompt && prompt.length <= 600 && /Length: 5 s/.test(txt) && /Attach these references \(\d, of the 3 allowed\)/.test(txt), `shot 01: ${txt.slice(0, 400)}`);
            const t2 = await (await fetch(`${film.dir}/shots/02.txt`)).text();
            must(/Audio, to lay over the take in an editor/.test(t2) && /NOTES[\s\S]*Voiceover \(narrator\)/.test(t2), `shot 02: ${t2.slice(t2.indexOf("ATTACH"), t2.indexOf("ATTACH") + 300)}`);
            // At most the maker's shots per clip (here one): a clip per shot, even though 30 s would hold them all.
            const c2 = await fetch(`${film.dir}/clips/02.txt`), c1 = await (await fetch(`${film.dir}/clips/01.txt`)).text();
            must(F.filmProfile().clipShots === 1 && c2.ok && /1 shot[,.]/.test(c1) && [...c1.matchAll(/^Shot \d+ \(/gm)].length === 1, `clip cap: ${c1.slice(0, 300)}`);
            const readme = await (await fetch(`${film.dir}/README.txt`)).text();
            must(/a film kit for Smoke Maker/.test(readme) && /Smoke notes\./.test(readme) && /lay them over the take/.test(readme), `README: ${readme.slice(0, 200)}`);
            return `${film.shots.length} shots for Smoke Maker; prompt ${prompt.length} chars`;
          } finally {
            await win?.close().catch(() => {});
            await npc.update({ folder: npcFolder });
            await journal?.delete(); const ff = game.folders.find(f => f.type === "JournalEntry" && f.name === "Films"); if (ff && !ff.contents.length) await ff.delete();
            await af?.delete(); await adv?.delete({ deleteSubfolders: true, deleteContents: true });
            for (const [k, v] of Object.entries(kept)) await game.settings.set("mta20", k, v);
          }
        });
        await check("AI (mock): a picked voice is one nobody else in the story uses", async () => {
          const V = await import("/systems/mta20/module/apps/npc-voice.mjs");
          const keys = ["aiProvider", "aiApiKey", "aiBaseUrl", "aiModel", "aiVoiceProvider", "aiVoiceKey_grok"];
          const kept = Object.fromEntries(keys.map(k => [k, game.settings.get("mta20", k)]));
          let folder;
          try {
            for (const [k, v] of Object.entries({ aiProvider: "grok", aiApiKey: "mock-key", aiBaseUrl: `http://localhost:${MOCK_PORT}/v1`, aiModel: "grok-4.7", aiVoiceProvider: "grok", aiVoiceKey_grok: "mock-key" })) await game.settings.set("mta20", k, v);
            folder = await Folder.implementation.create({ name: "Smoke Test Voices", type: "Actor" });
            const [a, b] = await Actor.implementation.createDocuments([{ name: "Smoke Voice A", type: "mortal", folder: folder.id }, { name: "Smoke Voice B", type: "mortal", folder: folder.id }]);
            const first = await V.pickProfile(a);
            must(first?.voice, `no voice for A: ${JSON.stringify(first)}`);
            must(V.voicesInUse(b).has(`${first.provider}:${first.voice}`), `A's voice isn't counted for B: ${[...V.voicesInUse(b)]}`);
            const second = await V.pickProfile(b);
            must(second?.voice && second.voice !== first.voice, `B got A's voice: ${first.voice} / ${second?.voice}`);
            return `A ${first.voice}, B ${second.voice}`;
          } finally {
            await folder?.delete({ deleteContents: true });
            for (const [k, v] of Object.entries(kept)) await game.settings.set("mta20", k, v);
          }
        });
        await check("Film place kits start from the scene's mood picture (else its map, as a layout) and all its descriptions", async () => {
          const F = await import("/systems/mta20/module/apps/film.mjs");
          // A scene nobody is viewing, so the mood panel doesn't try to show the test pictures.
          const sc = await Scene.implementation.create({ name: "Smoke Test Place Kit", active: false });
          try {
            await sc.unsetFlag("mta20", "mood");
            const map = F.placePicture(sc);
            must(!map || map.map === true, `without a mood picture: ${JSON.stringify(map)}`);
            await sc.setFlag("mta20", "mood", { src: "icons/svg/house.svg" });
            const mood = F.placePicture(sc);
            must(mood?.src === "icons/svg/house.svg" && mood.map === false, `mood picture not used: ${JSON.stringify(mood)}`);
            await sc.setFlag("mta20", "mood", { src: "smoke/loop.webm" });
            must(F.placePicture(sc)?.src !== "smoke/loop.webm", "a mood video was taken as the picture");
            await sc.setFlag("mta20", "builder", { prompt: "Smoke brief: a rundown laundromat", moodPrompt: "Smoke mood: rows of humming dryers under flickering tubes" });
            await sc.setFlag("mta20", "description", "<p>Smoke description: the coin machine is broken.</p>");
            const rec = F.placeRecord(sc);
            must(/Smoke brief/.test(rec) && /Smoke mood/.test(rec) && /Smoke description/.test(rec) && !/<p>/.test(rec), `record: ${rec}`);
            return "mood picture first; map as layout; brief, mood prompt and description read";
          } finally {
            await sc.delete();
          }
        });
        await check("AI (mock): a voice cue's words are written and voiced; an edit puts it out of date", async () => {
          const Q = await import("/systems/mta20/module/apps/cues.mjs");
          const had = game.folders.map(f => f.id);
          // The paid voice service is stood in for: a silent clip, stored as an existing file.
          const was = { can: Q.makers.can, voice: Q.makers.voice, store: Q.makers.store };
          Q.makers.can = () => true; Q.makers.voice = async () => ({ blob: new Blob([new Uint8Array(64)], { type: "audio/wav" }), ext: "wav" }); Q.makers.store = async () => "sounds/notify.wav";
          const cue = await Q.createCue({ name: "Smoke Test cue voice", system: { kind: "voice", origin: "ai", prompt: "The cabal arrives at the laundromat." } });
          try {
            await cue.sheet.render({ force: true }); await sleep(500);
            must(cue.sheet.element.querySelector("[data-action=words]") && cue.sheet.element.querySelector("[data-action=make]"), "no Write the words / Make it buttons"); await cue.sheet.close();
            const src = await Q.makeCue(cue, { confirm: false });
            must(src === "sounds/notify.wav", `made: ${src}`); must(/dryer/.test(cue.system.text), `words: ${cue.system.text}`);
            const C = await import("/systems/mta20/module/apps/cue-plan.mjs");
            must(C.cueStatus(cue.system) === "ready", `status ${C.cueStatus(cue.system)}`);
            await cue.update({ "system.text": "Noon at the Suds." }); must(C.cueStatus(cue.system) === "stale", "an edit didn't mark it out of date");
            return "words written, voiced, then out of date";
          } finally { Object.assign(Q.makers, was); await cue.delete(); await tidyFolders(had); }
        });
        await check("AI (mock): an item's description and a scene's narration, and its voice cue", async () => {
          const D = await import("/systems/mta20/module/ai/describe.mjs");
          const Q = await import("/systems/mta20/module/apps/cues.mjs");
          const had = game.folders.map(f => f.id);
          await knife.sheet.render({ force: true }); await sleep(500); must(knife.sheet.element.querySelector("[data-action=describe]"), "no Write with AI on the item sheet"); await knife.sheet.close();
          const html = await D.writeItemDescription(knife); must(/<p>.*lighter/.test(html), `description: ${html.slice(0, 80)}`);
          const narr = await D.writeSceneNarration(canvas.scene, { picture: false }); must(/dryers/.test(narr), `narration: ${narr.slice(0, 80)}`);
          const app = canvas.scene.sheet; await app.render({ force: true }); await sleep(1200);
          must(app.element.querySelector(".mta-scene-narration"), "no Narration box in Configure Scene"); await app.close();
          const before = canvas.scene.getFlag("mta20", "narration");
          const cue = await Q.narrationCue(canvas.scene, narr);
          try {
            must(cue?.system.kind === "voice" && cue.system.scene === canvas.scene.id && cue.folder?.name === "Scene narration", "no narration cue in the Scene narration folder");
            return "description, narration, voice cue";
          } finally { await cue?.delete(); await tidyFolders(had); if (before === undefined) await canvas.scene.unsetFlag("mta20", "narration"); }
        });
        /** Player handouts: the mock pictures provider (and a video provider whose clip is stood in for), put back afterwards. */
        const handoutAi = async fn => {
          const keys = ["aiImageProvider", "aiImageKey", "aiImageBaseUrl", "aiImageModel", "aiVideoProvider", "aiVideoKey", "aiAutoHandouts"];
          const kept = Object.fromEntries(keys.map(k => [k, game.settings.get("mta20", k)]));
          const hadFolders = game.folders.map(f => f.id), hadJournals = game.journal.map(j => j.id);
          try {
            for (const [k, v] of Object.entries({ aiImageProvider: "grok", aiImageKey: "mock-key", aiImageBaseUrl: `http://localhost:${MOCK_PORT}/v1`, aiImageModel: "grok-imagine-image", aiVideoProvider: "grok", aiVideoKey: "mock-key" })) await game.settings.set("mta20", k, v);
            return await fn();
          } finally {
            for (const [k, v] of Object.entries(kept)) await game.settings.set("mta20", k, v);
            const newJ = game.journal.filter(j => !hadJournals.includes(j.id) && j.getFlag("mta20", "handout")).map(j => j.id);
            if (newJ.length) await JournalEntry.implementation.deleteDocuments(newJ);
            for (const f of game.folders.filter(f => !hadFolders.includes(f.id) && f.type === "JournalEntry" && f.name === "Handouts" && !f.folder)) await f.delete({ deleteSubfolders: true, deleteContents: true }).catch(() => {});
          }
        };
        await check("AI (mock): a player handout from a description: its words written, its picture painted into the world's folder, a clip made from it", async () => handoutAi(async () => {
          const H = await import("/systems/mta20/module/apps/handouts.mjs");
          const was = H.makers.video;
          let asked = null;
          H.makers.video = async o => { asked = o; return { blob: await (await fetch("toolclips/tools/token-select.webm")).blob(), cost: 0 }; };
          const app = new H.HandoutMaker();
          try {
            await app.render({ force: true }); await sleep(600);
            must(app.element.querySelector("[data-action=paint]") && app.element.querySelector("input[data-field=video]"), "no Make it button or clip box (pictures and video are set up)");
            app.element.querySelector("textarea[data-field=description]").value = "A water-damaged Polaroid of the laundromat at night";
            const video = app.element.querySelector("input[data-field=video]"); video.checked = true;
            app.element.querySelector("[data-action=paint]").click();
            for (let i = 0; i < 100 && (app.busy || !app.media.length) && !app.error; i++) await sleep(150);
            must(!app.error, app.error);
            must(app.inputs.title === "The Polaroid from the Darkroom" && /Every dryer/.test(app.inputs.text), `words: ${app.inputs.title} / ${app.inputs.text}`);
            const dir = `worlds/${game.world.id}/mta20-handouts/`;
            must(app.media.length === 2 && app.media[0].startsWith(dir) && /\.webp$/.test(app.media[0]) && app.media[1].startsWith(dir) && /\.webm$/.test(app.media[1]), `files: ${app.media.join(", ")}`);
            must(asked?.startImage?.data && /Polaroid/.test(asked.prompt), "the clip wasn't made from the picture");
            app.element.querySelector("[data-action=create]").click();
            for (let i = 0; i < 40 && !app.created; i++) await sleep(150);
            const doc = await fromUuid(app.created?.uuid);
            must(doc && H.handoutFlag(doc)?.source === "ai" && /laundromat/i.test(H.handoutFlag(doc).prompt), `flag ${JSON.stringify(H.handoutFlag(doc))}`);
            must(doc.pages.contents.map(p => p.type).join(",") === "image,video,text", `pages ${doc.pages.contents.map(p => p.type)}`);
            return `"${doc.name}": picture, clip, text`;
          } finally { H.makers.video = was; await app.close(); }
        }));
        await check("AI (mock): handouts made automatically (setting on only): an adventure's, painted, in its folder and linked; a built scene's, from its mood picture", async () => handoutAi(async () => {
          const H = await import("/systems/mta20/module/apps/handouts.mjs");
          const J = await import("/systems/mta20/module/apps/journal-generator.mjs");
          const made = [], scenes = [];
          try {
            // Off (the default): a story gets no handouts, a scene none.
            await game.settings.set("mta20", "aiAutoHandouts", false);
            const off = await J.composeJournal({ kind: "story", description: "Smoke Test: a Chantry under siege", picture: false }); made.push(off.folder);
            must(!game.journal.some(j => H.handoutFlag(j)?.adventure === off.folder.id), "handouts were made with the setting off");
            const sc = await Scene.implementation.create({ name: "Smoke Test Handout Scene", active: false, flags: { mta20: { mood: { src: "icons/svg/house.svg" }, builder: { moodPrompt: "Rows of humming dryers" }, narration: "Every dryer is turning." } } }); scenes.push(sc);
            must(await H.handoutForScene(sc) === null, "a scene handout with the setting off");
            // On: the story plans handouts in the same request; each is painted (if it has a picture) into a Handouts folder in the adventure's folder.
            await game.settings.set("mta20", "aiAutoHandouts", true);
            const on = await J.composeJournal({ kind: "story", description: "Smoke Test: a Chantry under siege", picture: false }); made.push(on.folder);
            const hs = game.journal.filter(j => H.handoutFlag(j)?.adventure === on.folder.id);
            must(hs.length === 2, `${hs.length} handouts`);
            must(hs.every(h => h.folder?.name === "Handouts" && h.folder.folder?.id === on.folder.id), "not in the adventure's Handouts folder");
            const flyer = hs.find(h => /Flyer/.test(h.name)), note = hs.find(h => /Note/.test(h.name));
            must(flyer?.pages.contents[0]?.type === "image" && flyer.pages.contents[0].src.startsWith(`worlds/${game.world.id}/mta20-handouts/`), "the flyer wasn't painted");
            must(note?.pages.contents.length === 1 && note.pages.contents[0].type === "text", "the text-only handout");
            must(hs.every(h => h.ownership.default === CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE), "handouts visible before they're shown");
            must(hs.every(h => on.doc.pages.contents[0].text.content.includes(h.uuid)), "the adventure doesn't link its handouts");
            // A built scene: its mood picture, its narration as the text; only one per scene.
            const sh = await H.handoutForScene(sc);
            must(sh?.pages.contents[0]?.src === "icons/svg/house.svg" && /dryer/.test(sh.pages.contents[1]?.text.content) && H.handoutFlag(sh).sceneId === sc.id, "the scene's handout");
            must((await H.handoutForScene(sc))?.id === sh.id, "a second handout for the same scene");
            // A scene with no mood picture: one is painted from its mood prompt.
            const bare = await Scene.implementation.create({ name: "Smoke Test Handout Bare", active: false, flags: { mta20: { builder: { moodPrompt: "A flooded subway platform" } } } }); scenes.push(bare);
            const bh = await H.handoutForScene(bare);
            must(bh?.pages.contents[0]?.src.startsWith(`worlds/${game.world.id}/mta20-handouts/`), "no painted picture for a scene without a mood picture");
            return `adventure: ${hs.map(h => h.name).join(", ")}; scenes: ${sh.name}, ${bh.name}`;
          } finally {
            for (const s of scenes) await s.delete().catch(() => {});
            for (const f of made) await f.delete({ deleteSubfolders: true, deleteContents: true }).catch(() => {});
          }
        }));
      }

      await check("Player handouts by hand (no AI needed): a picture, a clip and text in an entry the players can't see yet; the Handout Maker works detached", async () => {
        const H = await import("/systems/mta20/module/apps/handouts.mjs");
        const hadFolders = game.folders.map(f => f.id);
        const away = app => app.element && app.element.ownerDocument !== document;
        const until = async (f, what) => { for (let i = 0; i < 100; i++) { if (f()) return; await sleep(150); } throw new Error(what); };
        const app = new H.HandoutMaker();
        let doc;
        try {
          await ui.journal.render({ force: true }); await sleep(400);
          must(ui.journal.element.querySelector(".mta-handout-btn"), "no Player handout button in the Journal sidebar");
          await app.render({ force: true }); await sleep(600);
          await app.detachWindow(); await until(() => away(app), "the Handout Maker didn't move to its own window");
          // What the file picker would add: a picture and a clip.
          app.media.push("icons/svg/book.svg", "toolclips/tools/token-select.webm"); await app.render(); await sleep(500);
          must(app.element.querySelectorAll(".mta-handout-item img").length === 1 && app.element.querySelectorAll(".mta-handout-item video").length === 1, "no preview of the picture and clip");
          app.element.querySelector("input[data-field=title]").value = "Smoke Test handout";
          app.element.querySelector("textarea[data-field=text]").value = "Lost: one ledger.\n\nReward.";
          app.element.querySelector("[data-action=create]").click();
          for (let i = 0; i < 40 && !app.created; i++) await sleep(150);
          doc = await fromUuid(app.created?.uuid);
          must(doc?.name === "Smoke Test handout" && doc.folder?.name === "Handouts" && H.handoutFlag(doc)?.source === "hand", "the handout wasn't created in Handouts");
          must(doc.pages.contents.map(p => p.type).join(",") === "image,video,text" && /<p>Reward\.<\/p>/.test(doc.pages.contents[2].text.content), `pages ${doc.pages.contents.map(p => p.type)}`);
          must(doc.ownership.default === CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE, "the players can see it before it's shown");
          must(app.element.querySelector("[data-action=show]"), "no Show to players button");
          await app.attachWindow(); await until(() => app.element?.ownerDocument === document, "the Handout Maker didn't come back");
          let refused = false; try { await H.createHandout({ title: "Smoke Test empty" }); } catch { refused = true; }
          must(refused, "an empty handout was created");
          return "picture, clip and text; hidden until shown; detached and back";
        } finally {
          await app.close(); await doc?.delete();
          for (const f of game.folders.filter(f => !hadFolders.includes(f.id) && f.type === "JournalEntry" && f.name === "Handouts" && !f.contents.length)) await f.delete();
        }
      });

      await check("Chantry construction (no AI needed): members give experience (held until approved; refused, it comes back), the pool builds the place and buys Backgrounds, Undo, players can't approve; the sheet works detached; with the mock AI, Create / describe / draw", async () => {
        const Ch = await import("/systems/mta20/module/apps/chantry.mjs");
        const R = await import("/systems/mta20/module/rules/chantry.mjs");
        const away = app => app.element && app.element.ownerDocument !== document;
        const until = async (f, what) => { for (let i = 0; i < 100; i++) { if (f()) return; await sleep(150); } throw new Error(what); };
        const AI_KEYS = ["aiImageProvider", "aiImageKey", "aiImageBaseUrl", "aiImageModel"];
        const keptAi = Object.fromEntries(AI_KEYS.map(k => [k, game.settings.get("mta20", k)]));
        const rate = game.settings.get("mta20", "chantryXpRate");
        const chPeople = await Actor.implementation.createDocuments([
          { name: "Smoke Test Chantry Ann", type: "mage", system: { experience: { total: 60, spent: 0 } } },
          { name: "Smoke Test Chantry Bo", type: "mage", system: { experience: { total: 9, spent: 0 } } },
          { name: "Smoke Test Chantry Tech", type: "mage", system: { technocratic: true, experience: { total: 30, spent: 0 } } }]);
        // By name: the order Foundry returns them in isn't guaranteed.
        const byName = n => chPeople.find(a => a.name === `Smoke Test Chantry ${n}`);
        const ann = byName("Ann"), bo = byName("Bo"), tech = byName("Tech");
        must(ann && bo && tech && !ann.system.technocratic && !bo.system.technocratic && tech.system.technocratic, `the test characters: ${chPeople.map(a => `${a.name} technocratic=${a.system.technocratic}`).join(", ")}`);
        let item, sheet;
        const T = () => R.totals(item.system.log);
        const ok = async (op, data) => { const r = await Ch.applyChange(item, op, data); must(r?.ok, `${op} refused: ${r?.error}`); return r; };
        const no = async (op, data, re) => { const r = await Ch.applyChange(item, op, data); must(r?.error && (!re || re.test(r.error)), `${op} wasn't refused as expected: ${JSON.stringify(r)}`); return r; };
        try {
          must(rate === 3, `the default rate is ${rate}, not 3 experience per point`);
          item = await Item.implementation.create({ name: "Smoke Test Chantry", type: "chantry" });
          must(item.img === "systems/mta20/assets/icons/chantry.svg", "no Chantry icon");
          for (const a of [ann, bo, tech]) await ok("addMember", { actorId: a.id });
          must(item.system.members.length === 3 && item.system.leader === ann.id, "members or leader not set");
          // A gift waits for approval; the experience leaves at once.
          await ok("give", { actorId: ann.id, points: 10 });
          must(ann.system.experience.spent === 30 && /Given to Smoke Test Chantry: 10 points/.test(ann.system.experience.log), `Ann's experience: ${ann.system.experience.spent}, log ${ann.system.experience.log}`);
          must(T().given === 0 && T().pending === 10, "a pending gift counted");
          await no("give", { actorId: bo.id, points: 4 }, /12 experience/);
          await ok("give", { actorId: bo.id, points: 3 });
          must(bo.system.experience.spent === 9, "Bo's gift didn't take his experience");
          const boEntry = item.system.log.find(e => e.actor === bo.id && e.status === "pending");
          await ok("refuse", { entryId: boEntry.id });
          must(bo.system.experience.spent === 0 && /Returned from/.test(bo.system.experience.log), "refusing didn't give Bo's experience back");
          await no("give", { actorId: tech.id, points: 1 }, /Technocrat/);
          // Approve, build, buy a Background, grant.
          await ok("approve", { entryId: item.system.log.find(e => e.actor === ann.id).id });
          must(T().given === 10 && T().free === 10, "approving didn't fill the pool");
          await ok("build", { points: 10 });
          must(T().tier.key === "squat" && T().free === 0, `the place: ${T().tier.key}`);
          await no("raise", { what: "Library", points: 1 }, /pool has 0/);
          await ok("award", { points: 3, note: "smoke" });
          await ok("raise", { what: "Library", points: 1 });
          must(T().backgrounds.Library === 1 && T().free === 2, "Library wasn't bought from the pool");
          // Undo: a spent gift can't be undone until the building is.
          const annEntry = item.system.log.find(e => e.actor === ann.id && e.kind === "give");
          await no("undo", { entryId: annEntry.id }, /short/);
          await ok("undo", { entryId: item.system.log.find(e => e.kind === "build").id });
          await ok("undo", { entryId: annEntry.id });
          must(ann.system.experience.spent === 0 && T().tier.key === "none", "undo didn't give Ann's experience back");
          // A player can't approve or grant: the query refuses Storyteller changes.
          const q = await CONFIG.queries["mta20.chantry"]({ itemId: item.id, op: "approve", data: {} }, { user: game.user });
          must(q?.error, "the query accepted a Storyteller-only change");
          const player = game.users.find(u => !u.isGM);
          if (player) {
            const r = await Ch.applyChange(item, "give", { actorId: ann.id, points: 1 }, player);
            must(r?.error && ann.system.experience.spent === 0, "a player gave from a character that isn't theirs");
            const r2 = await Ch.applyChange(item, "approve", { entryId: annEntry.id }, player);
            must(r2?.error, "a player approved a gift");
          }
          // Dropped on a character, the Chantry isn't copied there.
          await ann.createEmbeddedDocuments("Item", [item.toObject()]).catch(() => {});
          must(!ann.items.some(i => i.type === "chantry"), "the Chantry was copied onto a character");
          // The sheet, detached: Build from its own window.
          await ok("award", { points: 12 });
          sheet = item.sheet; await sheet.render({ force: true }); await sleep(600);
          must(sheet.element.querySelector(".mta-ch-stats") && sheet.element.querySelectorAll(".mta-ch-loglist li").length === item.system.log.length, "the sheet didn't show the pool and log");
          must(!!sheet.element.querySelector("[data-action=ai]") === (await import("/systems/mta20/module/ai/caps.mjs")).aiCan("text|images"), "the AI button doesn't follow the AI set-up");
          await sheet.detachWindow(); await until(() => away(sheet), "the Chantry sheet didn't move to its own window"); await sleep(400);
          sheet.element.querySelector("[data-field=buildPoints]").value = "10";
          sheet.element.querySelector("[data-action=build]").click();
          await until(() => T().built === 10, "Build didn't work in the detached window");
          await until(() => /Secure Squat/.test(sheet.element.querySelector(".mta-ch-tier")?.textContent ?? ""), "the detached sheet didn't show the new size");
          await sheet.attachWindow(); await until(() => sheet.element?.ownerDocument === document, "the Chantry sheet didn't come back");
          const out = ["pending, refused with refund, approved", "built a Secure Squat", "Library 1", "undo refunds", "detached"];
          if (MOCK) {
            for (const [k, v] of Object.entries({ aiImageProvider: "grok", aiImageKey: "mock-key", aiImageBaseUrl: `http://localhost:${MOCK_PORT}/v1`, aiImageModel: "grok-imagine-image" })) await game.settings.set("mta20", k, v);
            const made = await Ch.makeChantry(item, { write: true, paint: true, guidance: "a lighthouse" });
            must(made && /Lantern House|lamp room/.test(item.system.description) && item.system.form && item.system.location, "the AI didn't write the place");
            must(item.system.art.startsWith(`worlds/${game.world.id}/mta20-chantries/`) && item.img.startsWith(`worlds/${game.world.id}/mta20-chantries/`), `the AI didn't paint it: ${item.system.art}`);
            out.push("AI wrote and painted it");
          }
          return out.join("; ");
        } finally {
          for (const [k, v] of Object.entries(keptAi)) await game.settings.set("mta20", k, v);
          await sheet?.close().catch(() => {});
          await item?.delete().catch(() => {});
          await Actor.implementation.deleteDocuments(chPeople.map(a => a.id)).catch(() => {});
        }
      });

      // The chantry generator: a cabal, its base and its opponents at once (rules/chantry-gen.mjs, apps/chantry-generator.mjs).
      const CGx = {
        remove: async res => {
          if (!res) return;
          if (res.actorIds?.length) await Actor.implementation.deleteDocuments(res.actorIds.filter(id => game.actors.get(id))).catch(() => {});
          if (res.chantryId && game.items.get(res.chantryId)) await game.items.get(res.chantryId).delete().catch(() => {});
          if (res.journalId && game.journal.get(res.journalId)) await game.journal.get(res.journalId).delete().catch(() => {});
          if (res.folderIds?.length) await Folder.implementation.deleteDocuments(res.folderIds.filter(id => game.folders.get(id))).catch(() => {});
        },
        legal: (R, item) => { const log = []; for (const e of item.system.log) { const r = R.refusal(log, e.kind, { points: e.points, what: e.what, gm: true }); must(!r, `log entry refused: ${e.kind} ${e.what} ${r?.key}`); log.push(e); } return R.totals(item.system.log); }
      };
      await check("Chantry generator at the Basic tier (no AI controls): from Create Actor, 3 members, a Secure Squat with a Library, a Node and wards, 2 opponents; everything in a folder named after it; the Chantry's log legal by the Chantry rules (M20 pp. 301-309)", async () => {
        const R = await import("/systems/mta20/module/rules/chantry.mjs");
        const CGM = await import("/systems/mta20/module/apps/chantry-generator.mjs");
        const tier0 = game.settings.get("mta20", "featureTier");
        let res = null, g = null;
        try {
          await game.settings.set("mta20", "featureTier", "basic"); await sleep(300);
          // Create Actor: the Storyteller's "Chantry (cabal and base)" offers only the chantry generator, which opens it.
          const p = Actor.implementation.createDialog(); let d = null;
          for (let i = 0; i < 60 && !d; i++) { d = [...foundry.applications.instances.values()].find(a => a.element?.classList?.contains("mta-create-chooser-dialog")); if (!d) await sleep(100); }
          must(d, "Create Actor didn't ask how");
          const sel = d.element.querySelector("select[name=type]"); sel.value = "chantry-cabal"; sel.dispatchEvent(new Event("change"));
          const shown = [...d.element.querySelectorAll("footer button[data-action]")].filter(b => !b.hidden).map(b => b.dataset.action).join(",");
          must(shown === "chantry", `buttons for a chantry: ${shown}`);
          d.element.querySelector('button[data-action="chantry"]').click(); await p;
          for (let i = 0; i < 60 && !g; i++) { g = [...foundry.applications.instances.values()].find(a => a instanceof CGM.ChantryGenerator); if (!g) await sleep(100); }
          must(g, "the chantry generator didn't open"); await sleep(500);
          const aiShown = [...g.element.querySelectorAll(".mta-ai")].filter(e => e.offsetParent !== null).length;
          must(!aiShown, `AI controls at the Basic tier: ${aiShown}`);
          must(!g.element.querySelector("[data-field=concept]"), "the concept box shows at the Basic tier");
          Object.assign(g.inputs, { name: "Smoke Test Cabal Squat", members: 3, mix: "mixed", base: "squat", features: { library: 2, node: 1, wards: 1 }, enemies: ["technocracy", "nephandi", ""], map: false });
          await g.render(); await sleep(300);
          g.element.querySelector('button[data-action="generate"]').click();
          for (let i = 0; i < 200 && !g.result && !g.error; i++) await sleep(150);
          must(!g.error, g.error); res = g.result; must(res, "nothing was made");
          // The folder: members and opponents, the Chantry, the Storyteller's notes.
          const fA = game.folders.find(f => f.type === "Actor" && f.name === res.name), fI = game.folders.find(f => f.type === "Item" && f.name === res.name), fJ = game.folders.find(f => f.type === "JournalEntry" && f.name === res.name);
          must(fA && fI && fJ, "a folder named after the chantry for actors, items and the journal");
          must(fA.contents.length === 5, `actors in the folder: ${fA.contents.length}`);
          const noEss = fA.contents.filter(x => x.type === "mage" && !["Dynamic", "Pattern", "Primordial", "Questing"].includes(x.system.identity.essence));
          must(!noEss.length, `mages without an Essence: ${noEss.map(x => x.name)}`);
          const badRotes = fA.contents.filter(x => x.type === "mage").filter(x => { const r = x.items.filter(i => i.type === "rote"); return r.length < 2 || r.length > 3 || r.some(i => Object.entries(i.system.spheres).some(([k, v]) => v > (x.system.spheres[k]?.value ?? 0))); });
          must(!badRotes.length, `mages without 2-3 castable rotes: ${badRotes.map(x => `${x.name} (${x.items.filter(i => i.type === "rote").map(i => i.name)})`)}`);
          const item = game.items.get(res.chantryId); must(item?.folder?.id === fI.id && item.type === "chantry", "the Chantry in its folder");
          const journal = game.journal.get(res.journalId); must(journal?.folder?.id === fJ.id && journal.pages.size === 3, `the journal: ${journal?.pages.size} pages`);
          must((journal.ownership.default ?? 0) === CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE, "the journal is the Storyteller's only");
          must(item.system.members.length === 3, `members: ${item.system.members.length}`);
          must(/discretion \(M20 p\. 301\)|discretion, as a tight circle/.test(journal.pages.contents[0].text.content), "the Overview says pooling is at the Storyteller's discretion (p. 301)");
          // The rules: every log entry accepted in order; the size, the Backgrounds, nothing owed.
          const T = CGx.legal(R, item);
          must(T.tier.key === "squat" && T.free >= 0, `size ${T.tier.key}, free ${T.free}`);
          must(T.backgrounds.Library === 2 && T.backgrounds.Node === 1, `Backgrounds: ${JSON.stringify(T.backgrounds)}`);
          const awards = item.system.log.filter(e => e.kind === "award");
          must(awards.some(e => /story-only/.test(e.note)), "the story-only Node comes from a Storyteller award");
          // The members' own Chantry dots are what they put in.
          const dots = item.system.members.map(id => game.actors.get(id).items.find(i => i.type === "background" && /^Chantry/.test(i.name))?.system.value ?? 0);
          const fromMembers = awards.filter(e => e.actor).reduce((a, e) => a + e.points, 0);
          must(dots.reduce((a, b) => a + b, 0) === fromMembers && fromMembers > 0, `members' dots ${dots} vs their awards ${fromMembers}`);
          must(fA.contents.some(a => a.system.technocratic) && fA.contents.some(a => /Nephandi/.test(a.system.identity?.affiliation ?? "")), "a Convention agent and a Nephandi among the opponents");
          return `${res.name}: ${T.tier.key}, pool ${T.given} (members ${fromMembers}), ${JSON.stringify(T.backgrounds)}`;
        } finally { await CGx.remove(res); await g?.close().catch(() => {}); await game.settings.set("mta20", "featureTier", tier0); }
      });
      await check("Chantry generator in a Victorian world: the era's factions (Traditions and Crafts for members, an Order of Reason Convention against them); Technocrats get a Construct and no Chantry item (p. 301)", async () => {
        const C = await import("/systems/mta20/module/rules/creation.mjs");
        const Bk = await import("/systems/mta20/module/rules/books.mjs");
        const CGM = await import("/systems/mta20/module/apps/chantry-generator.mjs");
        const era0 = game.settings.get("mta20", "era"), out = [];
        let a = null, b = null;
        try {
          Bk.BOOKS.override = new Set(["M20 Victorian Age"]);
          await game.settings.set("mta20", "era", "victorian"); await sleep(300);
          a = await CGM.generateChantry({ name: "Smoke Test Cabal Victorian", members: 2, mix: "mixed", base: "none", features: {}, enemies: ["technocracy"] }, { ai: false });
          const mem = a.actorIds.map(id => game.actors.get(id));
          const enemy = mem.find(x => x.system.technocratic);
          must(enemy && C.VICTORIAN_CONVENTIONS.includes(enemy.system.identity.affiliation), `the opponent's Convention: ${enemy?.system.identity.affiliation}`);
          must(mem.filter(x => !x.system.technocratic).every(x => x.system.identity.affiliation in C.VICTORIAN_AFFINITY), `members: ${mem.map(x => x.system.identity.affiliation)}`);
          must(!a.chantryId, "no base: no Chantry item"); out.push(`Victorian: ${enemy.system.identity.affiliation}`);
        } finally { Bk.BOOKS.override = null; await game.settings.set("mta20", "era", era0); await CGx.remove(a); }
        try {
          b = await CGM.generateChantry({ name: "Smoke Test Cabal Construct", members: 2, mix: "technocrats", base: "construct", features: { library: 3 }, enemies: [] }, { ai: false });
          const mem = b.actorIds.map(id => game.actors.get(id));
          must(!b.chantryId && !game.items.some(i => i.type === "chantry" && i.name === b.name), "Technocrats got a Chantry item");
          must(mem.every(x => x.system.technocratic), "the members aren't Technocrats");
          must(mem.every(x => x.items.some(i => i.type === "background" && /^Chantry/.test(i.name) && i.system.value > 0)), "each Technocrat has Chantry/Construct dots");
          must(/Construct/.test(game.journal.get(b.journalId).pages.contents[0].text.content), "the notes describe the Construct");
          out.push("Technocrats: a Construct, no Chantry");
        } finally { await CGx.remove(b); }
        return out.join("; ");
      });
      // Painting over a floor plan (Scene Builder with Walls or Zones ticked): plan, layout, image to image, drift check.
      const PLx = {
        keys: ["aiImageProvider", "aiImageKey", "aiImageBaseUrl", "aiImageModel"],
        withPictures: async fn => {
          const was = Object.fromEntries(PLx.keys.map(k => [k, game.settings.get("mta20", k)]));
          for (const [k, v] of Object.entries({ aiImageProvider: "grok", aiImageKey: "mock-key", aiImageBaseUrl: `http://localhost:${MOCK_PORT}/v1`, aiImageModel: "grok-imagine-image" })) await game.settings.set("mta20", k, v);
          try { return await fn(); } finally { for (const k of PLx.keys) await game.settings.set("mta20", k, was[k]); }
        },
        build: async ({ name, description, walls = true, zones = true }) => {
          const SB = await import("/systems/mta20/module/apps/scene-builder.mjs");
          const sb = new SB.SceneBuilder({ sceneName: name }); Object.assign(sb, { walls, zones, mood: false, count: 1 }); await sb.render(true); await sleep(600);
          sb.element.querySelector("[data-field=description]").value = description;
          sb.element.querySelector('button[data-action="generate"]').click();
          for (let i = 0; i < 200 && !sb.results.length && !sb.error; i++) await sleep(150);
          if (sb.error || !sb.results.length) { await sb.close(); throw new Error(sb.error || "nothing painted"); }
          const painted = sb.results.at(-1);
          if (!walls && !zones) return { sb, painted, scene: null };
          await sleep(300); sb.element.querySelector(`[data-result="${painted.index}"] button[data-action="build"]`).click();
          for (let i = 0; i < 200 && !sb.built && !sb.error; i++) await sleep(150);
          if (sb.error || !sb.built) { await sb.close(); throw new Error(sb.error || "nothing built"); }
          return { sb, painted, scene: game.scenes.get(sb.built.sceneId) };
        }
      };
      if (window.MOCK) await check("AI (mock): Scene Builder with Walls and Zones ticked paints over a floor plan: the plan repaired, the layout sent image to image, the drift check passes for a faithful painting; no wall gaps, door, lock, secret-door and window types, lights and zones from the plan, each zone inside its room's walls; Rezone and Redo walls rebuild from the plan", async () => {
        const SB = await import("/systems/mta20/module/apps/scene-builder.mjs");
        const FPL = await import("/systems/mta20/module/apps/floor-plan.mjs");
        const F = await import("/systems/mta20/module/rules/floorplan.mjs");
        let run = null;
        return PLx.withPictures(async () => {
          try {
            run = await PLx.build({ name: "Smoke Test Plan House", description: "a small house with a hidden vault" });
            const { sb, painted, scene } = run;
            must(painted.plan && /^data:image\/webp/.test(painted.src), "the layout wasn't painted over (no plan, or the reference didn't go to the picture model)");
            const plan = FPL.storedPlan(scene); must(plan && scene.getFlag("mta20", "builder")?.fromPlan, "the scene wasn't built from the plan");
            const fixes = plan.fixes.map(f => f.key);
            must(fixes.includes("Overlap") && fixes.includes("Unreachable") && fixes.includes("DoorMoved"), `repairs: ${fixes}`);
            const drift = scene.getFlag("mta20", "builder").drift;
            must(drift != null && drift >= F.DRIFT_WARN && !sb.built.drifted, `the drift check on a faithful painting: ${drift}`);
            const { sceneX, sceneY } = scene.getDimensions(), g = scene.grid.size;
            const edges = w => F.edgesOfSegment((w.c[0] - sceneX) / g - FPL.PAD, (w.c[1] - sceneY) / g - FPL.PAD, (w.c[2] - sceneX) / g - FPL.PAD, (w.c[3] - sceneY) / g - FPL.PAD);
            const blocked = new Set(scene.walls.contents.flatMap(edges));
            must(F.leaks(plan, blocked).length === 0, `rooms leak: ${F.leaks(plan, blocked)}`);
            must(scene.walls.contents.every(w => w.getFlag("mta20", "generated")), "walls not marked generated");
            const doors = scene.walls.filter(w => w.door), windows = scene.walls.filter(w => w.getFlag("mta20", "window"));
            must(doors.length === plan.doors.length && windows.length === plan.windows.length && doors.every(d => d.doorSound), "doors or windows don't match the plan");
            if (plan.doors.some(d => d.kind === "locked")) must(doors.some(d => d.ds === CONST.WALL_DOOR_STATES.LOCKED), "no locked door");
            if (plan.doors.some(d => d.kind === "secret")) must(doors.some(d => d.door === CONST.WALL_DOOR_TYPES.SECRET), "no secret door");
            must(windows.every(w => w.move === CONST.WALL_MOVEMENT_TYPES.NORMAL && w.sight === CONST.EDGE_SENSE_TYPES.NONE && w.light === CONST.EDGE_SENSE_TYPES.NONE), "a window blocks sight or light, or lets people through");
            const kinds = scene.lights.map(l => l.getFlag("mta20", "kind"));
            must(kinds.filter(k => k !== "daylight").length === plan.lights.length && kinds.filter(k => k === "daylight").length === plan.windows.length, `lights: ${kinds}`);
            must(Math.abs(scene.environment.darknessLevel - F.DAYLIGHT[plan.time].darkness) < 0.01, "darkness doesn't follow the time of day");
            const adj = F.adjacency(plan), zones = scene.regions.filter(r => r.getFlag("mta20", "zone"));
            must(zones.length === plan.rooms.length && plan.rooms.every((r, i) => { const z = zones.find(x => x.name === r.name); return z && [...z.getFlag("mta20", "zone").adjacent].sort().join() === [...adj[i]].sort().join(); }), "zones don't match the rooms");
            const zoneCells = z => new Set(z.shapes.flatMap(sh => { const out = []; for (let y = 0; y < sh.height / g; y++) for (let x = 0; x < sh.width / g; x++) out.push(`${(sh.x - sceneX) / g - FPL.PAD + x},${(sh.y - sceneY) / g - FPL.PAD + y}`); return out; }));
            for (const z of zones) { const cells = zoneCells(z), got = F.floodFrom([...cells][0].split(",").map(Number), blocked, plan.cols, plan.rows); must(got.size === cells.size && [...got].every(c => cells.has(c)), `zone ${z.name} doesn't match its walls`); }
            const rz = await SB.zonesFromWalls(scene); must(rz.mode === "plan", `rezone: ${rz.mode}`);
            const n = scene.walls.size, rw = await SB.redoWalls(scene); must(rw.mode === "plan" && scene.walls.size === n, `redo walls: ${rw.mode}`);
            return `${plan.rooms.length} rooms, ${doors.length} doors, ${windows.length} windows; walls kept ${Math.round(drift * 100)}%; repaired: ${fixes.join(", ")}`;
          } finally { await run?.sb?.close().catch(() => {}); await run?.scene?.delete().catch(() => {}); }
        });
      });
      if (window.MOCK) await check("AI (mock): painting over a floor plan: a painting that drifts from the plan warns the Storyteller (the walls still follow the plan); outdoors the zones cover the map with only the listed fence; with neither Walls nor Zones ticked, the map is painted as before (no plan)", async () => {
        const FPL = await import("/systems/mta20/module/apps/floor-plan.mjs");
        const F = await import("/systems/mta20/module/rules/floorplan.mjs");
        const runs = [], out = [];
        return PLx.withPictures(async () => {
          try {
            const warned = [], orig = ui.notifications.warn.bind(ui.notifications);
            ui.notifications.warn = (m, o) => { warned.push(String(m)); return orig(m, o); };
            let d; try { d = await PLx.build({ name: "Smoke Test Plan Drift", description: "a small house, drift test" }); } finally { ui.notifications.warn = orig; }
            runs.push(d);
            must(d.sb.built.drifted && warned.some(m => /planned walls/.test(m)), `no drift warning (kept ${d.sb.built.drift}%)`);
            must(d.scene.walls.size > 0 && F.leaks(FPL.storedPlan(d.scene), new Set(d.scene.walls.contents.flatMap(w => { const { sceneX, sceneY } = d.scene.getDimensions(), g = d.scene.grid.size; return F.edgesOfSegment((w.c[0] - sceneX) / g - FPL.PAD, (w.c[1] - sceneY) / g - FPL.PAD, (w.c[2] - sceneX) / g - FPL.PAD, (w.c[3] - sceneY) / g - FPL.PAD); }))).length === 0, "a drifted painting's walls don't follow the plan");
            out.push(`drift warned at ${d.sb.built.drift}%`);
            // The overlay: on a painting with no walls at all, every planned wall line still shows wall pixels; the map is
            // cropped to the plan's area plus the pad; a light picture gets near-black walls.
            const dp = FPL.storedPlan(d.scene);
            const img = await new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.src = d.painted.src; });
            const cv = Object.assign(document.createElement("canvas"), { width: img.naturalWidth, height: img.naturalHeight }), cg = cv.getContext("2d"); cg.drawImage(img, 0, 0);
            const cell = img.naturalWidth / (dp.cols + 2 * FPL.PAD);
            must(Math.abs(img.naturalHeight - cell * (dp.rows + 2 * FPL.PAD)) <= 2, `the map isn't cropped to the plan: ${img.naturalWidth}×${img.naturalHeight} for ${dp.cols}×${dp.rows}`);
            const xy = dp.rooms.flatMap(r => [...r.cells].map(c => c.split(",").map(Number)));
            must(Math.min(...xy.map(q => q[0])) === 0 && Math.min(...xy.map(q => q[1])) === 0 && Math.max(...xy.map(q => q[0])) === dp.cols - 1, "the plan wasn't trimmed to its rooms");
            let off = 0, n = 0;
            for (const sg of F.planSegments(dp).filter(x => x.kind === "wall")) for (const f of [0.2, 0.5, 0.8]) {
              const x = Math.round((sg.c[0] + (sg.c[2] - sg.c[0]) * f + FPL.PAD) * cell), y = Math.round((sg.c[1] + (sg.c[3] - sg.c[1]) * f + FPL.PAD) * cell);
              const px = cg.getImageData(Math.min(x, cv.width - 1), Math.min(y, cv.height - 1), 1, 1).data; n++; if ((px[0] * 299 + px[1] * 587 + px[2] * 114) / 1000 > 70) off++;
            }
            must(n > 10 && off === 0, `${off} of ${n} wall points have no wall drawn`);
            const light = Object.assign(document.createElement("canvas"), { width: 400, height: 300 }); const lg = light.getContext("2d"); lg.fillStyle = "#e8e2d4"; lg.fillRect(0, 0, 400, 300);
            const lo = await FPL.overlayPlan(dp, light.toDataURL("image/png"));
            must(lo.tone.join() === F.WALL_FALLBACK.join(), `a light picture's wall tone: ${lo.tone}`);
            out.push(`overlay: ${n} wall points drawn, cropped to ${dp.cols}×${dp.rows}+pad, light picture → near-black`);
            const p = await PLx.build({ name: "Smoke Test Plan Park", description: "a small city park at night", walls: true, zones: true }); runs.push(p);
            const plan = FPL.storedPlan(p.scene);
            must(plan.kind === "exterior" && F.covers(plan) && plan.fixes.some(f => f.key === "Filled") && plan.fixes.some(f => f.key === "Opening"), "the park's zones don't cover it, or weren't repaired");
            must(p.scene.walls.size > 0 && p.scene.walls.every(w => !w.door && !w.getFlag("mta20", "window")), "outdoors: only the fence");
            const zones = p.scene.regions.filter(r => r.getFlag("mta20", "zone")), adj = F.adjacency(plan);
            must(zones.length === 3 && plan.rooms.every((r, i) => { const z = zones.find(x => x.name === r.name); return z && [...z.getFlag("mta20", "zone").adjacent].sort().join() === [...adj[i]].sort().join(); }), "park zone adjacency doesn't match the plan");
            must(zones.find(z => z.name === "Pond")?.getFlag("mta20", "zone").notes === "deep water", "cover and terrain notes missing");
            out.push(`park: ${zones.length} zones, ${p.scene.walls.size} fence wall(s)`);
            const plain = await PLx.build({ name: "Smoke Test Plan None", description: "a quiet library", walls: false, zones: false }); runs.push(plain);
            must(!plain.painted.plan, "a plan was made with neither box ticked");
            out.push("no boxes: painted as before");
            return out.join("; ");
          } finally { for (const r of runs) { await r?.sb?.close().catch(() => {}); await r?.scene?.delete().catch(() => {}); } }
        });
      });
      // Run with the AI Game Master (apps/run-adventure.mjs): any Journal folder becomes the adventure in progress, with its own story bible.
      const RAx = {
        folderWith: async (name, journals, opts = {}) => {
          const f = await Folder.implementation.create({ name, type: "JournalEntry" });
          for (const [jn, text, flags] of journals) await JournalEntry.implementation.create({ name: jn, folder: f.id, flags: flags ?? {}, pages: [{ name: jn, type: "text", text: { content: `<p>${text}</p>` } }] });
          return f;
        },
        menuEntry: () => { const opts = []; Hooks.callAll("getFolderContextOptions", ui.journal, opts); return opts.find(o => o.label === game.i18n.localize("MTA20.RunAdventure.Menu")); },
        header: f => { const li = document.createElement("li"); li.className = "directory-item"; li.dataset.uuid = f.uuid; const h = document.createElement("header"); li.append(h); return h; },
        remove: async folders => { for (const f of folders.filter(Boolean)) { const ids = game.journal.filter(j => j.folder?.id === f.id).map(j => j.id); if (ids.length) await JournalEntry.implementation.deleteDocuments(ids); if (game.folders.get(f.id)) await f.delete(); } }
      };
      await check("Run with the AI Game Master: its Journal folder menu entry is absent at the Basic tier", async () => {
        const tier0 = game.settings.get("mta20", "featureTier"); let f = null;
        try {
          f = await RAx.folderWith("Smoke Test Run Basic", [["Smoke Run Notes", "Some notes."]]);
          await game.settings.set("mta20", "featureTier", "basic"); await sleep(300);
          const e = RAx.menuEntry();
          must(e && !e.visible(RAx.header(f)), "the entry shows at the Basic tier");
          return "absent at Basic";
        } finally { await game.settings.set("mta20", "featureTier", tier0); await RAx.remove([f]); }
      });
      if (window.MOCK) await check("AI (mock): Run with the AI Game Master: a folder of two journals gets the adventure flag and a drafted story bible (six pages, NPCs linked to actors, the Storyteller's only), the AI Storyteller window continues it; an existing bible costs no AI call; two adventures keep their own bibles; the import offer", async () => {
        const R = await import("/systems/mta20/module/apps/run-adventure.mjs");
        const St = await import("/systems/mta20/module/apps/cogm-tools/story.mjs");
        const made = []; let actor = null, msgs = [], calls = 0;
        const hook = Hooks.on("mta20AiUsage", () => calls++);
        const restore = game.folders.filter(f => f.type === "JournalEntry" && f.getFlag("mta20", "adventure")).map(f => [f, foundry.utils.deepClone(f.getFlag("mta20", "adventure"))]);
        try {
          actor = await Actor.implementation.create({ name: "Harbour Master Vell", type: "mortal" });
          const a = await RAx.folderWith("Smoke Test Run Lighthouse", [["Smoke Run Chapter One", "The keeper is missing."], ["Smoke Run Chapter Two", "The light still turns."]]); made.push(a);
          must(RAx.menuEntry()?.visible(RAx.header(a)), "the menu entry doesn't show with the AI ready");
          const r = await R.runWithAiGm(a, { confirm: false });
          must(r?.drafted && calls >= 1, `drafted ${r?.drafted}, AI calls ${calls}`);
          must(a.getFlag("mta20", "adventure")?.status === "running" && St.currentAdventure()?.id === a.id, "the folder isn't the adventure in progress");
          const b1 = r.bible;
          must(b1.getFlag("mta20", "bibleFor") === a.id && b1.folder?.id === a.id, "the bible doesn't name its adventure");
          must(St.BIBLE.every(n => b1.pages.find(p => p.name === n)), `pages: ${b1.pages.map(p => p.name)}`);
          must(/never left the tower/.test(b1.pages.find(p => p.name === "Secrets").text.content), "the drafted secrets");
          must(b1.pages.find(p => p.name === "NPCs and agendas").text.content.includes(`@UUID[Actor.${actor.id}]`), "the NPC isn't linked to its actor");
          must((b1.ownership.default ?? 0) === CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE, "the bible isn't the Storyteller's only");
          await b1.sheet.render(true); await sleep(500); must(b1.sheet.rendered, "the Storyteller can't open the bible"); await b1.sheet.close();
          must(St.bibleJournal()?.id === b1.id, "the Game master doesn't use this adventure's bible");
          const S = await game.mta20.aiStoryteller(); await sleep(800);
          const txt = (S?.element ?? document.getElementById("mta20-ai-session"))?.textContent ?? "";
          must(txt.includes("Smoke Test Run Lighthouse"), "the AI Storyteller window doesn't continue the adventure");
          await (S ?? foundry.applications.instances.get("mta20-ai-session"))?.close();
          // A second adventure that ships its own bible: kept, no AI call, and it becomes the current one.
          const bf = await RAx.folderWith("Smoke Test Run Shipped", [["Smoke Run Shipped Notes", "Notes."], ["Smoke Run Shipped Bible", "Premise.", { mta20: { storyBible: true } }]]); made.push(bf);
          const before = calls;
          const r2 = await R.runWithAiGm(bf, { confirm: false });
          must(r2 && !r2.drafted && calls === before, `an existing bible made ${calls - before} AI calls`);
          must(r2.bible.getFlag("mta20", "bibleFor") === bf.id && St.currentAdventure()?.id === bf.id && St.bibleJournal()?.id === r2.bible.id, "the shipped bible isn't the current one");
          // Switching back: each keeps its own.
          await sleep(5); await R.runWithAiGm(a, { confirm: false });
          must(calls === before && St.bibleJournal()?.id === b1.id && St.bibleFor(bf)?.id === r2.bible.id, "the two adventures' bibles got mixed");
          // The offer after a module's Adventure import.
          const m0 = game.messages.size;
          Hooks.callAll("importAdventure", { name: "Smoke Test Module Adventure" }, {}, { Folder: [bf] }); await sleep(800);
          msgs = game.messages.contents.slice(m0).filter(m => m.getFlag("mta20", "runAdventure"));
          must(msgs.length === 1 && msgs[0].content.includes(`data-run-adventure="${bf.id}"`) && msgs[0].whisper.length, "no offer in chat to the Storyteller");
          // The offer's button text fits inside its button: one folder (the short label) and two (each folder named), in
          // the chat log and at a narrow width.
          Hooks.callAll("importAdventure", { name: "Smoke Test Module Adventure" }, {}, { Folder: [a, bf] }); await sleep(800);
          msgs = game.messages.contents.slice(m0).filter(m => m.getFlag("mta20", "runAdventure"));
          must(msgs.length === 2, "the second offer isn't in chat");
          const fits = () => msgs.flatMap(m => [...(document.querySelector(`#chat [data-message-id="${m.id}"], .chat-log [data-message-id="${m.id}"]`)?.querySelectorAll("[data-run-adventure]") ?? [])])
            .map(b => ({ text: b.textContent.trim(), ok: b.scrollHeight <= b.clientHeight + 1 && b.scrollWidth <= b.clientWidth + 1 }));
          ui.chat?.activate?.(); ui.sidebar?.expand?.(); await sleep(600);
          const one = fits();
          must(one.length === 3 && one.every(x => x.ok), `offer text spills out of its button: ${JSON.stringify(one)}`);
          must(one.some(x => x.text === game.i18n.localize("MTA20.RunAdventure.Menu")), "one folder: the button doesn't just say Run with the AI Game Master");
          must(one.some(x => x.text.includes("Smoke Test Run Lighthouse")), "two folders: the buttons don't name their folders");
          const log = document.querySelector("#chat .chat-log, .chat-log"), w0 = log?.style.width ?? "";
          if (log) { log.style.width = "200px"; await sleep(300); const narrow = fits(); log.style.width = w0; must(narrow.every(x => x.ok), `at a narrow chat width the offer text spills: ${JSON.stringify(narrow)}`); }
          return `drafted ${b1.name}; shipped bible kept with no AI call; switching keeps each bible`;
        } finally {
          Hooks.off("mta20AiUsage", hook);
          if (msgs.length) await ChatMessage.implementation.deleteDocuments(msgs.map(m => m.id)).catch(() => {});
          await RAx.remove(made); if (actor) await actor.delete().catch(() => {});
          for (const [f, flag] of restore) if (game.folders.get(f.id)) await f.setFlag("mta20", "adventure", flag);
        }
      });
      if (window.MOCK) await check("AI (mock): the chat offer's button, clicked, runs a folder with a shipped bible: busy then done (kept after a re-render), the adventure flagged, the AI Storyteller window open on it, a confirmation line with the bible's link; a deleted folder says so", async () => {
        const made = [], msgs = [];
        const restore = game.folders.filter(f => f.type === "JournalEntry" && f.getFlag("mta20", "adventure")).map(f => [f, foundry.utils.deepClone(f.getFlag("mta20", "adventure"))]);
        try {
          const f = await RAx.folderWith("Smoke Test Run Offer Click", [["Smoke Offer Notes", "Notes."], ["Smoke Offer Bible", "Premise.", { mta20: { storyBible: true } }]]); made.push(f);
          const m0 = game.messages.size;
          Hooks.callAll("importAdventure", { name: "Smoke Test Offer Module" }, {}, { Folder: [f] }); await sleep(800);
          const offer = game.messages.contents.slice(m0).find(m => m.getFlag("mta20", "runAdventure")); must(offer, "no offer"); msgs.push(offer);
          ui.chat?.activate?.(); await sleep(500);
          const btnOf = () => document.querySelector(`#chat [data-message-id="${offer.id}"] [data-run-adventure], .chat-log [data-message-id="${offer.id}"] [data-run-adventure]`);
          btnOf().click();
          // Another adventure in progress: say yes to switching.
          for (let i = 0; i < 30; i++) { const d = [...foundry.applications.instances.values()].find(a => a.rendered && a.title === game.i18n.localize("MTA20.RunAdventure.Switch.Title")); if (d) { d.element.querySelector('button[data-action="yes"]')?.click(); break; } await sleep(100); }
          let session = null;
          for (let i = 0; i < 60 && !(session = foundry.applications.instances.get("mta20-ai-session"))?.rendered; i++) await sleep(150);
          must(session?.rendered && session.element.textContent.includes(f.name), "the AI Storyteller window didn't open on the adventure");
          must(f.getFlag("mta20", "adventure")?.status === "running" && f.getFlag("mta20", "adventure")?.activeAt, "the folder isn't the adventure in progress");
          const confirm = game.messages.contents.slice(m0).find(m => m.getFlag("mta20", "runConfirm") === f.id); must(confirm, "no confirmation line in chat"); msgs.push(confirm);
          must(/@UUID\[JournalEntry\./.test(confirm.content) || confirm.content.includes("content-link"), "the confirmation has no link to the bible");
          await sleep(500);
          must(btnOf()?.disabled && (offer.getFlag("mta20", "runAdventureDone") ?? []).includes(f.id), "the button doesn't show it's done");
          await ui.chat.render(true); await sleep(700);
          must(btnOf()?.disabled, "after a re-render the button isn't shown as done");
          await session.close();
          // A deleted folder: the button says so.
          const warned = [], orig = ui.notifications.warn.bind(ui.notifications); ui.notifications.warn = (m, o) => { warned.push(String(m)); return orig(m, o); };
          try {
            await offer.unsetFlag("mta20", "runAdventureDone"); await RAx.remove([f]); await sleep(600);
            btnOf()?.click(); await sleep(400);
          } finally { ui.notifications.warn = orig; }
          must(warned.some(m => /gone/.test(m)), `a deleted folder isn't reported: ${warned}`);
          return "busy → done, flagged, AI Storyteller open, confirmation with the bible link; gone folder reported";
        } finally {
          await ChatMessage.implementation.deleteDocuments(msgs.map(m => m.id).filter(id => game.messages.get(id))).catch(() => {});
          await RAx.remove(made);
          for (const [fo, flag] of restore) if (game.folders.get(fo.id)) await fo.setFlag("mta20", "adventure", flag);
          await foundry.applications.instances.get("mta20-ai-session")?.close();
        }
      });
      // First steps and the AI Storyteller with an adventure's pregenerated characters (apps/pregens.mjs, help.mjs, ai-session.mjs).
      const PGx = {
        make: async (tag, flagged = false) => {
          const folder = await Folder.implementation.create({ name: `Pregenerated Cabal ${tag}`, type: "Actor" });
          const actors = await Actor.implementation.createDocuments(["Hermit", "Luna", "Chariot"].map(n => ({ name: `Smoke Pregen ${n} ${tag}`, type: "mage", folder: folder.id,
            prototypeToken: { actorLink: true, disposition: 1 }, ...(flagged ? { flags: { mta20: { pregen: true } } } : {}) })));
          return { folder, actors };
        },
        clean: async ({ folder, actors } = {}) => { if (actors?.length) await Actor.implementation.deleteDocuments(actors.map(a => a.id).filter(id => game.actors.get(id))).catch(() => {}); if (folder && game.folders.get(folder.id)) await folder.delete().catch(() => {}); },
        dialog: async (cls, title) => { for (let i = 0; i < 60; i++) { const d = [...foundry.applications.instances.values()].find(a => a.rendered && (cls ? a.element?.classList.contains(cls) : a.title === title)); if (d) return d; await sleep(100); } return null; }
      };
      await check("First steps: \"Player characters: make them, or use an adventure's pregens\" (Character Builder, Use pregens) is done once an adventure's pregens are in the world", async () => {
        const H = await import("/systems/mta20/module/help/help.mjs");
        let p = null;
        const tier0 = game.settings.get("mta20", "featureTier");
        try {
          await game.settings.set("mta20", "featureTier", "basic");   // no AI Game Master: the list as for a human Storyteller
          const others = game.actors.filter(a => a.hasPlayerOwner).length;
          p = await PGx.make("FS");
          const step = (await H.firstSteps()).find(s => s.id === "characters");
          must(step.buttons.map(b => b.key).join() === "builder,pregens", `the step's buttons: ${step.buttons.map(b => b.key)}`);
          must(step.done, `with pregens in the world the step isn't done (player-owned actors: ${others})`);
          return `done with pregens; buttons: ${step.buttons.map(b => b.label).join(" / ")}`;
        } finally { await PGx.clean(p); await game.settings.set("mta20", "featureTier", tier0); }
      });
      if (window.MOCK) await check("AI (mock): with the AI Game Master running, first steps say it makes or chooses the characters, gives them out, sets the clock, makes the first roll and shares the guide; the AI Storyteller asks pregens or own: Ask the players in chat confirms the list and posts each player a card, a pick (run on the Storyteller side) becomes theirs, a taken pregen, a second click and another player's card are refused; Start game asks in chat and tells the Storyteller the list; Make your own sends each the Character Builder; solo picks one; set_story_time sets the clock", async () => {
        const H = await import("/systems/mta20/module/help/help.mjs");
        const AS = await import("/systems/mta20/module/apps/ai-session.mjs");
        const B = await import("/systems/mta20/module/apps/cogm-bridge.mjs");
        const out = [], made = [];
        const users0 = game.users.filter(u => !u.isGM).map(u => [u, u.character?.id ?? null]);
        const solo0 = game.settings.get("mta20", "cogmSolo"), time0 = game.time.worldTime, start0 = game.settings.get("mta20", "chronicleStart"), tier0 = game.settings.get("mta20", "featureTier");
        let p = null, adv = null;
        try {
          await game.settings.set("mta20", "featureTier", "full");
          adv = await Folder.implementation.create({ name: "Smoke Test Pregen Adventure", type: "JournalEntry", flags: { mta20: { adventure: { status: "running", activeAt: Date.now() } } } }); made.push(adv);
          const steps = await H.firstSteps();
          must(H.AI_GM_STEPS.every(id => steps.find(s => s.id === id)?.aiGm && steps.find(s => s.id === id)?.done), "the AI Game Master's steps aren't marked");
          must(steps.filter(s => !H.AI_GM_STEPS.includes(s.id)).every(s => !s.aiGm), "a Storyteller's step is marked as the AI's");
          out.push("first steps: 5 by the AI GM");
          p = await PGx.make("AS", true);
          // Group: the last player keeps a character (so the window doesn't switch to solo with nobody connected), the others have none.
          must(users0.length >= 2, "the test world needs two players");
          const keeper = await Actor.implementation.create({ name: "Smoke Pregen Keeper", type: "mage" }); made.push(keeper);
          for (const [u] of users0) await u.update({ character: null });
          await users0.at(-1)[0].update({ character: keeper.id });
          const players = users0.slice(0, -1).map(([u]) => u).slice(0, 2);
          let w = await game.mta20.aiStoryteller(); await sleep(800); w = AS.AiSessionApp.instance; w.solo = false; await w.render(); await sleep(800);
          const charsText = w.element.querySelector("[data-chars]")?.closest(".mta-ai-session-body")?.textContent ?? "";
          must(w.element.querySelector('[data-action="askChat"]') && charsText.includes("Smoke Pregen Hermit AS"), "the AI Storyteller doesn't offer to ask the players in chat");
          const mc0 = game.messages.size;
          w.element.querySelector('[data-action="askChat"]').click();
          const c = await PGx.dialog("mta-pregens-dialog"); must(c, "no pregens confirmation");
          must(c.element.querySelectorAll("input[name=pick]:checked").length === 3, "the three pregens aren't ticked");
          c.element.querySelector('button[data-action="ok"]').click(); await sleep(1200);
          const asks = game.messages.contents.slice(mc0).filter(m => m.getFlag("mta20", "kind") === "pregenChoice");
          must(players.every(u => asks.some(m => m.getFlag("mta20", "for") === u.id && m.whisper.includes(u.id))) && !asks.some(m => m.getFlag("mta20", "for") === users0.at(-1)[0].id),
            `the chat cards: ${asks.map(m => game.users.get(m.getFlag("mta20", "for"))?.name)}`);
          const card = u => asks.find(m => m.getFlag("mta20", "for") === u.id);
          // The GM's view of the first card draws a button per pregen and Make your own.
          const li = document.querySelector(`[data-message-id="${card(players[0]).id}"]`);
          must(!li || li.querySelectorAll("[data-pregen-pick]").length === 3 && li.querySelector("[data-pregen-own]"), "the chat card's buttons");
          // The Storyteller's side of the players' clicks (what the query runs): the first player takes Hermit.
          const PC = await import("/systems/mta20/module/apps/pregen-chat.mjs");
          const hi = card(players[0]).getFlag("mta20", "pregens").findIndex(e => e.name.startsWith("Smoke Pregen Hermit"));
          const r1 = await PC.pickPregen({ messageId: card(players[0]).id, index: hi }, players[0]);
          must(r1.ok && game.users.get(players[0].id).character?.name.startsWith("Smoke Pregen Hermit"), `the first pick: ${JSON.stringify(r1)}`);
          must(game.users.get(players[0].id).character.testUserPermission(players[0], "OWNER"), "the player doesn't own their pregen");
          const again = await PC.pickPregen({ messageId: card(players[0]).id, index: hi }, players[0]);
          must(again.error, "a second click gave another character");
          const wrong = await PC.pickPregen({ messageId: card(players[0]).id, index: 0 }, players[1]);
          must(wrong.error, "a player could answer another's card");
          const taken = await PC.pickPregen({ messageId: card(players[1]).id, index: hi }, players[1]);
          must(taken.error && !game.users.get(players[1].id).character, `the second player took a taken pregen: ${JSON.stringify(taken)}`);
          await sleep(400);
          const li2 = document.querySelector(`[data-message-id="${card(players[1]).id}"]`);
          must(!li2 || li2.querySelector(`[data-pregen-pick="${hi}"]`)?.disabled, "the taken pregen isn't shown taken");
          const r2 = await PC.pickPregen({ messageId: card(players[1]).id, index: (hi + 1) % 3 }, players[1]);
          must(r2.ok, `the second pick: ${JSON.stringify(r2)}`);
          const got = players.map(u => game.users.get(u.id).character);
          must(got.every(ch => ch && p.actors.some(x => x.id === ch.id)) && new Set(got.map(ch => ch.id)).size === got.length, `players' characters: ${got.map(ch => ch?.name)}`);
          must(game.messages.contents.slice(mc0).filter(m => m.getFlag("mta20", "kind") === "aiSessionCharacter").length === 2, "no \"yours\" lines");
          await ChatMessage.implementation.deleteDocuments(asks.map(m => m.id));
          out.push(`group in chat: ${got.map(ch => ch.name).join(", ")}; taken, twice and not-yours refused`);
          // Start game with a player still without a character: the chat asks them, and the Storyteller is told which list.
          await players[0].update({ character: null });
          const mc1 = game.messages.size, lvl0 = game.settings.get("mta20", "cogmLevel");
          await w.render(); await sleep(500);
          w.element.querySelector('[data-action="startGame"]')?.click(); await sleep(1500);
          const after = game.messages.contents.slice(mc1);
          const ask2 = after.filter(m => m.getFlag("mta20", "kind") === "pregenChoice");
          const note = after.find(m => m.getFlag("mta20", "kind") === "aiSessionNote");
          await game.settings.set("mta20", "cogmLevel", lvl0); w.phase = "setup";
          must(ask2.length === 1 && ask2[0].getFlag("mta20", "for") === players[0].id, `Start game's chat card: ${ask2.length}`);
          must(note && note.whisper.every(id => game.users.get(id)?.isGM) && note.content.includes("Smoke Pregen"), "the Storyteller isn't told which pregens were offered");
          await ChatMessage.implementation.deleteDocuments(after.filter(m => ["pregenChoice", "aiSessionNote", "aiSessionWaiting"].includes(m.getFlag("mta20", "kind"))).map(m => m.id));
          out.push("start game: asked in chat, Storyteller told");
          // Make your own: a Builder button to each player still without a character.
          await w.render(); await sleep(600);
          const m0 = game.messages.size;
          w.element.querySelector('[data-action="makeOwn"]').click(); await sleep(800);
          const cards = game.messages.contents.slice(m0).filter(m => m.getFlag("mta20", "kind") === "makeCharacter");
          must(cards.length >= 1 && cards[0].content.includes("data-open-builder") && cards[0].whisper.includes(players[0].id), "no Character Builder card for the player");
          await ChatMessage.implementation.deleteDocuments(cards.map(m => m.id)); out.push("make your own: Builder card sent");
          // Solo: pick a pregen.
          w.solo = true; await game.settings.set("mta20", "cogmSolo", ""); await w.render(); await sleep(600);
          w.element.querySelector('[data-action="playPregens"]').click();
          const c2 = await PGx.dialog("mta-pregens-dialog"); c2.element.querySelector('button[data-action="ok"]').click();
          const pick = await PGx.dialog(null, game.i18n.localize("MTA20.AiSession.Chars.PickTitle")); pick?.element.querySelector('button[data-action="ok"]').click(); await sleep(1200);
          must(p.actors.some(x => x.id === game.settings.get("mta20", "cogmSolo")), "solo didn't get a pregen");
          out.push(`solo: ${game.actors.get(game.settings.get("mta20", "cogmSolo"))?.name}`);
          await w.close();
          // The clock: the AI Game Master's set_story_time.
          const r = await B.TOOLS.set_story_time({ date: "1999-10-31", time: "21:30" });
          must(r.now.startsWith("1999-10-31T21:30"), `the clock: ${r.now}`);
          out.push(`clock: ${r.now}`);
          return out.join("; ");
        } finally {
          await game.settings.set("mta20", "chronicleStart", start0); await game.time.set(time0);
          await game.settings.set("mta20", "cogmSolo", solo0);
          for (const [u, ch] of users0) await u.update({ character: ch });
          await PGx.clean(p); for (const f of made) { if (f.documentName === "Folder" && game.folders.get(f.id)) await f.delete().catch(() => {}); if (f.documentName === "Actor" && game.actors.get(f.id)) await f.delete().catch(() => {}); }
          await game.settings.set("mta20", "featureTier", tier0);
          await AS.AiSessionApp.instance?.close();
          const left = game.messages.filter(m => m.getFlag("mta20", "kind") === "aiSessionCharacter").map(m => m.id); if (left.length) await ChatMessage.implementation.deleteDocuments(left);
        }
      });
      await check("A character given to a player fills in Player (their name) and Chronicle (the adventure running): only blank fields, an earlier player's name is replaced, the player's own words stay, and with no adventure Chronicle stays blank; User Configuration's choice does it too", async () => {
        const P = await import("/systems/mta20/module/apps/pregens.mjs");
        const users0 = game.users.filter(u => !u.isGM).map(u => [u, u.character?.id ?? null]);
        must(users0.length >= 2, "the test world needs two players");
        const [u0, u1] = users0.map(([u]) => u);
        const made = [], out = [];
        const until = async (fn, ms = 3000) => { for (let i = 0; i < ms / 100 && !fn(); i++) await sleep(100); return fn(); };
        try {
          const adv = await Folder.implementation.create({ name: "Smoke Identity Adventure", type: "JournalEntry", flags: { mta20: { adventure: { status: "running", activeAt: Date.now() + 60000 } } } }); made.push(adv);
          const a = await Actor.implementation.create({ name: "Smoke Identity Pregen", type: "mage", system: { identity: { essence: "Questing" } } }); made.push(a);
          await P.assignPregen(a, u0);
          must(a.system.identity.player === u0.name && a.system.identity.chronicle === adv.name && a.system.identity.essence === "Questing", `after the first player: ${a.system.identity.player} / ${a.system.identity.chronicle}`);
          out.push(`given: ${a.system.identity.player}, ${a.system.identity.chronicle}`);
          // Given back and handed on through User Configuration (only the user's character changes): Player follows.
          await u0.update({ character: null });
          await u1.update({ character: a.id });
          must(await until(() => a.system.identity.player === u1.name), `User Configuration's choice didn't update Player: ${a.system.identity.player}`);
          must(a.system.identity.chronicle === adv.name, "Chronicle changed on a second player");
          out.push(`handed on: ${a.system.identity.player}`);
          // The player's own words stay.
          const b = await Actor.implementation.create({ name: "Smoke Identity Own", type: "mage", system: { identity: { player: "Someone's Nickname", chronicle: "Our Own Chronicle" } } }); made.push(b);
          await P.assignPregen(b, u0);
          must(b.system.identity.player === "Someone's Nickname" && b.system.identity.chronicle === "Our Own Chronicle", "filled fields were overwritten");
          out.push("own words kept");
          // No adventure running: Player only.
          await adv.setFlag("mta20", "adventure", { status: "played", activeAt: Date.now() });
          const { currentAdventure } = await import("/systems/mta20/module/apps/cogm-tools/story.mjs");
          const c = await Actor.implementation.create({ name: "Smoke Identity Loose", type: "mage" }); made.push(c);
          await u0.update({ character: null });
          await P.assignPregen(c, u0);
          const expect = currentAdventure()?.name ?? "";
          must(c.system.identity.player === u0.name && c.system.identity.chronicle === expect, `with no adventure: ${c.system.identity.player} / "${c.system.identity.chronicle}"`);
          out.push(expect ? `another adventure still open: ${expect}` : "no adventure: Chronicle blank");
          return out.join("; ");
        } finally {
          for (const [u, ch] of users0) await u.update({ character: ch });
          for (const d of made.reverse()) await d.delete().catch(() => {});
        }
      });
      if (window.MOCK) await check("Storyteller tools without text AI in this browser: AI Storyteller and Co-GM still show, dimmed with what they need, and open their windows (which say how to set it up); other text tools hide; the run confirmation's button opens the AI Storyteller", async () => {
        const SEC = await import("/systems/mta20/module/ai/sections.mjs");
        const H = await import("/systems/mta20/module/apps/st-hub.mjs");
        const AS = await import("/systems/mta20/module/apps/ai-session.mjs");
        const off0 = foundry.utils.deepClone(game.settings.get("mta20", "aiSectionsOff")), tier0 = game.settings.get("mta20", "featureTier");
        let hub = null, msg = null;
        try {
          await game.settings.set("mta20", "featureTier", "full");
          await SEC.setSectionOn("text", false);   // as a browser with no text key
          hub = await H.openHub(); for (let i = 0; i < 30 && !hub.rendered; i++) await sleep(100); await sleep(300);
          const btn = en => hub.element.querySelector(`.mta-hub-tool[data-tool="${en}"]`);
          const st = btn("AI Storyteller"), cg = btn("Co-GM");
          must(st && cg, `AI Storyteller ${!!st}, Co-GM ${!!cg}: hidden without text AI`);
          must(st.classList.contains("mta-hub-needs") && /text AI/.test(st.dataset.tooltip) && st.querySelector(".mta-hub-needs-note"), "AI Storyteller isn't marked as needing text AI");
          must(!hub.element.querySelector('.mta-hub-tool[data-tool="Session recap"]'), "another text tool still shows");
          await AS.AiSessionApp.instance?.close();
          st.click(); await sleep(900);
          const w = AS.AiSessionApp.instance; must(w?.rendered, "the AI Storyteller window didn't open");
          must(w.element.querySelector('[data-fix="ai"]'), "the window doesn't offer to set up the AI");
          await w.close();
          await SEC.setSectionOn("text", true); await hub.render(); await sleep(400);
          must(!btn("AI Storyteller").classList.contains("mta-hub-needs"), "still dimmed with text AI ready");
          // The run confirmation's button.
          msg = await ChatMessage.implementation.create({ whisper: [game.user.id], flags: { mta20: { runConfirm: "smokeFolder" } },
            content: `<div class="mta20 mta-run-offer"><p>Smoke confirm</p><button type="button" class="mta-btn" data-open-ai-storyteller>Open</button></div>` });
          await sleep(500);
          const ob = [...document.querySelectorAll(`[data-message-id="${msg.id}"] [data-open-ai-storyteller]`)].find(b => b.isConnected && !b.hidden);
          must(ob, "no Open the AI Storyteller button on the card");
          ob.click(); await sleep(900);
          must(AS.AiSessionApp.instance?.rendered, "the card's button didn't open the AI Storyteller");
          return "dimmed with why; windows open; card button works";
        } finally {
          await AS.AiSessionApp.instance?.close(); await hub?.close(); await msg?.delete();
          await game.settings.set("mta20", "aiSectionsOff", off0); await game.settings.set("mta20", "featureTier", tier0);
        }
      });
      if (window.MOCK) await check("AI Storyteller: a connected player with no character keeps the window in players mode (no solo box, nothing forced); with nobody connected solo is suggested once and the Storyteller's unticking sticks", async () => {
        const AS = await import("/systems/mta20/module/apps/ai-session.mjs");
        const p = game.users.find(u => !u.isGM); must(p, "the test world needs a player");
        const ch0 = p.character?.id ?? null, tier0 = game.settings.get("mta20", "featureTier"), solo0 = game.settings.get("mta20", "cogmSolo");
        const others = game.users.filter(u => !u.isGM && u.id !== p.id).map(u => [u, u.character?.id ?? null]);
        let w = null;
        try {
          await game.settings.set("mta20", "featureTier", "full");
          for (const [u] of others) await u.update({ character: null });
          await p.update({ character: null });
          // Nobody connected, nobody with a character: solo is suggested; unticking it sticks across renders.
          await AS.AiSessionApp.instance?.close();
          w = await AS.openAiSession(); for (let i = 0; i < 30 && !w.rendered; i++) await sleep(100); await sleep(400);
          must(w.solo === true && w.element.querySelector("[data-solo]"), `solo wasn't suggested with nobody here (solo ${w.solo})`);
          const box = w.element.querySelector("[data-solo]"); box.checked = false; box.dispatchEvent(new Event("change")); await sleep(500);
          await w.render(); await sleep(400);
          must(w.solo === false, "unticking solo didn't stick");
          await w.close();
          // The player connects (stood in for: this page can't log them in), still without a character.
          Object.defineProperty(p, "active", { configurable: true, get: () => true });
          w = await AS.openAiSession(); for (let i = 0; i < 30 && !w.rendered; i++) await sleep(100); await sleep(400);
          must(w.solo === false, "the window went solo with a player connected");
          must(!w.element.querySelector("[data-solo]"), "the solo box is offered with a player connected");
          must(w.element.querySelector("[data-who]")?.textContent.includes(p.name), "the connected player isn't listed");
          must(AS.readiness({ solo: w.solo }).find(c => c.id === "players")?.ok, "players check not met with a player connected");
          return "players mode with a connected characterless player; solo suggested once and unticking sticks";
        } finally {
          delete p.active;
          await w?.close();
          await p.update({ character: ch0 }); for (const [u, c] of others) await u.update({ character: c });
          await game.settings.set("mta20", "cogmSolo", solo0); await game.settings.set("mta20", "featureTier", tier0);
        }
      });
      if (window.MOCK) await check("AI game: a player who connects after Start game with no character gets exactly one chat card (and the Storyteller a note); reconnecting posts no second one; once begun, the AI Game Master brings their new character in", async () => {
        const PC = await import("/systems/mta20/module/apps/pregen-chat.mjs");
        const p = game.users.find(u => !u.isGM); must(p, "the test world needs a player");
        const was = { level: game.settings.get("mta20", "cogmLevel"), solo: game.settings.get("mta20", "cogmSolo"), tier: game.settings.get("mta20", "featureTier"), ch: p.character?.id ?? null };
        const m0 = game.messages.size;
        const cards = () => game.messages.filter(m => m.getFlag("mta20", "kind") === "pregenChoice" && m.getFlag("mta20", "for") === p.id);
        let newcomer = null;
        try {
          await game.settings.set("mta20", "featureTier", "full"); await game.settings.set("mta20", "cogmLevel", 3); await game.settings.set("mta20", "cogmSolo", "");
          await p.update({ character: null });
          await ChatMessage.implementation.create({ content: "<p>Smoke waiting card</p>", flags: { mta20: { kind: "aiSessionWaiting", cogm: true } } });
          must(PC.aiGameOn(), "the AI game doesn't count as on");
          const before = cards().length;
          Object.defineProperty(p, "active", { configurable: true, get: () => true });
          Hooks.callAll("userConnected", p, true);
          for (let i = 0; i < 40 && cards().length === before; i++) await sleep(100);
          must(cards().length === Math.max(1, before), `cards for the player: ${cards().length}`);
          const noted = () => game.messages.contents.slice(m0).some(m => m.getFlag("mta20", "kind") === "aiSessionNote" && m.content.includes(p.name));
          if (!before) { for (let i = 0; i < 40 && !noted(); i++) await sleep(100); must(noted(), "no note to the Storyteller"); }
          // Reconnecting (and a second call) posts nothing new.
          Hooks.callAll("userConnected", p, false); Hooks.callAll("userConnected", p, true); await sleep(2200);
          must(!(await PC.offerOnArrival(p)), "a second card was offered");
          must(cards().length === Math.max(1, before), `after reconnecting: ${cards().length} cards`);
          // Once the game has begun, the character they take is brought into the scene by the AI Game Master.
          const wc = game.messages.contents.slice(m0).find(m => m.getFlag("mta20", "kind") === "aiSessionWaiting"); await wc.setFlag("mta20", "begun", true);
          const drafts0 = game.settings.get("mta20", "cogmDrafts"); await game.settings.set("mta20", "cogmDrafts", true);   // the mock's tools stay drafts
          const t0 = Date.now();
          newcomer = await Actor.implementation.create({ name: "Smoke Late Arrival", type: "mage" });
          await p.update({ character: newcomer.id });
          const asked = () => (game.user.getFlag("mta20", "cogmSession")?.history ?? []).some(h => h.role === "user" && (h.time ?? 0) >= t0 && /has just joined the game/.test(h.text) && h.text.includes("Smoke Late Arrival"));
          for (let i = 0; i < 100 && !asked(); i++) await sleep(150);
          await game.settings.set("mta20", "cogmDrafts", drafts0);
          must(asked(), "the AI Game Master wasn't asked to bring the new character in");
          return `one card${before ? " (already had one)" : ", Storyteller noted"}; none on reconnect; the AI GM brings the new character in`;
        } finally {
          delete p.active;
          if (newcomer && game.actors.get(newcomer.id)) { await p.update({ character: was.ch }); await newcomer.delete(); }
          const mine = game.messages.contents.slice(m0).map(m => m.id); if (mine.length) await ChatMessage.implementation.deleteDocuments(mine);
          await p.update({ character: was.ch });
          await game.settings.set("mta20", "cogmLevel", was.level); await game.settings.set("mta20", "cogmSolo", was.solo); await game.settings.set("mta20", "featureTier", was.tier);
        }
      });
      await check("User Configuration: no Player Pronouns field (the avatar and the rest stay), also after a re-render", async () => {
        const u = game.users.find(x => !x.isGM) ?? game.user;
        const app = u.sheet; await app.render({ force: true });
        try {
          for (let i = 0; i < 30 && !app.rendered; i++) await sleep(100);
          await sleep(300);
          must(!app.element.querySelector('[name="pronouns"]'), "the pronouns field is shown");
          must(app.element.querySelector('[name="avatar"]'), "the avatar field is gone too");
          await app.render(); await sleep(300);
          must(!app.element.querySelector('[name="pronouns"]'), "the pronouns field came back after a re-render");
          return "pronouns hidden; avatar kept";
        } finally { await app.close(); }
      });
      await check("Tarot reveal from the socket: a player's is ignored (with a warning), the Storyteller's is shown", async () => {
        const TR = await import("/systems/mta20/module/apps/tarot-reveal.mjs");
        const player = game.users.find(u => !u.isGM); must(player, "the test world needs a player");
        const msg = { action: "tarot-reveal", title: "Smoke reveal", back: "systems/mta20/assets/tex/cover.webp", cards: [{ src: "systems/mta20/assets/tex/cover.webp", name: "The Fool", label: "Smoke", x: 0, y: 0 }], size: [1, 1], interval: 50 };
        const warn0 = console.warn, warned = []; console.warn = (...a) => { warned.push(a.join(" ")); };
        let fromPlayer;
        try { fromPlayer = TR.onReveal(msg, player.id); } finally { console.warn = warn0; }
        must(fromPlayer === false && !document.getElementById("mta-tarot-reveal"), "a player's reveal was shown");
        must(warned.some(w => /tarot reveal ignored/.test(w)), "no warning for the player's reveal");
        const fromGm = TR.onReveal(msg, game.user.id);
        must(fromGm === true && document.getElementById("mta-tarot-reveal"), "the Storyteller's reveal wasn't shown");
        document.getElementById("mta-tarot-reveal")?.click(); await sleep(200);
        must(!TR.onReveal({ ...msg, back: "https://example.invalid/x.webp" }, game.user.id), "a reveal with outside art was shown");
        return "player's ignored and warned; Storyteller's shown";
      });
      if (window.MOCK) await check("AI (mock): the AI Storyteller states the estimated spend by Start game: text per hour from the model's price (or this table's average), read-aloud only when ticked, and price unknown when the model isn't priced", async () => {
        const A = await import("/systems/mta20/module/apps/ai-session.mjs");
        const P = await import("/systems/mta20/module/ai/providers.mjs");
        const was = { voice: game.settings.get("mta20", "aiVoiceAuto"), model: game.settings.get("mta20", "aiModel") };
        try {
          await game.settings.set("mta20", "aiVoiceAuto", false);
          await game.settings.set("mta20", "aiModel", "claude-sonnet-5-5");
          const per = P.costOf("claude-sonnet-5-5", A.COST_ASSUME.turn) * A.COST_ASSUME.turnsPerHour;
          const line = await A.costEstimate();
          const saved = game.user.getFlag("mta20", "cogmSession"), turns = (saved?.history ?? []).filter(h => h.role === "assistant").length;
          must(/an hour/.test(line) && (turns >= 5 ? /\$\d/.test(line) : line.includes(`$${per.toFixed(2)}`)), `the text estimate: ${line} (want $${per.toFixed(2)} an hour)`);
          must(!/read-aloud/.test(line), "read-aloud priced though it's off");
          await game.settings.set("mta20", "aiModel", "smoke-unpriced-model");
          const un = await A.costEstimate();
          must(turns >= 5 || un.includes(game.i18n.localize("MTA20.AiSession.Cost.Unknown")), `an unpriced model: ${un}`);
          // In the window, by the Start game button (when the checks pass).
          const app = await A.openAiSession(); for (let i = 0; i < 30 && !app.rendered; i++) await sleep(100);
          app.phase = "setup"; await app.render(); await sleep(600);
          const ok = A.readiness({ solo: app.solo }).every(c => c.ok);
          must(!ok || app.element.querySelector("[data-cost-estimate].mta-ai"), "no estimate line by Start game");
          await app.close();
          return line;
        } finally { await game.settings.set("mta20", "aiVoiceAuto", was.voice); await game.settings.set("mta20", "aiModel", was.model); }
      });
      if (window.MOCK) await check("AI (mock): unattended GM: at level 3 with Drafts off nothing opens a window on the Storyteller's browser: time passing applies the defaults, a failed AI request doesn't offer a switch, an NPC's Periapt draws by itself, a maneuver's status and a Mind Effect's resistance on an NPC are done by the system, and a Paradox reminder rolls the backlash, describes it and applies it; each noted to the Storyteller", async () => {
        const U = await import("/systems/mta20/module/apps/unattended.mjs");
        const was = { level: game.settings.get("mta20", "cogmLevel"), drafts: game.settings.get("mta20", "cogmDrafts"), tier: game.settings.get("mta20", "featureTier"), rand: CONFIG.Dice.randomUniform };
        const m0 = game.messages.size, made = [], opened = [], out = [];
        const before = new Set([...foundry.applications.instances.values()].filter(a => a.rendered).map(a => a.id));
        const rec = app => { if (app.options?.window?.frame === false || Object.values(ui).includes(app) || before.has(app.id)) return; opened.push(`${app.constructor.name}: ${app.title ?? ""}`); };
        const hooks = [["renderApplicationV2", Hooks.on("renderApplicationV2", rec)]];
        try {
          await game.settings.set("mta20", "featureTier", "full"); await game.settings.set("mta20", "cogmLevel", 3); await game.settings.set("mta20", "cogmDrafts", false);
          must(U.aiGmUnattended(), "not unattended at level 3 with Drafts off");
          opened.length = 0;
          const notes = () => game.messages.contents.slice(m0).filter(m => m.getFlag("mta20", "kind") === "unattendedNote");
          // Time passing with a consequence due: the defaults, and a note.
          const CL = await import("/systems/mta20/module/apps/clock.mjs");
          await CL.reviewDue({ schemes: [], consequences: [{ id: "smokeNone", effect: "Smoke unattended consequence" }] }, 0, 3600);
          must(notes().some(m => m.content.includes("Smoke unattended consequence")), "no note of the time passing");
          out.push("time: defaults noted");
          // A failed AI request: no switch offered, a note.
          const PR = await import("/systems/mta20/module/ai/providers.mjs");
          const sw = await PR.offerProviderSwitch({ section: "text", what: "smoke", err: { kind: "credit", message: "Smoke credit gone" }, current: "SmokeAI", alts: [{ id: "grok", label: "Grok" }] });
          must(sw === null && notes().some(m => m.content.includes("SmokeAI")), "the provider switch asked, or no note");
          out.push("AI failure: noted, no switch");
          // An NPC and a mage NPC.
          const [npc, mage] = await Actor.implementation.createDocuments([{ name: "Smoke Unattended Thug", type: "mortal" }, { name: "Smoke Unattended Mage", type: "mage" }]); made.push(npc, mage);
          await npc.update({ "system.willpower.value": 3 }); await mage.update({ "system.wheel.paradox": 6 });
          // The AI's NPC uses a Periapt: up to 3 points, no window.
          const [peri] = await mage.createEmbeddedDocuments("Item", [{ name: "Smoke Periapt", type: "wonder", system: { kind: "periapt", quintessence: { value: 5, max: 5 } } }]);
          const C = await import("/systems/mta20/module/dice/cast.mjs");
          await C.useWonder(mage, peri, { direct: true, auto: true });
          must(mage.items.get(peri.id).system.quintessence.value === 2, `the Periapt has ${mage.items.get(peri.id).system.quintessence.value}`);
          out.push("periapt: drew 3");
          // A maneuver's status and a Mind Effect offered to NPCs: done by the system.
          await ChatMessage.implementation.create({ content: `<div class="mta-card"><div class="mta-card-buttons"><button type="button" class="mta-chat-btn" data-mta-action="setStatus" data-status="prone" data-targets="${npc.uuid}">Apply</button>
            <button type="button" class="mta-chat-btn" data-mta-action="resistMind" data-target="${mage.uuid}" data-attack="smokeAttack00001" data-successes="2" data-label="Smoke Mind">Resist</button></div></div>` });
          for (let i = 0; i < 60 && !(npc.statuses?.has("prone") && game.messages.contents.slice(m0).some(m => m.getFlag("mta20", "defence")?.who === mage.name)); i++) await sleep(100);
          must(npc.statuses?.has("prone"), "the NPC isn't prone");
          must(game.messages.contents.slice(m0).some(m => m.getFlag("mta20", "defence")?.who === mage.name), "the NPC mage didn't resist the Mind Effect");
          out.push("status and Mind resistance: done");
          // A Paradox reminder: the backlash rolled (every die a 10), described and applied.
          CONFIG.Dice.randomUniform = () => 0.05;
          await ChatMessage.implementation.create({ whisper: game.users.filter(u => u.isGM).map(u => u.id), flags: { mta20: { kind: "paradox-nudge" } },
            content: `<div class="mta-card mta-paradox-nudge"><div class="mta-card-buttons"><button type="button" class="mta-chat-btn" data-mta-action="backlash" data-actor="${mage.uuid}">Roll</button></div></div>` });
          let rules = null;
          for (let i = 0; i < 100 && !(rules?.getFlag("mta20", "applied")?.length); i++) { rules = game.messages.contents.slice(m0).find(m => m.getFlag("mta20", "kind") === "paradox-rules"); await sleep(150); }
          CONFIG.Dice.randomUniform = was.rand;
          must(game.messages.contents.slice(m0).some(m => m.getFlag("mta20", "kind") === "backlash"), "no backlash rolled");
          const bl = game.messages.contents.slice(m0).find(m => m.getFlag("mta20", "kind") === "backlash");
          must(rules, `the backlash wasn't described (backlash successes ${bl?.getFlag("mta20", "successes")}, botch ${bl?.getFlag("mta20", "botch")}, AI ready ${(await import("/systems/mta20/module/ai/providers.mjs")).aiReady()}; since: ${game.messages.contents.slice(m0).map(m => m.getFlag("mta20", "kind") ?? "-").join(",")})`);
          must(game.messages.contents.slice(m0).some(m => m.getFlag("mta20", "kind") === "prose" && !m.whisper.length), "the backlash's story isn't for the table");
          must(mage.items.some(i => /Flickering Lights/.test(i.name)), "the Flaw wasn't added");
          must(rules.getFlag("mta20", "applied").length === 2, `applied: ${rules.getFlag("mta20", "applied")}`);
          out.push("paradox: rolled, described, applied");
          await sleep(1500);
          must(!opened.length, `windows opened on the Storyteller's browser: ${opened.join(" | ")}`);
          return `${out.join("; ")}; ${notes().length} notes, no window`;
        } finally {
          CONFIG.Dice.randomUniform = was.rand;
          for (const [h, id] of hooks) Hooks.off(h, id);
          await game.settings.set("mta20", "cogmLevel", was.level); await game.settings.set("mta20", "cogmDrafts", was.drafts); await game.settings.set("mta20", "featureTier", was.tier);
          await sleep(300);
          const mine = game.messages.contents.slice(m0).map(m => m.id); if (mine.length) await ChatMessage.implementation.deleteDocuments(mine);
          const ids = made.map(a => a.id).filter(id => game.actors.get(id)); if (ids.length) await Actor.implementation.deleteDocuments(ids);
        }
      });
      if (window.MOCK) await check("AI (mock): the chantry generator's concept path: the AI's names and words, an affiliation not on the list replaced, the dots by the rules; the concept box marked AI", async () => {
        const R = await import("/systems/mta20/module/rules/chantry.mjs");
        const CGM = await import("/systems/mta20/module/apps/chantry-generator.mjs");
        let res = null;
        const g = await new CGM.ChantryGenerator().render(true); await sleep(600);
        try {
          must(g.element.querySelector("[data-field=concept]")?.closest(".mta-ai"), "the concept box isn't marked AI");
          res = await CGM.generateChantry({ members: 3, mix: "mixed", base: "sanctuary", features: { library: 1 }, enemies: ["rival", "marauder"], concept: "night-shift tram workers" });
          const names = res.actorIds.map(id => game.actors.get(id)?.name);
          must(res.name === "The Copper Lantern", `the name: ${res.name}`);
          must(names.includes("Mock Member One") && names.includes("Mock Enemy Two"), `names: ${names}`);
          const two = game.actors.find(a => a.name === "Mock Member Two");
          must(two && two.system.identity.affiliation !== "Not A Real Tradition", `an affiliation not on the list was kept: ${two?.system.identity.affiliation}`);
          const T = CGx.legal(R, game.items.get(res.chantryId));
          must(T.tier.key === "sanctuary" && T.free >= 0, `size ${T.tier.key}`);
          must(/last tram/.test(game.journal.get(res.journalId).pages.contents[1].text.content), "the AI's hooks");
          return `${res.name}: ${names.join(", ")}`;
        } finally { await CGx.remove(res); await g.close().catch(() => {}); }
      });

      await check("The Mage Reference comes with the compendium: it opens (and the co-GM's rule lookup reads it) with the module; without it, its links are hidden and nothing breaks", async () => {
        const R = await import("/systems/mta20/module/dice/rolls.mjs");
        const on = !!game.modules.get("mta-compendium")?.active;
        must(!game.packs.get("mta20.mta20-reference"), "the system still ships the Mage Reference");
        must(document.body.classList.contains("mta20-no-reference") === !R.referencePack(), "the Reference links' visibility is wrong");
        if (!on || !R.referencePack()) {
          const n = ui.notifications.queue?.length ?? 0;
          await R.openReference("combat");
          must(!Object.values(ui.windows).some(w => /Mage Reference/.test(w.title ?? "")), "a reference opened without the compendium");
          return "no compendium: links hidden, a note instead";
        }
        const doc = await R.referenceDoc();
        must(doc?.pages.size >= 20 && doc.pages.contents.some(p => /^Combat/i.test(p.name)), `reference: ${doc?.pages.size} pages`);
        await R.openReference("combat"); await sleep(800);
        const sheet = doc.sheet; must(sheet.rendered, "the reference didn't open"); await sheet.close();
        const B = await import("/systems/mta20/module/apps/cogm-bridge.mjs");
        const r = await B.TOOLS.lookup_rule({ question: "multiple actions dice penalty" });
        must(r.reference?.length >= 1, `lookup_rule found nothing in the reference: ${JSON.stringify(r).slice(0, 200)}`);
        return `${doc.pages.size} pages from the compendium; lookup_rule ${r.reference.length} hit(s)`;
      });

      await check("Security: table playback only from a Storyteller, Data-folder files only; secrets in Storyteller-only storage; NPC magick, hidden tokens and whispers kept private; checked voice code", async () => {
        const G = await import("/systems/mta20/module/socket-guard.mjs");
        const ST = await import("/systems/mta20/module/gm-store.mjs");
        const VL = await import("/systems/mta20/module/apps/voice-learn.mjs");
        const B = await import("/systems/mta20/module/apps/cogm-bridge.mjs");
        const A = await import("/systems/mta20/module/apps/adventures.mjs");
        const player = game.users.find(u => !u.isGM);
        // 1. Sockets: who sent it, and what it may play.
        must(G.fromGM(game.user.id) && (!player || !G.fromGM(player.id)) && !G.fromGM("nobody"), "fromGM is wrong");
        must(["worlds/x/a.mp3", "mta20-audio/a b.mp3", "systems/mta20/x.png", "worlds/x/Séance.webm"].every(G.localSrc), "a Data-folder file was refused");
        must(!["https://evil.example/x.mp3", "javascript:alert(1)", "data:audio/mp3;base64,AA", "//evil.example/x", "../../etc/x", "a\"b", ""].some(G.localSrc), "an outside or unsafe source was allowed");
        for (const f of ["cues", "narrate-video", "narrate-voice", "mood-panel"]) {
          const src = await (await fetch(`/systems/mta20/module/apps/${f}.mjs`)).text();
          must(/fromGM\(sender\)/.test(src) && /localSrc\(/.test(src), `${f}.mjs doesn't check the sender and the file`);
        }
        // 2. The Storyteller's notes: a journal players never receive; a value replaced whole; removed.
        await ST.gmSet("smokeTest.a", { x: 1, y: 2 }); await ST.gmSet("smokeTest.a", { x: 3 });
        must(ST.gmJournal()?.ownership.default === CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE && JSON.stringify(ST.gmGet("smokeTest.a")) === '{"x":3}', `gm store: ${JSON.stringify(ST.gmGet("smokeTest.a"))}`);
        await ST.gmSet("smokeTest", null); must(ST.gmGet("smokeTest.a") === null, "not removed");
        // Older worlds: a prepared chase and a film kit on the scene, an outcome on a folder, all moved.
        const scene = canvas.scene, folder = await A.adventureFolder("Smoke Test Secrets");
        try {
          await scene.setFlag("mta20", "chasePrep", JSON.stringify({ title: "Smoke secret chase", legs: [] }));
          await scene.setFlag("mta20", "filmKit", { dir: "x", images: [], prompt: "secret look" });
          await folder.update({ "flags.mta20.adventure.outcome": { summary: "Smoke secret ending", cast: [] } });
          await ST.migrateSecrets();
          must(!scene.getFlag("mta20", "chasePrep") && ST.gmGet(`chasePrep.${scene.id}`)?.title === "Smoke secret chase", "the chase didn't move");
          must(!scene.getFlag("mta20", "filmKit") && ST.gmGet(`filmKit.${ST.uuidKey(scene)}`)?.prompt === "secret look", "the film kit didn't move");
          must(!A.advFlag(folder).outcome && A.outcomeOf(folder)?.summary === "Smoke secret ending" && A.outcomeJournal(folder)?.ownership.default === CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE, "the outcome didn't move to the Storyteller-only journal");
        } finally {
          await ST.gmSet(`chasePrep.${scene.id}`, null); await ST.gmSet(`filmKit.${ST.uuidKey(scene)}`, null);
          await folder.delete({ deleteSubfolders: true, deleteContents: true });
        }
        // 3. The co-GM: never hides a player's token; a whisper goes to one player or none.
        const pcActor = player ? await Actor.implementation.create({ name: "Smoke Test PC", type: "mortal", ownership: { [player.id]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER } }) : null;
        let tok = null;
        try {
          if (pcActor) {
            [tok] = await canvas.scene.createEmbeddedDocuments("Token", [{ ...(await pcActor.getTokenDocument()).toObject(), x: 300, y: 300 }]);
            let refused = false; try { await B.TOOLS?.show_token?.({ name: "Smoke Test PC", visible: false }); } catch (e) { refused = /player's character/.test(e.message); }
            const src = await (await fetch("/systems/mta20/module/apps/cogm-tools/map.mjs")).text();
            must((refused || /never hides those/.test(src)) && !canvas.scene.tokens.get(tok.id)?.hidden, "a player's token was hidden");
            must(B.whisperTarget(player.name) === player && B.whisperTarget("Smoke Test PC") === player, "the whisper didn't find the player");
          }
          let none = false; try { B.whisperTarget("Nobody By This Name"); } catch { none = true; }
          must(none, "a whisper went to someone unnamed");
          const two = game.users.filter(u => !u.isGM);
          if (two.length >= 2) { const common = "player"; if (two.filter(u => u.name.toLowerCase().includes(common)).length >= 2) { let amb = false; try { B.whisperTarget(common); } catch (e) { amb = /could be/.test(e.message); } must(amb, "an ambiguous whisper went to one of them"); } }
        } finally { if (tok) await canvas.scene.deleteEmbeddedDocuments("Token", [tok.id]); await pcActor?.delete(); }
        // 4. The Improvised Effects journal lists only player characters' Effects.
        const im = await import("/systems/mta20/module/apps/improv-log.mjs");
        const npcMage = await Actor.implementation.create({ name: "Smoke Test NPC Mage", type: "mage", flags: { mta20: { improvised: [{ id: "smk1", title: "Smoke Secret Ward", spheres: { prime: 2 }, style: "coincidental", uses: 1 }] } } });
        try {
          await im.openImprovLog(); await sleep(600);
          const j = im.improvJournal();
          must(!j || !JSON.stringify(j.toObject()).includes("Smoke Secret Ward"), "an NPC's Effect is in the players' journal");
          await j?.sheet?.close();
        } finally { await npcMage.delete(); }
        // 5. Voice learning runs only code that matches its pinned checksum.
        must(VL.PINNED.library.url.includes("@4.3.2") && Object.values(VL.PINNED).every(f => /^[A-Za-z0-9+/]{43}=$/.test(f.sha256)), "the library isn't pinned with checksums");
        const file = "/systems/mta20/system.json", buf = await (await fetch(file)).arrayBuffer();
        const sum = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest("SHA-256", buf))));
        must((await VL.verified({ url: file, sha256: sum })).startsWith("blob:"), "a matching file was refused");
        let bad = false; try { await VL.verified({ url: file, sha256: "A".repeat(43) + "=" }); } catch (e) { bad = /checksum/.test(e.message); }
        must(bad, "a file that doesn't match its checksum was loaded");
        must(!/import\(LIBRARY\)/.test(await (await fetch("/systems/mta20/module/apps/voice-learn.mjs")).text()), "the library is still imported unchecked");
        return `sockets, Storyteller notes and migration, co-GM${player ? "" : " (no player user: token and whisper checks skipped)"}, Improvised Effects, voice code`;
      });

      /** The world settings the tiers and the wizard touch, to put back after each check. */
      const TIER_KEYS = ["featureTier", "sttEnabled", "aiAutoHandouts", "aiVoiceAuto", "setupWizardDismissed", "welcomeShown", "lastTier"];
      const keepTier = () => Object.fromEntries(TIER_KEYS.map(k => [k, game.settings.get("mta20", k)]));
      const putBackTier = async kept => {
        // The windows first (closing the wizard without a tier marks it dismissed), then the tier (so putting a setting
        // back isn't taken for a hand-made change), then the rest.
        for (const id of ["mta20-setup-wizard", "mta20-feature-tier", "mta20-pdf-library", "mta20-st-hub"]) await foundry.applications.instances.get(id)?.close().catch(() => {});
        await sleep(500);
        for (const k of TIER_KEYS) if (game.settings.get("mta20", k) !== kept[k]) await game.settings.set("mta20", k, kept[k]);
        for (const k of TIER_KEYS) must(game.settings.get("mta20", k) === kept[k], `${k} wasn't put back`);
      };
      const hubTools = async () => {
        const Hub = await import("/systems/mta20/module/apps/st-hub.mjs");
        await Hub.openHub(); await sleep(500);
        const hub = foundry.applications.instances.get("mta20-st-hub");
        return { hub, has: label => !!hub.element.querySelector(`[data-tool="${label}"]`) };
      };

      await check("Feature tiers: each sets its settings and only hides; Basic hides every AI button (the keys stay); a setting changed by hand makes it Custom", async () => {
        const T = await import("/systems/mta20/module/tiers.mjs");
        const C = await import("/systems/mta20/module/ai/caps.mjs");
        const CG = await import("/systems/mta20/module/apps/cogm.mjs");
        const U = await import("/systems/mta20/module/ai/session-usage.mjs");
        const kept = keepTier(), key = game.settings.get("mta20", "aiApiKey");
        const s = k => game.settings.get("mta20", k);
        const sidebars = async () => { for (const d of [ui.scenes, ui.journal, ui.items, ui.chat]) await d.render({ force: true }); await sleep(600); };
        try {
          must(T.featureTier() === (T.TIERS[kept.featureTier] ? kept.featureTier : "custom"), `tier ${T.featureTier()} for "${kept.featureTier}"`);
          // Basic: no AI anywhere, nothing lost.
          await T.applyTier("basic"); await sleep(400);
          must(s("featureTier") === "basic" && !s("sttEnabled") && !s("aiAutoHandouts") && !s("aiVoiceAuto"), "Basic didn't set its settings");
          must(!C.aiCaps().any && !T.tierAllows("ai") && !T.tierAllows("cogm") && !T.tierAllows("stt"), "Basic still allows AI");
          must(s("aiApiKey") === key, "Basic changed the AI key");
          // Every AI service call refuses at Basic, whatever opened it (text, pictures, voices, music, sound effects, speech to text).
          const aiRefused = async (path, fn, args) => { try { await (await import(path))[fn](...args); return false; } catch (e) { return /No AI at the/.test(e.message); } };
          for (const [path, fn, args] of [["/systems/mta20/module/ai/providers.mjs", "generateStructured", [{ system: "x", prompt: "x", schema: { type: "object" }, name: "x" }]],
            ["/systems/mta20/module/ai/images.mjs", "generateImages", [{ prompt: "x" }]], ["/systems/mta20/module/ai/voice.mjs", "speak", ["x"]],
            ["/systems/mta20/module/ai/audio-gen.mjs", "generateSfx", [{ prompt: "x", seconds: 1 }]], ["/systems/mta20/module/ai/audio-gen.mjs", "generateMusic", [{ prompt: "x", seconds: 5 }]],
            ["/systems/mta20/module/ai/stt.mjs", "transcribe", [new Blob(["x"])]]]) must(await aiRefused(path, fn, args), `${fn} wasn't refused at Basic`);
          await sidebars();
          must(!ui.scenes.element.querySelector(".mta-maptest-btn") && !ui.journal.element.querySelector(".mta-journalgen-btn") && !ui.items.element.querySelector(".mta-itemgen-btn"), "an AI sidebar button is still there");
          must(ui.journal.element.querySelector(".mta-handout-btn"), "the hand-made Player handout button went too");
          must(!ui.chat.element.querySelector(".mta-prose-bar"), "the narration switches are still in chat");
          must(!U.AiCostTracker?.instance?.rendered, "the AI cost panel is still open");
          // Syrinscape isn't AI: its tool and window stay at Basic.
          { const hubApp = await game.mta20.hub(); await sleep(700);
            const hubEl = (hubApp ?? [...foundry.applications.instances.values()].find(x => /StorytellerHub/.test(x.constructor.name)))?.element;
            must(hubEl?.querySelector('[data-tool="Syrinscape"]'), "Basic hides the Syrinscape tool");
            const syrApp = new (game.settings.menus.get("mta20.syrinscapeMenu").type)(); await syrApp.render({ force: true }); await sleep(500);
            must(syrApp.element?.querySelector("[name=token]") || syrApp.element?.textContent?.includes("Syrinscape"), "the Syrinscape window didn't open at Basic");
            await syrApp.close(); await (hubApp ?? [...foundry.applications.instances.values()].find(x => /StorytellerHub/.test(x.constructor.name)))?.close?.(); }
          let refused = false; try { await CG.askCogm("Smoke test"); } catch (e) { refused = /feature tier/.test(e.message); }
          must(refused, "the co-GM answered in Basic");
          let h = await hubTools();
          must(h.has("Chase") && h.has("Chronicle") && h.has("Player handout") && h.has("Tarot") && h.has("Setup…"), "a Basic tool is missing from the hub");
          must(!h.has("Co-GM") && !h.has("AI Assistant") && !h.has("Item creator") && !h.has("Effect translator"), "an AI tool shows in the hub in Basic");
          // The Scene Builder stays: its own image, rescale, rewall and grid work without the AI.
          must(h.has("Scene builder"), "the Scene Builder (its non-AI tools) is missing at Basic");
          await h.hub.close();
          // AI-assisted: the Storyteller's AI tools, not the co-GM or speech to chat.
          await T.applyTier("assisted"); await sleep(300);
          must(!s("sttEnabled") && !s("aiAutoHandouts") && T.tierAllows("ai") && !T.tierAllows("cogm") && !T.tierAllows("stt"), "AI-assisted is wrong");
          h = await hubTools();
          if (MOCK) must(C.aiCaps().text && h.has("Item creator") && h.has("AI Assistant") && !h.has("Co-GM"), "the hub doesn't follow AI-assisted");
          await h.hub.close();
          if (MOCK) { await sidebars(); must(ui.journal.element.querySelector(".mta-journalgen-btn"), "the Journal Generator button didn't come back"); }
          // Full: everything.
          await T.applyTier("full"); await sleep(300);
          must(s("sttEnabled") && s("aiAutoHandouts") && T.tierAllows("cogm") && T.tierAllows("stt") && T.tierAllows("autoHandouts"), "Full didn't turn everything on");
          h = await hubTools();
          if (MOCK) must(h.has("Co-GM"), "no Co-GM in Full");
          await h.hub.close();
          // A tier's setting changed by hand: Custom, and nothing hidden.
          await T.applyTier("assisted"); await game.settings.set("mta20", "aiAutoHandouts", true); await sleep(500);
          must(T.featureTier() === "custom" && T.tierAllows("cogm"), `a hand-made change left the tier ${T.featureTier()}`);
          return "Basic, AI-assisted, Full and Custom";
        } finally { await putBackTier(kept); await sidebars(); }
      });

      if (MOCK) await check("AI-assisted tier: the co-GM can't be started (code, /cogm, its window, the hub), speech to chat is gone (button and key, even with a speech-to-text key), the generators and narration still work with the mock AI", async () => {
        const T = await import("/systems/mta20/module/tiers.mjs");
        const C = await import("/systems/mta20/module/ai/caps.mjs");
        const CG = await import("/systems/mta20/module/apps/cogm.mjs");
        const ST = await import("/systems/mta20/module/ai/stt.mjs");
        const G = await import("/systems/mta20/module/apps/generator.mjs");
        const N = await import("/systems/mta20/module/apps/narrate.mjs");
        const AI = ["aiProvider", "aiApiKey", "aiBaseUrl", "aiModel", "aiSttProvider", "aiSttModel", "aiSttLanguage", "aiSttKey"];
        const kept = keepTier(), keptAi = Object.fromEntries(AI.map(k => [k, game.settings.get("mta20", k)]));
        const s = k => game.settings.get("mta20", k);
        const cogmOpen = () => [...foundry.applications.instances.values()].some(a => a instanceof CG.CogmWindow && a.rendered);
        try {
          // A text and a speech-to-text key (the xAI mock), so only the tier can be what hides the co-GM and speech to chat.
          for (const [k, v] of Object.entries({ aiProvider: "grok", aiApiKey: "mock-key", aiBaseUrl: `http://localhost:${MOCK_PORT}/v1`, aiModel: "grok-4.7", aiSttProvider: "grok", aiSttKey: "mock-key", aiSttModel: "", aiSttLanguage: "en" })) await game.settings.set("mta20", k, v);
          await CG.CogmWindow.instance?.close();
          await T.applyTier("assisted"); await sleep(400);
          must(T.featureTier() === "assisted" && T.tierAllows("ai") && !T.tierAllows("cogm") && !T.tierAllows("stt"), `tier ${T.featureTier()}: AI ${T.tierAllows("ai")}, co-GM ${T.tierAllows("cogm")}, speech ${T.tierAllows("stt")}`);
          must(C.aiCaps().text, "the text AI isn't ready in AI-assisted");
          // The co-GM: refused when asked, from chat, and its window doesn't open; not in the hub.
          let refused = false; try { await CG.askCogm("Smoke test"); } catch (e) { refused = /feature tier/.test(e.message); }
          must(refused, "the co-GM answered in AI-assisted");
          CG.openCogm(); await sleep(400);
          must(!cogmOpen(), "the co-GM window opened in AI-assisted");
          must(Hooks.call("chatMessage", ui.chat, "/cogm", {}) === false, "/cogm went through to chat"); await sleep(400);
          must(!cogmOpen(), "/cogm opened the co-GM window in AI-assisted");
          const h = await hubTools();
          must(!h.hub.element.querySelector('[data-tool^="Co-GM"]'), "a Co-GM tool shows in the hub in AI-assisted");
          must(h.has("Item creator") && h.has("AI Assistant"), "the Storyteller's AI tools are missing from the hub in AI-assisted");
          await h.hub.close();
          // Speech to chat: off, not ready even with a key, no microphone button, and holding the key does nothing.
          must(!s("sttEnabled"), "speech to chat is on in AI-assisted");
          must(!ST.sttReady(), "speech to text is ready in AI-assisted");
          await ui.chat.render({ force: true }); await sleep(600);
          must(!document.querySelector("#chat-controls .mta-ptt-btn, .mta-ptt-btn"), "the microphone button is by the chat box in AI-assisted");
          const key = game.keybindings.get("mta20", "pushToTalk")?.[0]?.key ?? "Backslash";
          document.activeElement?.blur?.();
          window.dispatchEvent(new KeyboardEvent("keydown", { key: "\\", code: key, bubbles: true })); await sleep(800);
          const listening = !!document.getElementById("mta-ptt-indicator");
          window.dispatchEvent(new KeyboardEvent("keyup", { key: "\\", code: key, bubbles: true })); await sleep(300);
          must(!listening, "holding the speech-to-chat key listens in AI-assisted");
          // The generators and narration: still there, answered by the mock.
          const r = await G.aiCharacter({ type: "mage", description: "A retired stage magician" });
          must(/Vivian/.test(JSON.stringify(r ?? {})), "the Character Generator made nothing in AI-assisted");
          dice([8]);
          try { const p = go(R.rollTrait(mage, { first: "attribute.dexterity", second: "ability.athletics", direct: true })); const d = await dialog(/Roll Dice/); submit(d); await p; await sleep(400); }
          finally { CONFIG.Dice.randomUniform = realDice; }
          await N.narrate(lastMsg()); await sleep(800);
          must(game.messages.contents.slice(-3).some(m => /Vex came in low/.test(m.content)), "no narration posted in AI-assisted");
          return "co-GM refused 3 ways and not in the hub; no mic button or key; a character (Vivian Okafor) and a narration from the mock";
        } finally {
          CONFIG.Dice.randomUniform = realDice;
          await CG.CogmWindow.instance?.close();
          for (const [k, v] of Object.entries(keptAi)) if (game.settings.get("mta20", k) !== v) await game.settings.set("mta20", k, v);
          await putBackTier(kept);
          for (const d of [ui.scenes, ui.journal, ui.items, ui.chat]) await d.render({ force: true });
          await sleep(400);
        }
      });

      await check("Presets: picking a tier in the setup wizard with \"The book's core rules only\" ticked turns every optional rule off except the six on by default (Technocratic names, Merits & Flaws, the Sorcerer complications); unticked leaves them (nothing else changes)", async () => {
        const SW = await import("/systems/mta20/module/apps/setup-wizard.mjs"), OR = await import("/systems/mta20/module/rules/optional-rules.mjs");
        // Every rule with its own setting comes back too (the preset turns them all off).
        const keys = [...new Set(["featureTier", "sttEnabled", "aiAutoHandouts", "aiVoiceAuto", "lastTier", "optionalRules", "dividingSuccesses", ...Object.values(OR.BOUND).map(b => b.key)])];
        const kept = Object.fromEntries(keys.map(k => [k, foundry.utils.deepClone(game.settings.get("mta20", k))]));
        let w;
        try {
          const step = async (tier, ticked) => {
            await game.settings.set("mta20", "optionalRules", { archmastery: true }); await game.settings.set("mta20", "dividingSuccesses", true);
            for (const id of OR.KEPT_BY_CORE) await game.settings.set("mta20", OR.BOUND[id].key, true);
            w = new SW.SetupWizard(); await w.render({ force: true }); await sleep(600);
            w.element.querySelector(`[data-action="pick"][data-tier="${tier}"]`).click(); await sleep(400);
            const box = w.element.querySelector("[data-core-rules]"); must(box, "no core-rules box in the wizard"); box.checked = ticked;
            w.element.querySelector('[data-action="next"]').click(); await sleep(900);
            await w.close(); w = null;
            return [OR.ruleOn("archmastery"), OR.ruleOn("dividing-successes"), OR.KEPT_BY_CORE.every(id => OR.ruleOn(id))];
          };
          const off = await step("basic", true);
          must(!off[0] && !off[1], `core rules only left rules on: ${off}`);
          must(off[2] && OR.KEPT_BY_CORE.length === 6, `core rules only turned off a rule that's on by default (${OR.KEPT_BY_CORE.join(", ")})`);
          const kept2 = await step("basic", false);
          must(kept2[0] && kept2[1], `unticked turned rules off: ${kept2}`);
          return "ticked: all off but the six on by default; unticked: kept";
        } finally {
          if (w) await w.close();
          for (const [k, v] of Object.entries(kept)) await game.settings.set("mta20", k, v);
        }
      });
      await check("Setup wizard: opens on a world with no tier, steps through (Basic skips the keys), works detached, and doesn't come back after Not now; Setup… in the hub still opens it", async () => {
        const T = await import("/systems/mta20/module/tiers.mjs");
        const W = await import("/systems/mta20/module/apps/setup-wizard.mjs");
        const AS = await import("/systems/mta20/module/ai/settings.mjs");
        const kept = keepTier();
        const until = async (f, what) => { for (let i = 0; i < 100; i++) { if (f()) return; await sleep(100); } throw new Error(what); };
        const wiz = () => foundry.applications.instances.get("mta20-setup-wizard");
        const step = () => Number(wiz()?.element?.querySelector(".mta-wizard")?.dataset.step);
        const click = sel => { const el = wiz().element.querySelector(sel); if (!el) throw new Error(`no ${sel} at step ${step()}`); el.click(); };
        try {
          await wiz()?.close();
          await game.settings.set("mta20", "featureTier", ""); await game.settings.set("mta20", "setupWizardDismissed", false); await game.settings.set("mta20", "welcomeShown", true);
          must(W.shouldShowWizard(), "the wizard wouldn't show on a world with no tier");
          // At load it comes up by itself (in place of the welcome guide).
          await AS.maybeShowWelcome(); await until(() => wiz()?.rendered, "the wizard didn't open at load");
          const app = wiz();
          await app.detachWindow(); await until(() => app.element?.ownerDocument !== document, "the wizard didn't move to its own window");
          must(step() === 1 && app.element.querySelectorAll("[data-action=pick]").length === 4 && app.element.querySelector("[data-action=next]").disabled, "step 1 is wrong");
          must(/own key/.test(app.element.textContent) && /Free/.test(app.element.textContent), "step 1 doesn't say what each tier costs");
          click("[data-tier=assisted]"); await until(() => app.element.querySelector("[data-tier=assisted].active"), "picking a tier didn't show");
          must(app.element.querySelector("[data-tier-changes]"), "no note of what the tier changes");
          click("[data-action=next]"); await until(() => step() === 2, "no step 2 (AI keys)");
          must(T.featureTier() === "assisted" && !W.shouldShowWizard(), "the tier wasn't chosen");
          click("[data-action=ai]"); await until(() => foundry.applications.instances.get("mta20-ai-settings")?.rendered, "the AI settings didn't open");
          await foundry.applications.instances.get("mta20-ai-settings").close();
          click("[data-action=next]"); await until(() => step() === 3, "no step 3 (PDFs)");
          click("[data-action=library]"); await until(() => foundry.applications.instances.get("mta20-pdf-library")?.rendered, "the PDF library didn't open");
          await foundry.applications.instances.get("mta20-pdf-library").close();
          click("[data-action=next]"); await until(() => step() === 4, "no step 4 (done)");
          must(app.element.querySelectorAll("[data-action=try]").length >= 3, "nothing to try first");
          must(app.element.ownerDocument !== document, "the wizard left its own window");
          click("[data-action=back]"); await until(() => step() === 3, "Back didn't go back");
          click("[data-action=next]"); await until(() => step() === 4, "Next didn't come back to step 4");
          click("[data-action=finish]"); await until(() => !wiz()?.rendered, "Finish didn't close it");
          // Basic has no AI keys step.
          await W.openSetupWizard(); await until(() => wiz()?.rendered, "the wizard didn't open again");
          click("[data-tier=basic]"); await sleep(200); click("[data-action=next]"); await until(() => step() === 3, "Basic didn't skip the keys");
          must(T.featureTier() === "basic", "Basic wasn't chosen");
          await wiz().close(); await until(() => !wiz()?.rendered, "it didn't close");
          // Not now: never by itself again, but Setup… in the hub still has it.
          await game.settings.set("mta20", "featureTier", ""); await game.settings.set("mta20", "setupWizardDismissed", false);
          await W.openSetupWizard(); await until(() => wiz()?.rendered, "the wizard didn't open for Not now");
          click("[data-action=notNow]"); await until(() => !wiz()?.rendered, "Not now didn't close it");
          must(game.settings.get("mta20", "setupWizardDismissed") && !W.shouldShowWizard(), "Not now didn't stick");
          await AS.maybeShowWelcome(); await sleep(800);
          must(!wiz()?.rendered, "the wizard came back after Not now");
          const h = await hubTools();
          h.hub.element.querySelector('[data-tool="Setup…"]').click(); await until(() => wiz()?.rendered, "Setup… in the hub didn't open it");
          await wiz().close(); await h.hub.close();
          // The small Feature tier window in System Settings.
          const menu = new (game.settings.menus.get("mta20.featureTierMenu").type)(); await menu.render({ force: true }); await sleep(400);
          must(menu.element.querySelectorAll("[data-action=pick]").length === 4, "the Feature tier window is empty");
          await menu.close();
          return "at load, 4 steps detached, Basic 3, Not now sticks, Setup… reopens";
        } finally { await putBackTier(kept); }
      });

      await check("What players can see (Storyteller tools): the privacy model in short, with live warnings for file browsing, speech to chat and voice learning", async () => {
        const Hub = await import("/systems/mta20/module/apps/st-hub.mjs");
        const ST = await import("/systems/mta20/module/gm-store.mjs");
        const kept = { stt: game.settings.get("mta20", "sttEnabled"), learn: game.settings.get("mta20", "voiceLearn") };
        const until = async (f, what) => { for (let i = 0; i < 60; i++) { if (f()) return; await sleep(100); } throw new Error(what); };
        let user = null, hub = null;
        const panel = () => hub.element.querySelector("[data-privacy]");
        try {
          await game.settings.set("mta20", "sttEnabled", false); await game.settings.set("mta20", "voiceLearn", false);
          hub = await Hub.openHub(); await sleep(500);
          await hub.detachWindow(); await until(() => hub.element?.ownerDocument !== document, "the hub didn't move to its own window");
          const t = panel()?.textContent ?? "";
          must(/What players can see/.test(t) && /Sent to every browser anyway/.test(t) && /console/.test(t) && /Sent to you alone/.test(t) && /speech-to-chat recording/.test(t) && /Browse files/.test(t), "the panel's summary is missing");
          must(!panel().querySelector("[data-check=stt], [data-check=voiceLearn]"), "a warning shows with speech to chat and voice learning off");
          must(Hub.privacyChecks().length === panel().querySelectorAll("[data-check]:not([data-check=none])").length, "the badge and the checks disagree");
          // Each live check turns on.
          user = await User.implementation.create({ name: "Smoke Test Browser", role: CONST.USER_ROLES.TRUSTED });
          await game.settings.set("mta20", "sttEnabled", true); await game.settings.set("mta20", "voiceLearn", true);
          await until(() => panel()?.querySelector("[data-check=stt]") && panel()?.querySelector("[data-check=voiceLearn]"), "the speech to chat and voice learning warnings didn't show");
          if (user.can("FILES_BROWSE")) await until(() => ST.browsingPlayers().includes(user.name) && panel()?.querySelector("[data-check=browse]")?.textContent.includes(user.name), "the player who may browse files isn't named");
          must(panel().querySelector("[data-privacy-badge]"), "no warning badge");
          await hub.attachWindow(); await until(() => hub.element?.ownerDocument === document, "the hub didn't come back");
          return `${Hub.privacyChecks().map(c => c.id).join(", ")}; detached and back`;
        } finally {
          await user?.delete();
          await game.settings.set("mta20", "sttEnabled", kept.stt); await game.settings.set("mta20", "voiceLearn", kept.learn);
          await hub?.close();
        }
      });

      /* ---------------- Advanced settings ---------------- */
      const ADV_UNTIL = async (f, what) => { for (let i = 0; i < 80; i++) { if (await f()) return; await sleep(100); } throw new Error(what); };
      const keepSettings = keys => Object.fromEntries(keys.map(k => [k, foundry.utils.deepClone(game.settings.get("mta20", k))]));
      const putBack = async kept => { for (const [k, v] of Object.entries(kept)) if (JSON.stringify(game.settings.get("mta20", k)) !== JSON.stringify(v)) await game.settings.set("mta20", k, v); };

      await check("Advanced settings: a closed Advanced fold in AI Assistant → Speech to text, and one Advanced settings window (System Settings and the Storyteller tools) with a fieldset per feature; defaults shown, typed values clamped, Reset to default; works detached; not a tier setting", async () => {
        const A = await import("/systems/mta20/module/advanced.mjs");
        const { AiSettingsApp } = await import("/systems/mta20/module/ai/settings.mjs");
        const Hub = await import("/systems/mta20/module/apps/st-hub.mjs");
        const kept = keepSettings(["advSttPerMinute", "advVoiceSure", "advChaseLegs", "advFilmTrailerSeconds", "advStyleFilm"]);
        const tier = keepTier();
        let ai = null, app = null, hub = null;
        try {
          // The defaults are today's values.
          const D = k => JSON.stringify(A.ADVANCED[k].default);
          must(D("advSttPerMinute") === "8" && D("advSttAtOnce") === "1" && D("advSttMaxSeconds") === "30" && D("advVoiceSure") === "0.86" && D("advVoiceMargin") === "0.04" && D("advVoiceMaybe") === "0.75"
            && D("advVoiceMinLines") === "3" && D("advVoiceKeep") === "20" && D("advChaseLegs") === "4" && D("advChaseFootDiff") === "6" && D("advChaseVehicleDiff") === "6"
            && D("advFilmTrailerSeconds") === '{"lo":60,"hi":90}' && D("advFilmEpisodeShots") === '{"lo":14,"hi":24}' && D("advRumours") === '{"lo":3,"hi":6}' && D("advBookMedium") === "1500", "a default isn't today's value");
          const T = await import("/systems/mta20/module/tiers.mjs");
          must(!Object.values(T.TIERS).some(t => Object.keys(t.settings).some(k => k in A.ADVANCED)), "an advanced setting is a tier setting");
          // AI Assistant → Speech to text: the Advanced fold, closed, with its defaults.
          ai = new AiSettingsApp(); await ai.render(true); await sleep(1000);
          const fold = ai.element.querySelector("details[data-stt] details[data-advanced=stt]");
          must(fold && !fold.open, "no closed Advanced fold in Speech to text");
          must(fold.querySelector("[name=advSttPerMinute]") && fold.querySelector("[name=advVoiceSure]") && fold.querySelector("[name=advVoiceKeep]"), "the speech-to-chat or voice-learning fields are missing");
          must(/Default 8 · 1 to 30/.test(fold.querySelector("[data-adv-field=advSttPerMinute] [data-adv-default]")?.textContent ?? ""), "the default isn't shown");
          // Typed out of bounds: shown clamped, saved clamped.
          const per = fold.querySelector("[name=advSttPerMinute]"); per.value = "99"; per.dispatchEvent(new Event("change", { bubbles: true }));
          must(per.value === "30", `typed 99, shows ${per.value}`);
          const sure = fold.querySelector("[name=advVoiceSure]"); sure.value = "0.9"; sure.dispatchEvent(new Event("change", { bubbles: true }));
          ai.element.requestSubmit(); await ADV_UNTIL(() => game.settings.get("mta20", "advSttPerMinute") === 30 && game.settings.get("mta20", "advVoiceSure") === 0.9, "the fold's values weren't saved");
          // Reset to default: saved at once, the field shows it.
          ai = new AiSettingsApp(); await ai.render(true); await sleep(800);
          ai.element.querySelector("[data-action=advReset][data-key=advSttPerMinute]").click();
          await ADV_UNTIL(() => game.settings.get("mta20", "advSttPerMinute") === 8 && ai.element.querySelector("[name=advSttPerMinute]").value === "8", "Reset to default didn't put 8 back");
          await ai.close(); ai = null;
          // The window: in System Settings, and in the Storyteller tools.
          must(game.settings.menus.get("mta20.advancedMenu")?.type === A.AdvancedSettingsApp, "no Advanced settings in System Settings");
          hub = await Hub.openHub(); await sleep(500);
          const btn = hub.element.querySelector('[data-tool="Advanced settings"]'); must(btn, "no Advanced settings in the Storyteller tools");
          btn.click(); await ADV_UNTIL(() => foundry.applications.instances.get("mta20-advanced")?.rendered, "the Advanced settings window didn't open");
          app = foundry.applications.instances.get("mta20-advanced"); await hub.close(); hub = null;
          must(A.WINDOW_GROUPS.every(g => app.element.querySelector(`fieldset[data-adv-group=${g}]`)), "a feature's fieldset is missing");
          // Detached, on another monitor: clamping, saving and Reset to default still work there.
          await app.detachWindow(); await ADV_UNTIL(() => app.element?.ownerDocument !== document, "the window didn't move to its own window");
          await sleep(400);
          const q = n => app.element.querySelector(`[name="${n}"]`);
          q("advChaseLegs").value = "99"; q("advChaseLegs").dispatchEvent(new Event("change", { bubbles: true }));
          must(q("advChaseLegs").value === "8", `legs typed 99 show ${q("advChaseLegs").value}`);
          q("advFilmTrailerSeconds.lo").value = "100"; q("advFilmTrailerSeconds.hi").value = "70"; q("advFilmTrailerSeconds.hi").dispatchEvent(new Event("change", { bubbles: true }));
          must(q("advFilmTrailerSeconds.lo").value === "70" && q("advFilmTrailerSeconds.hi").value === "100", "a range typed backwards isn't put in order");
          q("advStyleFilm").value = "Static, contemplative.";
          app.element.requestSubmit();
          await ADV_UNTIL(() => game.settings.get("mta20", "advChaseLegs") === 8 && game.settings.get("mta20", "advFilmTrailerSeconds").lo === 70 && game.settings.get("mta20", "advStyleFilm") === "Static, contemplative.", "the detached window didn't save");
          for (const k of ["advChaseLegs", "advFilmTrailerSeconds", "advStyleFilm"]) app.element.querySelector(`[data-action=advReset][data-key=${k}]`).click();
          await ADV_UNTIL(() => A.isDefault("advChaseLegs") && A.isDefault("advFilmTrailerSeconds") && A.isDefault("advStyleFilm") && q("advChaseLegs").value === "4" && q("advFilmTrailerSeconds.lo").value === "60" && q("advStyleFilm").value === "", "Reset to default didn't work detached");
          await app.attachWindow(); await ADV_UNTIL(() => app.element?.ownerDocument === document, "the window didn't come back");
          // Not a tier setting: changing one keeps the world's tier.
          await game.settings.set("mta20", "featureTier", "assisted");
          await A.setAdvanced("advChaseLegs", 5); await sleep(400);
          must(game.settings.get("mta20", "featureTier") === "assisted", "changing an advanced setting turned the world custom");
          return "fold closed, clamped, saved, reset; window from the hub, detached and back; the tier kept";
        } finally {
          for (const w of [ai, hub, app]) await w?.close().catch(() => {});
          await putBack(kept); await putBackTier(tier);
        }
      });

      await check("Advanced settings: the speech-to-chat limits change what answerRequest allows", async () => {
        const V = await import("/systems/mta20/module/apps/voice-input.mjs");
        const kept = keepSettings(["advSttPerMinute", "advSttAtOnce", "advSttMaxSeconds"]), tier = keepTier();
        const clip = { type: "audio/webm", seconds: 1, data: btoa("\x1a\x45\xdf\xa3fake") };
        // A stand-in sender of its own, so earlier checks' recordings don't count against it.
        const user = { id: `smokeAdv${foundry.utils.randomID(6)}`, active: true };
        try {
          await game.settings.set("mta20", "advSttPerMinute", 8); await game.settings.set("mta20", "advSttAtOnce", 1);
          must(JSON.stringify(V.sttLimit()) === '{"perMinute":8,"atOnce":1}' && V.maxSeconds() === kept.advSttMaxSeconds, "the limit isn't 8 a minute, one at a time");
          await game.settings.set("mta20", "sttEnabled", true);
          await game.settings.set("mta20", "advSttPerMinute", 2);
          const limited = async () => /in a minute/.test((await V.answerRequest(clip, { user })).error ?? "");
          must(!await limited() && !await limited(), "the first two recordings were refused");
          must(await limited(), "a third recording in the minute wasn't refused with the limit at 2");
          await game.settings.set("mta20", "advSttPerMinute", 3);
          must(!await limited(), "raising the limit to 3 didn't allow a third");
          must(await limited(), "a fourth wasn't refused with the limit at 3");
          await game.settings.set("mta20", "advSttMaxSeconds", 12);
          must(V.maxSeconds() === 12, "the longest recording didn't change");
          return "2 a minute: the third refused; 3 a minute: the third allowed";
        } finally { await putBack(kept); await putBackTier(tier); }
      });

      await check("Advanced settings: voice-learning thresholds change recognition (this browser's settings)", async () => {
        const L = await import("/systems/mta20/module/apps/voice-learn.mjs");
        const kept = keepSettings(["voiceLearn", "voicePrints", "advVoiceSure", "advVoiceMaybe", "advVoiceMinLines", "advVoiceKeep"]);
        const A = await import("/systems/mta20/module/advanced.mjs");
        must(A.groupKeys("voice").every(k => A.ADVANCED[k].scope === "client"), "voice learning's thresholds aren't kept in this browser");
        // Stand-in voices, as in the voice learning check: two directions in 512 numbers, with a little noise.
        const voice = mix => Array.from({ length: 512 }, (_, i) => (i % 2 === 0 ? 1 : mix) + (Math.random() - 0.5) * 0.1);
        let mix = 0;
        L.EMBED.fn = async () => voice(mix);
        const print = () => L.voiceprint(new Blob([new Uint8Array(8)]), 3);
        try {
          await game.settings.set("mta20", "voiceLearn", true); await L.forgetVoices();
          for (let i = 0; i < 3; i++) await L.learn(mage, await print());
          const same = await print();
          must(L.recognise(same)?.sure, "three examples in the same voice aren't recognised at the defaults");
          await game.settings.set("mta20", "advVoiceMinLines", 5);
          const g = L.recognise(same); must(g && !g.sure, "needing 5 examples, 3 still gave the line");
          await game.settings.set("mta20", "advVoiceMinLines", 3);
          // A voice only half like it (about 0.7): nothing at the defaults; a suggestion with "Suggest a match" at 0.5.
          mix = 1; const half = await print();
          must(!L.recognise(half), "a half-like voice was suggested at the defaults");
          await game.settings.set("mta20", "advVoiceMaybe", 0.5);
          const h = L.recognise(half); must(h && !h.sure, `with Suggest a match at 0.5: ${JSON.stringify(h && { score: h.score, sure: h.sure })}`);
          // Kept per character: the newest only.
          mix = 0; await game.settings.set("mta20", "advVoiceKeep", 3);
          await L.learn(mage, await print()); await L.learn(mage, await print());
          must(L.known()[0]?.lines === 3, `kept ${L.known()[0]?.lines} voiceprints with the limit at 3`);
          return `sure at the defaults; not with 5 examples needed; a ${Math.round(100 * h.score)}% voice suggested at 0.5; 3 kept`;
        } finally { L.EMBED.fn = null; await L.forgetVoices(); await putBack(kept); }
      });

      await check("Advanced settings: the chase defaults apply to a new chase and a new prepared chase", async () => {
        const Ch = await import("/systems/mta20/module/apps/chase.mjs");
        const ST = await import("/systems/mta20/module/gm-store.mjs");
        const kept = keepSettings(["advChaseLegs", "advChaseFootDiff", "advChaseVehicleDiff"]);
        const hadPrep = !!Ch.chasePrep();
        let app = null;
        try {
          must(Ch.blankPrep().legCount === 4 && Ch.blankLeg().footDiff === 6 && Ch.blankLeg().vehicleDiff === 6, "the defaults aren't 4 legs at difficulty 6");
          await game.settings.set("mta20", "advChaseLegs", 6); await game.settings.set("mta20", "advChaseFootDiff", 5); await game.settings.set("mta20", "advChaseVehicleDiff", 8);
          must(Ch.blankPrep().legCount === 6 && Ch.blankLeg().footDiff === 5 && Ch.blankLeg().vehicleDiff === 8, `new prep: ${JSON.stringify(Ch.blankPrep())}, new leg: ${JSON.stringify(Ch.blankLeg())}`);
          if (canvas.scene?.getFlag("mta20", "chase")) return "set (a chase is running on this scene: the window wasn't opened)";
          app = await Ch.openChase(); await sleep(600);
          must(app.element.querySelector("form[data-setup] [name=legs]")?.value === "6", "the chase window doesn't start at 6 legs");
          if (hadPrep) return "a new chase at 6 legs (this scene already has a prepared chase: left alone)";
          // A new prepared chase, written in the window: 6 legs, and an added leg at 5 on foot and 8 in a vehicle.
          app.element.querySelector("[data-action=prepEdit]").click();
          await ADV_UNTIL(() => app.element.querySelector("form[data-prep] [name=legCount]"), "the prepared chase didn't open");
          must(app.element.querySelector("[name=legCount]").value === "6" && Ch.chasePrep()?.legCount === 6, "the new prepared chase isn't 6 legs");
          app.element.querySelector("[data-action=prepAddLeg]").click();
          await ADV_UNTIL(() => Ch.chasePrep()?.legs?.length === 1, "no leg added");
          must(Ch.chasePrep().legs[0].footDiff === 5 && Ch.chasePrep().legs[0].vehicleDiff === 8 && app.element.querySelector("[name='leg.0.vehicleDiff']")?.value === "8", `the added leg: ${JSON.stringify(Ch.chasePrep().legs[0])}`);
          return "a new chase at 6 legs; a new prepared chase at 6 legs, its leg at 5 and 8";
        } finally {
          await app?.close();
          if (!hadPrep && canvas.scene) await ST.gmSet(`chasePrep.${canvas.scene.id}`, null);
          await putBack(kept);
        }
      });

      await check("Advanced settings: house styles go after the rules (never lifting them), and rumour, trailer, episode and chapter sizes reach their instructions", async () => {
        const A = await import("/systems/mta20/module/advanced.mjs");
        const F = await import("/systems/mta20/module/apps/film.mjs");
        const C = await import("/systems/mta20/module/apps/chronicle.mjs");
        const B = await import("/systems/mta20/module/apps/book.mjs");
        const keys = ["advStyleFilm", "advStyleRumours", "advStyleBook", "advStyleNarration", "advFilmTrailerSeconds", "advFilmTrailerShots", "advFilmEpisodeShots", "advRumours", "advBookMedium"];
        const kept = keepSettings(keys);
        const realFetch = window.fetch;
        try {
          for (const k of keys) await A.resetAdvanced(k);
          // Nothing set: films as they always were; the table's prose (rumours, book chapters) gets the game's own voice, by era.
          must(F.filmSystem(F.STORY_TASK("trailer")).length === 1, "a house style block on a film with no house style");
          const rv = C.rumourSystem(), bk = B.chapterTask(true);
          must(rv.length === 2 && /^# Prose voice/.test(rv[1]) && /Mage: The Ascension \(20th Anniversary Edition\)/.test(rv[1]) && /no real-world politics/.test(rv[1]) && bk.length === 3 && /^# Prose voice/.test(bk[2]), `the built-in prose voice: rumours ${rv.length}, book ${bk.length}`);
          const era0 = game.settings.get("mta20", "era");
          try { await game.settings.set("mta20", "era", "victorian"); must(/Victorian Age: Mage: The Ascension/.test(C.rumourSystem()[1] ?? ""), "the Victorian voice in a Victorian world"); }
          finally { await game.settings.set("mta20", "era", era0); }
          must(/a 60 to 90 second trailer: 8 to 14 shots/.test(F.STORY_TASK("trailer")) && /14 to 24 shots/.test(F.STORY_TASK("episode")) && /Three to six, each/.test(C.rumourSystem()[0]), "the default sizes changed");
          // A film house style: last, marked, after the shot rules, which keep their safety lines.
          await game.settings.set("mta20", "advStyleFilm", "Static, contemplative; people may look at the camera.");
          const fs = F.filmSystem(F.STORY_TASK("trailer"));
          must(fs.length === 2 && /^# House style from the Storyteller/.test(fs[1]) && fs[1].includes("people may look at the camera") && /no real-world politics/.test(fs[1]) && /no real-world politics/.test(fs[0]), "the film house style isn't after the rules, or the rules lost a safety line");
          // Sizes: trailer, episode, rumours, a chapter's words.
          await game.settings.set("mta20", "advFilmTrailerSeconds", { lo: 45, hi: 75 }); await game.settings.set("mta20", "advFilmTrailerShots", { lo: 6, hi: 10 });
          await game.settings.set("mta20", "advFilmEpisodeShots", { lo: 10, hi: 12 }); await game.settings.set("mta20", "advRumours", { lo: 2, hi: 4 });
          await game.settings.set("mta20", "advBookMedium", 1800);
          must(/a 45 to 75 second trailer: 6 to 10 shots/.test(F.filmSystem(F.STORY_TASK("trailer"))[0]), "the trailer's size didn't reach its instructions");
          must(/10 to 12 shots of 4 to 10 seconds/.test(F.STORY_TASK("episode")), "the episode's shots didn't reach its instructions");
          must(B.chapterWords("medium") === 1800, "the chapter length didn't change");
          // Rumours: the count, and a house style that can't lift the secret-keeping.
          await game.settings.set("mta20", "advStyleRumours", "Gossip <b>overheard</b> in a Victorian club.");
          const rs = C.rumourSystem();
          must(/Two to four, each/.test(rs[0]) && /never reveal a secret plan/.test(rs[0]) && /secret the instructions above keep stays kept/.test(rs[1]) && rs[1].includes("Gossip overheard in a Victorian club.") && !/<b>/.test(rs[1]), "the rumour count or house style didn't reach the instructions safely");
          // The book: after the player-safe lines, which stay.
          await game.settings.set("mta20", "advStyleBook", "Hard-boiled first person.");
          const bt = B.chapterTask(true);
          must(bt.length === 3 && /Leave out the plan's secrets/.test(bt[1]) && /Hard-boiled first person/.test(bt[2]) && /player-safe/.test(bt[2]), "the book's house style isn't after the player-safe lines");
          // End to end: the narration house style is in the request the AI gets (the mock).
          let note = "";
          if (MOCK) {
            await game.settings.set("mta20", "advStyleNarration", "Terse, present tense.");
            const sent = [];
            window.fetch = (url, opts) => { if (String(url).includes(`localhost:${MOCK_PORT}`)) sent.push(String(opts?.body ?? "")); return realFetch(url, opts); };
            const D = await import("/systems/mta20/module/ai/describe.mjs");
            await D.writeItemDescription(knife);
            window.fetch = realFetch;
            must(sent.some(b => b.includes("House style from the Storyteller") && b.includes("Terse, present tense.")), "the narration house style isn't in the AI request");
            note = "; the narration style reached the AI request";
          }
          return `film style after the shot rules; 45-75 s in 6-10 shots; episodes 10-12; two to four rumours; chapters 1,800 words${note}`;
        } finally { window.fetch = realFetch; await putBack(kept); }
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
      /* ---------------- help (module/help): the pages can't go stale ---------------- */
      const HELP = () => import("/systems/mta20/module/help/help.mjs");
      const HELP_PAGES = () => import("/systems/mta20/module/help/pages.mjs");
      const lastText = () => { const m = game.messages.contents.at(-1); return { m, html: m?.content ?? "", text: text(m) }; };
      const until = async (f, what, n = 60) => { for (let i = 0; i < n; i++) { if (await f()) return; await sleep(150); } throw new Error(what); };
      await check("Help: every system window class has a page, and open windows and dialogs get a ? in their title bar (hub, sheet, a roll dialog, System Settings)", async () => {
        const H = await HELP(), P = await HELP_PAGES();
        // The system's ApplicationV2 subclasses, from every system module loaded so far.
        // Their exact URLs, so each import is the module already loaded (never a second copy).
        const first = new Map();
        for (const r of performance.getEntriesByType("resource")) { const path = r.name.split("?")[0]; if (/\/systems\/mta20\/(module\/.*|mta20)\.mjs$/.test(path) && !first.has(path)) first.set(path, r.name); }
        const urls = [...first.values()];
        const AppV2 = foundry.applications.api.ApplicationV2, classes = new Set();
        for (const u of urls) { let mod; try { mod = await import(u); } catch { continue; } for (const v of Object.values(mod)) if (typeof v === "function" && v.prototype instanceof AppV2) classes.add(v.name); }
        must(classes.size >= 25, `only ${classes.size} window classes found in ${urls.length} modules`);
        const noPage = [...classes].filter(c => !P.PAGES[P.CLASS_PAGES[c]]);
        must(!noPage.length, `window classes with no help page: ${noPage.join(", ")}`);
        const seen = [];
        const btn = app => app.element?.querySelector(":scope > .window-header .mta20-help-btn");
        const hub = foundry.applications.instances.get("mta20-st-hub") ?? await (await import("/systems/mta20/module/apps/st-hub.mjs")).openHub(); await sleep(500);
        must(btn(hub)?.dataset.helpPage === "hub", "no ? on the Storyteller tools"); seen.push("hub");
        btn(hub).click(); await until(() => H.HelpWindow.instance?.rendered && H.HelpWindow.instance.page === "hub", "the hub's ? didn't open its page");
        await mage.sheet.render({ force: true }); await sleep(800);
        must(btn(mage.sheet)?.dataset.helpPage === "character-sheet", "no ? on the character sheet"); seen.push("sheet"); await mage.sheet.close();
        go(game.mta20.quickRoll()); const roll = await dialog(/Dice Roller/);
        must(btn(roll)?.dataset.helpPage === "rolling", `the roll dialog's ? is ${btn(roll)?.dataset.helpPage}`); seen.push("roll dialog"); await roll.close();
        const sc = game.settings.sheet; await sc.render({ force: true }); await sleep(1200);
        must(btn(sc)?.dataset.helpPage === "settings", "no ? on System Settings"); seen.push("System Settings"); await sc.close();
        await H.HelpWindow.instance?.close(); await hub.close();
        return `${classes.size} window classes, all with pages; ? on ${seen.join(", ")}`;
      });
      await check("Help: every setting, chat command, link and window the pages name exists in this world", async () => {
        const H = await HELP(), P = await HELP_PAGES();
        const bad = [];
        const marks = [];
        for (const [id, p] of Object.entries(P.PAGES)) {
          for (const k of p.settings ?? []) marks.push([id, k]);
          for (const s of [p.purpose, ...(p.steps ?? []), ...(p.sections ?? []).flatMap(x => [x.text, ...(x.list ?? [])])].filter(Boolean)) {
            for (const m of s.matchAll(/\[\[setting:([^\]|]+)/g)) marks.push([id, m[1]]);
            for (const m of s.matchAll(/\[\[page:([^\]|]+)/g)) if (!P.PAGES[m[1]]) bad.push(`${id}: page ${m[1]}`);
          }
          for (const l of p.links ?? []) if (!P.PAGES[l]) bad.push(`${id}: link ${l}`);
          // A window opened through game.mta20 must be there.
          for (const m of String(p.open ?? "").matchAll(/M\(\)\.(\w+)/g)) if (typeof game.mta20[m[1]] !== "function" && typeof game.mta20[m[1]] !== "object") bad.push(`${id}: game.mta20.${m[1]}`);
        }
        for (const [id, k] of marks) {
          if (!game.settings.settings.has(`mta20.${k}`) && !game.settings.menus.has(`mta20.${k}`)) { bad.push(`${id}: setting ${k}`); continue; }
          const i = H.settingInfo(k); if (!i?.name || /^MTA20\./.test(i.name) || i.name === k) bad.push(`${id}: ${k} has no name`);
        }
        // Each command is handled: the patterns of the chatMessage hooks in the system's loaded code.
        const urls = [...new Set(performance.getEntriesByType("resource").map(r => r.name.split("?")[0]).filter(u => /\/systems\/mta20\/(module\/.*|mta20)\.mjs$/.test(u)))];
        const res = [];
        for (const u of urls) for (const m of (await (await fetch(u)).text()).matchAll(/\/\^\\\/((?:\\.|[^/\n])*)\/([a-z]*)/g)) { try { res.push(new RegExp(`^\\/${m[1]}`, m[2])); } catch { /* not one */ } }
        for (const c of P.COMMANDS) if (!res.some(r => r.test(`${c.cmd} x`))) bad.push(`command ${c.cmd} isn't handled`);
        // Every config setting of the system has a plain explanation under it.
        for (const s of game.settings.settings.values()) if (s.namespace === "mta20" && s.config && (!s.hint || /^MTA20\./.test(game.i18n.localize(s.hint)))) bad.push(`setting ${s.key} has no hint`);
        must(!bad.length, bad.slice(0, 8).join("; "));
        return `${Object.keys(P.PAGES).length} pages, ${marks.length} setting names, ${P.COMMANDS.length} commands`;
      });
      await check("Help: /help lists by feature tier and by role; /help chase opens the chase window and its page", async () => {
        const H = await HELP(), C = await import("/systems/mta20/module/apps/chase.mjs"), T = await import("/systems/mta20/module/tiers.mjs");
        const kept = keepTier();
        try {
          await T.applyTier("basic"); await sleep(300);
          await H.helpCommand(""); await sleep(400);
          let { html } = lastText();
          must(/data-help-index/.test(html) && html.includes("<code>/chase</code>") && !html.includes("<code>/cogm</code>") && !html.includes("<code>/cost</code>"), "Basic's /help lists an AI command, or misses /chase");
          must(!/data-mta-help="(cogm|generator|ai-settings)"/.test(html), "Basic's /help lists an AI window");
          await H.postHelpIndex({ isGM: false }); await sleep(400); html = lastText().html;
          must(!html.includes("<code>/chase</code>") && !html.includes("<code>/st</code>") && html.includes("<code>/rule</code>") && html.includes('data-mta-help="player-guide"'), "a player's /help is wrong");
          await T.applyTier("full"); await sleep(300);
          await H.helpCommand(""); await sleep(400); html = lastText().html;
          must(html.includes("<code>/cogm</code>"), "Full's /help has no /cogm");
          await ui.chat.processMessage("/help chase");
          await until(() => C.ChaseApp.instance?.rendered && H.HelpWindow.instance?.page === "chase", "/help chase didn't open the chase window and its page");
          // A chat link opens the page and its window too.
          await C.ChaseApp.instance.close(); await H.HelpWindow.instance.close(); await sleep(300);
          const a = document.createElement("a"); a.dataset.mtaHelp = "chase"; a.dataset.mtaHelpOpen = ""; document.body.append(a); a.click(); a.remove();
          await until(() => C.ChaseApp.instance?.rendered && H.HelpWindow.instance?.page === "chase", "a help link didn't open the chase window and its page");
          return "Basic: no AI commands or windows; players: no Storyteller commands, the player guide; Full: /cogm; /help chase opens both";
        } finally { await C.ChaseApp.instance?.close(); await H.HelpWindow.instance?.close(); await putBackTier(kept); }
      });
      await check("Help: with AI, /help <question> answers from the pages (mock) and links the page used; without AI (Basic) the keyword search answers, with no AI request", async () => {
        const H = await HELP(), T = await import("/systems/mta20/module/tiers.mjs");
        const kept = keepTier(), realFetch = window.fetch;
        let asked = 0;
        window.fetch = (url, o) => { if (new RegExp(`localhost:${MOCK_PORT}|api\\.`).test(String(url))) asked++; return realFetch(url, o); };
        try {
          const q = "how do I run a chase with cars?";
          let note = "";
          if (MOCK) {
            await T.applyTier("full"); await sleep(300);
            const r = await H.helpCommand(q); await sleep(400);
            must(r.answered && r.page === "chase", `the AI answer: ${JSON.stringify(r)}`);
            const { html } = lastText();
            must(/data-help-answer/.test(html) && /Mock help answer from the chase page/.test(html) && html.includes('data-mta-help="chase"'), "the answer card doesn't show the answer and link its page");
            must(asked >= 1, "no AI request was made"); note = "mock answer linked to the chase page; ";
          }
          await T.applyTier("basic"); await sleep(300);
          asked = 0;
          const r = await H.helpCommand(q); await sleep(400);
          must(r.results?.[0] === "chase", `Basic's search: ${JSON.stringify(r)}`);
          must(asked === 0, `Basic made ${asked} AI request(s)`);
          const { html } = lastText();
          must(/data-help-search/.test(html) && html.includes('data-mta-help="chase"') && !/data-help-answer/.test(html), "Basic's answer isn't the keyword search");
          return `${note}Basic: keyword search, no AI request`;
        } finally { window.fetch = realFetch; await putBackTier(kept); }
      });
      await check("Help: a first-time tip shows once per user; Don't show again and the setting turn tips off", async () => {
        const wasOn = game.settings.get("mta20", "helpTips"), wasSeen = game.user.getFlag("mta20", "tipsSeen")?.ledger;
        const L = await import("/systems/mta20/module/apps/ledger.mjs");
        const unsee = () => game.user.update({ "flags.mta20.tipsSeen.ledger": false });
        const open = async () => { const app = new L.RealityLedger(); await app.render({ force: true }); await sleep(700); return app; };
        const tip = app => app.element.querySelector(':scope > .mta20-help-tip[data-tip="ledger"]');
        try {
          await game.settings.set("mta20", "helpTips", true); await unsee(); await sleep(200);
          let app = await open();
          must(tip(app), "no tip the first time"); must(game.user.getFlag("mta20", "tipsSeen")?.ledger, "the tip wasn't remembered for this user");
          await app.close(); await sleep(300);
          app = await open(); must(!tip(app), "the tip showed a second time"); await app.close(); await sleep(300);
          await unsee(); app = await open(); must(tip(app), "no tip after it was forgotten");
          tip(app).querySelector("[data-tip-off]").click(); await sleep(400);
          must(!tip(app) && game.settings.get("mta20", "helpTips") === false, "Don't show again didn't turn tips off");
          await app.close(); await sleep(300);
          await unsee(); app = await open(); must(!tip(app), "a tip showed with tips off"); await app.close();
          return "once per user; Don't show again; off means off";
        } finally {
          await game.settings.set("mta20", "helpTips", wasOn);
          await game.user.update({ "flags.mta20.tipsSeen.ledger": !!wasSeen });
        }
      });
      await check("Help: the settings search filters System Settings (the Mage tab) and Advanced settings", async () => {
        const sc = game.settings.sheet; await sc.render({ force: true }); await sleep(1500);
        try {
          const sys = sc.element.querySelector('section[data-category="system"]');
          const input = sys?.querySelector(".mta20-setting-find input"); must(input, "no search box in the Mage tab");
          const row = k => sys.querySelector(`[name="mta20.${k}"]`)?.closest(".form-group");
          input.value = "cursor"; input.dispatchEvent(new Event("input", { bubbles: true })); await sleep(200);
          must(row("mageCursor") && !row("mageCursor").classList.contains("mta20-find-hidden"), "the cursor setting was hidden");
          must(row("sceneColor")?.classList.contains("mta20-find-hidden"), "the scene colour setting still shows for 'cursor'");
          input.value = ""; input.dispatchEvent(new Event("input", { bubbles: true })); await sleep(200);
          must(!sys.querySelector(".form-group.mta20-find-hidden"), "clearing the search left settings hidden");
        } finally { await sc.close(); }
        const A = await import("/systems/mta20/module/advanced.mjs"); const adv = new A.AdvancedSettingsApp(); await adv.render({ force: true }); await sleep(800);
        try {
          const input = adv.element.querySelector(".mta20-setting-find input"); must(input, "no search box in Advanced settings");
          input.value = "chase"; input.dispatchEvent(new Event("input", { bubbles: true })); await sleep(200);
          const shown = [...adv.element.querySelectorAll("[data-adv-group]")].filter(f => !f.classList.contains("mta20-find-hidden")).map(f => f.dataset.advGroup);
          must(shown.includes("chase") && shown.length < 9, `groups shown for 'chase': ${shown.join(", ")}`);
          await adv.render(); await sleep(500);
          must(adv.element.querySelector(".mta20-setting-find input").value === "chase" && adv.element.querySelector('[data-adv-group="book"]').classList.contains("mta20-find-hidden"), "the search was lost when the window redrew");
          return `System Settings and Advanced settings (groups for 'chase': ${shown.join(", ")})`;
        } finally { await adv.close(); }
      });
      await check("Help: a tier's setting shows what the tier recommends; Reset to tier default puts it back, and the world back on its tier", async () => {
        const T = await import("/systems/mta20/module/tiers.mjs");
        const kept = keepTier(), sc = game.settings.sheet;
        try {
          await T.applyTier("full"); await sleep(300);
          await sc.render({ force: true }); await sleep(1500);
          let mark = sc.element.querySelector('[data-tier-mark="sttEnabled"]');
          must(mark && /Full/.test(mark.textContent) && !mark.querySelector("[data-tier-reset]"), "no Full mark (or a reset button while it matches)");
          await sc.close();
          await game.settings.set("mta20", "sttEnabled", false);
          await until(() => T.featureTier() === "custom" && game.settings.get("mta20", "lastTier") === "full", "a hand-made change didn't make the world Custom (last tier Full)");
          await sc.render({ force: true }); await sleep(1500);
          mark = sc.element.querySelector('[data-tier-mark="sttEnabled"]');
          const reset = mark?.querySelector("[data-tier-reset]"); must(reset, "no Reset to tier default");
          reset.click();
          await until(() => game.settings.get("mta20", "sttEnabled") === true && T.featureTier() === "full", "Reset to tier default didn't put the setting and the tier back");
          await sleep(300);
          must(sc.element.querySelector('[name="mta20.sttEnabled"]').checked, "the window doesn't show the reset value");
          return "Full: on; Custom by hand → Reset → Full again";
        } finally { await sc.close(); await putBackTier(kept); }
      });
      await check("Help: the Help window works detached (links, Back and search in its own window)", async () => {
        const H = await HELP();
        const app = await H.openHelp("chase"); await sleep(600);
        const away = () => app.element && app.element.ownerDocument !== document;
        try {
          await app.detachWindow(); await until(away, "the Help window didn't move to its own window");
          await sleep(400);
          app.element.querySelector('[data-action="page"][data-page="combat"]').click();
          await until(() => app.page === "combat" && app.element.querySelector('[data-help-page="combat"]'), "a link didn't work in the detached window");
          must(away(), "it came back to the main window");
          app.element.querySelector('[data-action="back"]').click();
          await until(() => app.page === "chase", "Back didn't work in the detached window");
          const s = app.element.querySelector("[data-help-search]"); s.value = "tarot"; s.dispatchEvent(new Event("input", { bubbles: true })); await sleep(200);
          must(app.element.querySelector('[data-help-results] [data-page="tarot"]'), "the search didn't work in the detached window");
          await app.attachWindow(); await until(() => app.element?.ownerDocument === document, "the Help window didn't come back");
          return "links, Back and search";
        } finally { await app.close().catch(() => {}); }
      });
      await check("The Storyteller tools control opens the window when clicked, with a scene and without one (Foundry ignores control clicks while the canvas isn't ready)", async () => {
        const H = await import("/systems/mta20/module/apps/st-hub.mjs");
        const hubOpen = () => [...foundry.applications.instances.values()].find(a => a instanceof H.StorytellerHub && a.rendered);
        const closeHub = async () => { for (const a of [...foundry.applications.instances.values()]) if (a instanceof H.StorytellerHub) await a.close(); };
        const out = [];
        try {
          await closeHub();
          ui.controls.activate({ control: "tokens" }); await sleep(400);
          let btn = document.querySelector('#scene-controls button.tool[data-tool="mtaHub"]'); must(btn, "no Storyteller tools control");
          btn.click(); for (let i = 0; i < 30 && !hubOpen(); i++) await sleep(100);
          must(hubOpen(), "clicking the control (canvas ready) didn't open the window"); out.push("with a scene"); await closeHub();
          // No canvas: the control's own click opens it.
          Object.defineProperty(canvas, "ready", { value: false, configurable: true });
          try { btn = document.querySelector('#scene-controls button.tool[data-tool="mtaHub"]'); btn.click(); for (let i = 0; i < 30 && !hubOpen(); i++) await sleep(100); }
          finally { delete canvas.ready; }
          must(hubOpen(), "clicking the control with no canvas didn't open the window"); out.push("without a canvas");
          return out.join(", ");
        } finally { await closeHub(); }
      });
      await check("Remove imported (no AI): what came from a compendium module is listed (not the Storyteller's own), changed in play is marked, unticked ones stay, the rest is deleted; the window opens from the Storyteller tools", async () => {
        const RI = await import("/systems/mta20/module/apps/remove-imported.mjs");
        const pack = game.packs.find(p => p.metadata.packageName === "mta-compendium" && p.documentName === "Item");
        if (!pack) return "no compendium module this run (the Adventure path is tested against RTWT separately)";
        const made = [];
        try {
          const idx = [...await pack.getIndex()].slice(0, 2);
          const a = await game.items.importFromCompendium(pack, idx[0]._id), b = await game.items.importFromCompendium(pack, idx[1]._id);
          const mine = await Item.implementation.create({ name: "Smoke Remove Mine", type: "gear" }); made.push(a, b, mine);
          // A story bible that came from the source goes with it; a recap the AI wrote in play inside its folder doesn't.
          const src = "Compendium.mta-compendium.smoke-fake.";
          const folder = await Folder.implementation.create({ name: "Smoke Remove Source Folder", type: "JournalEntry", _stats: { compendiumSource: `${src}Folder.smokeFolder00001` } });
          const bible = await JournalEntry.implementation.create({ name: "Smoke Remove Shipped Bible", folder: folder.id, flags: { mta20: { storyBible: true } }, _stats: { compendiumSource: `${src}JournalEntry.smokeBible000001` } });
          const recap = await JournalEntry.implementation.create({ name: "Smoke Remove AI Recap", folder: folder.id, flags: { mta20: { recap: { to: 1 } } } });
          made.push(bible, recap, folder);
          b.updateSource({ "_stats.modifiedTime": (b._stats.createdTime ?? Date.now()) + 120000 });   // as if edited in play
          const found = await RI.scan("mta-compendium");
          const got = id => found.entries.find(e => e.id === id);
          must(got(a.id) && got(b.id), "the imported items aren't listed");
          must(!got(mine.id), "the Storyteller's own item is listed");
          must(got(b.id).changed && !got(a.id).changed, "changed in play isn't marked");
          must(got(bible.id)?.ticked, "the source's own story bible isn't ticked");
          must(got(recap.id) && !got(recap.id).ticked && got(recap.id).note === "memory", "the AI's recap inside the source's folder isn't listed unticked");
          for (const e of found.entries) e.ticked = e.id === a.id;   // only the first
          await RI.removeFound(found);
          must(!game.items.get(a.id) && game.items.get(b.id) && game.items.get(mine.id), "the delete didn't keep the unticked and the Storyteller's own");
          const w = await RI.openRemoveImported(); await sleep(500);
          must(w?.rendered && w.element.querySelector("[data-ri-source]"), "the window didn't open");
          await w.close();
          return `listed ${found.entries.length} from mta-compendium; changed marked; unticked kept; own kept`;
        } finally {
          await Item.implementation.deleteDocuments(made.filter(d => d.documentName === "Item").map(d => d.id).filter(id => game.items.get(id))).catch(() => {});
          await JournalEntry.implementation.deleteDocuments(made.filter(d => d.documentName === "JournalEntry").map(d => d.id).filter(id => game.journal.get(id))).catch(() => {});
          for (const f of made.filter(d => d.documentName === "Folder")) if (game.folders.get(f.id)) await f.delete().catch(() => {});
          await RI.RemoveImportedApp.instance?.close();
        }
      });
      await check("Long lists stay usable: Remove imported with 120 entries scrolls its list, keeps Delete in view and names the types; the pregens confirmation with many characters keeps its button in view", async () => {
        const RI = await import("/systems/mta20/module/apps/remove-imported.mjs");
        const P = await import("/systems/mta20/module/apps/pregens.mjs");
        const types = ["Actor", "Item", "JournalEntry", "Scene"];
        const entries = Array.from({ length: 120 }, (_, i) => ({ uuid: `Fake.${i}`, id: `fake${i}`, type: types[i % 4], name: `Smoke Long Entry ${i} with a fairly long name`, how: "link", changed: i % 7 === 0, ticked: true, note: i % 11 === 0 ? "memory" : "" }));
        const w = await RI.openRemoveImported(); w.found = { entries, folders: [], tokens: [], advFolders: [] }; w.setPosition({ height: 520 }); await w.render(); await sleep(500);
        const out = [];
        try {
          const list = w.element.querySelector("[data-ri-list]"), del = w.element.querySelector('[data-action="remove"]');
          must(list && list.scrollHeight > list.clientHeight + 10, `the list doesn't scroll (${list?.scrollHeight} / ${list?.clientHeight})`);
          const win = w.element.getBoundingClientRect(), b = del?.getBoundingClientRect();
          must(b && b.bottom <= win.bottom + 1 && b.top >= win.top, "the Delete button isn't in the window's visible area");
          const heads = [...w.element.querySelectorAll(".mta-ri-group summary b")].map(x => x.textContent.trim());
          must(heads.length === 4 && !heads.some(h => ["JournalEntry", "Actor", "Item", "Scene"].includes(h)), `type headings not localized: ${heads}`);
          const row = w.element.querySelector(".mta-ri-row"); must(row && getComputedStyle(row).display === "flex" && row.firstElementChild?.matches("input"), "an entry isn't its own row with the box first");
          out.push(`remove imported: scrolls, Delete in view, ${heads.join("/")}`);
        } finally { await w.close(); }
        // The pregens confirmation with many characters (Show all opened).
        const many = Array.from({ length: 60 }, (_, i) => ({ uuid: `Fake.p${i}`, id: `p${i}`, name: `Smoke Long Pregen ${i}`, img: "", source: "test", inWorld: null }));
        const pr = P.confirmPregens({ found: many });
        let d = null; for (let i = 0; i < 60 && !d; i++) { d = [...foundry.applications.instances.values()].find(a => a.rendered && a.element?.classList.contains("mta-pregens-dialog")); if (!d) await sleep(100); }
        try {
          must(d, "no pregens confirmation");
          d.element.querySelector(".mta-pregen-all")?.setAttribute("open", ""); await sleep(300);
          const ok = d.element.querySelector('button[data-action="ok"]').getBoundingClientRect();
          must(ok.bottom <= window.innerHeight + 1 && ok.top >= 0, "the pregens confirmation's button is off screen");
          const lst = d.element.querySelector(".mta-pregen-list"); must(lst.scrollHeight > lst.clientHeight, "the pregens list doesn't scroll");
          out.push("pregens: list scrolls, button on screen");
        } finally { d?.close(); await pr.catch(() => null); }
        return out.join("; ");
      });
      await check("Help: the Storyteller tools find a feature and open its window; first steps tick themselves from the world, and by hand", async () => {
        const C = await import("/systems/mta20/module/apps/chase.mjs");
        const was = foundry.utils.deepClone(game.settings.get("mta20", "helpChecklist")), tier0h = game.settings.get("mta20", "featureTier");
        const hub = await (await import("/systems/mta20/module/apps/st-hub.mjs")).openHub(); await sleep(600);
        try {
          const input = hub.element.querySelector("[data-help-find]"); must(input, "no What can I do here?");
          input.value = "chase"; input.dispatchEvent(new Event("input", { bubbles: true }));
          await until(() => hub.element.querySelector('[data-found="chase"]'), "the search didn't offer the chase");
          hub.element.querySelector('[data-found="chase"]').click();
          await until(() => C.ChaseApp.instance?.rendered, "the result didn't open the chase window");
          await C.ChaseApp.instance.close();
          const tier = hub.element.querySelector('[data-step-tick="tier"]');
          must(tier && (!game.settings.get("mta20", "featureTier") || (tier.checked && tier.disabled)), "the tier step doesn't follow the world");
          const roll = hub.element.querySelector('[data-step-tick="roll"]');
          must(roll?.checked, "the roll step isn't ticked though this test has rolled");
          // With the AI Game Master running the adventure, the guide is its step; ticking by hand is checked without it (Basic).
          const Hp = await import("/systems/mta20/module/help/help.mjs");
          let note = "";
          if (await Hp.aiGmRuns()) {
            const li = hub.element.querySelector('[data-step="guide"]');
            must(li?.classList.contains("ai-gm") && li.querySelector("[data-step-tick]")?.checked, "with the AI Game Master running, the guide step isn't shown as its");
            await game.settings.set("mta20", "featureTier", "basic"); await hub.render(); await sleep(600); note = "; the AI GM's while it runs";
          }
          const guide = hub.element.querySelector('[data-step-tick="guide"]'); must(guide && !guide.disabled, "the player guide step can't be ticked by hand");
          guide.checked = !guide.checked; guide.dispatchEvent(new Event("change", { bubbles: true }));
          await until(() => !!game.settings.get("mta20", "helpChecklist")?.guide === !was?.guide, "ticking a step by hand wasn't kept");
          return `chase found and opened; tier and roll ticked from the world; guide by hand${note}`;
        } finally { await C.ChaseApp.instance?.close(); await hub.close(); await game.settings.set("mta20", "helpChecklist", was ?? {}); await game.settings.set("mta20", "featureTier", tier0h); }
      });
      /* ---------------- localization (lang/en.json) ---------------- */
      /** Raw MTA20.* keys showing in an element: its text and the attributes people read. */
      const rawKeys = el => {
        if (!el) return [];
        const RAW = /MTA20\.[A-Z][A-Za-z0-9]*\.[A-Za-z0-9_.]+/g, found = new Set();
        for (const m of (el.textContent ?? "").matchAll(RAW)) found.add(m[0]);
        for (const n of el.querySelectorAll?.("[placeholder], [title], [data-tooltip], [aria-label]") ?? []) {
          for (const a of ["placeholder", "title", "data-tooltip", "aria-label"]) for (const m of (n.getAttribute(a) ?? "").matchAll(RAW)) found.add(m[0]);
        }
        return [...found];
      };
      await check("Localization: every MTA20 key in the system's loaded modules and templates is in en.json", async () => {
        const urls = [...new Set(performance.getEntriesByType("resource").map(r => r.name).filter(u => /\/systems\/mta20\/(module\/.*\.mjs|mta20\.mjs|templates\/.*\.hbs)(\?|$)/.test(u)))];
        for (const p of Object.keys(Handlebars.partials).filter(p => /^systems\/mta20\//.test(p))) urls.push(`/${p}`);
        const missing = new Set(); let keys = 0;
        for (const u of new Set(urls)) {
          const src = await (await fetch(u)).text();
          for (const m of src.matchAll(/["'`](MTA20\.[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)+)["'`]/g)) {
            keys++;
            const v = foundry.utils.getProperty(game.i18n.translations, m[1]);
            if (typeof v !== "string" && !(v && typeof v === "object")) missing.add(`${m[1]} (${u.split("/systems/mta20/")[1] ?? u})`);
          }
        }
        must(urls.length > 40, `only ${urls.length} files found to scan`);
        must(!missing.size, `not in en.json: ${[...missing].slice(0, 8).join("; ")}`);
        return `${keys} key uses in ${urls.length} files`;
      });
      await check("Localization: the sheets, main windows and chat cards show no raw MTA20 keys", async () => {
        const bad = [], seen = [];
        const look = (what, el) => { seen.push(what); const k = rawKeys(el); if (k.length) bad.push(`${what}: ${k.slice(0, 3).join(", ")}`); };
        for (const a of [mage, npc]) { await a.sheet.render({ force: true }); await sleep(900); look(`${a.type} sheet`, a.sheet.element); await a.sheet.close(); }
        const types = Object.keys(CONFIG.Item.dataModels);
        const made = await mage.createEmbeddedDocuments("Item", types.map(t => ({ name: `Smoke i18n ${t}`, type: t })));
        for (const it of made) { await it.sheet.render({ force: true }); await sleep(250); look(`${it.type} sheet`, it.sheet.element); await it.sheet.close(); }
        await mage.deleteEmbeddedDocuments("Item", made.map(i => i.id));
        for (const k of ["stHubMenu", "pdfLibraryMenu", "optionalRulesMenu", "aiMenu", "advancedMenu", "welcomeMenu"]) {
          const M = game.settings.menus.get(`mta20.${k}`); if (!M) continue;
          const app = new M.type(); await app.render({ force: true }); await sleep(1200);
          look(k, app.element); look(`${k} title`, { textContent: app.title, querySelectorAll: () => [] }); await app.close();
        }
        for (const [name, open] of [["generator", "generator"], ["translator", "translator"], ["builder", "builder"], ["item creator", "itemCreator"], ["journal generator", "journal"], ["scene builder", "sceneBuilder"], ["ledger", "ledger"], ["tarot", "tarot"]]) {
          const before = new Set(foundry.applications.instances.keys());
          try { await game.mta20[open](); } catch (e) { bad.push(`${name}: ${e.message}`); continue; }
          let app; for (let i = 0; i < 30 && !(app = [...foundry.applications.instances.values()].find(a => !before.has(a.id) && a.element?.isConnected)); i++) await sleep(100);
          await sleep(600);
          if (app) { look(name, app.element); look(`${name} title`, { textContent: app.title, querySelectorAll: () => [] }); await app.close(); } else bad.push(`${name}: didn't open`);
        }
        const sc = game.settings.sheet; await sc.render({ force: true }); await sleep(1500); look("System settings", sc.element); await sc.close();
        look("scene controls", ui.controls.element);
        const cards = game.messages.contents.slice(startMsgs);
        for (const m of cards) { const d = document.createElement("div"); d.innerHTML = `${m.flavor ?? ""}${m.content ?? ""}`; look(`chat card ${m.id}`, d); }
        must(cards.length >= 3, `only ${cards.length} chat cards to look at`);
        must(!bad.length, bad.slice(0, 6).join(" | "));
        return `${seen.length} views (${cards.length} chat cards)`;
      });
      await check("Localization: the AI language line is added only when Foundry's language isn't English", async () => {
        const I = await import("/systems/mta20/module/i18n.mjs"), A = await import("/systems/mta20/module/advanced.mjs");
        const P = await import("/systems/mta20/module/ai/providers.mjs");
        const was = game.i18n.lang, realFetch = window.fetch, bodies = [];
        const sent = async () => {
          bodies.length = 0;
          window.fetch = async (url, o) => { if (o?.body && /localhost:\d+|api\./.test(String(url))) { bodies.push(String(o.body)); throw new Error("smoke: stopped"); } return realFetch(url, o); };
          try { await P.generateStructured({ system: ["Smoke instructions."], prompt: "x", schema: { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] }, name: "smoke", maxTokens: 50 }); } catch { /* stopped */ }
          finally { window.fetch = realFetch; }
          return bodies.join("\n");
        };
        try {
          game.i18n.lang = "en";
          must(I.aiLanguageLine() === "" && I.withLanguage(["a"]).length === 1, "a language line in English");
          must(!A.withHouseStyle(["a"], "book").some(s => /Write everything the players/.test(s)), "house style added a language line in English");
          if (MOCK) must(!/Write everything the players/.test(await sent()), "the AI request had a language line in English");
          for (const [lang, name] of [["es", "Spanish"], ["fr", "French"], ["ja", "Japanese"], ["pt-BR", "Brazilian Portuguese"]]) {
            game.i18n.lang = lang;
            const line = I.aiLanguageLine();
            must(line.includes(`will read in ${name}`) && /JSON field names/.test(line), `${lang}: ${line}`);
            const sys = A.withHouseStyle(["a"], "book");
            must(sys.at(-1) === line && sys.filter(s => s === line).length === 1, `${lang}: house style instructions don't end with one language line`);
            must(I.withLanguage(sys).length === sys.length, `${lang}: the line was added twice`);
          }
          game.i18n.lang = "es";
          if (MOCK) { const b = await sent(); must(b.includes("will read in Spanish"), "the AI request had no Spanish line"); }
          return MOCK ? "none in English; es, fr, ja, pt-BR each get one line, and it reaches the AI request" : "none in English; es, fr, ja, pt-BR each get one line";
        } finally { game.i18n.lang = was; window.fetch = realFetch; }
      });
      await check("Cards: every chat card this run made reads right (no contradictions, wrong arithmetic, damage after a full defence, broken text)", async () => {
        const L = await import("/systems/mta20/module/qa/card-lint.mjs");
        const bad = L.lintMessages(game.messages.contents.filter(m => (m.timestamp ?? 0) >= runStart));
        must(!bad.length, bad.slice(0, 4).map(b => `${b.title}: ${b.problems.join("; ")}`).join(" | "));
        return `${game.messages.size} cards read`;
      });
      await check("Localization: every key es, fr, ja and pt-BR have is in English, non-empty, with matching placeholders (missing keys fall back to English), and a mage sheet in each shows no raw MTA20 keys", async () => {
        const LANGS = [["es", "Spanish"], ["fr", "French"], ["ja", "Japanese"], ["pt-BR", "Brazilian Portuguese"]];
        const reg = [...(game.system.languages ?? [])];
        const load = async l => (await fetch(`/systems/mta20/lang/${l}.json`, { cache: "no-store" })).json();
        const en = await load("en"), E = foundry.utils.flattenObject(en);
        const ph = s => [...String(s).matchAll(/\{[^{}]*\}/g)].map(m => m[0]).sort().join("|");
        // Only this check sees the translations: each is swapped in and put back, so the other checks stay English.
        const wasLang = game.i18n.lang, wasTr = game.i18n.translations;
        const fallback = {};
        try {
          for (const [lang, name] of LANGS) {
            must(reg.some(l => l.lang === lang && new RegExp(`lang/${lang}\\.json$`).test(l.path ?? "")), `${lang} isn't registered in system.json: ${JSON.stringify(reg)}`);
            const tr = await load(lang), S = foundry.utils.flattenObject(tr);
            // New text goes into en.json only for now (translations are out of scope): a key a translation lacks falls back
            // to English, and is only counted. What a translation does have must be an English key, filled in, with the same placeholders.
            fallback[lang] = Object.keys(E).filter(k => S[k] === undefined).length;
            const extra = Object.keys(S).filter(k => !(k in E));
            must(!extra.length, `${lang}.json has keys en.json hasn't: ${extra.slice(0, 5).join(", ")}`);
            const empty = Object.keys(S).filter(k => typeof S[k] !== "string" || !S[k].trim());
            must(!empty.length, `${lang}.json has empty values: ${empty.slice(0, 5).join(", ")}`);
            const badPh = Object.keys(S).filter(k => ph(E[k]) !== ph(S[k]));
            must(!badPh.length, `${lang}: placeholders differ: ${badPh.slice(0, 5).join(", ")}`);
            game.i18n.lang = lang; game.i18n.translations = foundry.utils.mergeObject(foundry.utils.deepClone(wasTr), tr, { inplace: false });
            try {
              await mage.sheet.render({ force: true }); await sleep(900);
              const raw = rawKeys(mage.sheet.element), txt = mage.sheet.element.textContent;
              must(!raw.length, `raw keys on the ${name} sheet: ${raw.slice(0, 4).join(", ")}`);
              // The trait names come from CONFIG tables localized once at start-up; text the templates localize shows the switch.
              const shown = [tr.MTA20.Sheet.Tab.Traits, tr.MTA20.Sheet.Combat.SoakBashing];
              must(shown.every(t => txt.includes(t)) && shown.some((t, i) => t !== [en.MTA20.Sheet.Tab.Traits, en.MTA20.Sheet.Combat.SoakBashing][i]), `the sheet isn't in ${name}`);
            } finally { await mage.sheet.close(); game.i18n.lang = wasLang; game.i18n.translations = wasTr; }
          }
        } finally { game.i18n.lang = wasLang; game.i18n.translations = wasTr; }
        must(game.i18n.localize("MTA20.Sheet.Tab.Traits") === en.MTA20.Sheet.Tab.Traits, "English didn't come back");
        return `${Object.keys(E).length} keys in en; falling back to English: ${LANGS.map(([l]) => `${l} ${fallback[l]}`).join(", ")}; placeholders match; the sheet renders in each`;
      });

    window.__smokeRun = async idx => { const c = window.__smokeChecks[idx]; window.__smokeCheck = c.name; await runOne(c.name, c.fn); return results.at(-1); };
    window.__smokeCleanup = async () => {
      CONFIG.Dice.randomUniform = realDice;
      await Actor.implementation.deleteDocuments([mage.id, npc.id]);
      // Film kits made under the temporary root (its folder is removed after the run): forget them, the scene's included.
      try {
        const GS = await import("/systems/mta20/module/gm-store.mjs"), root = CONFIG.MTA20?.filmRoot;
        if (root) for (const [k, v] of Object.entries(GS.gmGet("filmKit", {}) ?? {})) if (String(v?.dir ?? v?.images?.[0] ?? "").startsWith(root)) await GS.gmSet(`filmKit.${k}`, null);
      } catch (err) { console.warn("smoke | film kits", err); }
      const ids = game.messages.contents.slice(startMsgs).map(m => m.id);
      if (ids.length) await ChatMessage.implementation.deleteDocuments(ids);
    };
    window.__smokeCount = window.__smokeChecks.length;
  }, { MOCK, MOCK_PORT });
  const count = await page.evaluate(() => window.__smokeCount);
  for (let i = 0; i < count; i++) {
    const name = await page.evaluate(n => window.__smokeChecks[n].name, i);
    // SMOKE_ONLY="text": run only the checks whose name contains it (for debugging one check; a release runs them all).
    if (process.env.SMOKE_ONLY && !name.toLowerCase().includes(process.env.SMOKE_ONLY.toLowerCase())) continue;
    process.stdout.write(`…    ${name}\r`);
    // A check that hangs (a window waiting for a click) fails after 60 seconds instead of stalling the run.
    try { const r = await Promise.race([page.evaluate(n => window.__smokeRun(n), i), new Promise((_, no) => setTimeout(() => no(new Error("timed out after 60 s")), 60000))]); results.push(r); console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.note ? `  (${r.note})` : ""}`); }
    catch (err) { results.push({ name, ok: false, note: err.message }); console.log(`FAIL  ${name}  (${err.message})`); if (/crashed|closed/i.test(err.message)) break; }
  }
  await page.evaluate(() => window.__smokeCleanup()).catch(err => results.push({ name: "cleanup", ok: false, note: err.message }));
} catch (err) {
  results.push({ name: "harness", ok: false, note: err.message });
} finally {
  if (CDP) { await page.evaluate(async () => { for (const [k, v] of Object.entries(window.__smokeAiWas ?? {})) await game.settings.set("mta20", k, v); }).catch(() => {}); }
  else await browser.close();
  // The test films and kits (local server only: the Data folder is on this machine).
  if (smokeWorld) {
    const { rmSync, existsSync } = await import("node:fs");
    const root = join(process.env.FOUNDRY_DATA || join(process.env.LOCALAPPDATA ?? "", "FoundryVTT"), "Data", "worlds", smokeWorld, "mta20-films-smoke");
    if (existsSync(root)) rmSync(root, { recursive: true, force: true });
  }
}
for (const r of results) if (!r.ok) failed++;
for (const r of results.filter(r => ["harness", "cleanup"].includes(r.name))) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name}  (${r.note})`);
if (consoleErrors.length) { console.log(`\nConsole errors (${consoleErrors.length}):`); for (const e of [...new Set(consoleErrors)].slice(0, 20)) console.log(`  ${e.slice(0, 300)}`); }
console.log(`\n${results.length - failed} passed, ${failed} failed, ${consoleErrors.length} console errors`);
process.exit(failed || consoleErrors.length ? 1 : 0);
