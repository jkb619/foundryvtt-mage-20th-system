/**
 * Voice learning (off by default): at one shared computer, Speech to chat learns which player character each voice
 * belongs to, so an unnamed "I attack the alligator" can still go to the right character.
 *
 *  - It learns as you play: every spoken line whose speaker is known (the name said first, or a selected token) adds
 *    a voiceprint for that character: 512 numbers that describe how the voice sounds, not what was said.
 *  - An unnamed line is compared with them. A clear match (and at least minLines() examples) is posted as that
 *    character and marked "recognised by voice"; a near one is only a suggestion; otherwise it stays unnamed.
 *  - "Spoken by…" on a spoken chat line (right-click) corrects the speaker and teaches the voice.
 *  - Voiceprints are made on this computer by a speech model running in the browser (WavLM speaker verification,
 *    Xenova/wavlm-base-plus-sv, ~100 MB, downloaded once from Hugging Face and kept by the browser) and kept only in
 *    this browser's settings. Nothing about voices is sent anywhere or saved in the world. "Forget all voices" clears them.
 *    A voiceprint is biometric data: that's why it never leaves this browser, and why learning is off until turned on.
 *  - The code that runs the model (Transformers.js and its ONNX runtime, from jsDelivr) is pinned to one version and
 *    checked against SHA-256 checksums before it runs (PINNED); a file that doesn't match isn't loaded. The model's
 *    weights are data, not code.
 */
import { adv } from "../advanced.mjs";
import { t, lt } from "../i18n.mjs";

const S = k => { try { return game.settings.get("mta20", k); } catch { return null; } };

export const MODEL = "Xenova/wavlm-base-plus-sv";
export const LIBRARY = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2";
const ORT = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.0-dev.20260914-8d85527a0";
/** The library's files and their SHA-256 checksums (base64, as jsDelivr lists them). */
export const PINNED = {
  library: { url: `${LIBRARY}/dist/transformers.min.js`, sha256: "i1oxcfiHa6srGCCn1l64dijj0wu16oW53TmOdus03ss=", type: "text/javascript" },
  runtime: { url: `${LIBRARY}/dist/ort-wasm-simd-threaded.jsep.mjs`, sha256: "wvgOkV6d9jKJeIqZ1DTYxOAOZOnB8DD0uAsCJFjdLJk=", type: "text/javascript" },
  wasm: { url: `${ORT}/dist/ort-wasm-simd-threaded.jsep.wasm`, sha256: "Yv+GsvL6Onnrh6fkcg6OqQUZQr+XXzFBgb99zvL+rAY=", type: "application/wasm" }
};

/** Fetch a file and check its SHA-256 against `sha256`; returns a blob: URL of exactly those bytes (or throws). */
export async function verified({ url, sha256, type = "application/octet-stream" }) {
  const res = await fetch(url, { cache: "force-cache" });
  if (!res.ok) throw new Error(`${url.split("/").pop()}: ${res.status}`);
  const buf = await res.arrayBuffer();
  const got = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest("SHA-256", buf))));
  if (got !== sha256) throw new Error(t("MTA20.VoiceLearn.Error.Checksum", { file: url.split("/").pop() }));
  return URL.createObjectURL(new Blob([buf], { type }));
}
export const MODEL_SIZE = lt("MTA20.VoiceLearn.ModelSize");
/** The defaults; each can be set for this browser (AI Assistant → Speech to text → Advanced). */
export const MIN_LINES = 3;   // examples a character needs before a line is given to them by voice
const MIN_SECONDS = 1;
/**
 * How sure recognition must be, as set in this browser: sure (a line is given), margin (clear of the next voice), maybe
 * (only a suggestion; never above sure), minLines (examples needed), keep (voiceprints kept per character, the newest).
 * By default 0.86, 0.04, 0.75, 3 and 20.
 */
export function thresholds() {
  const sure = adv("advVoiceSure");
  return { sure, margin: adv("advVoiceMargin"), maybe: Math.min(adv("advVoiceMaybe"), sure), minLines: adv("advVoiceMinLines"), keep: adv("advVoiceKeep") };
}
export const minLines = () => adv("advVoiceMinLines");

export function registerVoiceLearn() {
  const reg = (k, o) => game.settings.register("mta20", k, { config: false, scope: "client", ...o });
  reg("voiceLearn", { type: Boolean, default: false });
  reg("voicePrints", { type: Object, default: {} });
  const msgOf = li => game.messages.get(li?.closest?.("[data-message-id]")?.dataset.messageId ?? li?.dataset?.messageId);
  Hooks.on("getChatMessageContextOptions", (app, options) => options.push({
    label: "MTA20.VoiceLearn.SpokenBy", icon: "fa-solid fa-microphone",
    visible: li => { const m = msgOf(li); return !!m?.getFlag("mta20", "spoken") && (m.isAuthor || game.user.isGM); },
    onClick: (ev, li) => chooseSpeaker(msgOf(li))
  }));
}
export const learning = () => !!S("voiceLearn");

/* ---------------- the model ---------------- */

let loading = null;
/** Turns a clip into a voiceprint; tests swap `fn`. */
export const EMBED = { fn: null };

/** Load the library and the model (once; the browser keeps the files afterwards). */
export function loadModel(progress = () => {}) {
  loading ??= (async () => {
    // Only checked code runs: the library, then its runtime and WebAssembly, each against its pinned checksum.
    const T = await import(await verified(PINNED.library));
    T.env.backends.onnx.wasm.wasmPaths = { mjs: await verified(PINNED.runtime), wasm: await verified(PINNED.wasm) };
    T.env.backends.onnx.wasm.proxy = false;
    const opts = { progress_callback: p => { if (p.status === "progress" && p.total) progress(Math.round(100 * p.loaded / p.total), p.file); } };
    const processor = await T.AutoProcessor.from_pretrained(MODEL, opts);
    const model = await T.AutoModel.from_pretrained(MODEL, { ...opts, dtype: "q8" });
    return { processor, model };
  })().catch(err => { loading = null; throw err; });
  return loading;
}

/** 16 kHz mono samples from a recording. */
async function samples(blob) {
  const ctx = new OfflineAudioContext(1, 16000, 16000);
  const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
  if (buf.numberOfChannels === 1) return buf.getChannelData(0);
  const out = new Float32Array(buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) buf.getChannelData(c).forEach((v, i) => { out[i] += v / buf.numberOfChannels; });
  return out;
}

const unit = v => { let n = 0; for (const x of v) n += x * x; n = Math.sqrt(n) || 1; return Array.from(v, x => Math.round(1000 * x / n) / 1000); };
const cos = (a, b) => { let s = 0, na = 0, nb = 0; for (let i = 0; i < a.length; i++) { s += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; } return s / (Math.sqrt(na * nb) || 1); };

/** A voiceprint for a clip, or null (learning off, too short, or the model couldn't run). */
export async function voiceprint(blob, seconds = null) {
  if (!learning() || (seconds != null && seconds < MIN_SECONDS)) return null;
  try {
    if (EMBED.fn) return unit(await EMBED.fn(blob));
    const { processor, model } = await loadModel();
    const inputs = await processor(await samples(blob));
    const { embeddings } = await model(inputs);
    return unit(embeddings.data);
  } catch (err) { console.warn("mta20 | voiceprint", err); return null; }
}

/* ---------------- what it knows ---------------- */

const prints = () => foundry.utils.deepClone(S("voicePrints") ?? {});
/** Who it knows: [{ uuid, name, lines }]. */
export const known = () => Object.entries(S("voicePrints") ?? {}).map(([uuid, v]) => ({ uuid, name: v.name, lines: v.prints?.length ?? 0 }));

/** Saves one after another, so two quick lines don't overwrite each other's voiceprints. */
let queue = Promise.resolve();
const inTurn = fn => (queue = queue.then(fn, fn));

/** This voiceprint is this character's (a named line, a selected token, or a correction). */
export function learn(actor, print) { return inTurn(() => learnNow(actor, print)); }
async function learnNow(actor, print) {
  if (!print || !actor) return;
  const a = actor.isToken ? (game.actors.get(actor.token?.actorId) ?? actor) : actor;
  const all = prints();
  const e = all[a.uuid] ??= { name: a.name, prints: [] };
  e.name = a.name; e.prints = [...e.prints, print].slice(-thresholds().keep);
  await game.settings.set("mta20", "voicePrints", all);
}
function unlearn(actorUuid, print) { return inTurn(() => unlearnNow(actorUuid, print)); }
async function unlearnNow(actorUuid, print) {
  const all = prints(), e = all[actorUuid]; if (!e || !print) return;
  const i = e.prints.findIndex(p => cos(p, print) > 0.9999); if (i < 0) return;
  e.prints.splice(i, 1); if (!e.prints.length) delete all[actorUuid];
  await game.settings.set("mta20", "voicePrints", all);
}
export function forgetVoices() { return inTurn(() => game.settings.set("mta20", "voicePrints", {})); }

/**
 * Whose voice this is: { actor, name, score, sure } for the best match, or null. A character's score is the mean of
 * its three closest voiceprints. Sure: clear of the next one, and with enough examples.
 */
export function recognise(print) {
  if (!print) return null;
  const scored = [];
  for (const [uuid, e] of Object.entries(S("voicePrints") ?? {})) {
    const sims = (e.prints ?? []).map(p => cos(p, print)).sort((x, y) => y - x).slice(0, 3);
    if (!sims.length) continue;
    const actor = fromUuidSync(uuid); if (!actor) continue;
    scored.push({ actor, name: e.name, score: sims.reduce((s, v) => s + v, 0) / sims.length, lines: e.prints.length });
  }
  scored.sort((x, y) => y.score - x.score);
  const [best, next] = scored, t = thresholds();
  if (!best || best.score < t.maybe) return null;
  return { ...best, sure: best.score >= t.sure && best.lines >= t.minLines && (!next || best.score - next.score >= t.margin) };
}

/* ---------------- corrections ---------------- */

/** The voiceprints of this session's spoken lines (by message), so a correction can move one. */
export const linePrints = new Map();

/** "Spoken by…": give a spoken line to the right character, and teach the voice. */
export async function setSpeaker(message, actor) {
  const tok = canvas?.scene?.tokens.find(t => t.actorId === actor.id);
  const was = message.speaker?.actor ? game.actors.get(message.speaker.actor) : null;
  await message.update({ speaker: ChatMessage.implementation.getSpeaker(tok ? { token: tok, actor: tok.actor } : { actor }),
    "flags.mta20.unnamed": false, "flags.mta20.voice": null });
  const print = linePrints.get(message.id);
  if (print && learning()) { if (was && was.id !== actor.id) await unlearn(was.uuid, print); await learn(actor, print); }
}
async function chooseSpeaker(message) {
  if (!message) return;
  const pcs = game.actors.filter(a => a.hasPlayerOwner && a.isOwner || (a.hasPlayerOwner && game.user.isGM));
  if (!pcs.length) return ui.notifications.warn(t("MTA20.VoiceLearn.Warn.NoPcs"));
  const id = await foundry.applications.api.DialogV2.prompt({
    window: { title: "MTA20.VoiceLearn.SpokenBy" },
    content: `<p>${t(learning() ? "MTA20.VoiceLearn.WhoSaidLearn" : "MTA20.VoiceLearn.WhoSaid")}</p><select name="who">${pcs.map(a => `<option value="${a.id}" ${a.id === message.speaker?.actor ? "selected" : ""}>${foundry.utils.escapeHTML(a.name)}</option>`).join("")}</select>`,
    ok: { label: "MTA20.VoiceLearn.ThatsWho", callback: (ev, btn) => btn.form.elements.who.value }, rejectClose: false
  });
  if (id) await setSpeaker(message, game.actors.get(id));
}
