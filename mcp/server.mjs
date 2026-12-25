#!/usr/bin/env node
/**
 * Mage: The Ascension (mta20) co-GM MCP server.
 *
 * An AI client (Claude Desktop, Claude Code...) starts this over stdio. It listens on 127.0.0.1 for the Storyteller's
 * Foundry browser (System Settings → "Co-GM bridge"), which connects out to it and answers each tool call. Everything
 * the tools do is done by the system inside Foundry (module/apps/cogm-bridge.mjs): reading the table, narrating,
 * voicing NPCs, asking for rolls, whispering advice. Nothing in the world is moved, changed or deleted.
 *
 * Settings (environment variables):
 *   MTA20_MCP_PORT     port to listen on (default 30099; the same as the "Co-GM bridge port" setting in Foundry)
 *   MTA20_FOUNDRY_URL  the address you open Foundry at; only browser pages from there may connect
 *                      (default http://localhost:30000; several may be given, separated by commas)
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { WebSocketServer } from "ws";
import { z } from "zod";

const PORT = Number(process.env.MTA20_MCP_PORT || 30099);
const ALLOWED = (process.env.MTA20_FOUNDRY_URL || "http://localhost:30000").split(",").map(s => s.trim().replace(/\/+$/, "").toLowerCase()).filter(Boolean);
// localhost and 127.0.0.1 are the same machine: accept either spelling of an allowed local address.
const sameLocal = o => o.replace("://127.0.0.1", "://localhost");
const originOk = origin => !!origin && ALLOWED.some(a => sameLocal(a) === sameLocal(origin.replace(/\/+$/, "").toLowerCase()));
const log = (...a) => console.error("[mta20-cogm]", ...a);   // stdout is the MCP channel: log to stderr

/* -------------------------------------------- */
/*  The Foundry side                            */
/* -------------------------------------------- */

let foundry = null, hello = null, nextId = 1;
const pending = new Map();

const wss = new WebSocketServer({
  host: "127.0.0.1", port: PORT,
  verifyClient: ({ origin }, done) => {
    if (originOk(origin)) return done(true);
    log(`refused a connection from ${origin || "(no origin)"}; allowed: ${ALLOWED.join(", ")} (set MTA20_FOUNDRY_URL)`);
    done(false, 403, "Origin not allowed");
  }
});
wss.on("listening", () => log(`waiting for Foundry on ws://127.0.0.1:${PORT}`));
wss.on("error", err => log(`cannot listen on port ${PORT}: ${err.message}`));
wss.on("connection", sock => {
  if (foundry) try { foundry.close(); } catch {}
  foundry = sock; hello = null;
  sock.on("message", raw => {
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    if (msg.type === "hello") { hello = msg; log(`connected: "${msg.world}" as ${msg.user} (mta20 ${msg.system})`); return; }
    if (msg.type === "result" && pending.has(msg.id)) {
      const p = pending.get(msg.id); pending.delete(msg.id); clearTimeout(p.timer);
      msg.ok ? p.resolve(msg.result) : p.reject(new Error(msg.error));
    }
  });
  sock.on("close", () => {
    if (foundry !== sock) return;
    foundry = null; hello = null;
    for (const [id, p] of pending) { clearTimeout(p.timer); p.reject(new Error("Foundry disconnected.")); pending.delete(id); }
    log("Foundry disconnected");
  });
});

function call(tool, args = {}, timeoutMs = 60000) {
  if (!foundry || foundry.readyState !== 1) {
    return Promise.reject(new Error("Foundry isn't connected. Open your world as the Storyteller (GM) and turn on System Settings → Co-GM bridge."));
  }
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Foundry did not answer ${tool} in time.`)); }, timeoutMs);
    pending.set(id, { resolve, reject, timer });
    foundry.send(JSON.stringify({ type: "call", id, tool, args }));
  });
}

/* -------------------------------------------- */
/*  The tools                                   */
/* -------------------------------------------- */

const server = new McpServer({ name: "mta20-cogm", version: "0.4.2" }, {
  instructions: `You are a co-GM (co-Storyteller) for a Mage: The Ascension 20th Anniversary Edition game in Foundry VTT, helping the human Storyteller.
You can see the table (table_status, describe_scene, view_map, get_character, read_chat, combat_status, journals, lookup_rule) and talk (narrate, npc_say, request_roll, whisper_storyteller).
The Storyteller sets your control level in Foundry. At level 2 (Hands on the map) or 3 (Game master) you can also act on the map: move_token, show_token, roll_for_npc, npc_attack, set_lighting, set_ambience, set_roll_modifiers, start_combat, next_turn, end_combat. At level 1 those are refused: suggest them instead. Never move or act for player characters.
At level 3 (Game master) you run the game: when a player acts, ask for a roll if it's uncertain (request_roll) and narrate the outcome when it comes back; answer private questions with whisper_player (and request_roll with secret true for a private action); after a hit, roll_damage; change_scene to move on. If the world has no adventure yet (no story journals or maps), create one with create_adventure first. The story bible (read_story_notes, update_story_notes) is your memory: read it first, log important events, keep Current situation current.
- On an NPC's turn: combat_status and describe_scene, move it if needed (melee needs it next to the target), attack or act, narrate briefly, and always finish with next_turn, even when the NPC only waits or talks.
- Look before you speak: check the scene and recent chat first.
- Call table_status at the start: if its era is the Victorian Age, follow its brief in everything you write (period people, places and things; Elegant / Uncanny / Catastrophic magick by the scene's Territory; Paradox is called the Straits; the Technocracy is the Order of Reason).
- The system does the dice maths and works out difficulties itself. For request_roll and roll_for_npc, name the circumstances that move the difficulty from the standard 6 in modifiers (each +1 to +3 harder or -1 to -3 easier, M20 p. 386); the system adds them to the standard difficulty (or the rules' own number for the trait) and uses its total. If the difficulty you give differs, the Storyteller sees both and the system's number is used. Magick difficulties come from the system's Cast Magick. Use bonus or penalty dice (dice, dice_reason) only for what the rules give as dice (tools, teamwork, aiming, a specific injury). Never count one twice; wound penalties are automatic.
- Rulings cite their source. Look rules up with lookup_rule, and give every ruling (an answer to a rules question, a difficulty or success count you set) with give_ruling, its source the cite lookup_rule returned (a Mage Reference section, or a book and page); a roll's difficulty takes its source in request_roll's source. A ruling with no source is shown to the Storyteller as a Judgement call: your opinion, not the book.
- Calls the book leaves to the Storyteller (whether an Effect is coincidental or vulgar, whether witnesses count, what's plausible) are theirs: give your view with give_ruling and storyteller_call true, and ask them. Never decide those on your own.
- Advice, rulings and secrets for the Storyteller go in whisper_storyteller, never in public narration.
- The Storyteller may have "Drafts first" on: then narrate, npc_say and request_roll return drafted: true and wait in their Co-GM window until they post, edit or discard them. Tell them what you drafted.
- Keep narration short and vivid (a few sentences), in the World of Darkness's tone. Players speak for their own characters.
- To follow play, call wait_for_activity with the latestEvent number you last saw.`
});

const json = r => ({ content: [{ type: "text", text: JSON.stringify(r, null, 1) }] });
const tool = (name, description, shape, opts = {}) => server.registerTool(name, { description, inputSchema: shape, annotations: opts.annotations },
  async args => {
    try {
      const r = await call(name, args, opts.timeoutMs);
      if (opts.image && r?.image) {
        const [, mime, data] = /^data:([^;]+);base64,(.*)$/s.exec(r.image) ?? [];
        return { content: [{ type: "image", data, mimeType: mime }, { type: "text", text: r.note ?? "" }] };
      }
      return json(r);
    } catch (err) {
      return { isError: true, content: [{ type: "text", text: err.message }] };
    }
  });
const read = { readOnlyHint: true, openWorldHint: false };
const talk = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };
const act = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };

server.registerTool("connection_status", { description: "Whether Foundry is connected, and which world.", inputSchema: {}, annotations: read },
  async () => json(foundry ? { connected: true, world: hello?.world ?? null, storyteller: hello?.user ?? null, system: hello?.system ?? null }
    : { connected: false, help: `Open the world as the Storyteller and turn on System Settings → Co-GM bridge (port ${PORT}).` }));

tool("table_status", "Overview of the table: world, current scene, who is online, combat, and each player character's health, Willpower, Arete, Quintessence and Paradox. Also returns latestEvent for wait_for_activity.", {}, { annotations: read });
tool("describe_scene", "The scene the Storyteller is viewing: grid, lighting, zones (with notes and who is in each), every token (cell like C4, zone, hidden or not, hostile/friendly, health), and map notes.", {}, { annotations: read });
tool("view_map", "A picture of the Storyteller's current view of the map, tokens included. Use it to see the layout and what things look like.",
  { width: z.number().int().min(320).max(1920).optional().describe("Picture width in pixels (default 1280).") }, { image: true, annotations: read });
tool("get_character", "A character's sheet in brief: Attributes, Abilities, Spheres, Arete, Willpower, health, backgrounds, rotes, focus, resonance, description and Storyteller notes.",
  { name: z.string().describe("Character or token name (part of the name is enough).") }, { annotations: read });
tool("read_chat", "Recent chat messages, newest last, with roll results (successes, outcome) summarised.",
  { limit: z.number().int().min(1).max(100).optional().describe("How many (default 20)."), after: z.string().optional().describe("Only messages after this message id.") }, { annotations: read });
tool("wait_for_activity", "Wait until something happens at the table (chat, rolls, combat turns, token moves, scene changes, players joining), then return the events. Pass the latestEvent you last saw.",
  { after: z.number().int().optional().describe("Return events after this number (from latestEvent)."), timeout_seconds: z.number().int().min(1).max(600).optional().describe("Longest wait (default 60).") },
  { timeoutMs: 620000, annotations: read });
tool("combat_status", "The current fight: round, whose turn, initiative order, health and zone of each combatant.", {}, { annotations: read });
tool("search_journals", "Find journal entries by name or text.", { query: z.string().describe("Words to look for."), limit: z.number().int().min(1).max(40).optional() }, { annotations: read });
tool("read_journal", "Read a journal entry's pages (story notes, NPC notes, recaps, handouts).",
  { name: z.string().describe("Journal entry name (part is enough)."), page: z.string().optional().describe("Only pages whose name contains this.") }, { annotations: read });
tool("lookup_rule", "Look up a rule: the system's Mage Reference tables (combat modifiers, maneuvers, weapons, magick charts, difficulties...) and the Storyteller's own rulebooks if their PDF library is set up. Returns sections with page references; each has a cite to give as the source of a ruling.",
  { question: z.string().describe("What to look up, e.g. 'cover modifiers' or 'vulgar magick with witnesses difficulty'.") }, { annotations: read });
tool("give_ruling", "Give the Storyteller a rules ruling (an answer to a rules question, or a difficulty or success count you set), whispered to them in chat with its source, or labelled a Judgement call when it has none. For calls the book leaves to the Storyteller (coincidental or vulgar, whether witnesses count, what's plausible), set storyteller_call: it is shown as your view, and you ask them; never decide those yourself.",
  { question: z.string().describe("The question, in a few words."), ruling: z.string().describe("Your ruling, or your view on a Storyteller's call, in one to three sentences."),
    source: z.string().describe("The cite lookup_rule returned (Mage Reference section, or book and page). Empty if you have none: shown as a Judgement call."),
    storyteller_call: z.boolean().optional().describe("True when the book leaves this to the Storyteller: shown as your view, for them to decide.") }, { annotations: talk });
tool("narrate", "Post narration to the chat (as the Narrator), for everyone or the Storyteller only; optionally read it aloud in the narrator's voice.",
  { text: z.string().describe("A few vivid sentences. Blank lines separate paragraphs."), read_aloud: z.boolean().optional().describe("Also speak it aloud (needs a voice provider)."),
    storyteller_only: z.boolean().optional().describe("Whisper it to the Storyteller instead of posting publicly.") }, { annotations: talk });
tool("npc_say", "A non-player character speaks a line: posted in chat as that character, and spoken in its own voice when it has one.",
  { name: z.string().describe("The NPC's name or token name."), text: z.string().describe("What they say, in their own words."), voice: z.boolean().optional().describe("Speak aloud (default true).") }, { annotations: talk });
tool("request_roll", "Ask a player to roll: posts a card with a Roll button that opens the roll for that character, filled in. The result arrives in chat.",
  { character: z.string().describe("The player character who rolls."), traits: z.array(z.string()).min(1).max(2).describe("One or two traits, e.g. ['Perception', 'Alertness'] or ['Arete']."),
    difficulty: z.number().int().min(2).max(10).describe("The difficulty you expect (M20: 6 standard). The system works it out again from the standard difficulty and your modifiers, and uses its own number."), modifiers: z.array(z.object({ label: z.string().describe("Short name, e.g. 'Heavy rain'."), value: z.number().int().min(-3).max(3).describe("+1 to +3 harder, -1 to -3 easier.") })).max(6).optional().describe("The circumstances that move the difficulty from the standard 6 (or the rules' own number for the trait, e.g. 8 for Destiny). The system adds them up and uses its own total."),
    source: z.string().optional().describe("Where the difficulty comes from: the cite lookup_rule returned. Empty: shown to the Storyteller as a Judgement call."), successes_needed: z.number().int().min(1).max(20).optional(),
    reason: z.string().optional().describe("What the roll is for, shown to the player."), dice: z.number().int().min(-10).max(10).optional().describe("Bonus (+) or penalty (-) dice, e.g. +2 good tools, -2 injured hand. Most circumstances change the difficulty instead; wound penalties are automatic."), dice_reason: z.string().optional().describe("Why, shown on the card."),
    secret: z.boolean().optional().describe("True for a roll the rest of the table shouldn't see (reading a mind, a private search): the card and the result go only to that player and the Storyteller.") }, { annotations: talk });
tool("move_token", "Move a non-player token: to a cell (like F4, as in describe_scene), a zone's name, or 'next to <token name>'. It won't pass through walls; for a long way round, move in steps. (Control level 2+.)",
  { name: z.string().describe("The token to move."), to: z.string().describe("A cell like F4, a zone name, or 'next to Pip'.") }, { annotations: act });
tool("show_token", "Reveal a hidden token to the players (visible true), or hide one (visible false). (Control level 2+.)",
  { name: z.string(), visible: z.boolean() }, { annotations: act });
tool("roll_for_npc", "A non-player character rolls one or two traits at a difficulty, rolled with the system's dice and shown in chat. (Control level 2+.)",
  { name: z.string().describe("The NPC."), traits: z.array(z.string()).min(1).max(2), difficulty: z.number().int().min(2).max(10).describe("The difficulty you expect; the system works it out again and uses its own number."),
    modifiers: z.array(z.object({ label: z.string().describe("Short name, e.g. 'Heavy rain'."), value: z.number().int().min(-3).max(3).describe("+1 to +3 harder, -1 to -3 easier.") })).max(6).optional().describe("The circumstances that move the difficulty from the standard 6 (or the rules' own number for the trait, e.g. 8 for Destiny). The system adds them up and uses its own total."),
    source: z.string().optional().describe("Where the difficulty comes from: the cite lookup_rule returned. Empty: shown to the Storyteller as a Judgement call."),
    successes_needed: z.number().int().min(1).max(20).optional(), reason: z.string().optional(), dice: z.number().int().min(-10).max(10).optional().describe("Bonus (+) or penalty (-) dice, e.g. +2 good tools, -2 injured hand. Most circumstances change the difficulty instead; wound penalties are automatic."), dice_reason: z.string().optional().describe("Why, shown on the card.") }, { annotations: act });
tool("npc_attack", "A non-player character attacks a target with one of its weapons or natural attacks, rolled with the system's attack rules; the chat card offers the target's defences and the damage roll. (Control level 2+.)",
  { attacker: z.string(), target: z.string(), attack: z.string().optional().describe("Weapon or natural attack (default: its first)."),
    called_shot: z.number().int().min(0).max(3).optional(), cover: z.number().int().min(0).max(3).optional(), dice: z.number().int().min(-10).max(10).optional().describe("Bonus (+) or penalty (-) attack dice.") }, { annotations: act });
tool("set_lighting", "Set the scene's darkness, 0 (bright) to 1 (pitch dark). (Control level 2+.)", { darkness: z.number().min(0).max(1) }, { annotations: act });
tool("set_ambience", "Turn the scene's background ambience on or off. (Control level 2+.)", { on: z.boolean() }, { annotations: act });
tool("set_roll_modifiers", "Set the current scene's roll modifiers: bonuses or penalties on everyone's rolls because of the place or situation (choking smoke: +1 difficulty; icy floor: +1 difficulty; crushing gravity: -1 die). Outside conditions raise the difficulty, conditions that wear the body down take dice (M20 p. 387). Darkness and weather are added by themselves. An empty list clears them. (Control level 2+.)",
  { modifiers: z.array(z.object({ label: z.string(), value: z.number().int().min(-3).max(3).describe("+1 to +3 difficulty, or -1 to -3 dice (positive dice for a bonus)."),
      kind: z.enum(["dice", "diff"]), who: z.enum(["all", "pcs"]) })).max(4), replace: z.boolean().describe("Replace (true) or add to (false) the scene's modifiers.") }, { annotations: act });
tool("start_combat", "Start a fight on the current scene with the named tokens (default: every visible token); NPCs roll initiative. (Control level 2+.)",
  { tokens: z.array(z.string()).optional() }, { annotations: act });
tool("next_turn", "Advance the fight to the next combatant. (Control level 2+.)", {}, { annotations: act });
tool("end_combat", "End the current fight. (Control level 2+.)", {}, { annotations: { ...act, destructiveHint: true } });
tool("read_story_notes", "Read the story bible: premise, current situation, threads and clues, NPCs and agendas, secrets, session log.", {}, { annotations: read });
tool("update_story_notes", "Write in the story bible, the GM's memory between turns and sessions: append to a section or replace it. Log important events briefly; keep Current situation up to date.",
  { section: z.enum(["Premise", "Current situation", "Threads and clues", "NPCs and agendas", "Secrets", "Session log"]), text: z.string(), mode: z.enum(["append", "replace"]).optional() }, { annotations: act });
tool("whisper_player", "A private message to one player: what only their character notices or knows.", { player: z.string().describe("The player's or their character's name."), text: z.string() }, { annotations: talk });
tool("roll_damage", "Roll damage for a non-player character's latest hit, after the target had its chance to defend. (Control level 2+.)", { attacker: z.string() }, { annotations: act });
tool("change_scene", "Move the game to another existing scene; everyone's view follows. (Control level 3.)", { name: z.string() }, { annotations: act });
tool("create_adventure", "Create a whole new adventure: writes the story (journal entry), then builds its NPCs (with portraits), items and battle maps with the NPCs placed on them. Runs 10 to 20 minutes in the background; check back with search_journals or table_status. Use it when the world has no adventure yet, or when the Storyteller asks. (Control level 3.)",
  { idea: z.string().optional().describe("The Storyteller's idea; leave empty to invent one around the player characters."), tone: z.string().optional() }, { annotations: act });
tool("whisper_storyteller", "A private note to the human Storyteller: advice, a ruling, a reminder, a suggested twist. Players never see it.",
  { text: z.string() }, { annotations: talk });

await server.connect(new StdioServerTransport());
log("MCP server ready");
