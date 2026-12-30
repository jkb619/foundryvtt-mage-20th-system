/**
 * The Chronicle: what the adventures have done to the world, kept across them (Storyteller only).
 *
 *  - The world now (factions and how they stand), the recurring cast (fate, where they are, how they feel about the
 *    characters, which adventures they were in), places and their state, consequences (cause → effect → when it lands),
 *    schemes (long plans that advance or fall back in stages), and the timeline of played adventures with what each
 *    followed.
 *  - Kept on a Storyteller-only journal, "Chronicle" (no ownership for players: they can't open or see it in
 *    Foundry's interface, though Foundry sends it to their browsers like any world document). Its pages are a readable view;
 *    the Chronicle window (Storyteller tools → Chronicle, /chronicle) is where it's edited.
 *  - Closing an adventure (adventures.mjs) adds it to the timeline, updates the cast and places from the outcome, then
 *    the AI proposes what it did to the wider world (factions, schemes, new consequences, consequences that landed);
 *    you tick and edit each change before it goes in.
 *  - Following an adventure (and, if asked, a new one set in this world) reads it: consequences that are due, schemes in
 *    motion, the factions, and who's alive or dead. The co-GM reads a short summary.
 *  - Word on the street: rumours for the players from what's due and what's changed, drafted where only the Storyteller
 *    sees them, checked (and edited), then published to a journal the players can read; no
 *    secrets.
 */
import { generateStructured, aiReady, AiError } from "../ai/providers.mjs";
import { fmt, fmtDay, isoAt, timeOf, advance, setDate, parseSpan, DAY, tripNow } from "./clock.mjs";
import { adv, countWord, span, withHouseStyle } from "../advanced.mjs";
import { t, tEn } from "../i18n.mjs";

const { ApplicationV2, DialogV2 } = foundry.applications.api;
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const id = () => foundry.utils.randomID(8);
const cut = (t, n) => { t = String(t ?? ""); return t.length > n ? `${t.slice(0, n)}…` : t; };
/** When a consequence lands: the choices, in the interface's language (or English, tr = tEn, for the AI). */
const WHEN_IDS = ["next", "later", "condition", "date"];
const whenLabels = (tr = t) => Object.fromEntries(WHEN_IDS.map(k => [k, tr(`MTA20.Chronicle.When.${k}`)]));
/** When a consequence lands, in words. */
const whenText = (x, tr = t) => x.when === "condition" ? tr("MTA20.Chronicle.WhenCondition", { condition: x.condition }) : x.when === "date" && x.due != null ? tr("MTA20.Chronicle.WhenDate", { date: fmtDay(x.due) }) : WHEN_IDS.includes(x.when) ? tr(`MTA20.Chronicle.When.${x.when}`) : x.when;
const statusLabels = () => ({ pending: t("MTA20.Chronicle.Status.pending"), landed: t("MTA20.Chronicle.Status.landed"), dropped: t("MTA20.Chronicle.Status.dropped") });

/* ---------------- the data ---------------- */

const blank = () => ({ factions: [], schemes: [], consequences: [], cast: [], places: [], timeline: [], trips: [] });
export const chronicleJournal = () => game.journal.find(j => j.getFlag("mta20", "chronicle"));
export function chronicle() {
  const j = chronicleJournal();
  return foundry.utils.mergeObject(blank(), foundry.utils.deepClone(j?.getFlag("mta20", "chronicle") ?? {}), { inplace: false });
}

/** Save the chronicle: the flag (one atomic write) and its readable pages. */
export async function saveChronicle(c) {
  let j = chronicleJournal();
  if (!j) j = await JournalEntry.implementation.create({ name: t("MTA20.Chronicle.JournalName"), ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE }, flags: { mta20: { chronicle: c } } });
  else { await j.unsetFlag("mta20", "chronicle"); await j.setFlag("mta20", "chronicle", c); }
  const pages = chroniclePages(c);
  const updates = [], creates = [];
  for (const p of pages) { const old = j.pages.getName(p.name); if (old) updates.push({ _id: old.id, "text.content": p.text.content }); else creates.push(p); }
  if (updates.length) await j.updateEmbeddedDocuments("JournalEntryPage", updates);
  if (creates.length) await j.createEmbeddedDocuments("JournalEntryPage", creates);
  ChronicleApp.instance?.render();
  return j;
}

const li = a => a.length ? `<ul>${a.join("")}</ul>` : `<p><em>${t("MTA20.Chronicle.Page.NothingYet")}</em></p>`;
/** The journal's pages. Their names stay English: saveChronicle finds each page again by its name. */
function chroniclePages(c) {
  const note = `<p class="mta-hint"><em>${t("MTA20.Chronicle.Page.Note")}</em></p>`;
  const STATUS = statusLabels();
  const tl = timelineTree(c).map(({ t: e, depth }) => `<li style="margin-left:${depth * 1.2}em"><b>${esc(e.name)}</b>${e.on != null ? ` <small>${esc(spanText(e))}</small>` : ""}${e.follows ? "" : ` <small>${t("MTA20.Chronicle.NewSeed")}</small>`}: ${esc(cut(e.summary, 400))}</li>`);
  return [
    { name: "The world now", type: "text", text: { content: `${note}${li(c.factions.map(f => `<li><b>${esc(f.name)}</b>: ${esc(f.now)}</li>`))}` } },
    { name: "Recurring cast", type: "text", text: { content: `${note}${li(c.cast.map(p => `<li><b>${p.actorUuid ? `@UUID[${p.actorUuid}]{${esc(p.name)}}` : esc(p.name)}</b> (${esc(fateLabel(p.fate))}): ${esc(p.now)}${p.attitude ? ` <em>${esc(p.attitude)}</em>` : ""} <small>${esc((p.appearances ?? []).join(", "))}</small></li>`))}` } },
    { name: "Places", type: "text", text: { content: `${note}${li(c.places.map(p => `<li><b>${esc(p.name)}</b>: ${esc(p.now)}</li>`))}` } },
    { name: "Consequences", type: "text", text: { content: `${note}${li(c.consequences.map(x => `<li>[${esc(STATUS[x.status] ?? x.status)}] ${esc(x.effect)} <small>(${esc(x.from || "")}; ${esc(whenText(x))}${x.landedIn ? `; ${t("MTA20.Chronicle.LandedIn", { name: esc(x.landedIn) })}` : ""})</small></li>`))}` } },
    { name: "Schemes", type: "text", text: { content: `${note}${li(c.schemes.map(s => `<li><b>${esc(s.name)}</b> (${t(s.every > 0 ? "MTA20.Chronicle.Page.SchemeStatePaced" : "MTA20.Chronicle.Page.SchemeState", { status: esc(schemeStatus(s.status)), n: s.stage + 1, total: s.stages.length, every: s.every, next: s.every > 0 ? esc(fmtDay(s.next)) : "" })}): ${esc(s.goal)}<ol>${s.stages.map((st, i) => `<li${i === s.stage ? ' style="font-weight:bold"' : ""}>${esc(st)}</li>`).join("")}</ol></li>`))}` } },
    { name: "Timeline", type: "text", text: { content: `${note}${li(tl)}${c.trips?.length ? `<h2>${t("MTA20.Chronicle.Trips")}</h2>${li(c.trips.map(x => `<li>${esc(tripText(x))}</li>`))}` : ""}` } }
  ];
}

/** A scheme's status ("active", "foiled", "done") in words; the value stays as stored. */
const SCHEME_STATUS = ["active", "foiled", "done"];
const schemeStatus = v => SCHEME_STATUS.includes(v) ? t(`MTA20.Chronicle.SchemeStatus.${v}`) : v;
/** A recurring character's fate ("alive", "dead"…) in words; the value stays as stored. */
const FATES = ["alive", "dead", "escaped", "captured", "changed", "unknown"];
const fateLabel = v => FATES.includes(v) ? t(`MTA20.Chronicle.Fate.${v}`) : v;

/** "23–24 Dec 2026" for a timeline entry (tr = tEn: in English, for the AI). */
export const spanText = (e, tr = t) => e.on == null ? "" : e.off != null && fmtDay(e.off) !== fmtDay(e.on) ? tr("MTA20.Chronicle.SpanTo", { from: fmtDay(e.on), to: fmtDay(e.off) }) : fmtDay(e.on);
/** The timeline as a tree: each adventure under the one it follows. */
const order = (a, b) => (a.on ?? Infinity) - (b.on ?? Infinity) || a.playedAt - b.playedAt;
export function timelineTree(c = chronicle()) {
  const out = [], seen = new Set();
  const walk = (t, depth) => { if (seen.has(t.folderId)) return; seen.add(t.folderId); out.push({ t, depth });
    c.timeline.filter(x => x.follows === t.folderId).sort(order).forEach(x => walk(x, depth + 1)); };
  c.timeline.filter(t => !t.follows || !c.timeline.some(x => x.folderId === t.follows)).sort(order).forEach(t => walk(t, 0));
  return out;
}

/* ---------------- an adventure is closed ---------------- */

/** The approved outcome into the chronicle: the timeline, the cast and the places. */
export function mergeOutcome(c, folder, outcome, { follows = null } = {}) {
  const name = folder.name;
  c.timeline = c.timeline.filter(t => t.folderId !== folder.id);
  const adv = folder.getFlag("mta20", "adventure") ?? {};
  c.timeline.push({ folderId: folder.id, name, follows: follows || null, playedAt: Date.now(), summary: outcome.summary ?? "",
    on: adv.startedOn ?? game.time?.worldTime ?? null, off: game.time?.worldTime ?? null });
  for (const m of outcome.cast ?? []) {
    const key = m.name.toLowerCase();
    let p = c.cast.find(x => x.name.toLowerCase() === key);
    if (!p) c.cast.push(p = { name: m.name, appearances: [] });
    Object.assign(p, { fate: m.fate, now: m.now, attitude: m.attitude ?? "" });
    p.actorUuid ??= game.actors.find(a => a.name.toLowerCase() === key && !a.hasPlayerOwner)?.uuid ?? null;
    if (!p.appearances.includes(name)) p.appearances.push(name);
  }
  for (const pl of outcome.places ?? []) {
    const p = c.places.find(x => x.name.toLowerCase() === pl.name.toLowerCase());
    if (p) p.now = pl.now; else c.places.push({ name: pl.name, now: pl.now });
  }
  return c;
}

const UPDATE_TASK = `# Task: what a finished adventure did to the wider chronicle (Mage: The Ascension)
You get the chronicle so far (factions, schemes, consequences waiting to land) and the outcome of the adventure just played. Propose the changes to the wider world, for the Storyteller to approve.
- factions: only those this adventure changed: the faction's name and how it stands now (one sentence). Use existing names where they match.
- schemes: for each existing scheme, whether this adventure moved it: "advance" (it got closer: the players missed it, or helped it unknowingly), "setback" (they foiled a piece), or "none"; with why. new_schemes: at most one, only if the outcome clearly sets a long plan in motion: a name, its goal, three to five stages from first signs to the endgame.
- new_consequences: two to five, from the outcome's ripples and anything it implies: the effect (a sentence a later adventure can pick up), and when it lands: "next" (the next adventure), "later", "condition" (with the condition, e.g. "if the cabal returns to the Chantry"), or "date" (it happens on its own after in_days days of story time, whatever the characters do; in_days 0 otherwise).
- new_schemes' every_days: how many days of story time each stage takes if nobody stops it (0: it only moves when adventures move it).
- landed: the ids of waiting consequences this adventure actually played out. dropped: ids that no longer make sense.
- timeline: one sentence for the chronicle's timeline.
Original prose; keep to what the outcome supports.`;
const UPDATE_SCHEMA = {
  type: "object", additionalProperties: false, required: ["factions", "schemes", "new_schemes", "new_consequences", "landed", "dropped", "timeline"],
  properties: {
    factions: { type: "array", items: { type: "object", additionalProperties: false, required: ["name", "now"], properties: { name: { type: "string" }, now: { type: "string" } } } },
    schemes: { type: "array", items: { type: "object", additionalProperties: false, required: ["name", "move", "why"], properties: { name: { type: "string" }, move: { type: "string", enum: ["advance", "setback", "none"] }, why: { type: "string" } } } },
    new_schemes: { type: "array", items: { type: "object", additionalProperties: false, required: ["name", "goal", "stages", "every_days"], properties: { name: { type: "string" }, goal: { type: "string" }, stages: { type: "array", items: { type: "string" } }, every_days: { type: "integer" } } } },
    new_consequences: { type: "array", items: { type: "object", additionalProperties: false, required: ["effect", "when", "condition", "in_days"], properties: { effect: { type: "string" }, when: { type: "string", enum: ["next", "later", "condition", "date"] }, condition: { type: "string" }, in_days: { type: "integer" } } } },
    landed: { type: "array", items: { type: "string" } }, dropped: { type: "array", items: { type: "string" } }, timeline: { type: "string" }
  }
};

/** Nothing in it yet (no factions, schemes, consequences, cast, places or adventures). */
export const chronicleEmpty = (c = chronicle()) => !["factions", "schemes", "consequences", "cast", "places", "timeline", "trips"].some(k => c[k]?.length);
/** "Sera and Pip spent 3 days in Fri 12 Oct 1888 (back)". */
const tripText = (x, tr = t) => tr(x.back ? "MTA20.Chronicle.TripBack" : "MTA20.Chronicle.TripForward", { names: x.travellers.join(", "), dest: fmtDay(x.dest), n: Math.max(1, Math.round(x.spent / DAY)), home: fmtDay(x.arrival) });
/** The chronicle as text for the AI. `due` limits consequences to those waiting. */
export function chronicleText(c = chronicle(), { cast = true, max = 9000 } = {}) {
  const parts = [`Today, in the story: ${fmt()}.`];
  if (c.factions.length) parts.push(`The world now:\n${c.factions.map(f => `- ${f.name}: ${f.now}`).join("\n")}`);
  const sch = c.schemes.filter(s => s.status === "active");
  if (sch.length) parts.push(`Schemes in motion:\n${sch.map(s => `- ${s.name} (${s.goal}): now at stage ${s.stage + 1} of ${s.stages.length}: ${s.stages[s.stage] ?? ""}; next: ${s.stages[s.stage + 1] ?? "the endgame"}${s.every > 0 ? ` (it moves a stage every ${s.every} days unless foiled; next around ${fmtDay(s.next)})` : ""}`).join("\n")}`);
  const wait = c.consequences.filter(x => x.status === "pending");
  if (wait.length) parts.push(`Consequences waiting to land:\n${wait.map(x => `- [${x.id}] ${x.effect} (from ${x.from || "earlier"}; ${whenText(x, tEn)})`).join("\n")}`);
  if (cast && c.cast.length) parts.push(`Recurring cast:\n${c.cast.map(p => `- ${p.name} (${p.fate}): ${p.now}${p.attitude ? ` ${p.attitude}` : ""}`).join("\n")}`);
  if (c.places.length) parts.push(`Places:\n${c.places.map(p => `- ${p.name}: ${p.now}`).join("\n")}`);
  if (c.trips?.length) parts.push(`Trips through time:\n${c.trips.map(x => `- ${tripText(x, tEn)}`).join("\n")}`);
  const trip = tripNow();
  if (trip) parts.push(`Right now some of the characters are away in time: it is ${fmt()} where they are; home is held at ${fmt(trip.home)}.`);
  if (c.timeline.length) parts.push(`Adventures played: ${timelineTree(c).map(({ t: e }) => `"${e.name}"${e.on != null ? ` (${spanText(e, tEn)})` : ""}`).join(", ")}.`);
  return cut(parts.join("\n\n"), max);
}

/** Ask the AI what the closed adventure did to the world. */
export async function proposeUpdate(folder, outcome, c = chronicle()) {
  if (!aiReady()) throw new AiError(t("MTA20.Chronicle.Warn.NeedAI"), { kind: "config" });
  const res = await generateStructured({ system: [UPDATE_TASK], name: "chronicle_update", schema: UPDATE_SCHEMA, maxTokens: 3000,
    context: `<chronicle>\n${chronicleEmpty(c) ? "(empty: this is the first adventure in it)" : chronicleText(c)}\n</chronicle>\n\n<outcome adventure="${esc(folder.name)}">\n${JSON.stringify(outcome)}\n</outcome>`,
    prompt: `The adventure "${folder.name}" has been played. Propose the chronicle changes.` });
  return res.data;
}

/** The proposal, each change ticked to keep (and editable). Returns the approved changes, or null. */
export async function reviewUpdate(folder, u, c = chronicle()) {
  const box = (name, on = true) => `<input type="checkbox" name="${name}" ${on ? "checked" : ""}>`;
  const sel = (name, opts, cur) => `<select name="${name}">${Object.entries(opts).map(([v, l]) => `<option value="${v}" ${v === cur ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>`;
  const waiting = c.consequences.filter(x => x.status === "pending");
  const rows = [
    ...u.factions.map((f, i) => `<tr><td>${box(`f${i}`)}</td><td><b>${esc(f.name)}</b><input type="hidden" name="f${i}name" value="${esc(f.name)}"></td><td><input type="text" name="f${i}now" value="${esc(f.now)}"></td></tr>`),
  ];
  const schemes = u.schemes.filter(s => s.move !== "none" && c.schemes.some(x => x.name === s.name))
    .map((s, i) => `<tr><td>${box(`s${i}`)}</td><td><b>${esc(s.name)}</b><input type="hidden" name="s${i}name" value="${esc(s.name)}"><input type="hidden" name="s${i}move" value="${s.move}"></td><td>${t(s.move === "advance" ? "MTA20.Chronicle.Review.Advances" : "MTA20.Chronicle.Review.FallsBack", { why: esc(s.why) })}</td></tr>`);
  const news = u.new_schemes.map((s, i) => `<tr><td>${box(`ns${i}`, false)}</td><td><b>${t("MTA20.Chronicle.Review.NewScheme")}</b> <input type="text" name="ns${i}name" value="${esc(s.name)}"><label>${t("MTA20.Chronicle.EveryDays", { input: `<input type="number" name="ns${i}every" value="${Number(s.every_days) || 0}" min="0" style="width:4em">` })} <small>${t("MTA20.Chronicle.OnlyAdventures")}</small></label></td><td><input type="text" name="ns${i}goal" value="${esc(s.goal)}"><textarea name="ns${i}stages" rows="3">${esc(s.stages.join("\n"))}</textarea></td></tr>`);
  const cons = u.new_consequences.map((x, i) => `<tr><td>${box(`c${i}`)}</td><td>${sel(`c${i}when`, whenLabels(), x.when)}<input type="text" name="c${i}cond" value="${esc(x.condition)}" placeholder="${esc(t("MTA20.Chronicle.ConditionPlaceholder"))}"><label>${t("MTA20.Chronicle.Review.InDays", { input: `<input type="number" name="c${i}days" value="${Number(x.in_days) || 0}" min="0" style="width:4em">` })} <small>${t("MTA20.Chronicle.Review.OnADateNote")}</small></label></td><td><input type="text" name="c${i}effect" value="${esc(x.effect)}"></td></tr>`);
  const old = waiting.map(x => `<tr><td>${sel(`o_${x.id}`, { keep: t("MTA20.Chronicle.Review.KeepWaiting"), landed: t("MTA20.Chronicle.Status.landed"), dropped: t("MTA20.Chronicle.Review.Drop") }, u.landed.includes(x.id) ? "landed" : u.dropped.includes(x.id) ? "dropped" : "keep")}</td><td colspan="2">${esc(x.effect)}</td></tr>`);
  return DialogV2.prompt({
    window: { title: t("MTA20.Chronicle.Review.Title", { name: folder.name }), icon: "fa-solid fa-timeline", resizable: true }, classes: ["mta20", "mta-dialog", "mta-chronicle-review"], position: { width: 760 },
    content: `<p class="mta-hint">${t("MTA20.Chronicle.Review.Hint")}</p>
      <label class="mta-stack"><span>${t("MTA20.Chronicle.Tab.timeline")}</span><input type="text" name="timeline" value="${esc(u.timeline)}"></label>
      ${rows.length ? `<h3>${t("MTA20.Chronicle.Review.Factions")}</h3><table class="mta-outcome-cast">${rows.join("")}</table>` : ""}
      ${schemes.length || news.length ? `<h3>${t("MTA20.Chronicle.Tab.schemes")}</h3><table class="mta-outcome-cast">${schemes.join("")}${news.join("")}</table>` : ""}
      ${cons.length ? `<h3>${t("MTA20.Chronicle.Review.NewConsequences")}</h3><table class="mta-outcome-cast">${cons.join("")}</table>` : ""}
      ${old.length ? `<h3>${t("MTA20.Chronicle.Review.Waiting")}</h3><table class="mta-outcome-cast">${old.join("")}</table>` : ""}`,
    ok: { label: "MTA20.Chronicle.Review.Button", icon: "fa-solid fa-check", callback: (ev, btn) => {
      const f = btn.form.elements, on = n => !!f[n]?.checked;
      return {
        timeline: f.timeline.value.trim(),
        factions: u.factions.map((x, i) => on(`f${i}`) ? { name: f[`f${i}name`].value, now: f[`f${i}now`].value.trim() } : null).filter(Boolean),
        schemes: u.schemes.filter(s => s.move !== "none" && c.schemes.some(x => x.name === s.name)).map((s, i) => on(`s${i}`) ? { name: s.name, move: s.move } : null).filter(Boolean),
        new_schemes: u.new_schemes.map((s, i) => on(`ns${i}`) ? { name: f[`ns${i}name`].value.trim(), goal: f[`ns${i}goal`].value.trim(), stages: f[`ns${i}stages`].value.split(/\n+/).map(x => x.trim()).filter(Boolean), every: Math.max(0, Number(f[`ns${i}every`]?.value) || 0) } : null).filter(Boolean),
        new_consequences: u.new_consequences.map((x, i) => on(`c${i}`) ? { effect: f[`c${i}effect`].value.trim(), when: f[`c${i}when`].value, condition: f[`c${i}cond`].value.trim(), days: Math.max(0, Number(f[`c${i}days`]?.value) || 0) } : null).filter(Boolean),
        old: Object.fromEntries(waiting.map(x => [x.id, f[`o_${x.id}`].value]))
      };
    } }, rejectClose: false
  });
}

/** Apply approved changes. */
export function applyUpdate(c, folder, a) {
  const tl = c.timeline.find(t => t.folderId === folder.id);
  if (tl && a.timeline) tl.line = a.timeline;
  for (const f of a.factions ?? []) {
    const x = c.factions.find(y => y.name.toLowerCase() === f.name.toLowerCase());
    if (x) { (x.history ??= []).push({ adventure: folder.name, was: x.now }); x.now = f.now; } else c.factions.push({ id: id(), name: f.name, now: f.now, history: [] });
  }
  for (const s of a.schemes ?? []) {
    const x = c.schemes.find(y => y.name === s.name); if (!x) continue;
    x.stage = Math.max(0, Math.min(x.stages.length - 1, x.stage + (s.move === "advance" ? 1 : -1)));
    (x.log ??= []).push(`${folder.name}: ${s.move}`);
    if (s.move === "advance" && x.stage === x.stages.length - 1) x.status = "done";
  }
  const now = game.time?.worldTime ?? 0;
  for (const s of a.new_schemes ?? []) if (s.name && s.stages.length) c.schemes.push({ id: id(), name: s.name, goal: s.goal, stages: s.stages, stage: 0, status: "active", log: [],
    every: s.every > 0 ? s.every : 0, next: s.every > 0 ? now + s.every * DAY : null });
  for (const x of a.new_consequences ?? []) if (x.effect) c.consequences.push({ id: id(), effect: x.effect, from: folder.name, when: x.when, condition: x.condition, status: "pending",
    due: x.when === "date" ? now + Math.max(1, x.days || 0) * DAY : null });
  for (const [cid, v] of Object.entries(a.old ?? {})) {
    const x = c.consequences.find(y => y.id === cid); if (!x || v === "keep") continue;
    x.status = v; if (v === "landed") x.landedIn = folder.name;
  }
  return c;
}

/** After an adventure's outcome is saved: the chronicle takes it in, then the world-level changes are proposed and reviewed. */
export async function chronicleAfterClose(folder, outcome, { follows = null, review = true } = {}) {
  const c = mergeOutcome(chronicle(), folder, outcome, { follows });
  await saveChronicle(c);
  if (!review || !aiReady()) return c;
  let u;
  try { ui.notifications.info(t("MTA20.Chronicle.Notify.Working")); u = await proposeUpdate(folder, outcome, c); }
  catch (err) { ui.notifications.warn(t("MTA20.Chronicle.Warn.ProposeFailed", { error: err.message })); return c; }
  const a = await reviewUpdate(folder, u, c);
  if (!a) return c;
  await saveChronicle(applyUpdate(c, folder, a));
  ui.notifications.info(t("MTA20.Chronicle.Notify.Updated"));
  return c;
}

/* ---------------- Word on the street ---------------- */

/** How many rumours a batch has, as the instructions say it ("Three to six" by default: Advanced settings). */
const rumourCount = () => { const t = span(adv("advRumours"), countWord); return t[0].toUpperCase() + t.slice(1); };
const RUMOUR_TASK = () => `# Task: Word on the street (Mage: The Ascension)
Write rumours the player characters could pick up between adventures: from the consequences about to land, the factions' changes and the schemes' visible signs. ${rumourCount()}, each one or two sentences, in the voice of the street, the Umbra, the Chantry gossip or the news. Hints, not answers: never reveal a secret plan, a hidden identity or a scheme's later stages. Some can be half wrong. No real-world politics. Original prose.`;
/** The rumour writer's instructions: the task, then the Storyteller's house style (which never lifts the secret-keeping). */
export const rumourSystem = () => withHouseStyle([RUMOUR_TASK()], "rumours");
export async function wordOnTheStreet() {
  const c = chronicle();
  if (!aiReady()) throw new AiError(t("MTA20.Chronicle.Warn.NeedAI"), { kind: "config" });
  if (chronicleEmpty(c)) throw new Error(t("MTA20.Rumours.Warn.Empty"));
  const ctx = chronicleText(c, { cast: true });
  const res = await generateStructured({ system: rumourSystem(), name: "rumours", maxTokens: Math.max(1500, adv("advRumours").hi * 250), context: `<chronicle>\n${ctx}\n</chronicle>`, prompt: "Write this week's rumours.",
    schema: { type: "object", additionalProperties: false, required: ["title", "rumours"], properties: { title: { type: "string" }, rumours: { type: "array", items: { type: "string" } } } } });
  const d = res.data;
  // A draft first, in a journal only the Storyteller can see: the AI could let a secret slip. Publishing moves it to
  // the players' journal (reviewRumours, publishRumours).
  const html = `<ul>${(d.rumours ?? []).map(r => `<li>${esc(r)}</li>`).join("")}</ul>`;
  let j = game.journal.find(x => x.getFlag("mta20", "wordOnTheStreetDraft"));
  if (!j) j = await JournalEntry.implementation.create({ name: t("MTA20.Rumours.DraftJournal"), ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE }, flags: { mta20: { wordOnTheStreetDraft: true } } });
  const [page] = await j.createEmbeddedDocuments("JournalEntryPage", [{ name: t("MTA20.Rumours.PageName", { date: fmtDay(), title: d.title || t("MTA20.Rumours.DefaultTitle") }), type: "text", text: { content: html }, sort: -Date.now() }]);
  return { journal: j, page, rumours: d.rumours ?? [], title: d.title || t("MTA20.Rumours.DefaultTitle"), draft: true };
}

/** Publish a draft of rumours (edited or as written): a page in "Word on the street", which the players can read. */
export async function publishRumours(draft, rumours = draft.rumours) {
  let j = game.journal.find(x => x.getFlag("mta20", "wordOnTheStreet"));
  if (!j) j = await JournalEntry.implementation.create({ name: t("MTA20.Rumours.Journal"), ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER }, flags: { mta20: { wordOnTheStreet: true } } });
  const list = rumours.map(r => String(r).trim()).filter(Boolean);
  const [page] = await j.createEmbeddedDocuments("JournalEntryPage", [{ name: draft.page?.name ?? t("MTA20.Rumours.PageName", { date: fmtDay(), title: draft.title ?? t("MTA20.Rumours.DefaultTitle") }), type: "text", text: { content: `<ul>${list.map(r => `<li>${esc(r)}</li>`).join("")}</ul>` }, sort: -Date.now() }]);
  await draft.page?.delete().catch(() => {});
  return { journal: j, page, rumours: list };
}

/** The Storyteller checks the drafted rumours (each editable) and publishes them, or keeps them as a draft. */
export async function reviewRumours(draft) {
  const rows = draft.rumours.map((r, i) => `<textarea name="r${i}" rows="2">${esc(r)}</textarea>`).join("");
  const out = await DialogV2.wait({
    window: { title: "MTA20.Rumours.Review.Title", icon: "fa-solid fa-newspaper" }, classes: ["mta20", "mta-dialog"], position: { width: 640 },
    content: `<p>${t("MTA20.Rumours.Review.Hint")}</p><div class="mta-stack">${rows}</div>`,
    buttons: [{ action: "publish", label: "MTA20.Rumours.Review.Publish", icon: "fa-solid fa-eye", default: true, callback: (ev, btn) => draft.rumours.map((r, i) => btn.form.elements[`r${i}`]?.value ?? r) },
      { action: "keep", label: "MTA20.Rumours.Review.Keep", icon: "fa-solid fa-floppy-disk" }],
    rejectClose: false
  });
  if (Array.isArray(out)) return { ...(await publishRumours(draft, out)), published: true };
  return { ...draft, published: false };
}

/** Write rumours, then check them before the players see them. */
export async function rumoursWithReview() {
  const r = await reviewRumours(await wordOnTheStreet());
  ui.notifications.info(r.published ? t("MTA20.Rumours.Notify.Published", { n: r.rumours.length, journal: r.journal.name }) : t("MTA20.Rumours.Notify.Draft", { journal: r.journal.name }));
  r.journal.sheet?.render(true, { pageId: r.page.id });
  return r;
}

/* ---------------- the window ---------------- */

export class ChronicleApp extends ApplicationV2 {
  static instance = null;
  static DEFAULT_OPTIONS = {
    id: "mta20-chronicle", classes: ["mta20", "mta-chronicle"],
    window: { title: "MTA20.Chronicle.Title", icon: "fa-solid fa-timeline", resizable: true },
    position: { width: 760, height: 720 },
    actions: { add: ChronicleApp.#onAdd, remove: ChronicleApp.#onRemove, stage: ChronicleApp.#onStage, rumours: ChronicleApp.#onRumours,
      tick: (ev, el) => advance(Number(el.dataset.s)), advanceBy: ChronicleApp.#onAdvanceBy, setDate: ChronicleApp.#onSetDate,
      travel: () => import("./timetravel.mjs").then(m => m.travelDialog()), home: () => import("./timetravel.mjs").then(m => m.returnDialog()),
      journal: () => chronicleJournal()?.sheet?.render(true), street: () => game.journal.find(x => x.getFlag("mta20", "wordOnTheStreet"))?.sheet?.render(true),
      open: (ev, el) => game.folders.get(el.dataset.folder)?.contents?.[0]?.sheet?.render(true),
      book: (ev, el) => import("./book.mjs").then(m => m.bookDialog(game.folders.get(el.dataset.folder))),
      film: (ev, el) => import("./film.mjs").then(m => m.storyFilmDialog(game.folders.get(el.dataset.folder))) }
  };
  constructor(...a) { super(...a); ChronicleApp.instance = this; }
  _onClose(o) { super._onClose?.(o); if (ChronicleApp.instance === this) ChronicleApp.instance = null; }
  tab = "world";

  async _renderHTML() {
    const c = chronicle();
    const div = document.createElement("div");
    div.className = "mta-chron";
    const tabs = Object.fromEntries(["world", "schemes", "consequences", "cast", "timeline"].map(k => [k, t(`MTA20.Chronicle.Tab.${k}`)]));
    const WHEN = whenLabels(), STATUS = statusLabels();
    const inp = (path, v, ph = "") => `<input type="text" data-path="${path}" value="${esc(v)}" placeholder="${esc(ph)}">`;
    const rm = (list, i) => `<a data-action="remove" data-list="${list}" data-i="${i}" data-tooltip="${esc(t("MTA20.Common.Remove"))}"><i class="fa-solid fa-trash"></i></a>`;
    const body = {
      world: `<table class="mta-chron-table">${c.factions.map((f, i) => `<tr><td>${inp(`factions.${i}.name`, f.name, t("MTA20.Chronicle.Ph.Faction"))}</td><td>${inp(`factions.${i}.now`, f.now, t("MTA20.Chronicle.Ph.FactionNow"))}</td><td>${rm("factions", i)}</td></tr>`).join("")}</table>
        <a class="mta-btn" data-action="add" data-list="factions"><i class="fa-solid fa-plus"></i> ${t("MTA20.Chronicle.AddFaction")}</a>`,
      schemes: c.schemes.map((s, i) => `<fieldset class="mta-fieldset"><legend>${inp(`schemes.${i}.name`, s.name, t("MTA20.Chronicle.Ph.Scheme"))} ${rm("schemes", i)}</legend>
        <label>${t("MTA20.Chronicle.Goal")} ${inp(`schemes.${i}.goal`, s.goal)}</label>
        <label class="mta-stack"><span>${t("MTA20.Chronicle.StagesLabel")}</span><textarea data-path="schemes.${i}.stages" rows="4">${esc(s.stages.join("\n"))}</textarea></label>
        <div class="mta-form-row"><label>${t("MTA20.Chronicle.EveryDays", { input: `<input type="number" min="0" data-path="schemes.${i}.every" data-kind="days" value="${s.every ?? 0}" style="width:4em">` })}</label>
          ${s.every > 0 ? `<label>${t("MTA20.Chronicle.NextOn")} <input type="date" data-path="schemes.${i}.next" data-kind="day" value="${s.next != null ? isoAt(s.next).slice(0, 10) : ""}"></label>` : `<span class="mta-hint">${t("MTA20.Chronicle.OnlyAdventuresHint")}</span>`}</div>
        <div class="mta-form-row"><span>${t("MTA20.Chronicle.NowAtStage", { n: s.stage + 1, total: s.stages.length, stage: esc(s.stages[s.stage] ?? "") })}</span>
          <a class="mta-btn small" data-action="stage" data-i="${i}" data-d="-1"><i class="fa-solid fa-backward-step"></i> ${t("MTA20.Chronicle.FallsBack")}</a><a class="mta-btn small" data-action="stage" data-i="${i}" data-d="1"><i class="fa-solid fa-forward-step"></i> ${t("MTA20.Chronicle.AdvancesButton")}</a>
          <select data-path="schemes.${i}.status">${SCHEME_STATUS.map(v => `<option value="${v}" ${v === s.status ? "selected" : ""}>${schemeStatus(v)}</option>`).join("")}</select></div></fieldset>`).join("")
        + `<a class="mta-btn" data-action="add" data-list="schemes"><i class="fa-solid fa-plus"></i> ${t("MTA20.Chronicle.AddScheme")}</a>`,
      consequences: `<table class="mta-chron-table">${c.consequences.map((x, i) => `<tr><td>${inp(`consequences.${i}.effect`, x.effect, t("MTA20.Chronicle.Ph.Effect"))}<small>${esc(x.from ? t("MTA20.Chronicle.From", { name: x.from }) : "")}${x.landedIn ? `; ${t("MTA20.Chronicle.LandedIn", { name: esc(x.landedIn) })}` : ""}</small></td>
          <td><select data-path="consequences.${i}.when">${Object.entries(WHEN).map(([v, l]) => `<option value="${v}" ${v === x.when ? "selected" : ""}>${l}</option>`).join("")}</select>${x.when === "condition" ? inp(`consequences.${i}.condition`, x.condition, t("MTA20.Chronicle.ConditionPlaceholder")) : ""}${x.when === "date" ? `<input type="date" data-path="consequences.${i}.due" data-kind="day" value="${x.due != null ? isoAt(x.due).slice(0, 10) : ""}">` : ""}</td>
          <td><select data-path="consequences.${i}.status">${Object.entries(STATUS).map(([v, l]) => `<option value="${v}" ${v === x.status ? "selected" : ""}>${l}</option>`).join("")}</select></td><td>${rm("consequences", i)}</td></tr>`).join("")}</table>
        <a class="mta-btn" data-action="add" data-list="consequences"><i class="fa-solid fa-plus"></i> ${t("MTA20.Chronicle.AddConsequence")}</a>`,
      cast: `<h3>${t("MTA20.Chronicle.RecurringCast")}</h3><table class="mta-chron-table">${c.cast.map((p, i) => `<tr><td><b>${esc(p.name)}</b><br><small>${esc((p.appearances ?? []).join(", "))}</small></td>
          <td><select data-path="cast.${i}.fate">${FATES.map(v => `<option value="${v}" ${v === p.fate ? "selected" : ""}>${t(`MTA20.Chronicle.Fate.${v}`)}</option>`).join("")}</select></td>
          <td>${inp(`cast.${i}.now`, p.now, t("MTA20.Chronicle.Ph.CastNow"))}${inp(`cast.${i}.attitude`, p.attitude, t("MTA20.Chronicle.Ph.Attitude"))}</td><td>${rm("cast", i)}</td></tr>`).join("")}</table>
        <h3>${t("MTA20.Chronicle.Places")}</h3><table class="mta-chron-table">${c.places.map((p, i) => `<tr><td>${inp(`places.${i}.name`, p.name)}</td><td>${inp(`places.${i}.now`, p.now, t("MTA20.Chronicle.Ph.PlaceNow"))}</td><td>${rm("places", i)}</td></tr>`).join("")}</table>
        <a class="mta-btn" data-action="add" data-list="places"><i class="fa-solid fa-plus"></i> ${t("MTA20.Chronicle.AddPlace")}</a>`,
      timeline: (timelineTree(c).length ? `<ul class="mta-chron-tree">${timelineTree(c).map(({ t: e, depth }) => `<li style="margin-left:${depth * 1.4}em">${depth ? "↳ " : ""}<a data-action="open" data-folder="${e.folderId}"><b>${esc(e.name)}</b></a>${e.on != null ? ` <small>${esc(spanText(e))}</small>` : ""}${e.follows ? "" : ` <small>${t("MTA20.Chronicle.NewSeed")}</small>`}${aiReady() ? ` <a class="mta-ai mta-ai-icon" data-action="book" data-folder="${e.folderId}" data-tooltip="${esc(t("MTA20.Chronicle.Tip.Book"))}"><i class="fa-solid fa-book"></i></a> <a class="mta-ai mta-ai-icon" data-action="film" data-folder="${e.folderId}" data-tooltip="${esc(t("MTA20.Chronicle.Tip.Film"))}"><i class="fa-solid fa-film"></i></a>` : ""}<br><small>${esc(e.line || cut(e.summary, 300))}</small></li>`).join("")}</ul>`
        : `<p class="mta-hint">${t("MTA20.Chronicle.NoAdventures")}</p>`)
        + (c.trips?.length ? `<h3>${t("MTA20.Chronicle.Trips")}</h3><ul class="mta-chron-tree">${c.trips.map(x => `<li><i class="fa-solid fa-hourglass-half"></i> ${esc(tripText(x))}</li>`).join("")}</ul>` : "")
    };
    const trip = tripNow();
    const clock = `<div class="mta-chron-clock"><i class="fa-solid fa-clock"></i> ${trip ? `<span>${t("MTA20.Chronicle.Clock.Here")}</span> <b>${esc(fmt())}</b> <span class="mta-chron-home">${t("MTA20.Chronicle.Clock.Home", { date: esc(fmt(trip.home)) })}</span>` : `<b>${esc(fmt())}</b>`}
      <a class="mta-btn small" data-action="tick" data-s="3600">${t("MTA20.Chronicle.Clock.PlusHour")}</a><a class="mta-btn small" data-action="tick" data-s="${DAY}">${t("MTA20.Chronicle.Clock.PlusDay")}</a><a class="mta-btn small" data-action="tick" data-s="${7 * DAY}">${t("MTA20.Chronicle.Clock.PlusWeek")}</a>
      <a class="mta-btn small" data-action="advanceBy"><i class="fa-solid fa-forward"></i> ${t("MTA20.Chronicle.Clock.Advance")}</a><a class="mta-btn small" data-action="setDate"><i class="fa-solid fa-calendar-day"></i> ${t("MTA20.Chronicle.Clock.SetDate")}</a>
      ${trip ? `<a class="mta-btn small active" data-action="home"><i class="fa-solid fa-house"></i> ${t("MTA20.Chronicle.Clock.ReturnHome")}</a>` : `<a class="mta-btn small" data-action="travel"><i class="fa-solid fa-hourglass-half"></i> ${t("MTA20.Chronicle.Clock.Travel")}</a>`}</div>`;
    div.innerHTML = `${clock}<nav class="mta-chron-tabs">${Object.entries(tabs).map(([k, l]) => `<a data-tab="${k}" class="${k === this.tab ? "active" : ""}">${l}</a>`).join("")}</nav>
      <section class="mta-chron-body">${body[this.tab]}</section>
      <footer class="mta-form-row">${aiReady() ? `<button type="button" class="mta-btn mta-ai" data-action="rumours"><i class="fa-solid fa-comments"></i> ${t("MTA20.Rumours.Button")}</button>` : ""}
        <a class="mta-btn" data-action="street"><i class="fa-solid fa-newspaper"></i> ${t("MTA20.Chronicle.OpenStreet")}</a>
        <a class="mta-btn" data-action="journal"><i class="fa-solid fa-book"></i> ${t("MTA20.Chronicle.OpenJournal")}</a>
        <span class="mta-hint">${t("MTA20.Chronicle.SavesAsYouGo")}</span></footer>`;
    return div;
  }
  _replaceHTML(result, content) {
    content.replaceChildren(result);
    content.querySelectorAll("[data-tab]").forEach(a => a.addEventListener("click", () => { this.tab = a.dataset.tab; this.render(); }));
    content.querySelectorAll("[data-path]").forEach(el => el.addEventListener("change", async () => {
      const c = chronicle(), path = el.dataset.path, kind = el.dataset.kind;
      let v = path.endsWith(".stages") ? el.value.split(/\n+/).map(x => x.trim()).filter(Boolean) : el.value;
      if (kind === "day") v = el.value ? timeOf(`${el.value}T12:00`) : null;
      if (kind === "days") {
        v = Math.max(0, Number(el.value) || 0);
        // A pace set for the first time starts from today.
        const s = foundry.utils.getProperty(c, path.replace(/\.every$/, ""));
        if (s && v > 0 && s.next == null) s.next = (game.time?.worldTime ?? 0) + v * DAY;
      }
      foundry.utils.setProperty(c, path, v);
      await saveChronicle(c);
    }));
  }
  static async #onAdd(ev, el) {
    const c = chronicle(), list = el.dataset.list;
    const blankOf = { factions: { id: id(), name: "", now: "", history: [] }, schemes: { id: id(), name: "", goal: "", stages: [t("MTA20.Chronicle.BlankStage.First"), t("MTA20.Chronicle.BlankStage.Grows"), t("MTA20.Chronicle.BlankStage.Endgame")], stage: 0, status: "active", log: [] },
      consequences: { id: id(), effect: "", from: "", when: "later", condition: "", status: "pending" }, places: { name: "", now: "" } };
    c[list].push(blankOf[list]); await saveChronicle(c);
  }
  static async #onAdvanceBy() {
    // The amount stays in English units ("1 week"): that's what parseSpan reads.
    const v = await DialogV2.prompt({ window: { title: "MTA20.Clock.AdvanceDialog.Title" }, content: `<p>${t("MTA20.Clock.AdvanceDialog.Content")}</p><input type="text" name="span" value="1 week" autofocus>`,
      ok: { label: "MTA20.Clock.AdvanceDialog.Button", callback: (ev, btn) => btn.form.elements.span.value }, rejectClose: false });
    if (!v) return;
    const s = parseSpan(v); if (s == null) return ui.notifications.warn(t("MTA20.Clock.Warn.BadSpan", { text: v }));
    await advance(s);
  }
  static async #onSetDate() {
    const v = await DialogV2.prompt({ window: { title: "MTA20.Clock.SetDateDialog.Title" }, content: `<p>${t("MTA20.Clock.SetDateDialog.Content")}</p><input type="datetime-local" name="d" value="${isoAt()}">`,
      ok: { label: "MTA20.Clock.SetDateDialog.Button", callback: (ev, btn) => btn.form.elements.d.value }, rejectClose: false });
    if (v) await setDate(v);
  }
  static async #onRemove(ev, el) { const c = chronicle(); c[el.dataset.list].splice(Number(el.dataset.i), 1); await saveChronicle(c); }
  static async #onStage(ev, el) {
    const c = chronicle(), s = c.schemes[Number(el.dataset.i)]; if (!s) return;
    s.stage = Math.max(0, Math.min(s.stages.length - 1, s.stage + Number(el.dataset.d))); await saveChronicle(c);
  }
  static async #onRumours(ev, el) {
    el.disabled = true; el.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> ${t("MTA20.Rumours.Writing")}`;
    try { await rumoursWithReview(); }
    catch (err) { ui.notifications.error(t("MTA20.Rumours.NoRumours", { error: err.message })); }
    this.render();
  }
}

export function openChronicle() {
  if (!game.user.isGM) return ui.notifications.warn(t("MTA20.Chronicle.Warn.GMOnly"));
  return (ChronicleApp.instance ?? new ChronicleApp()).render({ force: true });
}

export function registerChronicle() {
  Hooks.on("chatMessage", (log, message) => {
    if (!/^\/chronicle\b/i.test(String(message).replace(/<[^>]+>/g, " ").trim())) return true;
    openChronicle(); return false;
  });
}
