/**
 * The AI Game Master playing unattended: level 3 with Drafts first off (what Start game sets). Nobody is assumed to be
 * watching the Storyteller's browser then, so nothing in play may wait on it: no dialog, no window to click, no approval.
 * Each choice goes to the players in chat, or the system takes the default and tells the Storyteller in a whisper.
 * Kept free of other imports (besides the tiers) so the clock, the AI providers and the dice can ask it without a cycle.
 */
import { tierAllows } from "../tiers.mjs";

const S = (k, d) => { try { return game.settings.get("mta20", k); } catch { return d; } };

/** True on the Storyteller's browser while the AI Game Master runs the game on its own. */
export function aiGmUnattended() {
  if (!game.user?.isGM) return false;
  const level = Math.min(3, Math.max(1, Number(S("cogmLevel", 1)) || 1));
  return level >= 3 && !S("cogmDrafts", true) && tierAllows("cogm");
}

/** A whisper to the Storyteller(s): what the system decided for them, for later. */
export async function tellStoryteller(html, kind = "unattendedNote") {
  const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
  return ChatMessage.implementation.create({
    speaker: { alias: game.i18n.localize("MTA20.AiSession.Speaker") }, whisper: game.users.filter(u => u.isGM).map(u => u.id),
    content: `<div class="mta20 mta-card mta-ai-session-card"><p><i class="fa-solid fa-robot"></i> ${typeof html === "string" ? html : esc(html?.text)}</p></div>`,
    flags: { mta20: { kind } }
  });
}
