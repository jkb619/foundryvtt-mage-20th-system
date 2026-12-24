/**
 * Push-to-talk: a player holds a key (default \) or the microphone button by the chat box, speaks, and lets go. What
 * they said becomes a chat line from their character, which the co-GM reads like any other.
 *
 * It only records for the text: it never mutes or unmutes anyone. Voice chat (Foundry's own, Discord…) carries on, and
 * the default key isn't ` because that is Foundry's own voice-chat push-to-talk key.
 *
 *  - The player's browser records (WebM/Opus). The Storyteller's browser transcribes it with its speech-to-text key
 *    (AI Assistant → Speech to text): players' browsers have no keys. A player's clip goes to the Storyteller's browser
 *    alone, as a Foundry user query (point to point, the sender checked by Foundry's server), and only the words come
 *    back to that player. Each player has a limit (clips a minute, one at a time) so nobody can run up the Storyteller's
 *    speech-to-text bill.
 *  - The words go into the player's chat box to check and send with Enter, or, with "Send speech at once", straight to
 *    chat as their character (selected token, else assigned character), marked as spoken.
 *  - Nothing is kept: the clip is only in memory while it's transcribed.
 */
import { transcribe, sttReady, startRecording, micProblem } from "../ai/stt.mjs";
import { voiceprint, recognise, learn, learning, linePrints } from "./voice-learn.mjs";

const MAX_SECONDS = 30, MIN_SECONDS = 0.4;
const S = k => { try { return game.settings.get("mta20", k); } catch { return null; } };
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));

let rec = null, starting = null;
/** Clips per player per minute, and how many at once, that the Storyteller's browser will transcribe. */
export const STT_LIMIT = { perMinute: 8, atOnce: 1 };
const sttLoad = new Map();   // userId -> { times: [ms], busy }

/* ---------------- recording ---------------- */

function indicator(on, text = "Listening… let go to send") {
  let el = document.getElementById("mta-ptt-indicator");
  if (!on) { el?.remove(); document.querySelectorAll(".mta-ptt-btn").forEach(b => b.classList.remove("active")); return; }
  if (!el) { el = document.createElement("div"); el.id = "mta-ptt-indicator"; document.body.append(el); }
  el.innerHTML = `<i class="fa-solid fa-microphone"></i> ${esc(text)}`;
  document.querySelectorAll(".mta-ptt-btn").forEach(b => b.classList.add("active"));
}

/** Start listening (key or button down). */
export async function pttStart() {
  if (rec || starting) return;
  if (!game.users.activeGM) return ui.notifications.warn("Speech to chat needs the Storyteller online: their browser turns speech into text.");
  const problem = micProblem(); if (problem) return ui.notifications.warn(problem);
  starting = startRecording({ maxSeconds: MAX_SECONDS }).then(r => { rec = r; indicator(true); }, err => {
    ui.notifications.warn(err.name === "NotAllowedError" ? "The browser was refused the microphone: allow it for this site." : `The microphone didn't start: ${err.message}`);
  }).finally(() => { starting = null; });
  await starting;
}

/** Stop listening and send what was said (key or button up). */
export async function pttStop() {
  // Let go before the microphone was ready: wait for it, then stop at once.
  if (starting) await starting.catch(() => {});
  if (!rec) return;
  const r = rec; rec = null;
  indicator(true, "Turning that into words…");
  try {
    const { blob, seconds } = await r.stop();
    if (seconds < MIN_SECONDS || !blob.size) return indicator(false);
    await handleClip(blob, seconds);
  } catch (err) { ui.notifications.warn(`Speech to text: ${err.message}`); }
  finally { indicator(false); }
}

/* ---------------- transcribing (the Storyteller's browser) ---------------- */

const toBase64 = blob => new Promise(res => { const f = new FileReader(); f.onload = () => res(String(f.result).split(",")[1] ?? ""); f.readAsDataURL(blob); });
const fromBase64 = (b64, type) => new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], { type });

/** The player characters' names and nicknames: the speech to text listens for them (invented names are easily misheard). */
export function nameHints() {
  return [...new Set(game.actors.filter(a => a.hasPlayerOwner).flatMap(a => namesOf(a.name)).filter(n => !/["“”]/.test(n)))];
}

/** A clip to words: here if this is the Storyteller's browser, else on theirs. */
export async function clipToText(blob, seconds) {
  const gm = game.users.activeGM;
  if (gm?.isSelf || (game.user.isGM && sttReady())) {
    if (!sttReady()) throw new Error("No speech-to-text provider is set up (AI Assistant → Speech to text).");
    return transcribe(blob, { seconds, hints: nameHints() });
  }
  if (!gm) throw new Error("the Storyteller isn't online.");
  if (!game.user.hasPermission("QUERY_USER")) throw new Error("your role can't send recordings to the Storyteller (Foundry's \"Query other users\" permission).");
  const data = await toBase64(blob);
  let r;
  try { r = await gm.query("mta20.stt", { type: blob.type || "audio/webm", seconds, data }, { timeout: 30000 }); }
  catch (err) { throw new Error(/timed? ?out/i.test(err.message) ? "the Storyteller's browser didn't answer." : err.message); }
  if (r?.error) throw new Error(r.error);
  return r?.text ?? "";
}

/**
 * The Storyteller's browser: transcribe a player's clip and return the words (to that player only). `user` is the
 * sender as Foundry's server reports it: it must be an active user, within the limit (STT_LIMIT).
 */
export async function answerRequest(msg, { user = null } = {}) {
  let reply;
  const from = user?.id ?? null;
  const load = from ? (sttLoad.get(from) ?? sttLoad.set(from, { times: [], busy: 0 }).get(from)) : null;
  let counted = false;
  try {
    if (!user || !user.active) throw new Error("that recording didn't come from a connected player.");
    if (!S("sttEnabled")) throw new Error("the Storyteller has speech to chat turned off.");
    const now = Date.now(); load.times = load.times.filter(t => now - t < 60000);
    if (load.busy >= STT_LIMIT.atOnce) throw new Error("one recording at a time, please: the last one is still being turned into text.");
    if (load.times.length >= STT_LIMIT.perMinute) throw new Error(`that's ${STT_LIMIT.perMinute} recordings in a minute; wait a moment.`);
    load.times.push(now); load.busy++; counted = true;
    if (!sttReady()) throw new Error("the Storyteller hasn't set up speech to text (AI Assistant → Speech to text).");
    if (typeof msg.data !== "string" || msg.data.length > 4_000_000) throw new Error("that recording is too long.");
    const text = await transcribe(fromBase64(msg.data, String(msg.type || "audio/webm")), { seconds: Math.min(MAX_SECONDS, Number(msg.seconds) || 0) || null, hints: nameHints() });
    reply = { text };
  } catch (err) { reply = { error: err.message }; }
  finally { if (counted) load.busy--; }
  return reply;
}

/* ---------------- the words: into the chat box, or to chat ---------------- */

/**
 * Who's speaking. "I" means the person whose microphone it was: their selected token, else their character. At one shared
 * computer that isn't enough, so a line can start with who it is: "Pip: I attack the alligator" or "Pip attacks the
 * alligator". A character's full or first name (player characters, and the tokens on this scene) at the start makes it
 * theirs; "Pip:" (or "Pip,") is taken off, "Pip attacks…" is kept as said. Only player characters' names count.
 */
const norm = s => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim();
/** Titles skipped when finding a first name ("Dr. Philippa Quillfeather" → Philippa). */
const TITLES = new Set(["dr", "doctor", "mr", "mrs", "ms", "miss", "mx", "sir", "dame", "lord", "lady", "father", "mother", "sister", "brother", "agent", "professor", "prof", "rev", "reverend", "captain", "capt", "detective", "det", "officer", "the"]);
/** What a character can be called: the full name, a nickname in quotes ("Pip"), and the first name after any title. */
export function namesOf(name) {
  const out = [String(name ?? "")];
  for (const m of String(name ?? "").matchAll(/["“”']([^"“”']{2,})["“”']/g)) out.push(m[1]);
  const plain = String(name ?? "").replace(/["“”][^"“”]*["“”]/g, " ");
  const first = plain.split(/\s+/).map(w => w.replace(/[^\p{L}'-]/gu, "")).find(w => w && !TITLES.has(w.toLowerCase()));
  if (first) out.push(first);
  return out;
}
function nameCandidates() {
  const out = [];
  // Player characters only: an NPC token called "Guard" mustn't take "Guard the door". Names of 3+ letters.
  const add = (label, who) => { const n = norm(label); if (n.length >= 3 && !out.some(o => o.n === n)) out.push({ n, who }); };
  for (const t of canvas?.scene?.tokens ?? []) if (t.actor?.hasPlayerOwner) for (const n of [...namesOf(t.name), ...namesOf(t.actor.name)]) add(n, { token: t, actor: t.actor });
  for (const a of game.actors ?? []) if (a.hasPlayerOwner) {
    const tok = canvas?.scene?.tokens.find(t => t.actorId === a.id);
    const who = tok ? { token: tok, actor: tok.actor } : { actor: a };
    for (const n of namesOf(a.name)) add(n, who);
  }
  return out.sort((x, y) => y.n.length - x.n.length);   // "Pip Hollis" before "Pip"
}
/** How a name sounds (Soundex): "Sarah" and "Sera" are the same, as speech to text often hears them. */
export function soundsLike(w) {
  const t = String(w ?? "").toUpperCase().replace(/[^A-Z]/g, ""); if (!t) return "";
  const code = c => ({ B: 1, F: 1, P: 1, V: 1, C: 2, G: 2, J: 2, K: 2, Q: 2, S: 2, X: 2, Z: 2, D: 3, T: 3, L: 4, M: 5, N: 5, R: 6 })[c] ?? 0;
  let out = t[0], last = code(t[0]);
  for (const c of t.slice(1)) { const d = code(c); if (d && d !== last) out += d; if (!"HW".includes(c)) last = d; if (out.length === 4) break; }
  return out.padEnd(4, "0");
}
/** The character a line names at its start, and the line without a "Name:" in front. */
export function detectSpeaker(text) {
  const raw = String(text ?? "").trim();
  const words = raw.split(/\s+/);
  const exact = detectExact(raw, words);
  if (exact) return exact;
  // Misheard: "Sarah, I read the wards" for Sera. Only a one-word name said as an address ("Name," or "Name:"), and
  // it must sound the same and start with the same letter, so ordinary sentences aren't taken for names.
  const m = raw.match(/^([\p{L}'-]+)\s*[:,;]\s*(.+)$/u);
  if (m) {
    const c = nameCandidates().find(c => !c.n.includes(" ") && c.n[0] === m[1][0].toLowerCase() && soundsLike(c.n) === soundsLike(m[1]));
    if (c) return { ...c.who, text: m[2].replace(/^./, ch => ch.toUpperCase()), named: true };
  }
  return null;
}
function detectExact(raw, words) {
  for (const c of nameCandidates()) {
    const k = c.n.split(" ").length;
    if (words.length < k || norm(words.slice(0, k).join(" ")) !== c.n) continue;
    const head = words.slice(0, k).join(" "), rest = raw.slice(raw.indexOf(head) + head.length);
    // "Pip: I attack" / "Pip, I attack" / "Pip says, …" → the words after; "Pip attacks…" → as said.
    const addressed = /[:,;]$/.test(head) || /^\s*[:,;\-–—]/.test(rest) || /^\s*says\b/i.test(rest);
    const after = rest.replace(/^\s*(says\b)?\s*[:,;\-–—]?\s*/i, "").trim();
    return { ...c.who, text: addressed && after ? after.replace(/^./, ch => ch.toUpperCase()) : raw, named: true };
  }
  return null;
}
/**
 * The chat speaker, text and flags for a spoken line. A known speaker (named, or a selected token / own character)
 * teaches the voice; an unknown one is looked up by voice when voice learning is on.
 */
export function spokenLine(text, print = null) {
  const named = detectSpeaker(text);
  // Learn only from a name said or a token selected: an account's own character could be anyone at a shared computer.
  const sel = canvas?.tokens?.controlled?.find(t => t.actor?.isOwner);
  let who = named ?? (sel ? { token: sel.document, actor: sel.actor } : null), voice = null;
  if (who && print) learn(who.actor, print);
  else if (!who && print) {
    const g = recognise(print);
    if (g) {
      voice = { name: g.name, score: Math.round(100 * g.score), sure: g.sure };
      if (g.sure) { const tok = canvas?.scene?.tokens.find(t => t.actorId === g.actor.id); who = tok ? { token: tok, actor: tok.actor } : { actor: g.actor }; }
    }
  }
  if (!who && game.user.character) who = { actor: game.user.character };
  const speaker = who ? ChatMessage.implementation.getSpeaker({ token: who.token, actor: who.actor }) : ChatMessage.implementation.getSpeaker();
  const flags = { spoken: true, ...(who ? {} : { unnamed: true }), ...(voice ? { voice } : {}) };
  const mic = voice?.sure ? `<i class="fa-solid fa-microphone" data-tooltip="Spoken"></i> <i class="fa-solid fa-wave-square" data-tooltip="Recognised by voice (${voice.score}%). Wrong? Right-click → Spoken by…"></i>`
    : voice ? `<i class="fa-solid fa-microphone" data-tooltip="Spoken"></i> <span class="mta-voice-guess" data-tooltip="By voice, ${voice.score}% like ${esc(voice.name)}: not sure enough to say. Right-click → Spoken by…">${esc(voice.name)}?</span>`
    : `<i class="fa-solid fa-microphone" data-tooltip="Spoken"></i>`;
  return { speaker, text: named?.text ?? String(text ?? "").trim(), named: !!named, anonymous: !who, flags, flavor: mic, print };
}
const SAY_WHO = "Say who's speaking first at a shared computer, e.g. \"Pip: I attack the alligator\" or \"Pip attacks the alligator\".";
const startsWithI = t => /^(i|i'm|im|me|my)\b/i.test(t);

/** Transcripts put in this browser's chat box, so the line sent from it is known as spoken. */
const recent = [];
/** Voiceprints waiting for their message's id (lines sent from the chat box). */
const byKey = new Map();

export async function deliver(text, { print = null } = {}) {
  text = String(text ?? "").trim();
  if (!text) return ui.notifications.info("Nothing was heard. Hold the key (or the microphone button) while you speak.");
  if (S("sttSendNow")) {
    const line = spokenLine(text, print);
    if (line.anonymous && startsWithI(line.text)) ui.notifications.info(SAY_WHO);
    const m = await ChatMessage.implementation.create({ speaker: line.speaker, content: `<p>${esc(line.text)}</p>`, flavor: line.flavor, flags: { mta20: line.flags } });
    if (m && print) linePrints.set(m.id, print);
    return m;
  }
  recent.push({ text: norm(text), at: Date.now(), print });
  if (recent.length > 10) recent.shift();
  const box = document.querySelector("#chat-message");
  if (!box) return ui.notifications.info(`Heard: ${text}`);
  const before = String(box.value ?? "").replace(/<[^>]+>/g, "").trim();
  // The chat box is a live editor: type into it (as the keyboard would) at the end of what's there.
  const pm = box.querySelector(".ProseMirror[contenteditable=true]");
  if (pm) {
    pm.focus();
    const sel = window.getSelection(), range = document.createRange();
    range.selectNodeContents(pm); range.collapse(false); sel.removeAllRanges(); sel.addRange(range);
    if (document.execCommand("insertText", false, before ? ` ${text}` : text)) return null;
  }
  box.value = `<p>${esc(before ? `${before} ${text}` : text)}</p>`;
  box.focus?.();
  return null;
}

/**
 * A line sent from the chat box that holds a transcript (checked, maybe edited): mark it spoken and give it to the
 * character it names (or whose voice it is), as "send at once" would.
 */
function onPreCreate(message, data, options, userId) {
  if (userId !== game.user.id || !recent.length || message.getFlag("mta20", "spoken") || message.isRoll || message.whisper?.length) return;
  const plain = String(message.content ?? "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").trim();
  if (!plain || plain.startsWith("/")) return;
  const n = norm(plain), cutoff = Date.now() - 10 * 60 * 1000;
  const hit = recent.findIndex(r => r.at > cutoff && r.text && (n.includes(r.text.slice(0, 24)) || r.text.includes(n.slice(0, 24))));
  if (hit < 0) return;
  const [{ print }] = recent.splice(hit, 1);
  const line = spokenLine(plain, print);
  const key = print ? foundry.utils.randomID() : null;
  if (key) byKey.set(key, print);
  const update = { flavor: line.flavor, flags: { mta20: { ...line.flags, ...(key ? { lineKey: key } : {}) } } };
  // Named (or recognised by voice): that character, without the "Name:". Otherwise, a line with no character as its
  // speaker (chat's out-of-character mode, say) is still the selected token's, as "send at once" would make it.
  if (!line.anonymous && (line.named || line.flags.voice?.sure)) Object.assign(update, { speaker: line.speaker, content: `<p>${esc(line.text)}</p>` });
  else if (!line.anonymous && !message.speaker?.actor) update.speaker = line.speaker;
  if (line.anonymous && startsWithI(line.text)) ui.notifications.info(SAY_WHO);
  message.updateSource(update);
}
function onCreate(message) {
  const key = message.getFlag("mta20", "lineKey");
  if (key && byKey.has(key)) { linePrints.set(message.id, byKey.get(key)); byKey.delete(key); }
}

/** A recorded clip, end to end: the words, and (with voice learning on) the voiceprint, made side by side. */
export async function handleClip(blob, seconds) {
  const [text, print] = await Promise.all([clipToText(blob, seconds), learning() ? voiceprint(blob, seconds) : null]);
  return deliver(text, { print });
}

/* ---------------- the chat box button ---------------- */

function addButton(root = document) {
  const controls = root?.querySelector?.("#chat-controls") ?? document.querySelector("#chat-controls");
  if (!controls || controls.querySelector(".mta-ptt-btn") || !S("sttEnabled")) return;
  const b = document.createElement("button");
  b.type = "button"; b.className = "ui-control icon fa-solid fa-microphone mta-ptt-btn";
  const key = game.keybindings.get("mta20", "pushToTalk")?.[0]?.key ?? "";
  b.dataset.tooltip = `Hold to speak into chat${key ? ` (or hold ${key.replace(/^Key/, "").replace("Backquote", "`").replace("Backslash", "\\")})` : ""}: what you say goes into chat as your character (voice chat isn't affected)`;
  b.setAttribute("aria-label", "Hold to speak into chat");
  b.addEventListener("pointerdown", ev => { ev.preventDefault(); b.setPointerCapture?.(ev.pointerId); pttStart(); });
  const up = () => { if (rec || starting) pttStop(); };
  b.addEventListener("pointerup", up);
  b.addEventListener("pointercancel", up);
  controls.prepend(b);
}

export function registerVoiceInput() {
  // A player's clip, sent to the Storyteller's browser alone (see clipToText); only the active Storyteller answers.
  CONFIG.queries["mta20.stt"] = async (data, { user } = {}) => {
    if (!game.users.activeGM?.isSelf) return { error: "this isn't the Storyteller's browser." };
    return answerRequest(data ?? {}, { user });
  };
  game.settings.register("mta20", "sttEnabled", {
    name: "Speech to chat", hint: "Players (and you) can hold a key (\\ by default) or the microphone button by the chat box and speak instead of typing. Your browser turns the speech into text, with the speech-to-text provider in AI Assistant (on your key: each player can send up to 8 recordings a minute). A player's recording goes only to your browser and isn't kept. It never mutes anyone: voice chat carries on. Off until you turn it on.",
    scope: "world", config: true, type: Boolean, default: false, onChange: () => ui.chat?.render?.()
  });
  game.settings.register("mta20", "sttSendNow", {
    name: "Speech to chat: send at once", hint: "Off: what you said goes into your chat box to check, then Enter sends it. On: it goes straight to chat as your character.",
    scope: "client", config: true, type: Boolean, default: false
  });
  game.keybindings.register("mta20", "pushToTalk", {
    name: "Speech to chat (hold)", hint: "Hold while you speak; let go to turn it into a chat line as your character. It doesn't mute or unmute you: voice chat carries on. (Foundry's own voice-chat push-to-talk is a separate key.)",
    editable: [{ key: "Backslash" }], repeat: false, precedence: CONST.KEYBINDING_PRECEDENCE.NORMAL,
    onDown: () => { if (!S("sttEnabled")) return false; pttStart(); return true; },
    onUp: () => { if (rec || starting) { pttStop(); return true; } return false; }
  });
  Hooks.on("preCreateChatMessage", onPreCreate);
  Hooks.on("createChatMessage", onCreate);
  Hooks.on("renderChatLog", (app, html) => addButton(html?.nodeType === 1 ? html : html?.[0]));
  Hooks.on("renderChatInput", (app, parts) => addButton(Object.values(parts ?? {}).find(el => el?.id === "chat-controls")?.parentElement));
  Hooks.once("ready", () => {
    addButton();
  });
}
