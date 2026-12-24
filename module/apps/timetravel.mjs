/**
 * Time travel (Storyteller), on the chronicle's clock (clock.mjs).
 *
 *  - M20: travelling in time is Time 5 (Common Effects, p. 510). Going backwards adds +3 difficulty, is always vulgar,
 *    and stacks Paradox (p. 523); it's left to the Storyteller (p. 524), and How Do You DO That? (p. 13) lets a chronicle
 *    forbid it (the "Backward time travel" setting).
 *  - Travel in time…: who goes and to when (a date, or a scene set in another time); the caster's Time is checked, and
 *    Cast Magick can open first with Time 5, vulgar. Then the clock follows the travellers and home time is held.
 *  - Return home…: arrive at the moment they left, as much later as they spent away, or on a date. Their personal time
 *    keeps their ages true; what came due at home in between is reviewed as usual. The trip goes on the Chronicle.
 *  - A scene can be "Set in" a date (its own time) and have its own era: Victorian or Modern features follow the scene.
 */
import { fmt, fmtDay, isoAt, timeOf, tripNow, holdNextJump, DAY } from "./clock.mjs";

const { DialogV2 } = foundry.applications.api;
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const S = k => { try { return game.settings.get("mta20", k); } catch { return null; } };
const pcs = () => game.actors.filter(a => a.hasPlayerOwner && ["mage", "mortal", "sorcerer"].includes(a.type));
const names = uuids => uuids.map(u => fromUuidSync(u)?.name).filter(Boolean);
const list = a => a.length <= 1 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a.at(-1)}`;

/** The scene's own time (world time), or null. */
export const sceneTime = (scene = canvas?.scene) => { const v = scene?.getFlag?.("mta20", "setIn"); return v ? timeOf(v) : null; };

/** Start a trip: the clock jumps to the destination, home is held. */
export async function startTrip({ travellers, dest, scene = null }) {
  if (!game.user.isGM) throw new Error("Only the Storyteller moves people through time.");
  if (tripNow()) throw new Error("A trip is already under way: bring them home first.");
  if (!travellers?.length) throw new Error("Choose who travels.");
  const now = game.time.worldTime;
  if (dest < now && S("backwardTravel") === "forbidden") throw new Error("This chronicle doesn't allow travel back in time.");
  // Home is the scene the Storyteller is looking at (and whether it was the one everyone was on).
  const homeScene = canvas?.scene?.id ?? game.scenes.active?.id ?? null;
  const homeActive = !!(homeScene && game.scenes.get(homeScene)?.active);
  await game.settings.set("mta20", "timeTrip", { id: foundry.utils.randomID(8), travellers, home: now, dest, scene: scene?.id ?? null, homeScene, homeActive, back: dest < now });
  holdNextJump({ ignore: true });
  await game.time.set(dest);
  if (scene) {
    // The travellers arrive there: their tokens side by side in the middle (anyone already on the scene stays put).
    const d = scene.dimensions, grid = scene.grid?.size ?? 100;
    const arriving = travellers.map(u => fromUuidSync(u)).filter(a => a && !scene.tokens.some(t => t.actorId === a.id));
    const docs = [];
    for (const [i, a] of arriving.entries()) {
      const x = Math.round(d.sceneX + d.sceneWidth / 2 + (i - (arriving.length - 1) / 2) * grid * 1.2 - grid / 2);
      const y = Math.round(d.sceneY + d.sceneHeight / 2 - grid / 2);
      docs.push((await a.getTokenDocument({ x, y })).toObject());
    }
    if (docs.length) await scene.createEmbeddedDocuments("Token", docs);
    if (!scene.active) await scene.activate();
  }
  await ChatMessage.implementation.create({ speaker: { alias: "Time" }, flags: { mta20: { timeTrip: true } },
    content: `<p><i class="fa-solid fa-hourglass-half"></i> <b>${esc(list(names(travellers)))}</b> ${dest < now ? "step back" : "step forward"} in time: it's <b>${esc(fmt(dest))}</b>.</p>` });
}

/** Bring them home. mode: "left" (the moment they left), "spent" (as much later as they spent), "date" (at: a date). */
export async function returnHome({ mode = "spent", at = null } = {}) {
  const trip = tripNow(); if (!trip) throw new Error("Nobody is away in time.");
  const spent = Math.max(0, game.time.worldTime - trip.dest);
  const arrival = mode === "left" ? trip.home : mode === "date" && at != null ? (typeof at === "number" ? at : timeOf(at)) : trip.home + spent;
  // Ages stay true: they lived `spent`, while home moved on by (arrival - home).
  for (const u of trip.travellers) {
    const a = fromUuidSync(u); if (!a) continue;
    const shift = (Number(a.getFlag("mta20", "timeShift")) || 0) + spent - (arrival - trip.home);
    await a.setFlag("mta20", "timeShift", shift);
  }
  // On the Chronicle.
  const C = await import("./chronicle.mjs");
  const c = C.chronicle();
  (c.trips ??= []).push({ id: trip.id, travellers: names(trip.travellers), home: trip.home, dest: trip.dest, spent, arrival, back: trip.back });
  await C.saveChronicle(c);
  await game.settings.set("mta20", "timeTrip", {});
  // The jump home is reviewed from the moment they left (home schemes, consequences), the travellers' recovery aside.
  holdNextJump({ from: trip.home, skip: trip.travellers });
  await game.time.set(arrival);
  // Back to the scene they left from (its era with it).
  const home = trip.homeScene ? game.scenes.get(trip.homeScene) : null;
  if (home && trip.homeActive && !home.active) await home.activate();
  // Activating while the other scene is still drawing may not move the Storyteller's own view: view it too.
  if (home && canvas?.scene?.id !== home.id) { await new Promise(r => setTimeout(r, 300)); if (canvas?.scene?.id !== home.id) await home.view(); }
  await ChatMessage.implementation.create({ speaker: { alias: "Time" }, flags: { mta20: { timeTrip: true } },
    content: `<p><i class="fa-solid fa-house"></i> <b>${esc(list(names(trip.travellers)))}</b> come home after ${esc(spanWords(spent))}: it's <b>${esc(fmt(arrival))}</b>.</p>` });
  return { spent, arrival };
}

/** "3 days, 4 hours". */
export function spanWords(sec) {
  const d = Math.floor(sec / DAY), h = Math.floor((sec % DAY) / 3600), m = Math.floor((sec % 3600) / 60);
  return [d && `${d} day${d > 1 ? "s" : ""}`, h && `${h} hour${h > 1 ? "s" : ""}`, !d && m && `${m} minute${m > 1 ? "s" : ""}`].filter(Boolean).join(", ") || "a moment";
}

/* ---------------- the dialogs ---------------- */

export async function travelDialog() {
  if (!game.user.isGM) return ui.notifications.warn("Only the Storyteller moves people through time.");
  if (tripNow()) return returnDialog();
  const here = new Set(canvas?.scene?.tokens.filter(t => t.actor?.hasPlayerOwner).map(t => t.actor.uuid) ?? []);
  const people = pcs();
  if (!people.length) return ui.notifications.warn("There are no player characters to send.");
  const timed = game.scenes.filter(sc => sceneTime(sc) != null);
  // The caster may be one of them, or a mage of the Storyteller's on the scene who sends them (a mentor, a rival).
  const onScene = (canvas?.scene?.tokens.contents ?? []).map(t => t.actor && (game.actors.get(t.actorId) ?? t.actor)).filter(a => a?.type === "mage" && !people.includes(a));
  const mages = [...people.filter(a => a.type === "mage"), ...onScene.filter((a, i, all) => all.findIndex(b => b.id === a.id) === i)];
  const forbid = S("backwardTravel") === "forbidden";
  const r = await DialogV2.prompt({
    window: { title: "Travel in time", icon: "fa-solid fa-hourglass-half" }, classes: ["mta20", "mta-dialog"], position: { width: 600 },
    content: `<p class="mta-hint">By the book, travelling in time is <b>Time 5</b>. Going backwards adds <b>+3 difficulty</b>, is always <b>vulgar</b>, and stacks Paradox (M20 pp. 510, 523).${forbid ? " <b>This chronicle doesn't allow travel back in time.</b>" : ""} It's now <b>${esc(fmt())}</b>.</p>
      <fieldset class="mta-fieldset"><legend>Who goes</legend>${people.map(a => `<label class="mta-check"><input type="checkbox" name="who" value="${a.uuid}" ${here.size ? here.has(a.uuid) ? "checked" : "" : "checked"}> ${esc(a.name)}${a.type === "mage" ? ` <small>(Time ${a.system.spheres?.time?.value ?? 0})</small>` : ""}</label>`).join("")}</fieldset>
      <label>To <input type="datetime-local" name="when" value="${isoAt()}"></label>
      ${timed.length ? `<label>or to a scene set in another time <select name="scene"><option value="">(none)</option>${timed.map(sc => `<option value="${sc.id}">${esc(sc.name)}: ${esc(fmtDay(sceneTime(sc)))}</option>`).join("")}</select></label>` : ""}
      ${mages.length ? `<label class="mta-check"><input type="checkbox" name="cast" checked> First, Cast Magick (Time 5, vulgar)</label><label>Cast by <select name="caster">${mages.map(a => `<option value="${a.uuid}" ${a === mages.reduce((b, x) => (x.system.spheres?.time?.value ?? 0) > (b.system.spheres?.time?.value ?? 0) ? x : b, mages[0]) ? "selected" : ""}>${esc(a.name)} (Time ${a.system.spheres?.time?.value ?? 0})</option>`).join("")}</select></label>` : ""}`,
    ok: { label: "Travel", icon: "fa-solid fa-hourglass-half", callback: (ev, btn) => {
      const f = btn.form.elements;
      return { who: [...btn.form.querySelectorAll("input[name=who]:checked")].map(i => i.value), when: f.when.value, scene: f.scene?.value || "", cast: !!f.cast?.checked, caster: f.caster?.value ?? null };
    } }, rejectClose: false
  });
  if (!r) return;
  const scene = r.scene ? game.scenes.get(r.scene) : null;
  const dest = scene ? sceneTime(scene) : timeOf(r.when);
  if (!r.who.length) return ui.notifications.warn("Choose who travels.");
  if (dest < game.time.worldTime && forbid) return ui.notifications.warn("This chronicle doesn't allow travel back in time.");
  if (r.cast && r.caster) {
    const caster = fromUuidSync(r.caster), time = caster?.system.spheres?.time?.value ?? 0;
    if (time < 5) ui.notifications.warn(`${caster.name} has Time ${time}: by the book it takes Time 5 (a Wonder, a Realm or your say-so can stand in).`);
    const back = dest < game.time.worldTime;
    const { castMagick } = await import("../dice/rolls.mjs");
    await castMagick(caster, { preset: { spheres: { time: 5 }, style: "vulgar", title: `Travel in time to ${fmtDay(dest)}`,
      summary: back ? "Backwards in time: +3 difficulty (M20 p. 523), always vulgar, and the Paradox stacks." : "Forwards in time (Time 5)." } });
    const go = await DialogV2.confirm({ window: { title: "Did it work?" }, content: `<p>Send ${esc(list(r.who.map(u => fromUuidSync(u)?.name)))} to <b>${esc(fmt(dest))}</b> now?</p>` });
    if (!go) return;
  }
  try { await startTrip({ travellers: r.who, dest, scene }); ui.notifications.info(`It's ${fmt(dest)}. Home is held until they return.`); }
  catch (err) { ui.notifications.warn(err.message); }
}

export async function returnDialog() {
  const trip = tripNow(); if (!trip) return ui.notifications.info("Nobody is away in time.");
  const spent = Math.max(0, game.time.worldTime - trip.dest);
  const r = await DialogV2.prompt({
    window: { title: "Return home", icon: "fa-solid fa-house" }, classes: ["mta20", "mta-dialog"], position: { width: 560 },
    content: `<p><b>${esc(list(names(trip.travellers)))}</b> left on <b>${esc(fmt(trip.home))}</b> and have spent <b>${esc(spanWords(spent))}</b> away. When do they arrive home?</p>
      <label class="mta-check"><input type="radio" name="mode" value="spent" checked> As much later as they spent: <b>${esc(fmt(trip.home + spent))}</b></label>
      <label class="mta-check"><input type="radio" name="mode" value="left"> The moment they left: <b>${esc(fmt(trip.home))}</b> <small>(they come back older than everyone expects)</small></label>
      <label class="mta-check"><input type="radio" name="mode" value="date"> On a date: <input type="datetime-local" name="at" value="${isoAt(trip.home + spent)}"></label>`,
    ok: { label: "Come home", icon: "fa-solid fa-house", callback: (ev, btn) => ({ mode: btn.form.querySelector("input[name=mode]:checked")?.value ?? "spent", at: btn.form.elements.at.value }) },
    rejectClose: false
  });
  if (!r) return;
  try { const { arrival } = await returnHome({ mode: r.mode, at: r.mode === "date" ? r.at : null }); ui.notifications.info(`Home: ${fmt(arrival)}.`); }
  catch (err) { ui.notifications.warn(err.message); }
}

/* ---------------- a scene's own time and era ---------------- */

async function sceneFields(app, html) {
  const root = html?.nodeType === 1 ? html : html?.[0]; if (!root || root.querySelector(".mta-scene-time")) return;
  const scene = app.document; if (!scene) return;
  const anchor = root.querySelector('[name="name"]')?.closest(".form-group") ?? root.querySelector(".form-group"); if (!anchor) return;
  const { hasVictorian } = await import("../rules/books.mjs");
  const era = scene.getFlag("mta20", "era") ?? "";
  const vic = era === "victorian" || await hasVictorian();
  const div = document.createElement("div");
  div.className = "form-group mta-scene-time";
  div.innerHTML = `<label>Set in <small>(Mage)</small></label><div class="form-fields">
      <input type="datetime-local" name="flags.mta20.setIn" value="${esc(scene.getFlag("mta20", "setIn") ?? "")}">
      <select name="flags.mta20.era"><option value="" ${era ? "" : "selected"}>Era: as the world</option>${vic ? `<option value="victorian" ${era === "victorian" ? "selected" : ""}>Era: Victorian</option>` : ""}<option value="modern" ${era === "modern" ? "selected" : ""}>Era: Modern</option></select></div>
    <p class="hint">A scene in another time: Travel in time… can go straight to it, and its era (pictures, music, wording, anachronisms) follows the scene while it's viewed.</p>`;
  anchor.after(div);
}

export function registerTimeTravel() {
  Hooks.on("renderSceneConfig", (app, html) => { if (game.user.isGM) sceneFields(app, html); });
  Hooks.on("chatMessage", (log, message) => {
    const t = String(message).replace(/<[^>]+>/g, " ").trim();
    if (!/^\/timetravel\b/i.test(t)) return true;
    travelDialog(); return false;
  });
}
