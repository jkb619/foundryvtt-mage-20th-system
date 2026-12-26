/**
 * The co-GM reads the table: who is here, the scene and the map, a character's sheet, chat, the fight, and what has
 * happened since it last looked (the table's events, collected by the bridge's hooks).
 */
import { MTA } from "../../config.mjs";
import { isVictorian, VICTORIAN_BRIEF, sceneTerritory, TERRITORIES } from "../../era.mjs";
import { zonesOf, tokenZone } from "../../zones/zones.mjs";
import { strip, cut, findActor, cell } from "./common.mjs";

const events = [];
let eventId = 0;
const waiters = new Set();

/* -------------------------------------------- */
/*  What happens at the table                   */
/* -------------------------------------------- */

export function pushEvent(e) {
  events.push({ id: ++eventId, time: new Date().toISOString(), ...e });
  if (events.length > 300) events.splice(0, events.length - 300);
  for (const w of waiters) w();
}

export const EVENT_HOOKS = {
  createChatMessage: m => ({ type: "chat", ...chatSummary(m) }),
  createCombat: c => ({ type: "combat", text: `Combat started in ${c.scene?.name ?? "a scene"}.` }),
  deleteCombat: () => ({ type: "combat", text: "Combat ended." }),
  updateCombat: (c, ch) => ("turn" in ch || "round" in ch) && c.combatant ? ({ type: "combat", text: `Round ${c.round}: ${c.combatant.name}'s turn.` }) : null,
  updateToken: (t, ch) => ("x" in ch || "y" in ch) ? ({ type: "move", text: `${t.name} moved${tokenZone(t)?.name ? ` (now in ${tokenZone(t).name})` : ""}.`, token: t.name }) : null,
  canvasReady: c => ({ type: "scene", text: `The view changed to the scene "${c.scene?.name}".` }),
  userConnected: (u, on) => ({ type: "user", text: `${u.name} ${on ? "joined" : "left"}.` })
};

export function chatSummary(m) {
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

function healthText(s) {
  const h = s?.health;
  if (!h) return null;
  const dmg = (h.bashing ?? 0) + (h.lethal ?? 0) + (h.aggravated ?? 0);
  const levels = (MTA.en ?? MTA).healthLevels;   // English for the AI
  const lvl = levels[Math.min(dmg, levels.length) - 1];
  return { damage: { bashing: h.bashing ?? 0, lethal: h.lethal ?? 0, aggravated: h.aggravated ?? 0 }, level: dmg ? (lvl?.label ?? "Incapacitated or worse") : "Unhurt",
    dicePenalty: s.woundPenalty ?? 0 };
}

export const tools = {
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
      ...(isVictorian() ? { territory: sceneTerritory(sc) ? { name: TERRITORIES[sceneTerritory(sc)].labelEn, rules: TERRITORIES[sceneTerritory(sc)].hintEn } : "not set (treat as the Heartland of Empire)" } : {}),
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
        player: !!t.actor?.hasPlayerOwner, health: healthText(t.actor?.system)?.level ?? null, statuses: [...(t.actor?.statuses ?? [])],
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
    const EN = MTA.en ?? MTA;   // English labels for the AI
    const dots = o => Object.fromEntries(Object.entries(o ?? {}).filter(([, v]) => (v?.value ?? 0) > 0).map(([k, v]) => [EN.attributeLabels[k] ?? EN.abilityLabels[k] ?? ((a.system.technocratic && EN.sphereTechLabels?.[k]) || EN.sphereLabels?.[k]) ?? k, v.spec ? `${v.value} (${v.spec})` : v.value]));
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
        player: !!t.actor?.hasPlayerOwner, health: healthText(t.actor?.system)?.level ?? null, statuses: [...(t.actor?.statuses ?? [])],
        zone: t.token ? tokenZone(t.token)?.name ?? null : null, current: t.id === c.combatant?.id }))
    };
  },
};
