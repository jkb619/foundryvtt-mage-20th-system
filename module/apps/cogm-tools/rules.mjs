/**
 * The co-GM looks things up: journal entries, the Mage Reference and the Storyteller's rulebooks, and the chronicle.
 */
import { strip, cut } from "./common.mjs";
import { rulingLabel, rulingHtml } from "../../rules/guardrails.mjs";
import { t } from "../../i18n.mjs";

export const tools = {
  /** Journal entries whose name or text matches. */
  async search_journals({ query = "", limit = 10 } = {}) {
    const q = String(query).toLowerCase().split(/\s+/).filter(Boolean);
    const score = j => { const t = `${j.name} ${j.pages.contents.map(p => p.text?.content ?? "").join(" ")}`.toLowerCase(); return q.reduce((n, w) => n + (t.includes(w) ? 1 : 0), 0) + (q.some(w => j.name.toLowerCase().includes(w)) ? 2 : 0); };
    const hits = game.journal.contents.map(j => ({ j, s: q.length ? score(j) : 1 })).filter(x => x.s > 0).sort((a, b) => b.s - a.s).slice(0, Math.min(Number(limit) || 10, 40));
    return { journals: hits.map(({ j }) => ({ name: j.name, folder: j.folder?.name ?? null, pages: j.pages.contents.map(p => p.name) })) };
  },

  /** One journal entry's text. */
  async read_journal({ name, page = null }) {
    const j = game.journal.getName(name) ?? game.journal.find(x => x.name.toLowerCase().includes(String(name).toLowerCase()));
    if (!j) throw new Error(`No journal entry called "${name}".`);
    const pages = j.pages.contents.filter(p => !page || p.name.toLowerCase().includes(String(page).toLowerCase()));
    return { name: j.name, pages: pages.map(p => ({ name: p.name, type: p.type, text: p.type === "text" ? cut(strip(p.text?.content), 8000) : p.src ?? null })) };
  },

  /** Rules: the Mage Reference tables (with the Mage compendium module), and the Storyteller's own rulebooks if the PDF library is set up. */
  async lookup_rule({ question }) {
    const q = String(question ?? "").toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2);
    if (!q.length) throw new Error("Ask a question.");
    const out = { reference: [], books: [] };
    const ref = await (await import("../../dice/rolls.mjs")).referenceDoc();
    if (ref) {
      const sections = [];
      for (const p of ref.pages.contents) for (const part of String(p.text?.content ?? "").split(/(?=<h2>)/)) {
        const title = part.match(/<h2>(.*?)<\/h2>/)?.[1] ?? p.name;
        const text = strip(part);
        const low = `${title} ${text}`.toLowerCase();
        const score = q.reduce((n, w) => n + (low.includes(w) ? 1 : 0), 0) + q.reduce((n, w) => n + (title.toLowerCase().includes(w) ? 2 : 0), 0);
        if (score) sections.push({ page: p.name, section: strip(title), cite: `Mage Reference: ${p.name}${strip(title) !== p.name ? ` › ${strip(title)}` : ""}`, score, text: cut(text, 2500) });
      }
      out.reference = sections.sort((a, b) => b.score - a.score).slice(0, 3).map(({ score, ...s }) => s);
    }
    try {
      const { libraryPassages } = await import("../../ai/retrieval.mjs");
      out.books = (await libraryPassages(question, { k: 3, perBook: 2 })).map(h => ({ book: h.book, pdfPage: h.page, cite: `${h.book}, PDF p. ${h.page}`, text: cut(h.text, 1500) }));
    } catch { /* no library */ }
    if (!out.reference.length && !out.books.length) out.note = "Nothing found. Try other words. A ruling without a source is shown as a Judgement call.";
    else out.how_to_cite = "Give a ruling with give_ruling and put the cite of the section you used in source.";
    return out;
  },

  /**
   * A rules ruling for the Storyteller, with its source (or labelled a Judgement call). The Co-GM window shows it as a
   * card; from Claude Desktop (MCP) it is whispered to the Storyteller in chat.
   */
  async give_ruling(args = {}, { source: from = "foundry" } = {}) {
    const ruling = String(args.ruling ?? "").trim();
    if (!ruling) throw new Error("Give the ruling.");
    const r = { question: String(args.question ?? "").trim(), ruling, source: String(args.source ?? "").trim(), storyteller_call: !!args.storyteller_call };
    const label = rulingLabel(r);
    if (from === "claude") await ChatMessage.implementation.create({
      speaker: { alias: t("MTA20.CoGM.Speaker.CoGM") }, content: `<div class="mta-card mta-cogm-note">${rulingHtml(r)}</div>`,
      whisper: ChatMessage.implementation.getWhisperRecipients("GM").map(u => u.id), flags: { mta20: { kind: "cogmNote", cogm: true, ruling: label.kind } }
    });
    return { shown: true, as: label.kind,
      note: label.kind === "storyteller" ? "Shown as your view: the book leaves this to the Storyteller. Ask them what they decide; don't treat it as settled."
        : label.kind === "judgement" ? "Shown as a Judgement call (no source). If the book covers it, look it up with lookup_rule and give the cite."
        : "Shown with its source." };
  },

  /** The chronicle: what the adventures have done to the world. */
  async read_chronicle() { const { chronicle, chronicleText } = await import("../chronicle.mjs"); return { chronicle: chronicleText(chronicle(), { max: 20000 }) || "(The chronicle is empty: no adventure has been closed yet.)" }; },
};
