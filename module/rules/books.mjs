/**
 * Supplement content follows the Storyteller's PDF library (the same detection as the optional rules): the Victorian
 * era is offered only with the M20 Victorian Age, and Sorcerers (and their Paths, rituals, psychic powers, societies
 * and tools) can be created only with M20 Sorcerer. The core book is all the system needs. What a world already has
 * keeps working: an era already set stays selectable, existing sorcerers keep their sheets.
 */
import { ownedBooks } from "./optional-rules.mjs";
import { t } from "../i18n.mjs";

export const SORCERER_ITEMS = ["path", "ritual", "phenomenon", "society", "tool"];

/**
 * Every Mage book the system knows, by its key: how its PDF is recognised by file name, and how a compendium entry's
 * source names it. The core book needs no PDF; everything else applies, or is offered, only with its PDF in the library
 * (the Storyteller's rule). An entry whose source names no book counts as core.
 */
/** A page-header signature: the title next to a page number ("123 Title" or "Title 123"), seen at least ten times. */
const hdr = title => ({ text: new RegExp(`\\b\\d{1,3} (?:M20 )?${title}\\b|\\b${title} \\d{1,3}\\b`, "gi"), min: 10 });
/**
 * Every supplement the system knows: [name, PDF file-name pattern, compendium source pattern, text signature].
 * The signature (page headers, counted in the indexed text; thresholds set well above how often other books cite the
 * title) recognises a PDF whatever its file is called. Without one (no usable header: The Nine Spheres, Wyrd and Weft,
 * the Screen) the file name decides. The core five keep theirs in optional-rules.mjs (BOOK_PDF).
 */
export const BOOK_LIST = [
  ["M20 Sorcerer", /sorcerer/i, /\bSorcerer\b/],
  ["M20 Victorian Age", /victorian/i, /Victorian Age/],
  ["Book of Secrets", /book.?of.?secrets/i, /Book of Secrets/],
  ["How Do You DO That?", /how.?do.?you.?do.?that/i, /How Do You DO That/i],
  ["Gods & Monsters", /gods.?(and|&|_).?monsters/i, /Gods (?:and|&) Monsters/],
  ["Technocracy Reloaded", /technocracy.?reloaded/i, /Technocracy Reloaded/, hdr("Technocracy Reloaded")],
  ["Operative's Dossier", /operative.?s?.?dossier/i, /Operative.?s Dossier/, { text: /Operative.?s Dossier/gi, min: 15 }],
  ["Book of the Fallen", /book.?of.?the.?fallen/i, /Book of the Fallen/, { text: /The Book of the Fallen\s*\d{1,3}\b|\b\d{1,3}\s*The Book of the Fallen/g, min: 10 }],
  ["Lore of the Traditions", /lore.?of.?the.?traditions/i, /Lore of the Traditions/, hdr("Lore of the Traditions")],
  ["Rich Bastard's Guide", /rich.?bastard/i, /Rich Bastard/, hdr("(?:The )?Rich Bastard.?s Guide to Magick")],
  ["Faces of Magick", /faces.?of.?magick/i, /Faces of Magick/, hdr("Faces of Magick")],
  ["Truth Beyond Paradox", /truth.?beyond.?paradox/i, /Truth Beyond Paradox/, hdr("Truth Beyond Paradox")],
  ["Prism of Focus", /prism.?of.?focus/i, /Prism of Focus/, hdr("Prism of Focus")],
  ["Tools of the Trade", /tools.?of.?the.?trade/i, /Tools of the Trade/i, { text: /Tools of the Trade/gi, min: 8 }],
  ["Sources of Magick", /sources.?of.?magick/i, /Sources of Magick/, { text: /\bSources \d{1,3}\b|\b\d{1,3} Sources\b/g, min: 8 }],
  ["The Nine Spheres", /nine.?spheres/i, /Nine Spheres/],
  ["Book of Common Magicks", /common.?magicks/i, /Common Magicks/, hdr("(?:The )?Book of Common Magicks")],
  ["Enlightened Grimoire", /enlightened.?grimoire/i, /Enlightened Grimoire/, hdr("(?:The )?Enlightened Grimoire")],
  ["Mystic Armory", /mystic.?armou?ry/i, /Mystic Armou?ry/, hdr("(?:The )?Mystic Armou?ry")],
  ["Paradigm Explored: Number and Shape", /number.?and.?shape/i, /Number and Shape/, { text: /Paradigm Explored: Number/g, min: 8 }],
  ["Paradigm Explored: Wyrd and Weft", /wyrd.?and.?weft/i, /Wyrd and Weft/],
  ["Never-Real Worlds", /never.?real/i, /Never-Real Worlds/],
  ["Mage Made Easy", /mage.?made.?easy|\bMME_/i, /Mage Made Easy/, hdr("Mage Made Easy")],
  ["Fallen Companions", /fallen.?companions/i, /Fallen Companions/, hdr("Fallen Companions")],
  ["Storyteller's Screen Reincarnated", /screen.?reincarnated|922802|pantalla.?mago/i, /Screen Reincarnated/],
  ["A Magickal Fiasco", /magickal.?fiasco/i, /Magickal Fiasco/, { text: /Magickal Fiasco/gi, min: 6 }],
  ["A Phoenix Rising", /phoenix.?rising/i, /Phoenix Rising/, hdr("(?:A )?Phoenix Rising")],
  ["New Orleans By Night", /new.?orleans/i, /New Orleans By Night/, { text: /N E W O R L/g, min: 10 }],
  ["M20 Quickstart", /quickstart|M20_QS/i, /M20 Quickstart/, { text: /Quickstart/gi, min: 12 }]
];
export const CORE = "M20 core";
/** The book a compendium entry's source names ("Book of Secrets p. 45" → "Book of Secrets"); the core book when none. */
export function bookOfSource(source) {
  const s = String(source ?? "");
  for (const [key, , src] of BOOK_LIST) if (src.test(s)) return key;
  return CORE;
}
let cache = null;
/** For tests: a fixed set of books instead of the library (null to read the library again). */
export const BOOKS = { override: null };

/** The supplements in the library (cached for half a minute; the library can't change faster than a re-index). */
export async function libraryBooks() {
  if (BOOKS.override) return BOOKS.override;
  if (cache && Date.now() - cache.at < 30000) return cache.books;
  const r = await ownedBooks().catch(() => null);
  cache = { at: Date.now(), books: r?.books ?? new Set() };
  return cache.books;
}
export const forgetBooks = () => { cache = null; };
/** The books as last read (synchronous; read at load, then whenever libraryBooks runs). For rules checked mid-roll. */
export const booksNow = () => BOOKS.override ?? cache?.books ?? new Set();
export const hasSorcerer = async () => (await libraryBooks()).has("M20 Sorcerer");
export const hasVictorian = async () => (await libraryBooks()).has("M20 Victorian Age");
export const hasBookOfSecrets = async () => (await libraryBooks()).has("Book of Secrets");
export const hasHowDoYouDoThat = async () => (await libraryBooks()).has("How Do You DO That?");
export const hasGodsAndMonsters = async () => (await libraryBooks()).has("Gods & Monsters");
export const hasTechnocracyReloaded = async () => (await libraryBooks()).has("Technocracy Reloaded");
export const hasOperativesDossier = async () => (await libraryBooks()).has("Operative's Dossier");
export const hasBookOfTheFallen = async () => (await libraryBooks()).has("Book of the Fallen");
export const hasLoreOfTheTraditions = async () => (await libraryBooks()).has("Lore of the Traditions");
export const hasRichBastardsGuide = async () => (await libraryBooks()).has("Rich Bastard's Guide");
export const hasFacesOfMagick = async () => (await libraryBooks()).has("Faces of Magick");
export const hasTruthBeyondParadox = async () => (await libraryBooks()).has("Truth Beyond Paradox");
export const hasPrismOfFocus = async () => (await libraryBooks()).has("Prism of Focus");
export const hasToolsOfTheTrade = async () => (await libraryBooks()).has("Tools of the Trade");
export const hasSourcesOfMagick = async () => (await libraryBooks()).has("Sources of Magick");
export const hasNineSpheres = async () => (await libraryBooks()).has("The Nine Spheres");
export const hasBookOfCommonMagicks = async () => (await libraryBooks()).has("Book of Common Magicks");
export const hasEnlightenedGrimoire = async () => (await libraryBooks()).has("Enlightened Grimoire");
export const hasMysticArmory = async () => (await libraryBooks()).has("Mystic Armory");
export const hasNumberAndShape = async () => (await libraryBooks()).has("Paradigm Explored: Number and Shape");
export const hasWyrdAndWeft = async () => (await libraryBooks()).has("Paradigm Explored: Wyrd and Weft");
export const hasNeverRealWorlds = async () => (await libraryBooks()).has("Never-Real Worlds");
export const hasMageMadeEasy = async () => (await libraryBooks()).has("Mage Made Easy");
export const hasFallenCompanions = async () => (await libraryBooks()).has("Fallen Companions");
export const hasScreenReincarnated = async () => (await libraryBooks()).has("Storyteller's Screen Reincarnated");
export const hasMagickalFiasco = async () => (await libraryBooks()).has("A Magickal Fiasco");
export const hasPhoenixRising = async () => (await libraryBooks()).has("A Phoenix Rising");
export const hasNewOrleansByNight = async () => (await libraryBooks()).has("New Orleans By Night");
export const hasQuickstart = async () => (await libraryBooks()).has("M20 Quickstart");
/** Is this book's PDF in the library (the core book always)? */
export const hasBook = async name => name === CORE || (await libraryBooks()).has(name);
/** May an entry from this source be offered (its book is the core book, or in the library)? */
export const sourceAllowed = (source, books) => { const b = bookOfSource(source); return b === CORE || books.has(b); };

/** A choice list without its sorcerer entry unless M20 Sorcerer is in the library. */
export async function withoutSorcerer(choices, key = "sorcerer") {
  return (await hasSorcerer()) ? choices : Object.fromEntries(Object.entries(choices).filter(([k]) => k !== key));
}

/** Actor types that may be created now. */
export async function creatableActorTypes(types = Actor.TYPES) {
  const ok = await hasSorcerer();
  return types.filter(t => t !== CONST.BASE_DOCUMENT_TYPE && (ok || t !== "sorcerer"));
}
/** Item types that may be created now. */
export async function creatableItemTypes(types = Item.TYPES) {
  const ok = await hasSorcerer();
  return types.filter(t => t !== CONST.BASE_DOCUMENT_TYPE && (ok || !SORCERER_ITEMS.includes(t)));
}

/** System Settings: the Era list offers the Victorian Age only with its book (or when the world is already set to it). */
async function eraChoices(app, html) {
  const root = html?.nodeType === 1 ? html : html?.[0];
  const sel = root?.querySelector('select[name="mta20.era"]');
  if (!sel) return;
  const opt = sel.querySelector('option[value="victorian"]');
  if (!opt || sel.value === "victorian" || await hasVictorian()) return;
  opt.remove();
  const hint = sel.closest(".form-group")?.querySelector(".hint, p.notes");
  if (hint && !hint.querySelector(".mta-book-note")) hint.insertAdjacentHTML("beforeend", ` <span class="mta-book-note"><b>${t("MTA20.Rules.Books.VictorianNote")}</b></span>`);
}

export function registerBooks() {
  Hooks.once("ready", () => { libraryBooks().catch(() => {}); });
  // A compendium window shows a supplement's entries only with its PDF in the library (Item packs: their source).
  Hooks.on("renderCompendium", async (app, html) => {
    const pack = app.collection;
    if (pack?.documentName !== "Item") return;
    const root = html?.nodeType === 1 ? html : html?.[0] ?? app.element;
    const idx = await pack.getIndex({ fields: ["system.source"] }).catch(() => null);
    if (!idx || !root) return;
    const books = await libraryBooks();
    let hidden = 0;
    for (const li of root.querySelectorAll("[data-entry-id]")) {
      const e = idx.get(li.dataset.entryId);
      const off = !!e && !sourceAllowed(e.system?.source, books);
      li.classList.toggle("mta-book-hidden", off); if (off) hidden++;
    }
    root.querySelector(".mta-book-note")?.remove();
    if (hidden) root.querySelector(".directory-list, ol")?.insertAdjacentHTML("beforebegin", `<p class="mta-book-note mta-hint">${t(hidden === 1 ? "MTA20.Books.HiddenOne" : "MTA20.Books.HiddenOther", { n: hidden })}</p>`);
  });
  Hooks.on("renderSettingsConfig", (app, html) => { if (game.user.isGM) eraChoices(app, html); });
}
