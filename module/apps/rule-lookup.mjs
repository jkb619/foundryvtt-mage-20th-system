/**
 * Rules lookup: "/rule <question>" in chat searches the PDF library index (AI Assistant → PDF library) and whispers
 * the best passages to whoever asked: book, page, an excerpt with the search words marked.
 *  - Open page: the PDF page itself in a Foundry window (drawn with the system's PDF reader), with previous/next and
 *    a link to open the whole PDF in a browser tab.
 *  - Ask the AI: a short answer from those passages, citing book and page (when the AI Assistant is set up).
 * The results are only for the person who asked (whispered to themself). Books are the Storyteller's own PDFs.
 */
import { libraryPassages, libraryFolder, tokenize } from "../ai/retrieval.mjs";
import { generateStructured, aiReady } from "../ai/providers.mjs";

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
    ruleLookup(m[1].trim()).catch(err => ui.notifications.error(`Rule lookup failed: ${err.message}`));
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

export async function ruleLookup(query) {
  if (!query) return ui.notifications.info("Usage: /rule soak aggravated");
  const hits = await libraryPassages(query, { k: 4, perBook: 2 });
  const me = [game.user.id];
  if (!hits.length) {
    return ChatMessage.implementation.create({ speaker: { alias: "Rules" }, whisper: me,
      content: `<div class="mta-card mta-rule-card"><h3><i class="fa-solid fa-book"></i> ${esc(query)}</h3><p>Nothing found in the PDF library. Check the words, or build the library index (Configure AI Assistant → PDF library).</p></div>`,
      flags: { mta20: { kind: "rule" } } });
  }
  const items = hits.map((h, i) => `<li><div class="src"><b>${esc(bookName(h.book))}</b>, page ${h.page}
      <button type="button" class="mta-chat-btn mta-rule-open" data-book="${esc(h.book)}" data-page="${h.page}"><i class="fa-solid fa-book-open"></i> Open page</button></div>
      <p>${excerpt(h.text, query)}</p></li>`).join("");
  return ChatMessage.implementation.create({ speaker: { alias: "Rules" }, whisper: me,
    content: `<div class="mta-card mta-rule-card"><h3><i class="fa-solid fa-book"></i> ${esc(query)}</h3><ol>${items}</ol></div>`,
    flags: { mta20: { kind: "rule", query, hits: hits.map(h => ({ book: h.book, page: h.page, text: h.text.slice(0, 1400) })) } } });
}

function decorate(message, html) {
  if (message.getFlag("mta20", "kind") !== "rule") return;
  html.querySelectorAll(".mta-rule-open").forEach(b => b.addEventListener("click", ev => {
    ev.preventDefault(); ev.stopPropagation();
    new PdfPage({ book: b.dataset.book, page: Number(b.dataset.page) }).render({ force: true });
  }));
  const card = html.querySelector(".mta-rule-card");
  const hits = message.getFlag("mta20", "hits") ?? [];
  if (!card || !hits.length || !aiReady() || card.querySelector(".mta-rule-ask") || message.getFlag("mta20", "answered")) return;
  const row = document.createElement("div"); row.className = "mta-card-buttons";
  row.innerHTML = `<button type="button" class="mta-chat-btn mta-rule-ask"><i class="fa-solid fa-wand-magic-sparkles"></i> Ask the AI</button>`;
  row.querySelector("button").addEventListener("click", async ev => {
    ev.preventDefault(); ev.stopPropagation();
    const btn = ev.currentTarget; btn.disabled = true; btn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Reading the passages…`;
    try { await askAi(message); } catch (err) { ui.notifications.error(err.message); btn.disabled = false; }
  });
  card.append(row);
}

const ASK = `# Task: answer a rules question for a Mage: The Ascension 20th Anniversary game
Answer from the passages given (the Storyteller's own books), in two to five sentences of plain English. Cite each point as (Book, p. N) using the book and page given with the passage. If the passages don't settle it, say so in one sentence and say what to look up. Don't quote more than a few words. Return JSON: { "answer": "..." }`;
const ASK_SCHEMA = { type: "object", additionalProperties: false, required: ["answer"], properties: { answer: { type: "string" } } };

async function askAi(message) {
  const hits = message.getFlag("mta20", "hits") ?? [];
  const res = await generateStructured({ system: [ASK], name: "rule_answer", schema: ASK_SCHEMA, maxTokens: 900, light: true,
    context: hits.map(h => `[${bookName(h.book)}, p. ${h.page}] ${h.text}`).join("\n\n"),
    prompt: `Question: ${message.getFlag("mta20", "query")}` });
  await message.setFlag("mta20", "answered", true);
  await ChatMessage.implementation.create({ speaker: { alias: "Rules" }, whisper: [game.user.id],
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
  get title() { return `${bookName(this.book)}, page ${this.page}`; }

  async _renderHTML() {
    const el = document.createElement("div");
    el.className = "mta-pdf-body";
    el.innerHTML = `<div class="bar"><a data-go="-1" data-tooltip="Previous page"><i class="fa-solid fa-chevron-left"></i></a>
      <span class="pg">Page ${this.page}${this.count ? ` of ${this.count}` : ""}</span><a data-go="1" data-tooltip="Next page"><i class="fa-solid fa-chevron-right"></i></a>
      <a class="tab" href="${pdfPath(this.book)}#page=${this.page}" target="_blank" data-tooltip="Open the whole PDF in a browser tab"><i class="fa-solid fa-up-right-from-square"></i></a></div>
      <div class="pagebox"><canvas></canvas><p class="mta-hint loading">Opening the page…</p></div>`;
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
      root.querySelector(".pg").textContent = `Page ${this.page} of ${this.count}`;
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
      root.querySelector(".loading").textContent = `Couldn't open the PDF: ${err.message}`;
    }
  }
}
