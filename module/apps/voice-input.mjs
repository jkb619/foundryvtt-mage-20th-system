/**
 * Push-to-talk: a player holds a key (default `) or the microphone button by the chat box, speaks, and lets go. What
 * they said becomes a chat line from their character, which the co-GM reads like any other.
 *
 *  - The player's browser records (WebM/Opus). The Storyteller's browser transcribes it with its speech-to-text key
 *    (AI Assistant → Speech to text): players' browsers have no keys. A player's clip travels over Foundry's socket.
 *  - The words go into the player's chat box to check and send with Enter, or, with "Send speech at once", straight to
 *    chat as their character (selected token, else assigned character), marked as spoken.
 *  - Nothing is kept: the clip is only in memory while it's transcribed.
 */
import { transcribe, sttReady, startRecording, micProblem } from "../ai/stt.mjs";

const SOCKET = "system.mta20";
const MAX_SECONDS = 30, MIN_SECONDS = 0.4;
const S = k => { try { return game.settings.get("mta20", k); } catch { return null; } };
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));

let rec = null, starting = null;
const pending = new Map();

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
  if (!game.users.activeGM) return ui.notifications.warn("Talking needs the Storyteller online: their browser turns speech into text.");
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

/** A clip to words: here if this is the Storyteller's browser, else on theirs. */
export async function clipToText(blob, seconds) {
  const gm = game.users.activeGM;
  if (gm?.isSelf || (game.user.isGM && sttReady())) {
    if (!sttReady()) throw new Error("No speech-to-text provider is set up (AI Assistant → Speech to text).");
    return transcribe(blob, { seconds });
  }
  if (!gm) throw new Error("the Storyteller isn't online.");
  const id = foundry.utils.randomID();
  const data = await toBase64(blob);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error("the Storyteller's browser didn't answer.")); }, 30000);
    pending.set(id, { resolve: t => { clearTimeout(timer); resolve(t); }, reject: e => { clearTimeout(timer); reject(e); } });
    game.socket.emit(SOCKET, { action: "stt-request", id, from: game.user.id, type: blob.type || "audio/webm", seconds, data });
  });
}

/** The Storyteller's browser: transcribe a player's clip and send the words back. */
export async function answerRequest(msg) {
  let reply;
  try {
    if (!S("sttEnabled")) throw new Error("the Storyteller has push-to-talk turned off.");
    if (!sttReady()) throw new Error("the Storyteller hasn't set up speech to text (AI Assistant → Speech to text).");
    if (typeof msg.data !== "string" || msg.data.length > 4_000_000) throw new Error("that recording is too long.");
    const text = await transcribe(fromBase64(msg.data, String(msg.type || "audio/webm")), { seconds: Math.min(MAX_SECONDS, Number(msg.seconds) || 0) || null });
    reply = { action: "stt-result", id: msg.id, to: msg.from, text };
  } catch (err) { reply = { action: "stt-result", id: msg.id, to: msg.from, error: err.message }; }
  game.socket.emit(SOCKET, reply);
  return reply;
}

/* ---------------- the words: into the chat box, or to chat ---------------- */

/** Who's speaking: the selected token's actor, else the player's character. */
function speaker() {
  const tok = canvas?.tokens?.controlled?.find(t => t.actor?.isOwner);
  return ChatMessage.implementation.getSpeaker(tok ? { token: tok.document, actor: tok.actor } : { actor: game.user.character ?? undefined });
}

export async function deliver(text) {
  text = String(text ?? "").trim();
  if (!text) return ui.notifications.info("Nothing was heard. Hold the key while you speak.");
  if (S("sttSendNow")) {
    return ChatMessage.implementation.create({ speaker: speaker(), content: `<p>${esc(text)}</p>`,
      flavor: `<i class="fa-solid fa-microphone" data-tooltip="Spoken"></i>`, flags: { mta20: { spoken: true } } });
  }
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

/** A recorded clip, end to end. */
export async function handleClip(blob, seconds) {
  const text = await clipToText(blob, seconds);
  return deliver(text);
}

/* ---------------- the chat box button ---------------- */

function addButton(root = document) {
  const controls = root?.querySelector?.("#chat-controls") ?? document.querySelector("#chat-controls");
  if (!controls || controls.querySelector(".mta-ptt-btn") || !S("sttEnabled")) return;
  const b = document.createElement("button");
  b.type = "button"; b.className = "ui-control icon fa-solid fa-microphone mta-ptt-btn";
  const key = game.keybindings.get("mta20", "pushToTalk")?.[0]?.key ?? "";
  b.dataset.tooltip = `Hold to talk${key ? ` (or hold ${key.replace(/^Key/, "").replace("Backquote", "`")})` : ""}: what you say goes into chat as your character`;
  b.setAttribute("aria-label", "Hold to talk");
  b.addEventListener("pointerdown", ev => { ev.preventDefault(); b.setPointerCapture?.(ev.pointerId); pttStart(); });
  const up = () => { if (rec || starting) pttStop(); };
  b.addEventListener("pointerup", up);
  b.addEventListener("pointercancel", up);
  controls.prepend(b);
}

export function registerVoiceInput() {
  game.settings.register("mta20", "sttEnabled", {
    name: "Push-to-talk", hint: "Players (and you) can hold a key or the microphone button by the chat box and speak instead of typing. Your browser turns the speech into text, with the speech-to-text provider in AI Assistant.",
    scope: "world", config: true, type: Boolean, default: true, onChange: () => ui.chat?.render?.()
  });
  game.settings.register("mta20", "sttSendNow", {
    name: "Push-to-talk: send at once", hint: "Off: what you said goes into your chat box to check, then Enter sends it. On: it goes straight to chat as your character.",
    scope: "client", config: true, type: Boolean, default: false
  });
  game.keybindings.register("mta20", "pushToTalk", {
    name: "Push-to-talk (hold)", hint: "Hold while you speak; let go to turn it into a chat line as your character.",
    editable: [{ key: "Backquote" }], repeat: false, precedence: CONST.KEYBINDING_PRECEDENCE.NORMAL,
    onDown: () => { if (!S("sttEnabled")) return false; pttStart(); return true; },
    onUp: () => { if (rec || starting) { pttStop(); return true; } return false; }
  });
  Hooks.on("renderChatLog", (app, html) => addButton(html?.nodeType === 1 ? html : html?.[0]));
  Hooks.on("renderChatInput", (app, parts) => addButton(Object.values(parts ?? {}).find(el => el?.id === "chat-controls")?.parentElement));
  Hooks.once("ready", () => {
    addButton();
    game.socket.on(SOCKET, async msg => {
      if (msg?.action === "stt-request" && game.users.activeGM?.isSelf) {
        if (game.users.get(msg.from)) await answerRequest(msg);
        return;
      }
      if (msg?.action === "stt-result" && msg.to === game.user.id) {
        const p = pending.get(msg.id); if (!p) return;
        pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error)); else p.resolve(msg.text ?? "");
      }
    });
  });
}
