/**
 * Cues, the plain parts (no Foundry needed, so the rules tests can check them): the kinds, what AI each needs,
 * the inputs a made cue came from (to tell when it's out of date), and file types.
 */

import { t } from "../i18n.mjs";

/** The kinds of cue. needs = the AI kind that makes it (see ai/caps.mjs); picker = Foundry's file picker type. */
export const CUE_KINDS = {
  voice: { get label() { return t("MTA20.Cue.Kind.voice.Label"); }, icon: "fa-microphone-lines", needs: "voice", picker: "audio", get hint() { return t("MTA20.Cue.Kind.voice.Hint"); } },
  sound: { get label() { return t("MTA20.Cue.Kind.sound.Label"); }, icon: "fa-volume-high", needs: "sfx", picker: "audio", get hint() { return t("MTA20.Cue.Kind.sound.Hint"); } },
  music: { get label() { return t("MTA20.Cue.Kind.music.Label"); }, icon: "fa-music", needs: "music", picker: "audio", get hint() { return t("MTA20.Cue.Kind.music.Hint"); } },
  video: { get label() { return t("MTA20.Cue.Kind.video.Label"); }, icon: "fa-film", needs: "video", picker: "video", get hint() { return t("MTA20.Cue.Kind.video.Hint"); } },
  image: { get label() { return t("MTA20.Cue.Kind.image.Label"); }, icon: "fa-image", needs: "images", picker: "image", get hint() { return t("MTA20.Cue.Kind.image.Hint"); } }
};

export const isAudioKind = kind => ["voice", "sound", "music"].includes(kind);

/**
 * The inputs a cue is made from. When a made cue's saved signature no longer matches, it's out of date:
 * the description (or the words, for a voice) changed since it was made.
 * Voices are made from the words and the speaker; the rest from the description (and the length, where it has one).
 */
export function cueSignature(sys = {}) {
  const t = s => String(s ?? "").trim().replace(/\s+/g, " ");
  const k = sys.kind ?? "voice";
  const parts = k === "voice" ? [k, t(sys.text) || t(sys.prompt), sys.speaker ?? ""]
    : k === "image" ? [k, t(sys.prompt)]
    : [k, t(sys.prompt), Number(sys.seconds) || 0];
  return JSON.stringify(parts);
}

/** "ready" (has a file and is current), "stale" (AI-made, inputs changed), "missing" (nothing to play yet). */
export function cueStatus(sys = {}) {
  if (!sys.src) return "missing";
  if (sys.origin === "ai" && sys.madeFrom && sys.madeFrom !== cueSignature(sys)) return "stale";
  return "ready";
}

/** What a cue's AI generation needs: its kind's AI, and text too when a voice has a description but no words yet. */
export function cueNeeds(sys = {}) {
  const kind = CUE_KINDS[sys.kind] ?? CUE_KINDS.voice;
  const needs = [kind.needs];
  if (sys.kind === "voice" && !String(sys.text ?? "").trim()) needs.push("text");
  return needs;
}

/** Can this cue be made by AI as it stands? Returns null when it can, else why not. */
export function cueCantMake(sys = {}) {
  const words = String(sys.text ?? "").trim(), about = String(sys.prompt ?? "").trim();
  if (sys.kind === "voice") return words || about ? null : t("MTA20.CuePlan.CantMake.Voice");
  return about ? null : t("MTA20.CuePlan.CantMake.Other");
}

/** A file name for a made cue: "The Laundromat" + mp3 → "the-laundromat-<time>.mp3". */
export const cueFileName = (name, ext) => `${String(name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "cue"}-${Date.now().toString(36)}.${ext}`;

/** The kind a file most likely is, from its extension (for cues made by dropping a file). */
export function kindOfFile(path) {
  const ext = String(path).split("?")[0].split(".").pop().toLowerCase();
  if (["mp3", "ogg", "oga", "wav", "flac", "m4a", "opus", "aac", "webm-audio"].includes(ext)) return "sound";
  if (["mp4", "webm", "m4v", "ogv", "mov"].includes(ext)) return "video";
  if (["png", "jpg", "jpeg", "webp", "gif", "svg", "avif"].includes(ext)) return "image";
  return null;
}
