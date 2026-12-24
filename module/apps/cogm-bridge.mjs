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
import { isVictorian, VICTORIAN_BRIEF, sceneTerritory, TERRITORIES } from "../era.mjs";
import { traitChoices, resolveTrait, rollAttack, powerAsWeapon, rollDamage } from "../dice/rolls.mjs";
import { rollPool } from "../dice/pool.mjs";
import { zonesOf, tokenZone, zoneSpot } from "../zones/zones.mjs";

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
    hint: "Storyteller only. Lets Claude (Claude Desktop or Claude Code, through the system's MCP server on this computer) see the table and help, at the level chosen in the Co-GM window. See the system README, Co-GM.",
    scope: "client", config: true, type: Boolean, default: false,
    onChange: () => connect()
  });
  game.settings.register("mta20", "cogmLevel", { scope: "world", config: false, type: Number, default: 1 });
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
    // Spoken through Speech to chat: the character's words, or the player saying what the character does ("I…").
    ...(f.spoken ? { spoken: true, ...(f.unnamed ? { speaker_unknown: true } : {}), ...(f.voice ? { by_voice: { name: f.voice.name, likeness: f.voice.score, sure: !!f.voice.sure } } : {}) } : {}),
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
  const sc = t.parent ?? canvas.scene;
  const g = sc?.grid?.size || 100;
  const { sceneX = 0, sceneY = 0 } = sc?.dimensions ?? {};
  const col = Math.floor((t.x - sceneX + (t.width * g) / 2) / g), row = Math.floor((t.y - sceneY + (t.height * g) / 2) / g);
  const letters = n => { let s = ""; n++; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };
  return `${letters(col)}${row + 1}`;
}

/** "F4" → the column and row (0-based), or null. */
function parseCell(text) {
  const m = /^\s*([A-Za-z]{1,2})\s*(\d{1,3})\s*$/.exec(String(text ?? ""));
  if (!m) return null;
  const col = [...m[1].toUpperCase()].reduce((n, ch) => n * 26 + (ch.charCodeAt(0) - 64), 0) - 1;
  return { col, row: Number(m[2]) - 1 };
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
      // The era: a Victorian world carries its setting brief, which everything the co-GM writes must follow.
      era: isVictorian() ? { name: "Victorian Age (M20 Victorian Age)", brief: VICTORIAN_BRIEF } : "Modern (M20)",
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
      ...(isVictorian() ? { territory: sceneTerritory(sc) ? { name: TERRITORIES[sceneTerritory(sc)].label, rules: TERRITORIES[sceneTerritory(sc)].hint } : "not set (treat as the Heartland of Empire)" } : {}),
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

  /** Rules: the Mage Reference tables (with the Mage compendium module), and the Storyteller's own rulebooks if the PDF library is set up. */
  async lookup_rule({ question }) {
    const q = String(question ?? "").toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2);
    if (!q.length) throw new Error("Ask a question.");
    const out = { reference: [], books: [] };
    const ref = await (await import("../dice/rolls.mjs")).referenceDoc();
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
    const { actor, chosen, diff, need, label, owners, reason, bonus, bonusText } = prepareRoll(args);
    // A secret roll (mind reading, a private search): the card and the result go only to the player and the Storyteller.
    const secret = !!args.secret;
    const whisper = secret ? [...new Set([...owners.map(u => u.id), ...game.users.filter(u => u.isGM).map(u => u.id)])] : [];
    await ChatMessage.implementation.create({
      speaker: { alias: "Storyteller" }, whisper,
      content: `<div class="mta-card mta-roll-request">${secret ? `<p class="mta-hint"><i class="fa-solid fa-user-secret"></i> Private: only you and the Storyteller see this roll.</p>` : ""}<p><b>${esc(actor.name)}</b>, roll <b>${esc(label)}</b> at difficulty <b>${diff}</b>${need > 1 ? `, ${need} successes needed` : ""}.</p>`
        + `${bonusText ? `<p class="mta-roll-dice"><b>${esc(bonusText)}</b></p>` : ""}`
        + `${reason ? `<p><em>${esc(reason)}</em></p>` : ""}`
        + `<button type="button" class="mta-chat-btn" data-mta-action="rollRequest" data-actor="${actor.uuid}" data-first="${chosen[0]?.key ?? ""}" data-second="${chosen[1]?.key ?? ""}" data-difficulty="${diff}" data-needed="${need}" data-dice="${bonus}"${secret ? ` data-secret="1"` : ""} data-hint="${esc([reason, bonusText].filter(Boolean).join(" · "))}"><i class="fa-solid fa-dice-d10"></i> Roll</button></div>`,
      flags: { mta20: { kind: "rollRequest", cogm: true } }
    });
    return { requested: true, secret, roll: label, difficulty: diff, successesNeeded: need, bonusDice: bonus, player: owners.map(u => u.name).join(", ") || "the Storyteller (no player owns this character)",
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
      <p>Claude can help you run the game: it sees the scene, the map, the characters, chat and the rules, and it narrates, voices NPCs, asks players for rolls and whispers you advice. At levels 2 and 3 (chosen in the Co-GM window) it also acts on the map; with Drafts first on, every step waits for your approval. The co-GM runs on <b>your</b> computer, next to Claude, whether Foundry runs here or on a server.</p>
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
export function prepareRoll({ character, traits = [], difficulty = 6, successes_needed = 1, reason = "", dice = 0, dice_reason = "" }) {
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
  const bonus = Math.min(Math.max(Math.round(Number(dice) || 0), -10), 10);
  return { actor, chosen, diff, need, label: chosen.map(c => `${c.label} (${c.value})`).join(" + "),
    bonus, bonusText: bonus ? `${bonus > 0 ? "+" : "−"}${Math.abs(bonus)} ${Math.abs(bonus) === 1 ? "die" : "dice"}${dice_reason ? `: ${dice_reason}` : ""}` : "",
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
  request_roll: args => { const r = prepareRoll(args); return `Roll for ${r.actor.name}: ${r.label}${r.bonus ? ` ${r.bonus > 0 ? "+" : "−"}${Math.abs(r.bonus)} ${Math.abs(r.bonus) === 1 ? "die" : "dice"}` : ""}, difficulty ${r.diff}`; }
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
let acting = 0;
/** True while a co-GM tool or approved draft is running: its own chat messages aren't table activity. */
export const isActing = () => acting > 0;
async function act(fn) { acting++; try { return await fn(); } finally { setTimeout(() => { acting--; }, 1500); } }

export async function runTool(name, args = {}, { source = "foundry" } = {}) {
  const tool = TOOLS[name];
  if (!tool) throw new Error(`Unknown tool "${name}".`);
  if (minLevel(name) > cogmLevel()) throw new Error(`The Storyteller has the AI at level ${cogmLevel()} (${LEVELS[cogmLevel()].label}): it can't ${ACTION_NAMES[name] ?? name.replace(/_/g, " ")}. They can raise the level in the Co-GM window.`);
  if (TALK.has(name) && S("cogmDrafts", true)) {
    const title = CHECKS[name](args);
    const d = { id: foundry.utils.randomID(), tool: name, args: foundry.utils.deepClone(args), title, source, created: Date.now(), status: "pending" };
    draftList().push(d);
    draftsChanged(d);
    return { drafted: true, draftId: d.id, note: "Drafted. The Storyteller reviews it in the Co-GM window and approves, edits or discards it; it has not happened yet, so don't assume its result." };
  }
  return act(() => tool(args));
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
  { name: "table_status", description: "Overview of the table: world, era (Modern, or the Victorian Age with its setting brief), current scene, who is online, combat, and each player character's health, Willpower, Arete, Quintessence and Paradox.", parameters: obj() },
  { name: "describe_scene", description: "The scene the Storyteller is viewing: its Territory in a Victorian world, grid, lighting, zones (with notes and who is in each), every token (cell like C4, zone, hidden or not, hostile/friendly, health), and map notes.", parameters: obj() },
  { name: "view_map", description: "A picture of the Storyteller's current view of the map, tokens included. Use it to see the layout and what things look like.", parameters: obj({ width: int("Picture width in pixels (default 1280).", 320, 1920) }) },
  { name: "get_character", description: "A character's sheet in brief: Attributes, Abilities, Spheres, Arete, Willpower, health, backgrounds, rotes, focus, resonance, description and Storyteller notes.", parameters: obj({ name: str("Character or token name (part of the name is enough).") }, ["name"]) },
  { name: "read_chat", description: "Recent chat messages, newest last, with roll results (successes, outcome) summarised.", parameters: obj({ limit: int("How many (default 20).", 1, 100) }) },
  { name: "combat_status", description: "The current fight: round, whose turn, initiative order, health and zone of each combatant.", parameters: obj() },
  { name: "search_journals", description: "Find journal entries by name or text.", parameters: obj({ query: str("Words to look for.") }, ["query"]) },
  { name: "read_journal", description: "Read a journal entry's pages (story notes, NPC notes, recaps, handouts).", parameters: obj({ name: str("Journal entry name (part is enough)."), page: str("Only pages whose name contains this.") }, ["name"]) },
  { name: "lookup_rule", description: "Look up a rule: the Mage Reference tables (combat modifiers, maneuvers, weapons, magick charts, difficulties...) and the Storyteller's own rulebooks if their PDF library is set up. Returns sections with page references.", parameters: obj({ question: str("What to look up, e.g. 'cover modifiers'.") }, ["question"]) },
  { name: "narrate", description: "Narration for the table, posted in chat as the Narrator (a draft for the Storyteller to approve while Drafts first is on).", parameters: obj({ text: str("A few vivid sentences. Blank lines separate paragraphs."), read_aloud: bool("Also speak it aloud."), storyteller_only: bool("Whisper it to the Storyteller instead.") }, ["text"]) },
  { name: "npc_say", description: "A non-player character speaks a line, in chat as that character and in its own voice when it has one (a draft while Drafts first is on). Never for player characters.", parameters: obj({ name: str("The NPC's name or token name."), text: str("What they say."), voice: bool("Speak aloud (default true).") }, ["name", "text"]) },
  { name: "request_roll", description: "Ask a player to roll: a chat card with a Roll button that opens the roll for that character, filled in (a draft while Drafts first is on).", parameters: obj({ character: str("The player character who rolls."), traits: { type: "array", items: { type: "string" }, description: "One or two traits, e.g. ['Perception', 'Alertness'] or ['Arete']." }, difficulty: int("Difficulty (M20: 6 standard).", 2, 10), successes_needed: int("Successes needed (default 1).", 1, 20), reason: str("What the roll is for, shown to the player."), dice: int("Bonus (+) or penalty (−) dice for this roll, e.g. +2 for good tools or teamwork, −2 for an injured hand. Most circumstances change the difficulty instead; don't count one twice. Wound penalties are applied by the system.", -10, 10), dice_reason: str("Why, shown on the card (e.g. 'good tools')."), secret: { type: "boolean", description: "True for a roll the rest of the table shouldn't see (reading a mind, a private search, a secret action): the card and the result go only to that player and the Storyteller." } }, ["character", "traits", "difficulty"]) }
];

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
export const LEVELS = {
  1: { label: "Co-GM", icon: "fa-comments", hint: "Reads the table and talks: narration, NPC lines, roll requests." },
  2: { label: "Hands on the map", icon: "fa-hand", hint: "Also moves and reveals tokens, rolls and attacks for NPCs, sets light and sound, runs combat turns." },
  3: { label: "Game master", icon: "fa-hat-wizard", hint: "Runs the game: answers the players, asks for rolls and narrates the outcomes, plays NPCs and their turns, changes scenes, and keeps a story bible as its memory. You can still approve each step with Drafts first." }
};
export const cogmLevel = () => Math.min(3, Math.max(1, Number(S("cogmLevel", 1)) || 1));
/** Tools that change the scene: only from level 2. */
export const MAP_TOOLS = new Set(["move_token", "show_token", "roll_for_npc", "npc_attack", "roll_damage", "set_lighting", "set_ambience", "set_roll_modifiers", "start_combat", "next_turn", "end_combat"]);
/** Tools only the Game master level may use. */
export const GM_TOOLS = new Set(["change_scene", "create_adventure"]);
const minLevel = name => (GM_TOOLS.has(name) ? 3 : MAP_TOOLS.has(name) ? 2 : 1);
/** The tool definitions this level may use. */
export const toolDefsFor = level => TOOL_DEFS.filter(t => minLevel(t.name) <= level);

/* -------------------------------------------- */
/*  Hands on the map (level 2 and up)           */
/* -------------------------------------------- */

/** Where a token would go: a cell ("F4"), a zone's name, or "next to <name>"; checked against the scene and walls. */
function destination(doc, to) {
  const sc = doc.parent;
  const g = sc.grid.size, { sceneX, sceneY, sceneWidth, sceneHeight } = sc.dimensions;
  const text = String(to ?? "").trim();
  if (!text) throw new Error("Say where to: a cell like F4, a zone's name, or \"next to <name>\".");
  let spot = null, label = text;
  const c = parseCell(text);
  if (c) {
    const cols = Math.round(sceneWidth / g), rows = Math.round(sceneHeight / g);
    if (c.col < 0 || c.row < 0 || c.col >= cols || c.row >= rows) throw new Error(`${text} is off the map (columns A–${cell({ x: sceneX + (cols - 1) * g, y: sceneY, width: 1, height: 1, parent: sc }).replace(/\d+$/, "")}, rows 1–${rows}).`);
    spot = { x: sceneX + c.col * g, y: sceneY + c.row * g };
  }
  const near = /^(?:next to|near|beside|by)\s+(.+)$/i.exec(text);
  if (!spot && near) {
    const other = findToken(near[1]);
    const taken = new Set(sc.tokens.filter(t => t.id !== doc.id).map(t => `${t.x},${t.y}`));
    const around = [];
    for (let dx = -1; dx <= other.width; dx++) for (let dy = -1; dy <= other.height; dy++) {
      if (dx >= 0 && dx < other.width && dy >= 0 && dy < other.height) continue;
      const p = { x: other.x + dx * g, y: other.y + dy * g };
      if (p.x < sceneX || p.y < sceneY || p.x >= sceneX + sceneWidth || p.y >= sceneY + sceneHeight || taken.has(`${p.x},${p.y}`)) continue;
      around.push(p);
    }
    around.sort((a, b) => Math.hypot(a.x - doc.x, a.y - doc.y) - Math.hypot(b.x - doc.x, b.y - doc.y));
    spot = around.find(p => !blocked(doc, p)) ?? around[0];
    if (!spot) throw new Error(`There's no free square next to ${other.name}.`);
    label = `next to ${other.name}`;
  }
  if (!spot) {
    const zone = zonesOf(sc).find(z => z.name.toLowerCase() === text.toLowerCase()) ?? zonesOf(sc).find(z => z.name.toLowerCase().includes(text.toLowerCase()));
    if (!zone) throw new Error(`"${text}" isn't a cell (like F4), a zone or "next to <name>".`);
    spot = zoneSpot(zone, doc);
    label = zone.name;
  }
  if (blocked(doc, spot)) throw new Error(`A wall blocks the straight path from ${cell(doc)} to ${label}. Move in steps: give a cell on the way first.`);
  return { spot, label };
}

/** Does a wall block the straight line from the token's centre to its centre at `spot`? */
function blocked(doc, spot) {
  const g = doc.parent.grid.size;
  const a = { x: doc.x + doc.width * g / 2, y: doc.y + doc.height * g / 2 }, b = { x: spot.x + doc.width * g / 2, y: spot.y + doc.height * g / 2 };
  try { return !!CONFIG.Canvas.polygonBackends.move.testCollision(a, b, { type: "move", mode: "any" }); } catch { return false; }
}

/**
 * The player a whisper is for: a player's name, or their character's (full name, or first name or nickname), exactly;
 * failing that, a part of a name that fits only one player. Never a guess between two (the secret would reach the
 * wrong person).
 */
export function whisperTarget(player) {
  const q = String(player ?? "").trim().toLowerCase();
  if (!q) throw new Error("Whisper to whom?");
  const players = game.users.filter(u => !u.isGM);
  const chars = u => [u.character, ...game.actors.filter(a => a.hasPlayerOwner && a.testUserPermission(u, "OWNER"))].filter(Boolean);
  const names = a => [a.name, ...String(a.name).split(/\s+/), ...[...String(a.name).matchAll(/["“”']([^"“”']+)["“”']/g)].map(m => m[1])].map(n => n.toLowerCase().replace(/["“”]/g, "").trim()).filter(Boolean);
  const exact = [...new Set(players.filter(u => u.name.toLowerCase() === q || chars(u).some(a => names(a).includes(q))))];
  const found = exact.length ? exact : [...new Set(players.filter(u => u.name.toLowerCase().includes(q) || chars(u).some(a => a.name.toLowerCase().includes(q))))];
  if (found.length === 1) return found[0];
  if (!found.length) throw new Error(`No player called "${player}" (or playing that character).`);
  throw new Error(`"${player}" could be ${found.map(u => u.name).join(" or ")}: say which player (or their character's full name).`);
}

function findToken(name) {
  const q = String(name ?? "").trim().toLowerCase();
  const sc = canvas.scene;
  if (!sc) throw new Error("No scene is open.");
  const t = sc.tokens.find(x => x.name.toLowerCase() === q) ?? sc.tokens.find(x => x.name.toLowerCase().includes(q));
  if (!t) throw new Error(`No token called "${name}" on this scene.`);
  return t;
}

/** An NPC's attacks: weapon items and natural-weapon powers (Bite, Claw...). */
function attacksOf(actor) {
  const out = actor.items.filter(i => i.type === "weapon").map(i => ({ name: i.name, weapon: i }));
  for (const p of actor.items.filter(i => i.type === "power")) { const w = powerAsWeapon(actor, p); if (w) out.push({ name: p.name, weapon: w }); }
  return out;
}

function pickAttack(actor, name) {
  const all = attacksOf(actor);
  if (!all.length) throw new Error(`${actor.name} has no weapons or natural attacks. Use roll_for_npc instead.`);
  if (!name) return all[0];
  const q = String(name).toLowerCase();
  const a = all.find(x => x.name.toLowerCase() === q) ?? all.find(x => x.name.toLowerCase().includes(q));
  if (!a) throw new Error(`${actor.name} has no attack called "${name}". Attacks: ${all.map(x => x.name).join(", ")}.`);
  return a;
}

const npcOnly = (token, what) => { if (token.actor?.hasPlayerOwner) throw new Error(`${token.name} is a player's character: ${what} is the player's to do.`); };

Object.assign(TOOLS, {
  /** Move a token to a cell, a zone, or next to another token (not through walls). */
  async move_token({ name, to }) {
    const doc = findToken(name);
    npcOnly(doc, "moving them");
    const from = cell(doc);
    const { spot, label } = destination(doc, to);
    await doc.update(spot);
    // Wait for the move to land, so the next approved step (an attack) sees the token where it ends up.
    for (let i = 0; i < 50 && (doc.x !== spot.x || doc.y !== spot.y); i++) await new Promise(r => setTimeout(r, 100));
    return { moved: doc.name, from, to: cell({ ...doc.toObject(), ...spot, parent: doc.parent }), where: label };
  },

  /** Reveal a hidden token to the players, or hide one. */
  async show_token({ name, visible = true }) {
    const doc = findToken(name);
    if (!visible && doc.actor?.hasPlayerOwner) throw new Error(`${doc.name} is a player's character: the co-GM never hides those (the Storyteller can, by hand).`);
    await doc.update({ hidden: !visible });
    return { token: doc.name, visibleToPlayers: !!visible };
  },

  /** A non-player character rolls traits (Perception + Alertness, Willpower...): rolled now, shown in chat. */
  async roll_for_npc({ name, traits = [], difficulty = 6, successes_needed = 1, reason = "", dice = 0, dice_reason = "" }) {
    const { actor } = findActor(name);
    if (actor.hasPlayerOwner) throw new Error(`${actor.name} is a player's character: use request_roll.`);
    const r0 = prepareRoll({ character: actor.name, traits, difficulty, successes_needed, reason, dice, dice_reason });
    const parts = r0.chosen.map(c => { const t = resolveTrait(actor, c.key); return { label: t.label || c.label, value: t.value ?? c.value }; });
    const penalty = actor.system.woundPenalty ?? 0;
    const pool = Math.max(0, parts.reduce((n, p) => n + p.value, 0) + penalty + r0.bonus);
    const r = await rollPool({ actor, title: reason || r0.label, subtitle: `${r0.label}${r0.bonusText ? ` · ${r0.bonusText}` : ""}${penalty ? ` · wounds ${penalty}` : ""}`, kind: "standard",
      pool, difficulty: r0.diff, needed: r0.need, flags: { cogm: true },
      parts: [...parts, ...(r0.bonus ? [{ label: dice_reason || (r0.bonus > 0 ? "bonus" : "penalty"), value: r0.bonus }] : []), ...(penalty ? [{ label: "wounds", value: penalty }] : [])] });
    return { rolled: actor.name, roll: r0.label, pool, bonusDice: r0.bonus, difficulty: r0.diff, successes: r.successes, outcome: r.outcome };
  },

  /** An NPC attacks a target with a weapon or natural attack: rolled now; the card offers defences and damage. */
  async npc_attack({ attacker, target, attack = "", called_shot = 0, cover = 0, dice = 0 }) {
    const atk = findToken(attacker);
    npcOnly(atk, "attacking");
    const tgt = findToken(target);
    const a = pickAttack(atk.actor, attack);
    const r = await rollAttack(atk.actor, a.weapon, { direct: true, targets: [tgt], form: { called: Number(called_shot) || 0, cover: Number(cover) || 0, dice: Math.min(Math.max(Math.round(Number(dice) || 0), -10), 10) } });
    if (!r) throw new Error("The attack wasn't rolled.");
    return { attacker: atk.name, target: tgt.name, attack: a.name, successes: r.successes, outcome: r.outcome,
      note: r.outcome === "success" ? "Hit: the chat card offers the target's defences and the damage roll." : "Missed." };
  },

  /** Scene lighting: darkness from 0 (bright) to 1 (pitch dark). */
  async set_lighting({ darkness }) {
    const sc = canvas.scene;
    if (!sc) throw new Error("No scene is open.");
    const v = Math.min(1, Math.max(0, Number(darkness)));
    if (!Number.isFinite(v)) throw new Error("Darkness is a number from 0 to 1.");
    await sc.update({ "environment.darknessLevel": v });
    return { scene: sc.name, darkness: v };
  },

  /** The scene's background ambience on or off. */
  /** The current scene's roll modifiers (M20 p. 387): replaced, or added to; an empty list clears them. */
  async set_roll_modifiers({ modifiers = [], replace = true }) {
    const sc = canvas.scene;
    if (!sc) throw new Error("No scene is open.");
    const clean = (Array.isArray(modifiers) ? modifiers : []).slice(0, 4).map(m => ({ id: foundry.utils.randomID(8), label: String(m.label ?? "").trim().slice(0, 60),
      kind: m.kind === "dice" ? "dice" : "diff", value: Math.max(-3, Math.min(3, Math.round(Number(m.value) || 0))), duration: "scene", who: m.who === "pcs" ? "pcs" : "all" })).filter(m => m.label && m.value);
    const list = replace ? clean : [...(sc.getFlag("mta20", "stMods") ?? []), ...clean];
    await sc.setFlag("mta20", "stMods", list);
    return { scene: sc.name, modifiers: list.map(m => `${m.label} ${m.value > 0 ? "+" : ""}${m.value} ${m.kind === "dice" ? "dice" : "difficulty"}`) };
  },

  async set_ambience({ on }) {
    const sc = canvas.scene;
    if (!sc) throw new Error("No scene is open.");
    const mix = sc.getFlag("mta20", "ambience");
    if (!mix) throw new Error("This scene has no ambience set up yet (Scene controls → ambience).");
    await sc.setFlag("mta20", "ambience", { ...mix, on: !!on });
    return { scene: sc.name, ambience: on ? "on" : "off" };
  },

  /** Start a fight on this scene with the named tokens (or every visible token); NPCs roll initiative. */
  async start_combat({ tokens = [] } = {}) {
    const sc = canvas.scene;
    if (!sc) throw new Error("No scene is open.");
    if (game.combats.find(c => c.scene?.id === sc.id && c.started)) throw new Error("A fight is already running on this scene.");
    const docs = tokens.length ? tokens.map(findToken) : sc.tokens.filter(t => !t.hidden && t.actor);
    if (!docs.length) throw new Error("No tokens to put in the fight.");
    const combat = await Combat.implementation.create({ scene: sc.id, active: true });
    await combat.createEmbeddedDocuments("Combatant", docs.map(t => ({ tokenId: t.id, sceneId: sc.id, actorId: t.actorId, hidden: t.hidden })));
    await combat.rollNPC();
    await combat.startCombat();
    const players = docs.filter(t => t.actor?.hasPlayerOwner).map(t => t.name);
    return { started: true, combatants: docs.map(t => t.name), note: players.length ? `Players roll their own initiative: ${players.join(", ")}.` : null };
  },

  /** Move the fight on to the next combatant. */
  async next_turn() {
    const c = game.combat;
    if (!c?.started) throw new Error("No fight is running.");
    await c.nextTurn();
    return { round: c.round, turn: c.combatant?.name ?? null };
  },

  /** End the fight. */
  async end_combat() {
    const c = game.combat;
    if (!c) throw new Error("No fight is running.");
    await c.delete();
    return { ended: true };
  }
});

Object.assign(CHECKS, {
  move_token: ({ name, to }) => { const doc = findToken(name); npcOnly(doc, "moving them"); const { label } = destination(doc, to); return `Move ${doc.name} from ${cell(doc)} to ${label}`; },
  show_token: ({ name, visible = true }) => `${visible ? "Reveal" : "Hide"} ${findToken(name).name}`,
  roll_for_npc: args => { const { actor } = findActor(args.name); if (actor.hasPlayerOwner) throw new Error(`${actor.name} is a player's character: use request_roll.`); const r = prepareRoll({ ...args, character: actor.name }); return `${actor.name} rolls ${r.label}${r.bonus ? ` ${r.bonus > 0 ? "+" : "−"}${Math.abs(r.bonus)} ${Math.abs(r.bonus) === 1 ? "die" : "dice"}` : ""}, difficulty ${r.diff}`; },
  npc_attack: ({ attacker, target, attack, dice = 0 }) => { const atk = findToken(attacker); npcOnly(atk, "attacking"); const tgt = findToken(target); const b = Math.round(Number(dice) || 0); return `${atk.name} attacks ${tgt.name} (${pickAttack(atk.actor, attack).name}${b ? `, ${b > 0 ? "+" : "−"}${Math.abs(b)} ${Math.abs(b) === 1 ? "die" : "dice"}` : ""})`; },
  set_lighting: ({ darkness }) => { const v = Number(darkness); if (!(v >= 0 && v <= 1)) throw new Error("Darkness is a number from 0 to 1."); return `Darkness ${Math.round(v * 100)}%`; },
  set_ambience: ({ on }) => `Ambience ${on ? "on" : "off"}`,
  set_roll_modifiers: ({ modifiers = [], replace = true }) => (Array.isArray(modifiers) && modifiers.length
    ? `${replace ? "Set" : "Add"} roll modifiers: ${modifiers.map(m => `${m.label} ${Number(m.value) > 0 ? "+" : ""}${m.value} ${m.kind === "dice" ? "dice" : "difficulty"}`).join(", ")}` : "Clear the scene's roll modifiers"),
  start_combat: ({ tokens = [] } = {}) => { if (tokens.length) tokens.forEach(findToken); return `Start combat${tokens.length ? `: ${tokens.join(", ")}` : " with every visible token"}`; },
  next_turn: () => { if (!game.combat?.started && !fightDrafted()) throw new Error("No fight is running."); return "Next turn"; },
  end_combat: () => { if (!game.combat && !fightDrafted()) throw new Error("No fight is running."); return "End the fight"; }
});
for (const k of MAP_TOOLS) TALK.add(k);
/** A fight that is itself still a waiting draft counts as running, for the steps drafted after it. */
const fightDrafted = () => draftList().some(d => d.status === "pending" && d.tool === "start_combat");
const ACTION_NAMES = { move_token: "move tokens", show_token: "reveal or hide tokens", roll_for_npc: "roll for NPCs", npc_attack: "attack with NPCs",
  set_lighting: "change the lighting", set_ambience: "change the ambience", set_roll_modifiers: "set roll modifiers for the scene", start_combat: "start fights", next_turn: "run combat turns", end_combat: "end fights" };

TOOL_DEFS.push(
  { name: "move_token", description: "Move a non-player token: to a cell (like F4, as in describe_scene), a zone's name, or \"next to <token name>\". It won't pass through walls; for a long way round, move in steps. (Level 2+.)", parameters: obj({ name: str("The token to move."), to: str("A cell like F4, a zone name, or 'next to Pip'.") }, ["name", "to"]) },
  { name: "show_token", description: "Reveal a hidden token to the players (visible true), or hide one (visible false). (Level 2+.)", parameters: obj({ name: str("Token name."), visible: bool("True to reveal, false to hide.") }, ["name", "visible"]) },
  { name: "roll_for_npc", description: "A non-player character rolls one or two traits at a difficulty, rolled and shown in chat (Perception + Alertness to notice, Willpower to resist...). (Level 2+.)", parameters: obj({ name: str("The NPC."), traits: { type: "array", items: { type: "string" }, description: "One or two traits." }, difficulty: int("Difficulty.", 2, 10), successes_needed: int("Successes needed.", 1, 20), reason: str("What the roll is for."), dice: int("Bonus (+) or penalty (−) dice for this roll, e.g. +2 for good tools or teamwork, −2 for an injured hand. Most circumstances change the difficulty instead; don't count one twice. Wound penalties are applied by the system.", -10, 10), dice_reason: str("Why, shown on the card (e.g. 'good tools').") }, ["name", "traits", "difficulty"]) },
  { name: "npc_attack", description: "A non-player character attacks a target with one of its weapons or natural attacks (Bite, Claw...), rolled with the system's attack rules; the chat card then offers the target's defences and the damage roll. Melee needs the attacker next to the target. (Level 2+.)", parameters: obj({ attacker: str("The attacking NPC's token."), target: str("The target's token."), attack: str("Weapon or natural attack name (default: its first)."), called_shot: int("Called shot: 0 none, 1 medium, 2 small, 3 precise target.", 0, 3), cover: int("Target's cover for ranged attacks: 0-3.", 0, 3), dice: int("Bonus (+) or penalty (−) attack dice (e.g. +1 for a good position). Cover and called shots are set above.", -10, 10) }, ["attacker", "target"]) },
  { name: "set_lighting", description: "Set the scene's darkness, 0 (bright) to 1 (pitch dark), to fit the mood. (Level 2+.)", parameters: obj({ darkness: { type: "number", description: "0 to 1.", minimum: 0, maximum: 1 } }, ["darkness"]) },
  { name: "set_ambience", description: "Turn the scene's background ambience on or off. (Level 2+.)", parameters: obj({ on: bool("On or off.") }, ["on"]) },
  { name: "set_roll_modifiers", description: "Set the current scene's roll modifiers: bonuses or penalties on everyone's rolls because of the place or situation (choking smoke: +1 difficulty; icy floor: +1 difficulty; crushing gravity: -1 die). Outside conditions raise the difficulty, conditions that wear the body down take dice (M20 p. 387). Darkness and weather are added by themselves. An empty list clears them. (Level 2+.)",
    parameters: obj({ modifiers: { type: "array", description: "Up to four.", items: obj({ label: str("Short name, e.g. 'Choking smoke'."), value: int("Amount: +1 to +3 difficulty, or -1 to -3 dice (positive dice for a bonus).", -3, 3), kind: { type: "string", enum: ["dice", "diff"], description: "dice: the dice pool; diff: the difficulty." }, who: { type: "string", enum: ["all", "pcs"], description: "Everyone, or only player characters." } }, ["label", "value", "kind", "who"]) },
      replace: bool("Replace the scene's modifiers (true) or add to them (false).") }, ["modifiers", "replace"]) },
  { name: "start_combat", description: "Start a fight on the current scene with the named tokens (default: every visible token). NPCs roll initiative; players roll their own. (Level 2+.)", parameters: obj({ tokens: { type: "array", items: { type: "string" }, description: "Token names (optional)." } }) },
  { name: "next_turn", description: "Advance the fight to the next combatant. (Level 2+.)", parameters: obj() },
  { name: "end_combat", description: "End the current fight. (Level 2+.)", parameters: obj() }
);

/* -------------------------------------------- */
/*  The story bible: the GM's memory            */
/* -------------------------------------------- */

/** Sections of the "Co-GM Story Bible" journal, one page each; the Storyteller can read and edit them too. */
export const BIBLE = ["Premise", "Current situation", "Threads and clues", "NPCs and agendas", "Secrets", "Session log"];
const BIBLE_HINT = {
  "Premise": "The chronicle's core: who the characters are, what they want, the tone.",
  "Current situation": "Where things stand right now: the scene, the immediate goal, the danger.",
  "Threads and clues": "Open mysteries, leads the players have found, and where each one goes.",
  "NPCs and agendas": "Who's who, what each wants, how they'll act.",
  "Secrets": "What the players don't know yet. Never revealed by accident.",
  "Session log": "What happened, newest last."
};
export const bibleJournal = () => game.journal.find(j => j.getFlag("mta20", "storyBible"));

async function ensureBible() {
  let j = bibleJournal();
  if (j) return j;
  j = await JournalEntry.create({
    name: "Co-GM Story Bible", ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE }, flags: { mta20: { storyBible: true } },
    pages: BIBLE.map((name, i) => ({ name, type: "text", sort: (i + 1) * 100000, text: { content: `<p><em>${BIBLE_HINT[name]}</em></p>` } }))
  });
  return j;
}

/** The bible as text for the AI, shortest first: the log keeps only its newest entries. */
export function bibleText(max = 8000) {
  const j = bibleJournal();
  if (!j) return "";
  const parts = [];
  for (const name of BIBLE) {
    const p = j.pages.find(x => x.name === name);
    if (!p) continue;
    let html = String(p.text?.content ?? "").replace(/<p><em>[^<]*<\/em><\/p>/, "");
    if (name === "Session log") { const entries = html.split(/(?=<p>)/); html = entries.slice(-25).join(""); }
    const t = strip(html);
    if (t) parts.push(`## ${name}\n${t}`);
  }
  const text = parts.join("\n\n");
  return text.length > max ? text.slice(0, max) + "\n(…cut)" : text;
}

Object.assign(TOOLS, {
  /** Read the story bible. */
  async read_story_notes() { return { notes: bibleText(30000) || "(The story bible is empty. Fill it with update_story_notes.)", sections: BIBLE }; },

  /** Write in the story bible: add to a section, or replace it. The session log gets a timestamp. */
  async update_story_notes({ section, text, mode = "append" }) {
    const name = BIBLE.find(n => n.toLowerCase() === String(section ?? "").toLowerCase()) ?? BIBLE.find(n => n.toLowerCase().startsWith(String(section ?? "").toLowerCase().slice(0, 5)));
    if (!name) throw new Error(`Sections: ${BIBLE.join(", ")}.`);
    const body = String(text ?? "").trim();
    if (!body) throw new Error("Nothing to write.");
    const j = await ensureBible();
    const page = j.pages.find(x => x.name === name);
    const html = body.split(/\n{2,}/).map(p => `<p>${name === "Session log" ? `<b>${new Date().toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</b> ` : ""}${esc(p).replace(/\n/g, "<br>")}</p>`).join("");
    const old = String(page.text?.content ?? "").replace(/<p><em>[^<]*<\/em><\/p>/, "");
    await page.update({ "text.content": mode === "replace" && name !== "Session log" ? html : old + html });
    return { updated: name, mode: mode === "replace" && name !== "Session log" ? "replace" : "append" };
  },

  /** A private message to one player: what only their character perceives or knows. */
  async whisper_player({ player, text }) {
    const user = whisperTarget(player);
    const body = String(text ?? "").trim();
    if (!body) throw new Error("Nothing to say.");
    await ChatMessage.implementation.create({
      speaker: { alias: "Storyteller" }, whisper: [user.id, ...ChatMessage.implementation.getWhisperRecipients("GM").map(u => u.id)],
      content: `<div class="mta-card mta-prose">${body.split(/\n{2,}/).map(p => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("")}</div>`,
      flags: { mta20: { kind: "prose", cogm: true } }
    });
    return { whispered: user.name };
  },

  /** Roll damage for an NPC's latest attack, if it hit and its damage hasn't been rolled yet. */
  async roll_damage({ attacker }) {
    const tok = findToken(attacker);
    // The attacker's latest attack card (by token, or by actor for linked tokens).
    const m = [...game.messages.contents].reverse().slice(0, 60)
      .find(x => x.getFlag("mta20", "kind") === "attack" && (x.speaker?.token === tok.id || (!x.speaker?.token && x.speaker?.actor === tok.actorId)));
    if (!m) throw new Error(`${tok.name} hasn't attacked recently.`);
    if (m.getFlag("mta20", "damageRolled") || game.messages.some(x => x.getFlag("mta20", "damage") && x.getFlag("mta20", "exchange") === m.id)) throw new Error(`The damage for ${tok.name}'s latest hit has already been rolled.`);
    const tpl = document.createElement("template");
    tpl.innerHTML = m.content;
    const b = tpl.content.querySelector('[data-mta-action="damage"]');
    if (!b) throw new Error(`${tok.name}'s latest attack missed: there's no damage to roll.`);
    const d = b.dataset;
    const actor = await fromUuid(d.actor);
    const r = await rollDamage({ actor, pool: Number(d.pool) || 0, type: d.type, label: d.label, targets: d.targets ? d.targets.split(",") : [], auto: Number(d.auto) || 0, breakdown: d.breakdown ?? "", exchange: d.exchange ?? "", direct: true });
    await m.setFlag("mta20", "damageRolled", true);
    return { rolled: `${d.pool} dice of ${d.type} damage`, successes: r?.successes ?? null, note: "The damage card lets the target soak and apply it." };
  },

  /** Move the game to another existing scene (everyone's view follows). */
  async change_scene({ name }) {
    const q = String(name ?? "").toLowerCase();
    const sc = game.scenes.find(x => x.name.toLowerCase() === q) ?? game.scenes.find(x => x.name.toLowerCase().includes(q));
    if (!sc) throw new Error(`No scene called "${name}". Scenes: ${game.scenes.contents.slice(0, 30).map(x => x.name).join("; ")}.`);
    await sc.activate();
    return { scene: sc.name };
  }
});

Object.assign(CHECKS, {
  whisper_player: ({ player, text }) => { if (!String(text ?? "").trim()) throw new Error("Nothing to say."); return `Whisper to ${player}`; },
  roll_damage: ({ attacker }) => `Roll ${findToken(attacker).name}'s damage`,
  change_scene: ({ name }) => { const q = String(name ?? "").toLowerCase(); const sc = game.scenes.find(x => x.name.toLowerCase().includes(q)); if (!sc) throw new Error(`No scene called "${name}".`); return `Go to the scene "${sc.name}"`; }
});
for (const k of ["whisper_player", "roll_damage", "change_scene"]) TALK.add(k);
Object.assign(ACTION_NAMES, { roll_damage: "roll damage for NPCs", change_scene: "change the scene" });

TOOL_DEFS.push(
  { name: "read_story_notes", description: "Read the story bible: premise, current situation, threads and clues, NPCs and agendas, secrets, session log.", parameters: obj() },
  { name: "update_story_notes", description: "Write in the story bible (the GM's memory between turns and sessions). Append to a section, or replace it. Log important events in 'Session log' briefly; keep 'Current situation' up to date (replace).", parameters: obj({ section: str("Premise, Current situation, Threads and clues, NPCs and agendas, Secrets, or Session log."), text: str("What to write."), mode: { type: "string", enum: ["append", "replace"], description: "append (default) or replace." } }, ["section", "text"]) },
  { name: "whisper_player", description: "A private message to one player: what only their character notices, knows or feels. (A draft while Drafts first is on.)", parameters: obj({ player: str("The player's name or their character's name."), text: str("The message.") }, ["player", "text"]) },
  { name: "roll_damage", description: "Roll damage for a non-player character's latest hit (after the target had its chance to defend). (Level 2+.)", parameters: obj({ attacker: str("The NPC whose hit it is.") }, ["attacker"]) },
  { name: "change_scene", description: "Move the game to another existing scene; everyone's view follows. (Level 3.)", parameters: obj({ name: str("The scene's name.") }, ["name"]) }
);

/* -------------------------------------------- */
/*  A whole adventure (level 3)                 */
/* -------------------------------------------- */

let adventureJob = null;
/** The major factions: the nine Traditions, the five Conventions, the Nephandi and the Marauders. */
const FAMOUS = /^(Akashayana|Akashic|Celestial Chorus|Cult of Ecstasy|Dreamspeakers|Euthanatos|Order of Hermes|Society of Ether|Verbena|Virtual Adepts|Iteration X|New World Order|Progenitors|Syndicate|Void Engineers|Nephandi|Marauders)$/i;
/** How often the suggested faction is a major one; the rest of the time it is a lesser-known group (all of them together). */
const MAJOR_SHARE = 0.55;

/**
 * A faction to suggest for an adventure: a major faction most of the time, otherwise a lesser-known group (a sect or Craft
 * from the compendium, or a splinter group, secret society or offshoot from a Book Guide passage), all lesser groups
 * together only slightly less likely than the major ones. Recent picks are skipped.
 */
export async function pickGroupSeed() {
  const used = game.settings.get("mta20", "cogmSeedsUsed") ?? [];
  const pool = [];
  const pack = game.packs.get("mta-compendium.m20-spheres");
  if (pack) {
    const idx = await pack.getIndex({ fields: ["type", "system.description"] });
    for (const e of idx) if (e.type === "sect" || e.type === "affiliation") pool.push({ key: `item:${e.type}:${e.name}`, major: e.type === "affiliation" && FAMOUS.test(e.name),
      text: `the ${e.name} (${e.type === "sect" ? "a sect" : FAMOUS.test(e.name) ? "a major faction" : "a Craft or lesser faction"}; see the compendium entry). ${String(e.system?.description ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 500)}` });
  }
  try {
    const { journalPassages } = await import("./rule-lookup.mjs");
    const hits = await journalPassages("splinter sect offshoot secret society cabal cult heretics extremists faction order brotherhood hidden group", 40);
    for (const h of hits.filter(h => /guide/i.test(h.journal) || /book/i.test(h.journal))) pool.push({ key: `guide:${h.uuid}`,
      text: `the group described in this passage (${h.journal} › ${h.page}): ${String(h.text).slice(0, 700)}` });
  } catch { /* no journals */ }
  const fresh = pool.filter(p => !used.includes(p.key));
  const from = fresh.length ? fresh : pool;
  const major = from.filter(p => p.major), minor = from.filter(p => !p.major);
  const side = (Math.random() < MAJOR_SHARE && major.length) || !minor.length ? major : minor;
  const pick = side[Math.floor(Math.random() * side.length)];
  if (!pick) return null;
  await game.settings.set("mta20", "cogmSeedsUsed", [...used, pick.key].slice(-30));
  return pick.text;
}

/** True while create_adventure is writing and building. */
export const adventureRunning = () => !!adventureJob;

/** Is there anything to play yet? No story journals and no maps means the Game master should create an adventure. */
export function worldIsEmpty() {
  const own = j => j.getFlag("mta20", "storyBible") || j.getFlag("mta20", "improvLog");
  const stories = game.journal.filter(j => !own(j) && j.pages.size > 0);
  const maps = game.scenes.filter(s => s.background?.src || s.levels?.contents?.some?.(l => l.background?.src));
  return !stories.length && !maps.length;
}

/** The player characters, for an adventure built around them. */
function partyLine() {
  return game.actors.filter(a => a.hasPlayerOwner && ["mage", "mortal", "sorcerer"].includes(a.type))
    .map(a => `${a.name}${[a.system.identity?.concept, a.system.identity?.affiliation].filter(Boolean).length ? ` (${[a.system.identity?.concept, a.system.identity?.affiliation].filter(Boolean).join(", ")})` : ""}`).join("; ");
}

Object.assign(TOOLS, {
  /**
   * Write a story with the Journal Generator, then Build everything (NPCs, items, maps with the NPCs on them).
   * Runs in the background (10–20 minutes) and announces itself when ready (hook mta20CogmAdventure).
   */
  async create_adventure({ idea = "", tone = "", follow = "" } = {}) {
    if (adventureJob) throw new Error("An adventure is already being created; wait for it to finish.");
    // Follow adventure seed: a played adventure, by name; its outcome, threads and returning NPCs carry on.
    const { playedAdventures } = await import("./adventures.mjs");
    const followed = String(follow ?? "").trim() ? playedAdventures().find(f => f.name.toLowerCase() === String(follow).trim().toLowerCase()) : null;
    if (String(follow ?? "").trim() && !followed) throw new Error(`"${follow}" isn't a played adventure. Played: ${playedAdventures().map(f => f.name).join(", ") || "none yet (close one from its folder's right-click menu)"}.`);
    const party = partyLine();
    // With no idea from the Storyteller, build it around a lesser-known group from the books.
    const seed = String(idea ?? "").trim() || followed ? null : await pickGroupSeed().catch(() => null);
    const description = [
      String(idea ?? "").trim() || (followed ? `What comes next after "${followed.name}": a new threat or mystery grown from its open threads and ripples.` : "Invent a fresh Mage: The Ascension adventure: an opening situation, a mystery or threat, and the places it leads to."),
      seed ? `A suggested faction to feature (bring in others too if they fit the story better): ${seed}` : "",
      tone ? `Tone: ${tone}.` : "",
      party ? `The player characters: ${party}. Give each of them a reason to be involved.` : "",
      "Include two to four named NPCs, one to three notable items, and one to three places that need battle maps."
    ].filter(Boolean).join("\n");
    const started = Date.now();
    adventureJob = (async () => {
      const { writeJournal } = await import("./journal-generator.mjs");
      const { JournalBuilder } = await import("./journal-build.mjs");
      ui.notifications.info("Co-GM: writing a new adventure. Building its NPCs, items and maps follows; it takes a while.");
      const journal = await writeJournal({ kind: "story", description, follow: followed?.id ?? null });
      const builder = new JournalBuilder({ journal });
      await builder.render(true);
      const r = await builder.buildAll({ confirm: false });
      return { journal, r };
    })();
    adventureJob
      .then(({ journal, r }) => Hooks.callAll("mta20CogmAdventure", { ok: true, journal: journal.name, uuid: journal.uuid, maps: r?.maps ?? [], npcs: r?.npcs ?? 0, items: r?.items ?? 0,
        failed: r?.failed ?? [], minutes: Math.round((Date.now() - started) / 60000) }))
      .catch(err => { console.error("mta20 | create adventure", err); Hooks.callAll("mta20CogmAdventure", { ok: false, error: err.message }); })
      .finally(() => { adventureJob = null; });
    return { started: true, building: description,
      note: "Writing the story, then building its NPCs, items and maps (the builder window shows the progress). It takes about 10 to 20 minutes and roughly $0.50 to $2. A [Table update] arrives when it's ready: until then, tell the Storyteller and wait." };
  }
});
Object.assign(CHECKS, {
  create_adventure: ({ idea = "", follow = "" } = {}) => {
    if (adventureJob) throw new Error("An adventure is already being created.");
    const t = String(idea ?? "").trim(), f = String(follow ?? "").trim();
    return `Create an adventure${f ? ` following "${f}"` : ""}${t ? `: ${t.length > 90 ? t.slice(0, 89) + "…" : t}` : f ? "" : " around the player characters"} (about 10–20 minutes, roughly $0.50–$2)`;
  }
});
TALK.add("create_adventure");
Object.assign(TOOLS, {
  /** The chronicle: what the adventures have done to the world. */
  async read_chronicle() { const { chronicle, chronicleText } = await import("./chronicle.mjs"); return { chronicle: chronicleText(chronicle(), { max: 20000 }) || "(The chronicle is empty: no adventure has been closed yet.)" }; }
});
TOOL_DEFS.push({ name: "read_chronicle", description: "Read the chronicle: what earlier adventures did to the world (factions, schemes in motion, consequences waiting to land, the recurring cast and their fates, places, the adventures played). Use it to keep a story consistent with what came before.", parameters: obj() });
Object.assign(ACTION_NAMES, { create_adventure: "create adventures" });
TOOL_DEFS.push({ name: "create_adventure", description: "Create a whole new adventure: writes the story (journal entry), then builds its NPCs (with portraits), items and battle maps, with the NPCs placed on them. Takes 10 to 20 minutes in the background; a [Table update] says when it's ready. Use it when the world has no adventure yet, or when the Storyteller asks. (Level 3.)",
  parameters: obj({ idea: str("The Storyteller's idea, if any; otherwise leave empty and one is invented around the player characters."), tone: str("Optional tone, e.g. 'creeping horror', 'heist', 'investigation'."),
    follow: str("Follow adventure seed: the exact name of a played adventure this one continues (its outcome, open threads and returning NPCs carry on). Only when the Storyteller asks for a follow-up; empty for a new seed.") }) });
