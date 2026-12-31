/**
 * Adventures and how they follow one another (Storyteller only).
 *
 *  - An adventure is a folder in the Journal sidebar (e.g. "The Rooms That Weren't There"), with flags.mta20.adventure:
 *    { status: "running" | "played", follows: <folder id> | null, startedAt, playedAt }. Its outcome is kept on its
 *    Outcome journal (Storyteller only: players can't open it, though Foundry sends it to their browsers like any world
 *    document), never on the folder, which players see in the Journal sidebar. A new story from the
 *    Journal Generator (or the co-GM's create_adventure) gets its own folder. The Actors, Items and Scenes folders with
 *    the same name belong to it.
 *  - Close the adventure (the folder's right-click menu): the AI reads its journals, the session recaps from its time,
 *    the co-GM's story bible and your notes, and drafts the outcome: what was resolved, what's still open, what rippled
 *    out into the world, and what became of each NPC (with a suggestion: bring them back, maybe, or leave them out). You
 *    edit and save it: an "Outcome" journal goes in the folder and the adventure counts as played.
 *  - Follow adventure seed (Journal Generator → Story, and create_adventure): only played adventures can be followed.
 *    The new adventure is written as what comes next: the outcome, its open threads and ripples, the places, and the
 *    NPCs you chose to bring back (the same actors, not copies; their notes get what happened to them). The players are
 *    taken to know the earlier adventures' people, items and places already.
 */
import { generateStructured, aiReady, AiError } from "../ai/providers.mjs";
import { chronicleAfterClose, chronicleText, chronicle, chronicleEmpty } from "./chronicle.mjs";
import { t, tEn, hasT } from "../i18n.mjs";
import { bibleFor, bibleJournal, currentAdventure } from "./cogm-tools/story.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const strip = h => String(h ?? "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const cut = (t, n) => (t.length > n ? `${t.slice(0, n)}…` : t);

/* ---------------- adventures ---------------- */

export const advFlag = folder => folder?.getFlag?.("mta20", "adventure") ?? null;
export const adventures = () => game.folders.filter(f => f.type === "JournalEntry" && advFlag(f));
export const playedAdventures = () => adventures().filter(f => advFlag(f).status === "played")
  .sort((a, b) => (advFlag(b).playedAt ?? 0) - (advFlag(a).playedAt ?? 0));

/** A new adventure's folder (named after it; a number is added if the name is taken). */
export async function adventureFolder(name, { follows = null } = {}) {
  let n = String(name || t("MTA20.Adventures.DefaultName")).trim(), i = 2;
  const base = n;
  while (game.folders.some(f => f.type === "JournalEntry" && f.name === n)) n = `${base} (${i++})`;
  return Folder.implementation.create({ name: n, type: "JournalEntry", color: "#3a1d5e",
    flags: { mta20: { adventure: { status: "running", follows: follows || null, startedAt: Date.now() } } } });
}

/** Every journal entry in the folder and its subfolders. */
export function journalsIn(folder) {
  const ids = new Set([folder.id, ...folder.getSubfolders(true).map(f => f.id)]);
  return game.journal.filter(j => ids.has(j.folder?.id));
}
/** The actors that belong to the adventure: the Actors folder of the same name (and its subfolders). */
export function adventureActors(folder) {
  const top = game.folders.find(f => f.type === "Actor" && f.name === folder.name);
  if (!top) return [];
  const ids = new Set([top.id, ...top.getSubfolders(true).map(f => f.id)]);
  return game.actors.filter(a => ids.has(a.folder?.id));
}
/** The actor for an NPC of this adventure: its own folder first, then anywhere in the world by name. */
export function castActor(folder, name) {
  const n = String(name ?? "").trim().toLowerCase();
  return adventureActors(folder).find(a => a.name.toLowerCase() === n) ?? game.actors.find(a => a.name.toLowerCase() === n && !a.hasPlayerOwner) ?? null;
}
export const outcomeJournal = folder => game.journal.find(j => j.getFlag("mta20", "adventureOutcome") === folder.id);
/** An adventure's outcome (the Storyteller's): from its Outcome journal; older worlds kept it on the folder. */
export const outcomeOf = folder => (folder ? (outcomeJournal(folder)?.getFlag("mta20", "outcome") ?? advFlag(folder)?.outcome ?? null) : null);
/** Keep an outcome on the adventure's Outcome journal (made if missing), for the Storyteller's eyes only. */
export async function keepOutcome(folder, outcome) {
  const html = outcomeHtml(outcome);
  const old = outcomeJournal(folder);
  if (old) { await old.pages.contents[0]?.update({ "text.content": html }); await old.unsetFlag("mta20", "outcome"); await old.setFlag("mta20", "outcome", outcome); return old; }
  return JournalEntry.implementation.create({ name: t("MTA20.Adventures.OutcomeName", { name: folder.name }), folder: folder.id, ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE },
    pages: [{ name: t("MTA20.Adventures.OutcomePage"), type: "text", text: { content: html } }], flags: { mta20: { adventureOutcome: folder.id, outcome } } });
}

/* ---------------- closing an adventure: the outcome ---------------- */

const OUTCOME_TASK = `# Task: the outcome of an adventure in a Mage: The Ascension chronicle
The players have finished this adventure. From its journals (the plan as written), the session recaps (what actually happened at the table), the co-GM's notes and the Storyteller's own notes, write what came of it, for the Storyteller and for whoever writes the next adventure.
- What actually happened wins over what was planned: if the recaps or notes say the villain escaped, they escaped.
- summary: one or two paragraphs: how it ended and what it changed.
- resolved: what is settled now. open_threads: questions, leads and enemies left loose. ripples: two to five consequences beyond this adventure, some local and some elsewhere in the world (a Convention moves its project, a rival notices the cabal, a Node goes quiet), each a sentence that a later adventure could pick up.
- cast: every named NPC who mattered: fate (alive, dead, escaped, captured, changed, unknown), now (where they are and what they want now, one sentence), attitude (how they feel about the player characters, naming any one in particular), and return: "bring" (a natural recurring character: an escaped villain, an ally with a debt), "maybe", or "leave" (dead, finished, or forgettable).
- items: notable objects and where they are now. places: locations and their state now.
Original prose only. Don't invent events the sources don't support; when unsure, say so ("unknown").`;

const OUTCOME_SCHEMA = {
  type: "object", additionalProperties: false, required: ["summary", "resolved", "open_threads", "ripples", "cast", "items", "places"],
  properties: {
    summary: { type: "string" },
    resolved: { type: "array", items: { type: "string" } }, open_threads: { type: "array", items: { type: "string" } }, ripples: { type: "array", items: { type: "string" } },
    cast: { type: "array", items: { type: "object", additionalProperties: false, required: ["name", "fate", "now", "attitude", "return"], properties: {
      name: { type: "string" }, fate: { type: "string", enum: ["alive", "dead", "escaped", "captured", "changed", "unknown"] }, now: { type: "string" }, attitude: { type: "string" },
      return: { type: "string", enum: ["bring", "maybe", "leave"] } } } },
    items: { type: "array", items: { type: "object", additionalProperties: false, required: ["name", "now"], properties: { name: { type: "string" }, now: { type: "string" } } } },
    places: { type: "array", items: { type: "object", additionalProperties: false, required: ["name", "now"], properties: { name: { type: "string" }, now: { type: "string" } } } }
  }
};

/** The session recaps from the adventure's time that no other adventure has claimed. */
function recapsFor(folder) {
  const f = advFlag(folder) ?? {};
  const from = f.startedAt ?? folder._stats?.createdTime ?? 0;
  return game.journal.filter(j => { const r = j.getFlag("mta20", "recap"); return r && !r.adventure && (r.to ?? 0) >= from; })
    .sort((a, b) => a.getFlag("mta20", "recap").to - b.getFlag("mta20", "recap").to);
}

/** The session recaps of an adventure: the ones it claimed when it was closed, or (still running) those since it started. */
export function adventureRecaps(folder) {
  const own = game.journal.filter(j => j.getFlag("mta20", "recap")?.adventure === folder.id);
  return (own.length || advFlag(folder)?.status === "played" ? own : recapsFor(folder)).sort((a, b) => a.getFlag("mta20", "recap").to - b.getFlag("mta20", "recap").to);
}

/** What the outcome is written from. */
export function outcomeSources(folder, notes = "") {
  const parts = [];
  const journals = journalsIn(folder).filter(j => !j.getFlag("mta20", "adventureOutcome"));
  let budget = 24000;
  for (const j of journals) {
    const text = cut(strip(j.pages.contents.map(p => p.text?.content ?? "").join(" ")), Math.min(6000, budget));
    if (!text) continue;
    parts.push(`<journal name="${esc(j.name)}">\n${text}\n</journal>`); budget -= text.length; if (budget <= 0) break;
  }
  const recaps = recapsFor(folder);
  if (recaps.length) parts.push(`<session_recaps>\n${recaps.map(j => `## ${j.name}\n${cut(strip(j.pages.contents.map(p => p.text?.content ?? "").join(" ")), 4000)}`).join("\n\n")}\n</session_recaps>`);
  // This adventure's own story bible (or, for the one in progress, the bible the Game master is using).
  const bible = bibleFor(folder) ?? (currentAdventure()?.id === folder.id ? bibleJournal() : null);
  if (bible) {
    const pages = bible.pages.filter(p => ["Session log", "NPCs and agendas", "Threads and clues"].includes(p.name));
    const t = pages.map(p => `## ${p.name}\n${cut(strip(p.text?.content), 3000)}`).join("\n\n");
    if (strip(t)) parts.push(`<co_gm_story_bible>\n${t}\n</co_gm_story_bible>`);
  }
  const cast = adventureActors(folder).filter(a => !a.hasPlayerOwner).map(a => a.name);
  if (cast.length) parts.push(`The adventure's NPC actors: ${cast.join(", ")}.`);
  const pcs = game.actors.filter(a => a.hasPlayerOwner && ["mage", "mortal", "sorcerer"].includes(a.type)).map(a => a.name);
  if (pcs.length) parts.push(`The player characters: ${pcs.join(", ")}.`);
  if (String(notes).trim()) parts.push(`<storyteller_notes>\n${String(notes).trim()}\n</storyteller_notes>`);
  return { context: parts.join("\n\n"), recaps, journals };
}

/** Draft the outcome with the AI. */
export async function draftOutcome(folder, notes = "", { signal } = {}) {
  if (!aiReady()) throw new AiError(t("MTA20.JournalBuild.Error.NoAi"), { kind: "config" });
  const { context, recaps, journals } = outcomeSources(folder, notes);
  if (!journals.length && !recaps.length && !String(notes).trim()) throw new Error(t("MTA20.Adventures.Error.NothingToRead"));
  const res = await generateStructured({ system: [OUTCOME_TASK], context, prompt: `The adventure: "${folder.name}". Write its outcome.`, schema: OUTCOME_SCHEMA, name: "adventure_outcome", maxTokens: 4000, signal });
  return { outcome: res.data, recaps };
}

const list = (h, a) => a?.length ? `<h2>${h}</h2><ul>${a.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : "";
/** A fate as shown (the stored value is the English enum: alive, dead…); `tr` = tEn for the English. */
export const fateLabel = (fate, tr = t) => (FATES.includes(fate) && hasT(`MTA20.Adventures.Fate.${fate}`) ? tr(`MTA20.Adventures.Fate.${fate}`) : fate);
/** The outcome as journal HTML. `tr`: t (the Storyteller's language) or tEn (for the AI when there's no journal). */
function outcomeHtml(o, tr = t) {
  const h = k => tr(`MTA20.Adventures.Heading.${k}`);
  return `${String(o.summary ?? "").split(/\n{2,}/).map(p => `<p>${esc(p.trim())}</p>`).join("")}
    ${list(h("Resolved"), o.resolved)}${list(h("OpenThreads"), o.open_threads)}${list(h("Ripples"), o.ripples)}
    ${o.cast?.length ? `<h2>${h("CastNow")}</h2><ul>${o.cast.map(c => `<li><b>${esc(c.name)}</b> (${esc(fateLabel(c.fate, tr))}): ${esc(c.now)}${c.attitude ? ` <em>${esc(c.attitude)}</em>` : ""}</li>`).join("")}</ul>` : ""}
    ${list(h("Items"), (o.items ?? []).map(i => `${i.name}: ${i.now}`))}${list(h("Places"), (o.places ?? []).map(p => `${p.name}: ${p.now}`))}`;
}

/** Save an outcome: the Outcome journal in the folder, the recaps it read, and the adventure counts as played. */
export async function saveOutcome(folder, outcome, recaps = []) {
  await keepOutcome(folder, outcome);
  for (const j of recaps) await j.setFlag("mta20", "recap", { ...j.getFlag("mta20", "recap"), adventure: folder.id });
  await folder.setFlag("mta20", "adventure", { ...(advFlag(folder) ?? { follows: null, startedAt: folder._stats?.createdTime ?? Date.now() }), status: "played", playedAt: Date.now() });
  if (advFlag(folder)?.outcome) await folder.update({ "flags.mta20.adventure.-=outcome": null });
}

const lines = t => String(t ?? "").split(/\n+/).map(x => x.trim()).filter(Boolean);
const FATES = ["alive", "dead", "escaped", "captured", "changed", "unknown"];
const RETURNS = { get bring() { return t("MTA20.Adventures.Return.bring"); }, get maybe() { return t("MTA20.Adventures.Return.maybe"); }, get leave() { return t("MTA20.Adventures.Return.leave"); } };
const sel = (name, opts, cur) => `<select name="${name}">${(Array.isArray(opts) ? opts.map(o => [o, fateLabel(o)]) : Object.entries(opts)).map(([v, l]) => `<option value="${v}" ${v === cur ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>`;

/** Without the AI (none set up, or the Basic tier): an outcome to fill in by hand, from the notes and the adventure's NPCs. */
function handOutcome(folder, notes = "") {
  const cast = adventureActors(folder).filter(a => !a.hasPlayerOwner).map(a => ({ name: a.name, fate: "unknown", return: "maybe", now: "", attitude: "" }));
  return { summary: String(notes ?? "").trim(), resolved: [], open_threads: [], ripples: [], cast, items: [], places: [] };
}

/** Close the adventure: notes, the AI's draft (or, without the AI, a blank one), your edits, saved. */
export async function closeAdventure(folder) {
  if (!game.user.isGM) return;
  const ai = aiReady();
  const notes = await foundry.applications.api.DialogV2.prompt({
    window: { title: t("MTA20.Adventures.Close.Title", { name: folder.name }), icon: "fa-solid fa-flag-checkered" }, classes: ["mta20", "mta-dialog"], position: { width: 520 },
    content: `<p>${t(ai ? "MTA20.Adventures.Close.Intro" : "MTA20.Adventures.Close.IntroNoAi")}</p>
      <label class="mta-stack"><span>${t("MTA20.Adventures.Close.WhatHappened")} <small>${t("MTA20.Adventures.Close.WhatHappenedHint")}</small></span><textarea name="notes" rows="5"></textarea></label>`,
    ok: { label: ai ? "MTA20.Adventures.Close.Draft" : "MTA20.Adventures.Close.Write", icon: ai ? "fa-solid fa-wand-magic-sparkles" : "fa-solid fa-pen", class: ai ? "mta-ai" : "", callback: (ev, btn) => btn.form.elements.notes.value }, rejectClose: false
  });
  if (notes === null || notes === undefined) return;
  let draft;
  if (ai) {
    ui.notifications.info(t("MTA20.Adventures.Notify.Reading", { name: folder.name }));
    try { draft = await draftOutcome(folder, notes); }
    catch (err) { return ui.notifications.error(t("MTA20.Adventures.Notify.DraftFailed", { error: err.message })); }
  } else draft = { outcome: handOutcome(folder, notes), recaps: outcomeSources(folder, notes).recaps };
  const o = await reviewOutcome(folder, draft.outcome);
  if (!o) return;
  await saveOutcome(folder, o, draft.recaps);
  ui.notifications.info(t("MTA20.Adventures.Notify.Played", { name: folder.name }));
  // The chronicle takes it in, then you review what it did to the wider world.
  await chronicleAfterClose(folder, o, { follows: advFlag(folder)?.follows ?? null });
}

/** The draft, editable. Returns the outcome as saved, or null. */
export async function reviewOutcome(folder, o) {
  const cast = (o.cast ?? []).map((c, i) => `<tr><td>${esc(c.name)}<input type="hidden" name="c${i}name" value="${esc(c.name)}"></td><td>${sel(`c${i}fate`, FATES, c.fate)}</td>
    <td>${sel(`c${i}return`, RETURNS, c.return)}</td><td><input type="text" name="c${i}now" value="${esc(c.now)}"><input type="hidden" name="c${i}att" value="${esc(c.attitude)}"></td></tr>`).join("");
  return foundry.applications.api.DialogV2.prompt({
    window: { title: t("MTA20.Adventures.Review.Title", { name: folder.name }), icon: "fa-solid fa-flag-checkered", resizable: true }, classes: ["mta20", "mta-dialog", "mta-outcome"], position: { width: 720 },
    content: `<p class="mta-hint">${t("MTA20.Adventures.Review.Hint")}</p>
      <label class="mta-stack"><span>${t("MTA20.Adventures.Review.HowItEnded")}</span><textarea name="summary" rows="5">${esc(o.summary)}</textarea></label>
      <label class="mta-stack"><span>${t("MTA20.Adventures.Review.Resolved")} <small>${t("MTA20.Adventures.Review.OnePerLine")}</small></span><textarea name="resolved" rows="3">${esc((o.resolved ?? []).join("\n"))}</textarea></label>
      <label class="mta-stack"><span>${t("MTA20.Adventures.Review.OpenThreads")}</span><textarea name="open" rows="3">${esc((o.open_threads ?? []).join("\n"))}</textarea></label>
      <label class="mta-stack"><span>${t("MTA20.Adventures.Review.Ripples")}</span><textarea name="ripples" rows="3">${esc((o.ripples ?? []).join("\n"))}</textarea></label>
      ${cast ? `<table class="mta-outcome-cast"><tr><th>${t("MTA20.Adventures.Review.Npc")}</th><th>${t("MTA20.Adventures.Review.Fate")}</th><th>${t("MTA20.Adventures.Review.NextTime")}</th><th>${t("MTA20.Adventures.Review.Now")}</th></tr>${cast}</table>` : ""}
      <label class="mta-stack"><span>${t("MTA20.Adventures.Review.Items")} <small>${t("MTA20.Adventures.Review.ItemsHint")}</small></span><textarea name="items" rows="2">${esc((o.items ?? []).map(i => `${i.name}: ${i.now}`).join("\n"))}</textarea></label>
      <label class="mta-stack"><span>${t("MTA20.Adventures.Review.Places")} <small>${t("MTA20.Adventures.Review.PlacesHint")}</small></span><textarea name="places" rows="2">${esc((o.places ?? []).map(p => `${p.name}: ${p.now}`).join("\n"))}</textarea></label>`,
    ok: { label: "MTA20.Adventures.Review.Save", icon: "fa-solid fa-check", callback: (ev, btn) => {
      const f = btn.form.elements, pair = t => { const i = t.indexOf(":"); return i > 0 ? { name: t.slice(0, i).trim(), now: t.slice(i + 1).trim() } : { name: t, now: "" }; };
      return { summary: f.summary.value.trim(), resolved: lines(f.resolved.value), open_threads: lines(f.open.value), ripples: lines(f.ripples.value),
        cast: (o.cast ?? []).map((c, i) => ({ name: f[`c${i}name`].value, fate: f[`c${i}fate`].value, return: f[`c${i}return`].value, now: f[`c${i}now`].value.trim(), attitude: f[`c${i}att`].value })),
        items: lines(f.items.value).map(pair), places: lines(f.places.value).map(pair) };
    } }, rejectClose: false
  });
}

/* ---------------- following an adventure ---------------- */

/** The NPCs a follow-up can bring back: the outcome's cast (with their actors). */
export function followCast(folder) {
  const o = outcomeOf(folder);
  return (o?.cast ?? []).map(c => ({ ...c, actor: castActor(folder, c.name) }));
}

/**
 * What the writer is told about the adventure it follows. `picks`: { name: "bring" | "maybe" | "leave" } (defaults: the
 * outcome's suggestion). Returns the text and the NPCs that come back, with their actors.
 */
export function followContext(folder, picks = {}) {
  const f = advFlag(folder) ?? {}, o = outcomeOf(folder) ?? {};
  const journal = outcomeJournal(folder);
  const told = journal ? cut(strip(journal.pages.contents.map(p => p.text?.content ?? "").join(" ")), 6000) : cut(strip(outcomeHtml(o, tEn)), 6000);
  const cast = followCast(folder).map(c => ({ ...c, pick: picks[c.name] ?? c.return }));
  const chain = [];
  for (let p = game.folders.get(f.follows), n = 0; p && n < 6; p = game.folders.get(advFlag(p)?.follows), n++) chain.push(p);
  const before = chain.length ? `Before that: ${chain.map((p, i) => i === 0 ? `"${p.name}" (${cut(outcomeOf(p)?.summary ?? "", 700)})` : `"${p.name}"`).join("; then before it, ")}.` : "";
  const fmt = c => `- ${c.name} (${c.fate}): ${c.now}${c.attitude ? ` Attitude: ${c.attitude}` : ""}`;
  const bring = cast.filter(c => c.pick === "bring"), maybe = cast.filter(c => c.pick === "maybe"), leave = cast.filter(c => c.pick === "leave");
  const text = [`<follows_adventure name="${esc(folder.name)}">`,
    `This new adventure follows "${folder.name}", which the players have played. What came of it:`, told, before,
    bring.length ? `Bring back (they must appear, as the same people, changed by what happened; use exactly these names):\n${bring.map(fmt).join("\n")}` : "",
    maybe.length ? `May appear if it fits (same names):\n${maybe.map(fmt).join("\n")}` : "",
    leave.length ? `Leave out: ${leave.map(c => c.name).join(", ")}.` : "",
    "The players already know the earlier adventures' people, items and places: build on them as known, don't introduce them again. Give this adventure its own new threat or mystery that grows out of the open threads and ripples, so it feels connected but stands on its own.",
    "</follows_adventure>"].filter(Boolean).join("\n\n");
  // The wider chronicle: consequences due now, schemes in motion, the factions, who's alive or dead.
  const world = chronicleEmpty() ? "" : chronicleText(chronicle());
  const due = world ? `<chronicle>\nThe wider chronicle this adventure is part of. Pick up one or two consequences that are due ("in the next adventure", or whose condition this story meets) and let a scheme in motion show its next stage, where they fit. Never contradict it: the dead stay dead.\n${world}\n</chronicle>` : "";
  const full = [text, due].filter(Boolean).join("\n\n");
  return { text: full, returning: [...bring, ...maybe].filter(c => c.actor) };
}

/**
 * After a follow-up is written: its NPCs who are returning characters are linked to their existing actors (so Build
 * doesn't make copies), and those actors' notes get what happened to them.
 */
export async function linkReturning(journal, returning, folder) {
  const flag = journal.getFlag("mta20", "aiJournal"); if (!flag || !returning?.length) return 0;
  const byName = new Map(returning.map(r => [r.name.toLowerCase(), r]));
  let n = 0;
  const npcs = [];
  for (const x of flag.npcs ?? []) {
    const r = byName.get(String(x.name).toLowerCase());
    if (r?.actor && !x.uuid) {
      npcs.push({ ...x, uuid: r.actor.uuid, returning: true }); n++;
      const note = `<p><b>${t("MTA20.Adventures.Since", { name: esc(folder.name) })}</b> ${esc(fateLabel(r.fate))}. ${esc(r.now)}${r.attitude ? ` ${esc(r.attitude)}` : ""}</p>`;
      const had = String(r.actor.system.notes ?? "");
      if (!had.includes(`Since ${folder.name}`) && !had.includes(t("MTA20.Adventures.Since", { name: esc(folder.name) }))) await r.actor.update({ "system.notes": `${r.actor.system.notes ?? ""}${note}` }).catch(() => {});
    } else npcs.push(x);
  }
  await journal.setFlag("mta20", "aiJournal", { ...flag, npcs });
  return n;
}

/* ---------------- the folder's right-click menu ---------------- */

export function registerAdventures() {
  Hooks.on("getFolderContextOptions", (app, options) => {
    const folderOf = header => fromUuidSync(header.closest(".directory-item")?.dataset.uuid);
    const isJournalFolder = f => f?.type === "JournalEntry" && !f.pack && game.user.isGM;
    options.push(
      { label: t("MTA20.Adventures.Menu.Close"), icon: "fa-solid fa-flag-checkered", visible: h => { const f = folderOf(h); return isJournalFolder(f) && advFlag(f)?.status !== "played"; },
        onClick: (ev, h) => closeAdventure(folderOf(h)) },
      { label: t("MTA20.Adventures.Menu.Outcome"), icon: "fa-solid fa-scroll", visible: h => { const f = folderOf(h); return isJournalFolder(f) && advFlag(f)?.status === "played"; },
        onClick: (ev, h) => outcomeJournal(folderOf(h))?.sheet?.render(true) },
      { label: t("MTA20.Adventures.Menu.Edit"), icon: "fa-solid fa-pen", visible: h => { const f = folderOf(h); return isJournalFolder(f) && advFlag(f)?.status === "played"; },
        onClick: async (ev, h) => { const f = folderOf(h); const o = await reviewOutcome(f, outcomeOf(f) ?? {}); if (o) { await saveOutcome(f, o); await chronicleAfterClose(f, o, { follows: advFlag(f)?.follows ?? null, review: false }); } } },
      { label: t("MTA20.Adventures.Menu.NotPlayed"), icon: "fa-solid fa-rotate-left", visible: h => { const f = folderOf(h); return isJournalFolder(f) && advFlag(f)?.status === "played"; },
        onClick: async (ev, h) => { const f = folderOf(h); await f.setFlag("mta20", "adventure", { ...advFlag(f), status: "running" }); } }
    );
  });
}
