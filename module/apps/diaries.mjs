/**
 * Character diaries: after a session, a short first-person diary entry for each player character, in their own
 * voice and from their own point of view (Storyteller starts it; the owners read it).
 *  - Built only from what that character's player could see in chat: public messages and whispers to them. The
 *    Storyteller's private lines never reach a diary.
 *  - Shaped by the character: concept, Nature, Demeanor, Essence, affiliation and the start of their biography.
 *  - Saved as a new page per session in the character's own diary ("Diary: <name>", in a "Diaries" folder), which
 *    the character's owners can see and the other players can't.
 *  - Optionally read aloud in the character's own voice (their voice profile): the audio is made once and the owner
 *    gets a whispered card with Play.
 * Started from the session recap card ("Write diaries") or game.mta20.diaries().
 */
import { generateStructured, aiReady, AiError } from "../ai/providers.mjs";
import { anyVoiceReady, speak } from "../ai/voice.mjs";
import { storeImage, canUpload } from "../ai/images.mjs";
import { cardText } from "./narrate.mjs";
import { t } from "../i18n.mjs";

const FOLDER = "Diaries";
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const plain = html => { const d = document.createElement("div"); d.innerHTML = html ?? ""; return d.textContent.replace(/\s+/g, " ").trim(); };
const owners = actor => game.users.filter(u => !u.isGM && actor.testUserPermission(u, "OWNER"));
const pcs = () => game.actors.filter(a => a.hasPlayerOwner && ["mage", "mortal", "sorcerer"].includes(a.type));

/** What this character's players saw in chat between from and to: public lines and whispers to them. */
function seenBy(actor, from, to) {
  const ids = new Set(owners(actor).map(u => u.id));
  const out = [];
  for (const m of game.messages.contents) {
    if (m.timestamp < from || m.timestamp > to || m.blind) continue;
    if (m.whisper?.length && !m.whisper.some(id => ids.has(id))) continue;
    const f = m.flags?.mta20 ?? {};
    if (["paradox-nudge", "paradox-rules", "recap", "rule", "rule-answer"].includes(f.kind)) continue;
    const who = m.speaker?.alias || game.actors.get(m.speaker?.actor)?.name || m.author?.name || "Someone";
    let line;
    if (f.kind === "prose") line = `Narration: ${plain(m.content)}`;
    else if (f.kind === "npc-line") line = `${who} says: ${plain(m.content)}`;
    else if (f.kind) line = `Roll: ${cardText(m)}`;
    else line = `${who}: ${plain(m.content)}`;
    if (line.trim()) out.push(line.slice(0, 600));
  }
  const text = out.join("\n");
  return text.length > 30000 ? `[earlier part omitted]\n${text.slice(-30000)}` : text;
}

function describe(actor) {
  const id = actor.system?.identity ?? {};
  const bits = [id.concept, id.affiliation, id.sect, id.essence && `${id.essence} Essence`, id.nature && `Nature ${id.nature}`, id.demeanor && `Demeanor ${id.demeanor}`].filter(Boolean).join(", ");
  return `${actor.name}${bits ? ` (${bits})` : ""}. ${plain(actor.system?.biography).slice(0, 900)}`;
}

const TASK = `# Task: write a character's private diary entry after a session of a Mage: The Ascension game
Write as the character, in the first person and past tense, as if writing in their journal that night.
- 150 to 260 words. Their voice: let their concept, Nature, Demeanor and beliefs colour what they notice and how they put it.
- Faithful to the log: what they did, saw and heard. Invent no events, and never mention things they could not know.
- Their feelings, doubts and plans; a detail or two only they would notice. No game terms (dice, successes, dots, health levels, Paradox points): describe how it felt instead.
- End on what they mean to do next, or what still troubles them.
Return JSON: { "title": "a short title for the entry", "entry": "..." }`;
const SCHEMA = { type: "object", additionalProperties: false, required: ["title", "entry"], properties: { title: { type: "string" }, entry: { type: "string" } } };

/** Ask which characters and which part of the chat log, and whether to read the entries aloud. */
async function choose() {
  const last = game.journal.filter(j => j.getFlag("mta20", "recap")).sort((a, b) => b.getFlag("mta20", "recap").to - a.getFlag("mta20", "recap").to)[0];
  const r = last?.getFlag("mta20", "recap");
  const list = pcs();
  if (!list.length) throw new Error(t("MTA20.Diaries.Error.NoPcs"));
  const fmt = t => new Date(t).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  const { DialogV2 } = foundry.applications.api;
  return DialogV2.wait({
    window: { title: "MTA20.Diaries.Title", icon: "fa-solid fa-book-journal-whills" }, classes: ["mta20", "mta-dialog"], rejectClose: false,
    content: `<p class="mta-hint">${t("MTA20.Diaries.Hint")}</p>
      ${list.map(a => `<label class="mta-check"><input type="checkbox" name="pc.${a.id}" checked/><span>${esc(a.name)}</span></label>`).join("")}
      <hr/>
      <label class="mta-check"><input type="radio" name="range" value="recap" ${r ? "checked" : "disabled"}/><span>${r ? t("MTA20.Diaries.RangeRecap", { from: fmt(r.from || r.to - 6 * 3600000), to: fmt(r.to) }) : t("MTA20.Diaries.RangeRecapNone")}</span></label>
      <label class="mta-check"><input type="radio" name="range" value="hours" ${r ? "" : "checked"}/><span>${t("MTA20.Diaries.RangeHours", { input: `<input type="number" name="hours" value="6" min="1" max="72" style="width:56px"/>` })}</span></label>
      ${anyVoiceReady() && canUpload() ? `<hr/><label class="mta-check mta-ai" data-tooltip="${foundry.utils.escapeHTML(await (await import("../ai/voice-choice.mjs")).passageCostText())}"><input type="checkbox" name="voice" ${game.settings.get("mta20", "aiVoiceAuto") ? "checked" : ""}/><span>${t("MTA20.Diaries.ReadAloud")}</span></label>` : ""}`,
    buttons: [{ action: "go", label: "MTA20.Diaries.Write", icon: "fa-solid fa-feather", default: true, callback: (ev, btn) => {
      const f = btn.form.elements, now = Date.now();
      const range = f.range.value === "recap" && r ? { from: r.from || 0, to: r.to } : { from: now - Math.max(1, Number(f.hours.value) || 6) * 3600000, to: now };
      return { ...range, voice: !!f.voice?.checked, actors: list.filter(a => f[`pc.${a.id}`]?.checked) };
    } }, { action: "cancel", label: "MTA20.Common.Cancel", icon: "fa-solid fa-xmark", callback: () => false }]
  });
}

/** The character's diary entry (journal), visible to its owners only. */
async function diaryFor(actor) {
  let folder = game.folders.find(f => f.type === "JournalEntry" && f.name === FOLDER);
  folder ??= await Folder.implementation.create({ name: FOLDER, type: "JournalEntry", color: "#3a1d5e" });
  const ownership = { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE, ...Object.fromEntries(owners(actor).map(u => [u.id, CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER])) };
  let j = game.journal.find(e => e.getFlag("mta20", "diaryOf") === actor.id);
  if (!j) j = await JournalEntry.implementation.create({ name: t("MTA20.Diaries.JournalName", { name: actor.name }), folder: folder.id, ownership, flags: { mta20: { diaryOf: actor.id } } });
  else await j.update({ ownership });
  return j;
}

export async function writeDiaries() {
  if (!game.user.isGM) throw new Error(t("MTA20.Diaries.Error.GmOnly"));
  if (!aiReady()) throw new AiError(t("MTA20.Diaries.Error.NeedsAi"), { kind: "config" });
  const pick = await choose();
  if (!pick?.actors?.length) return;
  const note = ui.notifications.info(t(pick.actors.length === 1 ? "MTA20.Diaries.WritingOne" : "MTA20.Diaries.WritingOther", { n: pick.actors.length }), { permanent: true });
  const done = [];
  try {
    for (const a of pick.actors) {
      const log = seenBy(a, pick.from, pick.to);
      if (log.split("\n").length < 2) { ui.notifications.warn(t("MTA20.Diaries.Warn.NothingInChat", { name: a.name })); continue; }
      const res = await generateStructured({ system: [TASK], name: "character_diary", schema: SCHEMA, maxTokens: 1500, light: true,
        context: `Character: ${describe(a)}`, prompt: `What ${a.name}'s player saw this session, oldest first:\n${log}` });
      const d = res.data ?? {};
      if (!d.entry) continue;
      const j = await diaryFor(a);
      const date = new Date(pick.to).toLocaleDateString([], { year: "numeric", month: "short", day: "numeric" });
      const [page] = await j.createEmbeddedDocuments("JournalEntryPage", [{ name: t("MTA20.Diaries.PageName", { date, title: d.title || t("MTA20.Diaries.DefaultPageTitle") }), type: "text", sort: (j.pages.size + 1) * 1000,
        text: { content: `<p><em>${esc(date)}</em></p>${String(d.entry).split(/\n{2,}/).map(p => `<p>${esc(p.trim())}</p>`).join("")}` } }]);
      let audio = null;
      if (pick.voice) {
        try {
          const { voiceProfile } = await import("./npc-voice.mjs");
          const p = voiceProfile(a) ?? {};
          const { blob, ext } = await speak(d.entry, { provider: p.provider, voice: p.voice, notes: p.notes, speed: p.speed });
          audio = await storeImage(blob, "mta20-audio", `diary-${a.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 20)}-${Date.now().toString(36)}.${ext}`);
          await page.setFlag("mta20", "audio", { src: audio });
        } catch (err) { console.warn("mta20 | diary voice", err); }
      }
      const to = [...owners(a).map(u => u.id), ...game.users.filter(u => u.isGM).map(u => u.id)];
      await ChatMessage.implementation.create({ speaker: { alias: t("MTA20.Diaries.Speaker", { name: a.name }) }, whisper: to,
        content: `<div class="mta-card mta-diary-card"><h3><i class="fa-solid fa-book-journal-whills"></i> ${esc(d.title || t("MTA20.Diaries.DefaultCardTitle"))}</h3><p>@UUID[${page.uuid}]{${t("MTA20.Diaries.ReadLink", { name: esc(a.name) })}}</p></div>`,
        flags: { mta20: { kind: "diary", audio: audio ? { src: audio } : null } } });
      done.push(a.name);
    }
  } finally { ui.notifications.remove?.(note); }
  if (done.length) ui.notifications.info(t("MTA20.Diaries.Done", { names: done.join(", ") }));
}

/** A Play button on diary cards that have a voice recording (plays on this computer). */
export function registerDiaries() {
  Hooks.on("renderChatMessageHTML", (message, html) => {
    if (message.getFlag("mta20", "kind") !== "diary") return;
    const src = message.getFlag("mta20", "audio")?.src;
    const card = html.querySelector(".mta-diary-card");
    if (!src || !card || card.querySelector(".mta-diary-play")) return;
    const b = document.createElement("button");
    b.type = "button"; b.className = "mta-chat-btn mta-diary-play";
    b.innerHTML = `<i class="fa-solid fa-volume-high"></i> ${t("MTA20.Diaries.HearIt")}`;
    b.addEventListener("click", ev => { ev.preventDefault(); ev.stopPropagation(); foundry.audio.AudioHelper.play({ src, volume: 0.9, autoplay: true, loop: false }, false); });
    card.append(b);
  });
}
