/**
 * What the AI set-up can do in this browser, kind by kind: a text key doesn't make videos, a picture key doesn't
 * speak. Buttons for an AI feature check the kind they need and stay hidden until it's set up.
 */
import { aiReady } from "./providers.mjs";
import { imagesReady } from "./images.mjs";
import { videoReady } from "./video.mjs";
import { anyVoiceReady } from "./voice.mjs";
import { musicReady, sfxReady } from "./audio-gen.mjs";
import { t } from "../i18n.mjs";

/** The kinds' labels, in Foundry's language (getters: read when shown). */
export const AI_KINDS = {
  get text() { return t("MTA20.Caps.Text"); }, get images() { return t("MTA20.Caps.Images"); }, get video() { return t("MTA20.Caps.Video"); },
  get voice() { return t("MTA20.Caps.Voice"); }, get music() { return t("MTA20.Caps.Music"); }, get sfx() { return t("MTA20.Caps.Sfx"); }
};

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
