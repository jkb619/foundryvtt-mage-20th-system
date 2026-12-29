/**
 * Rules that sit around the ordinary rolls (M20 Chapters Eight and Nine):
 *  - Hand-to-hand maneuvers (pp. 420-423, 447-448): pick one and it rolls as an attack with the chart's traits, difficulty,
 *    damage and effect (knocked down, held, stunned, blinded), which the card can apply to the target.
 *  - Ambush (p. 416): Dexterity + Stealth (+ Arcane) against the target's Perception + Alertness; the net successes become
 *    extra dice on the free attack.
 *  - Resisted rolls (p. 390) and teamwork (p. 391): "Resist" and "Join in" buttons on roll cards.
 *  - Environmental hazards (pp. 437-441, charts pp. 454-455): fire, electricity, falls, ramming, explosions, suffocation.
 */
import { MTA } from "../config.mjs";
import { t, hasT } from "../i18n.mjs";
import { hungSpellPenalty } from "./conditions.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const R = () => game.mta20.rolls;
/** A damage type as a lower-case word ("lethal"); an unknown type as it is. */
const dmgWord = type => hasT(`MTA20.Combat.DamageWord.${type}`) ? t(`MTA20.Combat.DamageWord.${type}`) : type;

/* -------------------------------------------- */
/*  Maneuvers                                   */
/* -------------------------------------------- */

/** attr/abil: trait keys; base: damage dice on top of Strength (str: Strength counts); noDamage: no damage roll; effect: a status on a hit. */
export const MANEUVERS = [
  { id: "punch", attr: "dexterity", abil: "brawl", diff: 6, str: true, base: 0, type: "bashing" },
  { id: "kick", attr: "dexterity", abil: "brawl", diff: 7, str: true, base: 1, type: "bashing" },
  { id: "grapple", attr: "strength", abil: "brawl", diff: 6, str: false, base: 0, type: "bashing", effect: "restrain" },
  { id: "crush", attr: "strength", abil: "brawl", diff: 6, str: true, base: 0, type: "bashing", effect: "restrain" },
  // A sweep knocks the target down and does no damage: the fall doesn't hurt (M20 p. 422; chart note #3, p. 448).
  { id: "sweep", attr: "dexterity", abil: "brawl", diff: 8, str: false, base: 0, type: "bashing", noDamage: true, effect: "prone" },
  // Tackle (M20 p. 421, note 4): both roll Dexterity + Athletics to stay up, the attacker at 6, the target at 6 + the attack's successes (max 10).
  { id: "tackle", attr: "dexterity", abil: "brawl", diff: 7, str: true, base: 0, type: "bashing", effect: "prone", resist: "attribute.dexterity+ability.athletics", resistDiff: 6, resistPlusSuccesses: true, selfFall: 6 },
  { id: "disarm", attr: "dexterity", abil: "melee", diff: 7, str: true, base: 0, type: "bashing" },
  { id: "disarmHand", attr: "dexterity", abil: "brawl", diff: 8, str: true, base: -1, type: "bashing" },
  { id: "bite", attr: "dexterity", abil: "brawl", diff: 5, str: true, base: 1, type: "bashing" },
  { id: "claw", attr: "dexterity", abil: "brawl", diff: 6, str: true, base: 1, type: "lethal" },
  // Dirty fighting (M20 pp. 422-423): Brawl 3 and a reason to know it.
  { id: "headbutt", attr: "dexterity", abil: "brawl", diff: 6, str: true, base: 1, type: "bashing", dirty: true },
  { id: "haymaker", attr: "dexterity", abil: "brawl", diff: 7, str: true, base: 2, type: "bashing", dirty: true, effect: "prone" },
  { id: "lowblow", attr: "dexterity", abil: "brawl", diff: 7, str: true, base: 0, type: "bashing", dirty: true, effect: "stun", resist: "attribute.stamina", resistDiff: 8 },
  { id: "bodyslam", attr: "dexterity", abil: "brawl", diff: 6, str: true, base: 2, type: "bashing", dirty: true },
  { id: "curbstomp", attr: "strength", abil: "brawl", diff: 6, str: true, base: 2, type: "lethal", dirty: true },
  { id: "pistolwhip", attr: "dexterity", abil: "melee", diff: 7, str: true, base: 2, type: "lethal", dirty: true },
  { id: "blinding", attr: "dexterity", abil: "subterfuge", diff: 9, str: false, base: 0, type: "bashing", dirty: true, effect: "blind" },
  // Martial Arts maneuvers (M20 pp. 424-426, chart p. 449): min is the Minimum Ability in Martial Arts (Do counts dot for dot,
  // p. 426); the chart's specials ride on the card's note.
  { id: "maCounterThrow", attr: "dexterity", abil: "martialarts", diff: 6, str: false, base: 0, type: "bashing", noDamage: true, ma: 1, style: "soft" },
  { id: "maDeathStrike", attr: "dexterity", abil: "martialarts", diff: 5, str: true, base: 2, type: "lethal", ma: 3, style: "hard" },
  { id: "maDeflectingBlock", attr: "dexterity", abil: "martialarts", diff: 6, str: false, base: 0, type: "bashing", noDamage: true, ma: 2, style: "soft" },
  { id: "maDisarm", attr: "dexterity", abil: "martialarts", diff: 7, str: true, base: 0, type: "bashing", ma: 3, style: "any" },
  { id: "maDragonTail", attr: "dexterity", abil: "martialarts", diff: 8, str: false, base: 0, type: "bashing", noDamage: true, effect: "prone", ma: 1, style: "hard" },
  { id: "maElbowKnee", attr: "dexterity", abil: "martialarts", diff: 5, str: true, base: 1, type: "bashing", ma: 1, style: "any" },
  { id: "maFlyingKick", attr: "dexterity", abil: "martialarts", diff: 7, str: true, base: 2, type: "bashing", ma: 1, style: "hard" },
  { id: "maHardStrike", attr: "dexterity", abil: "martialarts", diff: 5, str: true, base: 1, type: "bashing", ma: 1, style: "hard" },
  { id: "maSoftStrike", attr: "dexterity", abil: "martialarts", diff: 6, str: true, base: 1, type: "bashing", ma: 1, style: "soft" },
  { id: "maJointLock", attr: "dexterity", abil: "martialarts", diff: 5, str: false, base: 0, type: "lethal", noDamage: true, ma: 2, style: "any" },
  { id: "maNerveStrike", attr: "dexterity", abil: "martialarts", diff: 7, str: true, base: 3, type: "bashing", effect: "stun", resist: "attribute.stamina", resistDiff: 8, ma: 3, style: "any" },
  { id: "maSnakeStepHard", attr: "dexterity", abil: "martialarts", diff: 6, str: false, base: 0, type: "bashing", noDamage: true, ma: 1, style: "hard" },
  { id: "maSnakeStepSoft", attr: "dexterity", abil: "martialarts", diff: 5, str: false, base: 0, type: "bashing", noDamage: true, ma: 1, style: "soft" },
  { id: "maSnapKick", attr: "dexterity", abil: "martialarts", diff: 5, str: true, base: 1, type: "bashing", ma: 1, style: "hard" },
  { id: "maSpinningKick", attr: "dexterity", abil: "martialarts", diff: 6, str: true, base: 3, type: "bashing", ma: 2, style: "hard" },
  { id: "maThrowHard", attr: "dexterity", abil: "martialarts", diff: 7, str: true, base: 0, type: "bashing", effect: "prone", ma: 2, style: "hard" },
  { id: "maThrowSoft", attr: "dexterity", abil: "martialarts", diff: 6, str: true, base: 0, type: "bashing", effect: "prone", ma: 2, style: "soft" },
  { id: "maThunderKick", attr: "dexterity", abil: "martialarts", diff: 7, str: true, base: 3, type: "bashing", ma: 3, style: "hard" },
  { id: "maVitalStrike", attr: "dexterity", abil: "martialarts", diff: 7, str: true, base: 0, type: "lethal", ma: 2, style: "hard" },
  { id: "maWitheringGrasp", attr: "dexterity", abil: "martialarts", diff: 7, str: true, base: 0, type: "bashing", ma: 3, style: "soft" },
  // Special Do techniques (M20 pp. 428-430): one for each dot of Do past the first, so only from Do 2. Kiaijutsu, Iron Shirt,
  // Ten Thousand Weapons and Weapon Art change other rolls rather than being an attack: the Storyteller applies them.
  { id: "doArrowCutting", attr: "dexterity", abil: "do", diff: 7, str: false, base: 0, type: "bashing", noDamage: true, doTech: true },
  { id: "doArrowCatch", attr: "dexterity", abil: "do", diff: 9, str: false, base: 0, type: "bashing", noDamage: true, doTech: true },
  { id: "doHurricaneThrow", attr: "dexterity", abil: "do", diff: 8, str: true, base: 3, type: "bashing", effect: "prone", doTech: true },
  { id: "doPlumFlower", attr: "dexterity", abil: "do", diff: 6, str: false, base: 0, type: "bashing", noDamage: true, doTech: true },
  { id: "doSoftFist", attr: "dexterity", abil: "do", diff: 7, str: false, base: 0, type: "bashing", noDamage: true, doTech: true },
  { id: "doTyphoonKick", attr: "dexterity", abil: "do", diff: 8, str: true, base: 5, type: "lethal", doTech: true }
];
/** The maneuvers with a note under the card. */
const NOTED = new Set(["grapple", "crush", "sweep", "tackle", "disarm", "disarmHand", "bite", "headbutt", "haymaker", "lowblow", "bodyslam", "curbstomp", "blinding"]);
for (const m of MANEUVERS) if (m.ma || m.doTech) NOTED.add(m.id);
for (const m of MANEUVERS) {
  const k = `MTA20.Combat.Maneuver.${m.id}`;
  Object.defineProperty(m, "label", { get: () => t(`${k}.Label`), enumerable: true });
  if (NOTED.has(m.id)) Object.defineProperty(m, "note", { get: () => t(`${k}.Note`), enumerable: true });
}

/** A status effect set by a maneuver, by name: MTA20.Combat.Status.<id> (prone, restrain, stun, blind). */
const statusName = id => t(`MTA20.Combat.Status.${id}`);

/** A weapon-shaped stand-in for a maneuver, for the attack roll. damage.none: a hit does no damage (a sweep). */
export function maneuverWeapon(m) {
  return { name: m.label, uuid: "", system: { kind: "brawl", attribute: m.attr, ability: m.abil, difficulty: m.diff,
    damage: { base: Math.max(0, m.base), strength: m.str, type: m.type, ...(m.noDamage ? { none: true } : {}) },
    damageText: m.noDamage ? t("MTA20.Combat.ManeuverText.NoDamage")
      : m.str ? t(m.base > 0 ? "MTA20.Combat.WeaponDamage.StrPlus" : "MTA20.Combat.WeaponDamage.Str", { base: m.base, type: dmgWord(m.type) })
      : `${m.base > 0 ? ` + ${m.base}` : ""} ${dmgWord(m.type)}`, clip: 0, ammo: 0, rate: 1, equipped: true }, update: async () => {} };
}

/** Pick a maneuver and attack with it. */
export async function openManeuver(actor) {
  const brawl = actor.system.abilities?.brawl?.value ?? 0;
  const { doRating, martialArts } = await import("../rules/do.mjs");
  const doDots = doRating(actor), maDots = Math.max(martialArts(actor), doDots);
  const cap = k => k[0].toUpperCase() + k.slice(1);
  const dmg = m => {
    if (m.noDamage) return t("MTA20.Combat.ManeuverText.NoDamage");
    const type = dmgWord(m.type);
    if (!m.str) return ` ${type}`;
    return m.base > 0 ? t("MTA20.Combat.ManeuverText.StrPlus", { base: m.base, type }) : m.base < 0 ? t("MTA20.Combat.ManeuverText.StrMinusDie", { type }) : t("MTA20.Combat.WeaponDamage.Str", { type });
  };
  const opt = m => `<option value="${m.id}">${t("MTA20.Combat.ManeuverText.Option", { label: esc(m.label), attr: MTA.attributeLabels[m.attr] ?? cap(m.attr), abil: MTA.abilityLabels[m.abil] ?? cap(m.abil), diff: m.diff, damage: dmg(m) })}</option>`;
  const content = `<form class="mta-roll-form"><label>${t("MTA20.Combat.ManeuverText.Field")} <select name="m"><optgroup label="${t("MTA20.Combat.ManeuverText.General")}">${MANEUVERS.filter(m => !m.dirty && !m.ma && !m.doTech).map(opt).join("")}</optgroup>
    <optgroup label="${t(brawl < 3 ? "MTA20.Combat.ManeuverText.DirtyNotYet" : "MTA20.Combat.ManeuverText.Dirty")}">${MANEUVERS.filter(m => m.dirty).map(opt).join("")}</optgroup>
    <optgroup label="${t("MTA20.Combat.ManeuverText.MartialArts")}">${MANEUVERS.filter(m => m.ma).map(m => opt(m).replace("</option>", ` · ${t("MTA20.Combat.ManeuverText.MinMA", { n: m.ma, style: t(`MTA20.Combat.ManeuverText.Style.${m.style}`) })}</option>`)).join("")}</optgroup>
    ${doDots >= 2 ? `<optgroup label="${t("MTA20.Combat.ManeuverText.DoTechniques")}">${MANEUVERS.filter(m => m.doTech).map(opt).join("")}</optgroup>` : ""}</select></label>
    <p class="mta-hint">${t("MTA20.Combat.ManeuverText.Hint")}</p></form>`;
  const id = await foundry.applications.api.DialogV2.prompt({ window: { title: t("MTA20.Combat.ManeuverText.Title", { name: actor.name }), icon: "fa-solid fa-hand-fist" }, classes: ["mta20", "mta-dialog"], content,
    ok: { label: "MTA20.Combat.ManeuverText.Choose", icon: "fa-solid fa-hand-fist", callback: (_e, b) => b.form.elements.m.value }, rejectClose: false });
  const m = MANEUVERS.find(x => x.id === id);
  if (!m) return;
  if (m.dirty && brawl < 3) ui.notifications.warn(t("MTA20.Combat.ManeuverText.DirtyWarn"));
  // Do allows any martial arts maneuver with a dot of Do for each dot of Martial Arts it needs, but no dirty fighting (M20 p. 426).
  if (m.ma && maDots < m.ma) ui.notifications.warn(t("MTA20.Combat.ManeuverText.MinWarn", { name: m.label, n: m.ma }));
  return R().rollAttack(actor, maneuverWeapon(m), { maneuver: m });
}

/** Lines and buttons a maneuver adds to the attack card after a hit. */
export function maneuverAfterHit(m, targets, { successes = 1, attacker = "" } = {}) {
  const lines = [];
  if (m.note) lines.push(`<li class="mta-note"><b>${esc(m.label)}:</b> ${esc(m.note)}</li>`);
  // The target's roll to resist (a Tackle's grows with the attack's successes, up to 10).
  const diff = m.resist ? Math.min(10, (m.resistDiff ?? 7) + (m.resistPlusSuccesses ? num(successes, 1) : 0)) : "";
  const buttons = m.effect && targets.length ? [{ action: "setStatus", label: t("MTA20.Combat.ManeuverText.ApplyStatus", { status: statusName(m.effect) }), icon: "fa-solid fa-person-falling",
    tooltip: t("MTA20.Combat.ManeuverText.ApplyStatusTooltip"), data: { status: m.effect, targets: targets.join(","), resist: m.resist ?? "", difficulty: diff, source: m.label ?? "" } }] : [];
  // A Tackle can bring the attacker down too: their own roll at 6.
  if (m.selfFall && attacker) buttons.push({ action: "setStatus", label: t("MTA20.Combat.ManeuverText.SelfFall"), icon: "fa-solid fa-person-falling-burst",
    data: { status: m.effect, targets: attacker, resist: m.resist ?? "", difficulty: m.selfFall, source: m.label ?? "" } });
  return { html: lines.length ? `<ul class="mta-card-lines">${lines.join("")}</ul>` : "", buttons };
}

/** Card button: set a status on the targets. */
export async function setStatusOn(b) {
  for (const uuid of String(b.targets || "").split(",").filter(Boolean)) {
    const doc = await fromUuid(uuid); const actor = doc?.actor ?? doc;
    if (!actor?.isOwner) { ui.notifications.warn(doc?.name ? t("MTA20.Combat.ManeuverText.SetOwnerOnly", { name: doc.name }) : t("MTA20.Combat.ManeuverText.SetOwnerOnlyUnknown")); continue; }
    // A status the victim may resist (a Sweep: Dexterity + Athletics to keep their feet): the card offers the roll first.
    if (b.resist) { const SR = await import("./status-resist.mjs"); await SR.offerStatus(actor, b.status, { resist: b.resist, difficulty: num(b.difficulty, 7), source: b.source ?? "" }); continue; }
    await actor.toggleStatusEffect(b.status, { active: true });
  }
}

/* -------------------------------------------- */
/*  Ambush                                      */
/* -------------------------------------------- */

/** Ambush (M20 p. 416): the attacker's stealth against the target's alertness; spare successes are extra attack dice. */
export async function rollAmbush(actor) {
  const target = [...game.user.targets][0];
  if (!target?.actor) return ui.notifications.warn(t("MTA20.Combat.Ambush.NoTarget"));
  const arcane = actor.items.find(i => i.type === "background" && /^arcane|^cloaking/i.test(i.name))?.system.value ?? 0;
  const atk = await R().rollTrait(actor, { first: "attribute.dexterity", second: "ability.stealth", dice: arcane, diceLabel: t("MTA20.Combat.Ambush.Arcane"), title: t("MTA20.Combat.Ambush.Title"), direct: true,
    hint: t(arcane ? "MTA20.Combat.Ambush.HintArcane" : "MTA20.Combat.Ambush.Hint", { name: target.name, n: arcane }) });
  if (!atk) return;
  const T = target.actor;
  const per = (T.system.attributes?.perception?.value ?? 0) + (T.system.abilities?.alertness?.value ?? 0);
  const def = await R().rollPool({ actor: T, title: t("MTA20.Combat.Ambush.Spotting"), subtitle: `${MTA.attributeLabels.perception} + ${MTA.abilityLabels.alertness}`, pool: per, difficulty: 6 + hungSpellPenalty(T.system.hung?.length),
    parts: [{ label: MTA.attributeLabels.perception, value: T.system.attributes?.perception?.value ?? 0 }, { label: MTA.abilityLabels.alertness, value: T.system.abilities?.alertness?.value ?? 0 }] });
  const net = (atk.botch ? 0 : atk.successes) - (def.botch ? 0 : def.successes);
  let text;
  if (net > 0) { text = t("MTA20.Combat.Ambush.StrikesFirst", { name: esc(actor.name), n: net }); await actor.setFlag("mta20", "ambushDice", net); }
  else if (net === 0) text = t("MTA20.Combat.Ambush.Tie", { name: esc(actor.name), target: esc(target.name) });
  else text = t("MTA20.Combat.Ambush.Spotted", { target: esc(target.name) });
  return ChatMessage.implementation.create({ speaker: ChatMessage.implementation.getSpeaker({ actor }), content: `<div class="mta-card"><p>${t("MTA20.Combat.Ambush.Result", { a: atk.successes, d: def.successes, text })}</p></div>` });
}

/* -------------------------------------------- */
/*  Resisted rolls and teamwork                  */
/* -------------------------------------------- */

/** Whoever the clicking user is playing: a selected token, else their character. */
function myActor() { return canvas.tokens?.controlled[0]?.actor ?? game.user.character ?? null; }

/** Resist a roll on the card (M20 p. 390): the opponent's successes subtract from the first roll's. */
export async function resistRoll(message, b) {
  const me = myActor();
  if (!me) return ui.notifications.warn(t("MTA20.Combat.Resist.NoActor"));
  const r = await R().rollTrait(me, { difficulty: num(b.difficulty, 6), title: t("MTA20.Combat.Resist.Title", { title: b.title }), direct: true, hint: t("MTA20.Combat.Resist.Hint") });
  if (!r) return;
  const a = num(b.successes), d = r.botch ? 0 : r.successes, net = a - d;
  return ChatMessage.implementation.create({ content: `<div class="mta-card"><p>${t(net ? "MTA20.Combat.Resist.Win" : "MTA20.Combat.Resist.Tie", { who: esc(b.who), a, me: esc(me.name), d, winner: net > 0 ? esc(b.who) : esc(me.name), n: Math.abs(net) })}</p></div>` });
}

/** Join in (M20 p. 391): a helper rolls too and the successes are added together. */
export async function joinIn(message, b) {
  const me = myActor();
  if (!me) return ui.notifications.warn(t("MTA20.Combat.Team.NoActor"));
  const r = await R().rollTrait(me, { difficulty: num(b.difficulty, 6), title: t("MTA20.Combat.Team.Title", { title: b.title }), direct: true, hint: t("MTA20.Combat.Team.Hint") });
  if (!r) return;
  const team = foundry.utils.deepClone(message.getFlag("mta20", "team") ?? { total: num(b.successes), helpers: [] });
  team.helpers.push(r.botch ? t("MTA20.Combat.Team.HelperBotched", { name: me.name }) : `${me.name} ${r.successes}`);
  if (!r.botch) team.total += r.successes;
  const line = `<p class="mta-note">${t("MTA20.Combat.Team.Line", { n: team.total, helpers: esc(team.helpers.join(", ")) })}${r.botch ? ` ${t("MTA20.Combat.Team.Botch", { name: esc(me.name) })}` : ""}</p>`;
  const tpl = document.createElement("template"); tpl.innerHTML = message.content;
  tpl.content.querySelector("[data-team]")?.remove();
  (tpl.content.querySelector(".mta-extra") ?? tpl.content.firstElementChild).insertAdjacentHTML("beforeend", line.replace("<p ", "<p data-team "));
  if (message.isOwner || game.user.isGM) await message.update({ content: tpl.innerHTML, "flags.mta20.team": team });
  else ChatMessage.implementation.create({ content: line });
}

/* -------------------------------------------- */
/*  Hazards                                     */
/* -------------------------------------------- */

const H = k => t(`MTA20.Combat.Hazard.${k}`);
/** The Explosives chart (M20 p. 455): Blast Power (dice, or dice per pound / stick / half gallon: perUnit), damage type
 *  (lethal unless noted: #2 bashing, #3 aggravated), Blast Area in 10-foot steps, and the dodge difficulty (6 small, 8 large).
 *  The damage roll is difficulty 6 for a concussion blast, 4 for a ball of fire (Molotov, gasoline, a gas tank: p. 438). */
export const EXPLOSIVES = {
  concussion: { dice: 8, type: "bashing", area: "3", dodge: 6 },
  fragmentation: { dice: 12, type: "lethal", area: "3", dodge: 6 },
  molotov: { dice: 8, type: "aggravated", area: "2", dodge: 6, fire: true },
  ied: { dice: 8, max: 15, type: "lethal", area: "3-5", dodge: 8 },
  suicide: { dice: 10, max: 15, type: "lethal", area: "4-6", dodge: 8 },
  gasoline: { perUnit: 2, unit: "halfGallon", type: "aggravated", area: "3", dodge: 8, fire: true },
  gastank: { dice: 12, type: "aggravated", area: "5", dodge: 8, fire: true },
  carbomb: { dice: 20, type: "lethal", area: "5", dodge: 8 },
  truckbomb: { dice: 30, type: "lethal", area: "20", dodge: 8 },
  powder: { perUnit: 1, unit: "pound", type: "lethal", area: "1", dodge: 6 },
  dynamite: { perUnit: 6, unit: "stick", type: "lethal", area: "3-5", dodge: 8 },
  nitro: { perUnit: 3, unit: "pound", type: "lethal", area: "4", dodge: 8 },
  plastique: { perUnit: 1, unit: "pound", max: 20, type: "lethal", area: "1-6", dodge: 8 },
  rocket: { dice: 10, max: 15, type: "lethal", area: "3-6", dodge: 8 },
  artillery: { dice: 20, max: 30, type: "lethal", area: "10", dodge: 8 }
};
/** The Fire Damage and Electrocution charts (M20 p. 454): levels per turn by size or source; soak difficulty by heat. */
export const FIRE_SIZE = { torch: 1, bonfire: 2, inferno: 3 };
export const FIRE_HEAT = { candle: 3, campfire: 5, bunsen: 7, electrical: 8, chemical: 9, lava: 10 };
export const SHOCK = { minor: 2, major: 4, severe: 6, fatal: 8 };

/**
 * What a hazard does, by the book: { mode, pool?, levels?, type, soak, armorHalf, stamina?, stun, note }.
 *  - Fire (p. 437): each victim rolls Stamina at the heat's difficulty; a success means no damage that turn, a failure the
 *    fire's size in aggravated levels (half, rounded down, in flame-resistant protection).
 *  - Electrocution (pp. 438-439): the source's levels, suffered (no soak); bashing from a small battery-powered unit (a Taser,
 *    a car battery), lethal from an unlimited source (mains, a third rail, lightning); stunned a turn per level taken.
 *  - A fall (p. 440): 1 die of bashing per full 10 feet from 10 to 100; lethal past 100; 10 dice at most; aggravated onto
 *    something sharp; armour counts half (rounded down) unless it's made to cushion impact.
 *  - Ramming (p. 440): 1 die of bashing per 10 feet of speed; armour as usual.
 *  - An explosion (p. 455): the chart's Blast Power; lethal unless noted.
 *  - Suffocation or drowning (p. 441): 1 level a turn, automatic, not rolled or soaked; bashing (drowning may be lethal).
 *  - Starvation and thirst (pp. 435-436): a day without food is 1 bashing level, a day without water 1 lethal, never soaked.
 *    A Stamina roll puts off one day, at difficulty 6 on the first day and +1 for each day after; past 3 days a Stamina dot
 *    without food (1 day a dot without water) the damage comes without a roll. A Willpower point puts off a day of hunger,
 *    never of thirst.
 *  - Harsh weather (p. 435): truly dangerous conditions are 1 bashing level per interval unless a Stamina roll (gear adds
 *    1-3 dice, or takes them away) resists it, never soaked; deadly ones (vacuum, deep-sea pressure) 1 lethal level an
 *    interval; intense radiation 1 aggravated. Only Life magick protects against the last two.
 *  - A toxin (pp. 441-442; chart p. 442, with p. 456's extra entries): its rating in levels (bashing or lethal) unless a
 *    Stamina roll at its difficulty resists it; a botched drug roll is an overdose. Clouds can't be dodged.
 */
export function hazardPlan(f) {
  const n = (v, d = 0) => Math.max(0, Math.round(Number(v)) || d);
  switch (f.kind) {
    case "fire": { const levels = FIRE_SIZE[f.size] ?? 1, diff = FIRE_HEAT[f.heat] ?? 5;
      return { mode: "stamina", levels: f.resistant ? Math.floor(levels / 2) : levels, type: "aggravated", soak: false, stamina: diff, ref: "M20 pp. 437, 454" }; }
    case "shock": return { mode: "levels", levels: SHOCK[f.source] ?? 2, type: f.power === "battery" ? "bashing" : "lethal", soak: false, stun: true, ref: "M20 pp. 438-439, 454" };
    case "fall": { const ft = n(f.feet, 10), pool = Math.min(10, Math.floor(ft / 10));
      return { mode: "pool", pool, type: f.sharp ? "aggravated" : ft > 100 ? "lethal" : "bashing", soak: true, armorHalf: !f.impact, ref: "M20 p. 440" }; }
    case "ram": return { mode: "pool", pool: Math.floor(n(f.speed, 10) / 10), type: "bashing", soak: true, ref: "M20 p. 440" };
    case "explosive": { const e = EXPLOSIVES[f.explosive] ?? EXPLOSIVES.fragmentation;
      const pool = e.perUnit ? Math.min(e.max ?? 99, e.perUnit * Math.max(1, n(f.amount, 1))) : Math.min(e.max ?? e.dice, Math.max(e.dice, n(f.dice, e.dice)));
      return { mode: "pool", pool, difficulty: e.fire ? 4 : 6, type: e.type, soak: true, area: e.area, dodge: e.dodge, ref: "M20 pp. 438, 455" }; }
    case "suffocation": return { mode: "levels", levels: Math.max(1, n(f.turns, 1)), type: f.drowning ? "lethal" : "bashing", soak: false, ref: "M20 p. 441" };
    case "privation": { const water = f.need === "water", day = Math.max(1, n(f.day, 1));
      return { mode: "privation", water, day, perDot: water ? 1 : 3, difficulty: 5 + day, willpower: !water && !!f.wp, type: water ? "lethal" : "bashing", soak: false, ref: "M20 pp. 435-436" }; }
    case "weather": { const sev = WEATHER[f.severity] ? f.severity : "harsh";
      return { mode: "weather", severity: sev, intervals: Math.min(12, Math.max(1, n(f.intervals, 1))), gear: Math.max(-3, Math.min(3, Math.round(Number(f.gear)) || 0)),
        difficulty: Math.max(2, Math.min(10, n(f.diff, 6) || 6)), type: WEATHER[sev], roll: sev === "harsh", soak: false, ref: "M20 p. 435" }; }
    case "toxin": { const x = TOXINS[f.toxin] ?? TOXINS.alcohol;
      return { mode: "toxin", toxin: f.toxin in TOXINS ? f.toxin : "alcohol", levels: x.rating, difficulty: TOXIN_DIFF[x.rating], needed: x.rating === 7 ? 4 : 1,
        type: x.both && f.severe ? "lethal" : x.type, cloud: !!x.cloud, delivery: x.cloud ? "inhaled" : "", drug: !x.disease, soak: false, ref: x.ref ?? "M20 pp. 441-442" }; }
  }
  return null;
}

/** Harsh weather by severity (M20 p. 435): the damage type an interval. */
export const WEATHER = { harsh: "bashing", deadly: "lethal", radiation: "aggravated" };
/** The Toxins chart's difficulty by rating (M20 pp. 442, 456); rating 7 is difficulty 9 with a threshold of 3 (p. 388). */
export const TOXIN_DIFF = { 1: 6, 2: 7, 3: 7, 4: 8, 5: 8, 6: 9, 7: 9 };
/**
 * The Toxins chart (M20 p. 442). The back-of-chapter copy (p. 456) also lists Cocaine and Chlorine Gas, kept here; where the
 * two disagree (Tear Gas: 3 on p. 442, 1 on p. 456) p. 442 is used, the Storyteller's choice. both: (B/L), lethal when severe.
 */
export const TOXINS = {
  cold: { rating: 1, type: "bashing", disease: true }, chickenPox: { rating: 2, type: "bashing", disease: true }, foodPoisoning: { rating: 2, type: "bashing", disease: true },
  mrsa: { rating: 2, type: "lethal", disease: true }, influenza: { rating: 3, type: "bashing", disease: true }, cancerEarly: { rating: 3, type: "lethal", disease: true },
  pneumonia: { rating: 3, type: "lethal", disease: true }, hiv: { rating: 4, type: "lethal", disease: true }, leprosy: { rating: 4, type: "lethal", disease: true },
  cancerAdvanced: { rating: 4, type: "lethal", disease: true }, severeFlu: { rating: 5, type: "bashing", both: true, disease: true }, cholera: { rating: 5, type: "bashing", disease: true },
  cancerExtensive: { rating: 5, type: "lethal", disease: true }, plague: { rating: 6, type: "lethal", disease: true }, anthrax: { rating: 6, type: "lethal", disease: true },
  ebola: { rating: 7, type: "lethal", disease: true },
  alcohol: { rating: 1, type: "bashing" }, thc: { rating: 1, type: "bashing" }, cocaine: { rating: 1, type: "bashing", ref: "M20 pp. 441-442, 456" },
  meth: { rating: 2, type: "bashing" }, methanol: { rating: 2, type: "lethal" }, ptomaine: { rating: 3, type: "bashing" }, taintedWater: { rating: 3, type: "bashing" },
  tearGas: { rating: 3, type: "bashing", cloud: true }, belladonna: { rating: 3, type: "lethal" }, salmonella: { rating: 4, type: "bashing" }, ammonia: { rating: 4, type: "lethal" },
  fouledWater: { rating: 4, type: "bashing" }, bleach: { rating: 5, type: "lethal" }, industrialWaste: { rating: 5, type: "lethal" },
  chlorineGas: { rating: 5, type: "lethal", cloud: true, ref: "M20 pp. 441-442, 456" }, strongAcids: { rating: 6, type: "lethal" }, sarin: { rating: 7, type: "lethal" },
  cyanide: { rating: 7, type: "lethal" }, acidicSludge: { rating: 7, type: "lethal" }
};

const opt = (map, key, sel) => Object.keys(map).map(k => `<option value="${k}" ${k === sel ? "selected" : ""}>${H(`${key}.${k}`)}</option>`).join("");
const HAZARDS = {
  fire: () => `<label>${H("Fire.Size")} <select name="size">${opt(FIRE_SIZE, "Fire", "torch")}</select></label><label>${H("Fire.Heat")} <select name="heat">${opt(FIRE_HEAT, "Fire", "campfire")}</select></label>
    <label class="mta-check"><input type="checkbox" name="resistant"><span>${H("Fire.Resistant")}</span></label>`,
  shock: () => `<label>${H("Shock.Source")} <select name="source">${opt(SHOCK, "Shock", "minor")}</select></label>
    <label>${H("Shock.Power")} <select name="power"><option value="mains">${H("Shock.Mains")}</option><option value="battery">${H("Shock.Battery")}</option></select></label>`,
  fall: () => `<label>${H("Fall.Height")} <input type="number" name="feet" value="20" min="10" max="2000"></label><label class="mta-check"><input type="checkbox" name="sharp"><span>${H("Fall.Sharp")}</span></label>
    <label class="mta-check"><input type="checkbox" name="impact"><span>${H("Fall.Impact")}</span></label>`,
  ram: () => `<label>${H("Ram.Speed")} <input type="number" name="speed" value="30" min="10" max="500"></label>`,
  explosive: () => `<label>${H("Explosive.Type")} <select name="explosive">${opt(EXPLOSIVES, "Explosive", "fragmentation")}</select></label>
    <label data-tooltip="${H("Explosive.AmountTip")}">${H("Explosive.Amount")} <input type="number" name="amount" value="1" min="1" max="50"></label>
    <label data-tooltip="${H("Explosive.DiceTip")}">${H("Explosive.Dice")} <input type="number" name="dice" value="0" min="0" max="30"></label>`,
  suffocation: () => `<label>${H("Suffocation.Turns")} <input type="number" name="turns" value="1" min="1" max="20"></label><label class="mta-check"><input type="checkbox" name="drowning"><span>${H("Suffocation.Drowning")}</span></label>`,
  privation: () => `<label>${H("Privation.Need")} <select name="need"><option value="food">${H("Privation.Food")}</option><option value="water">${H("Privation.Water")}</option></select></label>
    <label data-tooltip="${H("Privation.DayTip")}">${H("Privation.Day")} <input type="number" name="day" value="1" min="1" max="60"></label>
    <label class="mta-check" data-tooltip="${H("Privation.WpTip")}"><input type="checkbox" name="wp"><span>${H("Privation.Wp")}</span></label>`,
  weather: () => `<label>${H("Weather.Severity")} <select name="severity">${opt(WEATHER, "Weather", "harsh")}</select></label>
    <label data-tooltip="${H("Weather.IntervalsTip")}">${H("Weather.Intervals")} <input type="number" name="intervals" value="1" min="1" max="12"></label>
    <label data-tooltip="${H("Weather.GearTip")}">${H("Weather.Gear")} <input type="number" name="gear" value="0" min="-3" max="3"></label>
    <label data-tooltip="${H("Weather.DiffTip")}">${H("Weather.Diff")} <input type="number" name="diff" value="6" min="2" max="10"></label>`,
  toxin: () => `<label>${H("Toxin.Which")} <select name="toxin"><optgroup label="${H("Toxin.Drugs")}">${Object.keys(TOXINS).filter(k => !TOXINS[k].disease).map(k => `<option value="${k}">${H(`Toxin.${k}`)} (${TOXINS[k].rating})</option>`).join("")}</optgroup>
    <optgroup label="${H("Toxin.Diseases")}">${Object.keys(TOXINS).filter(k => TOXINS[k].disease).map(k => `<option value="${k}">${H(`Toxin.${k}`)} (${TOXINS[k].rating})</option>`).join("")}</optgroup></select></label>
    <label class="mta-check" data-tooltip="${H("Toxin.SevereTip")}"><input type="checkbox" name="severe"><span>${H("Toxin.Severe")}</span></label>`
};

/**
 * Roll a hazard and apply it to the victims (actors), each by the book's own way for it. direct (the co-GM): an NPC's
 * rolls are made for it; a player's character still gets its own soak button or resist card, for its player to roll.
 */
export async function applyHazard(f, victims, { direct = false } = {}) {
  const plan = hazardPlan(f);
  if (!plan || !victims.length) return null;
  const pcRolls = v => direct && !!v.hasPlayerOwner;
  const uuidOf = v => v.getActiveTokens?.()[0]?.document?.uuid ?? v.uuid;
  const SRm = await import("./status-resist.mjs");
  /** A player's own Stamina roll on the resist card: fail it and take the levels (M20 pp. 435-442). */
  const staminaCard = (v, difficulty, levels, type, extra = {}) => SRm.offerStatus(v, "", { resist: "attribute.stamina", difficulty, source: H(`Kind.${f.kind}`), harm: `${levels}|${type}|0`, ...extra });
  const title = H(`Kind.${f.kind}`);
  const card = text => ChatMessage.implementation.create({ content: `<div class="mta-card mta-hazard"><h3><i class="fa-solid fa-fire"></i> ${esc(title)}</h3><p>${text}</p><p class="mta-ref"><em>${esc(plan.ref)}</em></p></div>`, flags: { mta20: { kind: "hazard", hazard: f.kind, plan } } });
  const out = [];
  if (plan.mode === "pool") {
    const r = plan.pool > 0 ? await R().rollPool({ title, subtitle: plan.ref, kind: "damage", pool: plan.pool, difficulty: plan.difficulty ?? 6, ignoreOnes: true, parts: [{ label: title, value: plan.pool }], flags: { hazard: f.kind } }) : { successes: 0 };
    if (plan.dodge) await card(t("MTA20.Combat.Hazard.Explosive.Note", { area: plan.area, dodge: plan.dodge }));
    for (const v of victims) {
      if (r.successes > 0 && pcRolls(v) && plan.soak) {
        // A player soaks with their own roll: the usual Soak button, for that character only.
        await ChatMessage.implementation.create({ speaker: ChatMessage.implementation.getSpeaker({ actor: v }), flags: { mta20: { kind: "hazardSoak", hazard: f.kind } },
          content: `<div class="mta-card mta-hazard"><p>${t("MTA20.Combat.Hazard.PlayerSoak", { name: esc(v.name), n: r.successes, type: dmgWord(plan.type), title: esc(title) })}</p><div class="mta-card-buttons">${(await import("./helpers.mjs")).buttonsHtml([
            { action: "apply", label: t("MTA20.Combat.Apply.SoakTo", { who: v.name }), icon: "fa-solid fa-shield-halved", data: { amount: r.successes, type: plan.type, targets: uuidOf(v), soak: 1, source: title, ...(plan.armorHalf ? { armorhalf: 1 } : {}) } }])}</div></div>` });
      } else if (r.successes > 0) await R().soakAndApply(v, r.successes, plan.type, { soak: plan.soak, source: title, armorHalf: !!plan.armorHalf, direct });
      out.push({ name: v.name, levels: r.successes, ...(pcRolls(v) && plan.soak ? { playerSoaks: true } : {}) });
    }
    return { plan, out, successes: r.successes };
  }
  if (plan.mode === "levels") {
    await card(t(plan.levels === 1 ? "MTA20.Combat.Hazard.LevelsOne" : "MTA20.Combat.Hazard.LevelsOther", { title: esc(title), n: plan.levels, type: dmgWord(plan.type), note: esc(plan.stun ? H("Shock.Note") : f.kind === "suffocation" ? H("Suffocation.Note") : "") }));
    for (const v of victims) {
      await R().soakAndApply(v, plan.levels, plan.type, { soak: false, source: title });
      if (plan.stun) await v.toggleStatusEffect?.("stun", { active: true });
      out.push({ name: v.name, levels: plan.levels });
    }
    return { plan, out };
  }
  if (plan.mode === "privation") {
    for (const v of victims) {
      const st = v.system.attributes?.stamina?.value ?? 1, auto = plan.day > plan.perDot * st;
      let hurt = 1;
      // A Willpower point puts off a day of hunger (never of thirst), past the Stamina limit too.
      if (plan.willpower && (v.system.willpower?.value ?? 0) > 0) { await v.update({ "system.willpower.value": v.system.willpower.value - 1 }); hurt = 0; await card(t("MTA20.Combat.Hazard.Privation.WpSpent", { name: esc(v.name) })); }
      else if (auto) await card(t("MTA20.Combat.Hazard.Privation.Auto", { name: esc(v.name), n: plan.perDot * st }));
      else if (pcRolls(v)) { await staminaCard(v, plan.difficulty, 1, plan.type); out.push({ name: v.name, levels: 1, playerRolls: true }); continue; }
      else {
        const r = await R().rollPool({ actor: v, title: t("MTA20.Combat.Hazard.Privation.Roll", { name: v.name }), subtitle: plan.ref, pool: st, difficulty: plan.difficulty, parts: [{ label: t("MTA20.Combat.Soak.Stamina"), value: st }], flags: { hazard: "privation" } });
        if (r.outcome === "success") hurt = 0;
      }
      if (hurt) await R().soakAndApply(v, 1, plan.type, { soak: false, source: title });
      out.push({ name: v.name, levels: hurt, auto });
    }
    return { plan, out };
  }
  if (plan.mode === "weather") {
    for (const v of victims) {
      let levels = 0;
      if (plan.roll && pcRolls(v)) {
        for (let i = 0; i < plan.intervals; i++) await staminaCard(v, plan.difficulty, 1, plan.type, { dice: plan.gear });
        out.push({ name: v.name, levels: plan.intervals, playerRolls: true }); continue;
      }
      for (let i = 0; i < plan.intervals; i++) {
        if (!plan.roll) { levels++; continue; }
        const st = Math.max(0, (v.system.attributes?.stamina?.value ?? 1) + plan.gear);
        const r = await R().rollPool({ actor: v, title: t("MTA20.Combat.Hazard.Weather.Roll", { name: v.name }), subtitle: plan.ref, pool: st, difficulty: plan.difficulty,
          parts: [{ label: t("MTA20.Combat.Soak.Stamina"), value: st - plan.gear }, ...(plan.gear ? [{ label: H("Weather.Gear"), value: plan.gear }] : [])], flags: { hazard: "weather" } });
        if (r.outcome !== "success") levels++;
      }
      if (!plan.roll) await card(t(levels === 1 ? "MTA20.Combat.Hazard.LevelsOne" : "MTA20.Combat.Hazard.LevelsOther", { title: esc(title), n: levels, type: dmgWord(plan.type), note: esc(H("Weather.LifeOnly")) }));
      if (levels) await R().soakAndApply(v, levels, plan.type, { soak: false, source: title });
      out.push({ name: v.name, levels });
    }
    return { plan, out };
  }
  if (plan.mode === "toxin") {
    // Each victim gets the resist card (status-resist.mjs): Stamina at the chart's difficulty, or take the levels.
    const SR = await import("./status-resist.mjs"), name = H(`Toxin.${plan.toxin}`);
    if (plan.cloud) await card(H("Toxin.CloudNote"));
    for (const v of victims) {
      const msg = await SR.offerStatus(v, "", { resist: "attribute.stamina", difficulty: plan.difficulty, needed: plan.needed, source: name, delivery: plan.delivery, harm: `${plan.levels}|${plan.type}|${plan.drug ? 1 : 0}` });
      // The co-GM rolls an NPC's resistance at once; a player rolls from the card.
      if (direct && !v.hasPlayerOwner && msg) {
        // The card's own numbers: protection against the way in (a gas mask) lowers the difficulty, never below 2.
        const guard = SR.protectionFrom(v, plan.delivery).reduce((n, g) => n + g.by, 0);
        await SR.resistStatus({ target: uuidOf(v), resist: "attribute.stamina", difficulty: Math.max(2, plan.difficulty - guard), needed: plan.needed, source: name,
          harm: `${plan.levels}|${plan.type}|${plan.drug ? 1 : 0}` }, msg, { auto: true });
      }
      out.push({ name: v.name, levels: plan.levels, ...(v.hasPlayerOwner && direct ? { playerRolls: true } : {}) });
    }
    return { plan, out };
  }
  // Fire: each victim's Stamina roll at the heat's difficulty; a success is a minor burn and no damage this turn.
  for (const v of victims) {
    if (pcRolls(v)) { await staminaCard(v, plan.stamina, plan.levels, "aggravated"); out.push({ name: v.name, levels: plan.levels, playerRolls: true }); continue; }
    const st = v.system.attributes?.stamina?.value ?? 1;
    const r = await R().rollPool({ actor: v, title: t("MTA20.Combat.Hazard.Fire.Roll", { name: v.name }), subtitle: plan.ref, pool: st, difficulty: plan.stamina, parts: [{ label: t("MTA20.Combat.Soak.Stamina"), value: st }], flags: { hazard: "fire" } });
    const burnt = r.outcome === "success" ? 0 : plan.levels;
    if (burnt > 0) await R().soakAndApply(v, burnt, "aggravated", { soak: false, source: title });
    out.push({ name: v.name, levels: burnt, botch: r.outcome === "botch" });
  }
  return { plan, out };
}

/** The Storyteller's hazard window (M20 pp. 435-442, charts pp. 454-456): applied to the targeted or selected tokens. */
export async function openHazard() {
  if (!game.user.isGM) return ui.notifications.warn(H("GMOnly"));
  const content = `<form class="mta-roll-form"><label>${H("Field")} <select name="kind">${Object.keys(HAZARDS).map(k => `<option value="${k}">${H(`Kind.${k}`)}</option>`).join("")}</select></label>
    ${Object.entries(HAZARDS).map(([k, h]) => `<div class="mta-form-row" data-hz="${k}" ${k === "fire" ? "" : "hidden"}>${h()}</div>`).join("")}
    <p class="mta-hint">${H("Hint")}</p></form>`;
  const f = await foundry.applications.api.DialogV2.prompt({ window: { title: "MTA20.Combat.Hazard.Title", icon: "fa-solid fa-fire" }, classes: ["mta20", "mta-dialog"], content,
    render: (_e, d) => { const el = d.element; el.querySelector("[name=kind]").addEventListener("change", ev => el.querySelectorAll("[data-hz]").forEach(x => { x.hidden = x.dataset.hz !== ev.target.value; })); },
    ok: { label: "MTA20.Combat.Hazard.RollApply", icon: "fa-solid fa-dice-d10", callback: (_e, b) => {
      const all = new foundry.applications.ux.FormDataExtended(b.form).object;
      // Only the chosen hazard's fields (the hidden rows share some names).
      const row = b.form.querySelector(`[data-hz="${all.kind}"]`), out = { kind: all.kind };
      for (const el of row.querySelectorAll("[name]")) out[el.name] = el.type === "checkbox" ? el.checked : el.value;
      return out;
    } }, rejectClose: false });
  if (!f) return;
  let victims = [...game.user.targets].map(t => t.actor).filter(Boolean);
  if (!victims.length) victims = canvas.tokens?.controlled.map(t => t.actor).filter(Boolean) ?? [];
  if (!victims.length) return ui.notifications.warn(H("NoVictims"));
  return applyHazard(f, victims);
}

/* -------------------------------------------- */
/*  Damage a group                              */
/* -------------------------------------------- */

/** The Storyteller deals the same damage to every selected token (or the targeted ones), each soaking for itself. */
export async function openGroupDamage() {
  if (!game.user.isGM) return ui.notifications.warn(t("MTA20.Combat.GroupDamage.GMOnly"));
  let toks = canvas.tokens?.controlled.filter(t => t.actor) ?? [];
  let from = "selected";
  if (!toks.length) { toks = [...game.user.targets].filter(t => t.actor); from = "targeted"; }
  if (!toks.length) return ui.notifications.warn(t("MTA20.Combat.GroupDamage.NoTokens"));
  const victims = toks.map(t => t.actor);
  const names = toks.map(t => t.name);
  const content = `<form class="mta-roll-form"><p class="mta-hint">${t(`MTA20.Combat.GroupDamage.${from === "selected" ? "Selected" : "Targeted"}${victims.length > 1 ? "Other" : "One"}`, { n: victims.length, names: `${esc(names.slice(0, 8).join(", "))}${names.length > 8 ? "…" : ""}` })}</p>
    <div class="mta-form-row"><label>${t("MTA20.Combat.GroupDamage.Amount")} <input type="number" name="amount" value="3" min="1" max="40"></label>
    <label>${t("MTA20.Combat.GroupDamage.Type")} <select name="type"><option value="bashing">${MTA.damageTypes.bashing}</option><option value="lethal" selected>${MTA.damageTypes.lethal}</option><option value="aggravated">${MTA.damageTypes.aggravated}</option><option value="psychic">${t("MTA20.Combat.GroupDamage.Psychic")}</option></select></label></div>
    <div class="mta-form-row"><label class="mta-check"><input type="checkbox" name="soak" checked><span>${t("MTA20.Combat.GroupDamage.EachSoaks")}</span></label>
    <label class="grow">${t("MTA20.Combat.GroupDamage.Source")} <input type="text" name="source" placeholder="${t("MTA20.Combat.GroupDamage.SourcePlaceholder")}"></label></div></form>`;
  const f = await foundry.applications.api.DialogV2.prompt({ window: { title: "MTA20.Combat.GroupDamage.Title", icon: "fa-solid fa-burst" }, classes: ["mta20", "mta-dialog"], content,
    ok: { label: "MTA20.Combat.GroupDamage.ApplyAll", icon: "fa-solid fa-heart-crack", callback: (_e, b) => new foundry.applications.ux.FormDataExtended(b.form).object }, rejectClose: false });
  if (!f || !num(f.amount)) return;
  const psychic = f.type === "psychic";
  for (const v of victims) await R().soakAndApply(v, num(f.amount), psychic ? "bashing" : f.type, { soak: !!f.soak, source: f.source || "", psychic });
}

/* -------------------------------------------- */

export function registerCombatExtras() {
  Hooks.on("chatMessage", (log, message) => {
    const text = String(message).replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").trim();
    if (/^\/hazard\b/i.test(text)) { openHazard(); return false; }
    if (/^\/damage\b/i.test(text)) { openGroupDamage(); return false; }
    if (/^\/maneuver\b/i.test(text)) { const a = myActor(); if (a) openManeuver(a); else ui.notifications.warn(t("MTA20.Combat.Chat.SelectToken")); return false; }
    if (/^\/quiet\b/i.test(text)) { const a = myActor(); if (a) R().pushBackQuiet(a); else ui.notifications.warn(t("MTA20.Combat.Chat.SelectMage")); return false; }
    if (/^\/ambush\b/i.test(text)) { const a = myActor(); if (a) rollAmbush(a); else ui.notifications.warn(t("MTA20.Combat.Chat.SelectAmbusher")); return false; }
    return true;
  });
}
