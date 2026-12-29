/**
 * The combat director: at level 3 (Game master), Drafts first off, the system runs the fight and the AI only decides and
 * narrates. The rules procedure is the system's alone:
 *  - turns, initiative, every roll, damage, soak and statuses go through the system's own rules and cards;
 *  - an NPC's turn is one structured question to the AI (hold a defence? which action, target, weapon or item?), checked
 *    against what the NPC can really do, then carried out with the co-GM's NPC tools (a sensible default when the answer
 *    is missing or impossible);
 *  - when a player's attack or Effect comes at an NPC: a defence it holds is rolled; aborting to dodge is a yes/no
 *    question; the hit is soaked and applied when the player has rolled its damage; a status is resisted;
 *  - each turn is narrated from that turn's cards only, and a checker sends back narration that invents a dodge, a miss,
 *    a death or an element the cards don't show (after one retry, the cards' own words are used instead).
 * Players roll everything on their side themselves (attacks, spells, defences, soaks, resistances) and end their own turns.
 * Outside a fight, and at levels 1-2 or with Drafts first on, the co-GM works as before.
 */
import { generateStructured, aiReady } from "../ai/providers.mjs";
import { tierAllows } from "../tiers.mjs";
import * as Turn from "../dice/turn.mjs";
import { withHouseStyle } from "../advanced.mjs";

/** Waits, in milliseconds (the tests shorten them). */
export const DIRECTOR = { settle: 1500, waitDefence: 15000, waitSoak: 40000, waitResist: 30000 };

const S = (k, d) => { try { return game.settings.get("mta20", k); } catch { return d; } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const plain = html => String(html ?? "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
let bridge = null;
const B = async () => (bridge ??= await import("./cogm-bridge.mjs"));

/** Is the director running fights on this computer (the active Storyteller's, level 3, Drafts off, AI ready)? */
export function directorOn() {
  if (!game.user?.isGM || (game.users.activeGM && !game.users.activeGM.isSelf)) return false;
  if (!S("cogmDirector", true) || !tierAllows("cogm") || S("cogmDrafts", true) || !aiReady()) return false;
  return Math.min(3, Math.max(1, Number(S("cogmLevel", 1)) || 1)) >= 3;
}
/** A fight the director is running right now: the co-GM's own listening stays out of it. */
export const directing = () => directorOn() && !!game.combat?.started;

const isPC = a => !!a?.hasPlayerOwner;
const outOf = a => (a?.system?.health?.penalty ?? 0) <= -99;
const gridOf = tk => { const g = canvas.grid?.size || 100, d = canvas.dimensions; const x = Math.round((tk.x - d.sceneX) / g), y = Math.round((tk.y - d.sceneY) / g);
  return `${String.fromCharCode(65 + Math.max(0, x))}${y + 1}`; };

/* ---------------- what the AI is told ---------------- */

function situation(combat, me) {
  return combat.turns.map(c => {
    const a = c.actor, tk = c.token;
    const st = [...(a?.statuses ?? [])].join(", ");
    return `- ${c.name}${c.id === me?.id ? " (you)" : ""}: ${isPC(a) ? "player character" : "your side"}, ${a?.system?.health?.status ?? "?"}${st ? `, ${st}` : ""}${tk ? `, at ${gridOf(tk)}` : ""}${tk?.hidden ? ", out of sight" : ""}${c.isDefeated || outOf(a) ? ", out of the fight" : ""}`;
  }).join("\n");
}
function options(a) {
  const w = a.items.filter(i => i.type === "weapon").map(i => `${i.name} (${i.system.kind === "ranged" ? "ranged" : "melee"})`);
  const items = a.items.filter(i => i.type === "wonder" || (i.type === "gear" && i.system.status)).map(i => (i.type === "wonder"
    ? `${i.name} (Wonder: ${Object.entries(i.system.spheres ?? {}).filter(([, v]) => v).map(([k, v]) => `${k} ${v}`).join(", ")}; Arete ${i.system.arete ?? 0}` : `${i.name} (causes ${i.system.status}`) + (i.system.touch ? "; by touch only)" : ")"));
  const d = Turn.defencesFor(a);
  return [`Weapons: ${w.join("; ") || "none (bare hands)"}`, `Items: ${items.join("; ") || "none"}`,
    `Defences it can hold: ${Object.keys(d).join(", ") || "none"}`,
    a.type === "mage" ? `Spheres: ${Object.entries(a.system.spheres ?? {}).filter(([, v]) => v?.value).map(([k, v]) => `${k} ${v.value}`).join(", ") || "none"}` : ""].filter(Boolean).join("\n");
}

const DECIDE = `You choose one non-player character's action in a Mage: The Ascension 20th fight. The system does all the rules: you only decide.
Choose at most one held defence (dodge, or countermagick if it can) and one action: attack (a weapon), use_item (a Wonder or gear),
cast (a mage only), hazard (hurt the target with the surroundings), flee (leave the fight), or wait. Pick a target by its exact name: a player character still in the fight and in sight
for an attack; an ally for a healing item. Play the character true to its agenda in the story notes; fleeing is right when the agenda says so.
With no weapon (or when it suits the moment), it can grab something from this scene and swing it: name the object in
"improvised" (a mop handle, a fire extinguisher); with no weapon and nothing named, it fights bare-handed.
Hand to hand (a melee weapon, bare hands, a grabbed object) and items used by touch need the target next to it: it steps
there first when it's close enough (positions are in the fight list); a target farther off means a turn spent closing in, so prefer
a ranged weapon or a nearer target when it has one.
Hurting someone with the surroundings is the hazard action: hazard_kind fall (a shove off a ledge: hazard_amount the drop in feet),
fire (setting them alight), shock (live wires), suffocation (holding them under: hazard_amount the turns) or explosive (a gas
bottle); the system rolls it by the rules, and a player soaks or resists it themselves. Only when the scene offers it.
"say" is one short line the character speaks, or empty.`;
const DECIDE_SCHEMA = { type: "object", additionalProperties: false, required: ["hold", "action", "target", "weapon", "improvised", "mode", "called_shot", "shooter_cover", "item", "heal", "spheres", "effect", "style", "say", "intent", "hazard_kind", "hazard_amount"],
  properties: {
    hold: { type: "string", enum: ["none", "dodge", "countermagick"] }, action: { type: "string", enum: ["attack", "use_item", "cast", "hazard", "flee", "wait"] },
    hazard_kind: { type: "string", enum: ["none", "fall", "fire", "shock", "suffocation", "explosive"] }, hazard_amount: { type: "integer", minimum: 0, maximum: 200, description: "fall: feet; suffocation: turns; else 0." },
    target: { type: "string" }, weapon: { type: "string" }, improvised: { type: "string", description: "An object from the scene to swing, or empty." }, mode: { type: "string", enum: ["single", "burst", "auto", "spray"] },
    called_shot: { type: "integer", minimum: 0, maximum: 3 }, shooter_cover: { type: "string", enum: ["none", "flat", "moving", "wall", "head"] },
    item: { type: "string" }, heal: { type: "boolean" }, spheres: { type: "string", description: "For cast: e.g. forces:2,prime:1" },
    effect: { type: "string" }, style: { type: "string", enum: ["coincidental", "vulgar"] }, say: { type: "string" }, intent: { type: "string", description: "A few words: what it means to do." } } };

async function decide(combat, cb) {
  const Bb = await B();
  const notes = (Bb.bibleText?.(3000) ?? "").slice(0, 3000);
  const res = await generateStructured({ system: [DECIDE], name: "npc_turn_decision", schema: DECIDE_SCHEMA, maxTokens: 600, light: true, feature: "Co-GM",
    context: `Story notes:\n${notes}`, prompt: `Round ${combat.round}. It is ${cb.name}'s turn.\nThe fight:\n${situation(combat, cb)}\n\n${cb.name} can use:\n${options(cb.actor)}` });
  return res?.data ?? null;
}

/** The AI's choice, checked against what the NPC can do; null parts fall back to a default. */
function validate(d, combat, cb) {
  const a = cb.actor;
  const live = combat.turns.filter(c => c.id !== cb.id && !c.isDefeated && !outOf(c.actor) && !c.token?.hidden);
  const foes = live.filter(c => isPC(c.actor));
  const byName = n => live.find(c => c.name.toLowerCase() === String(n ?? "").toLowerCase()) ?? null;
  const out = { hold: "none", action: "wait", say: String(d?.say ?? "").slice(0, 200), intent: String(d?.intent ?? "") };
  const defs = Turn.defencesFor(a);
  if (d?.hold && d.hold !== "none" && defs[d.hold]) out.hold = d.hold;
  const weapons = a.items.filter(i => i.type === "weapon");
  const usable = a.items.filter(i => i.type === "wonder" || (i.type === "gear" && i.system.status));
  if (d?.action === "flee") return { ...out, hold: "none", action: "flee" };
  // Harm from the surroundings (M20 pp. 437-441): applied by the system's hazard rules, never as made-up damage.
  const HZ_KINDS = ["fall", "fire", "shock", "suffocation", "explosive"];
  if (d?.action === "hazard" && HZ_KINDS.includes(d.hazard_kind)) {
    const tg = byName(d.target) ?? foes[0];
    if (tg) return { ...out, action: "hazard", hazard: d.hazard_kind, amount: Math.max(0, Math.min(200, Number(d.hazard_amount) || 0)), target: tg.name };
  }
  if (d?.action === "use_item") {
    const it = usable.find(i => i.name.toLowerCase() === String(d.item ?? "").toLowerCase()) ?? usable.find(i => i.name.toLowerCase().includes(String(d.item ?? "").toLowerCase()));
    const tg = byName(d.target) ?? (d.heal ? cb : foes[0]);
    if (it && tg) return { ...out, action: "use_item", item: it.name, target: tg.name, heal: !!d.heal };
  }
  if (d?.action === "cast" && a.type === "mage") {
    const tg = byName(d.target) ?? foes[0];
    if (tg && String(d.spheres ?? "").trim()) return { ...out, action: "cast", target: tg.name, spheres: d.spheres, effect: d.effect || d.intent || "", style: d.style === "vulgar" ? "vulgar" : "coincidental" };
  }
  if (d?.action === "attack" || d?.action === "cast" || d?.action === "use_item") {
    const tg = byName(d.target) && isPC(byName(d.target).actor) ? byName(d.target) : foes[0];
    const w = weapons.find(i => i.name.toLowerCase() === String(d.weapon ?? "").toLowerCase()) ?? weapons.find(i => i.system.kind === "ranged") ?? weapons[0];
    const grab = String(d.improvised ?? "").trim().slice(0, 40);
    if (tg && (grab || !w)) return { ...out, action: "attack", target: tg.name, weapon: "", improvised: grab, mode: "single", called_shot: 0, shooter_cover: "none" };
    if (tg) return { ...out, action: "attack", target: tg.name, weapon: w?.name ?? "", mode: w?.system.kind === "ranged" ? (d.mode ?? "single") : "single",
      called_shot: Math.max(0, Math.min(3, Number(d.called_shot) || 0)), shooter_cover: w?.system.kind === "ranged" ? (d.shooter_cover ?? "none") : "none" };
  }
  if (d?.action === "wait") return out;
  // Nothing usable chosen: attack the first player character in sight, or wait.
  return foes[0] ? { ...out, action: "attack", target: foes[0].name, weapon: (weapons.find(i => i.system.kind === "ranged") ?? weapons[0])?.name ?? "", mode: "single", called_shot: 0, shooter_cover: "none" } : out;
}

/* ---------------- waiting on the players ---------------- */

const msgsSince = n => game.messages.contents.slice(n);
async function waitFor(test, ms) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (test()) return true; await sleep(400); } return false; }

/** After an NPC's hit on a player: their defence (a defence card), or a word from them that they don't, or the time runs out. */
async function waitDefence(attackMsg, targetActor) {
  const from = game.messages.contents.findIndex(m => m.id === attackMsg.id);
  return waitFor(() => msgsSince(from + 1).some(m => (m.getFlag("mta20", "kind") === "defence" && m.getFlag("mta20", "attack") === attackMsg.id)
    || (m.author && !m.author.isGM && (m.speaker?.actor === targetActor?.id || targetActor?.testUserPermission?.(m.author, "OWNER")) && m.getFlag("mta20", "successes") === undefined)), DIRECTOR.waitDefence);
}
const fullyAvoided = attackMsg => game.messages.contents.some(m => m.getFlag("mta20", "kind") === "defence" && m.getFlag("mta20", "attack") === attackMsg.id && (m.getFlag("mta20", "defence")?.left ?? 1) <= 0);

/* ---------------- an NPC's turn ---------------- */

/** As far toward a fighter as the NPC can go this turn (its whole move, no action). */
async function closeInOn(tok, targetName) {
  const target = game.combat?.combatants.find(x => x.name === targetName)?.token;
  if (!tok || !target) return;
  const { closeIn } = await import("./cogm-tools/reach.mjs");
  await closeIn(tok, target).catch(err => console.warn("mta20 | director: close in", err.message));
}

const handled = new Set();
let span = null;   // the turn being played: { who, pc, from, id }

async function npcTurn(combat, cb) {
  const Bb = await B(), T = Bb.TOOLS, a = cb.actor, tok = cb.token;
  const name = tok?.name ?? cb.name;
  if (cb.isDefeated || outOf(a) || tok?.hidden) return;
  // Stunned, or its action already spent on an abort: the system's note says so; it only staggers.
  if (a.statuses?.has("stun") || Turn.abortedThisRound(a)) return;
  let d = null;
  try { d = await decide(combat, cb); } catch (err) { console.warn("mta20 | director: decision", err); }
  return actOn(combat, cb, d);
}

/** Carry out an NPC's decision (the AI's, or one given by a test): checked first, then played through the co-GM's tools. */
export async function actOn(combat, cb, d) {
  const Bb = await B(), T = Bb.TOOLS, a = cb.actor, tok = cb.token;
  const name = tok?.name ?? cb.name;
  const c = validate(d, combat, cb);
  if (c.say) await T.npc_say({ name, text: c.say, voice: false }).catch(() => {});
  if (c.hold !== "none") await T.npc_defend({ name, defence: c.hold, when: "hold" }).catch(err => console.warn("mta20 | director: hold", err.message));
  if (c.action === "flee") {
    await tok?.update({ hidden: true });
    await cb.update({ defeated: true });
    return;
  }
  if (c.action === "hazard") {
    const n0 = game.messages.size;
    const opts = c.hazard === "fall" ? { feet: Math.max(10, c.amount || 10) } : c.hazard === "suffocation" ? { turns: Math.max(1, c.amount || 1) }
      : c.hazard === "fire" ? { size: "torch", heat: "campfire" } : c.hazard === "shock" ? { source: "minor", power: "mains" } : { explosive: "concussion" };
    await T.apply_hazard({ kind: c.hazard, targets: [c.target], ...opts }).catch(err => console.warn("mta20 | director: hazard", err.message));
    // A player's character soaks or resists it from its card: give them the time, as after a hit.
    const victim = game.combat?.combatants.find(x => x.name === c.target)?.actor;
    if (isPC(victim) && msgsSince(n0).some(m => ["hazardSoak", "statusResist"].includes(m.getFlag("mta20", "kind"))))
      await waitFor(() => msgsSince(n0).some(m => m.getFlag("mta20", "kind") === "health" && (m.speaker?.actor === victim.id || m.speaker?.token === game.combat?.combatants.find(x => x.name === c.target)?.tokenId)), DIRECTOR.waitSoak);
    return;
  }
  if (c.action === "use_item" || c.action === "cast") {
    const n0 = game.messages.size;
    if (c.action === "use_item") await T.npc_use_item({ name, item: c.item, targets: [c.target], heal: c.heal }).catch(async err => {
      console.warn("mta20 | director: item", err.message);
      if (/can't reach/.test(err.message)) await closeInOn(tok, c.target);   // a touch item out of reach: the turn goes on closing in
    });
    else {
      // No Sphere above the caster's own rating (the cast window holds players to theirs too).
      const spheres = Object.fromEntries(String(c.spheres).split(/[,;]/).map(x => x.split(":").map(y => y.trim())).filter(([k, v]) => k && Number(v))
        .map(([k, v]) => [k.toLowerCase(), Math.min(Number(v), a.system.spheres?.[k.toLowerCase()]?.value ?? 0)]).filter(([, v]) => v > 0));
      await T.npc_cast({ name, spheres, style: c.style, effect: c.effect, targets: [c.target] }).catch(err => console.warn("mta20 | director: cast", err.message));
    }
    // A spell that hurts a player: they apply and soak it with the card's button.
    await sleep(1000);
    const hurts = msgsSince(n0).find(m => /data-mta-action="magickDamage"/.test(m.content ?? "") && isPC(game.combat?.combatants.find(x => x.name === c.target)?.actor));
    if (hurts) await waitSoak(n0, hurts.id);
    return;
  }
  if (c.action === "attack") {
    const n0 = game.messages.size;
    let ok = true;
    let far = false;
    await T.npc_attack({ attacker: name, target: c.target, attack: c.weapon, mode: c.mode, called_shot: c.called_shot, shooter_cover: c.shooter_cover, improvised: c.improvised ?? "" })
      .catch(async err => { ok = false; far = /can't reach/.test(err.message); console.warn("mta20 | director: attack", err.message); });
    // Out of reach for hand to hand: the turn goes on closing in (M20 p. 400).
    if (!ok && far) await closeInOn(tok, c.target);
    if (!ok) return;
    const atk = msgsSince(n0).find(m => m.getFlag("mta20", "kind") === "attack");
    if (!atk || !/data-mta-action="damage"/.test(atk.content)) return;   // a miss
    const target = game.combat?.combatants.find(x => x.name === c.target)?.actor;
    await waitDefence(atk, target);
    if (fullyAvoided(atk)) return;
    const n1 = game.messages.size;
    await T.roll_damage({ attacker: name }).catch(err => console.warn("mta20 | director: damage", err.message));
    await waitSoak(n1, atk.id);
  }
}
async function waitSoak(from, attackId) {
  // The player soaks (their button): a health note for this exchange, then any status they may resist.
  await waitFor(() => msgsSince(from).some(m => m.getFlag("mta20", "kind") === "health" && m.getFlag("mta20", "exchange") === attackId), DIRECTOR.waitSoak);
  await sleep(800);
  const offer = msgsSince(from).find(m => m.getFlag("mta20", "kind") === "statusResist");
  if (offer) await waitFor(() => !!game.messages.get(offer.id)?.getFlag("mta20", "resolved") || msgsSince(from).some(m => m.getFlag("mta20", "kind") === "health" && /sedated|stunned|poisoned/i.test(m.content) && m.id !== offer.id), DIRECTOR.waitResist);
}

/* ---------------- reactions to the players ---------------- */

const REACT = `A player's attack has hit a non-player character that holds no defence. It may abort its declared action to dodge
(M20 p. 411): it spends a Willpower point and loses its own action this round. Answer whether it does, true to the character.`;
const REACT_SCHEMA = { type: "object", additionalProperties: false, required: ["dodge"], properties: { dodge: { type: "boolean" } } };
const reacted = new Set();

/** A player's card aimed at an NPC: roll its held defence, ask about an abort-dodge, resist a status. */
async function react(m) {
  if (!directing() || !m?.content) return;
  const Bb = await B(), T = Bb.TOOLS;
  const tpl = document.createElement("template"); tpl.innerHTML = m.content;
  const npcTok = u => { const d = fromUuidSync(u); const tk = d?.documentName === "Token" ? d : d?.getActiveTokens?.()[0]?.document; return tk && tk.actor && !isPC(tk.actor) ? tk : null; };
  // Defences offered to an NPC on a player's attack or casting.
  for (const b of tpl.content.querySelectorAll('[data-mta-action="defend"]')) {
    const tk = npcTok(b.dataset.target); if (!tk) continue;
    const key = `${m.id}:${tk.id}`; if (reacted.has(key)) continue; reacted.add(key);
    const held = (Turn.plan(tk.actor).actions ?? []).some(a => a.defence === b.dataset.type && !a.rolled) || (tk.actor.flags?.mta20?.defence?.reserved ?? []).some(x => x.type === b.dataset.type);
    let go = held;
    if (!held && b.dataset.type === "dodge") {
      try {
        const res = await generateStructured({ system: [REACT], name: "npc_abort_dodge", schema: REACT_SCHEMA, maxTokens: 50, light: true, feature: "Co-GM",
          prompt: `${tk.name} (${tk.actor.system.health?.status ?? ""}, Willpower ${tk.actor.system.willpower?.value ?? 0}) is hit: ${plain(m.content).slice(0, 300)}` });
        go = !!res?.data?.dodge;
      } catch { go = false; }
    }
    if (go) await T.npc_defend({ name: tk.name, defence: b.dataset.type }).catch(err => console.warn("mta20 | director: defend", err.message));
  }
  // A status offered to an NPC: it resists.
  if (m.getFlag("mta20", "kind") === "statusResist" && !m.getFlag("mta20", "resolved")) {
    const b = tpl.content.querySelector('[data-mta-action="resistStatus"]'); const tk = b ? npcTok(b.dataset.target) : null;
    const key = `${m.id}:resist`;
    if (tk && !reacted.has(key)) { reacted.add(key); await sleep(600); await T.npc_resist({ name: tk.name }).catch(err => console.warn("mta20 | director: resist", err.message)); }
  }
}

/* ---------------- narration from the cards, checked ---------------- */

const NARRATE = `Narrate what just happened in a Mage: The Ascension fight, for the players: two to four vivid sentences, present tense.
Use ONLY the facts listed (they are the system's cards). Never add a hit, a miss, a dodge, a defence, a wound, a death, an element
(fire, lightning) or an effect that the facts don't show; describe magick as the facts and the rote describe it. A status means only
what the facts say it does. Don't decide what the player characters feel or do next.
The "Now" list says who is in which state (wounded, stunned, sedated, down): never give one person's state to another, and
a penalty named on someone's roll is theirs. Stay in the scene given, but don't name the place in every passage: the players know where they are.
Never use game terms: no successes, dice, rolls, difficulty, actions or turns, levels, soak, Paradox, Spheres (Forces, Life...),
fast-casting, called shots, "vulgar" or "coincidental". Show them as what happens in the fiction: a wound that bites, armour that
takes the force, a working that goes wrong.`;
const NARRATE_SCHEMA = { type: "object", additionalProperties: false, required: ["narration"], properties: { narration: { type: "string" } } };

/** The facts of a stretch of the chat (the system's cards, without narration or initiative). */
function factsOf(msgs) {
  return msgs.filter(m => !m.getFlag("mta20", "cogm") && !/rolls for Initiative/i.test(m.flavor ?? m.content ?? "") && m.getFlag("mta20", "kind") !== "prose")
    .map(m => `${m.speaker?.alias ?? ""}: ${plain(`${m.flavor ?? ""} ${m.content ?? ""}`).slice(0, 420)}`).filter(x => x.length > 8);
}
/** What the narration may not claim without a fact behind it. Returns the problems found. */
export function checkNarration(text, facts) {
  const f = facts.join("\n"), out = [];
  if (/\b(dodg\w*|sidestep\w*|twists? (aside|away)|ducks? (under|aside))/i.test(text) && !/dodge/i.test(f)) out.push("it describes a dodge, but no dodge was rolled");
  if (/\b(miss(es|ed)?|goes wide|went wide|wide of|finds only air|meets? only air)\b/i.test(text) && !/(avoids the attack|Failure|fizzles|0 successes|Botch)/i.test(f)) out.push("it describes a miss, but the cards show no miss");
  if (/\b(dies|died|dead|lifeless|killed)\b/i.test(text) && !/\bDead\b/.test(f)) out.push("it describes a death, but nobody is dead on the cards");
  if (/\b(lightning|electric\w*|fire|flames?|burn\w*)\b/i.test(text) && !/\b(lightning|electric\w*|fire|flames?|burn\w*)\b/i.test(f)) out.push("it names an element (fire, lightning) the cards don't show");
  if (/\b(success(es)?|difficult(y|ies)|dice|die roll|rolls?|rolled|declared action|second action|actions?\b|health levels?|soak(s|ed)?|Paradox|Spheres?|Forces|fast-cast\w*|called shot|vulgar|coincidental|marginal)\b/i.test(text)) out.push("it uses game terms; tell it as fiction");
  if (/\b(burst|full[- ]auto\w*|spray\w*|volley)\b/i.test(text) && !/\b(burst|full[- ]auto|spray|strafing)\b/i.test(f)) out.push("it describes a burst or automatic fire, but the cards show single shots");
  return out;
}
/** Each combatant as they stand now: health and statuses, so narration can't hand a state to the wrong person. */
function nowList() {
  return (game.combat?.turns ?? []).map(c => { const a = c.actor; const st = [...(a?.statuses ?? [])].join(", ");
    return `- ${c.name}: ${a?.system?.health?.status ?? "?"}${st ? `; ${st}` : ""}${c.token?.hidden ? "; gone" : ""}`; }).join("\n");
}
async function narrate(facts) {
  if (!facts.length) return;
  const Bb = await B();
  let text = "", problems = [];
  for (let i = 0; i < 2; i++) {
    try {
      const res = await generateStructured({ system: withHouseStyle([NARRATE], "narration"), name: "fight_narration", schema: NARRATE_SCHEMA, maxTokens: 400, light: true, feature: "Co-GM",
        prompt: `Scene: ${canvas.scene?.name ?? ""}\nNow:\n${nowList()}\n\nFacts:\n${facts.map(x => `- ${x}`).join("\n")}${problems.length ? `\n\nYour last narration was sent back: ${problems.join("; ")}. Stick to the facts.` : ""}` });
      text = String(res?.data?.narration ?? "").trim();
    } catch (err) { console.warn("mta20 | director: narration", err); text = ""; }
    problems = text ? checkNarration(text, facts) : ["empty"];
    if (!problems.length) break;
  }
  // Still not true to the cards: no narration this time (the cards themselves tell it).
  if (problems.length) text = "";
  if (text) await Bb.TOOLS.narrate({ text }).catch(err => console.warn("mta20 | director: narrate", err.message));
}

/* ---------------- the fight's flow ---------------- */

async function endIfOver(combat) {
  const live = combat.combatants.filter(c => !c.isDefeated && !outOf(c.actor) && !c.token?.hidden);
  const npcs = live.filter(c => !isPC(c.actor)), pcs = live.filter(c => isPC(c.actor));
  if (npcs.length && pcs.length) return false;
  // (Not endCombat: that asks for confirmation in a window.)
  if (game.combats.get(combat.id)) await combat.delete();
  try { const C = await import("./cogm.mjs"); C.tableUpdate?.(`The fight is over: ${npcs.length ? "the player characters are down" : "the non-player characters are down or gone"}. Carry on the story from the cards.`); } catch {}
  return true;
}

let busyTurn = Promise.resolve();
async function onTurn(combat) {
  if (!directing() || combat !== game.combat || !combat.started) return;
  busyTurn = busyTurn.then(async () => {
    // A new round rerolls initiative right after it starts: whose turn it is, once that has settled.
    await sleep(DIRECTOR.settle);
    if (!directing() || combat !== game.combat || !combat.started) return;
    const now = combat.combatant;
    const key = `${combat.id}:${combat.round}:${now?.id}`;
    if (handled.has(key)) return; handled.add(key);
    // The turn that just ended: narrate it from its cards (a player's turn; an NPC's turn narrates itself).
    if (span?.pc && span.combat === combat.id) await narrate(factsOf(msgsSince(span.from)));
    span = { combat: combat.id, pc: isPC(now?.actor), from: game.messages.size, id: now?.id };
    if (await endIfOver(combat)) return;
    if (!now || isPC(now.actor)) return;
    try { await npcTurn(combat, now); } catch (err) { console.warn("mta20 | director: NPC turn", err); }
    await sleep(600);
    await narrate(factsOf(msgsSince(span.from)));
    span.from = game.messages.size;
    if (game.combat === combat && combat.started && combat.combatant?.id === now.id) {
      if (await endIfOver(combat)) return;
      await combat.nextTurn();
    }
  }).catch(err => console.warn("mta20 | director", err));
}

export function registerCombatDirector() {
  game.settings.register("mta20", "cogmDirector", { scope: "client", config: false, type: Boolean, default: true });
  Hooks.on("updateCombat", (c, ch) => { if ("turn" in ch || "round" in ch || "started" in ch) onTurn(c); });
  Hooks.on("combatStart", c => onTurn(c));
  const look = m => { try { react(m); } catch (err) { console.warn("mta20 | director", err); } };
  Hooks.on("createChatMessage", look);
  Hooks.on("updateChatMessage", (m, ch) => { if ("content" in ch || "flags" in ch) look(m); });
}
