/**
 * Supplement content follows the Storyteller's PDF library (the same detection as the optional rules): the Victorian
 * era is offered only with the M20 Victorian Age, and Sorcerers (and their Paths, rituals, psychic powers, societies
 * and tools) can be created only with M20 Sorcerer. The core book is all the system needs. What a world already has
 * keeps working: an era already set stays selectable, existing sorcerers keep their sheets.
 */
import { ownedBooks } from "./optional-rules.mjs";
import { t } from "../i18n.mjs";

export const SORCERER_ITEMS = ["path", "ritual", "phenomenon", "society", "tool"];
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
export const hasSorcerer = async () => (await libraryBooks()).has("M20 Sorcerer");
export const hasVictorian = async () => (await libraryBooks()).has("M20 Victorian Age");
export const hasBookOfSecrets = async () => (await libraryBooks()).has("Book of Secrets");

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
  Hooks.on("renderSettingsConfig", (app, html) => { if (game.user.isGM) eraChoices(app, html); });
}
