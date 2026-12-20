/**
 * "Read aloud" on narration cards: the passage is spoken in the narrator voice (AI Assistant → Voice) and played for
 * everyone who can see the card. A narration whispered to the Storyteller is read to the Storyteller only.
 *  - The audio is made once, saved in Data/mta20-audio and recorded on the card (flags.mta20.audio), so playing it
 *    again costs nothing. Players get a play button once a card has audio.
 *  - "Read new narrations aloud automatically" (Storyteller) reads each narration as soon as it is written.
 */
import { voiceReady, speak } from "../ai/voice.mjs";
import { storeImage } from "../ai/images.mjs";

const DIR = "mta20-audio";
const busy = new Set();
const plain = html => { const d = document.createElement("div"); d.innerHTML = html ?? ""; return d.textContent.replace(/\s+/g, " ").trim(); };

export function registerNarrateVoice() {
  Hooks.on("renderChatMessageHTML", (message, html) => decorate(message, html));
  // Auto-read: when this Storyteller's narration placeholder receives its text.
  Hooks.on("updateChatMessage", (message, changes) => {
    if (!("content" in changes) || message.getFlag("mta20", "kind") !== "prose" || message.getFlag("mta20", "audio")) return;
    if (!game.user.isGM || message.author?.id !== game.user.id || !game.settings.get("mta20", "aiVoiceAuto") || !voiceReady()) return;
    if (/mta-prose pending/.test(message.content)) return;
    readAloud(message).catch(err => ui.notifications.error(`Reading aloud failed: ${err.message}`));
  });
}

function decorate(message, html) {
  if (message.getFlag("mta20", "kind") !== "prose") return;
  const card = html.querySelector(".mta-card.mta-prose");
  if (!card || card.classList.contains("pending")) return;
  const audio = message.getFlag("mta20", "audio")?.src;
  if (!(game.user.isGM && voiceReady()) && !audio) return;
  const b = document.createElement("button");
  b.type = "button"; b.className = "mta-narrate mta-voice-btn";
  const working = busy.has(message.id);
  b.innerHTML = working ? `<i class="fa-solid fa-spinner fa-spin"></i> Reading…` : `<i class="fa-solid fa-volume-high"></i> ${audio ? "Play" : "Read aloud"}`;
  b.dataset.tooltip = game.user.isGM
    ? (shared(message) ? "Read this passage aloud for everyone" : "Read this passage aloud (to you only: the card is whispered)")
    : "Play this passage (on your computer)";
  b.disabled = working;
  b.addEventListener("click", ev => {
    ev.preventDefault(); ev.stopPropagation();
    if (!game.user.isGM) return play(audio, false);
    readAloud(message).catch(err => { busy.delete(message.id); ui.chat?.updateMessage?.(message); ui.notifications.error(`Reading aloud failed: ${err.message}`); });
  });
  let row = card.querySelector(".mta-prose-video-buttons");
  if (!row) { row = document.createElement("div"); row.className = "mta-prose-video-buttons"; card.append(row); }
  row.prepend(b);
}

/** Everyone sees the card (not whispered, not blind). */
const shared = message => !message.whisper?.length && !message.blind;

/** Speak the card (making and saving the audio the first time), then play it. */
export async function readAloud(message) {
  let src = message.getFlag("mta20", "audio")?.src;
  if (!src) {
    busy.add(message.id); ui.chat?.updateMessage?.(message);
    try {
      const { blob, ext } = await speak(plain(message.content));
      src = await storeImage(blob, DIR, `narration-${Date.now().toString(36)}.${ext}`);
      await message.setFlag("mta20", "audio", { src });
    } finally { busy.delete(message.id); ui.chat?.updateMessage?.(message); }
  }
  return play(src, shared(message));
}

/** Play a sound file here, and on every connected client when `everyone`. */
function play(src, everyone) {
  let volume = 0.9;
  try { volume = Math.max(0.2, game.settings.get("core", "globalInterfaceVolume") ?? 0.9); } catch { /* default */ }
  return foundry.audio.AudioHelper.play({ src, volume, autoplay: true, loop: false }, everyone);
}
