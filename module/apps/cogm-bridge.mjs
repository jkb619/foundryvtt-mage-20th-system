/**
 * Co-GM bridge: lets an AI assistant (Claude, through the system's MCP server in mcp/) see the table and help the
 * Storyteller. Phase one, "co-GM": it reads the table (scene, map, characters, chat, combat, journals, rules) and talks
 * (narration, an NPC's lines, a roll request the player clicks, advice whispered to the Storyteller). It never moves,
 * changes or deletes anything in the world.
 *
 * The Storyteller's browser connects out to the MCP server on this computer (ws://127.0.0.1:<port>) when "Co-GM
 * bridge" is on in System Settings. The server forwards each tool call here and returns the answer. Only a GM client
 * connects, and only the active GM when several are logged in.
 */
import { MTA } from "../config.mjs";
import { traitChoices } from "../dice/rolls.mjs";
import { zonesOf, tokenZone } from "../zones/zones.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const S = (k, d) => { try { return game.settings.get("mta20", k); } catch { return d; } };
const strip = html => String(html ?? "").replace(/@\w+\[[^\]]*\]\{([^}]*)\}/g, "$1").replace(/@\w+\[([^\]]*)\]/g, "$1").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|h\d|tr)>/gi, "\n").replace(/<[^>]+>/g, " ")
  .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

let ws = null, timer = null, announced = false;
const events = [];
let eventId = 0;
const waiters = new Set();

export function registerCogmBridge() {
  game.settings.registerMenu("mta20", "cogmSetup", {
    name: "Co-GM (Claude)", label: "Set up the co-GM", icon: "fa-solid fa-hat-wizard",
    hint: "Step-by-step setup for letting Claude help you run the game: download the Claude Desktop extension, turn the bridge on, check the connection.",
    type: CogmSetup, restricted: true
  });
  game.settings.register("mta20", "cogmBridge", {
    name: "Co-GM bridge (Claude, through MCP)",
    hint: "Storyteller only. Lets an AI assistant running the system's MCP server on this computer see the table and help: read the scene, characters, chat and rules, narrate, voice NPCs, ask players for rolls and whisper you advice. It never changes the world. See mcp/README.md in the system folder.",
    scope: "client", config: true, type: Boolean, default: false,
    onChange: () => connect()
  });
  game.settings.register("mta20", "cogmPort", {
    name: "Co-GM bridge port", hint: "The port the MCP server listens on (default 30099; the same as MTA20_MCP_PORT in its settings).",
    scope: "client", config: true, type: Number, default: 30099, onChange: () => connect()
  });
  Hooks.once("ready", () => {
    // Only the Storyteller sees the settings.
    if (!game.user.isGM) return;
    for (const [hook, fn] of Object.entries(EVENT_HOOKS)) Hooks.on(hook, (...a) => { try { const e = fn(...a); if (e) pushEvent(e); } catch (err) { console.warn("mta20 | co-GM event", err); } });
    connect();
  });
}

/* -------------------------------------------- */
/*  Connection                                  */
/* -------------------------------------------- */

function connect() {
  clearTimeout(timer);
  if (ws) { try { ws.close(); } catch {} ws = null; }
  if (!game.user.isGM || !S("cogmBridge", false)) return;
  // With several Storytellers online, only the active one serves the AI.
  if (game.users.activeGM && game.users.activeGM !== game.user) { timer = setTimeout(connect, 30000); return; }
  let sock;
  try { sock = new WebSocket(`ws://127.0.0.1:${S("cogmPort", 30099)}`); } catch { timer = setTimeout(connect, 15000); return; }
  ws = sock;
  sock.onopen = () => {
    for (const app of foundry.applications.instances.values()) if (app instanceof CogmSetup) app.render();
    sock.send(JSON.stringify({ type: "hello", world: game.world.title, user: game.user.name, system: game.system.version }));
    if (!announced) ui.notifications.info("Co-GM connected: the AI assistant can now see the table.");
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
    if (announced) ui.notifications.info("Co-GM disconnected. It reconnects when the MCP server starts again.");
    announced = false;
    // Quietly retry; the server starts when the AI client needs it.
    if (S("cogmBridge", false)) timer = setTimeout(connect, 10000);
  };
  sock.onerror = () => {};
}

/* -------------------------------------------- */
/*  What happens at the table                   */
/* -------------------------------------------- */

function pushEvent(e) {
  events.push({ id: ++eventId, time: new Date().toISOString(), ...e });
  if (events.length > 300) events.splice(0, events.length - 300);
  for (const w of waiters) w();
}

const EVENT_HOOKS = {
  createChatMessage: m => ({ type: "chat", ...chatSummary(m) }),
  createCombat: c => ({ type: "combat", text: `Combat started in ${c.scene?.name ?? "a scene"}.` }),
  deleteCombat: () => ({ type: "combat", text: "Combat ended." }),
  updateCombat: (c, ch) => ("turn" in ch || "round" in ch) && c.combatant ? ({ type: "combat", text: `Round ${c.round}: ${c.combatant.name}'s turn.` }) : null,
  updateToken: (t, ch) => ("x" in ch || "y" in ch) ? ({ type: "move", text: `${t.name} moved${tokenZone(t)?.name ? ` (now in ${tokenZone(t).name})` : ""}.`, token: t.name }) : null,
  canvasReady: c => ({ type: "scene", text: `The view changed to the scene "${c.scene?.name}".` }),
  userConnected: (u, on) => ({ type: "user", text: `${u.name} ${on ? "joined" : "left"}.` })
};

function chatSummary(m) {
  const f = m.flags?.mta20 ?? {};
  const roll = f.successes !== undefined || f.outcome
    ? { kind: f.kind ?? "standard", successes: f.successes ?? 0, outcome: f.outcome ?? (f.botch ? "botch" : ""), botch: !!f.botch } : null;
  return {
    messageId: m.id,
    speaker: m.speaker?.alias || game.actors.get(m.speaker?.actor)?.name || m.author?.name || "",
    author: m.author?.name ?? "",
    whisper: m.whisper?.length ? m.whisper.map(id => game.users.get(id)?.name).filter(Boolean) : null,
    ...(roll ? { roll } : {}),
    text: cut(strip(m.flavor ? `${m.flavor}\n${m.content}` : m.content), 900)
  };
}

/* -------------------------------------------- */
/*  Finding things                              */
/* -------------------------------------------- */

function findActor(name) {
  const q = String(name ?? "").trim().toLowerCase();
  if (!q) throw new Error("Give a character's name.");
  const tok = canvas.scene?.tokens.find(t => t.name.toLowerCase() === q);
  if (tok?.actor) return { actor: tok.actor, token: tok };
  const exact = game.actors.find(a => a.name.toLowerCase() === q);
  if (exact) return { actor: exact, token: canvas.scene?.tokens.find(t => t.actor?.id === exact.id) ?? null };
  const part = canvas.scene?.tokens.find(t => t.name.toLowerCase().includes(q)) ?? null;
  if (part?.actor) return { actor: part.actor, token: part };
  const a = game.actors.find(x => x.name.toLowerCase().includes(q));
  if (a) return { actor: a, token: canvas.scene?.tokens.find(t => t.actor?.id === a.id) ?? null };
  throw new Error(`No character or token called "${name}".`);
}

function healthText(s) {
  const h = s?.health;
  if (!h) return null;
  const dmg = (h.bashing ?? 0) + (h.lethal ?? 0) + (h.aggravated ?? 0);
  const lvl = MTA.healthLevels[Math.min(dmg, MTA.healthLevels.length) - 1];
  return { damage: { bashing: h.bashing ?? 0, lethal: h.lethal ?? 0, aggravated: h.aggravated ?? 0 }, level: dmg ? (lvl?.label ?? "Incapacitated or worse") : "Unhurt",
    dicePenalty: s.woundPenalty ?? 0 };
}

function cell(t) {
  const g = canvas.scene?.grid?.size || 100;
  const col = Math.floor((t.x + (t.width * g) / 2) / g), row = Math.floor((t.y + (t.height * g) / 2) / g);
  const letters = n => { let s = ""; n++; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };
  return `${letters(col)}${row + 1}`;
}

/* -------------------------------------------- */
/*  The tools                                   */
/* -------------------------------------------- */

export const TOOLS = {
  /** Who is here, what scene, whether there is a fight, and how each player character is doing. */
  async table_status() {
    const pcs = game.actors.filter(a => a.hasPlayerOwner && a.type !== "creature");
    const c = game.combat;
    return {
      world: game.world.title, system: `mta20 ${game.system.version}`,
      scene: canvas.scene ? { name: canvas.scene.name, active: canvas.scene.active } : null,
      activeScene: game.scenes.active?.name ?? null,
      users: game.users.filter(u => u.active).map(u => ({ name: u.name, role: u.isGM ? "Storyteller" : "player", character: u.character?.name ?? null })),
      combat: c ? { round: c.round, turn: c.combatant?.name ?? null, scene: c.scene?.name ?? null } : null,
      playerCharacters: pcs.map(a => ({
        name: a.name, type: a.type, owners: game.users.filter(u => !u.isGM && a.testUserPermission(u, "OWNER")).map(u => u.name),
        health: healthText(a.system)?.level ?? null, willpower: a.system.willpower ? `${a.system.willpower.value}/${a.system.willpower.max}` : null,
        ...(a.type === "mage" ? { arete: a.system.arete, quintessence: a.system.wheel.quintessence, paradox: a.system.wheel.paradox } : {})
      })),
      latestEvent: eventId
    };
  },

  /** The scene the Storyteller is looking at: its tokens, zones, lighting and sound. */
  async describe_scene() {
    const sc = canvas.scene;
    if (!sc) throw new Error("No scene is open.");
    const zones = zonesOf(sc);
    const amb = sc.getFlag("mta20", "ambience");
    return {
      name: sc.name, active: sc.active,
      grid: { size: sc.grid.size, columns: Math.round(sc.dimensions.sceneWidth / sc.grid.size), rows: Math.round(sc.dimensions.sceneHeight / sc.grid.size),
        units: `${sc.grid.distance} ${sc.grid.units} per square`, cells: "Columns are letters from the left (A, B, ...), rows numbers from the top." },
      lighting: { darkness: sc.environment?.darknessLevel ?? null, globalLight: !!sc.environment?.globalLight?.enabled, lights: sc.lights.size },
      notes: strip(sc.getFlag("mta20", "description") ?? sc.description ?? "") || null,
      ambience: amb ? cut(strip(typeof amb === "string" ? amb : JSON.stringify(amb)), 300) : null,
      playlist: sc.playlist?.name ?? null,
      zones: zones.map(z => {
        const f = z.getFlag("mta20", "zone") ?? {};
        return { name: z.name, notes: f.notes ?? null, crowd: !!f.crowd, tokens: sc.tokens.filter(t => tokenZone(t)?.id === z.id).map(t => t.name) };
      }),
      tokens: sc.tokens.map(t => ({
        name: t.name, actor: t.actor?.name ?? null, type: t.actor?.type ?? null, cell: cell(t), zone: tokenZone(t)?.name ?? null,
        hidden: t.hidden, disposition: ({ "-2": "secret", "-1": "hostile", "0": "neutral", "1": "friendly" })[String(t.disposition)] ?? null,
        player: !!t.actor?.hasPlayerOwner, health: healthText(t.actor?.system)?.level ?? null,
        inCombat: !!game.combat?.combatants.find(c => c.tokenId === t.id)
      })),
      journalNotes: sc.notes.map(n => n.entry?.name ?? n.text).filter(Boolean)
    };
  },

  /** A picture of what the Storyteller's screen shows of the map now (tokens included). */
  async view_map({ width = 1280 } = {}) {
    if (!canvas.ready) throw new Error("No scene is open.");
    canvas.app.renderer.render(canvas.app.stage);
    const src = canvas.app.view;
    const w = Math.min(Math.max(320, Number(width) || 1280), 1920);
    const h = Math.round(src.height * (w / src.width));
    const out = document.createElement("canvas");
    out.width = w; out.height = h;
    out.getContext("2d").drawImage(src, 0, 0, w, h);
    const data = out.toDataURL("image/jpeg", 0.82);
    return { image: data, note: `The Storyteller's current view of "${canvas.scene.name}" (${w}×${h}). Tokens hidden from players are shown to the Storyteller.` };
  },

  /** A character's sheet in brief. */
  async get_character({ name }) {
    const { actor: a, token } = findActor(name);
    const s = a.system;
    const dots = o => Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => (v?.value ?? 0) > 0).map(([k, v]) => [MTA.attributeLabels[k] ?? MTA.abilityLabels[k] ?? a.sphereLabel?.(k) ?? k, v.spec ? `${v.value} (${v.spec})` : v.value]));
    const items = t => a.items.filter(i => i.type === t).map(i => i.system.value !== undefined ? `${i.name} ${i.system.value}` : i.name);
    return {
      name: a.name, type: a.type, token: token?.name ?? null, owners: game.users.filter(u => !u.isGM && a.testUserPermission(u, "OWNER")).map(u => u.name),
      identity: Object.fromEntries(Object.entries(s.identity ?? {}).filter(([, v]) => v)),
      attributes: dots(s.attributes), abilities: { ...dots(s.abilities), ...Object.fromEntries(a.items.filter(i => i.type === "ability" && i.system.value).map(i => [i.name, i.system.value])) },
      ...(a.type === "mage" ? {
        arete: s.arete, spheres: dots(s.spheres), quintessence: s.wheel.quintessence, paradox: s.wheel.paradox, permanentParadox: s.wheel.permanent,
        focus: s.focus, resonance: (s.resonance ?? []).filter(r => r.name).map(r => `${r.name} (${r.kind}) ${r.value}`),
        rotes: a.items.filter(i => i.type === "rote").map(i => `${i.name}: ${i.system.sphereText ?? ""}`),
        improvisedEffects: (a.getFlag("mta20", "improvised") ?? []).slice(0, 20).map(e => e.title)
      } : {}),
      willpower: s.willpower ? `${s.willpower.value}/${s.willpower.max}` : null, health: healthText(s),
      backgrounds: items("background"), meritsAndFlaws: [...items("merit"), ...items("flaw")],
      powers: items("power"), weapons: a.items.filter(i => i.type === "weapon").map(i => i.name), wonders: items("wonder"),
      experience: s.experience ? { total: s.experience.total, spent: s.experience.spent } : null,
      description: cut(strip(s.biography ?? s.description ?? ""), 1200) || null,
      storytellerNotes: cut(strip(s.notes ?? ""), 800) || null
    };
  },

  /** Chat messages, newest last. */
  async read_chat({ limit = 20, after = null } = {}) {
    let msgs = game.messages.contents;
    if (after) { const i = msgs.findIndex(m => m.id === after); if (i >= 0) msgs = msgs.slice(i + 1); }
    return { messages: msgs.slice(-Math.min(Math.max(1, Number(limit) || 20), 100)).map(chatSummary) };
  },

  /** What happened at the table since event `after`; waits up to `timeout_seconds` for something new. */
  async wait_for_activity({ after = null, timeout_seconds = 60 } = {}) {
    const from = after ?? eventId;
    const ready = () => events.filter(e => e.id > from);
    if (!ready().length) {
      const ms = Math.min(Math.max(1, Number(timeout_seconds) || 60), 600) * 1000;
      await new Promise(res => { const done = () => { waiters.delete(done); clearTimeout(t); res(); }; const t = setTimeout(done, ms); waiters.add(done); });
    }
    const got = ready();
    return { events: got, latestEvent: eventId, note: got.length ? null : "Nothing new happened." };
  },

  /** The fight: order, whose turn, and how each combatant is doing. */
  async combat_status() {
    const c = game.combat;
    if (!c) return { combat: null };
    return {
      round: c.round, turn: c.combatant?.name ?? null, scene: c.scene?.name ?? null,
      combatants: c.turns.map(t => ({ name: t.name, initiative: t.initiative, defeated: t.isDefeated, hidden: t.hidden,
        player: !!t.actor?.hasPlayerOwner, health: healthText(t.actor?.system)?.level ?? null,
        zone: t.token ? tokenZone(t.token)?.name ?? null : null, current: t.id === c.combatant?.id }))
    };
  },

  /** Journal entries whose name or text matches. */
  async search_journals({ query = "", limit = 10 } = {}) {
    const q = String(query).toLowerCase().split(/\s+/).filter(Boolean);
    const score = j => { const t = `${j.name} ${j.pages.contents.map(p => p.text?.content ?? "").join(" ")}`.toLowerCase(); return q.reduce((n, w) => n + (t.includes(w) ? 1 : 0), 0) + (q.some(w => j.name.toLowerCase().includes(w)) ? 2 : 0); };
    const hits = game.journal.contents.map(j => ({ j, s: q.length ? score(j) : 1 })).filter(x => x.s > 0).sort((a, b) => b.s - a.s).slice(0, Math.min(Number(limit) || 10, 40));
    return { journals: hits.map(({ j }) => ({ name: j.name, folder: j.folder?.name ?? null, pages: j.pages.contents.map(p => p.name) })) };
  },

  /** One journal entry's text. */
  async read_journal({ name, page = null }) {
    const j = game.journal.getName(name) ?? game.journal.find(x => x.name.toLowerCase().includes(String(name).toLowerCase()));
    if (!j) throw new Error(`No journal entry called "${name}".`);
    const pages = j.pages.contents.filter(p => !page || p.name.toLowerCase().includes(String(page).toLowerCase()));
    return { name: j.name, pages: pages.map(p => ({ name: p.name, type: p.type, text: p.type === "text" ? cut(strip(p.text?.content), 8000) : p.src ?? null })) };
  },

  /** Rules: the Mage Reference tables, and the Storyteller's own rulebooks if the PDF library is set up. */
  async lookup_rule({ question }) {
    const q = String(question ?? "").toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2);
    if (!q.length) throw new Error("Ask a question.");
    const out = { reference: [], books: [] };
    const pack = game.packs.get("mta20.mta20-reference");
    const ref = pack ? await pack.getDocument("mta20Reference01") : null;
    if (ref) {
      const sections = [];
      for (const p of ref.pages.contents) for (const part of String(p.text?.content ?? "").split(/(?=<h2>)/)) {
        const title = part.match(/<h2>(.*?)<\/h2>/)?.[1] ?? p.name;
        const text = strip(part);
        const low = `${title} ${text}`.toLowerCase();
        const score = q.reduce((n, w) => n + (low.includes(w) ? 1 : 0), 0) + q.reduce((n, w) => n + (title.toLowerCase().includes(w) ? 2 : 0), 0);
        if (score) sections.push({ page: p.name, section: strip(title), score, text: cut(text, 2500) });
      }
      out.reference = sections.sort((a, b) => b.score - a.score).slice(0, 3).map(({ score, ...s }) => s);
    }
    try {
      const { libraryPassages } = await import("../ai/retrieval.mjs");
      out.books = (await libraryPassages(question, { k: 3, perBook: 2 })).map(h => ({ book: h.book, pdfPage: h.page, text: cut(h.text, 1500) }));
    } catch { /* no library */ }
    if (!out.reference.length && !out.books.length) out.note = "Nothing found. Try other words.";
    return out;
  },

  /** Narration in chat, for everyone (or the Storyteller only), optionally read aloud in the narrator's voice. */
  async narrate({ text, read_aloud = false, storyteller_only = false }) {
    const body = String(text ?? "").trim();
    if (!body) throw new Error("Nothing to narrate.");
    const m = await ChatMessage.implementation.create({
      speaker: { alias: "Narrator" },
      content: `<div class="mta-card mta-prose mta-cogm">${body.split(/\n{2,}/).map(p => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("")}</div>`,
      whisper: storyteller_only ? ChatMessage.implementation.getWhisperRecipients("GM").map(u => u.id) : [],
      flags: { mta20: { kind: "prose", cogm: true } }
    });
    if (read_aloud) {
      try { const { readAloud } = await import("./narrate-voice.mjs"); await readAloud(m, { everyone: !storyteller_only }); }
      catch (err) { return { posted: true, messageId: m.id, readAloud: false, note: `Posted, but not read aloud: ${err.message}` }; }
    }
    return { posted: true, messageId: m.id, readAloud: !!read_aloud };
  },

  /** An NPC speaks: its line in chat as that character, in its own voice if it has one (or always text). */
  async npc_say({ name, text, voice = true }) {
    const { actor, token } = findActor(name);
    if (actor.hasPlayerOwner) throw new Error(`${actor.name} is a player's character: players speak for themselves.`);
    const line = String(text ?? "").trim();
    if (!line) throw new Error("Nothing to say.");
    if (voice) {
      try { const { speakAs } = await import("./npc-voice.mjs"); await speakAs(actor, line, { token, table: true, chat: true }); return { said: true, voice: true }; }
      catch (err) { console.warn("mta20 | co-GM voice", err); }
    }
    await ChatMessage.implementation.create({ speaker: ChatMessage.implementation.getSpeaker({ actor, token }), content: `<p>${esc(line)}</p>`, flags: { mta20: { cogm: true } } });
    return { said: true, voice: false };
  },

  /** Ask a player to roll: a card in chat with a button that opens the roll for that character, filled in. */
  async request_roll(args) {
    const { actor, chosen, diff, need, label, owners, reason } = prepareRoll(args);
    await ChatMessage.implementation.create({
      speaker: { alias: "Storyteller" },
      content: `<div class="mta-card mta-roll-request"><p><b>${esc(actor.name)}</b>, roll <b>${esc(label)}</b> at difficulty <b>${diff}</b>${need > 1 ? `, ${need} successes needed` : ""}.</p>`
        + `${reason ? `<p><em>${esc(reason)}</em></p>` : ""}`
        + `<button type="button" class="mta-chat-btn" data-mta-action="rollRequest" data-actor="${actor.uuid}" data-first="${chosen[0]?.key ?? ""}" data-second="${chosen[1]?.key ?? ""}" data-difficulty="${diff}" data-needed="${need}" data-hint="${esc(reason)}"><i class="fa-solid fa-dice-d10"></i> Roll</button></div>`,
      flags: { mta20: { kind: "rollRequest", cogm: true } }
    });
    return { requested: true, roll: label, difficulty: diff, successesNeeded: need, player: owners.map(u => u.name).join(", ") || "the Storyteller (no player owns this character)",
      note: "When the player rolls, the result appears in chat." };
  },


  /** A private note to the Storyteller: advice, a ruling, a reminder. */
  async whisper_storyteller({ text }) {
    const body = String(text ?? "").trim();
    if (!body) throw new Error("Nothing to say.");
    await ChatMessage.implementation.create({
      speaker: { alias: "Co-GM" },
      content: `<div class="mta-card mta-cogm-note">${body.split(/\n{2,}/).map(p => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("")}</div>`,
      whisper: ChatMessage.implementation.getWhisperRecipients("GM").map(u => u.id),
      flags: { mta20: { kind: "cogmNote", cogm: true } }
    });
    return { sent: true };
  }
};

/* -------------------------------------------- */
/*  Setup window                                */
/* -------------------------------------------- */

const { ApplicationV2 } = foundry.applications.api;

/** Game Settings → System Settings → "Set up the co-GM": the steps, the downloads, the switch and the connection's state. */
export class CogmSetup extends ApplicationV2 {
  static DEFAULT_OPTIONS = { id: "mta20-cogm-setup", classes: ["mta20", "mta-cogm-setup"], window: { title: "Co-GM: Claude at your table", icon: "fa-solid fa-hat-wizard", resizable: true }, position: { width: 620, height: "auto" } };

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
    const state = connected ? `<p class="mta-cogm-state ok"><i class="fa-solid fa-circle-check"></i> Connected: Claude can see this table.</p>`
      : on ? `<p class="mta-cogm-state wait"><i class="fa-solid fa-hourglass-half"></i> Bridge on, waiting for Claude. Start a chat in Claude Desktop with the extension enabled (it starts the co-GM when it needs it).</p>`
      : `<p class="mta-cogm-state off"><i class="fa-solid fa-circle-xmark"></i> Bridge off.</p>`;
    const el = document.createElement("div");
    el.className = "mta-cogm-body";
    el.innerHTML = `
      <p class="mta-cogm-alt"><b>No Claude Desktop?</b> The co-GM also runs inside Foundry with the AI you chose in the AI Assistant settings (Grok, Claude, ChatGPT or Gemini): <a data-open-cogm><i class="fa-solid fa-hat-wizard"></i> open the Co-GM window</a> or type <code>/cogm</code> in chat. The steps below are only for Claude Desktop or Claude Code.</p>
      <p>Claude can help you run the game: it sees the scene, the map, the characters, chat and the rules, and it narrates, voices NPCs, asks players for rolls and whispers you advice. It never moves, changes or deletes anything. The co-GM runs on <b>your</b> computer, next to Claude, whether Foundry runs here or on a server.</p>
      ${state}
      <h3>1. Install the extension in Claude Desktop</h3>
      <p><a class="mta-btn" href="${route("mta20-cogm.mcpb")}" download="mta20-cogm.mcpb"><i class="fa-solid fa-download"></i> Download the co-GM extension</a></p>
      <p>In Claude Desktop open <b>Settings → Extensions → Advanced settings → Install Extension…</b>, choose the downloaded <code>mta20-cogm.mcpb</code> (or drag it onto the Extensions page) and click <b>Install</b>. When it asks for the <b>Foundry address</b>, enter:</p>
      <p class="mta-cogm-copy"><code>${esc(origin)}</code> <a data-copy="${esc(origin)}" data-tooltip="Copy"><i class="fa-solid fa-copy"></i></a></p>
      <h3>2. Turn the bridge on (this browser only)</h3>
      <label class="mta-check"><input type="checkbox" data-bridge ${on ? "checked" : ""}/> <span>Co-GM bridge: let Claude connect to this browser</span></label>
      <p class="mta-hint">Port ${port} (change it under System Settings → Co-GM bridge port only if something else uses it; set the same number in the extension).</p>
      ${local ? "" : `<p class="mta-hint"><i class="fa-solid fa-shield-halved"></i> Your Foundry is on a server, so your browser may ask whether this site may connect to devices on your local network: allow it. That connection only goes to the co-GM on this computer.</p>`}
      <h3>3. Ask Claude</h3>
      <p>In a new Claude chat: <i>"Check the co-GM connection, then tell me what's happening at the table."</i></p>
      <p class="mta-hint">Claude Desktop runs on Windows and macOS. On Linux, or if you prefer the terminal, use Claude Code:</p>
      <details ${win ? "" : "open"}><summary>Using Claude Code (Linux, or any system)</summary>
        <p>Install <a href="https://nodejs.org" target="_blank">Node.js</a> 18 or newer, download <a href="${route("dist/server.mjs")}" download="server.mjs">the co-GM server</a> (one file) into a folder you keep, then run in a terminal, with that path:</p>
        <p class="mta-cogm-copy"><code>${esc(cmd)}</code> <a data-copy="${esc(cmd)}" data-tooltip="Copy"><i class="fa-solid fa-copy"></i></a></p>
      </details>`;
    return el;
  }

  _replaceHTML(result, content) {
    content.replaceChildren(result);
    result.querySelector("[data-bridge]")?.addEventListener("change", async ev => { await game.settings.set("mta20", "cogmBridge", ev.target.checked); this.render(); });
    result.querySelector("[data-open-cogm]")?.addEventListener("click", () => game.mta20.cogm());
    result.querySelectorAll("[data-copy]").forEach(a => a.addEventListener("click", () => { game.clipboard.copyPlainText(a.dataset.copy); ui.notifications.info("Copied."); }));
  }
}

/* -------------------------------------------- */
/*  Checks shared by drafting and posting       */
/* -------------------------------------------- */

/** A roll request's character, traits and numbers, checked (throws a clear error when something is wrong). */
export function prepareRoll({ character, traits = [], difficulty = 6, successes_needed = 1, reason = "" }) {
  const { actor } = findActor(character);
  const tc = traitChoices(actor);
  const choices = [...tc.attrs, ...tc.abil, ...tc.other];
  const pick = t => {
    const q = String(t ?? "").trim().toLowerCase();
    return choices.find(c => c.key.toLowerCase() === q || c.label.toLowerCase() === q) ?? choices.find(c => c.label.toLowerCase().startsWith(q));
  };
  const list = (Array.isArray(traits) ? traits : String(traits).split(/\s*\+\s*/)).filter(Boolean).slice(0, 2);
  if (!list.length) throw new Error("Name one or two traits to roll.");
  const chosen = list.map(t => { const c = pick(t); if (!c) throw new Error(`${actor.name} has no trait called "${t}".`); return c; });
  const diff = Math.min(Math.max(Number(difficulty) || 6, 2), 10);
  const need = Math.min(Math.max(Number(successes_needed) || 1, 1), 20);
  return { actor, chosen, diff, need, label: chosen.map(c => `${c.label} (${c.value})`).join(" + "),
    owners: game.users.filter(u => !u.isGM && actor.testUserPermission(u, "OWNER")), reason: String(reason ?? "") };
}

const CHECKS = {
  narrate: ({ text }) => { if (!String(text ?? "").trim()) throw new Error("Nothing to narrate."); return "Narration"; },
  npc_say: ({ name, text }) => {
    const { actor } = findActor(name);
    if (actor.hasPlayerOwner) throw new Error(`${actor.name} is a player's character: players speak for themselves.`);
    if (!String(text ?? "").trim()) throw new Error("Nothing to say.");
    return `${actor.name} says`;
  },
  request_roll: args => { const r = prepareRoll(args); return `Roll for ${r.actor.name}: ${r.label}, difficulty ${r.diff}`; }
};

/* -------------------------------------------- */
/*  Drafts: the Storyteller approves first      */
/* -------------------------------------------- */

/** Tools that speak to the table; with "Drafts first" on they wait for the Storyteller. */
export const TALK = new Set(Object.keys(CHECKS));
let drafts = null;
export function draftList() {
  drafts ??= foundry.utils.deepClone(game.user.getFlag("mta20", "cogmDrafts") ?? []);
  return drafts;
}
const saveDrafts = () => game.user.setFlag("mta20", "cogmDrafts", draftList().filter(d => d.status === "pending").slice(-50)).catch(err => console.warn("mta20 | co-GM drafts", err));
const draftsChanged = d => { saveDrafts(); Hooks.callAll("mta20CogmDrafts", d); };

/**
 * Run a co-GM tool. Talking tools become drafts while "Drafts first" is on (they are checked now, so the AI
 * hears about a wrong name or trait straight away); everything else runs at once.
 * @param {string} name
 * @param {object} args
 * @param {{source: "foundry"|"claude"}} o   who asked: the co-GM window's AI, or Claude through MCP
 */
export async function runTool(name, args = {}, { source = "foundry" } = {}) {
  const tool = TOOLS[name];
  if (!tool) throw new Error(`Unknown tool "${name}".`);
  if (TALK.has(name) && S("cogmDrafts", true)) {
    const title = CHECKS[name](args);
    const d = { id: foundry.utils.randomID(), tool: name, args: foundry.utils.deepClone(args), title, source, created: Date.now(), status: "pending" };
    draftList().push(d);
    draftsChanged(d);
    return { drafted: true, draftId: d.id, note: "Drafted. The Storyteller reviews it in the Co-GM window and posts, edits or discards it; it has not reached the table yet." };
  }
  return tool(args);
}

/** Post a draft (with the Storyteller's edits), or throw if it no longer works (a token was deleted, say). */
export async function postDraft(id, { args = {}, readAloud = false } = {}) {
  const d = draftList().find(x => x.id === id);
  if (!d || d.status !== "pending") return null;
  const final = { ...d.args, ...args, ...(d.tool === "narrate" && readAloud ? { read_aloud: true } : {}) };
  const result = await TOOLS[d.tool](final);
  Object.assign(d, { status: "posted", args: final });
  draftsChanged(d);
  return result;
}

export function discardDraft(id) {
  const d = draftList().find(x => x.id === id);
  if (!d || d.status !== "pending") return;
  d.status = "discarded";
  draftsChanged(d);
}

/* -------------------------------------------- */
/*  Tool definitions for AI providers           */
/* -------------------------------------------- */

const obj = (properties = {}, required = []) => ({ type: "object", properties, required, additionalProperties: false });
const str = description => ({ type: "string", description });
const int = (description, minimum, maximum) => ({ type: "integer", description, ...(minimum != null ? { minimum } : {}), ...(maximum != null ? { maximum } : {}) });
const bool = description => ({ type: "boolean", description });

/** The co-GM's tools as JSON-schema function definitions (the same as the MCP server's). */
export const TOOL_DEFS = [
  { name: "table_status", description: "Overview of the table: world, current scene, who is online, combat, and each player character's health, Willpower, Arete, Quintessence and Paradox.", parameters: obj() },
  { name: "describe_scene", description: "The scene the Storyteller is viewing: grid, lighting, zones (with notes and who is in each), every token (cell like C4, zone, hidden or not, hostile/friendly, health), and map notes.", parameters: obj() },
  { name: "view_map", description: "A picture of the Storyteller's current view of the map, tokens included. Use it to see the layout and what things look like.", parameters: obj({ width: int("Picture width in pixels (default 1280).", 320, 1920) }) },
  { name: "get_character", description: "A character's sheet in brief: Attributes, Abilities, Spheres, Arete, Willpower, health, backgrounds, rotes, focus, resonance, description and Storyteller notes.", parameters: obj({ name: str("Character or token name (part of the name is enough).") }, ["name"]) },
  { name: "read_chat", description: "Recent chat messages, newest last, with roll results (successes, outcome) summarised.", parameters: obj({ limit: int("How many (default 20).", 1, 100) }) },
  { name: "combat_status", description: "The current fight: round, whose turn, initiative order, health and zone of each combatant.", parameters: obj() },
  { name: "search_journals", description: "Find journal entries by name or text.", parameters: obj({ query: str("Words to look for.") }, ["query"]) },
  { name: "read_journal", description: "Read a journal entry's pages (story notes, NPC notes, recaps, handouts).", parameters: obj({ name: str("Journal entry name (part is enough)."), page: str("Only pages whose name contains this.") }, ["name"]) },
  { name: "lookup_rule", description: "Look up a rule: the Mage Reference tables (combat modifiers, maneuvers, weapons, magick charts, difficulties...) and the Storyteller's own rulebooks if their PDF library is set up. Returns sections with page references.", parameters: obj({ question: str("What to look up, e.g. 'cover modifiers'.") }, ["question"]) },
  { name: "narrate", description: "Narration for the table, posted in chat as the Narrator (a draft for the Storyteller to approve while Drafts first is on).", parameters: obj({ text: str("A few vivid sentences. Blank lines separate paragraphs."), read_aloud: bool("Also speak it aloud."), storyteller_only: bool("Whisper it to the Storyteller instead.") }, ["text"]) },
  { name: "npc_say", description: "A non-player character speaks a line, in chat as that character and in its own voice when it has one (a draft while Drafts first is on). Never for player characters.", parameters: obj({ name: str("The NPC's name or token name."), text: str("What they say."), voice: bool("Speak aloud (default true).") }, ["name", "text"]) },
  { name: "request_roll", description: "Ask a player to roll: a chat card with a Roll button that opens the roll for that character, filled in (a draft while Drafts first is on).", parameters: obj({ character: str("The player character who rolls."), traits: { type: "array", items: { type: "string" }, description: "One or two traits, e.g. ['Perception', 'Alertness'] or ['Arete']." }, difficulty: int("Difficulty (M20: 6 standard).", 2, 10), successes_needed: int("Successes needed (default 1).", 1, 20), reason: str("What the roll is for, shown to the player.") }, ["character", "traits", "difficulty"]) }
];
