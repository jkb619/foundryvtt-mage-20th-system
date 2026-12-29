/**
 * Time travel (Storyteller), on the chronicle's clock (clock.mjs).
 *
 *  - M20: travelling in time is Time 5 (Common Effects, p. 509). Going backwards adds +3 difficulty, is always vulgar,
 *    and stacks Paradox (p. 522); it's left to the Storyteller (p. 523), and How Do You DO That? (p. 111) calls it very hard; a chronicle may still
 *    forbid it (the "Backward time travel" setting).
 *  - Travel in time…: who goes and to when (a date, or a scene set in another time); the caster's Time is checked, and
 *    Cast Magick can open first with Time 5, vulgar. Then the clock follows the travellers and home time is held.
 *  - Return home…: arrive at the moment they left, as much later as they spent away, or on a date. Their personal time
 *    keeps their ages true; what came due at home in between is reviewed as usual. The trip goes on the Chronicle.
 *  - A scene can be "Set in" a date (its own time) and have its own era: Victorian or Modern features follow the scene.
 */
import { fmt, fmtDay, isoAt, timeOf, tripNow, holdNextJump, DAY } from "./clock.mjs";
import { MTA } from "../config.mjs";
import { t } from "../i18n.mjs";

const { DialogV2 } = foundry.applications.api;
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const S = k => { try { return game.settings.get("mta20", k); } catch { return null; } };
const pcs = () => game.actors.filter(a => a.hasPlayerOwner && ["mage", "mortal", "sorcerer"].includes(a.type));
const names = uuids => uuids.map(u => fromUuidSync(u)?.name).filter(Boolean);
const list = a => a.length <= 1 ? a.join("") : t("MTA20.TimeTravel.ListAnd", { list: a.slice(0, -1).join(", "), last: a.at(-1) });

/** The scene's own time (world time), or null. */
export const sceneTime = (scene = canvas?.scene) => { const v = scene?.getFlag?.("mta20", "setIn"); return v ? timeOf(v) : null; };

/** Start a trip: the clock jumps to the destination, home is held. */
export async function startTrip({ travellers, dest, scene = null }) {
  if (!game.user.isGM) throw new Error(t("MTA20.TimeTravel.Warn.GMOnly"));
  if (tripNow()) throw new Error(t("MTA20.TimeTravel.Warn.TripUnderWay"));
  if (!travellers?.length) throw new Error(t("MTA20.TimeTravel.Warn.ChooseWho"));
  const now = game.time.worldTime;
  if (dest < now && S("backwardTravel") === "forbidden") throw new Error(t("MTA20.TimeTravel.Warn.NoBackward"));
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
  await ChatMessage.implementation.create({ speaker: { alias: t("MTA20.TimeTravel.Speaker") }, flags: { mta20: { timeTrip: true } },
    content: `<p><i class="fa-solid fa-hourglass-half"></i> ${t(dest < now ? "MTA20.TimeTravel.Card.StepBack" : "MTA20.TimeTravel.Card.StepForward", { names: esc(list(names(travellers))), date: esc(fmt(dest)) })}</p>` });
}

/** Bring them home. mode: "left" (the moment they left), "spent" (as much later as they spent), "date" (at: a date). */
export async function returnHome({ mode = "spent", at = null } = {}) {
  const trip = tripNow(); if (!trip) throw new Error(t("MTA20.TimeTravel.Warn.NobodyAway"));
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
  await ChatMessage.implementation.create({ speaker: { alias: t("MTA20.TimeTravel.Speaker") }, flags: { mta20: { timeTrip: true } },
    content: `<p><i class="fa-solid fa-house"></i> ${t("MTA20.TimeTravel.Card.ComeHome", { names: esc(list(names(trip.travellers))), span: esc(spanWords(spent)), date: esc(fmt(arrival)) })}</p>` });
  return { spent, arrival };
}

/** "3 days, 4 hours". */
export function spanWords(sec) {
  const d = Math.floor(sec / DAY), h = Math.floor((sec % DAY) / 3600), m = Math.floor((sec % 3600) / 60);
  const w = (n, unit) => t(`MTA20.TimeTravel.Span.${unit}${n > 1 ? "Other" : "One"}`, { n });
  return [d && w(d, "Day"), h && w(h, "Hour"), !d && m && w(m, "Minute")].filter(Boolean).join(", ") || t("MTA20.TimeTravel.Span.Moment");
}

/**
 * What Cast Magick opens with for a trip (M20 pp. 509, 522): Time 5 and vulgar; going backwards also ticks the
 * "turning time backwards" modifier (+3 difficulty) and sets how far back, for the Paradox it stacks: two layers per
 * interval on the Time Sphere Timelines chart (back 50 years, four intervals, is ×8).
 */
export function travelCast(dest, now) {
  const back = dest < now;
  const interval = back ? MTA.timelineInterval(now - dest) : 0;
  return { spheres: { time: 5 }, style: "vulgar", mods: back ? ["backTime"] : [], title: t("MTA20.TimeTravel.Cast.Title", { date: fmtDay(dest) }),
    ...(back ? { back: { kind: "span", interval } } : {}),
    summary: back ? t("MTA20.TimeTravel.Cast.Backward", { n: 2 * interval, span: MTA.timeSpans[interval - 1].label }) : t("MTA20.TimeTravel.Cast.Forward") };
}

/* ---------------- the dialogs ---------------- */

export async function travelDialog() {
  if (!game.user.isGM) return ui.notifications.warn(t("MTA20.TimeTravel.Warn.GMOnly"));
  if (tripNow()) return returnDialog();
  const here = new Set(canvas?.scene?.tokens.filter(tk => tk.actor?.hasPlayerOwner).map(tk => tk.actor.uuid) ?? []);
  const people = pcs();
  if (!people.length) return ui.notifications.warn(t("MTA20.TimeTravel.Warn.NoPCs"));
  const timed = game.scenes.filter(sc => sceneTime(sc) != null);
  // The caster may be one of them, or a mage of the Storyteller's on the scene who sends them (a mentor, a rival).
  const onScene = (canvas?.scene?.tokens.contents ?? []).map(tk => tk.actor && (game.actors.get(tk.actorId) ?? tk.actor)).filter(a => a?.type === "mage" && !people.includes(a));
  const mages = [...people.filter(a => a.type === "mage"), ...onScene.filter((a, i, all) => all.findIndex(b => b.id === a.id) === i)];
  const forbid = S("backwardTravel") === "forbidden";
  const r = await DialogV2.prompt({
    window: { title: "MTA20.TimeTravel.Travel.Title", icon: "fa-solid fa-hourglass-half" }, classes: ["mta20", "mta-dialog"], position: { width: 600 },
    content: `<p class="mta-hint">${t("MTA20.TimeTravel.Travel.Rules")}${forbid ? ` <b>${t("MTA20.TimeTravel.Warn.NoBackward")}</b>` : ""} ${t("MTA20.TimeTravel.Travel.Now", { date: esc(fmt()) })}</p>
      <fieldset class="mta-fieldset"><legend>${t("MTA20.TimeTravel.Travel.WhoGoes")}</legend>${people.map(a => `<label class="mta-check"><input type="checkbox" name="who" value="${a.uuid}" ${here.size ? here.has(a.uuid) ? "checked" : "" : "checked"}> ${esc(a.name)}${a.type === "mage" ? ` <small>${t("MTA20.TimeTravel.Travel.TimeRating", { n: a.system.spheres?.time?.value ?? 0 })}</small>` : ""}</label>`).join("")}</fieldset>
      <label>${t("MTA20.TimeTravel.Travel.To")} <input type="datetime-local" name="when" value="${isoAt()}"></label>
      ${timed.length ? `<label>${t("MTA20.TimeTravel.Travel.OrScene")} <select name="scene"><option value="">${t("MTA20.TimeTravel.Travel.NoScene")}</option>${timed.map(sc => `<option value="${sc.id}">${esc(sc.name)}: ${esc(fmtDay(sceneTime(sc)))}</option>`).join("")}</select></label>` : ""}
      ${mages.length ? `<label class="mta-check"><input type="checkbox" name="cast" checked> ${t("MTA20.TimeTravel.Travel.CastFirst")}</label><label>${t("MTA20.TimeTravel.Travel.CastBy")} <select name="caster">${mages.map(a => `<option value="${a.uuid}" ${a === mages.reduce((b, x) => (x.system.spheres?.time?.value ?? 0) > (b.system.spheres?.time?.value ?? 0) ? x : b, mages[0]) ? "selected" : ""}>${t("MTA20.TimeTravel.Travel.CasterOption", { name: esc(a.name), n: a.system.spheres?.time?.value ?? 0 })}</option>`).join("")}</select></label>` : ""}`,
    ok: { label: "MTA20.TimeTravel.Travel.Button", icon: "fa-solid fa-hourglass-half", callback: (ev, btn) => {
      const f = btn.form.elements;
      return { who: [...btn.form.querySelectorAll("input[name=who]:checked")].map(i => i.value), when: f.when.value, scene: f.scene?.value || "", cast: !!f.cast?.checked, caster: f.caster?.value ?? null };
    } }, rejectClose: false
  });
  if (!r) return;
  const scene = r.scene ? game.scenes.get(r.scene) : null;
  const dest = scene ? sceneTime(scene) : timeOf(r.when);
  if (!r.who.length) return ui.notifications.warn(t("MTA20.TimeTravel.Warn.ChooseWho"));
  if (dest < game.time.worldTime && forbid) return ui.notifications.warn(t("MTA20.TimeTravel.Warn.NoBackward"));
  if (r.cast && r.caster) {
    const caster = fromUuidSync(r.caster), time = caster?.system.spheres?.time?.value ?? 0;
    if (time < 5) ui.notifications.warn(t("MTA20.TimeTravel.Warn.LowTime", { name: caster.name, n: time }));
    const { castMagick } = await import("../dice/rolls.mjs");
    await castMagick(caster, { preset: travelCast(dest, game.time.worldTime) });
    const go = await DialogV2.confirm({ window: { title: "MTA20.TimeTravel.Confirm.Title" }, content: `<p>${t("MTA20.TimeTravel.Confirm.Content", { names: esc(list(r.who.map(u => fromUuidSync(u)?.name))), date: esc(fmt(dest)) })}</p>` });
    if (!go) return;
  }
  try { await startTrip({ travellers: r.who, dest, scene }); ui.notifications.info(t("MTA20.TimeTravel.Notify.Arrived", { date: fmt(dest) })); }
  catch (err) { ui.notifications.warn(err.message); }
}

export async function returnDialog() {
  const trip = tripNow(); if (!trip) return ui.notifications.info(t("MTA20.TimeTravel.Warn.NobodyAway"));
  const spent = Math.max(0, game.time.worldTime - trip.dest);
  const r = await DialogV2.prompt({
    window: { title: "MTA20.TimeTravel.Return.Title", icon: "fa-solid fa-house" }, classes: ["mta20", "mta-dialog"], position: { width: 560 },
    content: `<p>${t("MTA20.TimeTravel.Return.Intro", { names: esc(list(names(trip.travellers))), date: esc(fmt(trip.home)), span: esc(spanWords(spent)) })}</p>
      <label class="mta-check"><input type="radio" name="mode" value="spent" checked> ${t("MTA20.TimeTravel.Return.Spent", { date: esc(fmt(trip.home + spent)) })}</label>
      <label class="mta-check"><input type="radio" name="mode" value="left"> ${t("MTA20.TimeTravel.Return.Left", { date: esc(fmt(trip.home)) })}</label>
      <label class="mta-check"><input type="radio" name="mode" value="date"> ${t("MTA20.TimeTravel.Return.OnDate")} <input type="datetime-local" name="at" value="${isoAt(trip.home + spent)}"></label>`,
    ok: { label: "MTA20.TimeTravel.Return.Button", icon: "fa-solid fa-house", callback: (ev, btn) => ({ mode: btn.form.querySelector("input[name=mode]:checked")?.value ?? "spent", at: btn.form.elements.at.value }) },
    rejectClose: false
  });
  if (!r) return;
  try { const { arrival } = await returnHome({ mode: r.mode, at: r.mode === "date" ? r.at : null }); ui.notifications.info(t("MTA20.TimeTravel.Notify.Home", { date: fmt(arrival) })); }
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
  div.innerHTML = `<label>${t("MTA20.TimeTravel.Scene.SetIn")}</label><div class="form-fields">
      <input type="datetime-local" name="flags.mta20.setIn" value="${esc(scene.getFlag("mta20", "setIn") ?? "")}">
      <select name="flags.mta20.era"><option value="" ${era ? "" : "selected"}>${t("MTA20.TimeTravel.Scene.EraWorld")}</option>${vic ? `<option value="victorian" ${era === "victorian" ? "selected" : ""}>${t("MTA20.TimeTravel.Scene.EraVictorian")}</option>` : ""}<option value="modern" ${era === "modern" ? "selected" : ""}>${t("MTA20.TimeTravel.Scene.EraModern")}</option></select></div>
    <p class="hint">${t("MTA20.TimeTravel.Scene.Hint")}</p>`;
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
