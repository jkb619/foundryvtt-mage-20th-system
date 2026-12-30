/**
 * "Read aloud" on narration cards: the passage is spoken in the narrator voice (AI Assistant → Voice).
 *  - The Storyteller gets two buttons: one plays it on their own computer only (to check it first, or for a card
 *    whispered to them), the other plays it for the whole table (everyone connected), whispered card or not.
 *  - Automatic reading plays for everyone who can see the card (a whispered narration only for the Storyteller).
 *  - While a passage plays, its card shows Pause/Resume and Stop. The Storyteller's buttons act for everyone it was
 *    played for; a player's act on their own computer only.
 *  - The audio is made once, saved in Data/mta20-audio and recorded on the card (flags.mta20.audio), so playing it
 *    again costs nothing. Players get a play button once a card has audio.
 *  - "Read new narrations aloud automatically" (Storyteller) reads each narration as soon as it is written.
 */
import { voiceReady, speak } from "../ai/voice.mjs";
import { fromGM, localSrc } from "../socket-guard.mjs";
import { storeImage } from "../ai/images.mjs";
import { t } from "../i18n.mjs";

const DIR = "mta20-audio";
const SOCKET = "system.mta20";
const busy = new Set();
/** Narrations playing in this browser: message id → { sound, paused, everyone }. */
const now = new Map();
const plain = html => { const d = document.createElement("div"); d.innerHTML = html ?? ""; return d.textContent.replace(/\s+/g, " ").trim(); };
/** The words to speak: a card's .mta-speak part when it has one (Tarot draws), otherwise all of it. */
const spoken = html => { const d = document.createElement("div"); d.innerHTML = html ?? ""; return plain((d.querySelector(".mta-speak") ?? d).innerHTML); };

export function registerNarrateVoice() {
  Hooks.on("renderChatMessageHTML", (message, html) => decorate(message, html));
  Hooks.once("ready", () => game.socket.on(SOCKET, (msg, sender) => { if (msg?.action === "narration" && msg.id && fromGM(sender) && (msg.op !== "play" || localSrc(msg.src))) local(msg.op, msg.id, msg.src).catch(() => {}); }));
  // Auto-read: when this Storyteller's narration placeholder receives its text.
  Hooks.on("updateChatMessage", (message, changes) => {
    if (!("content" in changes) || message.getFlag("mta20", "kind") !== "prose" || message.getFlag("mta20", "audio")) return;
    if (!game.user.isGM || message.author?.id !== game.user.id || !game.settings.get("mta20", "aiVoiceAuto") || !voiceReady()) return;
    if (/mta-prose pending/.test(message.content)) return;
    readAloud(message).catch(err => ui.notifications.error(t("MTA20.NarrateVoice.Failed", { message: err.message })));
  });
}

function decorate(message, html) {
  if (message.getFlag("mta20", "kind") !== "prose") return;
  const card = html.querySelector(".mta-card.mta-prose");
  if (!card || card.classList.contains("pending")) return;
  const audio = message.getFlag("mta20", "audio")?.src;
  if (!(game.user.isGM && voiceReady()) && !audio) return;
  const working = busy.has(message.id);
  const button = (icon, label, tip, onClick) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "mta-narrate mta-voice-btn mta-ai"; b.disabled = working; b.dataset.tooltip = tip;
    b.innerHTML = working ? `<i class="fa-solid fa-spinner fa-spin"></i> ${t("MTA20.NarrateVoice.Reading")}` : `<i class="fa-solid ${icon}"></i> ${label}`;
    b.addEventListener("click", ev => { ev.preventDefault(); ev.stopPropagation(); onClick(); });
    return b;
  };
  const fail = err => { busy.delete(message.id); ui.chat?.updateMessage?.(message); ui.notifications.error(t("MTA20.NarrateVoice.Failed", { message: err.message })); };
  const on = now.get(message.id);
  if (on) {
    const all = game.user.isGM && on.everyone;
    const ctl = [button(on.paused ? "fa-play" : "fa-pause", t(on.paused ? "MTA20.NarrateVoice.Resume" : "MTA20.NarrateVoice.Pause"), t(on.paused ? (all ? "MTA20.NarrateVoice.ResumeTooltipEveryone" : "MTA20.NarrateVoice.ResumeTooltip") : (all ? "MTA20.NarrateVoice.PauseTooltipEveryone" : "MTA20.NarrateVoice.PauseTooltip")), () => control(on.paused ? "resume" : "pause", message.id)),
      button("fa-stop", t("MTA20.Common.Stop"), t(all ? "MTA20.NarrateVoice.StopTooltipEveryone" : "MTA20.NarrateVoice.StopTooltip"), () => control("stop", message.id))];
    let row = card.querySelector(".mta-prose-video-buttons");
    if (!row) { row = document.createElement("div"); row.className = "mta-prose-video-buttons"; card.append(row); }
    row.prepend(...ctl);
    return;
  }
  const buttons = game.user.isGM
    ? [button("fa-headphones", t(audio ? "MTA20.NarrateVoice.PlayForMe" : "MTA20.NarrateVoice.ReadForMe"), t("MTA20.NarrateVoice.ForMeTooltip"), () => readAloud(message, { everyone: false }).catch(fail)),
       ...(working ? [] : [button("fa-volume-high", t("MTA20.NarrateVoice.PlayForTable"), t(shared(message) ? "MTA20.NarrateVoice.ForTableTooltip" : "MTA20.NarrateVoice.ForTableTooltipWhispered"), () => readAloud(message, { everyone: true }).catch(fail))])]
    : [button("fa-volume-high", t("MTA20.Common.Play"), t("MTA20.NarrateVoice.PlayTooltip"), () => play(audio, false, message.id))];
  let row = card.querySelector(".mta-prose-video-buttons");
  if (!row) { row = document.createElement("div"); row.className = "mta-prose-video-buttons"; card.append(row); }
  row.prepend(...buttons);
}

/** Everyone sees the card (not whispered, not blind). */
const shared = message => !message.whisper?.length && !message.blind;

/** Speak the card (making and saving the audio the first time), then play it: for everyone, or here only. By default,
 * for everyone who can see the card. */
export async function readAloud(message, { everyone = shared(message) } = {}) {
  let src = message.getFlag("mta20", "audio")?.src;
  if (!src) {
    busy.add(message.id); ui.chat?.updateMessage?.(message);
    try {
      const { blob, ext } = await speak(spoken(message.content));
      src = await storeImage(blob, DIR, `narration-${Date.now().toString(36)}.${ext}`);
      await message.setFlag("mta20", "audio", { src });
    } finally { busy.delete(message.id); ui.chat?.updateMessage?.(message); }
  }
  return play(src, everyone, message.id);
}

/** Play a narration here, and on every connected client when `everyone`. */
async function play(src, everyone, id) {
  await local("play", id, src, everyone);
  if (everyone) game.socket.emit(SOCKET, { action: "narration", op: "play", id, src });
}

/** Pause, resume or stop: everywhere when this browser started it for everyone, otherwise here only. */
async function control(op, id) {
  const everyone = !!now.get(id)?.everyone;
  await local(op, id);
  if (everyone) game.socket.emit(SOCKET, { action: "narration", op, id });
}

/** Do it in this browser. */
async function local(op, id, src, everyone = false) {
  const on = now.get(id);
  if (op === "play") {
    if (on) { now.delete(id); await on.sound.stop().catch(() => {}); }
    let volume = 0.9;
    try { volume = Math.max(0.2, game.settings.get("core", "globalInterfaceVolume") ?? 0.9); } catch { /* default */ }
    const sound = await foundry.audio.AudioHelper.play({ src, volume, autoplay: true, loop: false }, false);
    if (!sound) return;
    now.set(id, { sound, paused: false, everyone });
    sound.addEventListener("end", () => { if (now.get(id)?.sound === sound) { now.delete(id); redraw(id); } }, { once: true });
  } else if (!on) return;
  else if (op === "pause" && !on.paused) { try { on.sound.pause(); } catch { /* not playing yet */ } on.paused = true; }
  else if (op === "resume" && on.paused) { await on.sound.play(); on.paused = false; }
  else if (op === "stop") { now.delete(id); await on.sound.stop().catch(() => {}); }
  redraw(id);
}
const redraw = id => { const m = game.messages.get(id); if (m) ui.chat?.updateMessage?.(m); };
