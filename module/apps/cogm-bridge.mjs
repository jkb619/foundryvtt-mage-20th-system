/**
 * Co-GM bridge: lets an AI assistant (Claude, through the system's MCP server in mcp/) see the table and help the
 * Storyteller. Phase one, "co-GM": it reads the table (scene, map, characters, chat, combat, journals, rules) and talks
 * (narration, an NPC's lines, a roll request the player clicks, advice whispered to the Storyteller). It never moves,
 * changes or deletes anything in the world.
 *
 * The Storyteller's browser connects out to the MCP server on this computer (ws://127.0.0.1:<port>) when "Co-GM
 * bridge" is on in System Settings. The server forwards each tool call here and returns the answer. Only a GM client
 * connects, and only the active GM when several are logged in.
 *
 * The tools themselves are in cogm-tools/, by area: table.mjs (reading the table), rules.mjs (journals, rules, the
 * chronicle), talk.mjs (narration, NPC lines, whispers), rolls.mjs (roll requests, NPC rolls and attacks), map.mjs (hands
 * on the map), story.mjs (the story bible, a whole adventure), schemas.mjs (their definitions for the AI) and
 * common.mjs (what they share). This file gathers them into TOOLS and runs them.
 */
import { S, esc, draftList, draftsChanged } from "./cogm-tools/common.mjs";
import { EVENT_HOOKS, pushEvent, tools as TABLE_TOOLS } from "./cogm-tools/table.mjs";
import { tools as RULES_TOOLS } from "./cogm-tools/rules.mjs";
import { tools as TALK_TOOLS, checks as TALK_CHECKS } from "./cogm-tools/talk.mjs";
import { tools as ROLL_TOOLS, checks as ROLL_CHECKS } from "./cogm-tools/rolls.mjs";
import { tools as ON_MAP_TOOLS, checks as MAP_CHECKS } from "./cogm-tools/map.mjs";
import { tools as STORY_TOOLS, checks as STORY_CHECKS } from "./cogm-tools/story.mjs";
import { tools as NPC_TOOLS, checks as NPC_CHECKS } from "./cogm-tools/npc-actions.mjs";
import { TOOL_DEFS } from "./cogm-tools/schemas.mjs";
import { tierAllows } from "../tiers.mjs";
import { t, tEn } from "../i18n.mjs";

export { whisperTarget } from "./cogm-tools/talk.mjs";
export { prepareRoll } from "./cogm-tools/rolls.mjs";
export { BIBLE, bibleJournal, bibleText, pickGroupSeed, adventureRunning, worldIsEmpty } from "./cogm-tools/story.mjs";
export { draftList, TOOL_DEFS };

let ws = null, timer = null, announced = false;

export function registerCogmBridge() {
  game.settings.registerMenu("mta20", "cogmSetup", {
    name: "MTA20.Settings.cogmSetup.Name", label: "MTA20.Settings.cogmSetup.Label", icon: "fa-solid fa-hat-wizard",
    hint: "MTA20.Settings.cogmSetup.Hint",
    type: CogmSetup, restricted: true
  });
  game.settings.register("mta20", "cogmBridge", {
    name: "MTA20.Settings.cogmBridge.Name",
    hint: "MTA20.Settings.cogmBridge.Hint",
    scope: "client", config: true, type: Boolean, default: false,
    onChange: () => connect()
  });
  game.settings.register("mta20", "cogmLevel", { scope: "world", config: false, type: Number, default: 1 });
  game.settings.register("mta20", "cogmPort", {
    name: "MTA20.Settings.cogmPort.Name", hint: "MTA20.Settings.cogmPort.Hint",
    scope: "client", config: true, type: Number, default: 30099, onChange: () => connect()
  });
  Hooks.once("ready", () => {
    // Only the Storyteller sees the settings.
    if (!game.user.isGM) return;
    for (const [hook, fn] of Object.entries(EVENT_HOOKS)) Hooks.on(hook, (...a) => { try { const e = fn(...a); if (e) pushEvent(e); } catch (err) { console.warn("mta20 | co-GM event", err); } });
    connect();
  });
  // The feature tier can hide the co-GM: the bridge setting stays, and it connects again when the tier shows it.
  Hooks.on("mta20FeatureTier", () => connect());
}

/* -------------------------------------------- */
/*  Connection                                  */
/* -------------------------------------------- */

function connect() {
  clearTimeout(timer);
  if (ws) { try { ws.close(); } catch {} ws = null; }
  if (!game.user.isGM || !S("cogmBridge", false) || !tierAllows("cogm")) return;
  // With several Storytellers online, only the active one serves the AI.
  if (game.users.activeGM && game.users.activeGM !== game.user) { timer = setTimeout(connect, 30000); return; }
  let sock;
  try { sock = new WebSocket(`ws://127.0.0.1:${S("cogmPort", 30099)}`); } catch { timer = setTimeout(connect, 15000); return; }
  ws = sock;
  sock.onopen = () => {
    for (const app of foundry.applications.instances.values()) if (app instanceof CogmSetup) app.render();
    sock.send(JSON.stringify({ type: "hello", world: game.world.title, user: game.user.name, system: game.system.version }));
    if (!announced) ui.notifications.info(t("MTA20.CoGM.Notify.Connected"));
    announced = true;
  };
  sock.onmessage = async ev => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }
    if (msg.type !== "call") return;
    let reply;
    try {
      console.log(`mta20 | co-GM (Claude): ${msg.tool}`, msg.args ?? {});
      reply = { type: "result", id: msg.id, ok: true, result: await runTool(msg.tool, msg.args ?? {}, { source: "claude" }) };
    } catch (err) {
      reply = { type: "result", id: msg.id, ok: false, error: err?.message ?? String(err) };
    }
    if (sock.readyState === WebSocket.OPEN) sock.send(JSON.stringify(reply));
  };
  sock.onclose = () => {
    if (ws === sock) ws = null;
    for (const app of foundry.applications.instances.values()) if (app instanceof CogmSetup) app.render();
    if (announced) ui.notifications.info(t("MTA20.CoGM.Notify.Disconnected"));
    announced = false;
    // Quietly retry; the server starts when the AI client needs it.
    if (S("cogmBridge", false)) timer = setTimeout(connect, 10000);
  };
  sock.onerror = () => {};
}

/* -------------------------------------------- */
/*  The tools                                   */
/* -------------------------------------------- */

/** Every tool, by name: reading the table, looking things up, talking, rolls, the map, the story. */
export const TOOLS = { ...TABLE_TOOLS, ...RULES_TOOLS, ...TALK_TOOLS, ...ROLL_TOOLS, ...ON_MAP_TOOLS, ...STORY_TOOLS, ...NPC_TOOLS };

/* -------------------------------------------- */
/*  Setup window                                */
/* -------------------------------------------- */

const { ApplicationV2 } = foundry.applications.api;

/** Game Settings → System Settings → "Set up the co-GM": the steps, the downloads, the switch and the connection's state. */
export class CogmSetup extends ApplicationV2 {
  static DEFAULT_OPTIONS = { id: "mta20-cogm-setup", classes: ["mta20", "mta-cogm-setup"], window: { title: "MTA20.CoGM.Setup.Title", icon: "fa-solid fa-hat-wizard", resizable: true }, position: { width: 620, height: "auto" } };

  async _renderHTML() {
    const on = S("cogmBridge", false), port = S("cogmPort", 30099);
    const connected = !!ws && ws.readyState === WebSocket.OPEN;
    const origin = window.location.origin;
    const local = /^https?:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(origin);
    const route = p => foundry.utils.getRoute(`systems/mta20/mcp/${p}`);
    // The Claude Code command for this computer's system.
    const ua = navigator.userAgent;
    const win = /Windows/i.test(ua);
    const path = win ? '"$env:USERPROFILE\\mta20-cogm\\server.mjs"' : "~/mta20-cogm/server.mjs";
    const cmd = `claude mcp add mta20-cogm -e MTA20_FOUNDRY_URL=${origin} -- node ${path}`;
    const state = connected ? `<p class="mta-cogm-state ok"><i class="fa-solid fa-circle-check"></i> ${t("MTA20.CoGM.Setup.StateConnected")}</p>`
      : on ? `<p class="mta-cogm-state wait"><i class="fa-solid fa-hourglass-half"></i> ${t("MTA20.CoGM.Setup.StateWaiting")}</p>`
      : `<p class="mta-cogm-state off"><i class="fa-solid fa-circle-xmark"></i> ${t("MTA20.CoGM.Setup.StateOff")}</p>`;
    const el = document.createElement("div");
    el.className = "mta-cogm-body";
    el.innerHTML = `
      <p class="mta-cogm-alt">${t("MTA20.CoGM.Setup.Alt", { link: `<a data-open-cogm><i class="fa-solid fa-hat-wizard"></i> ${t("MTA20.CoGM.Setup.AltLink")}</a>` })}</p>
      <p>${t("MTA20.CoGM.Setup.Intro")}</p>
      ${state}
      <h3>${t("MTA20.CoGM.Setup.Step1")}</h3>
      <p><a class="mta-btn" href="${route("mta20-cogm.mcpb")}" download="mta20-cogm.mcpb"><i class="fa-solid fa-download"></i> ${t("MTA20.CoGM.Setup.Download")}</a></p>
      <p>${t("MTA20.CoGM.Setup.Step1Text")}</p>
      <p class="mta-cogm-copy"><code>${esc(origin)}</code> <a data-copy="${esc(origin)}" data-tooltip="${esc(t("MTA20.Common.Copy"))}"><i class="fa-solid fa-copy"></i></a></p>
      <h3>${t("MTA20.CoGM.Setup.Step2")}</h3>
      <label class="mta-check"><input type="checkbox" data-bridge ${on ? "checked" : ""}/> <span>${t("MTA20.CoGM.Setup.BridgeCheck")}</span></label>
      <p class="mta-hint">${t("MTA20.CoGM.Setup.PortHint", { port })}</p>
      ${local ? "" : `<p class="mta-hint"><i class="fa-solid fa-shield-halved"></i> ${t("MTA20.CoGM.Setup.ServerHint")}</p>`}
      <h3>${t("MTA20.CoGM.Setup.Step3")}</h3>
      <p>${t("MTA20.CoGM.Setup.Step3Text")}</p>
      <p class="mta-hint">${t("MTA20.CoGM.Setup.DesktopOs")}</p>
      <details ${win ? "" : "open"}><summary>${t("MTA20.CoGM.Setup.CodeSummary")}</summary>
        <p>${t("MTA20.CoGM.Setup.CodeText", { node: `<a href="https://nodejs.org" target="_blank">Node.js</a>`, server: `<a href="${route("dist/server.mjs")}" download="server.mjs">${t("MTA20.CoGM.Setup.ServerLink")}</a>` })}</p>
        <p class="mta-cogm-copy"><code>${esc(cmd)}</code> <a data-copy="${esc(cmd)}" data-tooltip="${esc(t("MTA20.Common.Copy"))}"><i class="fa-solid fa-copy"></i></a></p>
      </details>`;
    return el;
  }

  _replaceHTML(result, content) {
    content.replaceChildren(result);
    result.querySelector("[data-bridge]")?.addEventListener("change", async ev => { await game.settings.set("mta20", "cogmBridge", ev.target.checked); this.render(); });
    result.querySelector("[data-open-cogm]")?.addEventListener("click", () => game.mta20.cogm());
    result.querySelectorAll("[data-copy]").forEach(a => a.addEventListener("click", () => { game.clipboard.copyPlainText(a.dataset.copy); ui.notifications.info(t("MTA20.CoGM.Notify.Copied")); }));
  }
}

/* -------------------------------------------- */
/*  Checks shared by drafting and posting       */
/* -------------------------------------------- */

/** What each talking or acting tool would do, checked, for its draft (throws a clear error when something is wrong). */
const CHECKS = { ...TALK_CHECKS, ...ROLL_CHECKS, ...MAP_CHECKS, ...STORY_CHECKS, ...NPC_CHECKS };

/* -------------------------------------------- */
/*  Drafts: the Storyteller approves first      */
/* -------------------------------------------- */

/** Tools that speak to the table; with "Drafts first" on they wait for the Storyteller. */
export const TALK = new Set(Object.keys(CHECKS));

/**
 * Run a co-GM tool. Talking tools become drafts while "Drafts first" is on (they are checked now, so the AI
 * hears about a wrong name or trait straight away); everything else runs at once.
 * @param {string} name
 * @param {object} args
 * @param {{source: "foundry"|"claude"}} o   who asked: the co-GM window's AI, or Claude through MCP
 */
let acting = 0;
/** True while a co-GM tool or approved draft is running: its own chat messages aren't table activity. */
export const isActing = () => acting > 0;
async function act(fn) { acting++; try { return await fn(); } finally { setTimeout(() => { acting--; }, 1500); } }

export async function runTool(name, args = {}, { source = "foundry" } = {}) {
  const tool = TOOLS[name];
  if (!tool) throw new Error(`Unknown tool "${name}".`);
  if (minLevel(name) > cogmLevel()) throw new Error(`The Storyteller has the AI at level ${cogmLevel()} (${LEVELS[cogmLevel()].labelEn}): it can't ${ACTION_NAMES[name] ?? name.replace(/_/g, " ")}. They can raise the level in the Co-GM window.`);
  if (TALK.has(name) && S("cogmDrafts", true)) {
    const title = CHECKS[name](args);
    const d = { id: foundry.utils.randomID(), tool: name, args: foundry.utils.deepClone(args), title, source, created: Date.now(), status: "pending" };
    draftList().push(d);
    draftsChanged(d);
    return { drafted: true, draftId: d.id, note: "Drafted. The Storyteller reviews it in the Co-GM window and approves, edits or discards it; it has not happened yet, so don't assume its result." };
  }
  return act(() => tool(args, { source }));
}

/** Post a draft (with the Storyteller's edits), or throw if it no longer works (a token was deleted, say). */
export async function postDraft(id, { args = {}, readAloud = false } = {}) {
  const d = draftList().find(x => x.id === id);
  if (!d || d.status !== "pending") return null;
  const final = { ...d.args, ...args, ...(d.tool === "narrate" && readAloud ? { read_aloud: true } : {}) };
  const result = await act(() => TOOLS[d.tool](final));
  Object.assign(d, { status: "posted", args: final });
  draftsChanged(d);
  return result;
}

/** A draft's title for the Storyteller, worked out again from its (edited) arguments; null if it no longer checks out. */
export function draftTitle(tool, args) {
  try { return CHECKS[tool]?.(args) ?? null; } catch { return null; }
}

export function discardDraft(id) {
  const d = draftList().find(x => x.id === id);
  if (!d || d.status !== "pending") return;
  d.status = "discarded";
  draftsChanged(d);
}

/* -------------------------------------------- */
/*  Levels of AI control                        */
/* -------------------------------------------- */

/**
 * The Storyteller chooses how much the AI may do (world setting "cogmLevel"):
 *  1 Co-GM: reads the table and talks (narration, NPC lines, roll requests).
 *  2 Hands on the map: also moves and reveals tokens, rolls for NPCs and attacks with them, sets light and sound,
 *    and runs combat turns.
 *  3 Game master: as 2, and it follows the table by itself and runs NPC turns as they come up.
 */
const level = (n, icon) => ({ icon,
  get label() { return t(`MTA20.CoGM.Levels.${n}.Label`); }, get hint() { return t(`MTA20.CoGM.Levels.${n}.Hint`); },
  /** The English name, for what the AI is told. */
  get labelEn() { return tEn(`MTA20.CoGM.Levels.${n}.Label`); } });
export const LEVELS = { 1: level(1, "fa-comments"), 2: level(2, "fa-hand"), 3: level(3, "fa-hat-wizard") };
export const cogmLevel = () => Math.min(3, Math.max(1, Number(S("cogmLevel", 1)) || 1));
/** Tools that change the scene: only from level 2. */
export const MAP_TOOLS = new Set(["move_token", "show_token", "roll_for_npc", "npc_attack", "npc_use_item", "npc_cast", "npc_defend", "npc_take_damage", "npc_resist", "roll_damage", "set_lighting", "set_ambience", "set_roll_modifiers", "start_combat", "next_turn", "end_combat", "apply_hazard"]);
/** Tools only the Game master level may use. */
export const GM_TOOLS = new Set(["change_scene", "create_adventure", "set_story_time"]);
const minLevel = name => (GM_TOOLS.has(name) ? 3 : MAP_TOOLS.has(name) ? 2 : 1);
/** The tool definitions this level may use. */
export const toolDefsFor = level => TOOL_DEFS.filter(t => minLevel(t.name) <= level);

const ACTION_NAMES = { move_token: "move tokens", show_token: "reveal or hide tokens", roll_for_npc: "roll for NPCs", npc_attack: "attack with NPCs",
  set_lighting: "change the lighting", set_ambience: "change the ambience", set_roll_modifiers: "set roll modifiers for the scene", start_combat: "start fights", next_turn: "run combat turns", end_combat: "end fights" };
Object.assign(ACTION_NAMES, { roll_damage: "roll damage for NPCs", change_scene: "change the scene", apply_hazard: "apply hazards", set_story_time: "set the story's date and time" });
Object.assign(ACTION_NAMES, { create_adventure: "create adventures", npc_use_item: "use NPCs' items", npc_cast: "cast for NPCs", npc_defend: "defend with NPCs", npc_take_damage: "apply damage to NPCs", npc_resist: "resist statuses with NPCs" });
