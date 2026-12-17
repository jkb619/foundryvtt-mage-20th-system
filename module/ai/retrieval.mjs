/**
 * Retrieval for AI requests: a small BM25 index (no embeddings API, no extra cost).
 * Sources: rotes from installed compendia, and an optional PDF library inside Foundry's Data folder.
 * Only the top few passages are sent with a request, which keeps prompts (and bills) small.
 */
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
  for (const pack of game.packs.filter(p => p.documentName === "Item" && (!p.metadata.system || p.metadata.system === game.system.id))) {
    const idx = await pack.getIndex({ fields: ["type", "system.spheres", "system.style", "system.description", "system.faction"] });
    for (const e of idx) {
      if (e.type !== "rote") continue;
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
    // Look before fetching, so a missing index doesn't fill the console with 404s.
    const listing = await browse(folder).catch(() => null);
    if (!listing?.files.some(f => f.endsWith(`/${INDEX_FILE}`) || f === INDEX_FILE)) return null;
    const res = await fetch(`${folder}/${INDEX_FILE}?v=${Date.now()}`);
    if (!res.ok) return null;
    const data = await res.json();
    _library = { folder, data, bm25: new BM25(data.chunks) };
    return _library.bm25;
  } catch { return null; }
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
  if (!folder) throw new Error("Set the PDF library folder first.");
  if (!game.user.isGM) throw new Error("Only the Storyteller can build the library index (it writes a file).");
  const pdfjs = await import("../../vendor/pdf.min.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = "systems/mta20/vendor/pdf.worker.min.mjs";
  const files = (await browse(folder)).files.filter(f => /\.pdf$/i.test(f));
  if (!files.length) throw new Error(`No PDF files found in ${folder}.`);
  const chunks = [];
  for (const [fi, path] of files.entries()) {
    const book = decodeURIComponent(path.split("/").pop()).replace(/\.pdf$/i, "");
    const task = pdfjs.getDocument({ url: path, isEvalSupported: false });
    const pdf = await task.promise;
    let buf = "", startPage = 1;
    for (let p = 1; p <= pdf.numPages; p++) {
      if (p % 10 === 0) progress(`${book}: page ${p} of ${pdf.numPages} (book ${fi + 1} of ${files.length})`);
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

/** Top passages for a query, formatted for a prompt; empty string when no library is configured. */
export async function libraryContext(query, k = null) {
  const n = k ?? game.settings.get("mta20", "aiLibraryChunks");
  if (!n) return "";
  const bm = await libraryIndex();
  if (!bm) return "";
  const hits = bm.search(query, n);
  if (!hits.length) return "";
  return `<library_passages>\nExcerpts from the Storyteller's own rulebooks, most relevant first. Prefer them over general knowledge when they apply, and cite the book and PDF page.\n${hits.map(h => `[${h.book}, PDF page ${h.page}] ${h.text}`).join("\n\n")}\n</library_passages>`;
}

/**
 * Upload PDFs into the library folder through Foundry's upload endpoint, reporting progress per file.
 * Storyteller only. Returns the list of uploaded file names.
 */
export async function uploadPdfs(files, onProgress = () => {}) {
  if (!game.user.isGM) throw new Error("Only the Storyteller can add PDFs to the library.");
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
        if (xhr.status === 413) return reject(new Error(`${file.name} is too large for the server's upload limit.`));
        if (xhr.status >= 400 || body.error) return reject(new Error(body.error || `Upload of ${file.name} failed (${xhr.status}).`));
        done.push(file.name); resolve();
      };
      xhr.onerror = () => reject(new Error(`Upload of ${file.name} failed (network).`));
      xhr.send(fd);
    });
  }
  return done;
}
