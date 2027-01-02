/**
 * Run with the AI Game Master: any Journal folder (an adventure from a module, one written by hand) becomes the adventure
 * in progress, with a story bible the Game master can work from (Storyteller only; needs the text AI).
 *
 *  - The folder's right-click menu ("Run with the AI Game Master"), and an offer in chat after a module's Adventure is
 *    imported. Hidden without the text AI (so at the Basic tier too).
 *  - The folder is flagged as the adventure in progress (adventures.mjs) and becomes the current one (activeAt). If
 *    another adventure is in progress, the Storyteller is asked first; that one stays unfinished, to switch back to later.
 *  - If the adventure already has a story bible (a module's own, like The Rooms That Weren't There, or one from before),
 *    it's kept and nothing is asked of the AI. Otherwise the AI drafts one from the folder's journals: premise, the
 *    starting situation, the scenes in order with their clues, the NPCs and their agendas, the secrets, and an empty
 *    session log. The estimated cost is shown first; large adventures are read in parts that fit the model, then
 *    combined. NPC names are linked to the world's actors where they match. The draft opens for the Storyteller to edit.
 *  - Each bible names its adventure folder (flags.mta20.bibleFor), so several adventures in one world keep their own.
 */
import { BIBLE, bibleFor, bibleHint, currentAdventure } from "./cogm-tools/story.mjs";
import { advFlag, journalsIn, castActor } from "./adventures.mjs";
import { aiReady } from "../ai/providers.mjs";
import { t } from "../i18n.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const strip = h => String(h ?? "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
/** How much journal text one request reads (about 40,000 tokens): within every supported model's context, with room for the answer. */
export const CHUNK_CHARS = 160000;
const OUT_TOKENS = 6000;

const TASK = `# Task: a story bible for an AI Game Master, from an adventure's journals (Mage: The Ascension, M20)
You read the adventure's journals and write the notes a Game master needs to run it at the table. Keep to what the journals say; don't invent new plot.
- "premise": what the adventure is about and what's at stake, in a short paragraph.
- "starting_situation": where the characters are and what happens when play begins.
- "scenes": the scenes or chapters in the order they're played, each with a title, a short summary, and the clues or leads found there.
- "npcs": the named characters, each with who they are and what they want (their agenda).
- "secrets": what the players don't know yet: twists, hidden truths, what the opposition is really doing.
Short, plain sentences. Original wording: summarize, don't copy long passages. Return JSON.`;
const SCHEMA = {
  type: "object", additionalProperties: false, required: ["premise", "starting_situation", "scenes", "npcs", "secrets"],
  properties: {
    premise: { type: "string" }, starting_situation: { type: "string" },
    scenes: { type: "array", items: { type: "object", additionalProperties: false, required: ["title", "summary", "clues"],
      properties: { title: { type: "string" }, summary: { type: "string" }, clues: { type: "array", items: { type: "string" } } } } },
    npcs: { type: "array", items: { type: "object", additionalProperties: false, required: ["name", "role", "agenda"],
      properties: { name: { type: "string" }, role: { type: "string" }, agenda: { type: "string" } } } },
    secrets: { type: "array", items: { type: "string" } }
  }
};

/** The folder's journals as text, in sidebar order, leaving out story bibles, outcomes and recaps. */
export function adventureText(folder) {
  const skip = j => j.getFlag("mta20", "storyBible") || j.getFlag("mta20", "adventureOutcome") || j.getFlag("mta20", "recap") || j.getFlag("mta20", "improvLog");
  const order = (a, b) => (a.folder?.sort ?? 0) - (b.folder?.sort ?? 0) || (a.sort ?? 0) - (b.sort ?? 0) || a.name.localeCompare(b.name);
  return journalsIn(folder).filter(j => !skip(j)).sort(order).map(j => {
    const pages = j.pages.contents.filter(p => p.type === "text").sort((a, b) => a.sort - b.sort)
      .map(p => { const x = strip(p.text?.content); return x ? `### ${p.name}\n${x}` : ""; }).filter(Boolean);
    return pages.length ? `## ${j.name}\n${pages.join("\n\n")}` : "";
  }).filter(Boolean).join("\n\n");
}

/** Split text into parts of at most `size` characters, at journal or paragraph breaks where possible. Pure. */
export function chunks(text, size = CHUNK_CHARS) {
  const out = []; let rest = String(text ?? "");
  while (rest.length > size) {
    let cut = rest.lastIndexOf("\n## ", size);
    if (cut < size * 0.5) cut = rest.lastIndexOf("\n\n", size);
    if (cut < size * 0.5) cut = size;
    out.push(rest.slice(0, cut)); rest = rest.slice(cut).replace(/^\s+/, "");
  }
  if (rest.trim()) out.push(rest);
  return out;
}

/** Requests and estimated cost of drafting a bible: { requests, cost (USD or null), chars }. */
export async function draftEstimate(folder) {
  const { aiConfig, costOf } = await import("../ai/providers.mjs");
  const text = adventureText(folder), parts = chunks(text);
  const requests = parts.length > 1 ? parts.length + 1 : 1;
  const input = Math.ceil(text.length / 4) + requests * 1500 + (parts.length > 1 ? parts.length * OUT_TOKENS : 0);
  return { requests, cost: costOf(aiConfig().model, { input, output: requests * OUT_TOKENS }), chars: text.length, parts: parts.length };
}

/** Ask the AI for the bible's content: one request, or one per part and one to combine them. */
export async function draftBibleData(folder, { signal = null } = {}) {
  const { generateStructured } = await import("../ai/providers.mjs");
  const parts = chunks(adventureText(folder));
  if (!parts.length) throw new Error(t("MTA20.RunAdventure.Error.NoText", { name: folder.name }));
  const ask = (prompt, note) => generateStructured({ system: [TASK], name: "adventure_bible", schema: SCHEMA, maxTokens: OUT_TOKENS, signal, feature: "Run with the AI Game Master",
    context: `Adventure: ${folder.name}.${note ? ` ${note}` : ""}`, prompt }).then(r => r.data ?? {});
  if (parts.length === 1) return ask(parts[0]);
  const notes = [];
  for (let i = 0; i < parts.length; i++) notes.push(await ask(parts[i], `This is part ${i + 1} of ${parts.length} of its journals: write the notes for this part only.`));
  return ask(`Combine these notes from the adventure's ${parts.length} parts, in order, into one story bible (merge repeated NPCs and scenes):\n${JSON.stringify(notes)}`, "");
}

/** The six pages' HTML from the AI's draft, NPCs linked to the world's actors where their names match. */
export function biblePages(folder, d = {}) {
  const hint = name => `<p><em>${esc(bibleHint(name))}</em></p>`;
  const list = (items, f) => (items ?? []).length ? `<ul>${items.map(f).join("")}</ul>` : "";
  const npc = n => { const a = castActor(folder, n.name); return `<li>${a ? `@UUID[Actor.${a.id}]{${esc(a.name)}}` : `<b>${esc(n.name)}</b>`}${n.role ? ` (${esc(n.role)})` : ""}: ${esc(n.agenda)}</li>`; };
  const html = {
    "Premise": `<p>${esc(d.premise)}</p>`,
    "Current situation": `<p>${esc(d.starting_situation)}</p>`,
    "Threads and clues": (d.scenes ?? []).length ? `<ol>${d.scenes.map(s => `<li><b>${esc(s.title)}</b>: ${esc(s.summary)}${list(s.clues, c => `<li>${esc(c)}</li>`)}</li>`).join("")}</ol>` : "",
    "NPCs and agendas": list(d.npcs, npc),
    "Secrets": list(d.secrets, s => `<li>${esc(s)}</li>`),
    "Session log": ""
  };
  return BIBLE.map((name, i) => ({ name, type: "text", sort: (i + 1) * 100000, text: { content: hint(name) + (html[name] ?? "") } }));
}

/** Make this folder the adventure in progress (and the current one). */
export async function markRunning(folder) {
  const a = advFlag(folder) ?? { follows: null, startedAt: Date.now() };
  await folder.setFlag("mta20", "adventure", { ...a, status: "running", activeAt: Date.now() });
}

/**
 * The whole flow from the menu or the chat offer. opts: confirm (false: no questions, for tests), signal.
 * Returns { folder, bible, drafted } or null when the Storyteller says no.
 */
export async function runWithAiGm(folder, { confirm = true, signal = null } = {}) {
  if (!game.user.isGM || !folder || folder.type !== "JournalEntry") return null;
  if (!aiReady()) { ui.notifications.warn(t("MTA20.RunAdventure.Error.NoAi")); return null; }
  const D = foundry.applications.api.DialogV2;
  const cur = currentAdventure();
  if (confirm && cur && cur.id !== folder.id) {
    const ok = await D.confirm({ window: { title: t("MTA20.RunAdventure.Switch.Title") }, content: `<p>${t("MTA20.RunAdventure.Switch.Body", { now: `<b>${esc(cur.name)}</b>`, next: `<b>${esc(folder.name)}</b>` })}</p>`, rejectClose: false });
    if (!ok) return null;
  }
  // A bible already there: keep it, name its adventure, and that's all (no AI).
  let bible = bibleFor(folder);
  if (bible) {
    await markRunning(folder);
    if (bible.getFlag("mta20", "bibleFor") !== folder.id) await bible.setFlag("mta20", "bibleFor", folder.id);
    if (confirm) await afterRun(folder, bible, false);
    return { folder, bible, drafted: false };
  }
  if (!adventureText(folder)) { ui.notifications.warn(t("MTA20.RunAdventure.Error.NoText", { name: folder.name })); return null; }
  if (confirm) {
    const { money } = await import("../ai/providers.mjs");
    const est = await draftEstimate(folder);
    const ok = await D.confirm({ window: { title: t("MTA20.RunAdventure.Draft.Title", { name: folder.name }) }, classes: ["mta20", "mta-dialog"], rejectClose: false,
      content: `<p>${t("MTA20.RunAdventure.Draft.Body")}</p><p class="mta-hint"><i class="fa-solid fa-coins"></i> ${esc(t(est.cost == null ? "MTA20.RunAdventure.Draft.CostUnknown" : "MTA20.RunAdventure.Draft.Cost", { n: est.requests, cost: money(est.cost) }))}</p>` });
    if (!ok) return null;
  }
  ui.notifications.info(t("MTA20.RunAdventure.Drafting", { name: folder.name }));
  let data;
  try { data = await draftBibleData(folder, { signal }); }
  catch (err) { console.error("mta20 | run with the AI Game Master", err); ui.notifications.error(t("MTA20.RunAdventure.Error.Failed", { message: err.message })); return null; }
  bible = await JournalEntry.implementation.create({ name: t("MTA20.RunAdventure.BibleName", { name: folder.name }), folder: folder.id,
    ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE }, flags: { mta20: { storyBible: true, bibleFor: folder.id } }, pages: biblePages(folder, data) });
  await markRunning(folder);
  if (confirm) { bible.sheet.render(true); await afterRun(folder, bible, true); }
  return { folder, bible, drafted: true };
}

/**
 * Show that it worked: a notification, a line in chat for the Storyteller naming the adventure with a link to its story
 * bible, and the AI Storyteller window (which says Continue with it).
 */
export async function afterRun(folder, bible, drafted) {
  ui.notifications.info(t(drafted ? "MTA20.RunAdventure.Drafted" : "MTA20.RunAdventure.Ready", { name: folder.name }));
  await ChatMessage.implementation.create({ whisper: ChatMessage.getWhisperRecipients("GM").map(u => u.id), speaker: { alias: t("MTA20.RunAdventure.Speaker") },
    flags: { mta20: { runConfirm: folder.id } },
    content: `<div class="mta20 mta-run-offer"><p><i class="fa-solid fa-circle-check"></i> ${t("MTA20.RunAdventure.Confirm", { name: `<b>${esc(folder.name)}</b>`, bible: `@UUID[JournalEntry.${bible.id}]{${esc(bible.name)}}` })}</p>
      <button type="button" class="mta-btn" data-open-ai-storyteller><i class="fa-solid fa-dice-d20"></i> <span>${esc(t("MTA20.RunAdventure.OpenStoryteller"))}</span></button></div>` });
  try { await game.mta20?.aiStoryteller?.(); } catch (err) { console.warn("mta20 | AI Storyteller window", err); }
}

/* ---------------- the menu and the offer ---------------- */

export function registerRunAdventure() {
  // The Journal folder's right-click menu: Storyteller, text AI ready, not already the current adventure.
  Hooks.on("getFolderContextOptions", (app, options) => {
    const folderOf = header => fromUuidSync(header.closest(".directory-item")?.dataset.uuid);
    options.push({ label: t("MTA20.RunAdventure.Menu"), icon: "fa-solid fa-hat-wizard", classes: "mta-ai",
      visible: h => { const f = folderOf(h); return game.user.isGM && f?.type === "JournalEntry" && !f.pack && aiOk() && advFlag(f)?.status !== "played" && currentAdventure()?.id !== f.id; },
      onClick: (ev, h) => runWithAiGm(folderOf(h)).catch(err => { console.error("mta20 | run with the AI Game Master", err); ui.notifications.error(t("MTA20.RunAdventure.Error.Failed", { message: err.message })); }) });
  });
  // After a module's Adventure is imported: offer it in chat (to the Storyteller only). One folder: the message names the
  // adventure, so the button just says Run with the AI Game Master; several: each button names its folder.
  Hooks.on("importAdventure", async (adventure, formData, created) => {
    if (!game.user.isGM || !aiOk()) return;
    const made = (created?.Folder ?? []).filter(f => f.type === "JournalEntry");
    const ids = new Set(made.map(f => f.id));
    const top = made.filter(f => !ids.has(f.folder?.id ?? f.folder));
    const pick = top.filter(f => advFlag(f)).length ? top.filter(f => advFlag(f)) : top.filter(f => journalsIn(f).length);
    if (!pick.length) return;
    await ChatMessage.implementation.create({ whisper: ChatMessage.getWhisperRecipients("GM").map(u => u.id), speaker: { alias: t("MTA20.RunAdventure.Speaker") },
      flags: { mta20: { runAdventure: pick.map(f => f.id) } },
      content: `<div class="mta20 mta-run-offer"><p>${esc(t("MTA20.RunAdventure.Offer", { name: adventure.name }))}</p>${pick.map(f => `<button type="button" class="mta-btn mta-ai" data-run-adventure="${f.id}"><i class="fa-solid fa-hat-wizard"></i> <span>${esc(pick.length > 1 ? t("MTA20.RunAdventure.OfferButton", { name: f.name }) : t("MTA20.RunAdventure.Menu"))}</span></button>`).join("")}</div>` });
  });
  // The confirmation's button: the AI Storyteller window, for the Storyteller (on any of their browsers: without text AI
  // ready there, the window says so and how to set it up).
  Hooks.on("renderChatMessageHTML", (message, html) => {
    if (!message.getFlag("mta20", "runConfirm")) return;
    html.querySelectorAll("[data-open-ai-storyteller]").forEach(b => {
      if (!game.user.isGM) { b.hidden = true; return; }
      b.addEventListener("click", ev => { ev.preventDefault(); game.mta20?.aiStoryteller?.(); });
    });
  });
  // The offer's buttons: busy while it runs, done afterwards (kept on the message, so a reload shows it), errors shown.
  Hooks.on("renderChatMessageHTML", (message, html) => {
    if (!message.getFlag("mta20", "runAdventure")) return;
    const done = message.getFlag("mta20", "runAdventureDone") ?? [];
    html.querySelectorAll("[data-run-adventure]").forEach(b => {
      if (!game.user.isGM || !aiOk()) { b.hidden = true; return; }
      const id = b.dataset.runAdventure, label = b.innerHTML;
      const show = (icon, text, disabled) => { b.disabled = disabled; b.innerHTML = `<i class="fa-solid ${icon}"></i> <span>${esc(text)}</span>`; };
      if (done.includes(id) && advFlag(game.folders.get(id))?.status === "running") show("fa-circle-check", t("MTA20.RunAdventure.Running"), true);
      b.addEventListener("click", async ev => {
        ev.preventDefault();
        if (b.disabled) return;
        const f = game.folders.get(id);
        if (!f) return ui.notifications.warn(t("MTA20.RunAdventure.Error.FolderGone"));
        show("fa-spinner fa-spin", t("MTA20.RunAdventure.Working"), true);
        try {
          const r = await runWithAiGm(f);
          if (!r) { b.disabled = false; b.innerHTML = label; return; }
          show("fa-circle-check", t("MTA20.RunAdventure.Running"), true);
          await message.setFlag("mta20", "runAdventureDone", [...new Set([...(message.getFlag("mta20", "runAdventureDone") ?? []), id])]);
        } catch (err) {
          console.error("mta20 | run with the AI Game Master", err);
          ui.notifications.error(t("MTA20.RunAdventure.Error.Failed", { message: err.message }));
          b.disabled = false; b.innerHTML = label;
        }
      });
    });
  });
}

/** The text AI is ready (never at the Basic tier). */
const aiOk = () => { try { return !!aiReady(); } catch { return false; } };
