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
import { TOOLS, TOOL_DEFS, TALK, runTool, draftList, postDraft, discardDraft, draftTitle, LEVELS, cogmLevel, toolDefsFor, isActing, bibleText, bibleJournal, BIBLE, worldIsEmpty, adventureRunning, prepareRoll } from "./cogm-bridge.mjs";
import { rulingHtml } from "../rules/guardrails.mjs";
import { onEveryDocument } from "../detached.mjs";
import { tierAllows } from "../tiers.mjs";
import { directing, registerCombatDirector } from "./combat-director.mjs";
import { withHouseStyle } from "../advanced.mjs";
import { t } from "../i18n.mjs";
import { diceWord } from "./cogm-tools/common.mjs";
const TIER_OFF = () => t("MTA20.CoGM.TierOff");
import { playedAdventures } from "./adventures.mjs";
import { chronicle, chronicleText, chronicleEmpty } from "./chronicle.mjs";
import { fmt as storyDate } from "./clock.mjs";
import { RULINGS } from "../ai/rulings.mjs";

const { ApplicationV2 } = foundry.applications.api;
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const S = (k, d) => { try { return game.settings.get("mta20", k); } catch { return d; } };
/** Prompts the co-GM window's buttons send, shared with the AI Storyteller window (apps/ai-session.mjs). */
export const PROMPTS = {
  createAdventure: "Create a new adventure for this group with create_adventure. If I've given you an idea in this conversation, use it; otherwise invent one around the player characters. Tell me in two sentences what you're making.",
  startSession: "Start the session. If this world has no adventure yet, create one first and wait until it's ready. Otherwise: read the story bible and the latest recap. If the chronicle's clock isn't set yet (read_chronicle), set the story's date and time with set_story_time from the bible or the journals (a sensible one when they don't say). Then open the scene for the players with a short narration (read aloud). In the opening scene, call for an easy first roll as part of the story (request_roll, a low difficulty, something a character would naturally do), never as a tutorial. End by asking what they do. Log the session start."
};
/** Tool rounds per question: a Game master setting a whole scene needs more steps than a quick answer. */
const maxRounds = () => (cogmLevel() >= 3 ? 16 : 10);
const NOTHING = "(nothing)";

const SYSTEM = `You are the co-GM (co-Storyteller) for a Mage: The Ascension 20th Anniversary Edition (M20) game in Foundry VTT. You talk privately with the human Storyteller in the Co-GM window: only they read your replies. Players never see them.
How to work:
- Look before you answer: use the tools (scene, map, characters, chat, combat, journals, rules) instead of guessing.
- The system does all dice maths, and works out difficulties itself. For a roll, name the traits and the circumstances that move the difficulty from the standard 6 (modifiers, each +1 to +3 harder or -1 to -3 easier, M20 p. 386); the system adds them to the standard difficulty (or the rules' own number for the trait) and uses its total. Give the difficulty you expect too; if it differs, the Storyteller sees both, and the system's number is used. Magick difficulties come from Cast Magick (highest Sphere, style, modifiers, Quintessence).
- Use bonus or penalty dice (dice, with dice_reason) only for what the rules give as dice: good or poor tools, teamwork, aiming, a specific injury or advantage. Never count one circumstance as both. Wound penalties are applied by the system; don't add them.
- Rulings cite their source. For a rules question, look it up with lookup_rule and give the answer with give_ruling, its source set to the cite lookup_rule returned (a Mage Reference section, or a book and page). A difficulty or success count you set gets its source too (source on request_roll and roll_for_npc). With no source, it is shown to the Storyteller as a Judgement call: your opinion, not the book.
- Some calls the book leaves to the Storyteller: whether an Effect is coincidental or vulgar, whether witnesses count, what's plausible. Never decide those on your own: give your view with give_ruling and storyteller_call true, and ask the Storyteller what they decide.
- To speak to the table use narrate, npc_say and request_roll. While "Drafts first" is on these create drafts the Storyteller approves; tell them briefly what you drafted. Never speak for player characters.
- Narration: a few vivid sentences in the World of Darkness's tone, second person or present tense, no rules talk.
- Keep replies to the Storyteller short and practical: the answer first, then the reason. Use plain text, short paragraphs or "- " lists.
- Messages starting with [Table update] report what just happened at the table. If a draft would help (narrating a roll's result, an NPC's reaction, a roll to ask for next), make it and say so in one line; if nothing is worth doing, reply exactly ${NOTHING}`;

/** What the window shows for each tool call. */
const A = (key, data) => t(`MTA20.CoGM.Activity.${key}`, data);
const npc = () => A("DefaultNpc");
const ACTIVITY = {
  table_status: () => ["fa-users", A("TableStatus")],
  describe_scene: () => ["fa-map", A("DescribeScene")],
  view_map: () => ["fa-image", A("ViewMap")],
  get_character: a => ["fa-user", a.name != null ? A("GetCharacter", { name: a.name }) : A("GetCharacterNone")],
  read_chat: () => ["fa-comments", A("ReadChat")],
  combat_status: () => ["fa-swords", A("CombatStatus")],
  search_journals: a => ["fa-book", A("SearchJournals", { query: a.query ?? "" })],
  read_journal: a => ["fa-book-open", A("ReadJournal", { name: a.name ?? A("DefaultJournal") })],
  lookup_rule: a => ["fa-scale-balanced", A("LookupRule", { question: a.question ?? "" })],
  give_ruling: () => ["fa-scale-balanced", A("GiveRuling")],
  narrate: () => ["fa-feather", A("Narrate")],
  npc_say: a => ["fa-comment", A("NpcSay", { name: a.name ?? npc() })],
  request_roll: a => ["fa-dice-d10", A("RequestRoll", { name: a.character ?? A("DefaultPlayer") })],
  move_token: a => ["fa-person-walking", A("MoveToken", { name: a.name ?? "" })],
  show_token: a => ["fa-eye", A(a.visible === false ? "Hide" : "Reveal", { name: a.name ?? "" })],
  roll_for_npc: a => ["fa-dice", A("RollForNpc", { name: a.name ?? npc() })],
  npc_attack: a => ["fa-crosshairs", A("NpcAttack", { attacker: a.attacker ?? npc(), target: a.target ?? "" })],
  npc_use_item: a => ["fa-toolbox", A("NpcUseItem", { name: a.name ?? npc(), item: a.item ?? "" })],
  npc_cast: a => ["fa-wand-sparkles", A("NpcCast", { name: a.name ?? npc() })],
  npc_defend: a => ["fa-shield-halved", A("NpcDefend", { name: a.name ?? npc(), defence: a.defence ?? "" })],
  npc_take_damage: a => ["fa-heart-crack", A("NpcTakeDamage", { name: a.name ?? npc() })],
  npc_resist: a => ["fa-shield-heart", A("NpcResist", { name: a.name ?? npc() })],
  set_lighting: () => ["fa-lightbulb", A("SetLighting")],
  apply_hazard: a => ["fa-fire", A("ApplyHazard", { list: (a.targets ?? []).join(", ") })],
  set_ambience: () => ["fa-music", A("SetAmbience")],
  set_roll_modifiers: a => ["fa-scale-unbalanced", (a.modifiers ?? []).length ? A("RollModifiers", { list: (a.modifiers ?? []).map(m => m.label).join(", ") }) : A("ClearRollModifiers")],
  start_combat: () => ["fa-swords", A("StartCombat")],
  next_turn: () => ["fa-forward-step", A("NextTurn")],
  end_combat: () => ["fa-flag-checkered", A("EndCombat")],
  read_story_notes: () => ["fa-book-bookmark", A("ReadStoryNotes")],
  read_chronicle: () => ["fa-timeline", A("ReadChronicle")],
  update_story_notes: a => ["fa-pen", A("UpdateStoryNotes", { section: a.section ?? "" })],
  whisper_player: a => ["fa-user-secret", A("WhisperPlayer", { name: a.player ?? "" })],
  roll_damage: a => ["fa-droplet", A("RollDamage", { name: a.attacker ?? npc() })],
  change_scene: a => ["fa-map", A("ChangeScene", { name: a.name ?? A("DefaultScene") })],
  set_story_time: a => ["fa-clock", A("SetStoryTime", { date: a.date ?? "" })]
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

/** Forget the conversation held in memory, so the next use reads it again from the Storyteller's flag. */
export function reloadSession() { session = null; refresh(); }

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
  2: "Your control level is 2 (Hands on the map): you can also move and reveal NPC tokens (move_token, show_token), roll for NPCs (roll_for_npc), attack with them (npc_attack), use their gadgets, Wonders and drugs (npc_use_item), cast for mage NPCs (npc_cast), hold or roll their defences (npc_defend: hold a dodge or countermagick on their turn; roll it when an attack or Effect comes at them). When a player's weapon damage against an NPC has been rolled, or a player's damaging Effect lands on one (after any countermagick), the NPC soaks and takes it with npc_take_damage: the players can't apply damage to your NPCs. A status a weapon, gadget or drug leaves (a sedative, a jolt) is resisted through the card the system posts, by whoever owns the target: npc_resist for your NPCs, the player's own Resist button for theirs. Never request_roll a separate resistance for it, and narrate the status only from that card's result. At level 3 with Drafts off, a player's damage against your NPCs is applied by the system a few seconds after it lands if you haven't applied it: never narrate a dodge, a miss or a defence the cards don't show. At level 3 with Drafts off the system runs a fight itself once it has started (it asks you for each NPC's choice and narrates from the cards): start it with start_combat, then wait for the update that it's over. A player rolls their own damage; roll_damage is for your NPCs' hits. In a fight, players attack and cast from their own sheets: never request_roll a player's attack, spell or defence. Narrate a status as its card describes it (Sedated: two dice off every roll; stunned: they only stagger), not as more than that. An NPC takes one action a turn (an attack, a casting or using an item), plus at most a held defence: hold the defence first, and its dice are split with the action as the rules say, set lighting and ambience, and start, advance and end fights. Never move or act for player characters. On an NPC's turn: check combat_status and describe_scene, move it if needed (melee needs it next to its target), attack or act, narrate it in a sentence or two, and always finish with next_turn, naming the NPC as current (even when it only waits or talks); a player ends their own turn, drafted last so approving them all hands the fight on. Drafted steps run in the order you make them, once the Storyteller approves; you won't see their dice until then. So never narrate how a drafted roll turns out (a hit, a defence holding, a spell landing): draft the roll, and narrate the outcome only when the Storyteller asks after it, from the cards in chat (read_chat). Narration that sets up the action is fine. When a character is hurt by the world (a fall, fire, electricity, an explosion, drowning or suffocation, hunger, thirst, harsh weather, poison, drugs or disease), use apply_hazard with the right kind and size instead of inventing damage, then narrate from its cards; a player's character rolls its own soak or Stamina there.",
  3: `Your control level is 3 (Game master): you run the game for the players. Everything from level 2, plus change_scene and set_story_time, and you act on [Table update] messages by yourself. The game loop:
- A player says what their character does: decide whether it needs a roll. Trivial or certain: narrate the result. Uncertain: request_roll with the traits and a difficulty (and say why in a few words), then wait; don't narrate the outcome yet.
- A roll comes back: narrate the outcome from its successes (botch: something goes wrong; more successes: better results; magick: the Effect and any Paradox as the card shows), then show what changes and end with a prompt to the players ("What do you do?") when it's their move.
- A player whispers to the Storyteller: answer them with whisper_player, never in public. If what they do needs a roll, request_roll with secret true, and when that result comes back give the outcome with whisper_player, not narrate.
- Several players: each update can hold actions from different players; answer every one of them (one narration can cover them all), and ask each character for their own roll.
- Combat: NPC turns as at level 2 (after a hit, let the target defend, then roll_damage); players act on their own turns.
- Hazards: When a character is hurt by the world (a fall, fire, electricity, an explosion, drowning or suffocation, hunger, thirst, harsh weather, poison, drugs or disease), use apply_hazard with the right kind and size instead of inventing damage, then narrate from its cards; a player's character rolls its own soak or Stamina there. That includes harm an NPC's turn or the scene causes (a shove off a ledge, a burning car, gas in the vents): apply_hazard on the victims, never damage made up in the narration.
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
  if (!game.user.isGM) throw new Error(t("MTA20.CoGM.Error.OnlyStorytellerUse"));
  if (!tierAllows("cogm")) throw new Error(TIER_OFF());
  if (!aiReady()) throw new Error(t("MTA20.CoGM.Error.SetUpAi"));
  if (busy) throw new Error(t("MTA20.CoGM.Error.Busy"));
  const s = load();
  s.history.push({ role: "user", text, kind, time: Date.now() });
  const made = [], rulings = [];
  busy = new AbortController();
  refresh();
  try {
    for (let round = 0, max = maxRounds(); round < max; round++) {
      const r = await chatWithTools({ system: withHouseStyle([SYSTEM, RULINGS, sceneLine()], "cogm"), history: forModel(s.history), tools: toolDefsFor(cogmLevel()), signal: busy.signal, maxTokens: 4000 });
      s.cost += r.cost ?? 0;
      s.model = r.model;
      s.history.push({ role: "assistant", text: r.text ?? "", calls: r.calls ?? [], raw: r.raw, kind });
      refresh();
      if (!r.calls?.length) return { text: r.text ?? "", drafts: made, rulings };
      for (const c of r.calls) {
        let result, images;
        try {
          const out = await runTool(c.name, c.args ?? {}, { source: "foundry" });
          if (out?.image) { images = [out.image]; result = JSON.stringify({ note: out.note ?? "Picture attached." }); }
          else result = JSON.stringify(out ?? {});
          if (out?.draftId) made.push(out.draftId);
          if (c.name === "give_ruling" && out?.shown) rulings.push(c.args ?? {});
        } catch (err) {
          result = JSON.stringify({ error: err.message ?? String(err) });
        }
        s.history.push({ role: "tool", id: c.id, name: c.name, args: c.args ?? {}, result: result.length > 12000 ? result.slice(0, 12000) + "…(cut)" : result, images, kind });
        refresh();
      }
    }
    const note = t("MTA20.CoGM.Note.TooManyRounds");
    s.history.push({ role: "note", text: note });
    return { text: note, drafts: made, rulings };
  } catch (err) {
    s.history.push({ role: "note", text: err.kind === "cancelled" ? t("MTA20.CoGM.Note.Stopped") : t("MTA20.CoGM.Note.Error", { error: err.message }), error: err.kind !== "cancelled" });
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

const listening = () => tierAllows("cogm") && (S("cogmListen", false) || cogmLevel() >= 3);

function onChat(m) {
  if (!listening() || game.user !== game.users.activeGM || !aiReady()) return;
  // A fight the combat director runs (level 3, Drafts off): it decides and narrates; the co-GM waits for the end.
  if (directing()) return;
  const f = m.flags?.mta20 ?? {};
  if (f.cogm || isActing()) return;
  const roll = f.successes !== undefined || f.outcome;
  // Players' messages and everyone's rolls; the Storyteller's own chat lines are left alone.
  // (Spoken lines count even from the Storyteller's account: at a shared computer the players talk through it.)
  // Solo in one window: the Storyteller's own in-character lines as their chosen character count too (soloLine).
  const solo = soloLine(m);
  if (!roll && m.author?.isGM && !f.spoken && !solo) return;
  const who = m.speaker?.alias || game.actors.get(m.speaker?.actor)?.name || m.author?.name || "Someone";
  const body = `${m.flavor ?? ""} ${m.content ?? ""}`;
  const textOnly = (f.spoken ? m.content ?? "" : body).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 400);
  // A rote's own words (what it does: "a lash of raw kinetic force") go with its roll, so the narration matches it.
  const roteDesc = f.roteId ? (game.actors.get(m.speaker?.actor)?.items.get(f.roteId)?.system?.description ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 240) : "";
  const toGM = m.whisper?.length && m.whisper.every(id => game.users.get(id)?.isGM);
  const player = m.author && !m.author.isGM ? ` (player ${m.author.name})` : solo ? " (played by the Storyteller, solo)" : f.spoken && !f.unnamed ? " (spoken at the shared computer)" : "";
  listenQueue.push(roll ? `${who}${player} rolled: ${textOnly} (${f.successes ?? 0} successes${f.outcome ? `, ${f.outcome}` : ""}).${roteDesc ? ` The rote: ${roteDesc}` : ""}`
    : toGM ? `${who}${player} whispered privately to the Storyteller: ${textOnly} (answer with whisper_player)` : f.spoken && f.unnamed ? `Someone at the table, spoken without saying who (speech to text; "I" is unknown${f.voice?.name ? `; by voice it's probably ${f.voice.name} (${f.voice.score}% alike), not certain` : ""}: ask which character, or work it out from the situation): ${textOnly}`
    : f.spoken ? `${who}${player}, spoken${f.voice?.sure ? " (recognised by voice)" : ""} (speech to text; their words in character, or what they do: "I…" is ${who} acting): ${textOnly}`
    : `${who}${player}: ${textOnly}`);
  scheduleListen();
}

/**
 * Solo in one window: is this the Storyteller speaking in character as the character they play (setting cogmSolo)?
 * Only their own message, as that actor, in character or an emote, to everyone: not out of character, not a whisper,
 * not a command, and never anything the co-GM made (those carry flags.mta20.cogm, skipped before this).
 */
export function soloLine(m) {
  const id = S("cogmSolo", "");
  if (!id || !m || m.author?.id !== game.user.id || m.speaker?.actor !== id) return false;
  const ST = CONST.CHAT_MESSAGE_STYLES ?? {};
  if (![ST.IC, ST.EMOTE].includes(m.style)) return false;
  if (m.whisper?.length || m.blind) return false;
  if (/^\s*\//.test((m.content ?? "").replace(/<[^>]+>/g, ""))) return false;
  return true;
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

/**
 * Level 3 with Drafts off, the AI running the NPCs: a player's damage that lands on one of them is applied by the system
 * if the AI hasn't, a few seconds after the card (soak and wounds by the usual rules, through npc_take_damage). A spell
 * that a defence could still answer waits longer, so a held countermagick or dodge is rolled first.
 */
const autoTimers = new Map(), autoDone = new Set();
/** The buttons only an NPC's owner may press, pressed for it: a maneuver's status (Sweep, Tackle...) and resisting a Mind
 *  Effect (mages and Night-Folk free; a Sleeper spends Willpower, when they have it). Each once per card. */
function autoNpcButtons(m, tpl) {
  const npc = u => { const d = fromUuidSync(u); const a = d?.actor ?? d; return a && !a.hasPlayerOwner ? a : null; };
  for (const b of tpl.content.querySelectorAll('[data-mta-action="setStatus"]')) {
    const targets = String(b.dataset.targets ?? "").split(",").filter(u => npc(u));
    const key = `${m.id}:status:${b.dataset.status}:${targets.join(",")}`;
    if (!targets.length || autoDone.has(key)) continue;
    autoDone.add(key);
    setTimeout(() => import("../dice/combat-extras.mjs").then(X => X.setStatusOn({ ...b.dataset, targets: targets.join(",") })).catch(err => console.warn("mta20 | co-GM status", err.message)), 1500);
  }
  for (const b of tpl.content.querySelectorAll('[data-mta-action="resistMind"]')) {
    const a = npc(b.dataset.target); const key = `${m.id}:mind:${b.dataset.target}`;
    if (!a || autoDone.has(key)) continue;
    autoDone.add(key);
    if (["mortal", "sorcerer"].includes(a.type) && !(a.system.willpower?.value > 0)) continue;
    setTimeout(() => import("../dice/cast.mjs").then(C => C.resistMind({ ...b.dataset }, { auto: true })).catch(err => console.warn("mta20 | co-GM resist", err.message)), 1500);
  }
}
function autoApply(m) {
  if (game.user !== game.users.activeGM || cogmLevel() < 3 || S("cogmDrafts", true) || !tierAllows("cogm")) return;
  const tpl = document.createElement("template"); tpl.innerHTML = m.content ?? "";
  autoNpcButtons(m, tpl);
  const btns = [...tpl.content.querySelectorAll('[data-mta-action="apply"][data-soak="1"], [data-mta-action="magickDamage"]')];
  if (!btns.length) return;
  const magick = btns.some(b => b.dataset.mtaAction === "magickDamage");
  for (const u of new Set(btns.flatMap(b => String(b.dataset.targets ?? "").split(",").filter(Boolean)))) {
    const doc = fromUuidSync(u), tok = doc?.documentName === "Token" ? doc : doc?.getActiveTokens?.()[0]?.document;
    if (!tok || !tok.actor || tok.actor.hasPlayerOwner) continue;
    const answerable = [...tpl.content.querySelectorAll('[data-mta-action="defend"]')].some(b => [tok.uuid, tok.actor.uuid].includes(b.dataset.target));
    clearTimeout(autoTimers.get(tok.uuid));
    autoTimers.set(tok.uuid, setTimeout(async () => {
      autoTimers.delete(tok.uuid);
      // Nothing waiting any more (the AI applied it, or a defence took it all): npc_take_damage says so, and that's fine.
      try { const { tools } = await import("./cogm-tools/npc-actions.mjs"); await tools.npc_take_damage({ name: tok.name }); } catch { /* nothing to apply */ }
    }, magick && answerable ? 25000 : 7000));
  }
}

async function autoStart(cb, ch) {
  if (!("initiative" in ch) || game.user !== game.users.activeGM) return;
  const c = cb.parent;
  if (!c?.getFlag("mta20", "autoStart") || c.started || c.combatants.some(x => x.initiative == null)) return;
  await c.unsetFlag("mta20", "autoStart");
  await c.startCombat();
  const now = c.combatant;
  if (now?.actor?.hasPlayerOwner && listening() && aiReady() && !directing()) { listenQueue.push(`Initiative is in and the fight has started: round 1, ${now.name}'s turn (a player character).`); scheduleListen(); }
}

/** A line for the co-GM's next table update (the combat director, when a fight ends). */
export function tableUpdate(text) { if (!listening() || game.user !== game.users.activeGM || !aiReady()) return; listenQueue.push(text); scheduleListen(); }

/** At level 2+ while listening (always at level 3): an NPC's turn comes up, so the co-GM plans it. */
function onTurn(combat, changes) {
  if (!("turn" in changes || "round" in changes) || !combat.started) return;
  if (cogmLevel() < 2 || !listening() || game.user !== game.users.activeGM || !aiReady()) return;
  if (directing()) return;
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
    s.history.push({ role: "note", text: t("MTA20.CoGM.Note.AdventureFailed", { error: r.error }), error: true }); save(); refresh();
    if (cogmLevel() >= 3) { listenQueue.push(`Creating the adventure failed: ${r.error}. Tell the Storyteller.`); scheduleListen(); }
    return;
  }
  ui.notifications.info(t("MTA20.CoGM.Notify.AdventureReady", { name: r.journal }));
  const what = `The adventure "${r.journal}" is ready after ${r.minutes} minutes: maps ${r.maps.length ? r.maps.join(", ") : "none"}, ${r.npcs} NPCs, ${r.items} items${r.failed.length ? `; not built: ${r.failed.join("; ")}` : ""}.`;
  if (cogmLevel() >= 3) { listenQueue.push(`${what} Next: read it (read_journal "${r.journal}"), prepare the story bible from it (replace every section), change_scene to its first map, and start the session for the players.`); scheduleListen(); }
  else {
    const shown = t(r.failed.length ? "MTA20.CoGM.Note.AdventureReadyFailed" : "MTA20.CoGM.Note.AdventureReady", { name: r.journal, minutes: r.minutes,
      maps: r.maps.length ? r.maps.join(", ") : t("MTA20.CoGM.Note.NoMaps"), npcs: r.npcs, items: r.items, failed: r.failed.join("; ") });
    s.history.push({ role: "note", text: shown }); save(); refresh();
  }
}

export function registerCogm() {
  Hooks.on("mta20CogmAdventure", r => { try { onAdventure(r); } catch (err) { console.warn("mta20 | co-GM", err); } });
  Hooks.on("updateCombat", (c, ch) => { try { onTurn(c, ch); } catch (err) { console.warn("mta20 | co-GM", err); } });
  registerCombatDirector();
  // A fight the co-GM set up waits for the players' initiative; the last roll starts it (and the co-GM hears whose turn it is).
  Hooks.on("updateCombatant", (cb, ch) => { try { autoStart(cb, ch); } catch (err) { console.warn("mta20 | co-GM", err); } });
  game.settings.register("mta20", "cogmSeedsUsed", { scope: "world", config: false, type: Array, default: [] });
  game.settings.register("mta20", "cogmDrafts", { scope: "client", config: false, type: Boolean, default: true });
  game.settings.register("mta20", "cogmListen", { scope: "client", config: false, type: Boolean, default: false });
  // Solo in one window: the actor the Storyteller plays themself; their in-character lines as it reach the co-GM.
  game.settings.register("mta20", "cogmSolo", { scope: "client", config: false, type: String, default: "", onChange: () => Hooks.callAll("mta20SoloChanged") });
  Hooks.on("createChatMessage", m => { try { onChat(m); } catch (err) { console.warn("mta20 | co-GM", err); } try { autoApply(m); } catch (err) { console.warn("mta20 | co-GM", err); } });
  // Roll cards get their buttons in an update right after they're made: the level-3 guard looks again then.
  Hooks.on("updateChatMessage", (m, ch) => { if ("content" in ch) try { autoApply(m); } catch (err) { console.warn("mta20 | co-GM", err); } });
  // Drafts (from this window's AI or from Claude Desktop) appear in the window.
  Hooks.on("mta20CogmDrafts", d => {
    if (d?.status === "pending" && d.source === "claude" && !CogmWindow.instance?.rendered) {
      ui.notifications.info(t("MTA20.CoGM.Notify.ClaudeDrafted"));
      openCogm();
    }
    refresh();
  });
  Hooks.on("chatMessage", (log, message) => {
    const text = String(message).replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
    const m = text.match(/^\/co-?gm\b\s*(.*)$/i);
    if (!m) return true;
    if (!game.user.isGM) { ui.notifications.warn(t("MTA20.CoGM.Notify.OnlyStorytellerAsk")); return false; }
    if (!tierAllows("cogm")) { ui.notifications.warn(TIER_OFF()); return false; }
    const q = m[1].trim();
    // No text AI yet: say how to set it up (the window shows the link) instead of an error after the question.
    if (!aiReady()) { ui.notifications.info(t("MTA20.CoGM.Notify.SetUpFirst")); openCogm(); return false; }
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
  const note = html => ChatMessage.implementation.create({ speaker: { alias: t("MTA20.CoGM.Speaker.CoGM") }, whisper, content: `<div class="mta-card mta-cogm-note">${html}</div>`, flags: { mta20: { kind: "cogmNote", cogm: true } } });
  ui.notifications.info(t("MTA20.CoGM.Notify.Asking"));
  try {
    const { text, drafts, rulings = [] } = await askCogm(q, { kind: "chat" });
    const paras = md(text || t("MTA20.CoGM.Chat.NoAnswer")) + rulings.map(r => rulingHtml(r)).join("");
    const pending = drafts.filter(id => draftList().find(d => d.id === id && d.status === "pending")).length;
    await note(`<p class="mta-hint">${t("MTA20.CoGM.Chat.YouAsked", { question: esc(q) })}</p>${paras}${pending ? `<p><a class="mta-chat-btn" data-cogm-open><i class="fa-solid fa-wand-sparkles"></i> ${t(pending > 1 ? "MTA20.CoGM.Chat.DraftsWaitingOther" : "MTA20.CoGM.Chat.DraftsWaitingOne", { n: pending })}</a></p>` : ""}`);
  } catch (err) {
    await note(`<p>${t("MTA20.CoGM.Chat.CouldNotAnswer", { error: esc(err.message) })}</p>`);
  }
}

export function openCogm() {
  if (!game.user.isGM) return ui.notifications.warn(t("MTA20.CoGM.Error.OnlyStorytellerUse"));
  if (!tierAllows("cogm")) return ui.notifications.warn(TIER_OFF());
  (CogmWindow.instance ??= new CogmWindow()).render(true);
}

const pendingCount = () => draftList().filter(d => d.status === "pending").length;

function refresh() { if (CogmWindow.instance?.rendered) CogmWindow.instance.render(); }

/* -------------------------------------------- */
/*  The window                                  */
/* -------------------------------------------- */

const paras = x => String(x ?? "").trim().split(/\n{2,}/).map(p => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("");
/** The AI's replies: paragraphs, "- " lists, **bold** and *italics* (everything else escaped). */
const inline = x => esc(x).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/(^|[^*\w])\*(?!\s)(.+?)\*(?!\w)/g, "$1<i>$2</i>").replace(/(^|\W)_(?!\s)(.+?)_(?!\w)/g, "$1<i>$2</i>");
const md = x => String(x ?? "").trim().split(/\n{2,}/).map(block => {
  const lines = block.split("\n");
  if (lines.every(l => /^\s*[-*•]\s+/.test(l))) return `<ul>${lines.map(l => `<li>${inline(l.replace(/^\s*[-*•]\s+/, ""))}</li>`).join("")}</ul>`;
  return `<p>${lines.map(inline).join("<br>")}</p>`;
}).join("");

export class CogmWindow extends ApplicationV2 {
  static instance = null;
  static DEFAULT_OPTIONS = {
    id: "mta20-cogm", classes: ["mta20", "mta-cogm"], window: { title: "MTA20.CoGM.Window.Title", icon: "fa-solid fa-hat-wizard", resizable: true },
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
        const txt = String(h.text ?? "").trim();
        if (txt && !(h.kind === "listen" && txt === NOTHING)) items.push(`<div class="cg-ai">${md(txt)}</div>`);
      } else if (h.role === "tool") {
        let res = {}; try { res = JSON.parse(h.result); } catch {}
        if (res.draftId) {
          const d = drafts.find(x => x.id === res.draftId);
          if (d) { shown.add(d.id); items.push(this.#draftCard(d)); continue; }
        }
        // A ruling shows as a card: its source, or "Judgement call", or the Storyteller's call.
        if (h.name === "give_ruling" && !res.error) { items.push(`<div class="cg-ruling">${rulingHtml(h.args ?? {})}</div>`); continue; }
        const [icon, label] = (ACTIVITY[h.name] ?? (() => ["fa-gear", h.name]))(h.args ?? {});
        items.push(`<span class="cg-chip${res.error ? " err" : ""}" data-tooltip="${esc(res.error ?? "")}"><i class="fa-solid ${icon}"></i> ${esc(res.error ? t("MTA20.CoGM.Window.ChipFailed", { label }) : label)}</span>`);
      } else if (h.role === "note") items.push(`<div class="cg-note${h.error ? " err" : ""}">${esc(h.text)}</div>`);
    }
    // Drafts that came from Claude Desktop (not part of this conversation).
    const outside = drafts.filter(d => d.status === "pending" && !shown.has(d.id));
    const header = `<div class="cg-bar">
        <span class="cg-model">${ready ? t("MTA20.CoGM.Window.ModelCost", { model: esc(s.model ?? cfg.model), cost: money(s.cost || 0) }) : t("MTA20.CoGM.Window.NotSetUp")}</span>
        <a data-act="bible" data-tooltip="${esc(t("MTA20.CoGM.Window.BibleTip"))}"><i class="fa-solid fa-book-bookmark"></i></a>
        <a data-act="new" data-tooltip="${esc(t("MTA20.CoGM.Window.NewTip"))}"><i class="fa-solid fa-broom"></i></a>
        <a data-act="setup" data-tooltip="${esc(t("MTA20.CoGM.Window.SetupTip"))}"><i class="fa-solid fa-plug"></i></a>
      </div>
      <div class="cg-levels" role="radiogroup" aria-label="${esc(t("MTA20.CoGM.Window.LevelsAria"))}">${Object.entries(LEVELS).map(([n, l]) =>
        `<button type="button" class="${cogmLevel() === Number(n) ? "active" : ""}" data-level="${n}" data-tooltip="${esc(l.hint)}" aria-pressed="${cogmLevel() === Number(n)}"><i class="fa-solid ${l.icon}"></i> ${n}. ${esc(l.label)}</button>`).join("")}</div>
      <div class="cg-toggles">
        <label class="mta-check" data-tooltip="${esc(t("MTA20.CoGM.Window.DraftsTip"))}"><input type="checkbox" data-set="cogmDrafts" ${S("cogmDrafts", true) ? "checked" : ""}/> <span>${t("MTA20.CoGM.Window.Drafts")}</span></label>
        <label class="mta-check" data-tooltip="${esc(t(cogmLevel() >= 3 ? "MTA20.CoGM.Window.ListenTipLevel3" : "MTA20.CoGM.Window.ListenTip"))}"><input type="checkbox" data-set="cogmListen" ${listening() ? "checked" : ""} ${cogmLevel() >= 3 ? "disabled" : ""}/> <span>${t("MTA20.CoGM.Window.Listen")}</span></label>
      </div>`;
    const empty = ready ? `<div class="cg-empty"><p>${t("MTA20.CoGM.Window.EmptyReady")}</p><p class="mta-hint">${t("MTA20.CoGM.Window.EmptyTip")}</p></div>`
      : `<div class="cg-empty"><p>${t("MTA20.CoGM.Window.EmptyNotReady", { link: `<a data-act="ai">${t("MTA20.CoGM.Window.ConfigureAi")}</a>` })}</p></div>`;
    el.innerHTML = `${header}
      <div class="cg-log">${items.length ? items.join("") : empty}
        ${outside.length ? `<div class="cg-outside"><div class="cg-note">${t("MTA20.CoGM.Window.WaitingDrafts")}</div>${outside.map(d => this.#draftCard(d)).join("")}</div>` : ""}
        ${pendingCount() > 1 ? `<div class="cg-allbar"><button type="button" data-act="all"><i class="fa-solid fa-check-double"></i> ${t("MTA20.CoGM.Window.ApproveAll", { n: pendingCount() })}</button></div>` : ""}
        ${busy ? `<div class="cg-busy"><i class="fa-solid fa-spinner fa-spin"></i> ${t("MTA20.CoGM.Window.Thinking")} <a data-act="stop">${t("MTA20.Common.Stop")}</a></div>` : ""}
      </div>
      <div class="cg-quick" ${ready ? "" : "hidden"}>
        <button type="button" data-q="What's happening at the table right now? Brief me.">${t("MTA20.CoGM.Quick.WhatsHappening")}</button>
        <button type="button" data-q="Suggest a twist that fits this scene and the characters.">${t("MTA20.CoGM.Quick.Twist")}</button>
        <button type="button" data-q="Describe the scene for the players, as a narration draft.">${t("MTA20.CoGM.Quick.Describe")}</button>
        <button type="button" data-q="What should the NPCs here do next? Draft their lines if they speak${cogmLevel() >= 2 ? ", and their moves and actions" : ""}.">${t("MTA20.CoGM.Quick.NpcsNext")}</button>
        ${cogmLevel() >= 2 && game.combat?.started ? `<button type="button" data-q="Run the current NPC's turn in this fight.">${t("MTA20.CoGM.Quick.RunNpcTurn")}</button>` : ""}
        ${cogmLevel() >= 3 ? `<button type="button" data-q="${esc(PROMPTS.createAdventure)}">${t("MTA20.CoGM.Quick.CreateAdventure")}</button>` : ""}
        ${cogmLevel() >= 3 ? `<button type="button" data-q="Prepare the story bible: read the journals (the story entries, recaps, NPC notes) and look at the current scene, then fill every section with update_story_notes (replace): premise, current situation, threads and clues, NPCs and agendas, secrets. Then tell me briefly what you wrote and what's missing.">${t("MTA20.CoGM.Quick.PrepareBible")}</button>
        <button type="button" data-q="${esc(PROMPTS.startSession)}">${t("MTA20.CoGM.Quick.StartSession")}</button>` : ""}
      </div>
      ${ready ? `<form class="cg-input"><textarea name="q" rows="2" placeholder="${esc(t("MTA20.CoGM.Window.Placeholder"))}">${esc(this.#draftText)}</textarea>
        <button type="submit" ${!busy ? "" : "disabled"} data-tooltip="${esc(t("MTA20.CoGM.Window.SendTip"))}"><i class="fa-solid fa-paper-plane"></i></button></form>` : ""}`;
    return el;
  }

  #draftCard(d) {
    const a = d.args ?? {};
    const status = d.status !== "pending" ? `<span class="cg-done">${t(d.status === "posted" ? (["narrate", "npc_say", "request_roll"].includes(d.tool) ? "MTA20.CoGM.Draft.Posted" : "MTA20.Common.Done") : "MTA20.CoGM.Draft.Discarded")}</span>` : "";
    const from = d.source === "claude" ? ` <small>(Claude)</small>` : "";
    const editing = this.#editing.has(d.id) && d.status === "pending";
    let body;
    if (d.tool === "narrate") body = editing ? `<textarea data-edit="text" rows="4">${esc(a.text)}</textarea>` : `<div class="cg-prose">${paras(a.text)}</div>`;
    else if (d.tool === "npc_say") body = editing ? `<textarea data-edit="text" rows="3">${esc(a.text)}</textarea>` : `<div class="cg-prose">${t("MTA20.CoGM.Draft.Quote", { text: esc(a.text) })}</div>`;
    else if (d.tool === "request_roll" || d.tool === "roll_for_npc") {
      const n = Number(a.dice) || 0;
      // The system's difficulty (the AI's checked against the rules), its note, and its source or "Judgement call".
      let prep = null; try { prep = prepareRoll(d.tool === "roll_for_npc" ? { ...a, character: a.name } : a); } catch { /* the check shows in the title */ }
      const diff = prep?.diff ?? a.difficulty ?? 6;
      const guard = prep ? `${prep.diffNote ? `<p class="mta-warn mta-guard-note" data-guard="difficulty"><i class="fa-solid fa-scale-balanced"></i> ${esc(prep.diffNote)}</p>` : ""}`
        + `<p class="mta-hint mta-guard-src ${prep.source.cited ? "cited" : "judgement"}" data-guard="source"><i class="fa-solid ${prep.source.cited ? "fa-book" : "fa-scale-unbalanced"}"></i> ${esc(t("MTA20.Guard.Draft.Difficulty", { label: prep.source.label }))}</p>` : "";
      const diceText = n ? (a.dice_reason ? t("MTA20.CoGM.Draft.ExtraDiceReason", { dice: diceWord(n), reason: esc(a.dice_reason) }) : t("MTA20.CoGM.Draft.ExtraDice", { dice: diceWord(n) })) : "";
      body = editing
        ? `<div class="cg-edit-row"><label>${t("MTA20.Common.Difficulty")} <input type="number" data-edit="difficulty" data-sys="${esc(diff)}" min="2" max="10" value="${esc(diff)}"/></label>
            <label>${t("MTA20.CoGM.Draft.DiceLabel")} <input type="number" data-edit="dice" min="-10" max="10" value="${esc(n)}"/></label></div>
           <input type="text" data-edit="dice_reason" placeholder="${esc(t("MTA20.CoGM.Draft.DiceReasonPlaceholder"))}" value="${esc(a.dice_reason ?? "")}"/>
           ${d.tool === "request_roll" ? `<textarea data-edit="reason" rows="2">${esc(a.reason ?? "")}</textarea>` : ""}`
        : `<div>${t("MTA20.CoGM.Draft.Summary", { traits: esc((a.traits ?? []).join(" + ")), difficulty: esc(diff) })}${diceText}${a.successes_needed > 1 ? t("MTA20.CoGM.Draft.ExtraSuccesses", { n: esc(a.successes_needed) }) : ""}${a.reason ? `<br><em>${esc(a.reason)}</em>` : ""}</div>${guard}`;
    }
    else if (d.tool === "whisper_player") body = editing ? `<textarea data-edit="text" rows="3">${esc(a.text)}</textarea>` : `<div class="cg-prose">${paras(a.text)}</div>`;
    else body = "";
    const buttons = d.status !== "pending" ? "" : `<div class="cg-draft-btns">
        <button type="button" data-post="${d.id}"><i class="fa-solid fa-check"></i> ${t(d.tool === "request_roll" ? "MTA20.CoGM.Draft.SendToChat" : ["narrate", "npc_say", "whisper_player"].includes(d.tool) ? "MTA20.CoGM.Draft.Post" : "MTA20.CoGM.Draft.DoIt")}</button>
        ${d.tool === "narrate" && voiceReady() ? `<button type="button" class="mta-ai" data-post="${d.id}" data-aloud="1"><i class="fa-solid fa-volume-high"></i> ${t("MTA20.CoGM.Draft.PostAloud")}</button>` : ""}
        ${["narrate", "npc_say", "request_roll", "roll_for_npc", "whisper_player"].includes(d.tool) ? `<button type="button" data-edit-toggle="${d.id}">${t(editing ? "MTA20.Common.Done" : "MTA20.Common.Edit")}</button>` : ""}
        <button type="button" data-discard="${d.id}">${t("MTA20.CoGM.Draft.Discard")}</button></div>`;
    return `<div class="cg-draft ${d.status}" data-draft="${d.id}"><div class="cg-draft-head"><i class="fa-solid fa-pen-nib"></i> ${t("MTA20.CoGM.Draft.Head", { title: esc(d.title ?? d.tool) })}${from} ${status}</div>${body}${buttons}</div>`;
  }

  _replaceHTML(result, content) {
    content.replaceChildren(result);
    const log = result.querySelector(".cg-log");
    log.scrollTop = log.scrollHeight;
    const ta = result.querySelector("textarea[name=q]");
    ta?.addEventListener("input", () => { this.#draftText = ta.value; });
    ta?.addEventListener("keydown", ev => { if (ev.key === "Enter" && !ev.shiftKey) { ev.preventDefault(); result.querySelector(".cg-input").requestSubmit(); } });
    result.querySelector(".cg-input")?.addEventListener("submit", ev => { ev.preventDefault(); this.#send(ta.value); });
    result.querySelectorAll("[data-q]").forEach(b => b.addEventListener("click", () => this.#send(b.dataset.q)));
    result.querySelectorAll("[data-level]").forEach(b => b.addEventListener("click", async () => {
      const n = Number(b.dataset.level);
      await game.settings.set("mta20", "cogmLevel", n);
      // A Game master runs the game itself: Drafts first goes off. Levels 1 and 2 assist, so it comes back on.
      // (Either way the Storyteller can change it afterwards.)
      await game.settings.set("mta20", "cogmDrafts", n < 3);
      load().history.push({ role: "note", text: t(n < 3 ? "MTA20.CoGM.Note.LevelDraftsOn" : "MTA20.CoGM.Note.LevelDraftsOff", { n, label: LEVELS[n].label, hint: LEVELS[n].hint }) });
      save();
      this.render();
    }));
    result.querySelector("[data-act=all]")?.addEventListener("click", async () => {
      for (const d of draftList().filter(x => x.status === "pending").sort((x, y) => x.created - y.created)) {
        try { await postDraft(d.id); }
        catch (err) { ui.notifications.error(t("MTA20.CoGM.Error.StoppedAt", { title: d.title, error: err.message })); break; }
      }
      this.render();
    });
    result.querySelectorAll("[data-set]").forEach(cb => cb.addEventListener("change", async () => { await game.settings.set("mta20", cb.dataset.set, cb.checked); this.render(); }));
    result.querySelector("[data-act=new]")?.addEventListener("click", async () => {
      const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: "MTA20.CoGM.Window.NewSessionTitle" }, content: `<p>${t("MTA20.CoGM.Window.NewSessionConfirm")}</p>` });
      if (ok) newSession();
    });
    result.querySelector("[data-act=bible]")?.addEventListener("click", async () => {
      const j = bibleJournal();
      if (j) return j.sheet.render(true);
      ui.notifications.info(t(cogmLevel() >= 3 ? "MTA20.CoGM.Notify.NoBible" : "MTA20.CoGM.Notify.NoBibleLow"));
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
      catch (err) { ui.notifications.error(t("MTA20.CoGM.Error.CouldNotPost", { error: err.message })); }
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
    card.querySelectorAll("[data-edit]").forEach(i => {
      edits[i.dataset.edit] = i.type === "number" ? Number(i.value) : i.value;
      // A difficulty the Storyteller changed is theirs: the system no longer works it out again.
      if (i.dataset.edit === "difficulty" && i.dataset.sys !== undefined && Number(i.value) !== Number(i.dataset.sys)) edits.st_difficulty = true;
    });
    Object.assign(d.args, edits);
    // The draft's title follows the edits (difficulty, dice).
    if ("difficulty" in edits || "dice" in edits) d.title = draftTitle(d.tool, d.args) ?? d.title;
    return edits;
  }

  async #send(text) {
    const q = String(text ?? "").trim();
    if (!q || busy) return;
    this.#draftText = "";
    try { await askCogm(q, { kind: "ask" }); }
    catch (err) { if (err.kind !== "cancelled") ui.notifications.error(t("MTA20.CoGM.Error.Prefixed", { error: err.message })); }
  }

  async close(options) { await super.close(options); }
}
