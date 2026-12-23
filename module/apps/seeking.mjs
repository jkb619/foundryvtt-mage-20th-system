/**
 * Seekings: a guided solo dream-journey in which the AI plays a mage's Avatar (M20: a Seeking is the inner quest that
 * opens the way to higher Arete). The Storyteller starts it and stays in charge; the player plays it.
 *
 *  - Started by the Storyteller from a mage's sheet (title bar) or game.mta20.seeking(actor): an optional theme (a
 *    fear, a card, a question), the number of exchanges, and whether the Avatar speaks aloud.
 *  - The Seeking is a journal entry (flags.mta20.seeking) owned by the player and the Storyteller only, so both see
 *    the same dream as it unfolds, and it is kept afterwards ("Seekings" folder).
 *  - The Avatar is shaped by the mage's Essence (Dynamic, Pattern, Primordial, Questing), Avatar rating, Nature,
 *    Demeanor, Resonance, affiliation and biography. Its turns are written by the AI in the Storyteller's browser.
 *  - The Storyteller can steer the next turn privately (the player never sees the note), write the Avatar's next turn
 *    themself, or end the Seeking at any time.
 *  - At the end the AI suggests whether the mage passed and why; the Storyteller decides, and can raise Arete for its
 *    experience cost (current Arete × 8, M20 p. 336).
 */
import { generateStructured, aiReady, AiError } from "../ai/providers.mjs";
import { voiceReady, anyVoiceReady, speak } from "../ai/voice.mjs";
import { storeImage, canUpload } from "../ai/images.mjs";
import { voiceProfile, profileLabel } from "./npc-voice.mjs";

const { ApplicationV2 } = foundry.applications.api;
const FOLDER = "Seekings";
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const plain = html => { const d = document.createElement("div"); d.innerHTML = html ?? ""; return d.textContent.replace(/\s+/g, " ").trim(); };
const ESSENCE = {
  dynamic: "restless and electric: it delights in change, breaks forms, speaks in sparks and sudden turns",
  pattern: "orderly and patient: it builds, measures and keeps; it speaks in structures, keys and quiet certainties",
  primordial: "ancient and elemental: it remembers before memory; it speaks in tides, roots, blood and silence",
  questing: "a wanderer and seeker: it is never finished; it speaks in roads, riddles and doors left open"
};
const working = new Set();   // seeking journals the AI is writing for (in this browser)

export function registerSeekings() {
  Hooks.on("updateJournalEntry", (j) => { if (!j.getFlag("mta20", "seeking")) return; maybeOpen(j); refresh(j); maybeAvatarTurn(j); });
  Hooks.on("createJournalEntry", (j) => { if (!j.getFlag("mta20", "seeking")) return; maybeOpen(j); maybeAvatarTurn(j); });
}

/* -------------------------------------------- */
/*  The mage's Avatar                           */
/* -------------------------------------------- */

function avatarOf(actor) {
  const s = actor.system ?? {}, id = s.identity ?? {};
  const rating = actor.items.find(i => i.type === "background" && /^(avatar|genius)\b/i.test(i.name))?.system?.value ?? 0;
  const essence = String(id.essence ?? "").toLowerCase();
  return {
    essence: essence || "unknown", persona: ESSENCE[essence] ?? "strange, intimate and wise, shaped by the mage's own beliefs", rating,
    text: [`Mage: ${actor.name}${id.concept ? `, ${id.concept}` : ""}${id.affiliation ? ` (${id.affiliation}${id.sect ? `, ${id.sect}` : ""})` : ""}.`,
      `Arete ${s.arete ?? 1}. Avatar rating ${rating}. Essence: ${id.essence || "unknown"}. Nature: ${id.nature || "?"}. Demeanor: ${id.demeanor || "?"}.`,
      (s.resonance ?? []).filter(r => r.name).length ? `Resonance: ${(s.resonance ?? []).filter(r => r.name).map(r => `${r.name} (${r.kind} ${r.value})`).join(", ")}.` : "",
      s.focus?.paradigm ? `Paradigm: ${s.focus.paradigm}. Practice: ${s.focus.practice || "?"}.` : "",
      `Biography: ${plain(s.biography).slice(0, 900)}`].filter(Boolean).join("\n")
  };
}

/* -------------------------------------------- */
/*  Starting a Seeking                          */
/* -------------------------------------------- */

export async function startSeeking(actor) {
  if (!game.user.isGM) throw new Error("The Storyteller starts a Seeking.");
  if (actor?.type !== "mage") throw new Error("Only mages undertake Seekings.");
  if (!aiReady()) throw new AiError("The Avatar needs the AI text model: Configure AI Assistant.", { kind: "config" });
  const player = game.users.find(u => !u.isGM && actor.testUserPermission(u, "OWNER"));
  const { DialogV2 } = foundry.applications.api;
  const opts = await DialogV2.wait({
    window: { title: `Seeking: ${actor.name}`, icon: "fa-solid fa-eye" }, classes: ["mta20", "mta-dialog"], rejectClose: false,
    content: `<p class="mta-hint">${esc(actor.name)}'s Avatar (${esc(avatarOf(actor).essence)} Essence) leads ${player ? esc(player.name) : "you"} through a dream. You can steer it privately, take over the Avatar's lines, or end it at any time, and you decide the outcome.</p>
      <label>Theme (optional) <input type="text" name="theme" placeholder="e.g. her fear of drowning; the Death card; who she failed"/></label>
      <label>Exchanges <select name="turns"><option value="4">4 (short)</option><option value="6" selected>6</option><option value="9">9 (long)</option></select></label>
      ${anyVoiceReady() && canUpload() ? `<label class="mta-check"><input type="checkbox" name="voice" checked/><span>The Avatar speaks aloud (${voiceProfile(actor, "avatar")?.voice ? `its own voice: ${esc(profileLabel(actor, "avatar"))}` : "narrator voice"})</span></label>
        ${voiceProfile(actor, "avatar")?.voice ? "" : `<p class="mta-hint">To give the Avatar a voice of its own, use "Avatar's voice" on the sheet's Biography tab.</p>`}` : ""}
      ${player ? "" : `<p class="mta-warn">No player owns ${esc(actor.name)}: you will play the mage yourself.</p>`}`,
    buttons: [{ action: "go", label: "Begin the Seeking", icon: "fa-solid fa-eye", default: true, callback: (ev, btn) => {
      const f = btn.form.elements; return { theme: f.theme.value.trim(), turns: Number(f.turns.value) || 6, voice: !!f.voice?.checked };
    } }, { action: "cancel", label: "Cancel", icon: "fa-solid fa-xmark", callback: () => false }]
  });
  if (!opts) return;
  let folder = game.folders.find(f => f.type === "JournalEntry" && f.name === FOLDER);
  folder ??= await Folder.implementation.create({ name: FOLDER, type: "JournalEntry", color: "#2a1745" });
  const ownership = { default: 0, ...(player ? { [player.id]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER } : {}) };
  const date = new Date().toLocaleDateString([], { year: "numeric", month: "short", day: "numeric" });
  const j = await JournalEntry.implementation.create({ name: `Seeking: ${actor.name} (${date})`, folder: folder.id, ownership,
    pages: [{ name: "The Seeking", type: "text", text: { content: "<p><em>The dream has not begun.</em></p>" } }],
    flags: { mta20: { seeking: { actorId: actor.id, userId: player?.id ?? game.user.id, theme: opts.theme, max: opts.turns, voice: opts.voice,
      status: "active", turns: [], verdict: null, started: Date.now() } } } });
  new SeekingApp(j).render({ force: true });
  return j;
}

/** Open the window for the player when their Seeking begins or changes (if it isn't open). */
function maybeOpen(j) {
  const s = j.getFlag("mta20", "seeking");
  if (!s || game.user.id !== s.userId || game.user.isGM) return;
  if (s.status === "done" && !s.verdict?.shared) return;
  if (![...foundry.applications.instances.values()].some(a => a instanceof SeekingApp && a.journal.id === j.id)) new SeekingApp(j).render({ force: true });
}
function refresh(j) { for (const a of foundry.applications.instances.values()) if (a instanceof SeekingApp && a.journal.id === j.id && a.rendered) a.render(); }

async function save(j, patch) {
  const s = foundry.utils.deepClone(j.getFlag("mta20", "seeking"));
  Object.assign(s, typeof patch === "function" ? patch(s) ?? s : patch);
  await j.setFlag("mta20", "seeking", s);
  return s;
}

/* -------------------------------------------- */
/*  The Avatar's turns (Storyteller's browser)  */
/* -------------------------------------------- */

const AVATAR = `# Task: play a mage's Avatar in a Seeking (Mage: The Ascension)
A Seeking is a dream-journey inside the mage's own soul: symbolic, personal and testing. You are the Avatar, the mage's awakened self, and you lead the journey.
- Speak to the mage in the second person, present tense. Each turn: 60 to 140 words describing what the mage now experiences, with anything the Avatar says in quotation marks.
- Shape the dream from the mage's beliefs, Essence, Nature, Demeanor, Resonance and history, and from the Storyteller's theme. Use symbols, places and figures from their life, transformed.
- Each turn ends with a test, a choice or a question for the mage. Never decide what the mage does or feels; respond to what the player wrote.
- Follow any Storyteller's note exactly (the player never sees it).
- Build toward a climax: a confrontation with what holds the mage back. On the last turn, bring the dream to its end (an awakening, a return, or a failure) and set "end" to true.
- No game terms (dots, Arete, Spheres by rating, dice). Original prose only.
Return JSON: { "text": "...", "end": false }`;
const AVATAR_SCHEMA = { type: "object", additionalProperties: false, required: ["text", "end"], properties: { text: { type: "string" }, end: { type: "boolean" } } };

const JUDGE = `# Task: judge a Seeking (Mage: The Ascension)
Read the Seeking and say whether the mage faced what the dream asked of them and came through with real insight: honesty, change, courage, understanding of their own paradigm. Being clever or winning a fight is not enough; facing the truth is.
Return JSON: { "passed": true, "reasoning": "two or three sentences for the Storyteller", "insight": "one sentence the mage carries out of the dream, for the player" }`;
const JUDGE_SCHEMA = { type: "object", additionalProperties: false, required: ["passed", "reasoning", "insight"], properties: { passed: { type: "boolean" }, reasoning: { type: "string" }, insight: { type: "string" } } };

const transcript = (s, { notes = true } = {}) => s.turns.filter(t => notes || t.role !== "note")
  .map(t => t.role === "avatar" ? `AVATAR: ${t.text}` : t.role === "note" ? `STORYTELLER'S NOTE (follow it; never mention it): ${t.text}` : `MAGE: ${t.text}`).join("\n\n");

/**
 * The active Storyteller writes the Avatar's turn when the mage has answered (or to open the dream), after a short
 * pause in which the Storyteller can add a steering note. `now` skips the pause.
 */
const pending = new Map();
function maybeAvatarTurn(j, { now = false } = {}) {
  if (game.user !== game.users.activeGM || !aiReady()) return;
  clearTimeout(pending.get(j.id));
  pending.set(j.id, setTimeout(() => { pending.delete(j.id); avatarTurn(j); }, now ? 0 : 6000));
}
async function avatarTurn(j) {
  const s = j.getFlag("mta20", "seeking");
  if (s?.status !== "active" || working.has(j.id)) return;
  const said = s.turns.filter(t => t.role !== "note");
  if (said.length && said.at(-1).role !== "mage") return;
  const actor = game.actors.get(s.actorId); if (!actor) return;
  working.add(j.id); refresh(j);
  try {
    const av = avatarOf(actor);
    const mageTurns = said.filter(t => t.role === "mage").length;
    const last = mageTurns >= s.max - 1;
    const res = await generateStructured({ system: [AVATAR], name: "avatar_turn", schema: AVATAR_SCHEMA, maxTokens: 900, light: false,
      context: `${av.text}\nThis Avatar's manner: ${av.persona}.\n${s.theme ? `Storyteller's theme: ${s.theme}.` : "No theme: draw it from the mage's life and flaws."}`,
      prompt: `${said.length ? `The Seeking so far:\n${transcript(s)}` : "Open the Seeking: the mage falls asleep or into meditation, and the dream begins."}\n\n${last ? "This is the last turn: bring the dream to its end." : `Turn ${mageTurns + 1} of about ${s.max}.`}` });
    const text = String(res.data?.text ?? "").trim();
    if (!text) throw new AiError("The Avatar said nothing.");
    let audio = null;
    if (s.voice) {
      if (!anyVoiceReady() || !canUpload()) ui.notifications.warn("The Avatar's turn isn't spoken: set up Voice in the AI Assistant settings (and the Storyteller must be able to upload files).");
      else try { audio = await voiceFor(text, actor); }
      catch (err) { console.warn("mta20 | avatar voice", err); ui.notifications.warn(`The Avatar's turn isn't spoken: ${err.message}`); }
    }
    await save(j, x => { x.turns.push({ role: "avatar", text, audio, t: Date.now() }); if (res.data?.end || last) x.status = "ending"; });
    await writeTranscript(j);
  } catch (err) { ui.notifications.error(`The Avatar couldn't answer: ${err.message}`); }
  finally { working.delete(j.id); refresh(j); }
}

/** Speak an Avatar turn in its voice (the mage's Avatar voice if it has one, else the narrator's) and save the audio. */
const AVATAR_MANNER = "An intimate, otherworldly voice, close and unhurried, as if from inside the listener's own mind.";
async function voiceFor(text, actor) {
  const p = actor ? voiceProfile(actor, "avatar") : null;
  const { blob, ext } = await speak(text, p?.voice ? { provider: p.provider, voice: p.voice, speed: p.speed, notes: [p.notes, AVATAR_MANNER].filter(Boolean).join(" ") } : { notes: AVATAR_MANNER });
  return storeImage(blob, "mta20-audio", `avatar-${Date.now().toString(36)}.${ext}`);
}

/** The Avatar's voice playing in this browser (one at a time). */
let playing = null;
async function playTurn(src) {
  try { playing?.stop?.(); } catch { /* already ended */ }
  playing = await foundry.audio.AudioHelper.play({ src, volume: 0.9, autoplay: true, loop: false }, false);
}

async function writeTranscript(j) {
  const s = j.getFlag("mta20", "seeking");
  const html = s.turns.filter(t => t.role !== "note").map(t => t.role === "avatar" ? `<p class="avatar"><em>${esc(t.text)}</em></p>` : `<p class="mage"><b>${esc(game.actors.get(s.actorId)?.name ?? "The mage")}:</b> ${esc(t.text)}</p>`).join("")
    + (s.verdict?.shared ? `<hr/><p><b>Out of the dream:</b> <em>${esc(s.verdict.insight)}</em></p>` : "");
  const page = j.pages.contents[0];
  if (page) await page.update({ "text.content": html || "<p><em>The dream has not begun.</em></p>" });
}

/* -------------------------------------------- */
/*  The window                                  */
/* -------------------------------------------- */

export class SeekingApp extends ApplicationV2 {
  static DEFAULT_OPTIONS = { classes: ["mta20", "mta-seeking"], window: { icon: "fa-solid fa-eye", resizable: true }, position: { width: 620, height: 760 } };
  constructor(journal) { super({ id: `mta20-seeking-${journal.id}` }); this.journal = journal; this.draft = ""; this.heard = new Set(); }
  get title() { return this.journal.name; }

  async _renderHTML() {
    const s = this.journal.getFlag("mta20", "seeking") ?? {};
    const actor = game.actors.get(s.actorId);
    const gm = game.user.isGM, mine = game.user.id === s.userId || (gm && s.userId === game.user.id);
    const said = s.turns.filter(t => t.role !== "note");
    const waiting = s.status === "active" && (!said.length || said.at(-1).role === "mage");
    const el = document.createElement("div");
    el.className = "mta-seeking-body";
    const canVoice = gm && anyVoiceReady() && canUpload();
    const voiceBtn = t => t.audio ? `<a class="say" data-sk="play" data-t="${t.t}" data-tooltip="Play the Avatar's words again (on this computer)"><i class="fa-solid fa-volume-high"></i></a>`
      : canVoice ? `<a class="say mta-ai mta-ai-icon" data-sk="voice" data-t="${t.t}" data-tooltip="Read this aloud in the Avatar's voice (for everyone with the Seeking open)"><i class="fa-solid fa-${this.voicing === t.t ? "spinner fa-spin" : "volume-low"}"></i></a>` : "";
    const turns = s.turns.filter(t => gm || t.role !== "note").map(t => t.role === "avatar"
      ? `<div class="turn avatar">${voiceBtn(t)}<p>${esc(t.text)}</p></div>`
      : t.role === "note" ? `<div class="turn note"><i class="fa-solid fa-user-secret"></i> ${esc(t.text)}</div>`
      : `<div class="turn mage"><b>${esc(actor?.name ?? "You")}</b><p>${esc(t.text)}</p></div>`).join("");
    const verdict = s.verdict && (gm || s.verdict.shared) ? `<div class="verdict ${s.verdict.passed ? "pass" : "fail"}">
        ${gm ? `<p><b>The AI's view: ${s.verdict.passed ? "the mage came through" : "the mage did not come through"}.</b> ${esc(s.verdict.reasoning)}</p>` : ""}
        <p><em>${esc(s.verdict.insight)}</em></p>
        ${gm && !s.verdict.shared ? `<div class="btns"><a data-sk="share" data-ok="1"><i class="fa-solid fa-check"></i> They passed</a><a data-sk="share" data-ok="0"><i class="fa-solid fa-xmark"></i> They did not</a></div>` : ""}
        ${gm && s.verdict.shared && s.verdict.passed && !s.verdict.raised ? `<div class="btns"><a data-sk="arete"><i class="fa-solid fa-arrow-up"></i> Raise Arete ${actor?.system.arete ?? "?"} → ${(actor?.system.arete ?? 0) + 1} (${(actor?.system.arete ?? 0) * 8} experience)</a></div>` : ""}
      </div>` : "";
    el.innerHTML = `<div class="head">${actor ? `<img src="${esc(actor.img)}" alt=""/>` : ""}<div><b>${esc(actor?.name ?? "")}</b><small>${esc(avatarOf(actor ?? { system: {}, items: [] }).essence)} Essence${s.theme && gm ? ` · theme: ${esc(s.theme)}` : ""}</small></div>
        <span class="status">${s.status === "active" ? (working.has(this.journal.id) || waiting ? "The Avatar is speaking…" : "Your answer") : s.status === "ending" ? "The dream ends" : "Done"}</span></div>
      <div class="turns">${turns || `<p class="mta-hint">The dream is beginning…</p>`}</div>${verdict}
      <div class="foot">
        ${mine && s.status === "active" && !waiting ? `<textarea name="answer" rows="3" placeholder="What does ${esc(actor?.name ?? "the mage")} do, say or choose?">${esc(this.draft)}</textarea><button type="button" data-sk="answer"><i class="fa-solid fa-feather"></i> Answer</button>` : ""}
        ${gm && s.status !== "done" ? `<details class="gm"><summary><i class="fa-solid fa-user-secret"></i> Storyteller</summary>
          <textarea name="note" rows="2" placeholder="Steer the Avatar's next turn (the player never sees this)"></textarea>
          <div class="btns"><a data-sk="note"><i class="fa-solid fa-compass"></i> Add note</a><a data-sk="speak"><i class="fa-solid fa-pen"></i> Write the Avatar's next turn myself</a>${waiting && !working.has(this.journal.id) && aiReady() ? `<a data-sk="nudge" class="mta-ai"><i class="fa-solid fa-rotate"></i> Let the Avatar answer</a>` : ""}<a data-sk="end" ${aiReady() ? `class="mta-ai"` : ""}><i class="fa-solid fa-flag-checkered"></i> ${aiReady() ? "End and judge" : "End the dream"}</a></div></details>` : ""}
      </div>`;
    return el;
  }
  _replaceHTML(result, content) {
    content.replaceChildren(result);
    const box = result.querySelector(".turns"); box.scrollTop = box.scrollHeight;
    result.querySelector("textarea[name=answer]")?.addEventListener("input", ev => { this.draft = ev.target.value; });
    result.querySelectorAll("[data-sk]").forEach(b => b.addEventListener("click", ev => { ev.preventDefault(); this.#act(b.dataset.sk, b, result).catch(err => ui.notifications.error(err.message)); }));
    // Play each new spoken Avatar turn once.
    const s = this.journal.getFlag("mta20", "seeking") ?? {};
    const last = s.turns.filter(t => t.role === "avatar").at(-1);
    for (const t of s.turns) if (t.audio && !this.heard.has(t.audio)) {
      this.heard.add(t.audio);
      const fresh = this.rendered || Date.now() - (t.voiced ?? t.t) < 3 * 60000;
      if (t === last && fresh) playTurn(t.audio);
    }
  }
  async #act(what, b, root) {
    const j = this.journal;
    if (what === "answer") {
      const text = root.querySelector("textarea[name=answer]").value.trim(); if (!text) return;
      this.draft = "";
      await save(j, s => { s.turns.push({ role: "mage", text, t: Date.now() }); });
    } else if (what === "note") {
      const text = root.querySelector("textarea[name=note]").value.trim(); if (!text) return;
      await save(j, s => { s.turns.push({ role: "note", text, t: Date.now() }); });
    } else if (what === "speak") {
      const text = root.querySelector("textarea[name=note]").value.trim();
      if (!text) return ui.notifications.info("Write the Avatar's words in the Storyteller box first.");
      await save(j, s => { s.turns.push({ role: "avatar", text, t: Date.now() }); });
      await writeTranscript(j);
    } else if (what === "nudge") { maybeAvatarTurn(j, { now: true }); }
    else if (what === "play") {
      const t = (j.getFlag("mta20", "seeking")?.turns ?? []).find(x => String(x.t) === b.dataset.t);
      if (t?.audio) await playTurn(t.audio);
    } else if (what === "voice") {
      if (this.voicing) return;
      const t = (j.getFlag("mta20", "seeking")?.turns ?? []).find(x => String(x.t) === b.dataset.t);
      if (!t) return;
      this.voicing = t.t; this.render();
      try {
        const audio = await voiceFor(t.text, game.actors.get(j.getFlag("mta20", "seeking")?.actorId));
        // Saved on the turn: every open Seeking window (the player's too) plays it.
        await save(j, x => { const y = x.turns.find(z => z.t === t.t); if (y) { y.audio = audio; y.voiced = Date.now(); } });
      } finally { this.voicing = null; this.render(); }
    }
    else if (what === "end") { await judge(j); }
    else if (what === "share") {
      await save(j, s => { s.verdict.passed = b.dataset.ok === "1"; s.verdict.shared = true; s.status = "done"; });
      await writeTranscript(j);
    } else if (what === "arete") { await raiseArete(j); }
  }
}

async function judge(j) {
  const s = j.getFlag("mta20", "seeking");
  const actor = game.actors.get(s.actorId);
  await save(j, { status: "ending" });
  if (!aiReady()) {
    await save(j, { verdict: { passed: false, reasoning: "No AI is set up in this browser, so there is no AI judgement: decide yourself whether the mage came through.", insight: "", shared: false } });
    return;
  }
  const res = await generateStructured({ system: [JUDGE], name: "seeking_judge", schema: JUDGE_SCHEMA, maxTokens: 700, light: false,
    context: avatarOf(actor).text, prompt: `${s.theme ? `Theme: ${s.theme}\n\n` : ""}${transcript(s, { notes: false })}` });
  await save(j, { verdict: { passed: !!res.data?.passed, reasoning: res.data?.reasoning ?? "", insight: res.data?.insight ?? "", shared: false } });
}

async function raiseArete(j) {
  const s = j.getFlag("mta20", "seeking"), a = game.actors.get(s.actorId);
  const cur = a.system.arete ?? 1, cost = cur * 8, xp = a.system.experience ?? {}, left = (xp.total ?? 0) - (xp.spent ?? 0);
  const { DialogV2 } = foundry.applications.api;
  const choice = await DialogV2.wait({ window: { title: `Raise Arete: ${a.name}`, icon: "fa-solid fa-arrow-up" }, classes: ["mta20", "mta-dialog"], rejectClose: false,
    content: `<p>Arete ${cur} → ${cur + 1} costs <b>${cost}</b> experience (current rating × 8). ${a.name} has <b>${left}</b> unspent.</p>`,
    buttons: [{ action: "spend", label: `Raise and spend ${cost}`, icon: "fa-solid fa-arrow-up", default: left >= cost },
      { action: "free", label: "Raise without spending", icon: "fa-solid fa-gift" }, { action: "cancel", label: "Cancel", icon: "fa-solid fa-xmark" }] });
  if (choice !== "spend" && choice !== "free") return;
  const upd = { "system.arete": cur + 1 };
  if (choice === "spend") { upd["system.experience.spent"] = (xp.spent ?? 0) + cost; upd["system.experience.log"] = `${xp.log ? `${xp.log}\n` : ""}${new Date().toLocaleDateString()}: −${cost} (Arete ${cur} → ${cur + 1}, after a Seeking)`; }
  await a.update(upd);
  await save(j, x => { x.verdict.raised = true; });
  ui.notifications.info(`${a.name}'s Arete is now ${cur + 1}.`);
}
