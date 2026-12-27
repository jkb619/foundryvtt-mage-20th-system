/**
 * The co-GM and the dice: a roll request a player clicks, and (level 2 and up) an NPC's trait rolls, attacks and damage.
 */
import { traitChoices, resolveTrait, rollAttack, powerAsWeapon, rollDamage } from "../../dice/rolls.mjs";
import { rollPool } from "../../dice/pool.mjs";
import { hungSpellPenalty } from "../../dice/conditions.mjs";
import { esc, findActor, findToken, npcOnly, notStunned, notAborted, diceWord } from "./common.mjs";
import { t } from "../../i18n.mjs";
import { approach, planApproach, needsTouch } from "./reach.mjs";
import { MTA } from "../../config.mjs";
import { checkTraitDifficulty, difficultySource } from "../../rules/guardrails.mjs";

/** A trait's English name (the AI names traits in English, whatever the interface language). */
function enLabel(c) {
  const E = MTA.en ?? MTA, [kind, k] = String(c.key).split(".");
  if (kind === "attribute") return E.attributeLabels?.[k];
  if (kind === "ability") return E.abilityLabels?.[k];
  if (kind === "sphere") return E.sphereLabels?.[k];
  return { arete: "Arete", willpower: "Willpower", rage: "Rage", gnosis: "Gnosis" }[kind];
}

/* -------------------------------------------- */
/*  Checks shared by drafting and posting       */
/* -------------------------------------------- */

/**
 * A roll request's character, traits and numbers, checked (throws a clear error when something is wrong).
 * The difficulty is the system's: the standard difficulty for the traits (6, or 8 for Destiny and Past Lives) plus
 * the circumstances the AI named (modifiers), checked against the AI's own number; diffNote says when they differ.
 * A difficulty the Storyteller typed into the draft (st_difficulty) is theirs and is kept as it is.
 */
/**
 * In a fight a player attacks, casts and defends from their own sheet (the attack, Cast Magick and defence windows apply
 * the fight's rules: range, cover, wounds, the turn's split): a request for one of those rolls is refused.
 */
function fightRollGuard(actor, chosen) {
  const c = game.combat;
  if (!c?.started || !actor?.hasPlayerOwner || !c.combatants.some(x => x.actor?.uuid === actor.uuid || x.actorId === actor.id)) return;
  const fighting = /^(brawl|melee|firearms|archery|do|martial ?arts|dodge|arete|enlightenment)$/i;
  const combat = chosen.find(x => fighting.test(String(x?.key ?? "").split(".").pop()) || fighting.test(String(x?.label ?? "").trim()) || fighting.test(enLabel(x) ?? ""));
  if (combat) throw new Error(`${actor.name} is in the fight: attacks, spells and defences are rolled from their own sheet (the attack, Cast Magick or defence window), not requested. Wait for their roll.`);
}

export function prepareRoll({ character, traits = [], difficulty = 6, successes_needed = 1, reason = "", dice = 0, dice_reason = "", modifiers = [], source = "", st_difficulty = false }) {
  const { actor } = findActor(character);
  const tc = traitChoices(actor);
  const choices = [...tc.attrs, ...tc.abil, ...tc.other];
  const pick = t => {
    const q = String(t ?? "").trim().toLowerCase();
    const en = c => String(enLabel(c) ?? c.label).toLowerCase();
    return choices.find(c => c.key.toLowerCase() === q || c.label.toLowerCase() === q || en(c) === q || (c.key === "arete" && q === "enlightenment"))
      ?? choices.find(c => c.label.toLowerCase().startsWith(q) || en(c).startsWith(q));
  };
  const list = (Array.isArray(traits) ? traits : String(traits).split(/\s*\+\s*/)).filter(Boolean).slice(0, 2);
  if (!list.length) throw new Error("Name one or two traits to roll.");
  const chosen = list.map(t => { const c = pick(t); if (!c) throw new Error(`${actor.name} has no trait called "${t}".`); return c; });
  const guard = checkTraitDifficulty({ traits: chosen.map(c => `${c.key} ${c.label} ${enLabel(c) ?? ""}`), modifiers, claimed: difficulty });
  const mine = !!st_difficulty;
  const diff = mine ? Math.max(2, Math.round(Number(difficulty) || 6)) : guard.diff;
  const need = Math.min(Math.max(Number(successes_needed) || 1, 1), 20);
  const bonus = Math.min(Math.max(Math.round(Number(dice) || 0), -10), 10);
  return { actor, chosen, diff, need, label: chosen.map(c => `${c.label} (${c.value})`).join(" + "),
    aiDifficulty: guard.claimed, diffNote: mine ? "" : guard.note, diffWhy: mine ? "" : guard.why, source: difficultySource(source),
    bonus, bonusText: bonus ? (dice_reason ? t("MTA20.CoGM.Dice.WithReason", { dice: diceWord(bonus), reason: dice_reason }) : diceWord(bonus)) : "",
    owners: game.users.filter(u => !u.isGM && actor.testUserPermission(u, "OWNER")), reason: String(reason ?? "") };
}

/** What the AI hears about the difficulty: the system's correction, and whether it was cited. */
function guardResult({ diffNote, source }) {
  return { ...(diffNote ? { difficultyNote: `${diffNote} The system's number is used.` } : {}),
    difficultySource: source?.cited ? source.label : "Judgement call (no source given): cite the Mage Reference or a book page from lookup_rule in source." };
}

/** An NPC's attacks: weapon items and natural-weapon powers (Bite, Claw...). */
function attacksOf(actor) {
  const out = actor.items.filter(i => i.type === "weapon").map(i => ({ name: i.name, weapon: i }));
  for (const p of actor.items.filter(i => i.type === "power")) { const w = powerAsWeapon(actor, p); if (w) out.push({ name: p.name, weapon: w }); }
  return out;
}

/**
 * An NPC with nothing to fight with (or that grabs something from the scene): bare hands (Brawl, Strength bashing), or
 * an improvised object used like a club (Melee, Strength +1 bashing). Kept on the NPC as a weapon item, so later turns
 * and the Storyteller see it.
 */
async function improvisedAttack(actor, object = "") {
  const obj = String(object ?? "").trim().slice(0, 40);
  const name = obj ? t("MTA20.CoGM.Improvised.Name", { object: obj }) : t("MTA20.CoGM.Improvised.BareHands");
  let w = actor.items.find(i => i.type === "weapon" && i.name === name);
  if (!w) [w] = await actor.createEmbeddedDocuments("Item", [{ name, type: "weapon", flags: { mta20: { improvised: true } }, system: obj
    ? { kind: "melee", ability: "melee", attribute: "dexterity", difficulty: 6, damage: { base: 1, strength: true, type: "bashing" }, equipped: true }
    : { kind: "brawl", ability: "brawl", attribute: "dexterity", difficulty: 6, damage: { base: 0, strength: true, type: "bashing" }, equipped: true } }]);
  return { name: w.name, weapon: w };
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

export const tools = {
  /** Ask a player to roll: a card in chat with a button that opens the roll for that character, filled in. */
  async request_roll(args) {
    const { actor, chosen, diff, need, label, owners, reason, bonus, bonusText, diffNote, source } = prepareRoll(args);
    fightRollGuard(actor, chosen);
    // A secret roll (mind reading, a private search): the card and the result go only to the player and the Storyteller.
    const secret = !!args.secret;
    const whisper = secret ? [...new Set([...owners.map(u => u.id), ...game.users.filter(u => u.isGM).map(u => u.id)])] : [];
    await ChatMessage.implementation.create({
      speaker: { alias: t("MTA20.Common.Storyteller") }, whisper,
      content: `<div class="mta-card mta-roll-request">${secret ? `<p class="mta-hint"><i class="fa-solid fa-user-secret"></i> ${t("MTA20.CoGM.Rolls.Private")}</p>` : ""}<p>${t(need > 1 ? "MTA20.CoGM.Rolls.RequestNeeded" : "MTA20.CoGM.Rolls.Request", { name: esc(actor.name), label: esc(label), difficulty: diff, n: need })}</p>`
        + `${bonusText ? `<p class="mta-roll-dice"><b>${esc(bonusText)}</b></p>` : ""}`
        + `${reason ? `<p><em>${esc(reason)}</em></p>` : ""}`
        + `${diffNote ? `<p class="mta-hint mta-guard-note"><i class="fa-solid fa-scale-balanced"></i> ${esc(diffNote)}</p>` : ""}`
        + `<button type="button" class="mta-chat-btn" data-mta-action="rollRequest" data-actor="${actor.uuid}" data-first="${chosen[0]?.key ?? ""}" data-second="${chosen[1]?.key ?? ""}" data-difficulty="${diff}" data-needed="${need}" data-dice="${bonus}"${secret ? ` data-secret="1"` : ""} data-hint="${esc([reason, bonusText].filter(Boolean).join(" · "))}"><i class="fa-solid fa-dice-d10"></i> ${t("MTA20.Common.Roll")}</button></div>`,
      flags: { mta20: { kind: "rollRequest", cogm: true } }
    });
    return { requested: true, secret, roll: label, difficulty: diff, ...guardResult({ diffNote, source }), successesNeeded: need, bonusDice: bonus, player: owners.map(u => u.name).join(", ") || "the Storyteller (no player owns this character)",
      note: "When the player rolls, the result appears in chat." };
  },

  /** A non-player character rolls traits (Perception + Alertness, Willpower...): rolled now, shown in chat. */
  async roll_for_npc({ name, traits = [], difficulty = 6, successes_needed = 1, reason = "", dice = 0, dice_reason = "", modifiers = [], source = "", st_difficulty = false }) {
    const { actor } = findActor(name);
    if (actor.hasPlayerOwner) throw new Error(`${actor.name} is a player's character: use request_roll.`);
    const r0 = prepareRoll({ character: actor.name, traits, difficulty, successes_needed, reason, dice, dice_reason, modifiers, source, st_difficulty });
    const parts = r0.chosen.map(c => { const t = resolveTrait(actor, c.key); return { label: t.label || c.label, value: t.value ?? c.value }; });
    const penalty = actor.system.woundPenalty ?? 0;
    const pool = Math.max(0, parts.reduce((n, p) => n + p.value, 0) + penalty + r0.bonus);
    const r = await rollPool({ actor, title: reason || r0.label, subtitle: `${r0.label}${r0.bonusText ? ` · ${r0.bonusText}` : ""}${penalty ? ` · ${t("MTA20.CoGM.Rolls.Wounds", { n: penalty })}` : ""}`, kind: "standard",
      // A sorcerer's hung spells weigh on all their rolls (M20 Sorcerer p. 15), on top of the difficulty the rules give.
      pool, difficulty: r0.diff + hungSpellPenalty(actor.system.hung?.length), needed: r0.need, flags: { cogm: true },
      extraHtml: r0.diffNote ? `<p class="mta-hint mta-guard-note"><i class="fa-solid fa-scale-balanced"></i> ${esc(r0.diffNote)}</p>` : "",
      parts: [...parts, ...(r0.bonus ? [{ label: dice_reason || t(r0.bonus > 0 ? "MTA20.CoGM.Rolls.Bonus" : "MTA20.CoGM.Rolls.Penalty"), value: r0.bonus }] : []), ...(penalty ? [{ label: t("MTA20.CoGM.Rolls.WoundsPart"), value: penalty }] : [])] });
    return { rolled: actor.name, roll: r0.label, pool, bonusDice: r0.bonus, difficulty: r.requestedDifficulty, ...guardResult(r0), successes: r.successes, outcome: r.outcome };
  },

  /** An NPC attacks a target with a weapon or natural attack: rolled now; the card offers defences and damage. */
  async npc_attack({ attacker, target, attack = "", called_shot = 0, cover = 0, shooter_cover = "none", dice = 0, mode = "single", improvised = "" }) {
    const atk = findToken(attacker);
    npcOnly(atk, "attacking"); notStunned(atk, "attacking"); notAborted(atk, "attacking");
    const tgt = findToken(target);
    // Nothing to fight with, or something grabbed from the scene: bare hands, or the object used like a club.
    const improv = !!String(improvised ?? "").trim() || !attacksOf(atk.actor).length, picked = improv ? null : pickAttack(atk.actor, attack);
    // Hand to hand (a melee or brawl weapon, bare hands, a grabbed object): next to the target first, if it can get there and still act.
    const moved = improv || needsTouch(picked.weapon) ? await approach(atk, tgt, "attack") : null;
    const a = improv ? await improvisedAttack(atk.actor, improvised) : picked;
    // Holding a defence this turn too: the attack goes through the turn tray, so the dice split (npc-actions.mjs).
    const { planned } = await import("./npc-actions.mjs");
    const r = await planned(atk.actor, o => rollAttack(atk.actor, a.weapon, { ...o, targets: [tgt], form: { called: Number(called_shot) || 0, cover: Number(cover) || 0, shooterId: ["flat", "moving", "wall", "head"].includes(shooter_cover) ? shooter_cover : "none", dice: Math.min(Math.max(Math.round(Number(dice) || 0), -10), 10),
      // A burst, full auto or spray (M20 pp. 418-420): the window's own fire modes, never bonus dice.
      mode: ["burst", "auto", "spray"].includes(mode) && a.weapon.system?.kind === "ranged" ? mode : "single" } }));
    if (!r) throw new Error("The attack wasn't rolled.");
    return { attacker: atk.name, target: tgt.name, attack: a.name, ...(moved ? { moved: `${moved.from} → ${moved.to}` } : {}), successes: r.successes, outcome: r.outcome,
      note: r.outcome === "success" ? "Hit: the chat card offers the target's defences and the damage roll." : "Missed." };
  },

  /** Roll damage for an NPC's latest attack, if it hit and its damage hasn't been rolled yet. */
  async roll_damage({ attacker }) {
    const tok = findToken(attacker);
    // A player rolls their own character's damage (the Damage button on their card).
    npcOnly(tok, "rolling their damage");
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
    const r = await rollDamage({ actor, pool: Number(d.pool) || 0, type: d.type, label: d.label, targets: d.targets ? d.targets.split(",") : [], auto: Number(d.auto) || 0, breakdown: d.breakdown ?? "", exchange: d.exchange ?? "", direct: true, onHit: d.onhit ?? "" });
    await m.setFlag("mta20", "damageRolled", true);
    return { rolled: `${d.pool} dice of ${d.type} damage`, successes: r?.successes ?? null, note: "The damage card lets the target soak and apply it." };
  },
};

/** What each roll tool would do, checked, for its draft. */
export const checks = {
  request_roll: args => { const r = prepareRoll(args); fightRollGuard(r.actor, r.chosen); return t(r.bonus ? "MTA20.CoGM.Title.RequestRollDice" : "MTA20.CoGM.Title.RequestRoll", { name: r.actor.name, label: r.label, dice: r.bonus ? diceWord(r.bonus) : "", difficulty: r.diff }); },
  roll_for_npc: args => { const { actor } = findActor(args.name); if (actor.hasPlayerOwner) throw new Error(`${actor.name} is a player's character: use request_roll.`); const r = prepareRoll({ ...args, character: actor.name }); return t(r.bonus ? "MTA20.CoGM.Title.NpcRollDice" : "MTA20.CoGM.Title.NpcRoll", { name: actor.name, label: r.label, dice: r.bonus ? diceWord(r.bonus) : "", difficulty: r.diff }); },
  npc_attack: ({ attacker, target, attack, dice = 0, mode = "single", improvised = "" }) => { const atk = findToken(attacker); npcOnly(atk, "attacking"); notStunned(atk, "attacking"); notAborted(atk, "attacking"); const tgt = findToken(target); const b = Math.round(Number(dice) || 0);
    const improv = !!String(improvised ?? "").trim() || !attacksOf(atk.actor).length, plan = improv || needsTouch(pickAttack(atk.actor, attack).weapon) ? planApproach(atk, tgt, "attack") : null;
    const title = t(b ? "MTA20.CoGM.Title.NpcAttackDice" : "MTA20.CoGM.Title.NpcAttack", { attacker: atk.name, target: tgt.name, attack: `${String(improvised ?? "").trim() ? t("MTA20.CoGM.Improvised.Name", { object: String(improvised).trim().slice(0, 40) }) : attacksOf(atk.actor).length ? pickAttack(atk.actor, attack).name : t("MTA20.CoGM.Improvised.BareHands")}${["burst", "auto", "spray"].includes(mode) ? `, ${mode}` : ""}`, dice: b ? diceWord(b) : "" });
    return plan ? t("MTA20.CoGM.Title.MovesFirst", { name: atk.name, target: tgt.name, yards: plan.yards, then: title }) : title; },
  roll_damage: ({ attacker }) => { const tok = findToken(attacker); npcOnly(tok, "rolling their damage"); return t("MTA20.CoGM.Title.RollDamage", { name: tok.name }); },
};
