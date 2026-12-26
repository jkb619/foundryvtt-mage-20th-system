/**
 * The co-GM's NPCs beyond weapon attacks (level 2 and up, drafted like the others): using an item (a Wonder that casts
 * with its own Arete, a Periapt or Matrix, a Fetish, equipment that causes a status), casting an Effect (a mage NPC),
 * and defending (holding a dodge, block, parry or countermagick for the turn, or rolling one against the latest attack
 * or Effect aimed at them). Everything goes through the same rules and chat cards as a player's.
 */
import { castMagick, useWonder, chartLevels } from "../../dice/cast.mjs";
import * as Turn from "../../dice/turn.mjs";
import { onDefend } from "../../dice/combat.mjs";
import { offerStatus } from "../../dice/status-resist.mjs";
import { findToken, npcOnly, notStunned } from "./common.mjs";
import { t } from "../../i18n.mjs";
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
 * A healing Effect that worked (heal: true): its targets heal by the Base Damage chart (M20 p. 434), as the card's Heal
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
    const tok = findToken(name); npcOnly(tok, "using items"); notStunned(tok, "using items");
    const it = pickItem(tok.actor, item);
    const tgts = list(targets).map(findToken);
    if (it.type === "gear") {
      if (!tgts.length) throw new Error(`Name who ${it.name} is used on.`);
      const s = it.system, source = t("MTA20.Combat.Damage.Source", { name: tok.name, label: it.name });
      for (const tg of tgts) await offerStatus(tg.actor, s.status, { resist: s.statusResist ?? "", difficulty: s.statusDiff ?? 7, source, delivery: s.delivery ?? "" });
      return { used: it.name, on: tgts.map(x => x.name), note: s.statusResist ? "Each target may resist it: the card offers the roll." : "Applied." };
    }
    const w = it.system;
    if (w.arete > 0 && !["periapt", "matrix", "fetish"].includes(w.kind)) {
      if (tok.actor.type !== "mage") throw new Error(`${tok.name} isn't a mage: this system lets only mages fire a Wonder's Effect so far.`);
      const r = await planned(tok.actor, o => castMagick(tok.actor, { wonder: it, ...o, targets: tgts, form: { effect: String(effect ?? "") } }));
      if (!r) throw new Error(`${it.name} wasn't used.`);
      const healed = heal ? await healTargets(r, tgts, w.spheres?.life ?? 0) : null;
      return { used: it.name, arete: w.arete, targets: tgts.map(x => x.name), successes: r.successes, outcome: r.outcome, ...(healed ? { healed } : {}),
        note: r.outcome === "success" ? "The card shows what it does; damage or healing buttons are there when it has successes for them, and a target holding countermagick can answer it." : "It didn't work." };
    }
    // A Periapt or Matrix gives up its Quintessence, a Fetish wakes its spirit: the same as a player pressing Use.
    await useWonder(tok.actor, it, { direct: true });
    return { used: it.name, note: "Done as a player's Use would (a window may ask the Storyteller how much)." };
  },

  /** A mage NPC casts an Effect: the Spheres and style given, rolled with the system's casting rules. */
  async npc_cast({ name, spheres = {}, style = "coincidental", effect = "", targets = [], no_instruments = false, rote = "", heal = false }) {
    const tok = findToken(name); npcOnly(tok, "casting"); notStunned(tok, "casting");
    if (tok.actor.type !== "mage") throw new Error(`${tok.name} isn't a mage. Use npc_use_item for a Wonder, or roll_for_npc.`);
    const roteItem = rote ? tok.actor.items.find(i => i.type === "rote" && i.name.toLowerCase().includes(String(rote).toLowerCase())) : null;
    if (rote && !roteItem) throw new Error(`${tok.name} has no rote called "${rote}".`);
    const lv = sphereLevels(spheres);
    if (!roteItem && !Object.values(lv).some(v => v > 0)) throw new Error("Give the Spheres the Effect uses, e.g. {\"forces\": 2}.");
    const tgts = list(targets).map(findToken);
    const r = await planned(tok.actor, o => castMagick(tok.actor, { rote: roteItem, ...o, targets: tgts, form: { spheres: lv, style, effect: String(effect ?? ""), noInstruments: !!no_instruments } }));
    if (!r) throw new Error("The casting wasn't rolled.");
    const healed = heal ? await healTargets(r, tgts, roteItem ? (roteItem.system.spheres?.life ?? 0) : (lv.life ?? 0)) : null;
    return { caster: tok.name, successes: r.successes, outcome: r.outcome, targets: tgts.map(x => x.name), ...(healed ? { healed } : {}),
      note: r.outcome === "botch" ? "Botched: the card shows the Paradox." : "The card shows the result and any damage, healing or countermagick buttons." };
  },

  /** An NPC defends: hold a defence for the turn (when), or roll one now against the latest attack or Effect aimed at it. */
  async npc_defend({ name, defence = "dodge", when = "now" }) {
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
    await onDefend(card.data, attacker, { auto: true });
    const res = [...game.messages.contents].reverse().find(m => m.getFlag("mta20", "kind") === "defence" && m.getFlag("mta20", "attack") === card.data.attack);
    const d = res?.getFlag("mta20", "defence");
    return { defended: type, blocked: d?.blocked ?? null, left: d?.left ?? null, note: d ? (d.left > 0 ? `${d.left} of the ${d.magick ? "Effect's" : "attack's"} successes still land.` : "All of it cancelled.") : "Rolled." };
  }
};

export const checks = {
  npc_use_item: ({ name, item, targets = [] }) => { const tok = findToken(name); npcOnly(tok, "using items"); notStunned(tok, "using items"); const it = pickItem(tok.actor, item); return t("MTA20.CoGM.Title.NpcUseItem", { name: tok.name, item: it.name, targets: list(targets).map(x => findToken(x).name).join(", ") || "—" }); },
  npc_cast: ({ name, spheres = {}, rote = "" }) => { const tok = findToken(name); npcOnly(tok, "casting"); notStunned(tok, "casting"); const lv = sphereLevels(spheres); return t("MTA20.CoGM.Title.NpcCast", { name: tok.name, effect: rote || Object.entries(lv).filter(([, v]) => v).map(([k, v]) => `${MTA.sphereLabels?.[k] ?? k} ${v}`).join(", ") }); },
  npc_defend: ({ name, defence = "dodge", when = "now" }) => { const tok = findToken(name); npcOnly(tok, "defending"); notStunned(tok, "defending"); checkDefence(tok, String(defence).toLowerCase(), when); return t(when === "hold" ? "MTA20.CoGM.Title.NpcHold" : "MTA20.CoGM.Title.NpcDefend", { name: tok.name, defence }); }
};
