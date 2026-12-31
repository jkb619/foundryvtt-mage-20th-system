/**
 * Which characters are an adventure's pregenerated player characters (no Foundry needed). In order:
 *  1. The flag flags.mta20.pregen = true: authoritative (the system's own adventures set it). When any actor in the set has
 *     it, only flagged actors count.
 *  2. Without a flag: actors in a folder whose name says so (pregen, pregenerated, player characters, PCs);
 *  3. failing that, a guess: character types (mage, sorcerer) whose token is linked and friendly.
 * The Storyteller always confirms the list (apps/pregens.mjs) before anything is imported or assigned, so a wrong guess
 * can't hand a player an NPC.
 *
 * Input: plain records { id, name, type, pregen (the flag), folders: [names from the actor's folder up], linked, disposition }.
 */
export const PREGEN_TYPES = ["mage", "sorcerer"];
export const FOLDER_WORDS = /\b(pre-?gen(?:erated|s)?|player[- ]characters?|pcs?)\b/i;
export const FRIENDLY = 1;

/** Returns { ids, by: "flag" | "folder" | "guess" | null }. */
export function findPregens(actors = []) {
  const flagged = actors.filter(a => a.pregen === true);
  if (flagged.length) return { ids: flagged.map(a => a.id), by: "flag" };
  const inFolder = actors.filter(a => (a.folders ?? []).some(f => FOLDER_WORDS.test(String(f))));
  if (inFolder.length) return { ids: inFolder.map(a => a.id), by: "folder" };
  const guess = actors.filter(a => PREGEN_TYPES.includes(a.type) && a.linked && a.disposition === FRIENDLY);
  return guess.length ? { ids: guess.map(a => a.id), by: "guess" } : { ids: [], by: null };
}

/** An actor (or index entry) as a plain record; folderNames: the names from its folder up to the top. */
export function pregenRecord(a, folderNames = []) {
  return { id: a._id ?? a.id, name: a.name, type: a.type, pregen: a.flags?.mta20?.pregen === true || a.getFlag?.("mta20", "pregen") === true,
    folders: folderNames, linked: !!(a.prototypeToken?.actorLink), disposition: Number(a.prototypeToken?.disposition ?? 0) };
}
