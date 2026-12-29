// Which book each indexed PDF is recognised as, by its page-header signature (books.mjs BOOK_LIST and BOOK_PDF).
// Usage: node dev/book-signatures-check.mjs <path to mta20-library-index.json>. Reads only the index; prints a table.
import { readFileSync } from "node:fs";
globalThis.foundry = { utils: {}, applications: { api: { ApplicationV2: class {}, HandlebarsApplicationMixin: c => c } } }; globalThis.game = { settings: { get: () => undefined }, i18n: { localize: k => k, format: k => k } };
const { BOOK_LIST } = await import("../module/rules/books.mjs");
const src = readFileSync(new URL("../module/rules/optional-rules.mjs", import.meta.url), "utf8");
const pdf = eval("(" + src.match(/const BOOK_PDF = (\{[\s\S]*?\n\});/)[1] + ")");
const sigs = { ...pdf };
for (const [b, name, , sig] of BOOK_LIST) if (sig && !sigs[b]) sigs[b] = { name, ...sig };
const data = JSON.parse(readFileSync(process.argv[2], "utf8"));
const text = new Map();
for (const c of data.chunks) text.set(c.book, (text.get(c.book) ?? "") + " " + c.text);
let bad = 0;
for (const [file, t] of text) {
  const hits = Object.entries(sigs).filter(([, s]) => (t.match(s.text) ?? []).length >= s.min).map(([b]) => b);
  if (hits.length > 1) bad++;
  console.log(file.slice(0, 48).padEnd(50), hits.join(", ") || "-");
}
console.log(bad ? `${bad} PDF(s) recognised as more than one book` : "each PDF recognised as one book at most");
