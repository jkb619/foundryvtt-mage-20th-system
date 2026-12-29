/**
 * Retrieval for AI requests: a small BM25 index (no embeddings API, no extra cost).
 * Sources: rotes from installed compendia, and an optional PDF library inside Foundry's Data folder.
 * Only the top few passages are sent with a request, which keeps prompts (and bills) small.
 */
import { t } from "../i18n.mjs";

const INDEX_FILE = "mta20-library-index.json";
const STOP = new Set("a an and are as at be but by for from has have he her his i if in into is it its of on or she so that the their them then there these they this to was were what when which who will with you your can may one two three per each any all not no do does".split(" "));

export function tokenize(text) {
  return String(text ?? "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(t => t.length > 2 && !STOP.has(t))
    .map(t => t.replace(/(ing|ed|es|s)$/, "")); // light stemming
}

export class BM25 {
  constructor(docs, { k1 = 1.4, b = 0.75 } = {}) {
    this.docs = docs; this.k1 = k1; this.b = b;
    this.tf = docs.map(d => { const m = new Map(); for (const t of tokenize(d.text)) m.set(t, (m.get(t) ?? 0) + 1); return m; });
    this.len = this.tf.map(m => [...m.values()].reduce((a, x) => a + x, 0));
    this.avg = this.len.reduce((a, x) => a + x, 0) / Math.max(1, docs.length);
    this.df = new Map();
    for (const m of this.tf) for (const t of m.keys()) this.df.set(t, (this.df.get(t) ?? 0) + 1);
  }
  search(query, k = 5) {
    const q = [...new Set(tokenize(query))];
    const N = this.docs.length;
    const scores = this.tf.map((m, i) => {
      let s = 0;
      for (const t of q) {
        const f = m.get(t); if (!f) continue;
        const idf = Math.log(1 + (N - this.df.get(t) + 0.5) / (this.df.get(t) + 0.5));
        s += idf * (f * (this.k1 + 1)) / (f + this.k1 * (1 - this.b + this.b * this.len[i] / this.avg));
      }
      return [s, i];
    }).filter(x => x[0] > 0).sort((a, b) => b[0] - a[0]).slice(0, k);
    return scores.map(([score, i]) => ({ ...this.docs[i], score }));
  }
}

const plain = h => String(h ?? "").replace(/<[^>]+>/g, " ").replace(/&[a-z]+;/g, " ").replace(/\s+/g, " ").trim();

/* ------------------------------------------------------------------ */
/*  Compendium rotes                                                   */
/* ------------------------------------------------------------------ */
let _rotes = null;
export async function roteIndex() {
  if (_rotes) return _rotes;
  const docs = [];
  // Only rotes from the core book and the supplements in the library.
  const { libraryBooks, sourceAllowed } = await import("../rules/books.mjs");
  const books = await libraryBooks();
  for (const pack of game.packs.filter(p => p.documentName === "Item" && (!p.metadata.system || p.metadata.system === game.system.id))) {
    const idx = await pack.getIndex({ fields: ["type", "system.spheres", "system.style", "system.description", "system.faction", "system.source"] });
    for (const e of idx) {
      if (e.type !== "rote" || !sourceAllowed(e.system?.source, books)) continue;
      const sp = Object.entries(e.system?.spheres ?? {}).filter(([, v]) => v > 0).map(([k, v]) => `${k} ${v}`).join(", ");
      docs.push({ id: e._id, uuid: e.uuid ?? `Compendium.${pack.collection}.Item.${e._id}`, name: e.name, spheres: e.system?.spheres ?? {}, style: e.system?.style,
        text: `${e.name}. ${sp}. ${e.system?.faction ?? ""}. ${plain(e.system?.description).slice(0, 900)}`, summary: plain(e.system?.description).slice(0, 320) });
    }
  }
  _rotes = new BM25(docs);
  return _rotes;
}

/* ------------------------------------------------------------------ */
/*  PDF library                                                        */
/* ------------------------------------------------------------------ */
let _library = null;

/**
 * Default PDF folder: the system's persistent storage folder. With "persistentStorage" in system.json,
 * Foundry keeps systems/mta20/storage when it updates the system (uninstalling still removes it).
 */
export const DEFAULT_LIBRARY = "systems/mta20/storage/mta20-library";
export const OLD_DEFAULT_LIBRARIES = ["systems/mta20/mta20-library", "mta20-library"];

/** Create the library folder (and any missing parents) if it doesn't exist. Storyteller only; never throws. */
export async function ensureLibraryFolder() {
  const folder = libraryFolder();
  if (!folder || !game.user.isGM) return false;
  const FP = foundry.applications.apps.FilePicker.implementation;
  try { await FP.browse("data", folder); return true; } catch { /* missing: create it */ }
  const parts = folder.split("/");
  for (let i = 1; i <= parts.length; i++) {
    const path = parts.slice(0, i).join("/");
    try { await FP.browse("data", path); } catch {
      try {
        const abs = await FP.createDirectory("data", path);
        // The server answers with the absolute path; remember the Data folder for "Copy folder path".
        if (typeof abs === "string" && !game.settings.get("mta20", "dataRoot")) {
          const tail = path.replace(/\//g, "\\");
          const i = abs.toLowerCase().lastIndexOf(tail.toLowerCase());
          if (i > 0) await game.settings.set("mta20", "dataRoot", abs.slice(0, i).replace(/[\\/]+$/, ""));
        }
      } catch (err) { console.warn(`mta20 | could not create ${path}`, err); return false; }
    }
  }
  console.log(`mta20 | created PDF library folder ${folder}`);
  return true;
}

export function libraryFolder() { return (game.settings.get("mta20", "aiLibraryPath") || "").replace(/^\/+|\/+$/g, ""); }

async function browse(folder) {
  const FP = foundry.applications.apps.FilePicker.implementation;
  return FP.browse("data", folder);
}

/** Load the saved index for the configured folder (built earlier with buildLibraryIndex). */
export async function libraryIndex() {
  const folder = libraryFolder();
  if (!folder) return null;
  if (_library?.folder === folder) return _library.bm25;
  try {
    // Look before fetching, so a missing index doesn't fill the console with 404s. Players may not be allowed to
    // browse files: then just try the file.
    const listing = await browse(folder).catch(() => null);
    if (listing && !listing.files.some(f => f.endsWith(`/${INDEX_FILE}`) || f === INDEX_FILE)) return null;
    const res = await fetch(`${folder}/${INDEX_FILE}?v=${Date.now()}`);
    if (!res.ok) return null;
    const data = await res.json();
    _library = { folder, data, bm25: new BM25(data.chunks) };
    return _library.bm25;
  } catch { return null; }
}

/** The saved index's data ({built, files, chunks}) for the configured folder, or null. */
export async function libraryData() {
  await libraryIndex();
  return _library?.folder === libraryFolder() ? _library.data : null;
}

export async function libraryStatus() {
  const folder = libraryFolder();
  if (!folder) return { folder: "", pdfs: [], indexed: null };
  let pdfs = [];
  await ensureLibraryFolder();
  try { pdfs = (await browse(folder)).files.filter(f => /\.pdf$/i.test(f)); } catch { return { folder, pdfs: [], indexed: null, missing: true }; }
  await libraryIndex();
  const data = _library?.folder === folder ? _library.data : null;
  return { folder, pdfs, indexed: data ? { files: data.files, chunks: data.chunks.length, built: data.built } : null };
}

/**
 * Extract text from every PDF in the folder, cut it into ~1,200-character passages tagged with book and page,
 * and save the index as JSON in the same folder. Runs once; re-run after adding books.
 */
export async function buildLibraryIndex(progress = () => {}) {
  const folder = libraryFolder();
  if (!folder) throw new Error(t("MTA20.Retrieval.Error.NoFolder"));
  if (!game.user.isGM) throw new Error(t("MTA20.Retrieval.Error.BuildGMOnly"));
  const pdfjs = await import("../../vendor/pdf.min.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = "systems/mta20/vendor/pdf.worker.min.mjs";
  const files = (await browse(folder)).files.filter(f => /\.pdf$/i.test(f));
  if (!files.length) throw new Error(t("MTA20.Retrieval.Error.NoPdfs", { folder }));
  const chunks = [];
  for (const [fi, path] of files.entries()) {
    const book = decodeURIComponent(path.split("/").pop()).replace(/\.pdf$/i, "");
    const task = pdfjs.getDocument({ url: path, isEvalSupported: false });
    const pdf = await task.promise;
    let buf = "", startPage = 1;
    for (let p = 1; p <= pdf.numPages; p++) {
      if (p % 10 === 0) progress(t("MTA20.Retrieval.Progress", { book, page: p, pages: pdf.numPages, index: fi + 1, count: files.length }));
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      const text = tc.items.map(i => i.str).join(" ").replace(/\s+/g, " ").trim();
      page.cleanup();
      if (!text) continue;
      if (!buf) startPage = p;
      buf += (buf ? " " : "") + text;
      while (buf.length >= 1200) {
        const cut = buf.lastIndexOf(". ", 1200) > 600 ? buf.lastIndexOf(". ", 1200) + 1 : 1200;
        chunks.push({ book, page: startPage, text: buf.slice(0, cut).trim() });
        buf = buf.slice(cut).trim(); startPage = p;
      }
    }
    if (buf) chunks.push({ book, page: startPage, text: buf });
    await task.destroy();
  }
  const data = { built: new Date().toISOString(), files: files.map(f => decodeURIComponent(f.split("/").pop())), chunks };
  const FP = foundry.applications.apps.FilePicker.implementation;
  const file = new File([JSON.stringify(data)], INDEX_FILE, { type: "application/json" });
  await FP.upload("data", folder, file, {}, { notify: false });
  _library = { folder, data, bm25: new BM25(chunks) };
  return { files: data.files.length, chunks: chunks.length };
}

/** Character sheets, Storyteller screens and table reprints: they repeat the core book and crowd out better passages. */
const SKIP_BOOKS = /character[_ ]sheet|interactive|(^|[_ -])screen([_ (.-]|$)|pantalla|[_ -]tables?[_ (]/i;
/** The books whose passages explain how Spheres and Effects work. */
export const CORE_BOOKS = /mage[_ ]20th[_ ]anniversary|how[_ ]do[_ ]you[_ ]do[_ ]that/i;
const passageKey = t => tokenize(t).slice(0, 30).join(" ");

/**
 * The best passages for a query: books the Storyteller added twice count once, sheets and screens are skipped,
 * and no book supplies more than `perBook` passages, so one long book can't fill every slot.
 * @param {string} query
 * @param {object} [o]  {k, filter(book) → boolean, perBook, exclude: Set of passage keys already chosen}
 */
export async function libraryPassages(query, { k = 4, filter = null, perBook = 2, exclude = new Set() } = {}) {
  const bm = await libraryIndex();
  if (!bm || k <= 0 || !String(query ?? "").trim()) return [];
  const out = [], perBookCount = new Map(), seen = new Set(exclude);
  for (const h of bm.search(query, Math.max(40, k * 12))) {
    if (SKIP_BOOKS.test(h.book) || (filter && !filter(h.book))) continue;
    const key = passageKey(h.text);
    if (seen.has(key)) continue;
    const c = perBookCount.get(h.book) ?? 0;
    if (c >= perBook) continue;
    seen.add(key); perBookCount.set(h.book, c + 1);
    out.push({ ...h, key });
    if (out.length >= k) break;
  }
  return out;
}

const SPHERE_NAMES = { correspondence: ["Correspondence", "Data"], entropy: ["Entropy"], forces: ["Forces"], life: ["Life"], matter: ["Matter"],
  mind: ["Mind"], prime: ["Prime", "Primal Utility"], spirit: ["Spirit", "Dimensional Science"], time: ["Time"] };
const count = (text, word) => (text.match(new RegExp(`\\b${word}\\b`, "g")) ?? []).length;

/**
 * The core book's own passages on given Spheres: its Spheres chapter is found by the first rank of Correspondence
 * ("Immediate Spatial Perceptions"), and within it the passages that name each Sphere most often are taken.
 * Returns [] if the core book isn't in the library.
 * @param {string[]} spheres  Sphere keys, most important first
 * @param {number} k          passages wanted in total
 */
export async function spherePassages(spheres, k = 2, exclude = new Set()) {
  const bm = await libraryIndex();
  if (!bm || !spheres.length || k <= 0) return [];
  const core = bm.docs.filter(c => /mage[_ ]20th[_ ]anniversary/i.test(c.book));
  const start = Math.min(...core.filter(c => /immediate spatial perceptions/i.test(c.text)).map(c => c.page));
  if (!Number.isFinite(start)) return [];
  const chapter = core.filter(c => c.page >= start - 2 && c.page <= start + 14);
  const out = [], seen = new Set(exclude);
  const per = Math.max(1, Math.floor(k / spheres.length));
  for (const key of spheres) {
    const names = SPHERE_NAMES[key] ?? [];
    const ranked = chapter.map(c => ({ c, n: names.reduce((t, w) => t + count(c.text, w), 0) })).filter(x => x.n >= 2).sort((a, b) => b.n - a.n);
    let took = 0;
    for (const { c } of ranked) {
      const pk = passageKey(c.text);
      if (seen.has(pk)) continue;
      seen.add(pk); out.push({ ...c, key: pk }); took++;
      if (took >= per || out.length >= k) break;
    }
    if (out.length >= k) break;
  }
  return out;
}

/** Passages formatted for a prompt; empty string when there are none. */
export function formatPassages(hits) {
  if (!hits?.length) return "";
  return `<library_passages>\nExcerpts from the Storyteller's own rulebooks, most relevant first. Prefer them over general knowledge when they apply, and cite the book and PDF page.\n${hits.map(h => `[${h.book}, PDF page ${h.page}] ${h.text}`).join("\n\n")}\n</library_passages>`;
}

/** Top passages for a query, formatted for a prompt; empty string when no library is configured. */
export async function libraryContext(query, k = null, opts = {}) {
  const n = k ?? game.settings.get("mta20", "aiLibraryChunks");
  if (!n) return "";
  return formatPassages(await libraryPassages(query, { ...opts, k: n }));
}

/**
 * Upload PDFs into the library folder through Foundry's upload endpoint, reporting progress per file.
 * Storyteller only. Returns the list of uploaded file names.
 */
export async function uploadPdfs(files, onProgress = () => {}) {
  if (!game.user.isGM) throw new Error(t("MTA20.Retrieval.Error.UploadGMOnly"));
  await ensureLibraryFolder();
  const folder = libraryFolder();
  const FP = foundry.applications.apps.FilePicker.implementation;
  const done = [];
  const pdfs = [...files].filter(f => /\.pdf$/i.test(f.name));
  for (const [i, file] of pdfs.entries()) {
    await new Promise((resolve, reject) => {
      const fd = new FormData();
      fd.set("source", "data"); fd.set("target", folder); fd.set("upload", file);
      const xhr = new XMLHttpRequest();
      xhr.open("POST", FP.uploadURL);
      xhr.upload.onprogress = ev => { if (ev.lengthComputable) onProgress({ file: file.name, index: i, count: pdfs.length, pct: Math.round(100 * ev.loaded / ev.total) }); };
      xhr.onload = () => {
        let body = {};
        try { body = JSON.parse(xhr.responseText); } catch { /* not JSON */ }
        if (xhr.status === 413) return reject(new Error(t("MTA20.Retrieval.Error.TooLarge", { name: file.name })));
        if (xhr.status >= 400 || body.error) return reject(new Error(body.error || t("MTA20.Retrieval.Error.UploadFailed", { name: file.name, status: xhr.status })));
        done.push(file.name); resolve();
      };
      xhr.onerror = () => reject(new Error(t("MTA20.Retrieval.Error.UploadNetwork", { name: file.name })));
      xhr.send(fd);
    });
  }
  return done;
}
