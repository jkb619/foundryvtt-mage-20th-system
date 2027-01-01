/**
 * The co-GM's NPCs beyond weapon attacks (level 2 and up, drafted like the others): using an item (a Wonder that casts
 * with its own Arete, a Periapt or Matrix, a Fetish, equipment that causes a status), casting an Effect (a mage NPC),
 * and defending (holding a dodge, block, parry or countermagick for the turn, or rolling one against the latest attack
 * or Effect aimed at them). Everything goes through the same rules and chat cards as a player's.
 */
import { castMagick, useWonder, chartLevels } from "../../dice/cast.mjs";
import * as Turn from "../../dice/turn.mjs";
import { onDefend, soakAndApply } from "../../dice/combat.mjs";
import { offerStatus, resistStatus } from "../../dice/status-resist.mjs";
import { findToken, npcOnly, notStunned, notAborted } from "./common.mjs";
import { t } from "../../i18n.mjs";
import { approach, planApproach } from "./reach.mjs";
import { MTA } from "../../config.mjs";

const DEFENCES = ["dodge", "block", "parry", "countermagick"];
const list = v => (Array.isArray(v) ? v : String(v ?? "").split(/\s*,\s*/)).filter(Boolean);

function pickItem(actor, name) {
  const usable = actor.items.filter(i => (i.type === "wonder") || (i.type === "gear" && i.system.status));
  if (!usable.length) throw new Error(`${actor.name} has nothing to use: no Wonders, and no equipment that causes a status. Weapons go through npc_attack.`);
  const q = String(name ?? "").trim().toLowerCase();
  const it = usable.find(i => i.name.toLowerCase() === q) ?? usable.find(i => i.name.toLowerCase().includes(q));
  if (!it) throw new Error(`${actor.name} has no usable item called "${name}". Usable: ${usable.map(i => i.name).join(", ")}.`);
  return it;
}
/** Spheres asked above the caster's own ratings: a clear error (the cast window holds a player to their dots too). */
function overOwn(actor, lv) {
  const over = Object.entries(lv).filter(([k, v]) => v > (actor.system.spheres?.[k]?.value ?? 0));
  if (over.length) throw new Error(`${actor.name} knows ${over.map(([k]) => `${MTA.sphereLabels?.[k] ?? k} ${actor.system.spheres?.[k]?.value ?? 0}`).join(", ")}: cast with those levels or lower (asked ${over.map(([k, v]) => `${k} ${v}`).join(", ")}).`);
}
function sphereLevels(spheres) {
  const out = {};
  for (const [k, v] of Object.entries(spheres ?? {})) { const key = MTA.spheres.find(s => s === String(k).toLowerCase()); if (key) out[key] = Math.max(0, Math.min(5, Math.round(Number(v) || 0))); }
  return out;
}
/** The defences the latest cards offer this token (for the AI, when it picks one that isn't there). */
function offeredTo(tok) {
  const ids = [tok.uuid, tok.actor?.uuid].filter(Boolean), out = new Set();
  for (const m of [...game.messages.contents].reverse().slice(0, 40)) {
    const tpl = document.createElement("template"); tpl.innerHTML = m.content;
    for (const x of tpl.content.querySelectorAll('[data-mta-action="defend"]')) if (ids.includes(x.dataset.target)) out.add(x.dataset.type);
  }
  return [...out];
}
/** A defence an NPC can't use, or (rolling now) that nothing aimed at it offers: a clear error for the AI. */
function checkDefence(tok, type, when) {
  if (!DEFENCES.includes(type)) throw new Error(`Defence must be one of ${DEFENCES.join(", ")}.`);
  if (!Turn.defencesFor(tok.actor)[type]) throw new Error(`${tok.name} can't ${type}${type === "countermagick" ? " (not a mage, and no Wonder with its own Arete and Prime 2)" : ""}.`);
  if (when !== "hold" && !defenceCard(tok, type)) {
    const o = offeredTo(tok);
    throw new Error(o.length ? `Nothing aimed at ${tok.name} offers a ${type}; what's offered: ${o.join(", ")}. A magick Effect is answered with countermagick (a dodge only works against a physical one).`
      : `Nothing aimed at ${tok.name} offers a defence right now. Hold one on its own turn (when: hold), then roll it when an attack or Effect comes in.`);
  }
}

/** The latest card offering this token's defence of this type (a hit or an Effect aimed at it). */
function defenceCard(tok, type) {
  const ids = [tok.uuid, tok.actor?.uuid].filter(Boolean);
  for (const m of [...game.messages.contents].reverse().slice(0, 40)) {
    const tpl = document.createElement("template"); tpl.innerHTML = m.content;
    const b = [...tpl.content.querySelectorAll('[data-mta-action="defend"]')].find(x => ids.includes(x.dataset.target) && x.dataset.type === type);
    if (b) return { message: m, data: { ...b.dataset } };
  }
  return null;
}

/**
 * The latest damage aimed at this NPC that nobody has applied: a weapon's damage card (its Soak & Apply button), or a
 * spell's damage (the casting's card, or the card after a defence with what got through). Newest first, so an Effect
 * answered by countermagick uses what was left.
 */
function pendingDamage(tok) {
  const ids = [tok.uuid, tok.actor?.uuid].filter(Boolean);
  const hits = u => String(u ?? "").split(",").some(x => ids.includes(x));
  const done = m => (m.getFlag("mta20", "npcApplied") ?? []).some(x => ids.includes(x));
  // A casting this NPC answered with a defence: its own card no longer counts (the defence card says what got through,
  // and offers no damage when the Effect fizzled).
  const answered = new Set(game.messages.contents.slice(-60).filter(m => m.getFlag("mta20", "kind") === "defence" && m.getFlag("mta20", "attack")).map(m => m.getFlag("mta20", "attack")));
  for (const m of [...game.messages.contents].reverse().slice(0, 40)) {
    if (answered.has(m.id)) continue;
    // Applied by hand already: a health note for this exchange names the NPC.
    const tpl = document.createElement("template"); tpl.innerHTML = m.content;
    const w = [...tpl.content.querySelectorAll('[data-mta-action="apply"]')].find(x => x.dataset.soak === "1" && hits(x.dataset.targets));
    // (A hit the NPC's defence took entirely does nothing, whatever damage was rolled for it.)
    if (w) return done(m) || appliedByHand(m, tok) || avoided(w.dataset.exchange) ? null : { message: m, kind: "weapon", data: { ...w.dataset } };
    const g = [...tpl.content.querySelectorAll('[data-mta-action="magickDamage"]')].find(x => hits(x.dataset.targets));
    if (g) return done(m) || appliedByHand(m, tok) ? null : { message: m, kind: "magick", data: { ...g.dataset } };
  }
  return null;
}
// By token where the note names one (two unlinked tokens of one NPC share the actor id), else by actor.
const avoided = attackId => !!attackId && game.messages.contents.some(x => x.getFlag("mta20", "kind") === "defence" && x.getFlag("mta20", "attack") === attackId && (x.getFlag("mta20", "defence")?.left ?? 1) <= 0);
const appliedByHand = (m, tok) => game.messages.contents.some(x => x.getFlag("mta20", "kind") === "health" && x.getFlag("mta20", "exchange") === m.id
  && (x.speaker?.token ? x.speaker.token === tok.id : x.speaker?.actor === tok.actor?.id));
const applying = new Set();
const markApplied = (m, tok) => m.setFlag("mta20", "npcApplied", [...(m.getFlag("mta20", "npcApplied") ?? []), tok.uuid]).catch(() => {});

/** The latest status a card offers this NPC to resist, not yet resolved. */
function pendingStatus(tok) {
  const ids = [tok.uuid, tok.actor?.uuid].filter(Boolean);
  for (const m of [...game.messages.contents].reverse().slice(0, 40)) {
    if (m.getFlag("mta20", "kind") !== "statusResist") continue;
    const tpl = document.createElement("template"); tpl.innerHTML = m.content;
    const b = [...tpl.content.querySelectorAll('[data-mta-action="resistStatus"]')].find(x => ids.includes(x.dataset.target));
    if (b) return m.getFlag("mta20", "resolved") ? null : { message: m, data: { ...b.dataset } };
  }
  return null;
}

/**
 * An NPC acting while it holds a defence this turn: the action goes into its turn tray, so the dice split as a player's
 * would (M20 p. 388: the lowest pool, divided), and is rolled at once with its share. Otherwise it rolls with its full
 * pool. run(opts) starts the action with the given opts; returns the roll.
 */
export async function planned(actor, run) {
  const p = Turn.isActive(actor) ? Turn.plan(actor) : null;
  if (!p?.actions.some(a => a.defence && !a.rolled)) return run({ direct: true });
  const before = p.actions.length;
  const ok = await run({ direct: false, queue: true });
  const a = Turn.plan(actor).actions[before];
  if (!ok || !a) throw new Error(`${actor.name} has no dice left for that this turn.`);
  return Turn.rollOne(actor, a.id, { auto: true });
}

/**
 * A healing Effect that worked (heal: true): its targets heal by the Base Damage chart (M20 p. 504), as the card's Heal
 * from successes would. Life is needed (2 for the caster, 3 for another). Returns what was healed.
 */
async function healTargets(r, tgts, lifeLevel) {
  if (!r || r.outcome !== "success" || r.successes < 2) return null;
  if (lifeLevel < 2) throw new Error("Healing needs Life.");
  const amount = chartLevels(r.successes);
  for (const tg of tgts) await tg.actor?.healDamage?.(amount, null);
  return { healed: amount, who: tgts.map(x => x.name) };
}

export const tools = {
  /** An NPC uses an item: a Wonder casts with its own Arete; a substance or gas offers its targets a resistance roll. */
  async npc_use_item({ name, item, targets = [], effect = "", heal = false }) {
    const tok = findToken(name); npcOnly(tok, "using items"); notStunned(tok, "using items"); notAborted(tok, "using items");
    const it = pickItem(tok.actor, item);
    if (it.getFlag?.("mta20", "destroyed")) throw new Error(`${it.name} was destroyed by Paradox and can't be used (M20 Book of Secrets p. 150).`);
    const tgts = list(targets).map(findToken);
    // An item that works only by touch (an injector): next to its target first, if it can get there and still act.
    const touchOn = it.system?.touch ? tgts.find(x => x.id !== tok.id) : null;
    const moved = touchOn ? await approach(tok, touchOn, `use ${it.name}`) : null;
    const was = moved ? { moved: `${moved.from} → ${moved.to}` } : {};
    if (it.type === "gear") {
      if (!tgts.length) throw new Error(`Name who ${it.name} is used on.`);
      const s = it.system, source = t("MTA20.Combat.Damage.Source", { name: tok.name, label: it.name });
      for (const tg of tgts) await offerStatus(tg.actor, s.status, { resist: s.statusResist ?? "", difficulty: s.statusDiff ?? 7, source, delivery: s.delivery ?? "" });
      return { used: it.name, on: tgts.map(x => x.name), ...was, note: s.statusResist ? "Each target may resist it: the card offers the roll." : "Applied." };
    }
    const w = it.system;
    if (w.arete > 0 && !["periapt", "matrix", "fetish"].includes(w.kind)) {
      // Anyone may fire a Device or Talisman with its own Arete; the Paradox goes on the user's wheel (M20 pp. 651-652).
      const r = await planned(tok.actor, o => castMagick(tok.actor, { wonder: it, ...o, targets: tgts, form: { effect: String(effect ?? "") } }));
      if (!r) throw new Error(`${it.name} wasn't used.`);
      const healed = heal ? await healTargets(r, tgts, w.spheres?.life ?? 0) : null;
      return { used: it.name, arete: w.arete, targets: tgts.map(x => x.name), ...was, successes: r.successes, outcome: r.outcome, ...(healed ? { healed } : {}),
        note: r.outcome === "success" ? "The card shows what it does; damage or healing buttons are there when it has successes for them, and a target holding countermagick can answer it." : "It didn't work." };
    }
    // A Periapt or Matrix gives up its Quintessence, a Fetish wakes its spirit: the same as a player pressing Use.
    await useWonder(tok.actor, it, { direct: true, auto: true });
    return { used: it.name, note: "Done as a player's Use would (a Periapt or Matrix gives up to 3 points; a Fetish's Willpower roll is made at once)." };
  },

  /** A mage NPC casts an Effect: the Spheres and style given, rolled with the system's casting rules. */
  async npc_cast({ name, spheres = {}, style = "coincidental", effect = "", targets = [], no_instruments = false, rote = "", heal = false }) {
    const tok = findToken(name); npcOnly(tok, "casting"); notStunned(tok, "casting"); notAborted(tok, "casting");
    if (tok.actor.type !== "mage") throw new Error(`${tok.name} isn't a mage. Use npc_use_item for a Wonder, or roll_for_npc.`);
    const roteItem = rote ? tok.actor.items.find(i => i.type === "rote" && i.name.toLowerCase().includes(String(rote).toLowerCase())) : null;
    if (rote && !roteItem) throw new Error(`${tok.name} has no rote called "${rote}".`);
    const lv = sphereLevels(spheres);
    if (!roteItem && !Object.values(lv).some(v => v > 0)) throw new Error("Give the Spheres the Effect uses, e.g. {\"forces\": 2}.");
    if (!roteItem) overOwn(tok.actor, lv);
    const tgts = list(targets).map(findToken);
    const r = await planned(tok.actor, o => castMagick(tok.actor, { rote: roteItem, ...o, targets: tgts, form: { spheres: lv, style, effect: String(effect ?? ""), noInstruments: !!no_instruments } }));
    if (!r) throw new Error("The casting wasn't rolled.");
    const healed = heal ? await healTargets(r, tgts, roteItem ? (roteItem.system.spheres?.life ?? 0) : (lv.life ?? 0)) : null;
    return { caster: tok.name, successes: r.successes, outcome: r.outcome, targets: tgts.map(x => x.name), ...(healed ? { healed } : {}),
      note: r.outcome === "botch" ? "Botched: the card shows the Paradox." : "The card shows the result and any damage, healing or countermagick buttons." };
  },

  /** A player's hit lands on an NPC: it soaks (dice rolled at once) and takes the rest; weapon damage or a spell's. */
  async npc_take_damage({ name, type = "", soak = true }) {
    const tok = findToken(name); npcOnly(tok, "taking damage");
    const p = pendingDamage(tok);
    if (!p) throw new Error(`No damage aimed at ${tok.name} is waiting: the attacker rolls the damage first (a weapon's Damage button), or it was applied already.`);
    let amount, kind, source, psychic = false;
    if (p.kind === "weapon") { amount = Number(p.data.amount) || 0; kind = p.data.type; source = p.data.source ?? ""; }
    else {
      // A spell (M20 p. 504): the damage chart from its successes, Forces adding one; lethal unless said otherwise, Mind alone bashing.
      amount = chartLevels((Number(p.data.successes) || 0) + (p.data.forces === "1" ? 1 : 0));
      psychic = p.data.mindOnly === "1"; kind = psychic ? "bashing" : (["bashing", "lethal", "aggravated"].includes(type) ? type : "lethal"); source = p.data.label ?? "";
      if (kind === "aggravated" && p.data.aggr !== "1") throw new Error(`${source || "This Effect"} doesn't do aggravated damage (M20 p. 543: Prime 2 with Quintessence, fire or electricity, vulgar Entropy, Life or Prime, Entropy 4+), so it's lethal. Call again without type (or with lethal).`);
    }
    if (!amount) throw new Error(`The latest damage aimed at ${tok.name} is 0 levels: nothing to take.`);
    // The co-GM and the level-3 guard may reach the same hit together: only one applies it.
    const lock = `${p.message.id}:${tok.uuid}`;
    if (applying.has(lock)) throw new Error(`The damage aimed at ${tok.name} is already being applied.`);
    applying.add(lock);
    const before = ["bashing", "lethal", "aggravated"].reduce((n, k) => n + (Number(tok.actor.system.health?.[k]) || 0), 0);
    try {
      await soakAndApply(tok.actor, amount, kind, { soak: soak !== false, source, exchange: p.data.exchange ?? p.message.id, psychic, rage: p.data.rage === "1", onHit: p.data.onhit ?? "", direct: true });
      await markApplied(p.message, tok);
    } finally { applying.delete(lock); }
    const after = ["bashing", "lethal", "aggravated"].reduce((n, k) => n + (Number(tok.actor.system.health?.[k]) || 0), 0);
    return { took: Math.max(0, after - before), of: amount, type: kind, health: tok.actor.system.health?.status ?? null, note: "The soak and the wound are on the cards; a status the hit carries is offered next (npc_resist)." };
  },

  /** A card offers an NPC the chance to resist a status (a sedative, a stun baton's jolt): it rolls at once. */
  async npc_resist({ name }) {
    const tok = findToken(name); npcOnly(tok, "resisting");
    const p = pendingStatus(tok);
    if (!p) throw new Error(`No status is waiting for ${tok.name} to resist.`);
    await resistStatus(p.data, p.message, { auto: true });
    return { status: p.data.status, resisted: !tok.actor.statuses?.has(p.data.status), note: "The card shows whether it shrugged it off." };
  },

  /** An NPC defends: hold a defence for the turn (when), or roll one now against the latest attack or Effect aimed at it. */
  async npc_defend({ name, defence = "dodge", when = "now", abort = "" }) {
    const tok = findToken(name); npcOnly(tok, "defending"); notStunned(tok, "defending");
    const type = String(defence).toLowerCase();
    checkDefence(tok, type, when);
    if (when === "hold") {
      if (!Turn.addDefence(tok.actor, type)) throw new Error(`${tok.name} couldn't hold a ${type} (no dice left this turn?).`);
      const held = Turn.plan(tok.actor).actions.find(a => a.defence === type && !a.rolled);
      return { held: type, dice: held?.dice ?? null, note: "Held for this turn: when an attack or Effect comes in, call npc_defend with when: now." };
    }
    const card = defenceCard(tok, type);
    if (!card) throw new Error(`Nothing aimed at ${tok.name} offers a ${type} right now.`);
    const attacker = card.data.actor ? await fromUuid(card.data.actor) : null;
    await onDefend(card.data, attacker, { auto: true, abort: abort === "roll" ? "roll" : abort === "willpower" ? "spend" : "" });
    const res = [...game.messages.contents].reverse().find(m => m.getFlag("mta20", "kind") === "defence" && m.getFlag("mta20", "attack") === card.data.attack);
    const d = res?.getFlag("mta20", "defence");
    return { defended: type, blocked: d?.blocked ?? null, left: d?.left ?? null, note: d ? (d.left > 0 ? `${d.left} of the ${d.magick ? "Effect's" : "attack's"} successes still land.` : "All of it cancelled.") : "Rolled." };
  }
};

export const checks = {
  npc_use_item: ({ name, item, targets = [] }) => { const tok = findToken(name); npcOnly(tok, "using items"); notStunned(tok, "using items"); notAborted(tok, "using items"); const it = pickItem(tok.actor, item);
    const on = it.system?.touch ? list(targets).map(findToken).find(x => x.id !== tok.id) : null, plan = on ? planApproach(tok, on, `use ${it.name}`) : null;
    const title = t("MTA20.CoGM.Title.NpcUseItem", { name: tok.name, item: it.name, targets: list(targets).map(x => findToken(x).name).join(", ") || "—" });
    return plan ? t("MTA20.CoGM.Title.MovesFirst", { name: tok.name, target: on.name, yards: plan.yards, then: title }) : title; },
  npc_cast: ({ name, spheres = {}, rote = "" }) => { const tok = findToken(name); npcOnly(tok, "casting"); notStunned(tok, "casting"); notAborted(tok, "casting"); const lv = sphereLevels(spheres); if (!rote) overOwn(tok.actor, lv); return t("MTA20.CoGM.Title.NpcCast", { name: tok.name, effect: rote || Object.entries(lv).filter(([, v]) => v).map(([k, v]) => `${MTA.sphereLabels?.[k] ?? k} ${v}`).join(", ") }); },
  npc_take_damage: ({ name }) => { const tok = findToken(name); npcOnly(tok, "taking damage"); if (!pendingDamage(tok)) throw new Error(`No damage aimed at ${tok.name} is waiting: the attacker rolls the damage first.`); return t("MTA20.CoGM.Title.NpcTakeDamage", { name: tok.name }); },
  npc_resist: ({ name }) => { const tok = findToken(name); npcOnly(tok, "resisting"); const p = pendingStatus(tok); if (!p) throw new Error(`No status is waiting for ${tok.name} to resist.`); return t("MTA20.CoGM.Title.NpcResist", { name: tok.name, status: p.data.status }); },
  npc_defend: ({ name, defence = "dodge", when = "now" }) => { const tok = findToken(name); npcOnly(tok, "defending"); notStunned(tok, "defending"); checkDefence(tok, String(defence).toLowerCase(), when); return t(when === "hold" ? "MTA20.CoGM.Title.NpcHold" : "MTA20.CoGM.Title.NpcDefend", { name: tok.name, defence }); }
};
