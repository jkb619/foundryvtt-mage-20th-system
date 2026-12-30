/**
 * Write it as a book (Storyteller only): an adventure, and every adventure it followed back to its first seed, written
 * up as a novel, a chapter per adventure.
 *
 *  - The chain: the adventure, the one it followed, the one that one followed… to the first (a new seed).
 *  - Each chapter is written from that adventure's plan (its journals), what actually happened at the table (its
 *    session recaps, which hold the dialogue), and its outcome; the chronicle's cast and places keep names, fates and
 *    details straight; "the story so far" (each earlier chapter's summary) keeps it one story.
 *  - The book is a journal, "The Book of <first adventure>", a page per chapter. Writing it again adds the chapters it
 *    hasn't got; a chapter for an adventure still being played is marked "so far" and rewritten when new recaps arrive.
 *  - Options: a painted picture for each chapter, the players can read it, and the length.
 */
import { generateStructured, aiReady, aiConfig, AiError } from "../ai/providers.mjs";
import { imagesReady, generateImages, shrinkImage, imageFileName, canUpload, storeImage } from "../ai/images.mjs";
import { advFlag, journalsIn, outcomeJournal, adventureRecaps } from "./adventures.mjs";
import { chronicle } from "./chronicle.mjs";
import { eraArt, eraVisual, isVictorian } from "../era.mjs";
import { namesOf } from "./voice-input.mjs";
import { tierAllows } from "../tiers.mjs";
import { adv, withHouseStyle } from "../advanced.mjs";
import { t } from "../i18n.mjs";

const { DialogV2 } = foundry.applications.api;
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const strip = h => String(h ?? "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const cut = (t, n) => { t = String(t ?? ""); return t.length > n ? `${t.slice(0, n)}…` : t; };
const IMAGE_DIR = "mta20-books";
/** A chapter's words at each length (Advanced settings → The book: 800, 1,500 and 2,500 by default). */
export const chapterWords = length => adv({ short: "advBookShort", long: "advBookLong" }[length] ?? "advBookMedium");
/** "about 1,500 words": for the prompt (English), and in the window (tr = t). */
const words = (n, tr) => tr ? tr("MTA20.Book.AboutWords", { n: n.toLocaleString("en-US") }) : `about ${n.toLocaleString("en-US")} words`;
/** Each length: [its label in the window, what the prompt asks for]. */
const LENGTH = () => ({ short: [t("MTA20.Book.Length.Short", { words: words(chapterWords("short"), t) }), words(chapterWords("short"))], medium: [t("MTA20.Book.Length.Medium", { words: words(chapterWords("medium"), t) }), words(chapterWords("medium"))],
  long: [t("MTA20.Book.Length.Long", { words: words(chapterWords("long"), t) }), words(chapterWords("long"))] });

/** The adventure and those it followed, first seed first. */
export function chainOf(folder) {
  const out = [], seen = new Set();
  for (let f = folder; f && !seen.has(f.id); f = game.folders.get(advFlag(f)?.follows)) { seen.add(f.id); out.unshift(f); }
  return out;
}

/** The book for a chain (kept by its first adventure). */
export const bookOf = root => game.journal.find(j => j.getFlag("mta20", "book")?.root === root.id);

/** An adventure's material for its chapter, and a fingerprint of it (to know when a chapter "so far" is out of date). */
export function material(folder) {
  const recaps = adventureRecaps(folder);
  const plan = journalsIn(folder).filter(j => !j.getFlag("mta20", "adventureOutcome"))
    .map(j => `<journal name="${esc(j.name)}">\n${cut(strip(j.pages.contents.map(p => p.text?.content ?? "").join(" ")), 6000)}\n</journal>`).join("\n").slice(0, 14000);
  const table = recaps.map(j => `## ${j.name}\n${cut(strip(j.pages.contents.map(p => p.text?.content ?? "").join(" ")), 6000)}`).join("\n\n").slice(0, 20000);
  const out = outcomeJournal(folder);
  const outcome = out ? cut(strip(out.pages.contents.map(p => p.text?.content ?? "").join(" ")), 5000) : "";
  return { plan, table, outcome, played: advFlag(folder)?.status === "played", key: `${recaps.length}:${recaps.at(-1)?.id ?? ""}:${out?.id ?? ""}` };
}

const TASK = `# Task: a chapter of a novel from a Mage: The Ascension chronicle
You turn what a group played into a chapter of a book. Write prose, as a novel: past tense, third person, close on the player characters (their choices drive it), with scene, sense and feeling, and dialogue where the sources give it (the session recaps hold what was said and done at the table).
- What happened at the table wins over the plan: the plan only fills in places, people and what was going on behind the scenes. If there are no recaps, tell the story the plan and the outcome describe.
- Keep to the sources: don't invent new major events, deaths or victories; invent only texture (weather, small gestures, a line of dialogue that fits).
- Continuity: the story so far, and the chronicle's cast and places, are canon. Names, fates and details stay as they are.
- A chapter of an adventure still being played ends where play has got to, on a hook, not on an ending.
- Original prose only, no quotations from published books; no real-world politics.
Return the chapter's title, its text (paragraphs separated by a blank line), and a summary of three or four sentences for the chapters that follow.`;
const SCHEMA = { type: "object", additionalProperties: false, required: ["title", "prose_chapter", "continuity"],
  properties: { title: { type: "string" }, prose_chapter: { type: "string" }, continuity: { type: "string" } } };

/** Write one chapter. */
/** For a book the players can read: what the characters learned, never the plan's secrets. */
export const PLAYER_SAFE = `# The players will read this book
Tell only what the player characters saw, heard, did or found out at the table. Leave out the plan's secrets: what was really going on behind the scenes, hidden motives and identities, twists and clues not yet revealed, and the Storyteller's notes. The plan is only for places and people the characters met. Where the characters never learned something, the book doesn't know it either.`;

/**
 * The chapter writer's instructions: with PLAYER_SAFE for a book the players can read, then the Storyteller's house
 * style for the book (which never lifts the player-safe lines or the original-prose rule).
 */
export const chapterTask = playerSafe => withHouseStyle([TASK, ...(playerSafe ? [PLAYER_SAFE] : [])], "book");

export async function writeChapter(folder, { n, soFar = [], length = "medium", playerSafe = false, signal } = {}) {
  const m = material(folder);
  const c = chronicle();
  // The player characters who took part: those the sources name (all of them, if none is named).
  const all = game.actors.filter(a => a.hasPlayerOwner && ["mage", "mortal", "sorcerer"].includes(a.type));
  const text = `${m.plan} ${m.table} ${m.outcome}`.toLowerCase();
  const named = all.filter(a => namesOf(a.name).some(n => n.length >= 3 && new RegExp(`\\b${n.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(text)));
  const pcs = (named.length ? named : all)
    .map(a => `${a.name}${[a.system.identity?.concept, a.system.identity?.affiliation].filter(Boolean).length ? ` (${[a.system.identity?.concept, a.system.identity?.affiliation].filter(Boolean).join(", ")})` : ""}`);
  const context = [
    pcs.length ? `The player characters in this part of the story: ${pcs.join("; ")}. Only they (and the NPCs the sources name) appear; don't bring in anyone else.` : "",
    soFar.length ? `<story_so_far>\n${soFar.map((s, i) => `Chapter ${i + 1}, "${s.title}": ${s.summary}`).join("\n")}\n</story_so_far>` : "This is the first chapter.",
    c.cast.length || c.places.length ? `<chronicle>\n${[...c.cast.map(p => `- ${p.name} (${p.fate}): ${p.now}`), ...c.places.map(p => `- Place: ${p.name}: ${p.now}`)].join("\n")}\n</chronicle>` : "",
    m.plan ? `<the_plan>\n${m.plan}\n</the_plan>` : "",
    m.table ? `<what_happened_at_the_table>\n${m.table}\n</what_happened_at_the_table>` : "",
    m.outcome ? `<outcome>\n${m.outcome}\n</outcome>` : ""
  ].filter(Boolean).join("\n\n");
  if (!m.plan && !m.table && !m.outcome) throw new Error(t("MTA20.Book.Warn.NothingToWrite", { name: folder.name }));
  const res = await generateStructured({ system: chapterTask(playerSafe), context, name: "book_chapter", schema: SCHEMA, maxTokens: Math.max(6000, Math.ceil(chapterWords(length) * 3.6)), signal,
    prompt: `Write chapter ${n}, from the adventure "${folder.name}"${m.played ? "" : " (still being played: write it as far as play has got)"}. Length: ${LENGTH()[length]?.[1] ?? LENGTH().medium[1]}.` });
  return { ...res.data, key: m.key, played: m.played };
}

const paras = t => String(t ?? "").split(/\n{2,}/).map(x => x.trim()).filter(Boolean).map(x => `<p>${esc(x)}</p>`).join("");

/**
 * Write (or bring up to date) the book of an adventure's chain. Returns { journal, written, skipped }.
 * @param {Folder} folder  the last adventure to include
 */
export async function writeBook(folder, { picture = false, players = false, length = "medium", onStep = () => {}, signal } = {}) {
  if (!aiReady()) throw new AiError(t("MTA20.Book.Warn.NeedAI"), { kind: "config" });
  const chain = chainOf(folder), root = chain[0];
  let journal = bookOf(root);
  if (!journal) journal = await JournalEntry.implementation.create({ name: t("MTA20.Book.JournalName", { name: root.name }),
    ownership: { default: players ? CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER : CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE }, flags: { mta20: { book: { root: root.id, chapters: [] } } } });
  else if (players && journal.ownership.default < CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER) await journal.update({ "ownership.default": CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER });
  const flag = foundry.utils.deepClone(journal.getFlag("mta20", "book")) ?? { root: root.id, chapters: [] };
  const soFar = [], written = [], skipped = [];
  for (const [i, f] of chain.entries()) {
    const have = flag.chapters.find(ch => ch.folder === f.id);
    const page = have ? journal.pages.get(have.page) : null;
    const m = material(f);
    // Already written, and nothing new since: keep it.
    if (page && (have.played || have.key === m.key)) { soFar.push({ title: have.title, summary: have.summary }); skipped.push(f.name); continue; }
    onStep(t("MTA20.Book.Step.Chapter", { n: i + 1, total: chain.length, name: f.name }));
    const ch = await writeChapter(f, { n: i + 1, soFar, length, playerSafe: journal.ownership.default >= CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER, signal });
    let img = "";
    if (picture && imagesReady() && canUpload()) {
      onStep(t("MTA20.Book.Step.Picture", { n: i + 1 }));
      try {
        // "Book illustration" pulls image models toward the 19th century: a modern world says so plainly.
        const when = isVictorian() ? "" : " Present day: modern clothes, cars, electric light, phones; no top hats, gas lamps, carriages or 19th-century dress.";
        const { images } = await generateImages({ prompt: eraVisual(`Atmospheric painted illustration for a ${eraArt()}, no text, no letters.${when} A scene from this chapter: ${cut(ch.continuity, 500)}`), n: 1, aspect: "16:9", signal });
        if (images[0]) img = await storeImage(await shrinkImage(images[0].src, { maxSide: 1280 }), IMAGE_DIR, imageFileName(ch.title || f.name));
      } catch (err) { if (err?.kind === "cancelled") throw err; console.error("mta20 | book picture", err); }
    }
    // The page's name is the chapter's heading (Foundry shows it): no second one in the text.
    const html = `${img ? `<p><img src="${img}" alt=""></p>` : ""}${ch.played ? "" : `<p><em>${t("MTA20.Book.SoFarNote", { name: esc(f.name) })}</em></p>`}${paras(ch.prose_chapter)}`;
    const name = t(ch.played ? "MTA20.Book.ChapterName" : "MTA20.Book.ChapterNameSoFar", { n: i + 1, title: ch.title });
    let pageId;
    if (page) { await page.update({ name, "text.content": html }); pageId = page.id; }
    else { const [p] = await journal.createEmbeddedDocuments("JournalEntryPage", [{ name, type: "text", text: { content: html }, sort: (i + 1) * 1000 }]); pageId = p.id; }
    const entry = { folder: f.id, page: pageId, title: ch.title, summary: ch.continuity, key: ch.key, played: ch.played, writtenAt: Date.now() };
    flag.chapters = [...flag.chapters.filter(x => x.folder !== f.id), entry];
    await journal.unsetFlag("mta20", "book"); await journal.setFlag("mta20", "book", flag);
    soFar.push({ title: ch.title, summary: ch.continuity }); written.push(f.name);
  }
  return { journal, written, skipped, chapters: chain.length };
}

/** The options, then the writing. */
export async function bookDialog(folder) {
  if (!game.user.isGM) return;
  if (!aiReady()) return ui.notifications.warn(t("MTA20.Book.Warn.NeedAI"));
  const chain = chainOf(folder), book = bookOf(chain[0]);
  const have = new Map((book?.getFlag("mta20", "book")?.chapters ?? []).map(c => [c.folder, c]));
  const rows = chain.map((f, i) => { const h = have.get(f.id), m = material(f);
    const state = t(!h ? "MTA20.Book.Dialog.ToWrite" : h.played || h.key === m.key ? "MTA20.Book.Dialog.Written" : "MTA20.Book.Dialog.ToUpdate");
    return `<li><b>${i + 1}. ${esc(f.name)}</b> <small>${t("MTA20.Book.Dialog.ChainState", { played: t(advFlag(f)?.status === "played" ? "MTA20.Book.Dialog.Played" : "MTA20.Book.Dialog.StillPlayed"), state })}</small></li>`; }).join("");
  const todo = chain.filter(f => { const h = have.get(f.id); return !h || (!h.played && h.key !== material(f).key); }).length;
  const opts = await DialogV2.prompt({
    window: { title: "MTA20.Book.Dialog.Title", icon: "fa-solid fa-book" }, classes: ["mta20", "mta-dialog"], position: { width: 560 },
    content: `<p>${t("MTA20.Book.Dialog.Intro", { name: esc(folder.name) })}</p>
      <ol class="mta-book-chain">${rows}</ol>
      <p class="mta-hint">${todo ? t(todo > 1 ? "MTA20.Book.Dialog.TodoOther" : "MTA20.Book.Dialog.TodoOne", { n: todo, model: aiConfig().model }) : t("MTA20.Book.Dialog.AllWritten")}${book ? ` ${t("MTA20.Book.Dialog.InBook", { name: esc(book.name) })}` : ""}</p>
      <label>${t("MTA20.Book.Dialog.Length")} <select name="length">${Object.entries(LENGTH()).map(([k, [l]]) => `<option value="${k}" ${k === "medium" ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      ${imagesReady() && canUpload() ? `<label class="mta-check"><input type="checkbox" name="picture"> ${t("MTA20.Book.Dialog.Picture")}</label>` : ""}
      <label class="mta-check"><input type="checkbox" name="players" ${book && book.ownership.default >= CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER ? "checked" : ""}> ${t("MTA20.Book.Dialog.Players")}</label>
      <p class="mta-hint">${t("MTA20.Book.Dialog.PlayersHint")}</p>`,
    ok: { label: todo ? "MTA20.Book.Dialog.WriteIt" : "MTA20.Book.Dialog.OpenBook", icon: "fa-solid fa-feather-pointed", class: todo ? "mta-ai" : "", callback: (ev, btn) => ({ length: btn.form.elements.length.value, picture: !!btn.form.elements.picture?.checked, players: !!btn.form.elements.players.checked }) },
    rejectClose: false
  });
  if (!opts) return;
  if (!todo) { if (book && opts.players !== (book.ownership.default >= CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER)) await book.update({ "ownership.default": opts.players ? CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER : CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE }); return book?.sheet.render(true); }
  const note = ui.notifications.info(t("MTA20.Book.Notify.Writing"), { permanent: true });
  try {
    const r = await writeBook(folder, { ...opts, onStep: step => { try { note?.update?.({ message: t("MTA20.Book.Notify.WritingStep", { step }) }); } catch { /* old notifications */ } } });
    ui.notifications.info(t(r.written.length === 1 ? "MTA20.Book.Notify.WrittenOne" : "MTA20.Book.Notify.WrittenOther", { name: r.journal.name, n: r.written.length }));
    r.journal.sheet.render(true);
  } catch (err) { ui.notifications.error(t("MTA20.Book.Error.Write", { error: err.message })); }
  finally { try { note?.remove?.(); ui.notifications.remove?.(note); } catch { /* gone */ } }
}

export function registerBook() {
  Hooks.on("getFolderContextOptions", (app, options) => {
    const folderOf = h => fromUuidSync(h.closest(".directory-item")?.dataset.uuid);
    options.push({ label: "MTA20.Book.ContextMenu", icon: "fa-solid fa-book", visible: h => { const f = folderOf(h); return game.user.isGM && aiReady() && f?.type === "JournalEntry" && !!advFlag(f); },
      onClick: (ev, h) => bookDialog(folderOf(h)) });
  });
}
