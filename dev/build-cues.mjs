/**
 * Builds the "Mage Cues" compendium (packs/mta20-cues) from dev/cues.json: example cues, one of each kind already made
 * (files in assets/cues), Foundry's own door and ward sounds, narration with its words written, and cues described
 * for the AI to make. All text is the system's own.
 *   node dev/build-cues.mjs <path to Foundry's resources/app/node_modules/classic-level>
 * Writes dev/packsrc/mta20-cues/*.json too, for review.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { cueSignature } = await import(pathToFileURL(path.join(root, "module/apps/cue-plan.mjs")).href);
const levelPath = process.argv[2];
if (!levelPath) { console.error("Give the path to classic-level (Foundry's resources/app/node_modules/classic-level)."); process.exit(1); }
const { ClassicLevel } = createRequire(import.meta.url)(levelPath);

const B62 = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
/** A stable 16-character id from a name. */
const ID = (...parts) => { let h = BigInt("0x" + crypto.createHash("sha1").update("mta20cue|" + parts.join("|")).digest("hex")), s = ""; for (let i = 0; i < 16; i++) { s += B62[Number(h % 62n)]; h /= 62n; } return s; };
const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const STATS = { coreVersion: "14.371", systemId: "mta20", systemVersion: "1.8.84", createdTime: 1798416000000, modifiedTime: 1798416000000, lastModifiedBy: null, compendiumSource: null, duplicateSource: null };
const HOW = { voice: "the voice service speaks the words below (edit them first if you like)", sound: "the sound-effects service makes it", music: "the music service makes it", image: "the picture service paints it", video: "the video service makes it" };

const data = JSON.parse(fs.readFileSync(path.join(root, "dev/cues.json"), "utf8"));
const folders = [], items = [];
data.folders.forEach((f, fi) => {
  const fid = ID("folder", f.name);
  folders.push({ _id: fid, name: f.name, type: "Item", folder: null, sorting: "a", sort: (fi + 1) * 100000, color: fi === 0 ? "#5b2f8f" : null, description: f.hint ?? "", flags: {}, _stats: STATS });
  for (const c of f.cues) {
    const origin = c.origin ?? (c.src ? "file" : "ai");
    const system = { kind: c.kind, origin, src: c.src ?? "", prompt: c.prompt ?? "", text: c.text ?? "", speaker: "", seconds: c.seconds ?? 8, loop: !!c.loop,
      volume: 0.8, audience: "all", madeFrom: "", scene: "", source: "", detail: "" };
    // An example made by AI is current: it was made from exactly these inputs.
    if (origin === "ai" && system.src) system.madeFrom = cueSignature(system);
    const lines = c.notes ? [`<p>${esc(c.notes)}</p>`] : [];
    if (origin === "ai" && !system.src) lines.push(`<p><em>Made by AI: import it into your world, then press <b>Make it</b> on its sheet (${HOW[c.kind]}), or make every cue in a folder at once from the Cues board. Or choose a file of your own instead.</em></p>`);
    system.description = lines.join("");
    items.push({ _id: ID("cue", c.name), name: c.name, type: "cue", img: "systems/mta20/assets/icons/cue.svg", system, effects: [], folder: fid, sort: 0, ownership: { default: 0 }, flags: {}, _stats: STATS });
  }
});

// Every file an example points to must be in the system (or Foundry's own sounds/).
for (const it of items) {
  const s = it.system.src;
  if (s.startsWith("systems/mta20/") && !fs.existsSync(path.join(root, s.slice("systems/mta20/".length)))) throw new Error(`${it.name}: missing ${s}`);
}

const src = path.join(root, "dev/packsrc/mta20-cues");
fs.rmSync(src, { recursive: true, force: true }); fs.mkdirSync(src, { recursive: true });
fs.writeFileSync(path.join(src, "cues.json"), JSON.stringify({ folders, items }, null, 1));
const out = path.join(root, "packs/mta20-cues");
fs.rmSync(out, { recursive: true, force: true });
const db = new ClassicLevel(out, { valueEncoding: "json" });
for (const f of folders) await db.put(`!folders!${f._id}`, f);
for (const it of items) await db.put(`!items!${it._id}`, it);
// Into a table file (.ldb): the repository ignores .log files, so the data must not stay in the write-ahead log.
await db.compactRange("!", "~");
await db.close();
console.log(`built ${out}: ${items.length} cues in ${folders.length} folders`);
