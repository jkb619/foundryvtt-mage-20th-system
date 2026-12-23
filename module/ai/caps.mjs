/**
 * What the AI set-up can do in this browser, kind by kind: a text key doesn't make videos, a picture key doesn't
 * speak. Buttons for an AI feature check the kind they need and stay hidden until it's set up.
 */
import { aiReady } from "./providers.mjs";
import { imagesReady } from "./images.mjs";
import { videoReady } from "./video.mjs";
import { anyVoiceReady } from "./voice.mjs";
import { musicReady, sfxReady } from "./audio-gen.mjs";

export const AI_KINDS = { text: "Text", images: "Pictures", video: "Video", voice: "Voice", music: "Music", sfx: "Sound effects" };

/** {text, images, video, voice, music, sfx, any}: true when that kind has a provider and a key. */
export function aiCaps() {
  const safe = f => { try { return !!f(); } catch { return false; } };
  const c = { text: safe(aiReady), images: safe(imagesReady), video: safe(videoReady), voice: safe(anyVoiceReady), music: safe(musicReady), sfx: safe(sfxReady) };
  c.any = Object.values(c).some(Boolean);
  return c;
}

/** Is every kind in the list set up? ("text", ["text", "images"], or "music|sfx" for either.) */
export function aiCan(needs) {
  if (!needs) return true;
  const c = aiCaps();
  return [].concat(needs).every(n => String(n).split("|").some(k => c[k]));
}
