/**
 * The co-GM talks: narration, an NPC's lines, a note to the Storyteller, and a whisper to one player (never a guess
 * between two).
 */
import { esc, findActor } from "./common.mjs";
import { t } from "../../i18n.mjs";

/**
 * The player a whisper is for: a player's name, or their character's (full name, or first name or nickname), exactly;
 * failing that, a part of a name that fits only one player. Never a guess between two (the secret would reach the
 * wrong person).
 */
export function whisperTarget(player) {
  const q = String(player ?? "").trim().toLowerCase();
  if (!q) throw new Error("Whisper to whom?");
  const players = game.users.filter(u => !u.isGM);
  const chars = u => [u.character, ...game.actors.filter(a => a.hasPlayerOwner && a.testUserPermission(u, "OWNER"))].filter(Boolean);
  const names = a => [a.name, ...String(a.name).split(/\s+/), ...[...String(a.name).matchAll(/["“”']([^"“”']+)["“”']/g)].map(m => m[1])].map(n => n.toLowerCase().replace(/["“”]/g, "").trim()).filter(Boolean);
  const exact = [...new Set(players.filter(u => u.name.toLowerCase() === q || chars(u).some(a => names(a).includes(q))))];
  const found = exact.length ? exact : [...new Set(players.filter(u => u.name.toLowerCase().includes(q) || chars(u).some(a => a.name.toLowerCase().includes(q))))];
  if (found.length === 1) return found[0];
  if (!found.length) throw new Error(`No player called "${player}" (or playing that character).`);
  throw new Error(`"${player}" could be ${found.map(u => u.name).join(" or ")}: say which player (or their character's full name).`);
}

export const tools = {
  /** Narration in chat, for everyone (or the Storyteller only), optionally read aloud in the narrator's voice. */
  async narrate({ text, read_aloud = false, storyteller_only = false }) {
    const body = String(text ?? "").trim();
    if (!body) throw new Error("Nothing to narrate.");
    const m = await ChatMessage.implementation.create({
      speaker: { alias: t("MTA20.CoGM.Speaker.Narrator") },
      content: `<div class="mta-card mta-prose mta-cogm">${body.split(/\n{2,}/).map(p => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("")}</div>`,
      whisper: storyteller_only ? ChatMessage.implementation.getWhisperRecipients("GM").map(u => u.id) : [],
      flags: { mta20: { kind: "prose", cogm: true } }
    });
    // Read aloud when asked, or always when the Storyteller has "read new narrations aloud" on (level 3 turns it on).
    let auto = false; try { auto = !read_aloud && game.settings.get("mta20", "aiVoiceAuto") && (await import("../../ai/voice.mjs")).voiceReady(); } catch {}
    if (read_aloud || auto) {
      try { const { readAloud } = await import("../narrate-voice.mjs"); await readAloud(m, { everyone: !storyteller_only }); }
      catch (err) { return { posted: true, messageId: m.id, readAloud: false, note: `Posted, but not read aloud: ${err.message}` }; }
    }
    return { posted: true, messageId: m.id, readAloud: !!read_aloud };
  },

  /** An NPC speaks: its line in chat as that character, in its own voice if it has one (or always text). */
  async npc_say({ name, text, voice = true }) {
    const { actor, token } = findActor(name);
    if (actor.hasPlayerOwner) throw new Error(`${actor.name} is a player's character: players speak for themselves.`);
    const line = String(text ?? "").trim();
    if (!line) throw new Error("Nothing to say.");
    if (voice) {
      try { const { speakAs } = await import("../npc-voice.mjs"); await speakAs(actor, line, { token, table: true, chat: true }); return { said: true, voice: true }; }
      catch (err) { console.warn("mta20 | co-GM voice", err); }
    }
    await ChatMessage.implementation.create({ speaker: ChatMessage.implementation.getSpeaker({ actor, token }), content: `<p>${esc(line)}</p>`, flags: { mta20: { cogm: true } } });
    return { said: true, voice: false };
  },

  /** A private note to the Storyteller: advice, a ruling, a reminder. */
  async whisper_storyteller({ text }) {
    const body = String(text ?? "").trim();
    if (!body) throw new Error("Nothing to say.");
    await ChatMessage.implementation.create({
      speaker: { alias: t("MTA20.CoGM.Speaker.CoGM") },
      content: `<div class="mta-card mta-cogm-note">${body.split(/\n{2,}/).map(p => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("")}</div>`,
      whisper: ChatMessage.implementation.getWhisperRecipients("GM").map(u => u.id),
      flags: { mta20: { kind: "cogmNote", cogm: true } }
    });
    return { sent: true };
  },

  /** A private message to one player: what only their character perceives or knows. */
  async whisper_player({ player, text }) {
    const user = whisperTarget(player);
    const body = String(text ?? "").trim();
    if (!body) throw new Error("Nothing to say.");
    await ChatMessage.implementation.create({
      speaker: { alias: t("MTA20.Common.Storyteller") }, whisper: [user.id, ...ChatMessage.implementation.getWhisperRecipients("GM").map(u => u.id)],
      content: `<div class="mta-card mta-prose">${body.split(/\n{2,}/).map(p => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("")}</div>`,
      flags: { mta20: { kind: "prose", cogm: true } }
    });
    return { whispered: user.name };
  },
};

/** What each talking tool would do, checked, for its draft. */
export const checks = {
  narrate: ({ text }) => { if (!String(text ?? "").trim()) throw new Error("Nothing to narrate."); return t("MTA20.CoGM.Title.Narration"); },
  npc_say: ({ name, text }) => {
    const { actor } = findActor(name);
    if (actor.hasPlayerOwner) throw new Error(`${actor.name} is a player's character: players speak for themselves.`);
    if (!String(text ?? "").trim()) throw new Error("Nothing to say.");
    return t("MTA20.CoGM.Title.Says", { name: actor.name });
  },
  whisper_player: ({ player, text }) => { if (!String(text ?? "").trim()) throw new Error("Nothing to say."); return t("MTA20.CoGM.Title.Whisper", { player }); },
};
