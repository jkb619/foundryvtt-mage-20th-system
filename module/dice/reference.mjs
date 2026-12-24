/**
 * The Mage Reference journal (rules and tables, with the core book's charts): it's in the Mage compendium module
 * (mta-compendium.m20-reference), not the system. Without the module there is none, and its links are hidden.
 */
import { t } from "../i18n.mjs";

export const REFERENCE_ENTRY = "mta20Reference01";
export const referencePack = () => game.packs.get("mta-compendium.m20-reference") ?? null;
export async function referenceDoc() { const p = referencePack(); return p ? p.getDocument(REFERENCE_ENTRY).catch(() => null) : null; }

/** Open the Mage Reference: "spheres", "successes" or "casting" picks the page. Anyone can read it. */
export async function openReference(page = "spheres") {
  const doc = await referenceDoc();
  if (!doc) return ui.notifications.warn(t("MTA20.Dice.Warn.NoReference"));
  // A short name, or the start of a page title ("combat", "weapons", "magick charts").
  const pageId = { spheres: "mta20RefPage0001", successes: "mta20RefPage0002", casting: "mta20RefPage0003" }[page]
    ?? doc.pages.contents.find(p => p.name.toLowerCase().startsWith(String(page).toLowerCase()))?.id;
  return doc.sheet.render(true, pageId ? { pageId } : {});
}
