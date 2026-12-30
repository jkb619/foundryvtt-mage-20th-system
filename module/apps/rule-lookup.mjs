/**
 * Rules lookup: "/rule <question>" in chat searches the reference journals first (the system's Mage Reference and the
 * compendium's rules journals and book guides, which are cross-linked), then the PDF library index (AI Assistant →
 * PDF library), and whispers the best passages to whoever asked, with the search words marked.
 *  - Open: the journal page itself (anyone with the compendium can open it, so players get answers without the PDFs).
 *  - Book page: the matching page of the book's PDF, when the library has that book (in case the summary isn't enough).
 *  - More from the PDFs, or "/rule pdf <words>": the same search in the PDF library only.
 *  - Open page: the PDF page itself in a Foundry window (drawn with the system's PDF reader), with previous/next and
 *    a link to open the whole PDF in a browser tab.
 *  - Ask the AI: a short answer from those passages, citing book and page (when the AI Assistant is set up).
 * The results are only for the person who asked (whispered to themself). Books are the Storyteller's own PDFs.
 */
import { libraryPassages, libraryFolder, libraryIndex, tokenize, BM25 } from "../ai/retrieval.mjs";
import { generateStructured, aiReady } from "../ai/providers.mjs";
import { t } from "../i18n.mjs";

const { ApplicationV2 } = foundry.applications.api;
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const bookName = b => String(b).replace(/^\d+-/, "").replace(/_/g, " ").replace(/\s*\((Final )?Download\)/i, "").trim();
const pdfPath = book => `${libraryFolder()}/${encodeURIComponent(`${book}.pdf`)}`;

export function registerRuleLookup() {
  Hooks.on("chatMessage", (log, message) => {
    // Foundry 14's chat box sends HTML ("<p>/rule …</p>"): match the text.
    const text = String(message).replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
    const m = text.match(/^\/rules?\s+(.+)/i);
    if (!m) return true;
    const pdf = m[1].match(/^pdfs?:?\s+(.+)/i);
    ruleLookup((pdf ? pdf[1] : m[1]).trim(), { pdfOnly: !!pdf }).catch(err => ui.notifications.error(t("MTA20.RuleLookup.Error.Failed", { error: err.message })));
    return false;
  });
  Hooks.on("renderChatMessageHTML", decorate);
}

/** The few sentences around the most search words, with those words marked. */
function excerpt(text, query, max = 420) {
  const words = new Set(tokenize(query));
  const sentences = String(text).split(/(?<=[.!?])\s+/);
  let best = 0, score = -1;
  sentences.forEach((s, i) => {
    const win = sentences.slice(i, i + 3).join(" ");
    const sc = tokenize(win).filter(w => words.has(w)).length;
    if (sc > score) { score = sc; best = i; }
  });
  let out = sentences.slice(best, best + 3).join(" ");
  if (out.length > max) out = out.slice(0, max).replace(/\s+\S*$/, "") + "…";
  const raw = esc(out);
  const terms = String(query).split(/\s+/).filter(w => w.length > 2).map(w => w.replace(/[^a-z0-9]/gi, "")).filter(Boolean);
  return terms.length ? raw.replace(new RegExp(`\\b(${terms.join("|")})\\w*`, "gi"), "<mark>$&</mark>") : raw;
}

/* -------------------------------------------- */
/*  The reference journals                      */
/* -------------------------------------------- */

const plain = h => String(h ?? "").replace(/<[^>]+>/g, " ").replace(/@UUID\[[^\]]*\]\{([^}]*)\}/g, "$1").replace(/@\w+\[[^\]]*\](\{[^}]*\})?/g, " ")
  .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&[a-z]+;/g, " ").replace(/\s+/g, " ").trim();
/** Journal packs searched: the system's own, and the compendium module's (rules journals, Sorcerer, Victorian, book guides). */
const RULE_PACKS = p => p.documentName === "JournalEntry" && (p.metadata.packageName === "mta20" || p.metadata.packageName === "mta-compendium") && p.visible !== false;
let _journals = null;

/**
 * Every text page of the reference journals, cut into passages of a few paragraphs (so a long page can still match a
 * narrow question), indexed once per session. Contents and navigation pages are left out.
 */
async function journalIndex() {
  if (_journals) return _journals;
  _journals = (async () => {
    const docs = [];
    for (const pack of game.packs.filter(RULE_PACKS)) {
      let entries = [];
      try { entries = await pack.getDocuments(); } catch (err) { console.warn(`mta20 | rule lookup: ${pack.collection}`, err); continue; }
      for (const j of entries) for (const pg of j.pages) {
        if (pg.type !== "text" || /^(contents|about this guide|navigation)$/i.test(pg.name)) continue;
        const paras = String(pg.text?.content ?? "").split(/<\/(?:p|li|h[1-6]|tr)>/i).map(plain).filter(t => t.length > 20);
        for (let i = 0; i < paras.length; i += 3) {
          const text = paras.slice(i, i + 4).join(" ");
          docs.push({ uuid: pg.uuid, journal: j.name, page: pg.name, text: `${pg.name}. ${pg.name}. ${text}` });
        }
      }
    }
    return { bm: new BM25(docs), count: docs.length };
  })();
  return _journals;
}
Hooks.on("updateCompendium", () => { _journals = null; });

/** The best journal passages: at most two from any one page. */
export async function journalPassages(query, k = 4) {
  const { bm } = await journalIndex();
  const out = [], per = new Map();
  for (const h of bm.search(query, k * 4)) {
    const n = per.get(h.uuid) ?? 0;
    if (n >= 1) continue;
    per.set(h.uuid, n + 1); out.push(h);
    if (out.length >= k) break;
  }
  return out;
}

/* -------------------------------------------- */
/*  From a journal to its book's PDF            */
/* -------------------------------------------- */

const words = t => new Set(String(t).toLowerCase().replace(/^\d+-/, "").replace(/\(final download\)|download/g, " ").split(/[^a-z0-9]+/).filter(w => w.length > 1 && !["m20", "the", "of", "and", "for", "mage", "book", "guide"].includes(w)));
/** The library's books (file names), once the index is loaded. */
async function libraryBooks() {
  const bm = await libraryIndex().catch(() => null);
  return bm ? [...new Set(bm.docs.map(d => d.book))] : [];
}
/**
 * The PDF a journal summarises: the core rulebook for the system's and compendium's rules journals, M20 Sorcerer and
 * M20 Victorian Age for theirs, and for a book guide the library book whose name shares the most words with it.
 */
async function bookFor(journal, pageName = "") {
  const books = await libraryBooks();
  if (!books.length) return null;
  const find = re => books.find(b => re.test(b.replace(/_/g, " ")));
  const name = String(journal);
  // The system's Mage Reference also has Victorian and Sorcerer pages: those go to their own books.
  const subject = /^Mage Reference/i.test(name) ? `${name} ${pageName}` : name;
  if (/\bVictorian\b/i.test(subject) && !/book guide/i.test(name)) return find(/victorian age/i) ?? null;
  if (/\bSorcerer\b/i.test(subject) && !/book guide/i.test(name)) return find(/sorcerer/i) ?? null;
  if (/^(Rules Reference|Mage Reference|The Factions|The Worlds|Storyteller Tools)\b/i.test(name) && !/book guide/i.test(name)) return find(/^Mage.?20th.?Anniversary/i) ?? null;
  const want = words(name.replace(/^Book Guide:\s*/i, "").replace(/,?\s*Part\s+\w+.*$/i, ""));
  let best = null, score = 0;
  for (const b of books) {
    const have = words(b.replace(/_/g, " "));
    const n = [...want].filter(w => have.has(w)).length / Math.max(1, Math.min(want.size, have.size));
    if (n > score) { score = n; best = b; }
  }
  return score >= 0.6 ? best : null;
}
/**
 * The page of that book that best matches the passage: the best-matching page within a few pages of one the journal
 * cites (the journals give printed page numbers, which can be a page or two off the PDF's), else the cited page
 * itself, else the best match outside the book's index and contents pages.
 */
async function bookPage(book, query, text) {
  const cited = [...String(text).matchAll(/\bpp?\.\s*(\d{1,3})/g)].map(m => Number(m[1]));
  const bm = await libraryIndex().catch(() => null);
  const last = Math.max(1, ...(bm?.docs ?? []).filter(d => d.book === book).map(d => d.page));
  const hits = (await libraryPassages(`${query} ${String(text).slice(0, 300)}`, { k: 12, perBook: 12, filter: b => b === book }))
    .filter(h => h.page > 2 && h.page < last - Math.max(3, Math.round(last * 0.03)));
  for (const range of [4, 12]) {
    const near = cited.length ? hits.find(h => cited.some(c => Math.abs(h.page - c) <= range)) : null;
    if (near) return near.page;
  }
  if (cited.length) return Math.min(last, cited[0]);
  return hits[0]?.page ?? 1;
}

export async function ruleLookup(query, { pdfOnly = false } = {}) {
  if (!query) return ui.notifications.info(t("MTA20.RuleLookup.Usage"));
  const me = [game.user.id];
  const journals = pdfOnly ? [] : await journalPassages(query, 4).catch(err => { console.warn("mta20 | rule lookup journals", err); return []; });
  // The PDF library adds the book page itself, when the Storyteller has one: fewer when the journals already answer.
  const pdfs = (await libraryPassages(query, { k: pdfOnly ? 10 : journals.length ? 4 : 6, perBook: pdfOnly ? 4 : 2 }).catch(() => []))
    .filter((h, i, all) => all.findIndex(x => x.book === h.book && x.page === h.page) === i).slice(0, pdfOnly ? 6 : journals.length ? 2 : 4);
  const books = new Map();
  for (const h of journals) { const key = `${h.journal}|${h.page}`; if (!books.has(key)) books.set(key, await bookFor(h.journal, h.page).catch(() => null)); }
  if (!journals.length && !pdfs.length) {
    return ChatMessage.implementation.create({ speaker: { alias: t("MTA20.RuleLookup.Speaker") }, whisper: me,
      content: `<div class="mta-card mta-rule-card"><h3><i class="fa-solid fa-book"></i> ${esc(query)}</h3><p>${pdfOnly ? t("MTA20.RuleLookup.NothingPdf") : t("MTA20.RuleLookup.NothingAll")}</p></div>`,
      flags: { mta20: { kind: "rule" } } });
  }
  const jItems = journals.map(h => `<li><div class="src"><b>${esc(h.journal)}</b> › ${esc(h.page)}
      <span class="mta-rule-btns"><button type="button" class="mta-chat-btn mta-rule-journal" data-uuid="${esc(h.uuid)}"><i class="fa-solid fa-book-open-reader"></i> ${t("MTA20.Common.Open")}</button>${books.get(`${h.journal}|${h.page}`) ? `<button type="button" class="mta-chat-btn mta-rule-bookpage" data-book="${esc(books.get(`${h.journal}|${h.page}`))}" data-text="${esc(h.text.slice(0, 400))}" data-tooltip="${t("MTA20.RuleLookup.BookPageTip", { book: esc(bookName(books.get(`${h.journal}|${h.page}`))) })}"><i class="fa-solid fa-file-pdf"></i> ${t("MTA20.RuleLookup.BookPage")}</button>` : ""}</span></div>
      <p>${excerpt(h.text.replace(/^([^.]*\.)\s\1\s/, ""), query)}</p></li>`).join("");
  const pItems = pdfs.map(h => `<li><div class="src">${t("MTA20.RuleLookup.PdfSource", { book: esc(bookName(h.book)), page: h.page })}
      <button type="button" class="mta-chat-btn mta-rule-open" data-book="${esc(h.book)}" data-page="${h.page}"><i class="fa-solid fa-book-open"></i> ${t("MTA20.RuleLookup.OpenPage")}</button></div>
      <p>${excerpt(h.text, query)}</p></li>`).join("");
  const hits = [...journals.map(h => ({ label: `${h.journal} › ${h.page}`, uuid: h.uuid, text: h.text.slice(0, 1400) })),
    ...pdfs.map(h => ({ book: h.book, page: h.page, text: h.text.slice(0, 1400) }))];
  return ChatMessage.implementation.create({ speaker: { alias: t("MTA20.RuleLookup.Speaker") }, whisper: me,
    content: `<div class="mta-card mta-rule-card"><h3><i class="fa-solid fa-${pdfOnly ? "file-pdf" : "book"}"></i> ${esc(query)}${pdfOnly ? ` <small>${t("MTA20.RuleLookup.PdfLibrary")}</small>` : ""}</h3><ol>${jItems}${pItems}</ol>${!pdfOnly && libraryFolder() ? `<div class="mta-card-buttons"><button type="button" class="mta-chat-btn mta-rule-morepdf"><i class="fa-solid fa-file-pdf"></i> ${t("MTA20.RuleLookup.MorePdfs")}</button></div>` : ""}</div>`,
    flags: { mta20: { kind: "rule", query, hits } } });
}

/** Open a reference journal at the page a result came from. */
async function openJournalPage(uuid) {
  const page = await fromUuid(uuid);
  if (!page) return ui.notifications.warn(t("MTA20.RuleLookup.Warn.NoPage"));
  if (!page.parent?.testUserPermission?.(game.user, "OBSERVER") && !game.user.isGM) return ui.notifications.warn(t("MTA20.RuleLookup.Warn.NoPermission"));
  return page.parent.sheet.render(true, { pageId: page.id });
}

function decorate(message, html) {
  if (message.getFlag("mta20", "kind") !== "rule") return;
  html.querySelectorAll(".mta-rule-journal").forEach(b => b.addEventListener("click", ev => {
    ev.preventDefault(); ev.stopPropagation(); openJournalPage(b.dataset.uuid);
  }));
  html.querySelectorAll(".mta-rule-bookpage").forEach(b => b.addEventListener("click", async ev => {
    ev.preventDefault(); ev.stopPropagation();
    const page = await bookPage(b.dataset.book, message.getFlag("mta20", "query") ?? "", b.dataset.text ?? "").catch(() => 1);
    new PdfPage({ book: b.dataset.book, page }).render({ force: true });
  }));
  html.querySelectorAll(".mta-rule-morepdf").forEach(b => b.addEventListener("click", ev => {
    ev.preventDefault(); ev.stopPropagation(); b.disabled = true;
    ruleLookup(message.getFlag("mta20", "query") ?? "", { pdfOnly: true }).catch(err => ui.notifications.error(err.message));
  }));
  html.querySelectorAll(".mta-rule-open").forEach(b => b.addEventListener("click", ev => {
    ev.preventDefault(); ev.stopPropagation();
    new PdfPage({ book: b.dataset.book, page: Number(b.dataset.page) }).render({ force: true });
  }));
  const card = html.querySelector(".mta-rule-card");
  const hits = message.getFlag("mta20", "hits") ?? [];
  if (!card || !hits.length || !aiReady() || card.querySelector(".mta-rule-ask") || message.getFlag("mta20", "answered")) return;
  const row = document.createElement("div"); row.className = "mta-card-buttons";
  row.innerHTML = `<button type="button" class="mta-chat-btn mta-rule-ask mta-ai"><i class="fa-solid fa-wand-magic-sparkles"></i> ${t("MTA20.RuleLookup.AskAi")}</button>`;
  row.querySelector("button").addEventListener("click", async ev => {
    ev.preventDefault(); ev.stopPropagation();
    const btn = ev.currentTarget; btn.disabled = true; btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> ${t("MTA20.RuleLookup.Reading")}`;
    try { await askAi(message); } catch (err) { ui.notifications.error(err.message); btn.disabled = false; }
  });
  card.append(row);
}

const ASK = `# Task: answer a rules question for a Mage: The Ascension 20th Anniversary game
Answer from the passages given (the reference journals, which summarise the books with page references, and the Storyteller's own books), in two to five sentences of plain English. Cite each point with the source given with the passage: (Journal › Page) for a journal, adding the book page when the passage names one, or (Book, p. N) for a book page. If the passages don't settle it, say so in one sentence and say what to look up. Don't quote more than a few words. Return JSON: { "answer": "..." }`;
const ASK_SCHEMA = { type: "object", additionalProperties: false, required: ["answer"], properties: { answer: { type: "string" } } };

async function askAi(message) {
  const hits = message.getFlag("mta20", "hits") ?? [];
  const res = await generateStructured({ system: [ASK], name: "rule_answer", schema: ASK_SCHEMA, maxTokens: 900, light: true,
    context: hits.map(h => h.uuid ? `[${h.label}] ${h.text}` : `[${bookName(h.book)}, p. ${h.page}] ${h.text}`).join("\n\n"),
    prompt: `Question: ${message.getFlag("mta20", "query")}` });
  await message.setFlag("mta20", "answered", true);
  await ChatMessage.implementation.create({ speaker: { alias: t("MTA20.RuleLookup.Speaker") }, whisper: [game.user.id],
    content: `<div class="mta-card mta-rule-card mta-rule-answer"><h3><i class="fa-solid fa-wand-magic-sparkles"></i> ${esc(message.getFlag("mta20", "query"))}</h3><p>${esc(res.data?.answer ?? "")}</p></div>`,
    flags: { mta20: { kind: "rule-answer" } } });
}

/* -------------------------------------------- */
/*  The PDF page window                         */
/* -------------------------------------------- */

let pdfjs = null;
const docs = new Map();   // book → loaded PDF (kept while the session lasts)
async function loadPdf(book) {
  if (!pdfjs) { pdfjs = await import("../../vendor/pdf.min.mjs"); pdfjs.GlobalWorkerOptions.workerSrc = "systems/mta20/vendor/pdf.worker.min.mjs"; }
  if (!docs.has(book)) docs.set(book, pdfjs.getDocument({ url: pdfPath(book), isEvalSupported: false }).promise);
  return docs.get(book);
}

export class PdfPage extends ApplicationV2 {
  static DEFAULT_OPTIONS = { classes: ["mta20", "mta-pdf-page"], window: { icon: "fa-solid fa-book-open", resizable: true }, position: { width: 760, height: 900 } };
  constructor({ book, page = 1 } = {}) { super({ id: `mta20-pdf-${Date.now().toString(36)}` }); this.book = book; this.page = page; this.count = 0; }
  get title() { return t("MTA20.RuleLookup.Pdf.Title", { book: bookName(this.book), page: this.page }); }

  async _renderHTML() {
    const el = document.createElement("div");
    el.className = "mta-pdf-body";
    el.innerHTML = `<div class="bar"><a data-go="-1" data-tooltip="${t("MTA20.RuleLookup.Pdf.Previous")}"><i class="fa-solid fa-chevron-left"></i></a>
      <span class="pg">${this.count ? t("MTA20.RuleLookup.Pdf.PageOf", { page: this.page, count: this.count }) : t("MTA20.RuleLookup.Pdf.Page", { page: this.page })}</span><a data-go="1" data-tooltip="${t("MTA20.RuleLookup.Pdf.Next")}"><i class="fa-solid fa-chevron-right"></i></a>
      <a class="tab" href="${pdfPath(this.book)}#page=${this.page}" target="_blank" data-tooltip="${t("MTA20.RuleLookup.Pdf.OpenWhole")}"><i class="fa-solid fa-up-right-from-square"></i></a></div>
      <div class="pagebox"><canvas></canvas><p class="mta-hint loading">${t("MTA20.RuleLookup.Pdf.Opening")}</p></div>`;
    return el;
  }
  _replaceHTML(result, content) {
    content.replaceChildren(result);
    result.querySelectorAll("[data-go]").forEach(a => a.addEventListener("click", () => this.#go(Number(a.dataset.go))));
    this.#draw(result);
  }
  async #go(d) {
    const n = this.page + d;
    if (n < 1 || (this.count && n > this.count)) return;
    this.page = n; this.render();
  }
  async #draw(root) {
    try {
      const pdf = await loadPdf(this.book);
      this.count = pdf.numPages;
      root.querySelector(".pg").textContent = t("MTA20.RuleLookup.Pdf.PageOf", { page: this.page, count: this.count });
      const page = await pdf.getPage(Math.min(this.page, this.count));
      const box = root.querySelector(".pagebox"), canvas = root.querySelector("canvas");
      const base = page.getViewport({ scale: 1 });
      const scale = Math.max(0.5, (box.clientWidth - 8) / base.width) * (window.devicePixelRatio || 1);
      const vp = page.getViewport({ scale });
      canvas.width = vp.width; canvas.height = vp.height; canvas.style.width = `${vp.width / (window.devicePixelRatio || 1)}px`;
      await page.render({ canvasContext: canvas.getContext("2d"), viewport: vp }).promise;
      root.querySelector(".loading")?.remove();
      this.window.title.textContent = this.title;
    } catch (err) {
      root.querySelector(".loading").textContent = t("MTA20.RuleLookup.Pdf.Error", { error: err.message });
    }
  }
}
