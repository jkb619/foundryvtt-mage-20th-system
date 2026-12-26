/**
 * Rules that sit around the ordinary rolls (M20 Chapters Eight and Nine):
 *  - Hand-to-hand maneuvers (pp. 420-423, 447-448): pick one and it rolls as an attack with the chart's traits, difficulty,
 *    damage and effect (knocked down, held, stunned, blinded), which the card can apply to the target.
 *  - Ambush (p. 416): Dexterity + Stealth (+ Arcane) against the target's Perception + Alertness; the net successes become
 *    extra dice on the free attack.
 *  - Resisted rolls (p. 390) and teamwork (p. 391): "Resist" and "Join in" buttons on roll cards.
 *  - Environmental hazards (pp. 435-440): falls, fire, electricity and ramming, rolled and applied with soak.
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
  { id: "blinding", attr: "dexterity", abil: "subterfuge", diff: 9, str: false, base: 0, type: "bashing", dirty: true, effect: "blind" }
];
/** The maneuvers with a note under the card. */
const NOTED = new Set(["grapple", "crush", "sweep", "tackle", "disarm", "disarmHand", "bite", "headbutt", "haymaker", "lowblow", "bodyslam", "curbstomp", "blinding"]);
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
  const cap = k => k[0].toUpperCase() + k.slice(1);
  const dmg = m => {
    if (m.noDamage) return t("MTA20.Combat.ManeuverText.NoDamage");
    const type = dmgWord(m.type);
    if (!m.str) return ` ${type}`;
    return m.base > 0 ? t("MTA20.Combat.ManeuverText.StrPlus", { base: m.base, type }) : m.base < 0 ? t("MTA20.Combat.ManeuverText.StrMinusDie", { type }) : t("MTA20.Combat.WeaponDamage.Str", { type });
  };
  const opt = m => `<option value="${m.id}">${t("MTA20.Combat.ManeuverText.Option", { label: esc(m.label), attr: MTA.attributeLabels[m.attr] ?? cap(m.attr), abil: MTA.abilityLabels[m.abil] ?? cap(m.abil), diff: m.diff, damage: dmg(m) })}</option>`;
  const content = `<form class="mta-roll-form"><label>${t("MTA20.Combat.ManeuverText.Field")} <select name="m"><optgroup label="${t("MTA20.Combat.ManeuverText.General")}">${MANEUVERS.filter(m => !m.dirty).map(opt).join("")}</optgroup>
    <optgroup label="${t(brawl < 3 ? "MTA20.Combat.ManeuverText.DirtyNotYet" : "MTA20.Combat.ManeuverText.Dirty")}">${MANEUVERS.filter(m => m.dirty).map(opt).join("")}</optgroup></select></label>
    <p class="mta-hint">${t("MTA20.Combat.ManeuverText.Hint")}</p></form>`;
  const id = await foundry.applications.api.DialogV2.prompt({ window: { title: t("MTA20.Combat.ManeuverText.Title", { name: actor.name }), icon: "fa-solid fa-hand-fist" }, classes: ["mta20", "mta-dialog"], content,
    ok: { label: "MTA20.Combat.ManeuverText.Choose", icon: "fa-solid fa-hand-fist", callback: (_e, b) => b.form.elements.m.value }, rejectClose: false });
  const m = MANEUVERS.find(x => x.id === id);
  if (!m) return;
  if (m.dirty && brawl < 3) ui.notifications.warn(t("MTA20.Combat.ManeuverText.DirtyWarn"));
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
const HAZARDS = {
  fall: { get label() { return H("Fall.Label"); }, get fields() { return `<label>${H("Fall.Height")} <input type="number" name="feet" value="20" min="10" max="2000"></label><label class="mta-check"><input type="checkbox" name="sharp"><span>${H("Fall.Sharp")}</span></label>`; } },
  fire: { get label() { return H("Fire.Label"); }, get fields() { return `<label>${H("Fire.Size")} <select name="size"><option value="1">${H("Fire.Torch")}</option><option value="2">${H("Fire.Bonfire")}</option><option value="3">${H("Fire.Inferno")}</option></select></label>
    <label>${H("Fire.Heat")} <select name="heat"><option value="3">${H("Fire.Candle")}</option><option value="5" selected>${H("Fire.Campfire")}</option><option value="7">${H("Fire.Bunsen")}</option><option value="8">${H("Fire.Electrical")}</option><option value="9">${H("Fire.Chemical")}</option><option value="10">${H("Fire.Lava")}</option></select></label>`; } },
  shock: { get label() { return H("Shock.Label"); }, get fields() { return `<label>${H("Shock.Source")} <select name="volts"><option value="2">${H("Shock.Minor")}</option><option value="4">${H("Shock.Major")}</option><option value="6">${H("Shock.Severe")}</option><option value="8">${H("Shock.Fatal")}</option></select></label>
    <label class="mta-check"><input type="checkbox" name="battery"><span>${H("Shock.Battery")}</span></label>`; } },
  ram: { get label() { return H("Ram.Label"); }, get fields() { return `<label>${H("Ram.Speed")} <input type="number" name="speed" value="30" min="10" max="500"></label>`; } }
};

/** The Storyteller's hazard window (M20 pp. 435-440): rolls the damage and applies it (with soak) to the targeted or selected tokens. */
export async function openHazard() {
  if (!game.user.isGM) return ui.notifications.warn(H("GMOnly"));
  const content = `<form class="mta-roll-form"><label>${H("Field")} <select name="kind">${Object.entries(HAZARDS).map(([k, h]) => `<option value="${k}">${h.label}</option>`).join("")}</select></label>
    ${Object.entries(HAZARDS).map(([k, h]) => `<div class="mta-form-row" data-hz="${k}" ${k === "fall" ? "" : "hidden"}>${h.fields}</div>`).join("")}
    <p class="mta-hint">${H("Hint")}</p></form>`;
  const f = await foundry.applications.api.DialogV2.prompt({ window: { title: "MTA20.Combat.Hazard.Title", icon: "fa-solid fa-fire" }, classes: ["mta20", "mta-dialog"], content,
    render: (_e, d) => { const el = d.element; el.querySelector("[name=kind]").addEventListener("change", ev => el.querySelectorAll("[data-hz]").forEach(x => { x.hidden = x.dataset.hz !== ev.target.value; })); },
    ok: { label: "MTA20.Combat.Hazard.RollApply", icon: "fa-solid fa-dice-d10", callback: (_e, b) => new foundry.applications.ux.FormDataExtended(b.form).object }, rejectClose: false });
  if (!f) return;
  let victims = [...game.user.targets].map(t => t.actor).filter(Boolean);
  if (!victims.length) victims = canvas.tokens?.controlled.map(t => t.actor).filter(Boolean) ?? [];
  if (!victims.length) return ui.notifications.warn(H("NoVictims"));
  let pool = 0, type = "bashing", levels = 0, title = HAZARDS[f.kind].label, note = "";
  if (f.kind === "fall") { const ft = num(f.feet, 10); pool = Math.min(10, Math.floor(ft / 10)); type = f.sharp ? "aggravated" : ft > 100 ? "lethal" : "bashing"; note = t("MTA20.Combat.Hazard.Fall.Note", { n: ft }); }
  if (f.kind === "ram") { pool = Math.floor(num(f.speed, 10) / 10); note = t("MTA20.Combat.Hazard.Ram.Note", { n: num(f.speed) }); }
  if (f.kind === "fire") { levels = num(f.size, 1); type = "aggravated"; note = t("MTA20.Combat.Hazard.Fire.Note", { n: f.heat }); }
  if (f.kind === "shock") { levels = num(f.volts, 2); type = f.battery ? "bashing" : "lethal"; note = H("Shock.Note"); }
  if (pool > 0) {
    const r = await R().rollPool({ title, subtitle: note, kind: "damage", pool, difficulty: 6, ignoreOnes: true, parts: [{ label: title, value: pool }] });
    levels = r.successes;
  } else await ChatMessage.implementation.create({ content: `<div class="mta-card"><p>${t(levels === 1 ? "MTA20.Combat.Hazard.LevelsOne" : "MTA20.Combat.Hazard.LevelsOther", { title: esc(title), n: levels, type: dmgWord(type), note: esc(note) })}</p></div>` });
  if (levels <= 0) return;
  for (const v of victims) await R().soakAndApply(v, levels, type, { soak: true, source: title });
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
