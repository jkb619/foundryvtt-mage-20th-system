/**
 * Rules that sit around the ordinary rolls (M20 Chapters Eight and Nine):
 *  - Hand-to-hand maneuvers (pp. 420-424, 447-448): pick one and it rolls as an attack with the chart's traits, difficulty,
 *    damage and effect (knocked down, held, stunned, blinded), which the card can apply to the target.
 *  - Ambush (p. 416): Dexterity + Stealth (+ Arcane) against the target's Perception + Alertness; the net successes become
 *    extra dice on the free attack.
 *  - Resisted rolls (p. 390) and teamwork (p. 391): "Resist" and "Join in" buttons on roll cards.
 *  - Environmental hazards (pp. 435-440): falls, fire, electricity and ramming, rolled and applied with soak.
 */
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const R = () => game.mta20.rolls;

/* -------------------------------------------- */
/*  Maneuvers                                   */
/* -------------------------------------------- */

/** attr/abil: trait keys; base: damage dice on top of Strength (str: Strength counts); effect: a status on a hit. */
export const MANEUVERS = [
  { id: "punch", label: "Punch", attr: "dexterity", abil: "brawl", diff: 6, str: true, base: 0, type: "bashing" },
  { id: "kick", label: "Kick", attr: "dexterity", abil: "brawl", diff: 7, str: true, base: 1, type: "bashing" },
  { id: "grapple", label: "Grapple (hold)", attr: "strength", abil: "brawl", diff: 6, str: false, base: 0, type: "bashing", effect: "restrain",
    note: "A hold keeps the foe stuck until his next action; a crush does Strength damage each turn from the next. Escape: resisted Strength + Brawl." },
  { id: "crush", label: "Grapple (crush)", attr: "strength", abil: "brawl", diff: 6, str: true, base: 0, type: "bashing", effect: "restrain",
    note: "Strength damage each turn from the next one while the hold lasts." },
  { id: "sweep", label: "Sweep", attr: "dexterity", abil: "brawl", diff: 8, str: true, base: 0, type: "bashing", effect: "prone", note: "The target ends up on the ground." },
  { id: "tackle", label: "Tackle", attr: "dexterity", abil: "brawl", diff: 7, str: true, base: 1, type: "bashing", effect: "prone",
    note: "Needs a 2-yard run-up. Both roll Dexterity + Athletics (attacker 6, target 6 + the attacker's successes) or fall." },
  { id: "disarm", label: "Disarm (with a weapon)", attr: "dexterity", abil: "melee", diff: 7, str: true, base: 0, type: "bashing",
    note: "+1 difficulty is included. If your successes beat the foe's Strength, the weapon drops; otherwise normal damage. A botch loses your own weapon." },
  { id: "disarmHand", label: "Disarm (bare-handed)", attr: "dexterity", abil: "brawl", diff: 8, str: true, base: -1, type: "bashing",
    note: "One die fewer. If your successes beat the foe's Strength, the weapon drops." },
  { id: "bite", label: "Bite", attr: "dexterity", abil: "brawl", diff: 5, str: true, base: 1, type: "bashing", note: "Human teeth: bashing. A shapechanged mage's teeth: lethal." },
  { id: "claw", label: "Claw", attr: "dexterity", abil: "brawl", diff: 6, str: true, base: 1, type: "lethal" },
  // Dirty fighting (M20 pp. 423-424): Brawl 3 and a reason to know it.
  { id: "headbutt", label: "Head Butt", attr: "dexterity", abil: "brawl", diff: 6, str: true, base: 1, type: "bashing", dirty: true, note: "If the target soaks it all, the attacker is stunned for a turn." },
  { id: "haymaker", label: "Haymaker", attr: "dexterity", abil: "brawl", diff: 7, str: true, base: 2, type: "bashing", dirty: true, effect: "prone",
    note: "Knocked back a yard unless the target makes a Strength roll (8); a botch puts them down." },
  { id: "lowblow", label: "Low Blow", attr: "dexterity", abil: "brawl", diff: 7, str: true, base: 0, type: "bashing", dirty: true, effect: "stun", note: "Stuns the target." },
  { id: "bodyslam", label: "Body Slam (after a grapple)", attr: "dexterity", abil: "brawl", diff: 6, str: true, base: 2, type: "bashing", dirty: true, effect: "prone", note: "Two actions; lethal onto sharp or very hot surfaces." },
  { id: "curbstomp", label: "Curbstomp (stunned or held target)", attr: "strength", abil: "brawl", diff: 6, str: true, base: 2, type: "lethal", dirty: true, note: "Two actions; may leave lasting injuries." },
  { id: "pistolwhip", label: "Pistol Whip", attr: "dexterity", abil: "melee", diff: 7, str: true, base: 2, type: "lethal", dirty: true },
  { id: "blinding", label: "Blinding (dirt, eyes)", attr: "dexterity", abil: "subterfuge", diff: 9, str: false, base: 0, type: "bashing", dirty: true, effect: "blind",
    note: "Blind for a turn per success, losing two dice meanwhile. No damage unless the Storyteller says." }
];

const STATUS_NAME = { prone: "Knocked down", restrain: "Held", stun: "Stunned", blind: "Blinded" };

/** A weapon-shaped stand-in for a maneuver, for the attack roll. */
function maneuverWeapon(m) {
  return { name: m.label, uuid: "", system: { kind: "brawl", attribute: m.attr, ability: m.abil, difficulty: m.diff, damage: { base: Math.max(0, m.base), strength: m.str, type: m.type },
    damageText: `${m.str ? "Str" : ""}${m.base > 0 ? ` + ${m.base}` : ""} ${m.type}`, clip: 0, ammo: 0, rate: 1, equipped: true }, update: async () => {} };
}

/** Pick a maneuver and attack with it. */
export async function openManeuver(actor) {
  const brawl = actor.system.abilities?.brawl?.value ?? 0;
  const opt = m => `<option value="${m.id}">${esc(m.label)} · ${m.attr[0].toUpperCase() + m.attr.slice(1)} + ${m.abil[0].toUpperCase() + m.abil.slice(1)}, diff ${m.diff}, ${m.str ? "Str" : ""}${m.base > 0 ? `+${m.base}` : m.base < 0 ? ` −1 die` : ""} ${m.type}</option>`;
  const content = `<form class="mta-roll-form"><label>Maneuver <select name="m"><optgroup label="General (M20 pp. 420-422)">${MANEUVERS.filter(m => !m.dirty).map(opt).join("")}</optgroup>
    <optgroup label="Dirty fighting (Brawl 3+, M20 pp. 423-424)${brawl < 3 ? ": not yet" : ""}">${MANEUVERS.filter(m => m.dirty).map(opt).join("")}</optgroup></select></label>
    <p class="mta-hint">Target the opponent first. Flank and rear attacks, several opponents and the like are in the Conditions box of the attack window.</p></form>`;
  const id = await foundry.applications.api.DialogV2.prompt({ window: { title: `${actor.name}: Maneuver`, icon: "fa-solid fa-hand-fist" }, classes: ["mta20", "mta-dialog"], content,
    ok: { label: "Choose", icon: "fa-solid fa-hand-fist", callback: (_e, b) => b.form.elements.m.value }, rejectClose: false });
  const m = MANEUVERS.find(x => x.id === id);
  if (!m) return;
  if (m.dirty && brawl < 3) ui.notifications.warn("Dirty fighting needs at least three dots in Brawl (M20 p. 423).");
  return R().rollAttack(actor, maneuverWeapon(m), { maneuver: m });
}

/** Lines and buttons a maneuver adds to the attack card after a hit. */
export function maneuverAfterHit(m, targets) {
  const lines = [];
  if (m.note) lines.push(`<li class="mta-note"><b>${esc(m.label)}:</b> ${esc(m.note)}</li>`);
  const buttons = m.effect && targets.length ? [{ action: "setStatus", label: `Apply: ${STATUS_NAME[m.effect]}`, icon: "fa-solid fa-person-falling",
    tooltip: "Set the condition on the targeted token(s)", data: { status: m.effect, targets: targets.join(",") } }] : [];
  return { html: lines.length ? `<ul class="mta-card-lines">${lines.join("")}</ul>` : "", buttons };
}

/** Card button: set a status on the targets. */
export async function setStatusOn(b) {
  for (const uuid of String(b.targets || "").split(",").filter(Boolean)) {
    const doc = await fromUuid(uuid); const actor = doc?.actor ?? doc;
    if (!actor?.isOwner) { ui.notifications.warn(`Only ${doc?.name ?? "the target"}'s owner can set that.`); continue; }
    await actor.toggleStatusEffect(b.status, { active: true });
  }
}

/* -------------------------------------------- */
/*  Ambush                                      */
/* -------------------------------------------- */

/** Ambush (M20 p. 416): the attacker's stealth against the target's alertness; spare successes are extra attack dice. */
export async function rollAmbush(actor) {
  const target = [...game.user.targets][0];
  if (!target?.actor) return ui.notifications.warn("Target the person being ambushed first.");
  const arcane = actor.items.find(i => i.type === "background" && /^arcane|^cloaking/i.test(i.name))?.system.value ?? 0;
  const atk = await R().rollTrait(actor, { first: "attribute.dexterity", second: "ability.stealth", dice: arcane, diceLabel: "Arcane", title: "Ambush", direct: true,
    hint: `Against ${target.name}'s Perception + Alertness (M20 p. 416).${arcane ? ` Arcane ${arcane} adds dice.` : ""}` });
  if (!atk) return;
  const T = target.actor;
  const per = (T.system.attributes?.perception?.value ?? 0) + (T.system.abilities?.alertness?.value ?? 0);
  const def = await R().rollPool({ actor: T, title: "Spotting the ambush", subtitle: "Perception + Alertness", pool: per, difficulty: 6,
    parts: [{ label: "Perception", value: T.system.attributes?.perception?.value ?? 0 }, { label: "Alertness", value: T.system.abilities?.alertness?.value ?? 0 }] });
  const net = (atk.botch ? 0 : atk.successes) - (def.botch ? 0 : def.successes);
  let text;
  if (net > 0) { text = `${esc(actor.name)} strikes first: one attack before initiative, with <b>+${net} dice</b>. Use them in the attack window.`; await actor.setFlag("mta20", "ambushDice", net); }
  else if (net === 0) text = `A tie: ${esc(actor.name)} attacks first, but ${esc(target.name)} may defend.`;
  else text = `${esc(target.name)} spots the ambush in time.`;
  return ChatMessage.implementation.create({ speaker: ChatMessage.implementation.getSpeaker({ actor }), content: `<div class="mta-card"><p><b>Ambush:</b> ${atk.successes} against ${def.successes}. ${text}</p></div>` });
}

/* -------------------------------------------- */
/*  Resisted rolls and teamwork                  */
/* -------------------------------------------- */

/** Whoever the clicking user is playing: a selected token, else their character. */
function myActor() { return canvas.tokens?.controlled[0]?.actor ?? game.user.character ?? null; }

/** Resist a roll on the card (M20 p. 390): the opponent's successes subtract from the first roll's. */
export async function resistRoll(message, b) {
  const me = myActor();
  if (!me) return ui.notifications.warn("Select your token (or set your character) to resist.");
  const r = await R().rollTrait(me, { difficulty: num(b.difficulty, 6), title: `Resisting ${b.title}`, direct: true, hint: "Pick the traits that resist. Your successes take away the first roll's (M20 p. 390)." });
  if (!r) return;
  const a = num(b.successes), d = r.botch ? 0 : r.successes, net = a - d;
  return ChatMessage.implementation.create({ content: `<div class="mta-card"><p><b>Resisted roll:</b> ${esc(b.who)} ${a} against ${esc(me.name)} ${d}: ${net > 0 ? `<b>${esc(b.who)} wins with ${net}</b>` : net < 0 ? `<b>${esc(me.name)} wins with ${-net}</b>` : "<b>a tie</b>: nobody gains ground"}.</p></div>` });
}

/** Join in (M20 p. 391): a helper rolls too and the successes are added together. */
export async function joinIn(message, b) {
  const me = myActor();
  if (!me) return ui.notifications.warn("Select your token (or set your character) to help.");
  const r = await R().rollTrait(me, { difficulty: num(b.difficulty, 6), title: `Helping: ${b.title}`, direct: true, hint: "Teamwork: your successes are added to the first roll's (M20 p. 391)." });
  if (!r) return;
  const team = foundry.utils.deepClone(message.getFlag("mta20", "team") ?? { total: num(b.successes), helpers: [] });
  team.helpers.push(`${me.name} ${r.botch ? "botched" : r.successes}`);
  if (!r.botch) team.total += r.successes;
  const line = `<p class="mta-note"><b>Teamwork:</b> ${team.total} successes together (${esc(team.helpers.join(", "))}).${r.botch ? ` ${esc(me.name)}'s botch spoils the joint effort unless they take the botch alone (Storyteller's call).` : ""}</p>`;
  const tpl = document.createElement("template"); tpl.innerHTML = message.content;
  tpl.content.querySelector("[data-team]")?.remove();
  (tpl.content.querySelector(".mta-extra") ?? tpl.content.firstElementChild).insertAdjacentHTML("beforeend", line.replace("<p ", "<p data-team "));
  if (message.isOwner || game.user.isGM) await message.update({ content: tpl.innerHTML, "flags.mta20.team": team });
  else ChatMessage.implementation.create({ content: line });
}

/* -------------------------------------------- */
/*  Hazards                                     */
/* -------------------------------------------- */

const HAZARDS = {
  fall: { label: "Fall", fields: `<label>Height (feet) <input type="number" name="feet" value="20" min="10" max="2000"></label><label class="mta-check"><input type="checkbox" name="sharp"><span>Onto something sharp (aggravated)</span></label>` },
  fire: { label: "Fire", fields: `<label>Size <select name="size"><option value="1">Torch, part of the body (1 level)</option><option value="2">Bonfire, half the body (2)</option><option value="3">Inferno, whole body (3)</option></select></label>
    <label>Heat (Stamina roll difficulty) <select name="heat"><option value="3">Candle (3)</option><option value="5" selected>Campfire (5)</option><option value="7">Bunsen burner (7)</option><option value="8">Electrical fire (8)</option><option value="9">Chemical fire (9)</option><option value="10">Molten lava (10)</option></select></label>` },
  shock: { label: "Electricity", fields: `<label>Source <select name="volts"><option value="2">Minor: wall socket (2 levels)</option><option value="4">Major: security fence (4)</option><option value="6">Severe: junction box (6)</option><option value="8">Fatal: subway rail (8)</option></select></label>
    <label class="mta-check"><input type="checkbox" name="battery"><span>Small battery (bashing)</span></label>` },
  ram: { label: "Ramming or a hard landing", fields: `<label>Speed (feet per turn) <input type="number" name="speed" value="30" min="10" max="500"></label>` }
};

/** The Storyteller's hazard window (M20 pp. 435-440): rolls the damage and applies it (with soak) to the targeted or selected tokens. */
export async function openHazard() {
  if (!game.user.isGM) return ui.notifications.warn("Hazards are the Storyteller's.");
  const content = `<form class="mta-roll-form"><label>Hazard <select name="kind">${Object.entries(HAZARDS).map(([k, h]) => `<option value="${k}">${h.label}</option>`).join("")}</select></label>
    ${Object.entries(HAZARDS).map(([k, h]) => `<div class="mta-form-row" data-hz="${k}" ${k === "fall" ? "" : "hidden"}>${h.fields}</div>`).join("")}
    <p class="mta-hint">Applied to the targeted tokens, or the selected ones. Each victim soaks as usual.</p></form>`;
  const f = await foundry.applications.api.DialogV2.prompt({ window: { title: "Hazard", icon: "fa-solid fa-fire" }, classes: ["mta20", "mta-dialog"], content,
    render: (_e, d) => { const el = d.element; el.querySelector("[name=kind]").addEventListener("change", ev => el.querySelectorAll("[data-hz]").forEach(x => { x.hidden = x.dataset.hz !== ev.target.value; })); },
    ok: { label: "Roll and apply", icon: "fa-solid fa-dice-d10", callback: (_e, b) => new foundry.applications.ux.FormDataExtended(b.form).object }, rejectClose: false });
  if (!f) return;
  let victims = [...game.user.targets].map(t => t.actor).filter(Boolean);
  if (!victims.length) victims = canvas.tokens?.controlled.map(t => t.actor).filter(Boolean) ?? [];
  if (!victims.length) return ui.notifications.warn("Target or select the victims.");
  let pool = 0, type = "bashing", levels = 0, title = HAZARDS[f.kind].label, note = "";
  if (f.kind === "fall") { const ft = num(f.feet, 10); pool = Math.min(10, Math.floor(ft / 10)); type = f.sharp ? "aggravated" : ft > 100 ? "lethal" : "bashing"; note = `${ft} feet; armour counts half (M20 p. 439)`; }
  if (f.kind === "ram") { pool = Math.floor(num(f.speed, 10) / 10); note = `${num(f.speed)} feet per turn (M20 p. 439)`; }
  if (f.kind === "fire") { levels = num(f.size, 1); type = "aggravated"; note = `Stamina roll at difficulty ${f.heat} for a minor burn this turn (M20 p. 436)`; }
  if (f.kind === "shock") { levels = num(f.volts, 2); type = f.battery ? "bashing" : "lethal"; note = "Stunned a turn per level taken; pulling free is a Strength roll at 9 (M20 p. 438)"; }
  if (pool > 0) {
    const r = await R().rollPool({ title, subtitle: note, kind: "damage", pool, difficulty: 6, ignoreOnes: true, parts: [{ label: title, value: pool }] });
    levels = r.successes;
  } else await ChatMessage.implementation.create({ content: `<div class="mta-card"><p><b>${esc(title)}:</b> ${levels} ${type} level${levels === 1 ? "" : "s"} this turn. ${esc(note)}.</p></div>` });
  if (levels <= 0) return;
  for (const v of victims) await R().soakAndApply(v, levels, type, { soak: true, source: title });
}

/* -------------------------------------------- */
/*  Damage a group                              */
/* -------------------------------------------- */

/** The Storyteller deals the same damage to every selected token (or the targeted ones), each soaking for itself. */
export async function openGroupDamage() {
  if (!game.user.isGM) return ui.notifications.warn("Only the Storyteller can deal damage this way.");
  let toks = canvas.tokens?.controlled.filter(t => t.actor) ?? [];
  let from = "selected";
  if (!toks.length) { toks = [...game.user.targets].filter(t => t.actor); from = "targeted"; }
  if (!toks.length) return ui.notifications.warn("Select (or target) the tokens that take the damage first.");
  const victims = toks.map(t => t.actor);
  const names = toks.map(t => t.name);
  const content = `<form class="mta-roll-form"><p class="mta-hint">${victims.length} ${from} token${victims.length > 1 ? "s" : ""}: ${esc(names.slice(0, 8).join(", "))}${names.length > 8 ? "…" : ""}</p>
    <div class="mta-form-row"><label>Damage <input type="number" name="amount" value="3" min="1" max="40"></label>
    <label>Type <select name="type"><option value="bashing">Bashing</option><option value="lethal" selected>Lethal</option><option value="aggravated">Aggravated</option><option value="psychic">Psychic (soaked with Willpower)</option></select></label></div>
    <div class="mta-form-row"><label class="mta-check"><input type="checkbox" name="soak" checked><span>Each rolls a soak</span></label>
    <label class="grow">Source <input type="text" name="source" placeholder="e.g. the blast"></label></div></form>`;
  const f = await foundry.applications.api.DialogV2.prompt({ window: { title: "Damage the selected tokens", icon: "fa-solid fa-burst" }, classes: ["mta20", "mta-dialog"], content,
    ok: { label: "Apply to all", icon: "fa-solid fa-heart-crack", callback: (_e, b) => new foundry.applications.ux.FormDataExtended(b.form).object }, rejectClose: false });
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
    if (/^\/maneuver\b/i.test(text)) { const a = myActor(); if (a) openManeuver(a); else ui.notifications.warn("Select a token first."); return false; }
    if (/^\/quiet\b/i.test(text)) { const a = myActor(); if (a) R().pushBackQuiet(a); else ui.notifications.warn("Select the mage's token first."); return false; }
    if (/^\/ambush\b/i.test(text)) { const a = myActor(); if (a) rollAmbush(a); else ui.notifications.warn("Select the ambusher's token first."); return false; }
    return true;
  });
}
