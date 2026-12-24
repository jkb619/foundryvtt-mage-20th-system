/**
 * Storyteller-only storage. Flags on scenes, folders and actors show wherever those documents do (a player's sheet, a
 * token, the chase window), so the Storyteller's secret working data lives here instead: one journal, "Storyteller
 * notes", with no ownership for players, holding values by key. Players can't open or see it in Foundry's interface.
 * It isn't hidden from someone reading the browser console: Foundry sends every world document to every client,
 * whatever its ownership (as with any journal the Storyteller keeps hidden). Only point-to-point messages (user queries,
 * a socket message checked with socket-guard.mjs) keep data off other players' browsers.
 *
 *   gmGet("chasePrep.<sceneId>")      a prepared chase (apps/chase.mjs)
 *   gmGet("filmKit.<Actor_id>")       a film reference kit (apps/film.mjs; the key is the document's uuid, . → _)
 *
 * Only a Storyteller can write. migrateSecrets() moves what older versions kept in flags (once, by the active GM).
 */
const FLAG = "gmStore";
const DATA = "gmStoreData";
export const gmJournal = () => game.journal.find(j => j.getFlag("mta20", FLAG));
export const uuidKey = doc => String(doc?.uuid ?? doc ?? "").replace(/\./g, "_");

/** The value kept under `key` ("group.name"), or `fallback`. */
export function gmGet(key, fallback = null) {
  const v = foundry.utils.getProperty(gmJournal()?.flags?.mta20?.[DATA] ?? {}, key);
  return v === undefined ? fallback : foundry.utils.deepClone(v);
}

let making = null;
async function journal() {
  const j = gmJournal(); if (j) return j;
  making ??= JournalEntry.implementation.create({ name: "Storyteller notes", ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE },
    flags: { mta20: { [FLAG]: true, [DATA]: {} } },
    pages: [{ name: "About", type: "text", text: { content: "<p>Kept by the Mage system for the Storyteller: prepared chases, film reference kits and other working notes the players mustn't read. Players can't open it. Don't delete it.</p>" } }] })
    .finally(() => { making = null; });
  return making;
}

/** Keep `value` under `key` (null or undefined removes it). Storyteller only. */
export async function gmSet(key, value) {
  if (!game.user.isGM) throw new Error("Only the Storyteller can change the Storyteller's notes.");
  const [group, name] = String(key).split(/\.(.*)/s);
  const j = await journal();
  if (value === null || value === undefined) return name ? j.update({ [`flags.mta20.${DATA}.${group}.-=${name}`]: null }) : j.update({ [`flags.mta20.${DATA}.-=${group}`]: null });
  // Replace the value whole (an object would otherwise be merged into the old one).
  if (name && foundry.utils.getProperty(j.flags.mta20?.[DATA] ?? {}, key) !== undefined) await j.update({ [`flags.mta20.${DATA}.${group}.-=${name}`]: null });
  return j.update({ [`flags.mta20.${DATA}.${key}`]: value });
}

/**
 * Move secrets older versions kept on documents players can open (or that show in their interface): prepared chases (scene flags), film kits
 * (actor, item and scene flags) and adventure outcomes (folder flags, now on the Storyteller-only Outcome journal).
 */
export async function migrateSecrets() {
  if (!game.users.activeGM?.isSelf) return 0;
  let n = 0;
  for (const s of game.scenes) {
    const prep = s.getFlag("mta20", "chasePrep");
    if (prep) { await gmSet(`chasePrep.${s.id}`, typeof prep === "string" ? JSON.parse(prep) : prep); await s.unsetFlag("mta20", "chasePrep"); n++; }
  }
  for (const d of [...game.actors, ...game.items, ...game.scenes]) {
    const kit = d.getFlag("mta20", "filmKit");
    if (kit) { await gmSet(`filmKit.${uuidKey(d)}`, kit); await d.unsetFlag("mta20", "filmKit"); n++; }
  }
  for (const f of game.folders.filter(x => x.type === "JournalEntry" && x.getFlag("mta20", "adventure")?.outcome)) {
    const A = await import("./apps/adventures.mjs");
    const o = f.getFlag("mta20", "adventure").outcome;
    await A.keepOutcome(f, o);
    await f.update({ "flags.mta20.adventure.-=outcome": null }); n++;
  }
  if (n) console.log(`mta20 | moved ${n} Storyteller secrets into the Storyteller-only notes`);
  return n;
}

/**
 * Files in the Data folder (film kits, handouts' pictures) can be opened by anyone with Foundry's "Browse files"
 * permission (Trusted players, by default): Foundry has no private folders. The players who could, by name.
 */
export const browsingPlayers = () => game.users.filter(u => !u.isGM && u.can("FILES_BROWSE")).map(u => u.name);
/** A warning for a window that writes such files, or "" when no player can browse files. */
export function browseWarning(what) {
  const who = browsingPlayers();
  if (!who.length) return "";
  return `<p class="mta-warn"><i class="fa-solid fa-triangle-exclamation"></i> ${foundry.utils.escapeHTML(what)} saved in the Data folder can be opened by players who may browse files (${who.map(n => foundry.utils.escapeHTML(n)).join(", ")}), even before you show them. To keep them secret, take away <i>Browse files</i> (Game Settings → Configure Permissions).</p>`;
}
/** Reference kits turn a picture into photoreal views: never of a real person. */
export const REAL_PHOTO_NOTE = "Reference kits send the portrait to the picture AI and make photoreal views of that face: use them for invented characters only, never a photo of a real person.";
