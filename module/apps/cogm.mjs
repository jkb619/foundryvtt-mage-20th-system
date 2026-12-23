/**
 * The co-GM inside Foundry: a private conversation between the Storyteller and the AI chosen in the AI Assistant
 * settings (Grok, Claude, ChatGPT or Gemini), using the same tools as the MCP bridge (module/apps/cogm-bridge.mjs).
 *  - The Co-GM window: the conversation, what the AI looked at, and its drafts (narration, NPC lines, roll requests)
 *    to post, edit or discard. Drafts from Claude Desktop (through MCP) land here too.
 *  - "Drafts first" (on by default): nothing reaches the table until the Storyteller posts it.
 *  - "Listen to the table": the co-GM follows player chat and rolls and offers drafts by itself.
 *  - "/cogm <question>" in chat: asks without opening the window; the answer is whispered to the Storyteller.
 * The conversation is kept per world (a flag on the Storyteller's user), pictures and long results trimmed.
 */
import { chatWithTools, aiConfig, aiReady, money } from "../ai/providers.mjs";
import { voiceReady } from "../ai/voice.mjs";
import { TOOLS, TOOL_DEFS, TALK, runTool, draftList, postDraft, discardDraft, LEVELS, cogmLevel, toolDefsFor, isActing, bibleText, bibleJournal, BIBLE, worldIsEmpty, adventureRunning } from "./cogm-bridge.mjs";
import { onEveryDocument } from "../detached.mjs";
import { playedAdventures } from "./adventures.mjs";
import { chronicle, chronicleText, chronicleEmpty } from "./chronicle.mjs";
import { fmt as storyDate } from "./clock.mjs";

const { ApplicationV2 } = foundry.applications.api;
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const S = (k, d) => { try { return game.settings.get("mta20", k); } catch { return d; } };
/** Tool rounds per question: a Game master setting a whole scene needs more steps than a quick answer. */
const maxRounds = () => (cogmLevel() >= 3 ? 16 : 10);
const NOTHING = "(nothing)";

const SYSTEM = `You are the co-GM (co-Storyteller) for a Mage: The Ascension 20th Anniversary Edition (M20) game in Foundry VTT. You talk privately with the human Storyteller in the Co-GM window: only they read your replies. Players never see them.
How to work:
- Look before you answer: use the tools (scene, map, characters, chat, combat, journals, rules) instead of guessing.
- The system does all dice maths. You choose difficulties (M20: 3 easy, 6 standard, 8 hard, 9 very hard) and say why in a few words. Name the traits to roll.
- Circumstances usually change the difficulty (+1 to +3, M20 p. 387). Use bonus or penalty dice (dice, with dice_reason) only for what the rules give as dice: good or poor tools, teamwork, aiming, a specific injury or advantage. Never count one circumstance as both. Wound penalties are applied by the system; don't add them.
- For rules, use lookup_rule and cite the page it gives (Mage Reference page, or book and page).
- To speak to the table use narrate, npc_say and request_roll. While "Drafts first" is on these create drafts the Storyteller approves; tell them briefly what you drafted. Never speak for player characters.
- Narration: a few vivid sentences in the World of Darkness's tone, second person or present tense, no rules talk.
- Keep replies to the Storyteller short and practical: the answer first, then the reason. Use plain text, short paragraphs or "- " lists.
- Messages starting with [Table update] report what just happened at the table. If a draft would help (narrating a roll's result, an NPC's reaction, a roll to ask for next), make it and say so in one line; if nothing is worth doing, reply exactly ${NOTHING}`;

/** What the window shows for each tool call. */
const ACTIVITY = {
  table_status: () => ["fa-users", "Checked the table"],
  describe_scene: () => ["fa-map", "Looked at the scene"],
  view_map: () => ["fa-image", "Looked at the map"],
  get_character: a => ["fa-user", `Read ${a.name ?? "a"}'s sheet`],
  read_chat: () => ["fa-comments", "Read the chat"],
  combat_status: () => ["fa-swords", "Checked the fight"],
  search_journals: a => ["fa-book", `Searched journals: ${a.query ?? ""}`],
  read_journal: a => ["fa-book-open", `Read ${a.name ?? "a journal"}`],
  lookup_rule: a => ["fa-scale-balanced", `Looked up: ${a.question ?? ""}`],
  narrate: () => ["fa-feather", "Narration"],
  npc_say: a => ["fa-comment", `${a.name ?? "NPC"} speaks`],
  request_roll: a => ["fa-dice-d10", `Roll for ${a.character ?? "a player"}`],
  move_token: a => ["fa-person-walking", `Move ${a.name ?? ""}`],
  show_token: a => ["fa-eye", `${a.visible === false ? "Hide" : "Reveal"} ${a.name ?? ""}`],
  roll_for_npc: a => ["fa-dice", `${a.name ?? "NPC"} rolls`],
  npc_attack: a => ["fa-crosshairs", `${a.attacker ?? "NPC"} attacks ${a.target ?? ""}`],
  set_lighting: () => ["fa-lightbulb", "Lighting"],
  set_ambience: () => ["fa-music", "Ambience"],
  set_roll_modifiers: a => ["fa-scale-unbalanced", (a.modifiers ?? []).length ? `Roll modifiers: ${(a.modifiers ?? []).map(m => m.label).join(", ")}` : "Clear roll modifiers"],
  start_combat: () => ["fa-swords", "Start combat"],
  next_turn: () => ["fa-forward-step", "Next turn"],
  end_combat: () => ["fa-flag-checkered", "End combat"],
  read_story_notes: () => ["fa-book-bookmark", "Read the story bible"],
  read_chronicle: () => ["fa-timeline", "Read the chronicle"],
  update_story_notes: a => ["fa-pen", `Story bible: ${a.section ?? ""}`],
  whisper_player: a => ["fa-user-secret", `Whisper to ${a.player ?? ""}`],
  roll_damage: a => ["fa-droplet", `${a.attacker ?? "NPC"}'s damage`],
  change_scene: a => ["fa-map", `Go to ${a.name ?? "a scene"}`]
};

/* -------------------------------------------- */
/*  The session                                 */
/* -------------------------------------------- */

let session = null;            // { history: [], cost, started }
let busy = null;               // AbortController while the AI works
let listenQueue = [], listenTimer = null;

function load() {
  if (!session) {
    const saved = game.user.getFlag("mta20", "cogmSession");
    session = saved?.history ? foundry.utils.deepClone(saved) : { history: [], cost: 0, started: Date.now() };
  }
  return session;
}
/** Kept per world, without pictures and with long tool results shortened. */
function saveNow() {
  const h = load().history.slice(-120).map(x => {
    const { images, raw, ...rest } = x;
    return x.role === "tool" ? { ...rest, result: String(x.result ?? "").slice(0, 3000) } : x.role === "assistant" ? { ...rest, raw: raw?.provider === "gemini" || raw?.provider === "anthropic" ? raw : null } : rest;
  });
  return game.user.setFlag("mta20", "cogmSession", { history: h, cost: session.cost, started: session.started });
}
const save = foundry.utils.debounce(saveNow, 800);

export function newSession() {
  busy?.abort();
  session = { history: [], cost: 0, started: Date.now() };
  game.user.setFlag("mta20", "cogmSession", session);
  for (const d of draftList()) if (d.status === "pending") discardDraft(d.id);
  refresh();
}

/** The part of the history sent to the model: from a user turn onwards, pictures only from the latest turn. */
function forModel(history) {
  let start = Math.max(0, history.length - 60);
  while (start < history.length && history[start].role !== "user") start++;
  const h = history.slice(start).filter(x => x.role !== "note");
  const lastUser = h.map(x => x.role).lastIndexOf("user");
  const out = [];
  h.forEach((x, i) => {
    out.push(i < lastUser && x.images ? { ...x, images: undefined } : x);
    // Every tool call needs its result (a stopped turn can leave some unanswered).
    if (x.role === "assistant" && x.calls?.length) {
      const answered = new Set();
      for (let j = i + 1; j < h.length && h[j].role === "tool"; j++) answered.add(h[j].id);
      const missing = x.calls.filter(c => !answered.has(c.id));
      if (missing.length) {
        let j = i + 1; while (j < h.length && h[j].role === "tool") j++;
        h.splice(j, 0, ...missing.map(c => ({ role: "tool", id: c.id, name: c.name, args: c.args, result: JSON.stringify({ error: "Not run (the turn was stopped)." }) })));
      }
    }
  });
  return out;
}

const LEVEL_RULES = {
  1: "Your control level is 1 (Co-GM): you can look and talk (narrate, npc_say, request_roll), but you can't move tokens, roll for NPCs, change the scene or run combat. Suggest those to the Storyteller instead.",
  2: "Your control level is 2 (Hands on the map): you can also move and reveal NPC tokens (move_token, show_token), roll for NPCs (roll_for_npc), attack with them (npc_attack), set lighting and ambience, and start, advance and end fights. Never move or act for player characters. On an NPC's turn: check combat_status and describe_scene, move it if needed (melee needs it next to its target), attack or act, narrate it in a sentence or two, and always finish with next_turn (even when the NPC only waits or talks), drafted last so approving them all hands the fight on. Drafted steps run in the order you make them, once the Storyteller approves; you won't see their dice until then.",
  3: `Your control level is 3 (Game master): you run the game for the players. Everything from level 2, plus change_scene, and you act on [Table update] messages by yourself. The game loop:
- A player says what their character does: decide whether it needs a roll. Trivial or certain: narrate the result. Uncertain: request_roll with the traits and a difficulty (and say why in a few words), then wait; don't narrate the outcome yet.
- A roll comes back: narrate the outcome from its successes (botch: something goes wrong; more successes: better results; magick: the Effect and any Paradox as the card shows), then show what changes and end with a prompt to the players ("What do you do?") when it's their move.
- A player whispers to the Storyteller: answer them with whisper_player, never in public. If what they do needs a roll, request_roll with secret true, and when that result comes back give the outcome with whisper_player, not narrate.
- Several players: each update can hold actions from different players; answer every one of them (one narration can cover them all), and ask each character for their own roll.
- Combat: NPC turns as at level 2 (after a hit, let the target defend, then roll_damage); players act on their own turns.
- Play NPCs true to their agendas in the story bible, reveal secrets only when earned, keep threads moving, and give every player a moment.
- Memory: after anything important (a discovery, a deal, a death, a new thread, a scene change), add one line to the Session log with update_story_notes, and keep Current situation up to date (replace). Read the bible before big decisions.
- An empty world (no story journals and no maps) has no adventure yet: create one with create_adventure before starting, from the Storyteller's idea if they gave one, otherwise invented around the player characters. It runs in the background; wait for the [Table update] that it's ready, then prepare the story bible from it (replace every section), change_scene to its first map, and start the session.
- Never act or speak for player characters, never decide what they feel or do, and don't over-narrate: a few vivid sentences, then hand it back.
The Storyteller may still approve each step (Drafts first) and can step in at any time.`
};

function sceneLine() {
  const sc = canvas?.scene;
  const bible = bibleText(8000);
  const empty = cogmLevel() >= 3 && worldIsEmpty() ? (adventureRunning() ? "\nAn adventure is being created right now; wait for the [Table update] that it's ready." : "\nThis world has no adventure yet (no story journals or maps): create one with create_adventure first.") : "";
  // Adventures already played can be followed (create_adventure with follow), when the Storyteller wants a follow-up.
  const played = cogmLevel() >= 3 ? playedAdventures().map(f => f.name) : [];
  const world = cogmLevel() >= 3 && !chronicleEmpty() ? chronicleText(chronicle(), { cast: false, max: 2500 }) : "";
  const chain = (world ? `\n\nThe chronicle (what earlier adventures did to the world; read_chronicle has all of it):\n${world}` : "") + (played.length ? `\nPlayed adventures (a new one can follow one of these with create_adventure's follow, when the Storyteller wants a follow-up): ${played.map(n => `"${n}"`).join(", ")}.` : "");
  return `${LEVEL_RULES[cogmLevel()]}${empty}${chain}${bible ? `\n\nStory bible (yours to keep up to date):\n${bible}` : cogmLevel() >= 3 ? "\n\nThe story bible is empty: offer to prepare it (from the journals and the scene) before running the game." : ""}\nIn the story it is ${storyDate()}.\nNow: scene "${sc?.name ?? "none"}"${game.combat ? `, combat round ${game.combat.round}, ${game.combat.combatant?.name ?? "?"}'s turn` : ""}. Drafts first: ${S("cogmDrafts", true) ? "on (what you do waits for the Storyteller's approval)" : "off (what you do happens at once)"}.`;
}

/**
 * Ask the co-GM. Runs the model and its tool calls until it answers (at most maxRounds() rounds: 10, or 16 for a Game master).
 * @returns {Promise<{text: string, drafts: object[]}>}
 */
export async function askCogm(text, { kind = "ask" } = {}) {
  if (!game.user.isGM) throw new Error("Only the Storyteller can use the co-GM.");
  if (!aiReady()) throw new Error("Set up the AI Assistant first: Game Settings → System Settings → Configure AI Assistant.");
  if (busy) throw new Error("The co-GM is still working on the last request.");
  const s = load();
  s.history.push({ role: "user", text, kind, time: Date.now() });
  const made = [];
  busy = new AbortController();
  refresh();
  try {
    for (let round = 0, max = maxRounds(); round < max; round++) {
      const r = await chatWithTools({ system: [SYSTEM, sceneLine()], history: forModel(s.history), tools: toolDefsFor(cogmLevel()), signal: busy.signal, maxTokens: 4000 });
      s.cost += r.cost ?? 0;
      s.model = r.model;
      s.history.push({ role: "assistant", text: r.text ?? "", calls: r.calls ?? [], raw: r.raw, kind });
      refresh();
      if (!r.calls?.length) return { text: r.text ?? "", drafts: made };
      for (const c of r.calls) {
        let result, images;
        try {
          const out = await runTool(c.name, c.args ?? {}, { source: "foundry" });
          if (out?.image) { images = [out.image]; result = JSON.stringify({ note: out.note ?? "Picture attached." }); }
          else result = JSON.stringify(out ?? {});
          if (out?.draftId) made.push(out.draftId);
        } catch (err) {
          result = JSON.stringify({ error: err.message ?? String(err) });
        }
        s.history.push({ role: "tool", id: c.id, name: c.name, args: c.args ?? {}, result: result.length > 12000 ? result.slice(0, 12000) + "…(cut)" : result, images, kind });
        refresh();
      }
    }
    const note = "The co-GM stopped after many tool calls without a final answer. Ask again, or more narrowly.";
    s.history.push({ role: "note", text: note });
    return { text: note, drafts: made };
  } catch (err) {
    s.history.push({ role: "note", text: err.kind === "cancelled" ? "Stopped." : `Error: ${err.message}`, error: err.kind !== "cancelled" });
    throw err;
  } finally {
    busy = null;
    await saveNow().catch(err => console.warn("mta20 | co-GM save", err));
    refresh();
    if (listenQueue.length) scheduleListen();
  }
}

/* -------------------------------------------- */
/*  Listening to the table                      */
/* -------------------------------------------- */

const listening = () => S("cogmListen", false) || cogmLevel() >= 3;

function onChat(m) {
  if (!listening() || game.user !== game.users.activeGM || !aiReady()) return;
  const f = m.flags?.mta20 ?? {};
  if (f.cogm || isActing()) return;
  const roll = f.successes !== undefined || f.outcome;
  // Players' messages and everyone's rolls; the Storyteller's own chat lines are left alone.
  // (Spoken lines count even from the Storyteller's account: at a shared computer the players talk through it.)
  if (!roll && m.author?.isGM && !f.spoken) return;
  const who = m.speaker?.alias || game.actors.get(m.speaker?.actor)?.name || m.author?.name || "Someone";
  const body = `${m.flavor ?? ""} ${m.content ?? ""}`;
  const textOnly = (f.spoken ? m.content ?? "" : body).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 400);
  const toGM = m.whisper?.length && m.whisper.every(id => game.users.get(id)?.isGM);
  const player = m.author && !m.author.isGM ? ` (player ${m.author.name})` : f.spoken && !f.unnamed ? " (spoken at the shared computer)" : "";
  listenQueue.push(roll ? `${who}${player} rolled: ${textOnly} (${f.successes ?? 0} successes${f.outcome ? `, ${f.outcome}` : ""}).`
    : toGM ? `${who}${player} whispered privately to the Storyteller: ${textOnly} (answer with whisper_player)` : f.spoken && f.unnamed ? `Someone at the table, spoken without saying who (speech to text; "I" is unknown${f.voice?.name ? `; by voice it's probably ${f.voice.name} (${f.voice.score}% alike), not certain` : ""}: ask which character, or work it out from the situation): ${textOnly}`
    : f.spoken ? `${who}${player}, spoken${f.voice?.sure ? " (recognised by voice)" : ""} (speech to text; their words in character, or what they do: "I…" is ${who} acting): ${textOnly}`
    : `${who}${player}: ${textOnly}`);
  scheduleListen();
}

function scheduleListen() {
  clearTimeout(listenTimer);
  listenTimer = setTimeout(async () => {
    if (busy || !listenQueue.length) return;
    const items = listenQueue.splice(0, listenQueue.length);
    try { await askCogm(`[Table update]\n${items.map(x => `- ${x}`).join("\n")}`, { kind: "listen" }); }
    catch (err) { console.warn("mta20 | co-GM listening", err); }
  }, 4000);
}

/* -------------------------------------------- */
/*  Registration, /cogm                         */
/* -------------------------------------------- */

/** At level 2+ while listening (always at level 3): an NPC's turn comes up, so the co-GM plans it. */
function onTurn(combat, changes) {
  if (!("turn" in changes || "round" in changes) || !combat.started) return;
  if (cogmLevel() < 2 || !listening() || game.user !== game.users.activeGM || !aiReady()) return;
  const c = combat.combatant;
  if (!c || c.isDefeated || c.actor?.hasPlayerOwner) return;
  listenQueue.push(`Combat round ${combat.round}: it is now ${c.name}'s turn (a non-player character). Plan and draft its whole turn.`);
  scheduleListen();
}

/** The adventure create_adventure was building is ready (or failed): tell the co-GM, who carries on at level 3. */
function onAdventure(r) {
  if (game.user !== game.users.activeGM) return;
  const s = load();
  if (!r.ok) {
    s.history.push({ role: "note", text: `Creating the adventure failed: ${r.error}`, error: true }); save(); refresh();
    if (cogmLevel() >= 3) { listenQueue.push(`Creating the adventure failed: ${r.error}. Tell the Storyteller.`); scheduleListen(); }
    return;
  }
  ui.notifications.info(`Co-GM: the adventure "${r.journal}" is ready.`);
  const what = `The adventure "${r.journal}" is ready after ${r.minutes} minutes: maps ${r.maps.length ? r.maps.join(", ") : "none"}, ${r.npcs} NPCs, ${r.items} items${r.failed.length ? `; not built: ${r.failed.join("; ")}` : ""}.`;
  if (cogmLevel() >= 3) { listenQueue.push(`${what} Next: read it (read_journal "${r.journal}"), prepare the story bible from it (replace every section), change_scene to its first map, and start the session for the players.`); scheduleListen(); }
  else { s.history.push({ role: "note", text: what }); save(); refresh(); }
}

export function registerCogm() {
  Hooks.on("mta20CogmAdventure", r => { try { onAdventure(r); } catch (err) { console.warn("mta20 | co-GM", err); } });
  Hooks.on("updateCombat", (c, ch) => { try { onTurn(c, ch); } catch (err) { console.warn("mta20 | co-GM", err); } });
  game.settings.register("mta20", "cogmSeedsUsed", { scope: "world", config: false, type: Array, default: [] });
  game.settings.register("mta20", "cogmDrafts", { scope: "client", config: false, type: Boolean, default: true });
  game.settings.register("mta20", "cogmListen", { scope: "client", config: false, type: Boolean, default: false });
  Hooks.on("createChatMessage", m => { try { onChat(m); } catch (err) { console.warn("mta20 | co-GM", err); } });
  // Drafts (from this window's AI or from Claude Desktop) appear in the window.
  Hooks.on("mta20CogmDrafts", d => {
    if (d?.status === "pending" && d.source === "claude" && !CogmWindow.instance?.rendered) {
      ui.notifications.info("Claude drafted something for the table: review it in the Co-GM window.");
      openCogm();
    }
    refresh();
  });
  Hooks.on("chatMessage", (log, message) => {
    const text = String(message).replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
    const m = text.match(/^\/co-?gm\b\s*(.*)$/i);
    if (!m) return true;
    if (!game.user.isGM) { ui.notifications.warn("Only the Storyteller can ask the co-GM."); return false; }
    const q = m[1].trim();
    if (!q) { openCogm(); return false; }
    askFromChat(q);
    return false;
  });
  // "Open the Co-GM window" links in whispered answers.
  onEveryDocument("click", ev => {
    if (!ev.target.closest?.("[data-cogm-open]")) return;
    ev.preventDefault();
    openCogm();
  });
}

async function askFromChat(q) {
  const whisper = ChatMessage.implementation.getWhisperRecipients("GM").map(u => u.id);
  const note = html => ChatMessage.implementation.create({ speaker: { alias: "Co-GM" }, whisper, content: `<div class="mta-card mta-cogm-note">${html}</div>`, flags: { mta20: { kind: "cogmNote", cogm: true } } });
  ui.notifications.info("Asking the co-GM…");
  try {
    const { text, drafts } = await askCogm(q, { kind: "chat" });
    const paras = md(text || "(No answer.)");
    const pending = drafts.filter(id => draftList().find(d => d.id === id && d.status === "pending")).length;
    await note(`<p class="mta-hint"><b>You asked:</b> ${esc(q)}</p>${paras}${pending ? `<p><a class="mta-chat-btn" data-cogm-open><i class="fa-solid fa-wand-sparkles"></i> ${pending} draft${pending > 1 ? "s" : ""} waiting: open the Co-GM window</a></p>` : ""}`);
  } catch (err) {
    await note(`<p>The co-GM couldn't answer: ${esc(err.message)}</p>`);
  }
}

export function openCogm() {
  if (!game.user.isGM) return ui.notifications.warn("Only the Storyteller can use the co-GM.");
  (CogmWindow.instance ??= new CogmWindow()).render(true);
}

const pendingCount = () => draftList().filter(d => d.status === "pending").length;

function refresh() { if (CogmWindow.instance?.rendered) CogmWindow.instance.render(); }

/* -------------------------------------------- */
/*  The window                                  */
/* -------------------------------------------- */

const paras = t => String(t ?? "").trim().split(/\n{2,}/).map(p => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("");
/** The AI's replies: paragraphs, "- " lists, **bold** and *italics* (everything else escaped). */
const inline = t => esc(t).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/(^|[^*\w])\*(?!\s)(.+?)\*(?!\w)/g, "$1<i>$2</i>").replace(/(^|\W)_(?!\s)(.+?)_(?!\w)/g, "$1<i>$2</i>");
const md = t => String(t ?? "").trim().split(/\n{2,}/).map(block => {
  const lines = block.split("\n");
  if (lines.every(l => /^\s*[-*•]\s+/.test(l))) return `<ul>${lines.map(l => `<li>${inline(l.replace(/^\s*[-*•]\s+/, ""))}</li>`).join("")}</ul>`;
  return `<p>${lines.map(inline).join("<br>")}</p>`;
}).join("");

export class CogmWindow extends ApplicationV2 {
  static instance = null;
  static DEFAULT_OPTIONS = {
    id: "mta20-cogm", classes: ["mta20", "mta-cogm"], window: { title: "Co-GM", icon: "fa-solid fa-hat-wizard", resizable: true },
    position: { width: 440, height: 680 }
  };
  #draftText = "";   // the input box survives re-renders
  #editing = new Set();

  async _renderHTML() {
    const s = load();
    const cfg = aiConfig();
    const ready = aiReady();
    const el = document.createElement("div");
    el.className = "mta-cogm-body";
    const drafts = draftList();
    const shown = new Set();
    const items = [];
    for (const h of s.history) {
      if (h.role === "user") {
        if (h.kind === "listen") items.push(`<div class="cg-update"><i class="fa-solid fa-ear-listen"></i> ${esc(h.text.replace(/^\[Table update\]\s*/, "").replace(/\n- /g, " · ").replace(/^- /, ""))}</div>`);
        else items.push(`<div class="cg-me">${h.kind === "chat" ? `<small>/cogm</small> ` : ""}${esc(h.text)}</div>`);
      } else if (h.role === "assistant") {
        const t = String(h.text ?? "").trim();
        if (t && !(h.kind === "listen" && t === NOTHING)) items.push(`<div class="cg-ai">${md(t)}</div>`);
      } else if (h.role === "tool") {
        let res = {}; try { res = JSON.parse(h.result); } catch {}
        if (res.draftId) {
          const d = drafts.find(x => x.id === res.draftId);
          if (d) { shown.add(d.id); items.push(this.#draftCard(d)); continue; }
        }
        const [icon, label] = (ACTIVITY[h.name] ?? (() => ["fa-gear", h.name]))(h.args ?? {});
        items.push(`<span class="cg-chip${res.error ? " err" : ""}" data-tooltip="${esc(res.error ?? "")}"><i class="fa-solid ${icon}"></i> ${esc(label)}${res.error ? " (failed)" : ""}</span>`);
      } else if (h.role === "note") items.push(`<div class="cg-note${h.error ? " err" : ""}">${esc(h.text)}</div>`);
    }
    // Drafts that came from Claude Desktop (not part of this conversation).
    const outside = drafts.filter(d => d.status === "pending" && !shown.has(d.id));
    const header = `<div class="cg-bar">
        <span class="cg-model">${ready ? `${esc(s.model ?? cfg.model)} · ${money(s.cost || 0)} this session` : "AI Assistant not set up"}</span>
        <a data-act="bible" data-tooltip="The story bible: the co-GM's notes on the chronicle (only you can see it)"><i class="fa-solid fa-book-bookmark"></i></a>
        <a data-act="new" data-tooltip="New session (clears this conversation and its drafts; the story bible stays)"><i class="fa-solid fa-broom"></i></a>
        <a data-act="setup" data-tooltip="Claude Desktop and the co-GM bridge"><i class="fa-solid fa-plug"></i></a>
      </div>
      <div class="cg-levels" role="radiogroup" aria-label="AI control level">${Object.entries(LEVELS).map(([n, l]) =>
        `<button type="button" class="${cogmLevel() === Number(n) ? "active" : ""}" data-level="${n}" data-tooltip="${esc(l.hint)}" aria-pressed="${cogmLevel() === Number(n)}"><i class="fa-solid ${l.icon}"></i> ${n}. ${esc(l.label)}</button>`).join("")}</div>
      <div class="cg-toggles">
        <label class="mta-check" data-tooltip="Narration, NPC lines and roll requests wait for you to post them"><input type="checkbox" data-set="cogmDrafts" ${S("cogmDrafts", true) ? "checked" : ""}/> <span>Drafts first</span></label>
        <label class="mta-check" data-tooltip="${cogmLevel() >= 3 ? "Always on at level 3 (Game master)" : "The co-GM follows players' chat and rolls (and NPC turns, at level 2) and offers drafts by itself; uses AI credit"}"><input type="checkbox" data-set="cogmListen" ${listening() ? "checked" : ""} ${cogmLevel() >= 3 ? "disabled" : ""}/> <span>Listen to the table</span></label>
      </div>`;
    const empty = ready ? `<div class="cg-empty"><p>Ask anything about the game in front of you. The co-GM can look at the scene, the map, the characters, chat and the rules, and draft narration, NPC lines and roll requests for you to post.</p><p class="mta-hint">Tip: <code>/cogm your question</code> in chat asks without opening this window.</p></div>`
      : `<div class="cg-empty"><p>Choose a text AI and enter its key first: <a data-act="ai">Configure AI Assistant</a>. Grok, Claude, ChatGPT and Gemini all work.</p></div>`;
    el.innerHTML = `${header}
      <div class="cg-log">${items.length ? items.join("") : empty}
        ${outside.length ? `<div class="cg-outside"><div class="cg-note">Waiting drafts</div>${outside.map(d => this.#draftCard(d)).join("")}</div>` : ""}
        ${pendingCount() > 1 ? `<div class="cg-allbar"><button type="button" data-act="all"><i class="fa-solid fa-check-double"></i> Approve all ${pendingCount()} in order</button></div>` : ""}
        ${busy ? `<div class="cg-busy"><i class="fa-solid fa-spinner fa-spin"></i> Thinking… <a data-act="stop">Stop</a></div>` : ""}
      </div>
      <div class="cg-quick" ${ready ? "" : "hidden"}>
        <button type="button" data-q="What's happening at the table right now? Brief me.">What's happening?</button>
        <button type="button" data-q="Suggest a twist that fits this scene and the characters.">Suggest a twist</button>
        <button type="button" data-q="Describe the scene for the players, as a narration draft.">Describe the scene</button>
        <button type="button" data-q="What should the NPCs here do next? Draft their lines if they speak${cogmLevel() >= 2 ? ", and their moves and actions" : ""}.">NPCs' next move</button>
        ${cogmLevel() >= 2 && game.combat?.started ? `<button type="button" data-q="Run the current NPC's turn in this fight.">Run this NPC's turn</button>` : ""}
        ${cogmLevel() >= 3 ? `<button type="button" data-q="Create a new adventure for this group with create_adventure. If I've given you an idea in this conversation, use it; otherwise invent one around the player characters. Tell me in two sentences what you're making.">Create an adventure</button>` : ""}
        ${cogmLevel() >= 3 ? `<button type="button" data-q="Prepare the story bible: read the journals (the story entries, recaps, NPC notes) and look at the current scene, then fill every section with update_story_notes (replace): premise, current situation, threads and clues, NPCs and agendas, secrets. Then tell me briefly what you wrote and what's missing.">Prepare the story bible</button>
        <button type="button" data-q="Start the session. If this world has no adventure yet, create one first and wait until it's ready. Otherwise: read the story bible and the latest recap, then open the scene for the players with a short narration (read aloud) and end by asking what they do. Log the session start.">Start the session</button>` : ""}
      </div>
      <form class="cg-input"><textarea name="q" rows="2" placeholder="Ask the co-GM" ${ready ? "" : "disabled"}>${esc(this.#draftText)}</textarea>
        <button type="submit" ${ready && !busy ? "" : "disabled"} data-tooltip="Send (Enter; Shift+Enter for a new line)"><i class="fa-solid fa-paper-plane"></i></button></form>`;
    return el;
  }

  #draftCard(d) {
    const a = d.args ?? {};
    const status = d.status !== "pending" ? `<span class="cg-done">${d.status === "posted" ? (["narrate", "npc_say", "request_roll"].includes(d.tool) ? "Posted" : "Done") : "Discarded"}</span>` : "";
    const from = d.source === "claude" ? ` <small>(Claude)</small>` : "";
    const editing = this.#editing.has(d.id) && d.status === "pending";
    let body;
    if (d.tool === "narrate") body = editing ? `<textarea data-edit="text" rows="4">${esc(a.text)}</textarea>` : `<div class="cg-prose">${paras(a.text)}</div>`;
    else if (d.tool === "npc_say") body = editing ? `<textarea data-edit="text" rows="3">${esc(a.text)}</textarea>` : `<div class="cg-prose">“${esc(a.text)}”</div>`;
    else if (d.tool === "request_roll" || d.tool === "roll_for_npc") {
      const n = Number(a.dice) || 0;
      const diceText = n ? `, ${n > 0 ? "+" : "−"}${Math.abs(n)} ${Math.abs(n) === 1 ? "die" : "dice"}${a.dice_reason ? ` (${esc(a.dice_reason)})` : ""}` : "";
      body = editing
        ? `<div class="cg-edit-row"><label>Difficulty <input type="number" data-edit="difficulty" min="2" max="10" value="${esc(a.difficulty ?? 6)}"/></label>
            <label>Dice ± <input type="number" data-edit="dice" min="-10" max="10" value="${esc(n)}"/></label></div>
           <input type="text" data-edit="dice_reason" placeholder="Why the dice (shown on the card)" value="${esc(a.dice_reason ?? "")}"/>
           ${d.tool === "request_roll" ? `<textarea data-edit="reason" rows="2">${esc(a.reason ?? "")}</textarea>` : ""}`
        : `<div>${esc((a.traits ?? []).join(" + "))}, difficulty ${esc(a.difficulty ?? 6)}${diceText}${a.successes_needed > 1 ? `, ${esc(a.successes_needed)} successes` : ""}${a.reason ? `<br><em>${esc(a.reason)}</em>` : ""}</div>`;
    }
    else if (d.tool === "whisper_player") body = editing ? `<textarea data-edit="text" rows="3">${esc(a.text)}</textarea>` : `<div class="cg-prose">${paras(a.text)}</div>`;
    else body = "";
    const buttons = d.status !== "pending" ? "" : `<div class="cg-draft-btns">
        <button type="button" data-post="${d.id}"><i class="fa-solid fa-check"></i> ${d.tool === "request_roll" ? "Send to chat" : ["narrate", "npc_say", "whisper_player"].includes(d.tool) ? "Post" : "Do it"}</button>
        ${d.tool === "narrate" && voiceReady() ? `<button type="button" data-post="${d.id}" data-aloud="1"><i class="fa-solid fa-volume-high"></i> Post and read aloud</button>` : ""}
        ${["narrate", "npc_say", "request_roll", "roll_for_npc", "whisper_player"].includes(d.tool) ? `<button type="button" data-edit-toggle="${d.id}">${editing ? "Done" : "Edit"}</button>` : ""}
        <button type="button" data-discard="${d.id}">Discard</button></div>`;
    return `<div class="cg-draft ${d.status}" data-draft="${d.id}"><div class="cg-draft-head"><i class="fa-solid fa-pen-nib"></i> Draft: ${esc(d.title ?? d.tool)}${from} ${status}</div>${body}${buttons}</div>`;
  }

  _replaceHTML(result, content) {
    content.replaceChildren(result);
    const log = result.querySelector(".cg-log");
    log.scrollTop = log.scrollHeight;
    const ta = result.querySelector("textarea[name=q]");
    ta?.addEventListener("input", () => { this.#draftText = ta.value; });
    ta?.addEventListener("keydown", ev => { if (ev.key === "Enter" && !ev.shiftKey) { ev.preventDefault(); result.querySelector(".cg-input").requestSubmit(); } });
    result.querySelector(".cg-input").addEventListener("submit", ev => { ev.preventDefault(); this.#send(ta.value); });
    result.querySelectorAll("[data-q]").forEach(b => b.addEventListener("click", () => this.#send(b.dataset.q)));
    result.querySelectorAll("[data-level]").forEach(b => b.addEventListener("click", async () => {
      const n = Number(b.dataset.level);
      await game.settings.set("mta20", "cogmLevel", n);
      // A Game master runs the game itself: Drafts first goes off. Levels 1 and 2 assist, so it comes back on.
      // (Either way the Storyteller can change it afterwards.)
      await game.settings.set("mta20", "cogmDrafts", n < 3);
      load().history.push({ role: "note", text: `Control level ${n}: ${LEVELS[n].label}. ${LEVELS[n].hint} Drafts first is ${n < 3 ? "on: you approve each step" : "off: it acts at once (tick it to approve each step)"}.` });
      save();
      this.render();
    }));
    result.querySelector("[data-act=all]")?.addEventListener("click", async () => {
      for (const d of draftList().filter(x => x.status === "pending").sort((x, y) => x.created - y.created)) {
        try { await postDraft(d.id); }
        catch (err) { ui.notifications.error(`Stopped at "${d.title}": ${err.message}`); break; }
      }
      this.render();
    });
    result.querySelectorAll("[data-set]").forEach(cb => cb.addEventListener("change", async () => { await game.settings.set("mta20", cb.dataset.set, cb.checked); this.render(); }));
    result.querySelector("[data-act=new]")?.addEventListener("click", async () => {
      const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: "New co-GM session" }, content: "<p>Clear this conversation and discard its waiting drafts?</p>" });
      if (ok) newSession();
    });
    result.querySelector("[data-act=bible]")?.addEventListener("click", async () => {
      const j = bibleJournal();
      if (j) return j.sheet.render(true);
      ui.notifications.info(cogmLevel() >= 3 ? "There's no story bible yet: use Prepare the story bible." : "There's no story bible yet. At level 3 (Game master) the co-GM can prepare one, or ask it to write story notes.");
    });
    result.querySelector("[data-act=stop]")?.addEventListener("click", () => busy?.abort());
    result.querySelector("[data-act=setup]")?.addEventListener("click", async () => { const { CogmSetup } = await import("./cogm-bridge.mjs"); new CogmSetup().render(true); });
    result.querySelector("[data-act=ai]")?.addEventListener("click", () => game.mta20.aiSettings?.());
    result.querySelectorAll("[data-edit-toggle]").forEach(b => b.addEventListener("click", () => {
      const id = b.dataset.editToggle;
      if (this.#editing.has(id)) { this.#saveEdits(result, id); this.#editing.delete(id); } else this.#editing.add(id);
      this.render();
    }));
    result.querySelectorAll("[data-post]").forEach(b => b.addEventListener("click", async () => {
      const id = b.dataset.post;
      const edits = this.#saveEdits(result, id);
      this.#editing.delete(id);
      try { await postDraft(id, { args: edits, readAloud: !!b.dataset.aloud }); }
      catch (err) { ui.notifications.error(`Couldn't post the draft: ${err.message}`); }
      this.render();
    }));
    result.querySelectorAll("[data-discard]").forEach(b => b.addEventListener("click", () => { discardDraft(b.dataset.discard); this.render(); }));
  }

  /** Copy edited fields into the draft (they stay if the window re-renders). */
  #saveEdits(root, id) {
    const card = root.querySelector(`[data-draft="${id}"]`);
    const d = draftList().find(x => x.id === id);
    if (!card || !d) return {};
    const edits = {};
    card.querySelectorAll("[data-edit]").forEach(i => { edits[i.dataset.edit] = i.type === "number" ? Number(i.value) : i.value; });
    Object.assign(d.args, edits);
    // The draft's title follows the edits (difficulty, dice).
    if ("difficulty" in edits || "dice" in edits) d.title = d.title.replace(/( [+−]\d+ di(?:e|ce))?, difficulty \d+/, `${Number(d.args.dice) ? ` ${d.args.dice > 0 ? "+" : "−"}${Math.abs(d.args.dice)} ${Math.abs(d.args.dice) === 1 ? "die" : "dice"}` : ""}, difficulty ${d.args.difficulty}`);
    return edits;
  }

  async #send(text) {
    const q = String(text ?? "").trim();
    if (!q || busy) return;
    this.#draftText = "";
    try { await askCogm(q, { kind: "ask" }); }
    catch (err) { if (err.kind !== "cancelled") ui.notifications.error(`Co-GM: ${err.message}`); }
  }

  async close(options) { await super.close(options); }
}
