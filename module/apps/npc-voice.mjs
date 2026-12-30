/**
 * NPC voices: talk as a character, in their own voice (Storyteller only).
 *
 * Voice profile (flags.mta20.voice[provider] on the actor): a voice from the Voice provider's list, delivery notes
 * (accent, pace, attitude) and a speed. "Pick from description" lets the AI choose them from the character's type,
 * concept and biography; the Storyteller can change them and Preview. Profiles are kept per provider, because each
 * provider has its own voices. OpenAI and Google speak the delivery notes; with xAI the notes still shape the lines.
 *
 * Talk window: what the players said (and what the NPC wants), "Suggest lines" asks the AI for three short
 * in-character replies; Speak posts the line in chat as the character (Foundry shows it as a speech bubble over the
 * token) and plays it for the table, or for the Storyteller only. Lines can be typed too.
 * Opened from the Token HUD, the actor sheet's title bar, or game.mta20.npcTalk(actor or token).
 *
 * Voices are meant to be chosen while preparing, not at the table: the Voice panel on the character sheet (Biography
 * tab), and Cast voices (Actors sidebar) for a whole scene, folder or cast at once, with "Pick for everyone without a
 * voice". At the table the Talk window keeps the voice folded away; a character with no voice gets one picked
 * silently the first time they speak.
 *
 * Design a voice (ElevenLabs): a new voice made from a description of how the character sounds, kept in the
 * ElevenLabs voice library and used as the character's voice (VoiceDesignApp).
 *
 * Characters the AI creates (generator, builder, Build everything, tarot) get a voice straight away: autoVoice().
 */
import { generateStructured, aiReady, AiError } from "../ai/providers.mjs";
import { anyVoiceReady, voiceConfig, voiceOptions, voiceProviders, loadVoices, speak, designVoices, saveDesignedVoice, discardDesignedVoices, designProviders, VOICE_PROVIDERS } from "../ai/voice.mjs";
import { storeImage } from "../ai/images.mjs";
import { t } from "../i18n.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;
const DIR = "mta20-audio";
const plain = html => { const d = document.createElement("div"); d.innerHTML = html ?? ""; return d.textContent.replace(/\s+/g, " ").trim(); };

/* -------------------------------------------- */
/*  Voice profiles                              */
/* -------------------------------------------- */

/** Voices belong to the character: an unlinked token's actor uses its world actor's voice. */
const base = actor => actor?.isToken ? (game.actors.get(actor.id) ?? actor) : actor;
/**
 * Which voice: "voice" (the character's own, flags.mta20.voice) or "avatar" (a mage's Avatar, heard in Seekings,
 * flags.mta20.avatarVoice). Both are kept the same way.
 */
const FLAG = slot => slot === "avatar" ? "avatarVoice" : "voice";
/**
 * A character's voice: { provider, voice, notes, speed, sample }. Older profiles were kept per provider
 * ({ grok: {...} }); the first one whose provider has a key is used.
 */
export function voiceProfile(actor, slot = "voice") {
  const f = base(actor)?.getFlag("mta20", FLAG(slot));
  if (!f) return null;
  if (f.provider) return f.voice ? f : null;
  const ready = voiceProviders();
  const p = ready.find(k => f[k]?.voice) ?? Object.keys(f).find(k => f[k]?.voice);
  return p ? { provider: p, ...f[p] } : null;
}
async function saveProfile(actor, profile, slot = "voice") {
  const a = base(actor);
  if (a.getFlag("mta20", FLAG(slot))) await a.unsetFlag("mta20", FLAG(slot));
  return a.setFlag("mta20", FLAG(slot), profile);
}
const PL = p => VOICE_PROVIDERS[p]?.short ?? p;
/** Every voice from every provider with a key: { key: "provider:id", provider, id, label }. */
function allVoices() {
  return voiceProviders().flatMap(p => voiceOptions(p).map(v => ({ key: `${p}:${v.id}`, provider: p, id: v.id, label: v.label })));
}

function describe(actor, slot = "voice") {
  const id = actor.system?.identity ?? {};
  if (slot === "avatar") return `The Avatar of ${actor.name}: the mage's awakened higher self, the voice that speaks to them in dreams, visions and Seekings. ${id.essence ? `Its Essence is ${id.essence} (${ESSENCE_VOICE[String(id.essence).toLowerCase()] ?? "its own nature"}). ` : ""}It is not the mage and need not sound like them: it may be any age or gender, and is otherworldly, intimate and certain. The mage: ${actor.type}${id.concept ? `, ${id.concept}` : ""}${id.affiliation ? `, ${id.affiliation}` : ""}. ${plain(actor.system?.biography).slice(0, 600)}`;
  const bits = [actor.type, id.concept, id.affiliation, id.sect, id.nature && `Nature ${id.nature}`, id.demeanor && `Demeanor ${id.demeanor}`].filter(Boolean).join(", ");
  return `${actor.name}${bits ? ` (${bits})` : ""}. ${plain(actor.system?.biography).slice(0, 1200)}`;
}

const ESSENCE_VOICE = { dynamic: "restless, electric, quick to change", pattern: "orderly, patient, measured", primordial: "ancient, elemental, deep and slow", questing: "a wanderer, searching, riddling" };
const PROFILE_TASK = `# Task: choose a speaking voice for a character in a Mage: The Ascension game
From the character's description, pick the voice from the list that best fits their gender, age and manner, and write short delivery notes a voice actor could follow: accent or region if the description suggests one, pace, pitch, attitude and verbal habits.
- Respectful: an accent is a light touch, never a caricature.
- Notes: one or two sentences, under 220 characters.
- Speed: 0.85 (slow, heavy) to 1.15 (quick, nervous); 1 is normal.
- Sample: one line the character might say, in their voice, 8 to 20 words, spoken words only.
Return JSON: { "voice": "<company:voice id from the list>", "notes": "...", "speed": 1.0, "sample": "..." }`;
const PROFILE_SCHEMA = { type: "object", additionalProperties: false, required: ["voice", "notes", "speed", "sample"],
  properties: { voice: { type: "string" }, notes: { type: "string" }, speed: { type: "number" }, sample: { type: "string" } } };

/**
 * Voices already spoken by others in this character's story: the actors in its folder, on the scenes it has tokens on,
 * on the scene being viewed, and the players' characters. Two characters shouldn't sound alike. Returns "provider:id"s.
 */
export function voicesInUse(actor) {
  const a = base(actor), near = new Set();
  if (a?.folder) for (const x of a.folder.contents ?? []) near.add(x);
  const scenes = new Set([canvas?.scene, ...game.scenes.filter(sc => sc.tokens.some(t => t.actorId === a?.id))].filter(Boolean));
  for (const sc of scenes) for (const t of sc.tokens) if (t.actor) near.add(base(t.actor));
  for (const x of game.actors) if (x.hasPlayerOwner) near.add(x);
  near.delete(a);
  return new Set([...near].map(x => voiceProfile(x)).filter(p => p?.voice).map(p => `${p.provider}:${p.voice}`));
}

/** Let the AI choose a voice, notes and speed from the character's description (one nobody else in the story uses). */
export async function pickProfile(actor, { slot = "voice" } = {}) {
  if (!aiReady()) throw new AiError(t("MTA20.NpcVoice.Error.NeedsAi"), { kind: "config" });
  const providers = voiceProviders();
  if (!providers.length) throw new AiError(t("MTA20.NpcVoice.Error.NoKeys"), { kind: "config" });
  // xAI and ElevenLabs list their voices (with gender, and for ElevenLabs accents); load them once.
  for (const p of providers) {
    if ((p === "grok" && !voiceOptions(p).some(v => /\((male|female)\)/i.test(v.label))) || (p === "elevenlabs" && !voiceOptions(p).length)) await loadVoices(p).catch(() => null);
  }
  const list = allVoices();
  if (!list.length) throw new AiError(t("MTA20.NpcVoice.Error.NoVoicesLoaded"), { kind: "config" });
  const acts = providers.filter(p => VOICE_PROVIDERS[p].instructions).map(PL);
  const taken = slot === "voice" ? voicesInUse(actor) : new Set();
  const free = list.filter(v => !taken.has(v.key));
  const res = await generateStructured({ system: [PROFILE_TASK], name: "voice_profile", schema: PROFILE_SCHEMA, maxTokens: 800, light: true,
    context: `Voices available, as "company:voice" ids. ${acts.length ? `${acts.join(" and ")} act out the delivery notes (accent, mood); prefer them when an accent matters. ` : ""}ElevenLabs voices carry their own accents in their labels.${taken.size && free.length ? " Voices other characters in this story already use are left out: this character must sound like no one else." : ""}\n${(free.length ? free : list).map(v => `- ${v.key}: ${PL(v.provider)} · ${v.label}`).join("\n")}`,
    prompt: `${slot === "avatar" ? "Speaker" : "Character"}: ${describe(actor, slot)}` });
  const d = res.data ?? {};
  const pool = free.length ? free : list;
  let hit = pool.find(v => v.key === d.voice) ?? pool.find(v => v.id === d.voice);
  // Asked for a taken voice anyway: the nearest free one of the same kind: the same gender where the labels say
  // (xAI "(male)", OpenAI "(male, deep…)", ElevenLabs "(female, young…)"), from the same company where possible.
  if (!hit) hit = nearestVoice(list.find(v => v.key === d.voice || v.id === d.voice), pool);
  const profile = { provider: hit.provider, voice: hit.id, notes: String(d.notes ?? "").slice(0, 300), speed: Math.max(0.7, Math.min(1.3, Number(d.speed) || 1)), sample: String(d.sample ?? "") };
  await saveProfile(actor, profile, slot);
  return profile;
}

/** A voice's gender from its label, any provider's style ("(male)", "(male, deep)", "(female, young, British)"), or "". */
export const voiceGender = label => String(label ?? "").match(/\(\s*(male|female)\b/i)?.[1]?.toLowerCase() ?? "";
/** The best stand-in from `pool` for a wanted voice: same gender and company, then same gender, then same company, then the first. */
export function nearestVoice(want, pool) {
  const g = voiceGender(want?.label), same = v => v.provider === want?.provider;
  const byGender = g ? (pool.find(v => voiceGender(v.label) === g && same(v)) ?? pool.find(v => voiceGender(v.label) === g)) : null;
  return byGender ?? (want ? pool.find(same) : null) ?? pool[0];
}

/** The profile to speak with: the saved one, else a new one picked by the AI, else the narrator voice. */
export async function profileFor(actor) {
  const saved = voiceProfile(actor);
  if (saved?.voice) return saved;
  if (aiReady()) { try { return await pickProfile(actor); } catch (err) { console.warn("mta20 | voice profile", err); } }
  const cfg = voiceConfig();
  return { provider: cfg.provider, voice: cfg.voice, notes: "", speed: cfg.speed };
}

/* -------------------------------------------- */
/*  The voice editor (sheet, casting, Talk)     */
/* -------------------------------------------- */

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
/** A short label for a profile: "luna · 0.95". */
export function profileLabel(actor, slot = "voice") {
  const p = voiceProfile(actor, slot);
  if (!p?.voice) return t("MTA20.NpcVoice.NotChosen");
  const v = voiceOptions(p.provider).find(o => o.id === p.voice);
  return `${PL(p.provider)} · ${v?.label ?? p.voice}${p.speed && p.speed !== 1 ? ` · ${p.speed}` : ""}`;
}

/**
 * Voice controls for one actor, built into `container`: voice, speed, manner of speaking, Pick from description,
 * Preview. Changes save at once. `compact` gives one row (for the casting list).
 */
export function mountVoiceEditor(actor, container, { compact = false, onChange = null, slot = "voice" } = {}) {
  const draw = () => {
    const providers = voiceProviders();
    if (!providers.length) { container.innerHTML = `<p class="mta-hint">${t("MTA20.NpcVoice.Editor.NoKeyHint")}</p>`; return; }
    const p = voiceProfile(actor, slot) ?? {};
    const cur = p.voice ? `${p.provider}:${p.voice}` : "";
    const groups = providers.map(pr => {
      const list = voiceOptions(pr);
      const items = (cur.startsWith(`${pr}:`) && !list.some(v => v.id === p.voice) ? [{ id: p.voice, label: p.voice }, ...list] : list)
        .map(v => `<option value="${esc(`${pr}:${v.id}`)}" ${`${pr}:${v.id}` === cur ? "selected" : ""}>${esc(v.label)}</option>`).join("");
      return `<optgroup label="${esc(VOICE_PROVIDERS[pr].label)}">${items || `<option disabled>${t("MTA20.NpcVoice.Editor.ReloadOption")}</option>`}</optgroup>`;
    }).join("");
    const cfg = { def: VOICE_PROVIDERS[p.provider] ?? VOICE_PROVIDERS[providers[0]] };
    const opts = groups;
    container.innerHTML = `<div class="mta-voice-editor ${compact ? "compact" : ""}">
      <div class="mta-voice-row">
        <select data-v="voice" data-tooltip="${t("MTA20.NpcVoice.Editor.Voice")}">${p.voice ? "" : `<option value="">${t("MTA20.NpcVoice.Editor.NoVoiceOption")}</option>`}${opts}</select>
        <input data-v="speed" type="number" min="0.5" max="2" step="0.05" value="${p.speed ?? 1}" data-tooltip="${t("MTA20.NpcVoice.Editor.Speed")}"/>
        <a class="mta-voice-act mta-ai mta-ai-icon" data-v="preview" data-tooltip="${t("MTA20.NpcVoice.Editor.Preview")}"><i class="fa-solid fa-volume-high"></i></a>
        ${aiReady() ? `<a class="mta-voice-act mta-ai mta-ai-icon" data-v="pick" data-tooltip="${t(slot === "avatar" ? "MTA20.NpcVoice.Editor.PickAvatar" : "MTA20.NpcVoice.Editor.Pick")}"><i class="fa-solid fa-wand-magic-sparkles"></i></a>` : ""}
        ${designProviders().length ? `<a class="mta-voice-act mta-ai mta-ai-icon" data-v="design" data-tooltip="${t(slot === "avatar" ? "MTA20.NpcVoice.Editor.DesignAvatar" : "MTA20.NpcVoice.Editor.Design")}"><i class="fa-solid fa-user-pen"></i></a>` : ""}
      </div>
      ${compact ? "" : `<textarea data-v="notes" rows="2" placeholder="${t(slot === "avatar" ? "MTA20.NpcVoice.Editor.NotesPlaceholderAvatar" : "MTA20.NpcVoice.Editor.NotesPlaceholder")}">${esc(p.notes ?? "")}</textarea>
      ${cfg.def.instructions ? "" : `<p class="mta-hint">${t(slot === "avatar" ? "MTA20.NpcVoice.Editor.NotActedAvatar" : "MTA20.NpcVoice.Editor.NotActed", { provider: esc(cfg.def.label) })}</p>`}`}
    </div>`;
    const q = s => container.querySelector(`[data-v=${s}]`);
    const save = async () => {
      const prev = voiceProfile(actor, slot) ?? {};
      const [provider, ...rest] = q("voice").value.split(":");
      if (!provider) return;
      await saveProfile(actor, { ...prev, provider, voice: rest.join(":"), speed: Math.max(0.5, Math.min(2, Number(q("speed").value) || 1)),
        ...(q("notes") ? { notes: q("notes").value.trim() } : {}) }, slot);
      onChange?.();
    };
    for (const s of ["voice", "speed", "notes"]) q(s)?.addEventListener("change", save);
    q("preview").addEventListener("click", async ev => {
      ev.preventDefault();
      const icon = ev.currentTarget.querySelector("i"); icon.className = "fa-solid fa-spinner fa-spin";
      try {
        const pr = voiceProfile(actor, slot)?.voice ? voiceProfile(actor, slot) : slot === "avatar" ? await pickProfile(actor, { slot }) : await profileFor(actor);
        const { blob } = await speak(pr.sample || t(slot === "avatar" ? "MTA20.NpcVoice.SampleAvatar" : "MTA20.NpcVoice.Sample", { name: actor.name }), { provider: pr.provider, voice: pr.voice, notes: pr.notes, speed: pr.speed });
        const url = URL.createObjectURL(blob); const a = new Audio(url); a.onended = () => URL.revokeObjectURL(url); await a.play();
      } catch (err) { ui.notifications.error(err.message); }
      draw(); onChange?.();
    });
    q("design")?.addEventListener("click", ev => {
      ev.preventDefault();
      new VoiceDesignApp(actor, { slot, onDone: () => { draw(); onChange?.(); } }).render(true);
    });
    q("pick")?.addEventListener("click", async ev => {
      ev.preventDefault();
      ev.currentTarget.querySelector("i").className = "fa-solid fa-spinner fa-spin";
      try { await pickProfile(actor, { slot }); } catch (err) { ui.notifications.error(err.message); }
      draw(); onChange?.();
    });
  };
  draw();
}

/* -------------------------------------------- */
/*  Casting voices for many characters          */
/* -------------------------------------------- */

export class VoiceCastApp extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "mta20-voice-cast", classes: ["mta20", "mta-voice-cast"],
    window: { title: "MTA20.NpcVoice.Cast.Title", icon: "fa-solid fa-microphone-lines", resizable: true },
    position: { width: 640, height: 620 }
  };
  constructor(options = {}) { super(options); this.filter = canvas?.scene?.tokens?.size ? "scene" : "npcs"; this.working = ""; }

  /** The actors for the chosen filter. */
  #actors() {
    const all = game.actors.contents;
    if (this.filter === "scene") return [...new Map((canvas?.scene?.tokens?.contents ?? []).filter(t => t.actor).map(t => [t.actor.id, base(t.actor)])).values()];
    if (this.filter === "npcs") return all.filter(a => !a.hasPlayerOwner);
    if (this.filter === "all") return all;
    return all.filter(a => a.folder?.id === this.filter);
  }

  async _renderHTML() {
    const folders = game.folders.filter(f => f.type === "Actor");
    const actors = this.#actors().sort((a, b) => a.name.localeCompare(b.name));
    const missing = actors.filter(a => !voiceProfile(a)?.voice).length;
    const el = document.createElement("div");
    el.className = "mta-voice-cast-body";
    el.innerHTML = `<div class="mta-form-row">
        <label class="grow">${t("MTA20.NpcVoice.Cast.Show")} <select data-filter>
          <option value="scene" ${this.filter === "scene" ? "selected" : ""}>${t("MTA20.NpcVoice.Cast.FilterScene")}</option>
          <option value="npcs" ${this.filter === "npcs" ? "selected" : ""}>${t("MTA20.NpcVoice.Cast.FilterNpcs")}</option>
          <option value="all" ${this.filter === "all" ? "selected" : ""}>${t("MTA20.NpcVoice.Cast.FilterAll")}</option>
          ${folders.map(f => `<option value="${f.id}" ${this.filter === f.id ? "selected" : ""}>${t("MTA20.NpcVoice.Cast.FilterFolder", { name: esc(f.name) })}</option>`).join("")}
        </select></label>
        ${aiReady() ? `<button type="button" class="mta-btn mta-ai" data-all ${missing && !this.working ? "" : "disabled"}><i class="fa-solid fa-wand-magic-sparkles"></i> ${t("MTA20.NpcVoice.Cast.PickAll", { n: missing })}</button>` : ""}
      </div>
      <p class="mta-hint">${this.working || t("MTA20.NpcVoice.Cast.Hint")}</p>
      <ol class="mta-voice-cast-list">${actors.map(a => `<li data-actor="${a.id}"><img src="${esc(a.img)}" alt=""/><span class="name">${esc(a.name)}<small>${esc(a.system?.identity?.concept ?? a.type)}</small></span><div class="ed"></div></li>`).join("") || `<li class="empty">${t("MTA20.NpcVoice.Cast.Empty")}</li>`}</ol>`;
    return el;
  }
  _replaceHTML(result, content) {
    content.replaceChildren(result);
    result.querySelector("[data-filter]")?.addEventListener("change", ev => { this.filter = ev.target.value; this.render(); });
    for (const li of result.querySelectorAll("li[data-actor]")) {
      const actor = game.actors.get(li.dataset.actor);
      mountVoiceEditor(actor, li.querySelector(".ed"), { compact: true });
    }
    result.querySelector("[data-all]")?.addEventListener("click", () => this.#pickAll());
  }
  async #pickAll() {
    const todo = this.#actors().filter(a => !voiceProfile(a)?.voice);
    // One text request per character: said before it runs (paid AI only when asked).
    if (todo.length > 1 && !(await foundry.applications.api.DialogV2.confirm({ window: { title: t("MTA20.NpcVoice.Cast.PickAllTitle") }, rejectClose: false,
      content: `<p>${t("MTA20.NpcVoice.Cast.PickAllConfirm", { n: todo.length })}</p>` }))) return;
    for (const [i, a] of todo.entries()) {
      this.working = t("MTA20.NpcVoice.Cast.Working", { i: i + 1, n: todo.length, name: a.name }); await this.render();
      try { await pickProfile(a); } catch (err) { ui.notifications.error(`${a.name}: ${err.message}`); break; }
    }
    this.working = ""; this.render();
  }
}
export const voiceCast = () => game.user.isGM ? new VoiceCastApp().render({ force: true }) : ui.notifications.warn(t("MTA20.NpcVoice.Warn.GmCast"));

/* -------------------------------------------- */
/*  Speaking                                    */
/* -------------------------------------------- */

/**
 * Say a line as a character: post it in chat (in character, with the token as speaker so a speech bubble shows),
 * and play it in the character's voice for the table (or the Storyteller only).
 */
export async function speakAs(actor, text, { token = null, table = true, chat = true } = {}) {
  const line = String(text ?? "").trim();
  if (!line) return;
  let src = null;
  if (anyVoiceReady()) {
    const p = await profileFor(actor);
    const { blob, ext } = await speak(line, { provider: p.provider, voice: p.voice, notes: p.notes, speed: p.speed });
    const name = `${actor.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 24)}-${Date.now().toString(36)}.${ext}`;
    src = await storeImage(blob, DIR, name);
  }
  if (chat) {
    const tok = token ?? actor.getActiveTokens?.()[0]?.document ?? null;
    await ChatMessage.implementation.create({
      speaker: ChatMessage.implementation.getSpeaker({ actor, token: tok }),
      content: `<p>${foundry.utils.escapeHTML(line)}</p>`,
      style: CONST.CHAT_MESSAGE_STYLES.IC,
      whisper: table ? [] : ChatMessage.implementation.getWhisperRecipients("GM").map(u => u.id),
      flags: { mta20: { kind: "npc-line", ...(src ? { audio: { src } } : {}) } }
    });
  }
  if (src) play(src, table);
  return src;
}

function play(src, everyone) {
  let volume = 0.9;
  try { volume = Math.max(0.2, game.settings.get("core", "globalInterfaceVolume") ?? 0.9); } catch { /* default */ }
  return foundry.audio.AudioHelper.play({ src, volume, autoplay: true, loop: false }, everyone);
}

/* -------------------------------------------- */
/*  Suggested lines                             */
/* -------------------------------------------- */

const LINES_TASK = `# Task: suggest what a character says next in a Mage: The Ascension game
You help the Storyteller voice a character live at the table. Write three different things the character could say next, in their own voice and manner, in reply to what just happened.
- Each reply is spoken words only: no quotation marks, no stage directions, no narration, no game terms.
- One or two sentences each (at most 40 words), natural speech. Make the three replies differ in approach (for example open, guarded, hostile), all in character.
- Follow the Storyteller's aim when one is given. Keep to what the character could know.
- Never spell an accent phonetically; let the words and rhythm carry the character.
Return JSON: { "lines": ["...", "...", "..."] }`;
const LINES_SCHEMA = { type: "object", additionalProperties: false, required: ["lines"], properties: { lines: { type: "array", items: { type: "string" } } } };

/** Recent in-character chat and narration on this scene, oldest first. */
function recentTalk(limit = 10) {
  const sceneId = canvas?.scene?.id;
  return game.messages.contents.filter(m => {
    const f = m.flags?.mta20 ?? {};
    if (f.kind === "prose") return true;
    return (m.style === CONST.CHAT_MESSAGE_STYLES.IC || f.kind === "npc-line") && (!m.speaker?.scene || m.speaker.scene === sceneId);
  }).slice(-limit).map(m => `${m.flags?.mta20?.kind === "prose" ? "Narration" : (m.speaker?.alias || "Someone")}: ${plain(m.content).slice(0, 400)}`);
}

export async function suggestLines(actor, { heard = "", aim = "" } = {}) {
  const p = voiceProfile(actor);
  const sc = canvas?.scene;
  const res = await generateStructured({ system: [LINES_TASK], name: "npc_lines", schema: LINES_SCHEMA, maxTokens: 1200, light: true,
    context: [`Character: ${describe(actor)}`, p?.notes ? `Manner of speaking: ${p.notes}` : "",
      sc ? `Scene: ${sc.navName || sc.name}${sc.getFlag("mta20", "builder")?.prompt ? `. ${sc.getFlag("mta20", "builder").prompt}` : ""}` : "",
      `Recent talk and narration (oldest first):\n${recentTalk().join("\n") || "none"}`].filter(Boolean).join("\n\n"),
    prompt: `${heard ? `What just happened / what was said to ${actor.name}: ${heard}` : `${actor.name} speaks next.`}${aim ? `\nStoryteller's aim for the reply: ${aim}` : ""}` });
  return (res.data?.lines ?? []).map(l => String(l).trim().replace(/^["“]|["”]$/g, "")).filter(Boolean).slice(0, 3);
}

/* -------------------------------------------- */
/*  The Talk window                             */
/* -------------------------------------------- */

export class NpcTalkApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ["mta20", "mta-npc-talk"], tag: "form",
    window: { icon: "fa-solid fa-comment-dots", resizable: true },
    position: { width: 520, height: "auto" },
    form: { submitOnChange: false, closeOnSubmit: false },
    actions: { suggest: NpcTalkApp.#onSuggest, say: NpcTalkApp.#onSay, sayTyped: NpcTalkApp.#onSayTyped }
  };
  static PARTS = { body: { template: "systems/mta20/templates/apps/npc-talk.hbs" } };

  constructor(actor, token = null, options = {}) {
    super({ id: `mta20-npc-talk-${actor.id}`, ...options });
    this.actor = actor; this.token = token; this.lines = []; this.status = ""; this.working = ""; this.heard = ""; this.aim = ""; this.typed = "";
    this.table = !(token?.hidden);
  }
  get title() { return t("MTA20.NpcVoice.Talk.Title", { name: this.actor.name }); }

  async _prepareContext() {
    const cfg = voiceConfig();
    const p = voiceProfile(this.actor) ?? {};
    const list = voiceOptions(cfg.provider);
    return {
      actor: this.actor, img: this.actor.img, concept: this.actor.system?.identity?.concept ?? "",
      voiceReady: anyVoiceReady(), aiReady: aiReady(), providerLabel: cfg.def?.label ?? "",
      voiceLabel: profileLabel(this.actor), hasProfile: !!p.voice,
      lines: this.lines, status: this.status, heard: this.heard, aim: this.aim, typed: this.typed, table: this.table,
      busy: !!this.working, suggesting: this.working === "suggest", speaking: this.working === "say"
    };
  }

  _onRender() {
    const el = this.element;
    const head = el.querySelector(".mta-npc-head img");
    if (head) import("./living-portrait.mjs").then(m => m.mountLivingPortrait(this.actor, head, { button: false }));
    const box = el.querySelector("[data-voice-editor]");
    if (box) mountVoiceEditor(this.actor, box, { onChange: () => { const s = el.querySelector("[data-voice-label]"); if (s) s.textContent = profileLabel(this.actor); } });
    const keep = () => {
      this.heard = el.querySelector("[name=heard]")?.value ?? "";
      this.aim = el.querySelector("[name=aim]")?.value ?? "";
      this.typed = el.querySelector("[name=typed]")?.value ?? "";
      this.table = el.querySelector("[name=table]")?.checked ?? this.table;
    };
    el.querySelectorAll("input, textarea, select").forEach(i => i.addEventListener("change", keep));
  }
  #busy(msg, kind) { this.status = msg; this.working = kind; return this.render(); }
  #done() { this.status = ""; this.working = ""; return this.render(); }
  #fail(err) { this.#done(); ui.notifications.error(err.message); }

  static async #onSuggest() {
    try {
      this.heard = this.element.querySelector("[name=heard]").value.trim();
      this.aim = this.element.querySelector("[name=aim]").value.trim();
      if (this.working) return;
      await this.#busy(t("MTA20.NpcVoice.Talk.Thinking", { name: this.actor.name }), "suggest");
      this.lines = await suggestLines(this.actor, { heard: this.heard, aim: this.aim });
      this.#done();
    } catch (err) { this.#fail(err); }
  }
  async #say(text) {
    try {
      if (this.working) return;
      this.table = this.element.querySelector("[name=table]").checked;
      await this.#busy(t(voiceProfile(this.actor)?.voice ? "MTA20.NpcVoice.Talk.Speaking" : "MTA20.NpcVoice.Talk.ChoosingAndSpeaking"), "say");
      await speakAs(this.actor, text, { token: this.token, table: this.table });
      this.#done();
    } catch (err) { this.#fail(err); }
  }
  static #onSay(event, target) { return this.#say(this.lines[Number(target.dataset.index)]); }
  static async #onSayTyped() {
    const line = this.element.querySelector("[name=typed]").value.trim();
    if (!line) return;
    this.typed = "";
    return this.#say(line);
  }
}

/** Open the Talk window for an actor or token (Storyteller only). */
export function npcTalk(target) {
  if (!game.user.isGM) return ui.notifications.warn(t("MTA20.NpcVoice.Warn.GmTalk"));
  const token = target?.documentName === "Token" ? target : target?.document?.documentName === "Token" ? target.document : null;
  const actor = token?.actor ?? target;
  if (!actor?.documentName) return ui.notifications.warn(t("MTA20.NpcVoice.Warn.SelectToken"));
  const id = `mta20-npc-talk-${actor.id}`;
  const open = foundry.applications.instances.get(id);
  if (open) return open.render({ force: true });
  return new NpcTalkApp(actor, token).render({ force: true });
}

/* -------------------------------------------- */
/*  Entry points and replay                     */
/* -------------------------------------------- */

export function registerNpcVoice() {
  // Cast voices button in the Actors sidebar (Storyteller, with a voice provider set up).
  Hooks.on("renderActorDirectory", (app, html) => {
    const root = html?.nodeType === 1 ? html : html[0];
    if (!game.user.isGM || !anyVoiceReady()) return root?.querySelector(".mta-voicecast-btn")?.remove();
    if (root.querySelector(".mta-voicecast-btn")) return;
    const btn = document.createElement("button");
    btn.type = "button"; btn.className = "mta-voicecast-btn mta-ai";
    btn.innerHTML = `<i class="fa-solid fa-microphone-lines"></i> ${t("MTA20.NpcVoice.Cast.Button")}`;
    btn.addEventListener("click", () => voiceCast());
    (root.querySelector(".mta-ledger-btn") ?? root.querySelector(".header-actions") ?? root.querySelector(".directory-header"))?.after(btn);
  });
  Hooks.on("renderTokenHUD", (hud, html) => {
    if (!game.user.isGM || !(aiReady() || anyVoiceReady())) return;
    const doc = hud.object?.document; if (!doc?.actor) return;
    const root = html?.nodeType === 1 ? html : html[0];
    const col = root.querySelector(".col.right") ?? root.querySelector(".right");
    if (!col || col.querySelector(".mta-talk-btn")) return;
    const b = document.createElement("button");
    b.type = "button"; b.className = "control-icon mta-talk-btn mta-ai mta-ai-icon"; b.dataset.tooltip = t("MTA20.NpcVoice.Talk.HudTooltip");
    b.innerHTML = `<i class="fa-solid fa-comment-dots"></i>`;
    b.addEventListener("click", ev => { ev.preventDefault(); ev.stopPropagation(); npcTalk(doc); });
    col.append(b);
  });
  // A spoken line keeps a small play button, for replaying it (on this computer).
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const src = message.getFlag("mta20", "kind") === "npc-line" && message.getFlag("mta20", "audio")?.src;
    if (!src) return;
    const content = html.querySelector(".message-content");
    if (!content || content.querySelector(".mta-line-play")) return;
    const a = document.createElement("a");
    a.className = "mta-line-play"; a.dataset.tooltip = t("MTA20.NpcVoice.PlayAgain");
    a.innerHTML = `<i class="fa-solid fa-volume-high"></i>`;
    a.addEventListener("click", ev => { ev.preventDefault(); ev.stopPropagation(); play(src, false); });
    content.querySelector("p")?.append(a);
  });
}

/* -------------------------------------------- */
/*  Designing a voice (ElevenLabs)              */
/* -------------------------------------------- */

const DESIGN_TASK = `# Task: describe a speaking voice for a voice designer
From the character's description, write the voice the way a casting note would: gender, age, accent or region (a light, respectful touch, never a caricature), pitch, texture (e.g. raspy, breathy, smooth), pace, and the attitude it carries. Say nothing about looks or story; only how the voice sounds.
- Description: 2 or 3 sentences, 120 to 400 characters.
- Sample: something the character might say, in their manner, 25 to 45 words (at least 120 characters), spoken words only, no stage directions.
Return JSON: { "description": "...", "sample": "..." }`;
const DESIGN_SCHEMA = { type: "object", additionalProperties: false, required: ["description", "sample"],
  properties: { description: { type: "string" }, sample: { type: "string" } } };

/**
 * Design a voice: an AI-written description of how the character sounds (editable), ElevenLabs makes a few voices,
 * the Storyteller listens and keeps one. It is saved in the ElevenLabs voice library and becomes the character's voice.
 */
export class VoiceDesignApp extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    classes: ["mta20", "mta-voice-design"],
    window: { title: "MTA20.NpcVoice.Design.Title", icon: "fa-solid fa-user-pen", resizable: true },
    position: { width: 520, height: "auto" }
  };
  constructor(actor, { onDone = null, slot = "voice", ...options } = {}) {
    super({ ...options, id: `mta20-voice-design-${base(actor).id}-${slot}` });
    this.actor = base(actor); this.onDone = onDone; this.slot = slot;
    const d = this.actor.getFlag("mta20", FLAG(slot))?.designed ?? {};
    this.description = d.description ?? ""; this.sample = d.sample ?? "";
    this.previews = []; this.working = ""; this.error = "";
  }
  get title() { return t("MTA20.NpcVoice.Design.TitleFor", { who: this.who }); }
  get who() { return this.slot === "avatar" ? t("MTA20.NpcVoice.Design.Avatar", { name: this.actor.name }) : this.actor.name; }

  async _renderHTML() {
    const el = document.createElement("div");
    el.className = "mta-voice-design-body";
    const busy = this.working ? `<p class="mta-hint"><i class="fa-solid fa-spinner fa-spin"></i> ${esc(this.working)}</p>` : "";
    el.innerHTML = `
      <p class="mta-hint">${t("MTA20.NpcVoice.Design.Hint")}</p>
      <label>${t("MTA20.NpcVoice.Design.HowSounds", { who: esc(this.who) })}
        <textarea data-d="description" rows="4" placeholder="${t("MTA20.NpcVoice.Design.DescriptionPlaceholder")}">${esc(this.description)}</textarea></label>
      <label>${t("MTA20.NpcVoice.Design.SampleLabel")} <span class="mta-hint">${t("MTA20.NpcVoice.Design.SampleHint")}</span>
        <textarea data-d="sample" rows="3">${esc(this.sample)}</textarea></label>
      <div class="mta-voice-design-btns">
        ${aiReady() ? `<button type="button" class="mta-ai" data-a="write" ${this.working ? "disabled" : ""}><i class="fa-solid fa-wand-magic-sparkles"></i> ${t(this.slot === "avatar" ? "MTA20.NpcVoice.Design.WriteAvatar" : "MTA20.NpcVoice.Design.Write")}</button>` : ""}
        <button type="button" class="mta-btn active mta-ai" data-a="design" ${this.working ? "disabled" : ""}><i class="fa-solid fa-microphone-lines"></i> ${t(this.previews.length ? "MTA20.NpcVoice.Design.MakeNew" : "MTA20.NpcVoice.Design.Make")}</button>
      </div>
      ${busy}${this.error ? `<p class="mta-warn">${esc(this.error)}</p>` : ""}
      ${this.previews.length ? `<ol class="mta-voice-previews">${this.previews.map((p, i) => `
        <li><span>${t("MTA20.NpcVoice.Design.VoiceN", { n: i + 1 })}</span><audio controls preload="auto" src="${p.url}"></audio>
          <button type="button" data-a="keep" data-i="${i}" ${this.working ? "disabled" : ""}><i class="fa-solid fa-check"></i> ${t("MTA20.NpcVoice.Design.Keep")}</button></li>`).join("")}</ol>` : ""}`;
    return el;
  }
  _replaceHTML(result, content) {
    content.replaceChildren(result);
    const q = s => content.querySelector(`[data-d=${s}]`);
    for (const k of ["description", "sample"]) q(k)?.addEventListener("input", ev => { this[k] = ev.target.value; });
    content.querySelector("[data-a=write]")?.addEventListener("click", () => this.#write());
    content.querySelector("[data-a=design]")?.addEventListener("click", () => this.#design());
    content.querySelectorAll("[data-a=keep]").forEach(b => b.addEventListener("click", () => this.#keep(Number(b.dataset.i))));
  }
  async #run(label, fn) {
    this.working = label; this.error = ""; this.render();
    try { await fn(); } catch (err) { this.error = err.message; }
    this.working = ""; this.render();
  }
  #write() { return this.#run(t("MTA20.NpcVoice.Design.Writing"), () => this.#writeNow()); }
  async #writeNow() { Object.assign(this, await writeDesign(this.actor, this.slot)); }
  #design() {
    return this.#run(t("MTA20.NpcVoice.Design.Making"), async () => {
      if (!this.description.trim() && aiReady()) { this.working = t("MTA20.NpcVoice.Design.WritingThenMaking"); this.render(); await this.#writeNow(); }
      this.#forget();
      const { text, previews, provider } = await designVoices(this.description, { text: this.sample, name: this.who });
      this.previews = previews; this.designedWith = provider;
      if (!this.sample.trim()) this.sample = text;
    });
  }
  #keep(i) {
    const pick = this.previews[i];
    if (!pick) return;
    return this.#run(t("MTA20.NpcVoice.Design.Saving"), async () => {
      const provider = this.designedWith ?? "elevenlabs";
      const voice = await saveDesignedVoice({ name: this.who, description: this.description, id: pick.id, rejected: this.previews.filter(p => p !== pick).map(p => p.id), provider });
      this.previews = this.previews.filter(p => p !== pick);   // the others are gone now; nothing left to discard
      URL.revokeObjectURL(pick.url);
      this.kept = true;
      const prev = voiceProfile(this.actor, this.slot) ?? {};
      await saveProfile(this.actor, { ...prev, provider, voice, speed: prev.speed ?? 1, notes: prev.notes ?? "",
        sample: prev.sample || this.sample.split(/(?<=[.!?])\s/)[0], designed: { description: this.description, sample: this.sample } }, this.slot);
      ui.notifications.info(t("MTA20.NpcVoice.Design.Saved", { who: this.who }));
      this.onDone?.();
      this.close();
    });
  }
  /** Let go of the previews; Google's (stored voices) are deleted unless one was just kept. */
  #forget() {
    for (const p of this.previews) URL.revokeObjectURL(p.url);
    if (!this.kept) discardDesignedVoices(this.designedWith, this.previews.map(p => p.id));
    this.previews = []; this.kept = false;
  }
  static writeNow(actor) { return writeDesign(actor); }
  _onClose(options) { super._onClose(options); this.#forget(); }
}

/** The AI's casting note for a designed voice: { description, sample }. */
async function writeDesign(actor, slot = "voice") {
  const p = voiceProfile(actor, slot);
  const res = await generateStructured({ system: [DESIGN_TASK], name: "voice_design", schema: DESIGN_SCHEMA, maxTokens: 700, light: true,
    prompt: `${slot === "avatar" ? "Speaker" : "Character"}: ${describe(actor, slot)}${p?.notes ? `\nManner of speaking: ${p.notes}` : ""}` });
  return { description: String(res.data?.description ?? "").trim(), sample: String(res.data?.sample ?? "").trim() };
}

/**
 * Give a newly created character a voice (Storyteller only), as set in Configure AI Assistant → Voice:
 *  - "pick": the AI chooses a voice from the providers' lists and writes delivery notes (accent, pace, attitude),
 *    which OpenAI and Google act out.
 *  - "design": a new ElevenLabs voice from an AI-written description (the first one ElevenLabs makes is kept; Design
 *    a voice on the sheet makes others), with the description as its notes. Without an ElevenLabs key: "pick".
 * A character that already has a voice is left alone. Returns the profile, or null.
 */
export async function autoVoice(actor) {
  const a = base(actor);
  if (!a || !game.user.isGM || !aiReady() || !voiceProviders().length || voiceProfile(a)?.voice) return null;
  let mode = "pick";
  try { mode = game.settings.get("mta20", "aiVoiceForNew") || "pick"; } catch { /* default */ }
  if (mode === "off") return null;
  if (mode === "design" && designProviders().length) {
    try {
      const { description, sample } = await writeDesign(a);
      const { previews, provider } = await designVoices(description, { text: sample, name: a.name });
      const voice = await saveDesignedVoice({ name: a.name, description, id: previews[0].id, rejected: previews.slice(1).map(p => p.id), provider });
      for (const p of previews) URL.revokeObjectURL(p.url);
      const profile = { provider, voice, speed: 1, notes: description.slice(0, 300),
        sample: sample.split(/(?<=[.!?])\s/)[0], designed: { description, sample } };
      await saveProfile(a, profile);
      return profile;
    } catch (err) {
      // Said, not silent: the design failed, so a voice is picked from the lists instead.
      console.warn(`mta20 | designing a voice for ${a.name}; picking one instead`, err);
      ui.notifications?.warn(t("MTA20.NpcVoice.Design.FailedPicking", { name: a.name, message: err.message }));
    }
  }
  return pickProfile(a);
}
