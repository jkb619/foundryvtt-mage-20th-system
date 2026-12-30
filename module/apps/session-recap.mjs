/**
 * Session recap and "Previously on…" (Storyteller only).
 *
 * Recap: the chat log for the session (rolls, narration, spoken NPC lines, in-character and out-of-character chat)
 * and the Consensus watch go to the AI, which writes a journal entry in the "Session Recaps" folder: a summary,
 * key events, open threads, the characters met (linked), consequences, and suggested experience per player character
 * following M20 p. 335 (Automatic, Learning Curve, Roleplaying, Focus, Heroism, Wisdom, Drama; at the end of a story:
 * Success, Danger), each with its reason. The Storyteller ticks the awards to give and applies them.
 * Previously on…: the latest recap's short intro, posted as a narration for the table and read aloud in the
 * narrator's voice when Voice is set up (Generate video works on it too).
 * Buttons on the chat sidebar's Storyteller bar; also game.mta20.sessionRecap() and game.mta20.previouslyOn().
 */
import { generateStructured, aiReady, AiError } from "../ai/providers.mjs";
import { voiceReady } from "../ai/voice.mjs";
import { cardText } from "./narrate.mjs";
import { t } from "../i18n.mjs";

const FOLDER = "Session Recaps";
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const plain = html => { const d = document.createElement("div"); d.innerHTML = html ?? ""; return d.textContent.replace(/\s+/g, " ").trim(); };
const CATEGORIES = ["Automatic", "Learning Curve", "Roleplaying", "Focus", "Heroism", "Wisdom", "Drama", "Success", "Danger"];
/** An experience category as shown (the stored and AI-side name stays English). */
const catLabel = c => CATEGORIES.includes(c) ? t(`MTA20.Recap.Category.${c.replace(/ /g, "")}`) : c;

export function registerSessionRecap() {
  Hooks.on("renderChatLog", (app, html) => addButtons(html?.nodeType === 1 ? html : html[0]));
  Hooks.on("renderChatMessageHTML", decorateRecapCard);
}

function addButtons(root) {
  if (!game.user.isGM || !root || !aiReady()) return;
  // After the Narration switch (narrate.mjs builds the bar on the same hook).
  setTimeout(() => {
    const bar = root.querySelector(".mta-prose-bar");
    if (!bar || bar.querySelector(".mta-recap-btn")) return;
    const mk = (cls, icon, label, tip, fn) => {
      const b = document.createElement("button"); b.type = "button"; b.className = cls; b.dataset.tooltip = tip;
      b.innerHTML = `<i class="fa-solid ${icon}"></i> ${label}`; b.onclick = () => fn().catch(err => ui.notifications.error(err.message)); bar.append(b);
    };
    mk("mta-recap-btn mta-ai", "fa-scroll", t("MTA20.Recap.Button.Recap"), t("MTA20.Recap.Button.RecapTip"), sessionRecap);
    mk("mta-previously-btn", "fa-backward", t("MTA20.Recap.Button.Previously"), t("MTA20.Recap.Button.PreviouslyTip"), previouslyOn);
  }, 0);
}

/* -------------------------------------------- */
/*  Gathering the session                       */
/* -------------------------------------------- */

const lastRecap = () => game.journal.filter(j => j.getFlag("mta20", "recap")).sort((a, b) => b.getFlag("mta20", "recap").to - a.getFlag("mta20", "recap").to)[0] ?? null;

/** One line per chat message, oldest first. */
function logLines(from, to) {
  const out = [];
  for (const m of game.messages.contents) {
    if (m.timestamp < from || m.timestamp > to) continue;
    const f = m.flags?.mta20 ?? {};
    const who = m.speaker?.alias || game.actors.get(m.speaker?.actor)?.name || m.author?.name || "Someone";
    const priv = m.whisper?.length ? " (private)" : "";
    let line = "";
    if (f.kind === "prose") line = `Narration${priv}: ${plain(m.content)}`;
    else if (f.kind === "npc-line") line = `${who} says${priv}: ${plain(m.content)}`;
    else if (["paradox-nudge", "recap"].includes(f.kind)) continue;
    else if (f.kind === "paradox-rules") line = `Paradox (rules)${priv}: ${plain(m.content)}`;
    else if (f.kind) line = `Roll${priv}: ${cardText(m)}`;
    else if (m.isRoll) line = `Roll${priv}: ${who}: ${m.rolls?.[0]?.formula ?? ""} = ${m.rolls?.[0]?.total ?? ""}`;
    else line = `${who}${m.style === CONST.CHAT_MESSAGE_STYLES.IC ? " (in character)" : ""}${priv}: ${plain(m.content)}`;
    if (line.trim()) out.push(line.slice(0, 700));
  }
  return out;
}

/** Keep the log within budget: narration and dialogue first, then the rolls. */
function fit(lines, budget = 45000) {
  let text = lines.join("\n");
  if (text.length <= budget) return text;
  const keep = lines.map(l => /^Roll/.test(l) ? l.slice(0, 160) : l);
  text = keep.join("\n");
  return text.length <= budget ? text : `[earlier part of the session omitted]\n${text.slice(-budget)}`;
}

const pcs = () => game.actors.filter(a => a.hasPlayerOwner && ["mage", "mortal", "sorcerer"].includes(a.type));

/* -------------------------------------------- */
/*  Writing the recap                           */
/* -------------------------------------------- */

const TASK = `# Task: write the recap of one session of a Mage: The Ascension chronicle
You read the session's chat log (narration, dialogue, rolls and chat) and write the Storyteller's recap.
- "title": a short evocative title for the session.
- "summary": two to four paragraphs of past-tense prose about what happened, naming the characters. Faithful to the log: invent nothing.
- "events": the key events, in order, one short line each.
- "threads": unresolved questions, hooks and promises left open.
- "npcs": the non-player characters who mattered, each with one line on where things stand with them.
- "consequences": lasting effects: injuries, Paradox and Flaws, witnessed magick, debts, enemies made.
- "xp": for each player character listed, the experience points they earned under M20's guidelines, one entry per point with the category and a one-line reason drawn from the log. Session categories: Automatic (always, 1), Learning Curve, Roleplaying, Focus (playing up the mage's beliefs, practices and instruments), Heroism, Wisdom, Drama. Only if this session ended a story arc: Success, Danger. Be fair and sparing: most sessions give 2 to 4 points per character.
- "previously": a "Previously on…" intro for the next session: 45 to 75 words of second-person-plural or third-person narration, present-tense hooks, ending on the open question that matters most. No game terms.
- Lines marked "(private)" were seen by the Storyteller only. They may inform the summary, threads and consequences (the recap is the Storyteller's), but "previously" is read to the players: use only what the players saw, and never reveal a private line.
Return JSON only.`;
const SCHEMA = { type: "object", additionalProperties: false, required: ["title", "summary", "events", "threads", "npcs", "consequences", "xp", "previously"], properties: {
  title: { type: "string" }, summary: { type: "string" }, events: { type: "array", items: { type: "string" } }, threads: { type: "array", items: { type: "string" } },
  npcs: { type: "array", items: { type: "object", additionalProperties: false, required: ["name", "note"], properties: { name: { type: "string" }, note: { type: "string" } } } },
  consequences: { type: "array", items: { type: "string" } },
  xp: { type: "array", items: { type: "object", additionalProperties: false, required: ["name", "points"], properties: { name: { type: "string" },
    points: { type: "array", items: { type: "object", additionalProperties: false, required: ["category", "reason"], properties: { category: { type: "string" }, reason: { type: "string" } } } } } } },
  previously: { type: "string" } } };

/** Ask which part of the chat log is the session. */
async function chooseRange() {
  const last = lastRecap();
  const since = last?.getFlag("mta20", "recap")?.to ?? 0;
  const first = game.messages.contents[0]?.timestamp ?? Date.now();
  const fmt = t => new Date(t).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  const { DialogV2 } = foundry.applications.api;
  return DialogV2.wait({
    window: { title: "MTA20.Recap.Title", icon: "fa-solid fa-scroll" }, classes: ["mta20", "mta-dialog"], rejectClose: false,
    content: `<p class="mta-hint">${t("MTA20.Recap.Range.Hint")}</p>
      <label class="mta-check"><input type="radio" name="range" value="last" ${last ? "checked" : "disabled"}/><span>${last ? t("MTA20.Recap.Range.SinceLast", { date: fmt(since) }) : t("MTA20.Recap.Range.SinceLastNone")}</span></label>
      <label class="mta-check"><input type="radio" name="range" value="hours" ${last ? "" : "checked"}/><span>${t("MTA20.Recap.Range.Hours", { input: `<input type="number" name="hours" value="6" min="1" max="72" style="width:56px"/>` })}</span></label>
      <label class="mta-check"><input type="radio" name="range" value="all"/><span>${t("MTA20.Recap.Range.All", { date: fmt(first) })}</span></label>
      <hr/><label class="mta-check"><input type="checkbox" name="arc"/><span>${t("MTA20.Recap.Range.Arc")}</span></label>`,
    buttons: [{ action: "go", label: "MTA20.Recap.Range.Write", icon: "fa-solid fa-scroll", default: true, callback: (ev, btn) => {
      const f = btn.form.elements, r = f.range.value, now = Date.now();
      const from = r === "last" ? since + 1 : r === "hours" ? now - Math.max(1, Number(f.hours.value) || 6) * 3600000 : 0;
      return { from, to: now, arc: f.arc.checked };
    } }, { action: "cancel", label: "MTA20.Common.Cancel", icon: "fa-solid fa-xmark", callback: () => false }]
  });
}

export async function sessionRecap() {
  if (!game.user.isGM) throw new Error(t("MTA20.Recap.Error.GmOnly"));
  if (!aiReady()) throw new AiError(t("MTA20.Recap.Error.NeedAi"), { kind: "config" });
  const range = await chooseRange();
  if (!range) return;
  const lines = logLines(range.from, range.to);
  if (lines.length < 3) throw new Error(t("MTA20.Recap.Error.TooLittle"));
  const notices = (game.settings.get("mta20", "realityNotices") ?? []).filter(n => n.t >= range.from && n.t <= range.to)
    .map(n => `${n.actor}: ${n.effect} (${n.spheres}), seen by ${n.witnesses}${n.scene ? ` at ${n.scene}` : ""}`);
  const players = pcs();
  const note = ui.notifications.info(t("MTA20.Recap.Writing"), { permanent: true });
  let res;
  try {
    res = await generateStructured({ system: [TASK], name: "session_recap", schema: SCHEMA, maxTokens: 6000,
      context: [`Player characters: ${players.map(a => `${a.name}${a.system?.identity?.concept ? ` (${a.system.identity.concept})` : ""}`).join("; ") || "none marked (give experience to the characters who acted)"}`,
        `This session ${range.arc ? "ended a story arc" : "did not end a story arc"}.`,
        notices.length ? `Witnessed vulgar magick (Consensus watch):\n${notices.join("\n")}` : ""].filter(Boolean).join("\n\n"),
      prompt: `Chat log, oldest first:\n${fit(lines)}` });
  } finally { note?.remove?.(); ui.notifications.remove?.(note); }
  const d = res.data ?? {};
  const entry = await writeJournal(d, range);
  const xp = awards(d.xp, players, range.arc);
  await ChatMessage.implementation.create({
    speaker: { alias: t("MTA20.Recap.Title") }, whisper: ChatMessage.implementation.getWhisperRecipients("GM").map(u => u.id),
    content: `<div class="mta-card mta-recap-card"><h3><i class="fa-solid fa-scroll"></i> ${esc(d.title || t("MTA20.Recap.Title"))}</h3>
      <p>@UUID[${entry.uuid}]{${t("MTA20.Recap.OpenLink")}}</p></div>`,
    flags: { mta20: { kind: "recap", journal: entry.uuid, xp, applied: false } }
  });
  return entry;
}

/** Suggested awards per player character: [{ actorId, name, points: [{category, reason}] }]. */
function awards(list = [], players, arc) {
  const find = n => players.find(a => a.name.toLowerCase() === String(n).toLowerCase()) ?? game.actors.find(a => a.name.toLowerCase() === String(n).toLowerCase());
  return (list ?? []).map(x => {
    const a = find(x.name);
    const points = (x.points ?? []).filter(p => CATEGORIES.includes(p.category) && (arc || !["Success", "Danger"].includes(p.category)));
    if (!points.some(p => p.category === "Automatic")) points.unshift({ category: "Automatic", reason: t("MTA20.Recap.AutomaticReason") });
    return a ? { actorId: a.id, name: a.name, points } : null;
  }).filter(Boolean);
}

/** Link names to world actors: "@UUID[...]{Name}". */
function linkName(name) {
  const a = game.actors.find(x => x.name.toLowerCase() === String(name).trim().toLowerCase());
  return a ? `@UUID[${a.uuid}]{${esc(a.name)}}` : esc(name);
}

async function writeJournal(d, range) {
  let folder = game.folders.find(f => f.type === "JournalEntry" && f.name === FOLDER);
  folder ??= await Folder.implementation.create({ name: FOLDER, type: "JournalEntry", color: "#4b2a7a" });
  const date = new Date(range.to).toLocaleDateString([], { year: "numeric", month: "short", day: "numeric" });
  const list = (title, items, fn = esc) => items?.length ? `<h2>${title}</h2><ul>${items.map(i => `<li>${fn(i)}</li>`).join("")}</ul>` : "";
  const html = `<p><em>${esc(date)}</em></p>
    ${String(d.summary ?? "").split(/\n{2,}/).map(p => `<p>${esc(p.trim())}</p>`).join("")}
    ${list(t("MTA20.Recap.Journal.Events"), d.events)}
    ${list(t("MTA20.Recap.Journal.Threads"), d.threads)}
    ${d.npcs?.length ? `<h2>${t("MTA20.Recap.Journal.Characters")}</h2><ul>${d.npcs.map(n => `<li>${linkName(n.name)}: ${esc(n.note)}</li>`).join("")}</ul>` : ""}
    ${list(t("MTA20.Recap.Journal.Consequences"), d.consequences)}
    ${d.xp?.length ? `<h2>${t("MTA20.Recap.SuggestedXp")}</h2>${d.xp.map(x => { const n = (x.points ?? []).length; return `<p><b>${linkName(x.name)}</b>: ${t(n === 1 ? "MTA20.Recap.Journal.PointsOne" : "MTA20.Recap.Journal.PointsOther", { n })}</p><ul>${(x.points ?? []).map(p => `<li><b>${esc(catLabel(p.category))}:</b> ${esc(p.reason)}</li>`).join("")}</ul>`; }).join("")}
      <p class="mta-hint">${t("MTA20.Recap.Journal.AwardHint")}</p>` : ""}
    <h2>${t("MTA20.Recap.Previously")}</h2><blockquote><p>${esc(d.previously)}</p></blockquote>`;
  return JournalEntry.implementation.create({ name: t("MTA20.Recap.Journal.Name", { date, title: d.title || t("MTA20.Recap.Title") }), folder: folder.id,
    pages: [{ name: t("MTA20.Recap.Journal.PageName"), type: "text", text: { content: html } }],
    flags: { mta20: { recap: { from: range.from, to: range.to, previously: d.previously ?? "", title: d.title ?? "" } } } });
}

/* -------------------------------------------- */
/*  Awarding experience                         */
/* -------------------------------------------- */

function decorateRecapCard(message, html) {
  if (!game.user.isGM || message.getFlag("mta20", "kind") !== "recap") return;
  const card = html.querySelector(".mta-recap-card"); if (!card || card.querySelector(".mta-xp-awards")) return;
  const xp = message.getFlag("mta20", "xp") ?? [];
  const applied = message.getFlag("mta20", "applied");
  const box = document.createElement("div"); box.className = "mta-xp-awards";
  box.innerHTML = xp.length ? `<p>${applied ? t("MTA20.Recap.Card.XpAwarded") : `<b>${t("MTA20.Recap.SuggestedXp")}</b>`}</p>${xp.map((x, i) => `<div class="mta-xp-pc"><b>${esc(x.name)}</b>${x.points.map((p, j) =>
      `<label class="mta-check" data-tooltip="${esc(p.reason)}"><input type="checkbox" data-pc="${i}" data-pt="${j}" checked ${applied ? "disabled" : ""}/><span>${esc(catLabel(p.category))}</span></label>`).join("")}</div>`).join("")}
    ${applied ? "" : `<div class="mta-card-buttons"><button type="button" class="mta-chat-btn" data-award><i class="fa-solid fa-star"></i> ${t("MTA20.Recap.Card.Award")}</button></div>`}`
    : `<p class="mta-hint">${t("MTA20.Recap.Card.NoPcs")}</p>`;
  box.querySelector("[data-award]")?.addEventListener("click", async ev => {
    ev.preventDefault(); ev.stopPropagation();
    const ticked = [...box.querySelectorAll("input[data-pc]")].filter(i => i.checked);
    const by = new Map();
    for (const i of ticked) { const x = xp[i.dataset.pc]; (by.get(x) ?? by.set(x, []).get(x)).push(x.points[i.dataset.pt].category); }
    const date = new Date().toLocaleDateString();
    const done = [];
    for (const [x, cats] of by) {
      const a = game.actors.get(x.actorId); if (!a) continue;
      const e = a.system.experience ?? {};
      await a.update({ "system.experience.total": (e.total ?? 0) + cats.length,
        "system.experience.log": `${e.log ? `${e.log}\n` : ""}${t("MTA20.Recap.Card.Log", { date, n: cats.length, categories: cats.map(catLabel).join(", ") })}` });
      done.push(t("MTA20.Recap.Card.AwardedOne", { name: a.name, n: cats.length }));
    }
    await message.setFlag("mta20", "applied", true);
    ui.notifications.info(t("MTA20.Recap.Card.Awarded", { list: done.join(", ") || t("MTA20.Recap.Card.AwardedNone") }));
  });
  card.append(box);
  if (!aiReady()) return;
  const row = document.createElement("div"); row.className = "mta-card-buttons";
  row.innerHTML = `<button type="button" class="mta-chat-btn mta-ai"><i class="fa-solid fa-book-journal-whills"></i> ${t("MTA20.Recap.Card.Diaries")}</button>`;
  row.querySelector("button").addEventListener("click", ev => { ev.preventDefault(); ev.stopPropagation();
    import("./diaries.mjs").then(m => m.writeDiaries()).catch(err => ui.notifications.error(err.message)); });
  card.append(row);
}

/* -------------------------------------------- */
/*  Previously on…                              */
/* -------------------------------------------- */

export async function previouslyOn() {
  if (!game.user.isGM) throw new Error(t("MTA20.Recap.Error.PreviouslyGmOnly"));
  const j = lastRecap();
  const text = j?.getFlag("mta20", "recap")?.previously;
  if (!text) throw new Error(t("MTA20.Recap.Error.NoRecap"));
  const msg = await ChatMessage.implementation.create({
    speaker: { alias: t("MTA20.Recap.Previously") },
    content: `<div class="mta-card mta-prose mta-previously"><p><em>${esc(text)}</em></p></div>`,
    flags: { mta20: { kind: "prose", proseFor: null, previously: j.uuid } }
  });
  // Read aloud only when the Storyteller has the AI read narration aloud by itself (Configure AI Assistant → Voice).
  if (voiceReady() && game.settings.get("mta20", "aiVoiceAuto")) {
    const { readAloud } = await import("./narrate-voice.mjs");
    await readAloud(msg).catch(err => ui.notifications.error(t("MTA20.Recap.Error.ReadAloud", { error: err.message })));
  }
  return msg;
}
