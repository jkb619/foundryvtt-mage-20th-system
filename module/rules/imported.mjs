/**
 * Which world documents came from a module's (or system's) compendiums (no Foundry needed), for Remove imported.
 *  - A document dragged or imported from a pack records it: _stats.compendiumSource (or the older flags.core.sourceId)
 *    starts with "Compendium.<package>." (or "Compendium.<package>.<pack>." for one pack).
 *  - An Adventure import keeps the pack's ids, so a world document whose id, type and name match an entry of that
 *    package's Adventure came from it (the name and type too, so an unrelated document with the same id isn't caught).
 * Input: plain records { id, name, type (the document name: Actor, Item, JournalEntry…), source (compendium source or
 * sourceId), created, modified (times, ms) }.
 */
export const TYPES = ["Actor", "Item", "JournalEntry", "Scene", "RollTable", "Macro", "Playlist", "Cards", "Folder"];
/** Changed after it was imported: modified more than a minute after it was made. */
export const CHANGED_MS = 60000;

/** The prefix a source's compendium links start with: a package ("rooms-that-werent-there") or a pack ("rooms-that-werent-there.rtwt-m20-actors"). */
export const sourcePrefix = idOrPack => `Compendium.${idOrPack}.`;

/**
 * Did this document come from the source? advKeys: a Set of "Type|id|name" from the source's Adventure documents.
 * Returns "link" (it records the pack), "adventure" (an Adventure import), or null.
 */
export function fromSource(rec, prefix, advKeys = new Set()) {
  if (rec.source && String(rec.source).startsWith(prefix)) return "link";
  if (advKeys.has(`${rec.type}|${rec.id}|${rec.name}`)) return "adventure";
  return null;
}

/** Changed in play since it was imported? */
export const changedInPlay = rec => Number(rec.modified) - Number(rec.created) > CHANGED_MS;

/** The keys an Adventure's contents give: { actors: [{_id, name}], items, journal, scenes, tables, macros, playlists, cards, folders }. */
export function adventureKeys(adv) {
  const map = { actors: "Actor", items: "Item", journal: "JournalEntry", scenes: "Scene", tables: "RollTable", macros: "Macro", playlists: "Playlist", cards: "Cards", folders: "Folder" };
  const out = new Set();
  for (const [k, type] of Object.entries(map)) for (const d of adv?.[k] ?? []) out.add(`${type}|${d._id ?? d.id}|${d.name}`);
  return out;
}

/** Folders that would be left empty: every document and subfolder in them is being removed. folders: [{ id, parent }]; contents: Map folderId → ids. */
export function emptiedFolders(folders, contents, removing) {
  const gone = new Set(removing), out = new Set();
  let grew = true;
  while (grew) {
    grew = false;
    for (const f of folders) {
      if (out.has(f.id)) continue;
      const docs = contents.get(f.id) ?? [], subs = folders.filter(x => x.parent === f.id);
      if (docs.length + subs.length === 0) continue;   // already empty: not ours to remove
      if (docs.every(d => gone.has(d)) && subs.every(s => out.has(s.id))) { out.add(f.id); grew = true; }
    }
  }
  return [...out];
}
