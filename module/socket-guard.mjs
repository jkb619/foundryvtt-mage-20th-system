/**
 * Checks for messages on the system socket. Foundry's server fills in the sender's user id (the listener's second
 * argument), so it can be trusted where the message's own fields can't.
 *  - fromGM(senderId): the sender is a Storyteller (GM or Assistant GM). Table-wide playback (cues, narration, the
 *    mood picture, a narration video) is the Storyteller's, so other clients only act on it from one.
 *  - localSrc(src): a file in Foundry's Data folder (worlds/…, systems/…, modules/…, mta20-…), never another site, a
 *    data: or blob: URL, or script.
 */
export const fromGM = senderId => !!game.users.get(senderId)?.isGM;

export function localSrc(src) {
  const s = String(src ?? "").trim();
  if (!s || s.length > 1024 || s.startsWith("//") || s.includes("..")) return false;
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return false;
  return !/[\u0000-\u001f"<>\\`]/.test(s);
}
