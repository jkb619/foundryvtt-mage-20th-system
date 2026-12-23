/**
 * Cues, the plain parts (no Foundry needed, so the rules tests can check them): the kinds, what AI each needs,
 * the inputs a made cue came from (to tell when it's out of date), and file types.
 */

/** The kinds of cue. needs = the AI kind that makes it (see ai/caps.mjs); picker = Foundry's file picker type. */
export const CUE_KINDS = {
  voice: { label: "Voice", icon: "fa-microphone-lines", needs: "voice", picker: "audio", hint: "Narration or a character's lines, spoken" },
  sound: { label: "Sound effect", icon: "fa-volume-high", needs: "sfx", picker: "audio", hint: "A door, a gunshot, a scream in the distance" },
  music: { label: "Music", icon: "fa-music", needs: "music", picker: "audio", hint: "A track for a moment or a place" },
  video: { label: "Video", icon: "fa-film", needs: "video", picker: "video", hint: "A short clip shown over the map" },
  image: { label: "Picture", icon: "fa-image", needs: "images", picker: "image", hint: "A handout or a view, shown to the table" }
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
  if (sys.kind === "voice") return words || about ? null : "Write the words to speak, or describe what should be said.";
  return about ? null : "Describe what to make first.";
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
