/**
 * What the co-GM's tools share: tidying text for the AI, finding a character or token by name, map cells (F4), the
 * check that keeps the co-GM's hands off player characters, and the stored drafts waiting for the Storyteller.
 */

import { t } from "../../i18n.mjs";
import { abortedThisRound } from "../../dice/turn.mjs";

export const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
export const S = (k, d) => { try { return game.settings.get("mta20", k); } catch { return d; } };
export const strip = html => String(html ?? "").replace(/@\w+\[[^\]]*\]\{([^}]*)\}/g, "$1").replace(/@\w+\[([^\]]*)\]/g, "$1").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|h\d|tr)>/gi, "\n").replace(/<[^>]+>/g, " ")
  .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
export const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
/** "+2 dice", "−1 die" for the Storyteller's eyes (draft titles, chat cards). */
export const diceWord = n => t(Math.abs(n) === 1 ? "MTA20.CoGM.Dice.One" : "MTA20.CoGM.Dice.Other", { sign: n > 0 ? "+" : "−", n: Math.abs(n) });

/* -------------------------------------------- */
/*  Finding things                              */
/* -------------------------------------------- */

export function findActor(name) {
  const q = String(name ?? "").trim().toLowerCase();
  if (!q) throw new Error("Give a character's name.");
  const tok = canvas.scene?.tokens.find(t => t.name.toLowerCase() === q);
  if (tok?.actor) return { actor: tok.actor, token: tok };
  const exact = game.actors.find(a => a.name.toLowerCase() === q);
  if (exact) return { actor: exact, token: canvas.scene?.tokens.find(t => t.actor?.id === exact.id) ?? null };
  const part = canvas.scene?.tokens.find(t => t.name.toLowerCase().includes(q)) ?? null;
  if (part?.actor) return { actor: part.actor, token: part };
  const a = game.actors.find(x => x.name.toLowerCase().includes(q));
  if (a) return { actor: a, token: canvas.scene?.tokens.find(t => t.actor?.id === a.id) ?? null };
  throw new Error(`No character or token called "${name}".`);
}

export function cell(t) {
  const sc = t.parent ?? canvas.scene;
  const g = sc?.grid?.size || 100;
  const { sceneX = 0, sceneY = 0 } = sc?.dimensions ?? {};
  const col = Math.floor((t.x - sceneX + (t.width * g) / 2) / g), row = Math.floor((t.y - sceneY + (t.height * g) / 2) / g);
  const letters = n => { let s = ""; n++; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };
  return `${letters(col)}${row + 1}`;
}

/** "F4" → the column and row (0-based), or null. */
export function parseCell(text) {
  const m = /^\s*([A-Za-z]{1,2})\s*(\d{1,3})\s*$/.exec(String(text ?? ""));
  if (!m) return null;
  const col = [...m[1].toUpperCase()].reduce((n, ch) => n * 26 + (ch.charCodeAt(0) - 64), 0) - 1;
  return { col, row: Number(m[2]) - 1 };
}

export function findToken(name) {
  const q = String(name ?? "").trim().toLowerCase();
  const sc = canvas.scene;
  if (!sc) throw new Error("No scene is open.");
  const t = sc.tokens.find(x => x.name.toLowerCase() === q) ?? sc.tokens.find(x => x.name.toLowerCase().includes(q));
  if (!t) throw new Error(`No token called "${name}" on this scene.`);
  return t;
}

export const npcOnly = (token, what) => { if (token.actor?.hasPlayerOwner) throw new Error(`${token.name} is a player's character: ${what} is the player's to do.`); };

/* -------------------------------------------- */
/*  Drafts: the Storyteller approves first      */
/* -------------------------------------------- */

let drafts = null;
export function draftList() {
  drafts ??= foundry.utils.deepClone(game.user.getFlag("mta20", "cogmDrafts") ?? []);
  return drafts;
}
const saveDrafts = () => game.user.setFlag("mta20", "cogmDrafts", draftList().filter(d => d.status === "pending").slice(-50)).catch(err => console.warn("mta20 | co-GM drafts", err));
export const draftsChanged = d => { saveDrafts(); Hooks.callAll("mta20CogmDrafts", d); };

/** A stunned combatant can do little but stagger until the end of the round after the stun (M20 p. 416): no attacks, casting, items or defences. */
export const notStunned = (token, what) => {
  if (token.actor?.statuses?.has("stun") || token.hasStatusEffect?.("stun"))
    throw new Error(`${token.name} is stunned: no ${what} until the stun wears off at the end of the round after it struck (M20 p. 416). On their turn, narrate them staggering and pass the turn.`);
};

/** An NPC that aborted to a defence this round has given up its action (M20 p. 411): no attack, casting or item until next round. */
export const notAborted = (token, what) => {
  if (abortedThisRound(token.actor)) throw new Error(`${token.name} gave up this round's action to defend (M20 p. 411): no ${what} until next round. On their turn, narrate it and pass the turn.`);
};
