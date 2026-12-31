/**
 * Hands on the map (level 2 and up): moving and revealing tokens, light, ambience, the scene's roll modifiers, the
 * fight's turns, and (level 3) changing the scene.
 */
import { zonesOf, zoneSpot } from "../../zones/zones.mjs";
import { findToken, cell, parseCell, npcOnly, draftList } from "./common.mjs";
import { t } from "../../i18n.mjs";
import { validApplies, appliesLabel, castAsDiff } from "../../dice/bonuses.mjs";

/* -------------------------------------------- */
/*  Hands on the map (level 2 and up)           */
/* -------------------------------------------- */

/** Where a token would go: a cell ("F4"), a zone's name, or "next to <name>"; checked against the scene and walls. */
export function destination(doc, to) {
  const sc = doc.parent;
  const g = sc.grid.size, { sceneX, sceneY, sceneWidth, sceneHeight } = sc.dimensions;
  const text = String(to ?? "").trim();
  if (!text) throw new Error("Say where to: a cell like F4, a zone's name, or \"next to <name>\".");
  let spot = null, label = text, shown = text;   // label: for the AI (English); shown: for the Storyteller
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
    shown = t("MTA20.CoGM.Title.NextTo", { name: other.name });
  }
  if (!spot) {
    const zone = zonesOf(sc).find(z => z.name.toLowerCase() === text.toLowerCase()) ?? zonesOf(sc).find(z => z.name.toLowerCase().includes(text.toLowerCase()));
    if (!zone) throw new Error(`"${text}" isn't a cell (like F4), a zone or "next to <name>".`);
    spot = zoneSpot(zone, doc);
    label = shown = zone.name;
  }
  if (blocked(doc, spot)) throw new Error(`A wall blocks the straight path from ${cell(doc)} to ${label}. Move in steps: give a cell on the way first.`);
  return { spot, label, shown };
}

/** Does a wall block the straight line from the token's centre to its centre at `spot`? */
export function blocked(doc, spot) {
  const g = doc.parent.grid.size;
  const a = { x: doc.x + doc.width * g / 2, y: doc.y + doc.height * g / 2 }, b = { x: spot.x + doc.width * g / 2, y: spot.y + doc.height * g / 2 };
  try { return !!CONFIG.Canvas.polygonBackends.move.testCollision(a, b, { type: "move", mode: "any" }); } catch { return false; }
}

export const tools = {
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

  /** An environmental hazard on the named tokens, by the book (fire, electrocution, a fall, ramming, an explosion,
   *  suffocation: M20 pp. 437-441, charts pp. 454-455), rolled and applied as the Storyteller's Hazard window does. */
  async apply_hazard({ kind, targets = [], ...opts }) {
    const toks = (Array.isArray(targets) ? targets : []).map(findToken);
    if (!toks.length) throw new Error("Name the tokens the hazard hits.");
    const { applyHazard } = await import("../../dice/combat-extras.mjs");
    const r = await applyHazard({ kind, ...opts }, toks.map(t => t.actor), { direct: true });
    if (!r) throw new Error(`"${kind}" isn't a hazard: fire, shock, fall, ram, explosive, suffocation, privation, weather or toxin.`);
    return { hazard: kind, ref: r.plan.ref, result: r.out.map(o => `${o.name}: ${o.playerSoaks ? `${o.levels} ${r.plan.type} level(s); the player soaks from the card` : o.playerRolls ? `rolls Stamina from the card (fail: ${o.levels} ${r.plan.type} level(s))` : `${o.levels} ${r.plan.type} level(s) before soak`}${o.botch ? " (botched the Stamina roll: a major burn)" : ""}`) };
  },

  /** Reveal a hidden token to the players, or hide one. */
  async show_token({ name, visible = true }) {
    const doc = findToken(name);
    if (!visible && doc.actor?.hasPlayerOwner) throw new Error(`${doc.name} is a player's character: the co-GM never hides those (the Storyteller can, by hand).`);
    await doc.update({ hidden: !visible });
    return { token: doc.name, visibleToPlayers: !!visible };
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

  /** The current scene's roll modifiers (M20 p. 386): replaced, or added to; an empty list clears them. */
  async set_roll_modifiers({ modifiers = [], replace = true }) {
    const sc = canvas.scene;
    if (!sc) throw new Error("No scene is open.");
    const clean = (Array.isArray(modifiers) ? modifiers : []).slice(0, 4).map(m => castAsDiff({ ...m, applies: validApplies(m.applies) ?? "all" })).map(m => ({ id: foundry.utils.randomID(8), label: String(m.label ?? "").trim().slice(0, 60),
      kind: m.kind === "dice" ? "dice" : "diff", value: Math.max(-3, Math.min(3, Math.round(Number(m.value) || 0))), duration: "scene", who: m.who === "pcs" ? "pcs" : "all", applies: validApplies(m.applies) ?? "all" })).filter(m => m.label && m.value);
    const list = replace ? clean : [...(sc.getFlag("mta20", "stMods") ?? []), ...clean];
    await sc.setFlag("mta20", "stMods", list);
    return { scene: sc.name, modifiers: list.map(m => `${m.label} ${m.value > 0 ? "+" : ""}${m.value} ${m.kind === "dice" ? "dice" : "difficulty"}${(m.applies ?? "all") !== "all" ? ` (${m.applies} only)` : ""}`) };
  },

  /** The scene's background ambience on or off. */
  async set_ambience({ on }) {
    const sc = canvas.scene;
    if (!sc) throw new Error("No scene is open.");
    const mix = sc.getFlag("mta20", "ambience");
    if (!mix) throw new Error("This scene has no ambience set up yet (Scene controls → ambience).");
    await sc.setFlag("mta20", "ambience", { ...mix, on: !!on });
    return { scene: sc.name, ambience: on ? "on" : "off" };
  },

  /** Start a fight on this scene with the named tokens (or every visible token); NPCs roll initiative. */
  async start_combat({ tokens = [], ambush = [] } = {}) {
    const sc = canvas.scene;
    if (!sc) throw new Error("No scene is open.");
    if (game.combats.find(c => c.scene?.id === sc.id && c.started)) throw new Error("A fight is already running on this scene.");
    const docs = tokens.length ? tokens.map(findToken) : sc.tokens.filter(t => !t.hidden && t.actor);
    if (!docs.length) throw new Error("No tokens to put in the fight.");
    const combat = await Combat.implementation.create({ scene: sc.id, active: true });
    await combat.createEmbeddedDocuments("Combatant", docs.map(t => ({ tokenId: t.id, sceneId: sc.id, actorId: t.actorId, hidden: t.hidden })));
    // An NPC opening from hiding rolls initiative with another pair (Dexterity + Stealth): kept on its combatant.
    for (const a of Array.isArray(ambush) ? ambush : []) {
      const doc = findToken(a.token), c = combat.combatants.find(x => x.tokenId === doc.id);
      const pool = ambushPool(doc.actor, a);
      if (c && pool && !doc.actor?.hasPlayerOwner) await c.setFlag("mta20", "initPool", pool);
    }
    await combat.rollNPC();
    // The round starts once everyone has initiative: with players still to roll, it waits for them (and then starts by
    // itself), so no NPC acts before the order is known.
    const waiting = combat.combatants.filter(c => c.initiative == null).map(c => c.name);
    if (!waiting.length) { await combat.startCombat(); return { started: true, combatants: docs.map(t => t.name) }; }
    await combat.setFlag("mta20", "autoStart", true);
    return { started: false, combatants: docs.map(t => t.name), waiting,
      note: `The fight starts by itself once these roll initiative: ${waiting.join(", ")}. Don't act for anyone until then; you'll get a table update.` };
  },

  /** Move the fight on to the next combatant: only if it's still the turn of the one named (a draft approved late, or a
   *  player who already ended their own turn, must not skip the next one). */
  async next_turn({ current = "" } = {}) {
    const c = game.combat;
    if (!c?.started) throw new Error("No fight is running.");
    const now = c.combatant?.name ?? "";
    if (current && now && now.toLowerCase() !== String(current).toLowerCase()) return { moved: false, round: c.round, turn: now, note: `It's already ${now}'s turn: nothing to advance.` };
    await c.nextTurn();
    return { round: c.round, turn: c.combatant?.name ?? null };
  },

  /** End the fight. */
  async end_combat() {
    const c = game.combat;
    if (!c) throw new Error("No fight is running.");
    await c.delete();
    return { ended: true };
  },

  /** Move the game to another existing scene (everyone's view follows). */
  /** The story's date and time: a new chronicle (or one whose start is later than that date) starts on it, the clock counting
   *  from there; a running one moves forward to it. */
  async set_story_time({ date, time = "12:00" }) {
    const C = await import("../clock.mjs");
    const d = String(date ?? "").trim(), tm = /^\d{1,2}:\d{2}$/.test(String(time).trim()) ? String(time).trim().padStart(5, "0") : "12:00";
    if (!/^\d{3,4}-\d{2}-\d{2}$/.test(d)) throw new Error("The date is YYYY-MM-DD.");
    const [h, m] = tm.split(":").map(Number);
    // A new clock, or a date before the chronicle's start (the opening scene): the chronicle starts on that date.
    if ((game.time?.worldTime ?? 0) <= 0 || C.timeOf(`${d.padStart(10, "0")}T${tm}`) < 0) {
      await game.settings.set("mta20", "chronicleStart", `${d.padStart(10, "0")}T00:00`);
      await game.time.set(Math.max(60, h * 3600 + m * 60));
    } else await C.setDate(`${d.padStart(10, "0")}T${tm}`);
    return { date: d, time: tm, now: C.isoAt() };
  },

  async change_scene({ name }) {
    const q = String(name ?? "").toLowerCase();
    const sc = game.scenes.find(x => x.name.toLowerCase() === q) ?? game.scenes.find(x => x.name.toLowerCase().includes(q));
    if (!sc) throw new Error(`No scene called "${name}". Scenes: ${game.scenes.contents.slice(0, 30).map(x => x.name).join("; ")}.`);
    await sc.activate();
    return { scene: sc.name };
  },
};

/** An ambush entry's initiative pair as trait keys (an Attribute, plus an Ability or Attribute, or the actor's own
 *  Secondary Ability by name), or null when it names something the actor doesn't have. */
function ambushPool(actor, { attribute = "", ability = "" } = {}) {
  const key = v => String(v ?? "").trim().toLowerCase().replace(/[^a-z]/g, "");
  const find = (labels, v) => Object.keys(labels).find(x => key(x) === v || key(labels[x]) === v);   // (keys can be camelCase)
  const attrs = CONFIG.MTA.attributeLabels, abil = CONFIG.MTA.abilityLabels;
  const fa = find(attrs, key(attribute)), first = fa ? `attribute.${fa}` : null;
  const k = key(ability), sa = k && find(attrs, k), sb = k && !sa && find(abil, k), own = k && actor?.items.find(i => i.type === "ability" && key(i.name) === k);
  const second = !k ? "" : sa ? `attribute.${sa}` : sb ? `ability.${sb}` : own ? `item.${own.id}` : null;
  return first && second !== null ? { first, second } : null;
}

/** What each map tool would do, checked, for its draft. */
export const checks = {
  move_token: ({ name, to }) => { const doc = findToken(name); npcOnly(doc, "moving them"); const { shown } = destination(doc, to); return t("MTA20.CoGM.Title.Move", { name: doc.name, from: cell(doc), to: shown }); },
  show_token: ({ name, visible = true }) => t(visible ? "MTA20.CoGM.Title.Reveal" : "MTA20.CoGM.Title.Hide", { name: findToken(name).name }),
  set_lighting: ({ darkness }) => { const v = Number(darkness); if (!(v >= 0 && v <= 1)) throw new Error("Darkness is a number from 0 to 1."); return t("MTA20.CoGM.Title.Darkness", { n: Math.round(v * 100) }); },
  set_ambience: ({ on }) => t(on ? "MTA20.CoGM.Title.AmbienceOn" : "MTA20.CoGM.Title.AmbienceOff"),
  set_roll_modifiers: ({ modifiers = [], replace = true }) => {
    for (const m of Array.isArray(modifiers) ? modifiers : []) if (validApplies(m.applies) == null) throw new Error(`"${m.applies}" isn't a kind of roll: use all, initiative, attack, attack.melee, attack.ranged, damage, dodge, block, parry, countermagick, soak, cast, resist.status, resist.mind or trait:<name> (trait:perception).`);
    return (Array.isArray(modifiers) && modifiers.length
    ? t(replace ? "MTA20.CoGM.Title.SetMods" : "MTA20.CoGM.Title.AddMods", { list: modifiers.map(x => castAsDiff({ ...x, applies: validApplies(x.applies) })).map(m => t(m.kind === "dice" ? "MTA20.CoGM.Title.ModDice" : "MTA20.CoGM.Title.ModDiff", { label: (validApplies(m.applies) ?? "all") !== "all" ? `${m.label} (${appliesLabel(validApplies(m.applies))})` : m.label, value: `${Number(m.value) > 0 ? "+" : ""}${m.value}` })).join(", ") }) : t("MTA20.CoGM.Title.ClearMods")); },
  apply_hazard: ({ kind, targets = [], ...opts }) => {
    for (const n of Array.isArray(targets) ? targets : []) findToken(n);
    if (!(Array.isArray(targets) && targets.length)) throw new Error("Name the tokens the hazard hits.");
    if (!["fire", "shock", "fall", "ram", "explosive", "suffocation", "privation", "weather", "toxin"].includes(kind)) throw new Error(`"${kind}" isn't a hazard: fire, shock, fall, ram, explosive, suffocation, privation, weather or toxin.`);
    return t("MTA20.CoGM.Title.Hazard", { kind: t(`MTA20.Combat.Hazard.Kind.${kind}`), list: targets.join(", ") });
  },
  start_combat: ({ tokens = [], ambush = [] } = {}) => { if (tokens.length) tokens.forEach(findToken);
    for (const a of Array.isArray(ambush) ? ambush : []) { const doc = findToken(a.token); if (doc.actor?.hasPlayerOwner) throw new Error(`${doc.name} is a player's character: players pick their own initiative.`); if (!ambushPool(doc.actor, a)) throw new Error(`"${a.attribute} + ${a.ability}" isn't a pair of ${doc.name}'s traits.`); } return tokens.length ? t("MTA20.CoGM.Title.StartCombat", { list: tokens.join(", ") }) : t("MTA20.CoGM.Title.StartCombatAll"); },
  next_turn: () => { if (!game.combat?.started && !fightDrafted()) throw new Error("No fight is running."); return t("MTA20.CoGM.Title.NextTurn"); },
  end_combat: () => { if (!game.combat && !fightDrafted()) throw new Error("No fight is running."); return t("MTA20.CoGM.Title.EndFight"); },
  set_story_time: ({ date, time }) => { if (!/^\d{3,4}-\d{2}-\d{2}$/.test(String(date ?? "").trim())) throw new Error("The date is YYYY-MM-DD."); return t("MTA20.CoGM.Title.SetStoryTime", { date, time: time ?? "" }); },
  change_scene: ({ name }) => { const q = String(name ?? "").toLowerCase(); const sc = game.scenes.find(x => x.name.toLowerCase().includes(q)); if (!sc) throw new Error(`No scene called "${name}".`); return t("MTA20.CoGM.Title.ChangeScene", { name: sc.name }); },
};
/** A fight that is itself still a waiting draft counts as running, for the steps drafted after it. */
const fightDrafted = () => draftList().some(d => d.status === "pending" && d.tool === "start_combat");
