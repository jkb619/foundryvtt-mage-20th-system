import { MTA } from "../config.mjs";
import { isVictorian, sceneTerritory, TERRITORIES, victorianResonance } from "../era.mjs";
import { aiReady } from "../ai/providers.mjs";
import { rollPool, render, messageOptions, poolBreakdown } from "./pool.mjs";
import * as Turn from "./turn.mjs";
import { rangeContext } from "../zones/overlay.mjs";

const DialogV2 = () => foundry.applications.api.DialogV2;
const FDE = () => foundry.applications.ux.FormDataExtended;
const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const setting = k => game.settings.get("mta20", k);
import { doRating, doAttack } from "../rules/do.mjs";
import { ruleOn } from "../rules/optional-rules.mjs";
import { autoConditions, mountConditions, readConditions, showConditionTotal, painPushed, pushThroughPain } from "./conditions.mjs";
import { storytellerConditions, useUpStorytellerMods } from "./st-mods.mjs";
import { maneuverAfterHit, setStatusOn, resistRoll, joinIn } from "./combat-extras.mjs";
import { onEveryDocument } from "../detached.mjs";

/** Open a form dialog and resolve with its form data (or null if closed). */
async function formDialog({ title, template, data, label = "Roll", icon = "fa-solid fa-dice-d10", render: onRender, width = 440 }) {
  const content = await render(template, data);
  return DialogV2().wait({
    window: { title, icon: "fa-solid fa-moon" },
    classes: ["mta20", "mta-dialog"],
    position: { width },
    content,
    rejectClose: false,
    render: (event, dialog) => { foldAdvanced(dialog.element); return onRender?.(event, dialog); },
    buttons: [{
      action: "roll", label, icon, default: true,
      callback: (event, button) => new (FDE())(button.form).object
    }, { action: "cancel", label: "Cancel", icon: "fa-solid fa-xmark" }]
  }).then(r => (r && r !== "cancel" ? r : null));
}

/**
 * "More options" folds in the roll windows: remembered open or closed per window (in this browser), and opened
 * when the window marks something inside as in play (data-force-open).
 */
function foldAdvanced(root) {
  for (const d of root.querySelectorAll("details[data-adv]")) {
    const key = `mta20.adv.${d.dataset.adv}`;
    d.open = d.hasAttribute("data-force-open") || localStorage.getItem(key) === "1";
    d.addEventListener("toggle", () => localStorage.setItem(key, d.open ? "1" : "0"));
  }
}

/* -------------------------------------------- */
/*  Trait rolls                                 */
/* -------------------------------------------- */

/** Everything an actor can roll, grouped for the dialog's select boxes. */
export function traitChoices(actor) {
  const s = actor.system;
  const attrs = Object.entries(MTA.attributeLabels).map(([k, label]) => ({ key: `attribute.${k}`, label, value: s.attributes?.[k]?.value ?? 0 }));
  const abil = [];
  for (const [group, keys] of Object.entries(MTA.abilities)) {
    for (const k of keys) abil.push({ key: `ability.${k}`, label: MTA.abilityLabels[k], value: s.abilities?.[k]?.value ?? 0, group });
  }
  for (const it of actor.items.filter(i => i.type === "ability")) abil.push({ key: `item.${it.id}`, label: it.name, value: it.system.value, group: it.system.group });
  const other = [];
  if (actor.type === "mage") {
    other.push({ key: "arete", label: s.technocratic ? "Enlightenment" : "Arete", value: s.effectiveArete });
    for (const k of MTA.spheres) other.push({ key: `sphere.${k}`, label: actor.sphereLabel(k), value: s.spheres[k].value });
  }
  if (s.willpower) other.push({ key: "willpower", label: "Willpower", value: s.willpower.max });
  if (actor.type === "spirit") {
    other.push({ key: "rage", label: "Rage", value: s.rage.max }, { key: "gnosis", label: "Gnosis", value: s.gnosis.max });
  }
  for (const it of actor.items.filter(i => i.type === "background" || i.type === "power")) {
    other.push({ key: `item.${it.id}`, label: it.name, value: it.system.value });
  }
  return { attrs, abil, other };
}

/** Resolve a trait key to {label, value, spec}. */
export function resolveTrait(actor, key) {
  if (!key) return { label: "", value: 0, spec: "" };
  const s = actor.system;
  const [group, k] = key.split(".");
  switch (group) {
    case "attribute": return { label: MTA.attributeLabels[k], value: s.attributes[k].value, spec: s.attributes[k].spec };
    case "ability": return { label: MTA.abilityLabels[k], value: s.abilities[k].value, spec: s.abilities[k].spec };
    case "sphere": return { label: actor.sphereLabel(k), value: s.spheres[k].value, spec: s.spheres[k].spec };
    case "arete": return { label: s.technocratic ? "Enlightenment" : "Arete", value: s.effectiveArete, spec: "" };
    case "willpower": return { label: "Willpower", value: s.willpower.max, spec: "" };
    case "rage": return { label: "Rage", value: s.rage.max, spec: "" };
    case "gnosis": return { label: "Gnosis", value: s.gnosis.max, spec: "" };
    case "item": {
      const it = actor.items.get(k);
      return { label: it?.name ?? "?", value: it?.system.value ?? 0, spec: it?.system.spec ?? "" };
    }
  }
  return { label: key, value: 0, spec: "" };
}

/** Whether a roll should go to the "This turn" tray instead of rolling now. */
function queued(actor, opts) { return !opts.direct && (opts.queue || Turn.isActive(actor)); }

/**
 * Roll any combination of two traits (Attribute + Ability by default).
 * @param {Actor} actor
 * @param {object} preset  {first, second, difficulty, title, dice, defence, queue, direct, cap, note, hint, forceWillpower, noWillpower}
 *   defence: "dodge"|"block"|"parry"|"countermagick" marks a defensive roll (reserved in the tray, or a desperate dodge).
 *   queue: add to the tray even if the actor's tray is off; direct: roll now even if it is on.
 *   cap: use at most this many dice (the action's share of a split pool).
 */
/**
 * Natural weapons a creature power may be named for, and the M20 hand-to-hand maneuver each uses
 * (M20 p. 447 chart; gore from Gods and Monsters p. 203): the attack is Dexterity + Brawl (Strength + Brawl to
 * grapple or crush) at the maneuver's difficulty. The damage is in the power's description.
 */
const NATURAL_ATTACKS = [
  { re: /\b(crush|crushes|constrict\w*|coils?|squeeze\w*|grab\w*|grapple\w*)\b/i, first: "attribute.strength", difficulty: 6, maneuver: "Grapple" },
  { re: /\b(gore|gores|horns?|tusks?|antlers?)\b/i, difficulty: 7, maneuver: "Gore", ref: "Gods and Monsters p. 203" },
  { re: /\b(kick|kicks|trample|hooves|hoof)\b/i, difficulty: 7, maneuver: "Kick" },
  { re: /\b(slam|ram|charge|tackle)\b/i, difficulty: 7, maneuver: "Tackle" },
  { re: /\b(bite|bites|biting|fangs?|jaws?|maw|beak|peck|gnaw)\b/i, difficulty: 5, maneuver: "Bite" },
  { re: /\b(claws?|talons?|rake|rend|pincers?|sting|stinger|swipe|tentacles?)\b/i, difficulty: 6, maneuver: "Claw" },
  { re: /\b(tail|buffet|punch|butt|wings?)\b/i, difficulty: 6, maneuver: "Punch" }
];
export function naturalAttack(name) { return NATURAL_ATTACKS.find(m => m.re.test(String(name ?? ""))) ?? null; }

const WORD_NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };

/**
 * The damage a natural-weapon power describes: "Strength + 2 lethal", "Seven dice lethal", "Bite for five dice".
 * A total of dice becomes Strength + the rest when it is at least the creature's Strength (as M20's animals are
 * statted), otherwise that many dice. Returns {base, strength, type} or null when the text gives no damage.
 */
export function naturalDamage(text, strength = 0, name = "") {
  const t = String(text ?? "").replace(/<[^>]+>/g, " ").toLowerCase();
  const type = /aggravated/.test(t) ? "aggravated" : /lethal/.test(t) ? "lethal" : /bashing/.test(t) ? "bashing"
    : /\b(bite|claw|talon|fang|gore|horn|tusk|beak|rake|sting)/i.test(name) ? "lethal" : "bashing";
  const plus = /strength\s*(?:\+\s*(\d+))?/.exec(t);
  if (plus) return { base: Number(plus[1] ?? 0), strength: true, type };
  const n = /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?:dice|die)\b/.exec(t);
  if (!n) return null;
  const total = Number(n[1]) || WORD_NUM[n[1]] || 0;
  if (!total) return null;
  return total >= strength && strength > 0 ? { base: total - strength, strength: true, type } : { base: total, strength: false, type };
}

/**
 * A natural-weapon power (Bite, Claw...) as a weapon for rollAttack, so it gets the target's defences, the damage
 * button and soak like any weapon. Null when the power isn't a natural attack or its description gives no damage.
 */
export function powerAsWeapon(actor, power) {
  const nat = naturalAttack(power?.name);
  if (!nat || power.system?.pool) return null;
  const damage = naturalDamage(power.system?.description, actor.system?.attributes?.strength?.value ?? 0, power.name);
  if (!damage) return null;
  return { name: power.name, uuid: "", system: { kind: "brawl", attribute: nat.first === "attribute.strength" ? "strength" : "dexterity", ability: "brawl",
    difficulty: nat.difficulty, damage, damageText: `${damage.strength ? `Str${damage.base ? ` + ${damage.base}` : ""}` : `${damage.base} ${damage.base === 1 ? "die" : "dice"}`} ${damage.type}`,
    range: 0, rate: 1, clip: 0, ammo: 0, conceal: "" } };
}

/**
 * Fill an empty trait slot with the usual partner so most rolls need no picking (the dialog still lets the player change it):
 * an Ability gets its usual Attribute; a power whose dice pool names traits uses them; a natural-weapon power rolls its
 * attack (Dexterity + Brawl at the maneuver's difficulty).
 */
function defaultTraits(actor, preset) {
  let { first, second, difficulty, hint } = preset;
  const itemOf = key => key?.startsWith("item.") ? actor.items.get(key.slice(5)) : null;
  if (!first && second?.startsWith("ability.")) {
    const attr = MTA.abilityAttribute[second.slice(8)];
    if (attr) first = `attribute.${attr}`;
  } else if (!first && itemOf(second)?.type === "ability") {
    first = `attribute.${MTA.abilityGroupAttribute[itemOf(second).system.group] ?? "dexterity"}`;
  }
  const power = itemOf(first);
  if (power?.type === "power" && !second) {
    const text = String(power.system.pool ?? "").toLowerCase();
    const named = [];
    for (const keys of Object.values(MTA.attributes)) for (const k of keys) if (text.includes(k)) named.push(`attribute.${k}`);
    for (const k of Object.values(MTA.abilities).flat()) if (text.includes(MTA.abilityLabels[k].toLowerCase())) named.push(`ability.${k}`);
    const nat = named.length ? null : naturalAttack(power.name);
    if (named.length >= 2) [first, second] = named;
    else if (named.length === 1) second = named[0];
    else if (nat) {
      first = nat.first ?? "attribute.dexterity"; second = "ability.brawl";
      if (!difficulty || difficulty === 6) difficulty = nat.difficulty;
      hint = hint || `${nat.maneuver} attack (${nat.ref ?? "M20 p. 447"}). Damage is in ${power.name}'s description; a natural weapon item rolls damage for you.`;
    }
  }
  return { ...preset, first, second, difficulty, hint };
}

export async function rollTrait(actor, preset = {}) {
  preset = defaultTraits(actor, preset);
  if (!preset.direct && preset.defence) {
    if (Turn.isDesperate(actor)) {
      if (preset.defence === "dodge") return Turn.desperateDodge(actor);
      return ui.notifications.warn("Desperate defence allows only dodging this turn (M20 p. 411).");
    }
    if (queued(actor, preset)) return Turn.addDefence(actor, preset.defence);
  } else if (!preset.direct && Turn.isDesperate(actor)) {
    return ui.notifications.warn("Desperate defence: this character can do nothing else this turn (M20 p. 411). Turn it off in the tray to act.");
  }
  const toTray = queued(actor, preset);
  const cap = num(preset.cap);
  // A vehicle's Maneuverability caps the driving pool (M20 p. 458).
  const maxPool = num(preset.maxPool);
  const choices = traitChoices(actor);
  const first = resolveTrait(actor, preset.first);
  const second = resolveTrait(actor, preset.second);
  const hasSpec = (first.value >= 4 && first.spec) || (second.value >= 4 && second.spec);
  const penalty = actor.system.woundPenalty ?? 0;
  const data = {
    choices, first: preset.first ?? "", second: preset.second ?? "", difficulty: preset.difficulty ?? 6, needed: preset.needed ?? 1,
    specialty: !!hasSpec, specNames: [first.value >= 4 && first.spec, second.value >= 4 && second.spec].filter(Boolean).join(", "),
    penalty, willpowerLeft: preset.noWillpower ? 0 : (actor.system.willpower?.value ?? 0),
    dice: num(preset.dice), cap, hint: preset.hint ?? "", toTray,
    forceWillpower: !!preset.forceWillpower, noWillpower: !!preset.noWillpower,
    boostAttack: preset.defence ? null : boostOf(actor, "boostAttack"), canPower: actor.type === "mage" && !preset.defence && !cap,
    canPushPain: (actor.system.woundPenalty ?? 0) < 0 && !painPushed(actor) && (actor.system.willpower?.value ?? 0) > 0,
    pastLives: preset.defence ? 0 : actor.getFlag?.("mta20", "pastLives") ?? 0, dream: preset.defence ? 0 : actor.getFlag?.("mta20", "dream") ?? 0,
    ext: preset.ext ?? null
  };
  // Destiny and Past Lives are rolled at difficulty 8 (M20 pp. 311, 319).
  const bgOf = k => k?.startsWith?.("item.") ? actor.items.get(k.slice(5)) : null;
  if (!preset.difficulty && [preset.first, preset.second].some(k => /destiny|past lives/i.test(bgOf(k)?.name ?? ""))) data.difficulty = 8;
  const form = await formDialog({
    title: `${actor.name}: ${toTray ? "Add to This Turn" : "Roll Dice"}`, template: "dialog/trait-roll.hbs", data,
    label: toTray ? "Add to turn" : "Roll", icon: toTray ? "fa-solid fa-layer-group" : "fa-solid fa-dice-d10",
    render: (event, dialog) => {
      const el = dialog.element;
      const update = () => {
        const f = new (FDE())(el.querySelector("form")).object;
        const a = resolveTrait(actor, f.first), b = resolveTrait(actor, f.second);
        // Armour's penalty is ticked whenever a Dexterity trait is in the roll (unless changed by hand).
        const dexIn = f.first === "attribute.dexterity" || f.second === "attribute.dexterity";
        el.querySelectorAll(".mta-cond[data-dex]:not([data-touched]) input[type=checkbox]").forEach(cb => { cb.checked = dexIn; });
        Object.assign(f, new (FDE())(el.querySelector("form")).object);
        const cond = readConditions(f);
        showConditionTotal(el, cond);
        el.querySelector("[data-preview=diff]").textContent = Math.max(2, num(f.difficulty, 6) + cond.diff);
        let pool = (f.useDream && data.dream ? data.dream : b.value) + a.value + num(f.dice) + cond.dice + (f.usePastLives ? data.pastLives : 0);
        const take = el.querySelector("[data-take-it]");
        if (take) take.hidden = !(Math.max(2, num(f.difficulty, 6) + cond.diff) <= 4 && pool >= 4 && !inFight(actor));
        // Multiple actions: this action's share of the split pool (M20 p. 388).
        if (cap > 0) pool = Math.min(pool, cap);
        if (maxPool > 0 && pool > maxPool) pool = maxPool;
        el.querySelector("[data-preview=pool]").textContent = Math.max(0, pool) + (maxPool > 0 && pool >= maxPool ? ` (Maneuverability ${maxPool})` : "");
        // Every speciality on the chosen traits, with whether it counts yet (4+ dots) or is flavour.
        const specs = [a, b].filter(t => String(t.spec ?? "").trim()).map(t => t.value >= 4
          ? `<span class="mta-spec-flag on">★</span> <b>${foundry.utils.escapeHTML(t.spec)}</b> (${foundry.utils.escapeHTML(t.label)} ${t.value}): applies when it fits; each 10 counts twice`
          : `<span class="mta-spec-flag">◇</span> <i>${foundry.utils.escapeHTML(t.spec)}</i> (${foundry.utils.escapeHTML(t.label)} ${t.value}): flavour until 4 dots`);
        const line = el.querySelector("[data-preview=spec]");
        line.innerHTML = specs.length ? `Specialities: ${specs.join(" · ")}` : "No specialities on these traits.";
      };
      mountConditions(el, preset.noConditions ? [] : [...autoConditions(actor, { dex: preset.first === "attribute.dexterity" || preset.second === "attribute.dexterity" }), ...(preset.extraConds ?? [])], update);
      el.querySelector(".mta-cond-list")?.addEventListener("click", ev => { const r = ev.target.closest?.(".mta-cond[data-dex]"); if (r && ev.target.type === "checkbox") r.dataset.touched = "1"; });
      el.addEventListener("change", update);
      el.addEventListener("input", update);
      update();
    }
  });
  if (!form) return null;
  const a = resolveTrait(actor, form.first), b = resolveTrait(actor, form.second);
  const cond = readConditions(form);
  // Pushing through the pain (M20 p. 330): 1 Willpower, wound penalties ignored this turn.
  if (form.pushPain && cond.wounds && await pushThroughPain(actor)) { cond.dice -= cond.wounds; cond.parts.push({ label: "pushed through the pain", value: -cond.wounds }); cond.notes.push("pushed through the pain (1 Willpower)"); cond.wounds = 0; }
  const pen = cond.wounds;
  // Dream in place of the Ability, Past Lives dice (M20 pp. 311, 319): used up by this roll.
  const dreamUsed = form.useDream && data.dream ? data.dream : null;
  if (dreamUsed !== null) { cond.parts.push({ label: `Dream in place of ${b.label}`, value: dreamUsed - b.value }); cond.notes.push("Dream"); await actor.unsetFlag("mta20", "dream"); }
  if (form.usePastLives && data.pastLives) { cond.parts.push({ label: "Past Lives", value: data.pastLives }); cond.notes.push(`Past Lives +${data.pastLives}`); await actor.unsetFlag("mta20", "pastLives"); }
  let full = a.value + (dreamUsed ?? b.value) + num(form.dice) + cond.dice + (form.usePastLives ? data.pastLives : 0);
  if (maxPool > 0 && full > maxPool) { cond.notes.push(`capped at Maneuverability ${maxPool}`); full = maxPool; }
  const tBoost = form.useBoost ? (data.boostAttack?.n ?? 0) : 0;
  if (tBoost) { await clearBoost(actor, "boostAttack"); cond.notes.push(`magick −${tBoost}`); }
  const diffFinal = Math.max(2, num(form.difficulty, 6) + cond.diff - tBoost);
  const title = preset.title ?? [a.label, b.label].filter(Boolean).join(" + ");
  if (form.takeIt && diffFinal <= 4 && full >= 4) {
    return ChatMessage.implementation.create({ speaker: ChatMessage.implementation.getSpeaker({ actor }),
      content: `<div class="mta-card mta-roll success"><header class="mta-card-head"><img src="${actor.img}" alt=""/><div><h3>${foundry.utils.escapeHTML(title)}</h3><div class="mta-card-sub">${full} dice · difficulty ${diffFinal}</div></div></header><p class="mta-good"><b>Automatic success</b>: no roll needed (M20 p. 386).</p></div>` }, messageOptions());
  }
  const notes = [...cond.notes];
  if (num(form.dice)) notes.push(`${num(form.dice) > 0 ? "+" : ""}${num(form.dice)} dice`);
  const parts = [{ label: a.label, value: a.value, keep: true }, b.label ? { label: b.label, value: b.value, keep: true } : null,
    num(form.dice) ? { label: preset.diceLabel ?? "bonus", value: num(form.dice) } : null, ...cond.parts].filter(Boolean);
  const exec = ({ pool = full, willpower = !!form.willpower, note = preset.note ?? "" } = {}) => useUpStorytellerMods(actor, cond.stIds).then(() => rollPool({
    actor, title, subtitle: [...notes, note].filter(Boolean).join(" · "), pool: Math.max(0, Math.min(full, pool)), difficulty: diffFinal,
    specialty: !!form.specialty, willpower, penalty: pen, parts, needed: Math.max(1, num(form.needed, 1)),
    flags: { conds: cond.list, baseDiff: num(form.difficulty, 6), diff: diffFinal, ...(preset.chase ? { chase: preset.chase, chaseWho: actor.uuid } : {}) },
    whisper: preset.secret ? [...new Set([game.user.id, ...game.users.filter(u => u.isGM).map(u => u.id)])] : undefined
  })).then(async r => {
    // Destiny, Past Lives, Dream (M20 pp. 311, 319).
    const bg = [bgOf(form.first), bgOf(form.second)].find(i => i?.type === "background");
    if (bg && r && !r.botch && r.successes > 0) {
      if (/destiny/i.test(bg.name)) await appendToMessage(r.message, "", [{ action: "destinyWp", label: `Regain ${r.successes} Willpower`, icon: "fa-solid fa-star", tooltip: "Destiny (M20 p. 311): once a session, each success restores a point of Willpower", data: { actor: actor.uuid, n: r.successes } }]);
      if (/past lives/i.test(bg.name)) { await actor.setFlag("mta20", "pastLives", r.successes); await appendToMessage(r.message, `<p class="mta-good">Past Lives: +${r.successes} dice wait for an upcoming Ability roll (M20 p. 319).</p>`); }
      if (/dream|hypercram/i.test(bg.name)) { await actor.setFlag("mta20", "dream", bg.system.value); await appendToMessage(r.message, `<p class="mta-good">Dream: for one task, use ${bg.system.value} in place of an Ability (M20 p. 311).</p>`); }
    }
    // Extended actions (M20 p. 389): add up successes; a failure makes no progress; a botch ruins it all.
    if (r && (form.extended || preset.ext)) {
      const ext = preset.ext ? { ...preset.ext } : { target: Math.max(2, num(form.extTarget, 5)), total: 0, rolls: 0 };
      ext.rolls += 1;
      let line;
      if (r.botch) line = `<li class="mta-paradox">The botch ruins the whole task.</li>`;
      else {
        ext.total += r.outcome === "success" ? r.successes : 0;
        line = `<li><b>Extended:</b> ${ext.total} / ${ext.target} successes after ${ext.rolls} roll${ext.rolls > 1 ? "s" : ""}.</li>${ext.total >= ext.target ? `<li class="mta-good">Done.</li>` : ""}`;
      }
      await appendToMessage(r.message, `<ul class="mta-card-lines">${line}</ul>`, !r.botch && ext.total < ext.target ? [{ action: "extendTrait", label: "Continue", icon: "fa-solid fa-hourglass-half",
        data: { actor: actor.uuid, first: form.first ?? "", second: form.second ?? "", difficulty: num(form.difficulty, 6), title: preset.title ?? "", ext: JSON.stringify(ext) } }] : []);
    }
    // Abilities and magick (M20 p. 532): this roll's successes lower the next casting's difficulty.
    if (form.powerMagick && r?.successes > 0 && !r.botch) {
      await setBoost(actor, "boostMagick", r.successes, title);
      await appendToMessage(r.message, `<p class="mta-good">Focuses the next casting: −${Math.min(3, r.successes)} difficulty.</p>`);
    }
    // Resisted rolls and teamwork (M20 pp. 390-391): someone else can roll against this, or join in.
    if (r && !preset.defence && !cap && !preset.ext && !form.extended) await appendToMessage(r.message, "", [
      { action: "resistRoll", label: "Resist", icon: "fa-solid fa-people-arrows", tooltip: "Roll against this: your successes take away these (M20 p. 390)", data: { who: actor.name, successes: r.botch ? 0 : r.successes, difficulty: diffFinal, title } },
      { action: "joinIn", label: "Join in", icon: "fa-solid fa-people-group", tooltip: "Help: your successes are added to these (M20 p. 391)", data: { successes: r.botch ? 0 : r.successes, difficulty: diffFinal, title } }]);
    // Trying again after a failure is at +1 difficulty, adding up (M20 p. 391).
    if (r?.outcome === "failure" && !preset.defence && !cap) await appendToMessage(r.message, "", [{ action: "retryTrait", label: "Try again (+1)", icon: "fa-solid fa-arrow-rotate-right",
      tooltip: "Each new attempt after a failure is at +1 difficulty (M20 p. 391)", data: { actor: actor.uuid, first: form.first ?? "", second: form.second ?? "", difficulty: num(form.difficulty, 6), needed: num(form.needed, 1), title: preset.title ?? "" } }]);
    return r;
  });
  if (toTray) return Turn.add(actor, { label: title, detail: `${full} dice · difficulty ${diffFinal}`, full, willpower: !!form.willpower, exec });
  if (cap > 0) return exec({ pool: cap, willpower: preset.forceWillpower || !!form.willpower });
  return exec();
}

/** Quick Willpower roll (pool = permanent Willpower). */
export async function rollWillpower(actor) {
  return rollTrait(actor, { first: "willpower", title: "Willpower" });
}

/* -------------------------------------------- */
/*  Magick                                      */
/* -------------------------------------------- */

/** Vulgar magick where Sleepers are present is witnessed (zone scenes). In the Victorian era the Territory decides, not witnesses. */
function castStyle(style, zone) { return style === "vulgar" && zone?.sleepers && !isVictorian() ? "witnessed" : style; }

/** Zone notes for the cast dialog: the band to the target and whether Sleepers are watching. */
function castZoneNotes(zone) {
  if (!zone && !isVictorian()) return [];
  const notes = [];
  if (zone?.band) {
    const b = zone.band.key;
    notes.push({ warn: b === "distant", text: b === "distant"
      ? `${zone.target} is Distant (out of sight and reach): the Effect needs Correspondence (2 to sense, 3 to affect them) or a sympathetic link.`
      : `${zone.target} is ${zone.band.label}${b === "far" ? " (next zone, in sight: no Correspondence needed)" : ""}.` });
  }
  if (isVictorian()) {
    const t = TERRITORIES[sceneTerritory()];
    notes.push(t?.hint ? { warn: sceneTerritory() === "flux", text: `Territory: ${t.label}. ${t.hint}` }
      : { text: "No Territory is set for this scene (Scene configuration): the Storyteller decides whether the Effect is elegant, uncanny or catastrophic here." });
  } else if (zone?.sleepers) notes.push({ warn: true, text: `Sleepers present: ${zone.witnesses || zone.zone}. Vulgar magick here is witnessed.` });
  return notes;
}

/** Compute the casting difficulty using the M20 rules (pp. 501-503). */
export function magickDifficulty({ highest, style, mods = 0, quintessence = 0, boost = 0 }) {
  const baseAdd = MTA.castingStyles[style]?.base ?? 3;
  const base = highest + baseAdd;
  const capped = Math.max(-3, Math.min(3, mods));
  // Quintessence lowers the difficulty, but the final result can sit no more than 3 below the base,
  // and no Earthly Effect falls below difficulty 3.
  let diff = base + capped - quintessence;
  diff = Math.max(diff, base - 3, 3);
  // Violence enhances magick (M20 p. 414): up to -3 more from a focusing act of violence, never below 3.
  diff = Math.max(3, diff - Math.max(0, Math.min(3, boost)));
  const usefulQ = Math.max(0, base + capped - Math.max(base - 3, 3));
  return { base, capped, diff, usefulQ };
}

/** Paradox gained from one casting (M20 pp. 546-547; Revised option p. 550). */
export function paradoxGained({ style, highest, outcome }) {
  if (isVictorian()) {
    // M20 Victorian Age pp. 130-131: Elegant 0 (botch 1); Uncanny 1 (botch 1 + highest); Catastrophic 2 (botch 2 + 2 x highest).
    if (outcome === "botch") return style === "coincidental" ? 1 : style === "vulgar" ? 1 + highest : 2 + 2 * highest;
    if (style === "coincidental" || outcome !== "success" || victorianResonance()) return 0;
    return style === "vulgar" ? 1 : 2;
  }
  const revised = setting("paradoxRule") === "revised";
  if (outcome === "botch") {
    if (style === "coincidental") return highest;
    if (style === "vulgar") return 1 + highest;
    return 2 + 2 * highest;
  }
  if (style === "coincidental") return 0;
  if (revised && outcome === "success") return style === "witnessed" ? highest + 1 : highest;
  return 1;
}

/** Rote styles: a rote can be cast only one way, or either way (coincidentally with the right cover, or openly). */
/* -------------------------------------------- */
/*  Magick and violence (M20 pp. 413-415)       */
/* -------------------------------------------- */
/** Is this actor in a combat that has started? (Fast-casting applies in a fight.) */
function inFight(actor) { return !!game.combat?.started && game.combat.combatants.some(c => c.actor?.id === actor.id); }
/** A pending bonus from magick to the next attack, or from violence to the next casting: {n, from}. */
const boostOf = (actor, key) => { const b = actor.getFlag?.("mta20", key); return b?.n > 0 ? b : null; };
async function setBoost(actor, key, n, from) { await actor.setFlag("mta20", key, { n: Math.max(1, Math.min(3, n)), from }); }
async function clearBoost(actor, key) { if (actor.getFlag?.("mta20", key)) await actor.unsetFlag("mta20", key); }

/* -------------------------------------------- */
/*  Optional rule: dividing successes (M20 p. 538) */
/* -------------------------------------------- */
const DIV_DURATIONS = ["One turn (no extra)", "One scene (+1)", "One day (+2)", "One story (+3)", "Six months (+4)"];
const DIV_INTERVAL = ["", "scene", "day", "story", "six months"];
/** What a split costs: 1 per extra target, 1 per 2 health levels, 1 per duration step. */
export function divideCost({ targets = 0, damage = 0, duration = 0 }) { return Math.max(0, targets) + Math.ceil(Math.max(0, damage) / 2) + Math.max(0, Math.min(4, duration)); }
/** The planner's values from the Cast Magick form; the base comes from the Successes needed box. */
function divPlan(f, base = 1) {
  const p = { base: Math.max(1, base), targets: Math.max(0, num(f["div.targets"])), damage: Math.max(0, num(f["div.damage"])),
    type: f["div.type"] || "lethal", duration: Math.max(0, Math.min(4, num(f["div.duration"]))) };
  p.damage += p.damage % 2;   // damage comes in pairs of health levels
  p.needed = p.base + divideCost(p);
  return p;
}
/**
 * What an Effect needs, from the M20 charts (p. 504): the feat's base, and the reach of Correspondence, Time
 * and a Gauntlet crossing. The Effect needs the largest of these.
 */
export function successesNeeded(f, lv) {
  const has = k => (lv[MTA.spheres.indexOf(k)] ?? 0) > 0;
  const why = [];
  const feat = MTA.magickFeats.find(x => x.n === num(f["need.feat"], 1)) ?? MTA.magickFeats[0];
  let n = feat.n; why.push(`${feat.label.replace(/ \(.*/, "").toLowerCase()} ${feat.n}`);
  const corr = String(f["need.corr"] ?? "0");
  if (has("correspondence") && corr !== "0") {
    const tp = corr.startsWith("t"), k = num(tp ? corr.slice(1) : corr);
    const row = tp ? MTA.teleportDestinations.find(x => x.n === k) : MTA.correspondenceRanges.find(x => x.n === k);
    if (row) { n = Math.max(n, k); why.push(tp ? `teleport ${row.label} ${k}` : `reach ${row.range} ${k}`); }
  }
  const time = num(f["need.time"]);
  if (has("time") && time) { const row = MTA.timeSpans.find(x => x.n === time); n = Math.max(n, time); why.push(`${row?.label ?? "through time"} ${time}`); }
  if (f.gauntlet) { const g = MTA.gauntletNeed(num(f.gauntletRating, 6)); n = Math.max(n, g); why.push(`Gauntlet ${num(f.gauntletRating, 6)}: ${g}`); }
  return { n, why: why.join(" · ") };
}
/** What a successful roll's successes reach on the charts, for the card. */
function chartReach(successes, lv, { divide = false } = {}) {
  const has = k => (lv[MTA.spheres.indexOf(k)] ?? 0) > 0;
  const out = [];
  // Forces adds one automatic success to damage (M20 p. 504), not to duration.
  const dd = MTA.damageOrDuration(successes), dmg = MTA.damageOrDuration(successes + (has("forces") ? 1 : 0))?.damage ?? 0;
  if (dd && !divide) out.push(`<b>Damage or duration</b> (one, not both): ${dmg ? `${dmg} health levels${has("forces") ? " (with Forces' extra success)" : ""}` : "no damage"}, or it lasts ${dd.duration}`);
  if (has("correspondence")) { const r = MTA.correspondenceRanges[Math.min(6, successes) - 1]; if (r) out.push(`<b>Correspondence reaches</b> ${r.range}, or works through ${r.link}`); }
  if (has("time")) { const t = [...MTA.timeSpans].reverse().find(x => successes >= x.n); if (t) out.push(`<b>Time reaches</b> ${t.label}`); }
  return out;
}
/** A split in words, for the card. */
function divideText({ targets = 0, damage = 0, type = "lethal", duration = 0 }) {
  const bits = [];
  if (targets) bits.push(`${targets + 1} targets`);
  if (damage) bits.push(`${damage} ${type} damage${duration ? `, repeating each ${DIV_INTERVAL[duration]} (time-release)` : ""}`);
  if (duration && !damage) bits.push(`lasts ${DIV_DURATIONS[duration].replace(/ \(.*/, "").toLowerCase()}`);
  return bits.join(" · ") || "one target, no damage, lasts a turn";
}
/** The card's buttons for a split: apply its damage, and spend any spare successes. */
function divideButtons({ actor, plan, spare, title, targets }) {
  const out = [];
  if (plan.damage > 0) out.push({ action: "apply", label: `Apply ${plan.damage} ${plan.type}`, icon: "fa-solid fa-heart-crack",
    tooltip: "Apply this damage to the targeted (or selected) tokens, with a soak roll", data: { amount: plan.damage, type: plan.type, soak: "1", source: title, targets: targets.join(",") } });
  if (spare > 0) out.push({ action: "divide", label: `Divide ${spare} spare success${spare > 1 ? "es" : ""}`, icon: "fa-solid fa-code-branch",
    tooltip: "Spend the successes beyond the base on targets, damage or duration (M20 p. 538)",
    data: { actor: actor.uuid, spare, plan: JSON.stringify(plan), title, targets: targets.join(",") } });
  return out;
}
/** Damage from a casting's successes (M20 pp. 503-504, 543): amount from the Base Damage chart, the type the player's call. */
async function magickDamage(b) {
  const s = num(b.successes) + (b.forces === "1" ? 1 : 0);
  const amount = s <= 1 ? 0 : s === 2 ? 2 : s === 3 ? 6 : s === 4 ? 8 : s === 5 ? 10 : s * 2;
  const def = b.mindOnly === "1" ? "psychic" : "lethal";
  const opts = { psychic: "Psychic (Mind: bashing, soaked with Willpower)", bashing: "Bashing", lethal: "Lethal", aggravated: "Aggravated" };
  const content = `<form class="mta-roll-form"><p class="mta-hint">${num(b.successes)} success${num(b.successes) > 1 ? "es" : ""}${b.forces === "1" ? " + 1 for Forces" : ""} → <b>${amount}</b> health levels on the Base Damage chart.
    Aggravated: fire or electricity from Forces, vulgar Life, Entropy or Prime that tears at the Pattern, or any Effect charged with Prime 2 and a point of Quintessence (M20 p. 543).</p>
    <div class="mta-form-row"><label>Damage <input type="number" name="amount" value="${amount}" min="0" max="40"></label>
    <label>Type <select name="type">${Object.entries(opts).map(([k, v]) => `<option value="${k}" ${k === def ? "selected" : ""}>${v}</option>`).join("")}</select></label>
    <label class="mta-check"><input type="checkbox" name="soak" checked><span>Allow a soak roll</span></label></div></form>`;
  const f = await foundry.applications.api.DialogV2.prompt({ window: { title: `${b.label}: damage` }, classes: ["mta20", "mta-dialog"], content,
    ok: { label: "Apply", icon: "fa-solid fa-heart-crack", callback: (_e, btn) => new (FDE())(btn.form).object }, rejectClose: false });
  if (!f || !num(f.amount)) return;
  let targets = b.targets ? (await Promise.all(b.targets.split(",").map(u => fromUuid(u)))).filter(Boolean).map(t => t.actor ?? t) : [];
  if (!targets.length) targets = [...game.user.targets].map(t => t.actor).filter(Boolean);
  if (!targets.length) return ui.notifications.warn("Target the tokens that take the damage.");
  const psychic = f.type === "psychic";
  for (const t of targets) {
    if (!t.isOwner) { ui.notifications.warn(`You don't own ${t.name}; ask the Storyteller to apply the damage.`); continue; }
    await soakAndApply(t, num(f.amount), psychic ? "bashing" : f.type, { soak: !!f.soak, source: b.label, psychic });
  }
}

/** A target resists a Mind Effect with Willpower (M20 p. 544): each success removes one of the Effect's. */
async function resistMind(b) {
  const doc = await fromUuid(b.target);
  const target = doc?.actor ?? doc;
  if (!target) return ui.notifications.warn("That target is no longer in the scene.");
  if (!target.isOwner) return ui.notifications.warn(`Only ${target.name}'s owner can resist.`);
  // Sleepers must spend a point of Willpower to fight it off; mages and Night-Folk resist for free.
  const sleeper = ["mortal", "sorcerer"].includes(target.type);
  if (sleeper) {
    const wp = target.system.willpower?.value ?? 0;
    if (wp < 1) return ui.notifications.warn(`${target.name} has no Willpower left to resist with.`);
    await target.update({ "system.willpower.value": wp - 1 });
  }
  const r = await rollTrait(target, { first: "willpower", difficulty: 6, title: "Resist (Willpower)", direct: true, noConditions: true,
    note: `against ${b.label}${sleeper ? " · 1 Willpower spent" : ""}`, hint: "Each success removes one of the Effect's successes (M20 p. 544)." });
  if (!r) return;
  const hits = num(b.successes), blocked = r.botch || r.outcome !== "success" ? 0 : r.successes, left = Math.max(0, hits - blocked);
  await ChatMessage.implementation.create({ speaker: ChatMessage.implementation.getSpeaker({ actor: target }),
    flags: { mta20: { kind: "defence", exchange: b.attack, defence: { type: "Willpower", who: target.name, hits, blocked, left, magick: true, botch: !!r.botch } } },
    content: `<div class="mta-card mta-roll mta-defence-result ${left ? "success" : "failure"}"><ul class="mta-card-lines"><li><b>${foundry.utils.escapeHTML(b.label)}</b>: ${hits} − resisted ${blocked} = <b>${left}</b></li>
      <li class="${left ? "mta-paradox" : "mta-good"}">${left ? `The Effect still takes hold on ${foundry.utils.escapeHTML(target.name)} with ${left} success${left > 1 ? "es" : ""}.` : `${foundry.utils.escapeHTML(target.name)} throws it off.`}</li></ul></div>` }, messageOptions());
}

/** Spend spare successes after the roll: a small form, then a new line and buttons on the card. */
async function divideAfter(message, b) {
  const plan = JSON.parse(b.plan || "{}"), spare = num(b.spare);
  const content = `<form class="mta-roll-form"><p class="mta-hint">${spare} spare success${spare > 1 ? "es" : ""} to spend. Extra target 1 each · 2 health levels of damage 1 · each duration step 1.</p>
    <div class="mta-form-row"><label>Extra targets <input type="number" name="targets" value="0" min="0" max="${spare}"/></label>
    <label>More damage <input type="number" name="damage" value="0" min="0" max="${spare * 2}" step="2"/></label></div>
    <div class="mta-form-row"><label>Damage type <select name="type">${["lethal", "bashing", "aggravated"].map(t => `<option value="${t}" ${t === plan.type ? "selected" : ""}>${t[0].toUpperCase() + t.slice(1)}</option>`).join("")}</select></label>
    <label>Longer duration <select name="duration">${DIV_DURATIONS.map((d, i) => `<option value="${i}">${i ? `+${i} step${i > 1 ? "s" : ""}` : "no change"}</option>`).join("")}</select></label></div></form>`;
  const f = await foundry.applications.api.DialogV2.prompt({ window: { title: `${b.title}: divide successes` }, classes: ["mta20", "mta-dialog"], content,
    ok: { label: "Spend", icon: "fa-solid fa-code-branch", callback: (_e, btn) => new (FDE())(btn.form).object }, rejectClose: false });
  if (!f) return;
  const add = { targets: num(f.targets), damage: num(f.damage) + (num(f.damage) % 2), duration: num(f.duration) };
  const cost = divideCost(add);
  if (cost > spare) return ui.notifications.warn(`That costs ${cost} successes; only ${spare} are spare.`);
  if (!cost) return;
  const next = { ...plan, type: f.type || plan.type, targets: (plan.targets ?? 0) + add.targets, damage: (plan.damage ?? 0) + add.damage,
    duration: Math.min(4, (plan.duration ?? 0) + add.duration) };
  const left = spare - cost;
  const actor = await fromUuid(b.actor);
  // The card is rewritten with the new split: the old buttons for the split go, the new ones come.
  const tpl = document.createElement("template"); tpl.innerHTML = message.content;
  tpl.content.querySelectorAll('[data-mta-action="divide"], [data-mta-action="apply"]').forEach(x => x.remove());
  const line = tpl.content.querySelector("[data-divide-line]");
  if (line) line.innerHTML = `<b>Dividing successes:</b> ${divideText(next)}${left ? ` · ${left} spare` : ""}`;
  await message.update({ content: tpl.innerHTML });
  await appendToMessage(message, "", divideButtons({ actor, plan: next, spare: left, title: b.title, targets: b.targets ? b.targets.split(",") : [] }));
}

export const ROTE_STYLES = { coincidental: "Coincidental", vulgar: "Vulgar", either: "Coincidental or vulgar" };

/**
 * What a rote costs in Paradox for its style and highest Sphere, from the world's Paradox rule:
 * { label, short (for lists), lines (one per way of casting it) }.
 */
export function roteParadox(style, highest) {
  const h = Math.max(0, Number(highest) || 0);
  const pv = paradoxGained({ style: "vulgar", highest: h, outcome: "success" });
  const pw = paradoxGained({ style: "witnessed", highest: h, outcome: "success" });
  const bc = paradoxGained({ style: "coincidental", highest: h, outcome: "botch" });
  const bv = paradoxGained({ style: "vulgar", highest: h, outcome: "botch" });
  const bw = paradoxGained({ style: "witnessed", highest: h, outcome: "botch" });
  const n = x => `${x} Paradox`;
  if (isVictorian()) {
    const pc = paradoxGained({ style: "witnessed", highest: h, outcome: "success" });
    const ele = `Elegant: no Straits on a success; a botch gives 1.`;
    const unc = `Uncanny: ${pv} Straits on a success (Catastrophic: ${pc}); a botch gives ${bv} (${bw} if catastrophic).`;
    const s = ROTE_STYLES[style] ? style : "coincidental";
    return { label: ROTE_STYLES[s], lines: s === "either" ? [ele, unc] : [s === "vulgar" ? unc : ele],
      short: s === "either" ? `elegant 0 / uncanny ${pv} Straits` : s === "vulgar" ? `uncanny · ${pv} Straits` : `elegant · botch 1` };
  }
  const coin = `Coincidental: no Paradox on a success; a botch gives ${n(bc)}.`;
  const vulg = `Vulgar: ${n(pv)} on a success${pw !== pv ? ` (${pw} with Sleeper witnesses)` : ""}; a botch gives ${n(bv)} (${bw} with Sleeper witnesses).`;
  const s = ROTE_STYLES[style] ? style : "coincidental";
  return {
    label: ROTE_STYLES[s],
    lines: s === "either" ? [coin, vulg] : [s === "vulgar" ? vulg : coin],
    short: s === "either" ? `coincidental 0 / vulgar ${pv} Paradox`
      : s === "vulgar" ? `vulgar · ${n(pv)}${pw !== pv ? ` (${pw} witnessed)` : ""}` : `coincidental · botch ${n(bc)}`
  };
}

/**
 * Cast a magickal Effect.
 * @param {Actor} actor  a mage
 * @param {object} [opts]  {rote: Item, extended: {target, total, rolls}}
 */
/* -------------------------------------------- */
/*  Improvised Effects, remembered              */
/* -------------------------------------------- */

/** The improvised Effects a mage has cast, newest first: { id, title, effect, spheres, style, summary, successes, uses, last }. */
export function improvisedList(actor) { return actor?.getFlag?.("mta20", "improvised") ?? []; }

/** Remember an improvised casting (the same name and Spheres update one entry). Returns the entry's id. */
export async function recordImprovised(actor, e) {
  if (!actor?.isOwner) return null;
  const list = foundry.utils.deepClone(improvisedList(actor));
  const key = x => `${(x.title ?? "").trim().toLowerCase()}|${MTA.spheres.map(k => x.spheres?.[k] ?? 0).join("")}`;
  const i = list.findIndex(x => key(x) === key(e));
  const old = i >= 0 ? list.splice(i, 1)[0] : null;
  const entry = { ...(old ?? {}), ...e, id: old?.id ?? foundry.utils.randomID(), uses: (old?.uses ?? 0) + 1, last: Date.now() };
  if (old && !e.summary) entry.summary = old.summary;
  if (old && !e.successes) entry.successes = old.successes;
  list.unshift(entry);
  await actor.setFlag("mta20", "improvised", list);
  return entry.id;
}

/** Open Cast Magick with a remembered improvised Effect filled in. */
export function castImprovised(actor, id, opts = {}) {
  const e = improvisedList(actor).find(x => x.id === id);
  if (!e) return ui.notifications.warn("That improvised Effect is no longer in the character's list.");
  return castMagick(actor, { ...opts, improvId: e.id, effect: e.effect || e.title,
    preset: { spheres: e.spheres, style: e.style, title: e.title !== e.effect ? e.title : "", summary: e.summary, successes: e.successes } });
}

export async function forgetImprovised(actor, id) {
  return actor.setFlag("mta20", "improvised", improvisedList(actor).filter(x => x.id !== id));
}

/**
 * The Mage Reference journal (rules and tables, with the core book's charts): it's in the Mage compendium module
 * (mta-compendium.m20-reference), not the system. Without the module there is none, and its links are hidden.
 */
export const REFERENCE_ENTRY = "mta20Reference01";
export const referencePack = () => game.packs.get("mta-compendium.m20-reference") ?? null;
export async function referenceDoc() { const p = referencePack(); return p ? p.getDocument(REFERENCE_ENTRY).catch(() => null) : null; }

/** Open the Mage Reference: "spheres", "successes" or "casting" picks the page. Anyone can read it. */
export async function openReference(page = "spheres") {
  const doc = await referenceDoc();
  if (!doc) return ui.notifications.warn("The Mage Reference is in the Mage compendium module, which isn't installed or enabled here.");
  // A short name, or the start of a page title ("combat", "weapons", "magick charts").
  const pageId = { spheres: "mta20RefPage0001", successes: "mta20RefPage0002", casting: "mta20RefPage0003" }[page]
    ?? doc.pages.contents.find(p => p.name.toLowerCase().startsWith(String(page).toLowerCase()))?.id;
  return doc.sheet.render(true, pageId ? { pageId } : {});
}

/** Hover text for a Sphere in Cast Magick: what each rank does, the caster's own ranks marked. */
function sphereTip(k, rating, label) {
  const ranks = MTA.sphereRanks?.[k];
  if (!ranks) return "";
  const e = foundry.utils.escapeHTML;
  return `<div class="mta-sphere-tip"><b>${e(label)}</b>${rating ? ` <small>(you have ${rating})</small>` : " <small>(not known)</small>"}<ol>${ranks.map((r, i) =>
    `<li class="${i < rating ? "known" : ""}"><b>${"\u25CF".repeat(i + 1)}</b> ${e(r)}</li>`).join("")}</ol><small>Each rank includes the ones below it.</small></div>`;
}

export async function castMagick(actor, opts = {}) {
  if (actor.type !== "mage") return ui.notifications.warn("Only mages can cast magick.");
  if (!opts.direct && Turn.isDesperate(actor)) return ui.notifications.warn("Desperate defence: this character can do nothing else this turn (M20 p. 411).");
  // Extended rituals take many turns, so they never share a turn's split pool.
  const toTray = !opts.extended && queued(actor, opts);
  const s = actor.system;
  const rote = opts.rote ?? null;
  // A Talisman or Device casts with its own Arete; the user takes the Paradox (M20 p. 652).
  const wonder = opts.wonder ?? null;
  if (wonder) opts.preset = { ...(opts.preset ?? {}), spheres: wonder.system.spheres, style: wonder.system.vulgar ? "vulgar" : "coincidental", title: wonder.name };
  const avatar = actor.items.find(i => i.type === "background" && /^avatar|^genius/i.test(i.name))?.system.value ?? 0;
  const spheres = MTA.spheres.map(k => ({
    key: k, label: actor.sphereLabel(k), rating: s.spheres[k].value,
    value: rote ? rote.system.spheres[k] : (opts.preset?.spheres?.[k] ?? 0), tip: sphereTip(k, s.spheres[k].value, actor.sphereLabel(k))
  }));
  const rotes = actor.items.filter(i => i.type === "rote").map(r => ({ id: r.id, name: r.name, selected: r.id === rote?.id }));
  // Improvised Effects this mage has cast before, to cast again without the AI.
  const remembered = improvisedList(actor);
  const improvised = rote ? [] : remembered.map(e => ({ id: `imp:${e.id}`, name: e.title, selected: e.id === opts.improvId }));
  const zone = rangeContext(actor);
  /** The rote's effect text, Spheres and success notes, shown in the dialog when a rote is chosen. */
  const rotePreview = async r => {
    if (!r) return "";
    const TE = foundry.applications.ux.TextEditor.implementation;
    const desc = await TE.enrichHTML(r.system.description || "<p><em>No description yet. Open the rote to write one.</em></p>", { relativeTo: r });
    const extra = [
      r.system.successes && `<p><b>Successes:</b> ${foundry.utils.escapeHTML(r.system.successes)}</p>`,
      r.system.instruments && `<p><b>Instruments:</b> ${foundry.utils.escapeHTML(r.system.instruments)}</p>`
    ].filter(Boolean).join("");
    const px = roteParadox(r.system.style, r.system.highest);
    return `<div class="mta-rote-preview-head"><b>${foundry.utils.escapeHTML(r.name)}</b> · ${foundry.utils.escapeHTML(r.system.sphereText || "")} · ${px.label.toLowerCase()}</div>`
      + `<div class="mta-rote-paradox">${px.lines.map(l => `<p>${l}</p>`).join("")}</div>${desc}${extra}`;
  };
  /** The Effect Translator's pick (or a recorded effect being cast again): its name, summary and success notes. */
  let picked = opts.preset?.title ? { title: opts.preset.title, summary: opts.preset.summary ?? "", successes: opts.preset.successes ?? "" } : null;
  const showPicked = el => {
    const named = el.querySelector("[name=effectTitle]");
    if (named) named.value = picked?.title ?? "";
    const box = el.querySelector("[data-tr-picked]");
    if (!box) return;
    const e = foundry.utils.escapeHTML;
    box.innerHTML = picked ? `<b><i class="fa-solid fa-language"></i> ${e(picked.title)}</b>${picked.summary ? ` · ${e(picked.summary)}` : ""}`
      + `${picked.successes ? `<br><small><b>Successes:</b> ${e(picked.successes)}</small>` : ""}` : "";
    box.hidden = !picked;
  };
  const data = {
    spheres, rotes, improvised, rote: rote ? { id: rote.id, name: rote.name, preview: await rotePreview(rote) } : null,
    style: castStyle(opts.preset?.style ?? (rote?.system.style === "vulgar" ? "vulgar" : "coincidental"), zone),
    zoneNotes: castZoneNotes(zone),
    styles: MTA.castingStyles, modifiers: MTA.magickModifiers,
    /** A reminder of the caster's Resonance traits; the suits/opposes toggles stay a manual call. */
    resonance: (s.resonance ?? []).filter(r => r.name?.trim()).map(r => ({
      name: r.name.trim(), kind: MTA.resonanceKinds[r.kind] ?? r.kind, dots: "\u25CF".repeat(Math.max(0, r.value ?? 0))
    })),
    arete: wonder ? wonder.system.arete : s.effectiveArete, areteLabel: wonder ? `${wonder.name}'s Arete` : s.technocratic ? "Enlightenment" : "Arete",
    quintessence: s.wheel.quintessence, avatar, willpowerLeft: s.willpower.value,
    extended: opts.extended ?? null, effect: opts.effect ?? "", toTray,
    divide: !opts.extended && setting("dividingSuccesses"), divDurations: DIV_DURATIONS,
    needs: { feats: MTA.magickFeats, ranges: MTA.correspondenceRanges, teleport: MTA.teleportDestinations, time: MTA.timeSpans,
      feat: game.user.targets.size ? 2 : 1 },
    targetWp: (() => { const t = [...game.user.targets][0]?.actor; return t ? Math.max(4, t.system?.willpower?.max ?? t.system?.willpower?.value ?? 0) : 0; })(),
    gauntlet: canvas.scene?.getFlag?.("mta20", "gauntlet") ?? 6,
    sanctum: actor.items.find(i => i.type === "background" && /sanctum|laboratory/i.test(i.name))?.system.value ?? 0,
    get sanctumBonus() { return this.sanctum >= 4 ? 2 : this.sanctum >= 2 ? 1 : 0; },
    modifierRetry: opts.retry ?? (opts.extended ? (opts.extended.fails ?? 0) : 0),
    fastCast: !opts.extended && inFight(actor) && !doRating(actor), doFocus: doRating(actor) > 0, boostMagick: boostOf(actor, "boostMagick"),
    weapons: opts.extended ? [] : actor.items.filter(i => i.type === "weapon").map(w => ({ id: w.id, name: w.name })),
    canTranslate: aiReady(),
    get advOpen() { return !!(this.fastCast || this.boostMagick || this.targetWp || this.sanctum && opts.extended); }
  };
  const compute = f => {
    const lv = MTA.spheres.map(k => num(f[`sphere.${k}`]));
    const highest = Math.max(0, ...lv);
    let mods = num(f.modifier);
    for (const m of MTA.magickModifiers) if (f[`mod.${m.id}`]) mods += m.value;
    // Fast-casting in a fight: +1, unless the mage focuses through martial arts or a weapon (M20 p. 414).
    const fast = !!f.fastCast && !f.violencePractice && !f.focusWeapon;
    if (fast) mods += 1;
    const boost = f.useBoost ? (data.boostMagick?.n ?? 0) : 0;
    const stc = readConditions(f);
    mods += stc.diff;
    // A ritual in the Sanctum is easier (M20 p. 323).
    if (f.sanctum && (f.extended || opts.extended)) mods -= data.sanctumBonus;
    const q = Math.max(0, Math.min(num(f.quintessence), avatar, s.wheel.quintessence));
    const md = magickDifficulty({ highest, style: f.style, mods, quintessence: q, boost });
    // Against a mind (M20 p. 519) or across the Gauntlet (p. 504) the base is the target's Willpower or the Gauntlet rating.
    const altBase = f.mindWp && data.targetWp ? data.targetWp + (f.drastic ? 3 : 0) : f.gauntlet ? num(f.gauntletRating, 6) : 0;
    if (altBase) {
      md.base = altBase;
      md.diff = Math.max(3, altBase + md.capped - q - Math.max(0, Math.min(3, boost)), altBase - 3);
    }
    const need = successesNeeded(f, lv);
    return { highest, lv, mods, q, fast, boost, stc, need, div: data.divide ? divPlan(f, need.n) : null, ...md };
  };
  const form = await formDialog({
    title: `${actor.name}: Cast Magick`, template: "dialog/magick.hbs", data, label: toTray ? "Add to turn" : "Cast",
    icon: toTray ? "fa-solid fa-layer-group" : "fa-solid fa-wand-sparkles", width: 560,
    render: (event, dialog) => {
      const el = dialog.element;
      const formEl = el.querySelector("form");
      const update = () => {
        const f = new (FDE())(formEl).object;
        const c = compute(f);
        const set = (k, v) => { const n = el.querySelector(`[data-preview=${k}]`); if (n) n.textContent = v; };
        set("base", c.base); set("mods", `${c.capped >= 0 ? "+" : ""}${c.capped}${c.mods !== c.capped ? ` (capped from ${c.mods})` : ""}`);
        set("q", c.q ? `−${c.q}` : "0");
        set("diff", c.diff + (c.diff > 10 ? ` (+${c.diff - 10} successes needed)` : ""));
        set("paradoxOk", paradoxGained({ style: f.style, highest: c.highest, outcome: "success" }));
        set("paradoxBotch", paradoxGained({ style: f.style, highest: c.highest, outcome: "botch" }));
        // The chart rows for the Spheres in use (Correspondence, Time).
        for (const row of el.querySelectorAll("[data-need]")) row.hidden = !(c.lv[MTA.spheres.indexOf(row.dataset.need)] > 0);
        set("needN", c.need.n + (c.diff > 10 ? ` (+${c.diff - 10} for difficulty)` : ""));
        set("needWhy", c.need.why ? `(${c.need.why})` : "");
        if (c.div) {
          set("divNeeded", c.div.needed + (c.diff > 10 ? ` (+${c.diff - 10} for difficulty)` : ""));
          set("divNote", c.div.needed > c.div.base ? `(${divideText(c.div)})` : "(spare successes can be spent after the roll)");
        }
        const over = el.querySelector("[data-preview=overcap]");
        if (over) over.hidden = c.highest <= 0 || MTA.spheres.every((k, i) => c.lv[i] <= s.spheres[k].value);
      };
      // The reference journal: what the Spheres do and what successes buy.
      // Choosing a rote fills in its Sphere levels.
      el.querySelector("select[name=roteId]")?.addEventListener("change", async ev => {
        // A remembered improvised Effect fills in its description, name, Spheres and style.
        if (ev.target.value.startsWith("imp:")) {
          const e = remembered.find(x => `imp:${x.id}` === ev.target.value);
          if (!e) return;
          el.querySelector("[data-rote-preview]").hidden = true;
          el.querySelector("[data-improvised]").hidden = false;
          const eff = el.querySelector("[name=effect]");
          if (eff) eff.value = e.effect || e.title;
          picked = { title: e.title, summary: e.summary ?? "", successes: e.successes ?? "" };
          showPicked(el);
          for (const k of MTA.spheres) { const inp = el.querySelector(`[name="sphere.${k}"]`); if (inp) inp.value = e.spheres?.[k] ?? 0; }
          const st = el.querySelector(`[name=style][value="${e.style}"]`);
          if (st) st.checked = true;
          return update();
        }
        const r = actor.items.get(ev.target.value);
        const box = el.querySelector("[data-rote-preview]");
        box.innerHTML = await rotePreview(r);
        box.hidden = !r;
        el.querySelector("[data-improvised]").hidden = !!r;
        for (const k of MTA.spheres) {
          const inp = el.querySelector(`[name="sphere.${k}"]`);
          if (inp) inp.value = r ? r.system.spheres[k] : 0;
        }
        if (r) el.querySelector(`[name=style][value=${r.system.style === "vulgar" ? "vulgar" : "coincidental"}]`).checked = true;
        update();
      });
      // Improvised Effect → Effect Translator: the option picked there fills in the Spheres, style and name here.
      el.querySelector("[data-translate]")?.addEventListener("click", async ev => {
        ev.preventDefault();
        const description = el.querySelector("[name=effect]")?.value.trim() ?? "";
        if (!description) return ui.notifications.warn("Describe what the mage is trying to do first.");
        const { EffectTranslator } = await import("../apps/translator.mjs");
        new EffectTranslator({}, { actorId: actor.id, description, onUse: choice => {
          // The description stays as typed; the translated name titles the roll card.
          picked = choice.title ? { title: choice.title, summary: choice.summary ?? "", successes: choice.successes ?? "" } : null;
          showPicked(el);
          for (const k of MTA.spheres) { const inp = el.querySelector(`[name="sphere.${k}"]`); if (inp) inp.value = choice.spheres?.[k] ?? 0; }
          const st = el.querySelector(`[name=style][value="${choice.style}"]`) ?? el.querySelector(`[name=style][value=${choice.style === "witnessed" ? "vulgar" : "coincidental"}]`);
          if (st) st.checked = true;
          update();
          dialog.bringToFront?.();
        } }).render(true);
      });
      // Editing the description forgets the translated name (and its summary).
      el.querySelector("[name=effect]")?.addEventListener("input", () => { picked = null; showPicked(el); });
      if (picked && !rote) showPicked(el);
      mountConditions(el, storytellerConditions(actor), update);
      const fastBox = el.querySelector("[name=fastCast]");
      const noFast = () => { if (fastBox && (el.querySelector("[name=violencePractice]")?.checked || el.querySelector("[name=focusWeapon]")?.value)) fastBox.checked = false; };
      el.querySelector("[name=violencePractice]")?.addEventListener("change", noFast);
      el.querySelector("[name=focusWeapon]")?.addEventListener("change", noFast);
      el.addEventListener("change", update);
      el.addEventListener("input", update);
      update();
    }
  });
  if (!form) return null;
  const c = compute(form);
  if (c.highest <= 0) return ui.notifications.warn("Choose at least one Sphere for the Effect.");
  const tooHigh = wonder ? [] : MTA.spheres.filter((k, i) => c.lv[i] > s.spheres[k].value);
  if (tooHigh.length) ui.notifications.warn(`${actor.name} does not know ${tooHigh.map(k => actor.sphereLabel(k)).join(", ")} at that level.`);
  const roteItem = form.roteId ? actor.items.get(form.roteId) : null;
  const sphereText = MTA.spheres.filter((k, i) => c.lv[i] > 0).map((k, i) => `${actor.sphereLabel(k)} ${num(form[`sphere.${k}`])}`).join(", ");

  // Sphere specialty: the specialty of the highest Sphere used (M20 p. 517).
  const lead = MTA.spheres.find((k, i) => c.lv[i] === c.highest);
  const specialty = !!form.specialty;
  const ext = opts.extended ?? (form.extended && !toTray ? { target: Math.max(1, num(form.target, 1)), total: Math.max(0, num(form.collab)), rolls: 0,
    assist: Math.min(5, Math.max(0, num(form.assist))), cult: Math.min(5, Math.max(0, num(form.cult))), fails: 0, px: 0 } : null);
  // Ritual helpers (M20 p. 542): assistants and a Cult add dice on every roll.
  const ritualDice = ext ? (ext.assist ?? 0) + (ext.cult ?? 0) : 0;
  if (form.extended && toTray) ui.notifications.info("Extended rituals take several turns, so this one is added as a single casting roll.");
  const title = roteItem?.name ?? (form.effectTitle || form.effect || wonder?.name || "Magickal Effect");
  const styleLabel = MTA.castingStyles[form.style].label;
  const full = Math.max(0, (wonder ? wonder.system.arete : s.effectiveArete) + c.stc.dice + ritualDice);
  const exec = async ({ pool = full, willpower = !!form.willpower, note = "" } = {}) => {
  await useUpStorytellerMods(actor, c.stc.stIds);
  // Spend Quintessence first (declared before the roll).
  if (c.q > 0) await actor.update({ "system.wheel.quintessence": Math.max(0, actor.system.wheel.quintessence - c.q) });
  const r = await rollPool({
    actor, title, kind: "magick",
    subtitle: `${sphereText} · ${styleLabel}${note ? " · " + note : ""}`,
    pool: Math.min(full, pool), difficulty: c.diff, specialty, willpower, needed: c.div?.needed ?? 1,
    parts: [wonder ? { label: `${wonder.name}'s Arete`, value: wonder.system.arete } : { label: `${s.technocratic ? "Enlightenment" : "Arete"}${s.effectiveArete < s.arete ? ` (${s.arete}, limited by Willpower)` : ""}`, value: s.effectiveArete }, ...c.stc.parts, ...(ext?.assist ? [{ label: "assistants", value: ext.assist }] : []), ...(ext?.cult ? [{ label: "Cult", value: ext.cult }] : [])],
    flags: { style: form.style, highest: c.highest, roteId: roteItem?.id ?? null, lead, targets: [...game.user.targets].map(t => t.document.uuid) }
  });
  const improvId = roteItem ? null : await recordImprovised(actor, {
    title, effect: form.effect ?? "", style: form.style, summary: picked?.summary ?? "", successes: picked?.successes ?? "",
    spheres: Object.fromEntries(MTA.spheres.map((k, i) => [k, c.lv[i]]).filter(([, v]) => v > 0))
  });

  // Paradox
  let gained = paradoxGained({ style: form.style, highest: c.highest, outcome: r.outcome });
  // A Flux State Territory doubles the Straits (M20 Victorian Age p. 138); the optional rule trades them for Resonance.
  if (gained > 0 && sceneTerritory() === "flux") gained *= 2;
  const resonanceInstead = victorianResonance() && r.outcome === "success" && form.style !== "coincidental";
  const lines = [];
  lines.push(`<li><b>Difficulty</b> ${c.base} base ${c.capped >= 0 ? "+" : ""}${c.capped} mods${c.fast ? " (incl. fast-casting +1)" : ""}${c.q ? ` −${c.q} Quintessence` : ""}${c.boost ? ` −${c.boost} violence` : ""} = <b>${r.requestedDifficulty}</b></li>`);
  // Magick and violence (M20 pp. 413-415).
  if (c.boost) { await clearBoost(actor, "boostMagick"); lines.push(`<li class="mta-note"><b>Violence enhances magick:</b> −${c.boost} from ${foundry.utils.escapeHTML(data.boostMagick.from)}.</li>`); }
  if (form.enhanceAttack && r.outcome === "success" && r.successes > 0) {
    await setBoost(actor, "boostAttack", r.successes, title);
    lines.push(`<li class="mta-good"><b>Magick enhances violence:</b> ${actor.name}'s next attack is at −${Math.min(3, r.successes)} difficulty.</li>`);
  }
  if (c.q) lines.push(`<li><b>Quintessence spent:</b> ${c.q}</li>`);
  if (r.willpower) lines.push(`<li><b>Willpower spent:</b> 1 automatic success</li>`);
  if (resonanceInstead) lines.push(`<li class="mta-paradox"><b>Resonance instead of the Straits</b> (optional rule): ${form.style === "witnessed" ? 2 : 1} dot${form.style === "witnessed" ? "s" : ""} of Resonance that fades within a day (M20 Victorian Age p. 133).</li>`);
  if (gained > 0) {
    if (setting("autoParadox")) await actor.addParadox(gained);
    lines.push(`<li class="mta-paradox"><b>Paradox gained:</b> ${gained}${setting("autoParadox") ? "" : " (not applied)"}</li>`);
  }
  let buttons = [];
  if (gained >= 5) {
    lines.push(`<li class="mta-paradox">Five or more Paradox in one stroke: the Storyteller may roll for a backlash (M20 p. 548).</li>`);
    buttons.push({ action: "backlash", label: "Roll Backlash", icon: "fa-solid fa-burst", data: { actor: actor.uuid } });
    buttons.push({ action: "staveOff", label: "Stave off (1 Willpower)", icon: "fa-solid fa-hourglass", tooltip: "The Effect fails and the backlash waits until the end of the scene; Paradox gained meanwhile adds to it (M20 p. 549)", data: { actor: actor.uuid } });
  }
  if (ext) {
    ext.rolls += 1;
    // Every roll after the first builds a point of ritual Paradox (M20 p. 541): it clears on success, lands on a botch.
    if (ext.rolls > 1) ext.px = (ext.px ?? 0) + 1;
    if (r.botch) {
      if (!ext.saved && ext.total > 0) {
        lines.push(`<li class="mta-paradox">The ritual botches. It can be saved once: a turn, 1 Willpower and one banked success, then carry on at +1 (M20 p. 541). A second botch is disaster.</li>`);
        buttons.push({ action: "saveRitual", label: "Save the ritual (1 Willpower)", icon: "fa-solid fa-life-ring", data: { actor: actor.uuid, rote: roteItem?.id ?? "", effect: form.effect ?? "", ext: JSON.stringify({ ...ext, saved: true, total: ext.total - 1, fails: (ext.fails ?? 0) + 1 }) } });
      } else lines.push(`<li class="mta-paradox">The botch ruins the whole extended Effect.</li>`);
      if (ext.px) { if (setting("autoParadox")) await actor.addParadox(ext.px); lines.push(`<li class="mta-paradox"><b>Ritual Paradox:</b> ${ext.px} more${setting("autoParadox") ? "" : " (not applied)"}.</li>`); }
    }
    else {
      if (r.outcome !== "success") ext.fails = (ext.fails ?? 0) + 1;
      ext.total += r.successes;
      lines.push(`<li><b>Extended:</b> ${ext.total} / ${ext.target} successes after ${ext.rolls} roll${ext.rolls > 1 ? "s" : ""}.</li>`);
      const maxRolls = s.willpower.max + s.arete; // M20 p. 538
      if (ext.total < ext.target && ext.rolls < maxRolls) buttons.push({
        action: "extend", label: "Continue Ritual", icon: "fa-solid fa-hourglass-half",
        data: { actor: actor.uuid, rote: roteItem?.id ?? "", ext: JSON.stringify(ext), effect: form.effect ?? "" }
      });
      else if (ext.total >= ext.target) lines.push(`<li class="mta-good">The ritual is complete.${ext.px ? ` Its ${ext.px} ritual Paradox clears.` : ""}</li>`);
      else lines.push(`<li class="mta-paradox">The ritual has run out of rolls (Willpower + Arete = ${maxRolls}).</li>`);
    }
  }
  // Optional rule: dividing successes (M20 p. 538).
  if (c.div) {
    const spare = r.outcome === "success" ? Math.max(0, r.successes - c.div.needed) : 0;
    lines.push(`<li class="mta-note" data-divide-line><b>Dividing successes:</b> base ${c.div.base}${c.div.needed > c.div.base ? ` + ${c.div.needed - c.div.base} planned` : ""} · ${divideText(c.div)}${spare ? ` · ${spare} spare` : ""}</li>`);
    if (r.outcome === "success") buttons.push(...divideButtons({ actor, plan: c.div, spare, title, targets: [...game.user.targets].map(t => t.document.uuid) }));
    if (r.outcome === "success" && c.div.damage && c.div.duration) lines.push(`<li class="mta-note">Time-release: apply the damage again each ${DIV_INTERVAL[c.div.duration]}. Countermagick can end it (M20 pp. 545-546).</li>`);
  }
  // The charts (M20 p. 504): what was needed, and what the successes reach.
  if (!ext && r.outcome === "success") {
    const got = r.successes, need = c.div?.needed ?? c.need.n;
    const why = c.need.why + (c.div && c.div.needed > c.div.base ? ` + ${c.div.needed - c.div.base} planned` : "");
    lines.push(`<li class="mta-note"><b>Needed</b> ${need} (${foundry.utils.escapeHTML(why)}): ${got >= need + 3 ? `<b>extraordinary success</b>, ${got - need} over: a bonus at the Storyteller's call (M20 p. 503)` : got >= need ? "met" : `short by ${need - got}: a partial Effect, or keep working at it (Storyteller's call)`}</li>`);
    for (const l of chartReach(got, c.lv, { divide: !!c.div })) lines.push(`<li class="mta-note">${l}</li>`);
  }
  if (roteItem?.system.successes) lines.push(`<li class="mta-note"><b>Successes:</b> ${roteItem.system.successes}</li>`);
  else if (!roteItem && picked?.successes) lines.push(`<li class="mta-note"><b>Successes:</b> ${foundry.utils.escapeHTML(picked.successes)}</li>`);
  // A target holding countermagick in reserve can roll it against this Effect; each success cancels one of the Effect's.
  const targets = [...game.user.targets].map(t => t.document.uuid);
  if (!ext && r.outcome === "success" && r.successes > 0 && targets.length) buttons.push(...defenceButtons(targets, form.physical ? ["dodge", "countermagick"] : ["countermagick"],
    { attack: r.message.id, actor: actor.uuid, successes: r.successes, label: title, kind: "magick", spheres: MTA.spheres.filter((k, i) => c.lv[i] > 0).join(",") }));
  // Resisting a Mind Effect with Willpower (M20 p. 544): mages and Night-Folk free, Sleepers pay a point.
  if (!ext && r.outcome === "success" && r.successes > 0 && targets.length && c.lv[MTA.spheres.indexOf("mind")] > 0)
    for (const uuid of targets) { const d = fromUuidSync(uuid); buttons.push({ action: "resistMind", label: `${d?.name ?? "Target"}: Resist (Willpower)`, icon: "fa-solid fa-brain", cls: "mta-defend",
      tooltip: "Willpower at difficulty 6; each success removes one of the Effect's (M20 p. 544). A Sleeper must spend 1 Willpower to try.", data: { target: uuid, attack: r.message.id, actor: actor.uuid, successes: r.successes, label: title } }); }
  // Damage from the successes (M20 pp. 503-504, 543), when Dividing Successes isn't in use.
  if (!ext && !c.div && r.outcome === "success" && r.successes >= 2) buttons.push({ action: "magickDamage", label: "Damage from successes", icon: "fa-solid fa-burst",
    tooltip: "Base Damage chart: 2 successes 2 levels, 3 → 6, 4 → 8, 5 → 10, then 2 per success; Forces adds one success. You pick the type.",
    data: { actor: actor.uuid, successes: r.successes, forces: c.lv[MTA.spheres.indexOf("forces")] > 0 ? 1 : 0, mindOnly: MTA.spheres.every((k, i) => k === "mind" || !c.lv[i]) && c.lv[MTA.spheres.indexOf("mind")] > 0 ? 1 : 0,
      vulgar: form.style !== "coincidental" ? 1 : 0, targets: targets.join(","), label: title } });
  // Try again at +1 (M20 pp. 391, 537).
  if (!ext && r.outcome === "failure") buttons.push({ action: "recast", label: "Try again (+1)", icon: "fa-solid fa-arrow-rotate-right",
    tooltip: "Each new attempt after a failure is at +1 difficulty, adding up (M20 p. 537)", data: roteItem ? { actor: actor.uuid, rote: roteItem.id, retry: (opts.retry ?? 0) + 1 } : { actor: actor.uuid, imp: improvId ?? "", retry: (opts.retry ?? 0) + 1 } });
  // Cast it again later with the same Spheres, style and name, with no trip back to the AI.
  if (!ext) buttons.push({ action: "recast", label: "Cast again", icon: "fa-solid fa-rotate-right",
    tooltip: "Open Cast Magick with this Effect filled in", data: roteItem ? { actor: actor.uuid, rote: roteItem.id } : { actor: actor.uuid, imp: improvId ?? "" } });
  const focusWeapon = form.focusWeapon ? actor.items.get(form.focusWeapon) : null;
  if (focusWeapon) {
    // Violence as a focus (M20 p. 413): the attack is the casting, one action with two rolls.
    if (r.botch) lines.push(`<li class="mta-paradox"><b>Cast through ${foundry.utils.escapeHTML(focusWeapon.name)}:</b> the botch spoils the attack too.</li>`);
    else if (r.outcome !== "success" && focusWeapon.system.kind === "ranged") lines.push(`<li class="mta-paradox"><b>Cast through ${foundry.utils.escapeHTML(focusWeapon.name)}:</b> no Effect, and the weapon doesn't fire.</li>`);
    else lines.push(`<li class="mta-note"><b>Cast through ${foundry.utils.escapeHTML(focusWeapon.name)}:</b> ${r.outcome === "success" ? "roll the attack to see if it hits; the Effect goes off on a hit, this turn." : "the magick fails, but the blow can still land: roll the attack."}</li>`);
  }
  await appendToMessage(r.message, `<ul class="mta-card-lines">${lines.join("")}</ul>`, buttons);
  if (focusWeapon && !r.botch && !(r.outcome !== "success" && focusWeapon.system.kind === "ranged"))
    await rollAttack(actor, focusWeapon, { direct: true, focusOf: r.outcome === "success" ? title : `${title} (the magick failed)` });
  // Paradox package (apps/paradox.mjs): nudges, glitch, Consensus watch.
  Hooks.callAll("mta20Cast", { actor, message: r.message, style: form.style, outcome: r.outcome, gained, title, sphereText, witnesses: zone?.witnesses ?? "",
    successes: r.successes ?? 0, lead, spheres: Object.fromEntries(MTA.spheres.map((k, i) => [k, c.lv[i]]).filter(([, v]) => v > 0)),
    targets: [...game.user.targets].map(t => t.document.uuid) });
  return r;
  };
  if (toTray) return Turn.add(actor, { label: title, detail: `${full} dice (${s.technocratic ? "Enlightenment" : "Arete"}) · difficulty ${c.diff} · ${sphereText}`, full, kind: "magick", willpower: !!form.willpower, exec });
  return exec();
}

/**
 * Using a Wonder (M20 p. 652): a Talisman, Device, Invention or Artifact with an Arete casts its Effect with that Arete
 * (Paradox to the user); a Fetish wakes its spirit with Willpower at 7; a Periapt or Matrix gives up its Quintessence.
 */
export async function useWonder(actor, item, opts = {}) {
  const w = item.system;
  if (["periapt", "matrix"].includes(w.kind) || (w.quintessence?.max > 0 && !w.arete)) {
    const have = w.quintessence?.value ?? 0;
    if (have <= 0) return ui.notifications.warn(`${item.name} holds no Quintessence.`);
    const prime = actor.system.spheres?.prime?.value ?? 0;
    const n = await foundry.applications.api.DialogV2.prompt({ window: { title: `${item.name}: draw Quintessence` }, classes: ["mta20", "mta-dialog"],
      content: `<p>${item.name} holds ${have} Quintessence. Drawing it out takes a Prime 2 Effect (M20 p. 652)${prime < 2 ? `; ${actor.name} has Prime ${prime}` : ""}.</p><label>Points <input type="number" name="n" value="${Math.min(have, 3)}" min="1" max="${have}"></label>`,
      ok: { label: "Draw", callback: (_e, b) => num(b.form.elements.n.value) }, rejectClose: false });
    if (!n) return;
    const take = Math.min(n, have), wheel = actor.system.wheel;
    await item.update({ "system.quintessence.value": have - take });
    await actor.update({ "system.wheel.quintessence": (wheel.quintessence ?? 0) + take });
    return actor._postHealthNote?.(`draws <b>${take} Quintessence</b> from ${foundry.utils.escapeHTML(item.name)}`);
  }
  if (w.kind === "fetish") return rollTrait(actor, { first: "willpower", difficulty: 7, title: `Wake ${item.name}`, hint: `A Fetish: Willpower at difficulty 7 against the bound spirit; then its power works with the spirit's Gnosis (M20 p. 652).`, ...opts });
  if (w.arete > 0) return castMagick(actor, { ...opts, wonder: item });
  return item.toChat();
}

/** Push back a Quiet delusion (M20 pp. 330, 556): 1 Willpower and a Willpower roll at 7; success removes a point of Paradox. */
export async function pushBackQuiet(actor) {
  const wp = actor.system.willpower?.value ?? 0;
  if (wp < 1) return ui.notifications.warn(`${actor.name} has no Willpower to spend.`);
  await actor.update({ "system.willpower.value": wp - 1 });
  const r = await rollTrait(actor, { first: "willpower", difficulty: 7, title: "Push back the Quiet", direct: true, note: "1 Willpower spent", hint: "Success holds the delusion off and removes 1 Paradox (M20 p. 330)." });
  if (r && r.outcome === "success") {
    const w = actor.system.wheel;
    if (w.paradox > (w.permanent ?? 0)) await actor.update({ "system.wheel.paradox": w.paradox - 1 });
    await appendToMessage(r.message, `<p class="mta-good">The delusion fades for now; 1 Paradox is gone.</p>`);
  }
  return r;
}

/** Add extra HTML and buttons to a posted roll card. */
function buttonsHtml(buttons = []) {
  return buttons.map(b => `<button type="button" class="mta-chat-btn${b.cls ? " " + b.cls : ""}" data-mta-action="${b.action}" ${Object.entries(b.data ?? {})
    .map(([k, v]) => `data-${k}="${foundry.utils.escapeHTML(String(v))}"`).join(" ")}${b.tooltip ? ` data-tooltip="${foundry.utils.escapeHTML(b.tooltip)}"` : ""}><i class="${b.icon}"></i> ${foundry.utils.escapeHTML(b.label)}</button>`).join("");
}

export async function appendToMessage(message, html, buttons = []) {
  if (!html && !buttons.length) return;
  const btn = buttonsHtml(buttons);
  const tpl = document.createElement("template");
  tpl.innerHTML = message.content;
  const slot = tpl.content.querySelector(".mta-extra") ?? tpl.content.firstElementChild;
  slot.insertAdjacentHTML("beforeend", `${html}${btn ? `<div class="mta-card-buttons">${btn}</div>` : ""}`);
  await message.update({ content: tpl.innerHTML });
}

/* -------------------------------------------- */
/*  Paradox backlash                            */
/* -------------------------------------------- */

export async function rollBacklash(actor) {
  const w = actor.system.wheel;
  const pool = w.paradox; // permanent points are part of the Paradox total and count again
  if (pool <= 0) return ui.notifications.info(`${actor.name} has no Paradox to discharge.`);
  const adj = await adjustRoll({ actor, label: "Paradox Backlash", pool, breakdown: `Paradox ${pool}`, button: "Roll backlash", hint: "Successes discharge Paradox (M20 p. 548)." });
  if (!adj) return null;
  const r = await rollPool({ actor, title: "Paradox Backlash", subtitle: `${adj.pool} Paradox · difficulty ${adj.difficulty}${adj.note ? ` · ${adj.note}` : ""}`, kind: "backlash",
    pool: adj.pool, difficulty: adj.difficulty, autoSuccesses: adj.auto,
    parts: [{ label: "Paradox", value: pool }, adj.pool !== pool ? { label: "adjusted", value: adj.pool - pool } : null].filter(Boolean) });
  const discharge = r.botch ? Math.max(0, w.paradox - w.permanent) : Math.min(r.successes, Math.max(0, w.paradox - w.permanent));
  if (discharge) await actor.update({ "system.wheel.paradox": w.paradox - discharge });
  const table = await findTable(/paradox.*(backlash|flaw)/i);
  const buttons = [];
  if (table) buttons.push({ action: "draw", label: `Draw: ${table.name}`, icon: "fa-solid fa-table-list", data: { uuid: table.uuid } });
  // Burn by tier (M20 p. 549): bashing up to 10 successes, lethal 11-20 (plus permanent Paradox from 16), aggravated from 21.
  if (!r.botch && r.successes > 0) {
    const type = r.successes <= 10 ? "bashing" : r.successes <= 20 ? "lethal" : "aggravated";
    buttons.push({ action: "burn", label: `Roll Burn (${type})`, icon: "fa-solid fa-fire", data: { actor: actor.uuid, dice: r.successes, type } });
    if (r.successes >= 16) buttons.push({ action: "permParadox", label: "Add permanent Paradox", icon: "fa-solid fa-lock", tooltip: "16+ successes leave permanent Paradox (M20 p. 549): the Storyteller decides how much", data: { actor: actor.uuid } });
  }
  await r.message.setFlag("mta20", "successes", r.botch ? 0 : r.successes);
  await appendToMessage(r.message, `<ul class="mta-card-lines"><li><b>Discharged:</b> ${discharge} Paradox</li><li>${MTA.backlashSummary(r.successes, r.botch)}</li></ul>`, buttons);
  Hooks.callAll("mta20Backlash", { actor, message: r.message, successes: r.successes, botch: r.botch });
  return r;
}

async function findTable(re) {
  const world = game.tables.find(t => re.test(t.name));
  if (world) return world;
  for (const pack of game.packs.filter(p => p.documentName === "RollTable")) {
    const idx = await pack.getIndex();
    const e = idx.find(i => re.test(i.name));
    if (e) return pack.getDocument(e._id);
  }
  return null;
}

/* -------------------------------------------- */
/*  Combat                                      */
/* -------------------------------------------- */

/**
 * In a zone scene with one target: the range band, a preset for the ranged-attack range, and a note for the dialog
 * (melee needs Close, i.e. engaged; Distant is beyond long range).
 */
function attackZone(actor, w) {
  const zr = rangeContext(actor);
  if (!zr?.band) return { rangeSel: "normal" };
  const b = zr.band.key, melee = w.kind === "melee";
  if (melee) return { rangeSel: "normal", zoneWarn: b !== "close",
    zoneNote: b === "close" ? `${zr.target} is Close (engaged).` : `${zr.target} is ${zr.band.label}: melee needs Close. Engage first (Token HUD), or Step into their zone.` };
  const rangeSel = { close: "short", near: "normal", far: "long", distant: "long" }[b];
  return { rangeSel, zoneWarn: b === "distant",
    zoneNote: b === "distant" ? `${zr.target} is Distant (two or more zones away): beyond long range; the Storyteller may rule the shot impossible.`
      : `${zr.target} is ${zr.band.label}: ${zr.band.hint}.` };
}

/**
 * Attack with a weapon item: Dexterity/Strength + Ability vs weapon difficulty.
 * opts.form: the dialog's choices given directly (no dialog), e.g. for the co-GM: {called, cover, mode, range, dice, ...};
 * opts.targets: target token documents instead of the user's targets.
 */
export async function rollAttack(actor, weapon, opts = {}) {
  if (!opts.direct && Turn.isDesperate(actor)) return ui.notifications.warn("Desperate defence: this character can do nothing else this turn (M20 p. 411).");
  const toTray = queued(actor, opts);
  const w = weapon.system;
  const attr = resolveTrait(actor, `attribute.${w.attribute || "dexterity"}`);
  // Primary Ability, or a secondary Ability item of the same name (e.g. Archery).
  let abilKey = w.ability in (actor.system.abilities ?? {}) ? `ability.${w.ability}` : null;
  if (!abilKey) {
    const sec = actor.items.find(i => i.type === "ability" && i.name.toLowerCase().replace(/\s+/g, "") === String(w.ability).toLowerCase());
    if (sec) abilKey = `item.${sec.id}`;
  }
  const abil = abilKey ? resolveTrait(actor, abilKey) : { label: (w.ability || "untrained").replace(/^./, c => c.toUpperCase()), value: 0, spec: "" };
  const penalty = actor.system.woundPenalty ?? 0;
  const data = {
    ...attackZone(actor, w),
    weapon: weapon.name, attr, abil, difficulty: w.difficulty, penalty, ranged: w.kind === "ranged",
    specialty: (attr.value >= 4 && !!attr.spec) || (abil.value >= 4 && !!abil.spec), willpowerLeft: actor.system.willpower?.value ?? 0,
    damageText: w.damageText, rate: w.rate, toTray,
    boostAttack: boostOf(actor, "boostAttack"), focusOf: opts.focusOf ?? "",
    do: doAttack(actor, weapon, abil.value),
    weaponLength: ruleOn("weapon-length") && ["melee", "brawl"].includes(w.kind),
    ammo: w.kind === "ranged" && w.clip > 0 ? { left: w.ammo, clip: w.clip, empty: w.ammo <= 0 } : null,
    canPushPain: penalty < 0 && !painPushed(actor) && (actor.system.willpower?.value ?? 0) > 0,
    ambush: actor.getFlag?.("mta20", "ambushDice") ?? 0,
    targetCover: MTA.targetCover, shooterCover: MTA.shooterCover,
    get advOpen() { return !!this.do; },
    inVehicle: [{ id: "", label: "Not in a vehicle" }, { id: "inside", label: "Inside a vehicle (needs 4+ successes to reach them)" },
      { id: "window", label: "Through a window (+3)" }, { id: "slit", label: "Through a small window or slit (+5)" }]
  };
  const form = opts.form
    ? { difficulty: w.difficulty, dice: 0, needed: 1, called: 0, cover: 0, mode: "single", aimTurns: 1, range: data.rangeSel ?? "normal",
        specialty: data.specialty, willpower: false, wounds: !!penalty, ...opts.form }
    : await formDialog({ title: `${actor.name}: ${weapon.name}`, template: "dialog/attack.hbs", data,
      label: toTray ? "Add to turn" : "Attack", icon: toTray ? "fa-solid fa-layer-group" : "fa-solid fa-crosshairs",
      render: (event, dialog) => {
        const el = dialog.element;
        const update = () => showConditionTotal(el, readConditions(new (FDE())(el.querySelector("form")).object));
        mountConditions(el, autoConditions(actor, { attack: true, dex: (w.attribute || "dexterity") === "dexterity",
          targets: opts.targets ?? [...game.user.targets].map(t => t.document) }), update, { attack: w.kind === "ranged" ? "ranged" : "melee" });
        el.addEventListener("change", update); el.addEventListener("input", update); update();
      } });
  if (!form) return null;
  // Do (M20 pp. 426-427): roll Do instead of the weapon's Ability, Precision -1 on general maneuvers, lethal blows.
  const useDo = !!data.do && !!form.useDo;
  const abilUsed = useDo ? { label: "Do", value: data.do.value } : abil;
  const cond = readConditions(form);
  if (form.pushPain && cond.wounds && await pushThroughPain(actor)) { cond.dice -= cond.wounds; cond.parts.push({ label: "pushed through the pain", value: -cond.wounds }); cond.notes.push("pushed through the pain (1 Willpower)"); cond.wounds = 0; }
  // Without the window (the co-GM's direct attacks), the wound penalty still counts.
  if (opts.form && form.wounds && penalty) { cond.dice += penalty; cond.parts.push({ label: "wounds", value: penalty }); cond.notes.push(`wounds ${penalty}`); }
  let pool = attr.value + abilUsed.value + num(form.dice) + cond.dice;
  const parts = [{ label: attr.label, value: attr.value, keep: true }, { label: abilUsed.label, value: abilUsed.value, keep: true },
    num(form.dice) ? { label: "bonus", value: num(form.dice) } : null, ...cond.parts].filter(Boolean);
  let diff = num(form.difficulty, w.difficulty) + cond.diff;
  const notes = [...cond.notes];
  // Off-hand weapon (M20 p. 420) and reloading in the same turn (p. 419).
  if (form.offHand) { diff += 1; notes.push("off hand +1"); }
  if (data.ambush && form.useAmbush) { pool += data.ambush; notes.push(`ambush +${data.ambush} dice`); parts.push({ label: "ambush", value: data.ambush }); await actor.unsetFlag("mta20", "ambushDice"); }
  if (data.ammo && form.reload) { pool -= 2; notes.push("reloaded this turn −2 dice"); parts.push({ label: "reloading", value: -2 }); await weapon.update({ "system.ammo": w.clip }); }
  const ammoNow = data.ammo ? (form.reload ? w.clip : w.ammo) : null;
  if (data.ammo && ammoNow <= 0) return ui.notifications.warn(`${weapon.name} is empty. Tick "Reload first" (−2 dice) or spend a turn reloading.`);
  if (data.ammo && ["auto", "spray"].includes(form.mode) && ammoNow < Math.ceil(w.clip / 2)) {
    ui.notifications.warn(`Full auto needs at least half a clip (${Math.ceil(w.clip / 2)} rounds); ${weapon.name} has ${ammoNow}. Firing a three-round burst instead.`);
    form.mode = "burst"; pool -= 7; diff -= 1; notes.splice(notes.findIndex(n => /full auto|strafing/.test(n)), 1, "three-round burst (not enough ammunition for full auto)");
  }
  if (data.weaponLength && form.shorterWeapon) { pool -= 1; notes.push("shorter weapon −1 die"); parts.push({ label: "shorter weapon", value: -1 }); }
  if (data.do && form.doPrecision) { diff -= 1; notes.push("Do precision −1"); }
  const doType = data.do ? (form.doDamage || "lethal") : null;
  // Ranged options (M20 pp. 418-420)
  if (form.mode === "aim") {
    const aim = Math.min(num(form.aimTurns, 1), actor.system.attributes.perception.value);
    pool += aim + (form.scope ? 2 : 0); notes.push("aimed");
    parts.push({ label: "aiming", value: aim }); if (form.scope) parts.push({ label: "scope", value: 2 });
  }
  if (form.mode === "burst") { pool += 3; diff += 1; notes.push("three-round burst"); parts.push({ label: "burst", value: 3 }); }
  if (form.mode === "auto") { pool += 10; diff += 2; notes.push("full auto"); parts.push({ label: "full auto", value: 10 }); }
  if (form.mode === "spray") { pool += 10; diff += 2; notes.push("strafing (split successes between targets)"); parts.push({ label: "strafing", value: 10 }); }
  // Range (M20 p. 446): 6 within the weapon's range, 4 point blank, 8 out to twice the range; a shift, so other modifiers still count.
  if (form.range === "short") { diff -= 2; notes.push("point blank −2"); }
  if (form.range === "long") { diff += 2; notes.push("long range +2"); }
  // Cover and Concealment (M20 p. 419): the target's cover, and the shooter's own position.
  const tc = MTA.targetCover.find(x => x.id === form.coverId), sc = MTA.shooterCover.find(x => x.id === form.shooterId);
  if (tc?.diff) { diff += tc.diff; notes.push(`target ${tc.label.replace(/ \(.*/, "").toLowerCase()} +${tc.diff}`); }
  else if (num(form.cover)) { diff += num(form.cover); notes.push(`target in cover +${num(form.cover)}`); }
  if (sc?.diff) { diff += sc.diff; notes.push(`${sc.label.replace(/ \(.*/, "").toLowerCase()} +${sc.diff}`); }
  // A target inside a vehicle (M20 p. 459): a shot through a window is harder; otherwise the body protects them below 4 successes.
  if (form.inVehicle === "window") { diff += 3; notes.push("through a window +3"); }
  if (form.inVehicle === "slit") { diff += 5; notes.push("through a small window +5"); }
  const called = num(form.called);
  if (called) { diff += called; notes.push(`called shot +${called}`); }
  // Magick enhances violence (M20 p. 414): the waiting bonus from an Effect.
  const boost = form.useBoost ? (data.boostAttack?.n ?? 0) : 0;
  if (boost) { diff = Math.max(2, diff - boost); notes.push(`magick −${boost}`); }
  if (opts.focusOf) notes.push(`focus for ${opts.focusOf}`);
  const full = pool;
  const exec = async ({ pool = full, willpower = !!form.willpower, note = "" } = {}) => {
  pool = Math.min(full, pool);
  const targetDocs = opts.targets ?? [...game.user.targets].map(t => t.document);
  const targets = targetDocs.map(t => t.uuid);
  const r = await rollPool({
    actor, title: `${weapon.name}`, subtitle: `${attr.label} + ${abilUsed.label}${notes.length ? " · " + notes.join(", ") : ""}${note ? " · " + note : ""}`,
    kind: "attack", pool: Math.max(0, pool), difficulty: diff, specialty: !!form.specialty, willpower, parts, needed: Math.max(1, num(form.needed, 1)),
    flags: { weapon: weapon.uuid, targets, conds: cond.list, baseDiff: diff - cond.diff, diff }
  });
  if (boost) await clearBoost(actor, "boostAttack");
  await useUpStorytellerMods(actor, cond.stIds);
  // Violence enhances magick (M20 p. 414): this act's successes lower the next casting's difficulty.
  if (form.powerMagick && r.successes > 0 && !r.botch) {
    await setBoost(actor, "boostMagick", r.successes, weapon.name);
    await appendToMessage(r.message, `<p class="mta-good">Violence enhances magick: ${actor.name}'s next casting is at −${Math.min(3, r.successes)} difficulty.</p>`);
  }
  // A hit needs the successes the roll asked for (outcome counts "successes needed"); a shortfall is a miss.
  if (r.outcome === "success" && r.successes > 0) {
    const dmg = damagePool(actor, weapon, r.successes, called);
    if (doType) dmg.type = doType;
    let extra = targets.length ? `<p class="mta-note">Target${targets.length > 1 ? "s" : ""}: ${targetDocs.map(t => t.name).join(", ")}</p>` : "";
    if (form.inVehicle === "inside") extra += r.successes >= 4
      ? `<p class="mta-note"><b>Inside a vehicle:</b> ${r.successes} successes get through to them (M20 p. 459). Heavy weapons may hit someone else inside too.</p>`
      : `<p class="mta-warn"><b>Inside a vehicle:</b> under 4 successes, so the vehicle takes the hit, not them (M20 p. 459). Use its Damage button on its sheet.</p>`;
    const defend = defenceButtons(targets, DEFENCE_BY_KIND[w.kind] ?? ["dodge"],
      { attack: r.message.id, actor: actor.uuid, weapon: weapon.uuid ?? "", wdmg: JSON.stringify(w.damage), successes: r.successes, called, label: weapon.name, kind: "attack" }, w.kind);
    const mv = opts.maneuver ? maneuverAfterHit(opts.maneuver, targets) : { html: "", buttons: [] };
    await appendToMessage(r.message, extra + mv.html, [...defend, ...mv.buttons, {
      action: "damage", label: `Roll Damage${defend.length ? " if undefended" : ""} (${dmg.pool} ${dmg.type})`, icon: "fa-solid fa-droplet",
      data: { actor: actor.uuid, pool: dmg.pool, type: dmg.type, label: weapon.name, targets: targets.join(","), auto: dmg.auto, breakdown: dmg.breakdown, exchange: r.message.id }
    }]);
  }
  if (w.kind === "ranged" && w.clip > 0) {
    const have = weapon.system.ammo;
    const used = form.mode === "burst" ? 3 : form.mode === "auto" || form.mode === "spray" ? have : 1;
    await weapon.update({ "system.ammo": Math.max(0, have - used) });
  }
  return r;
  };
  if (toTray) return Turn.add(actor, { label: weapon.name, detail: `${full} dice · difficulty ${diff}${notes.length ? " · " + notes.join(", ") : ""}`, full, kind: "attack", willpower: !!form.willpower, exec });
  return exec();
}

/**
 * Which defences work against a weapon (M20 p. 411): anything can be dodged; a bare-handed attack can be blocked
 * or parried; a melee weapon can be parried, or blocked by someone armoured or otherwise able to take the blow;
 * thrown and ranged attacks can only be dodged.
 */
const DEFENCE_BY_KIND = { brawl: ["dodge", "block", "parry"], melee: ["dodge", "parry", "block"], thrown: ["dodge"], ranged: ["dodge"] };

/** Buttons for the targets' reserved defences against this attack or Effect. */
function defenceButtons(targets, allowed, data, weaponKind = "") {
  const out = [];
  for (const uuid of targets) {
    const doc = fromUuidSync(uuid);
    const actor = doc?.actor ?? doc;
    if (!actor) continue;
    // Blinded (M20 p. 416): no dodge, block or parry.
    if (actor.statuses?.has?.("blind") || doc?.hasStatusEffect?.("blind")) { if (allowed.some(a => a !== "countermagick")) continue; }
    const offered = Turn.offeredDefences(actor, allowed).filter(d => d.type !== "countermagick" || !data.spheres
      || data.spheres.split(",").some(k => (actor.system.spheres?.[k]?.value ?? 0) > 0));
    // Nothing reserved in a fight: the target can still abort its declared action to dodge (M20 p. 411).
    if (!offered.length && allowed.includes("dodge") && game.combat?.started && actor.type !== "spirit")
      out.push({ action: "defend", label: `${doc.name ?? actor.name}: Abort to dodge`, icon: "fa-solid fa-person-running", cls: "mta-defend",
        tooltip: "Nothing reserved: drop the declared action and dodge, for a point of Willpower or a Willpower roll (M20 p. 411)", data: { ...data, target: uuid, type: "dodge", wkind: weaponKind } });
    for (const d of offered) out.push({
      action: "defend", label: `${doc.name ?? actor.name}: ${d.label} (${d.dice})`, icon: d.icon, cls: "mta-defend",
      tooltip: d.type === "block" && weaponKind === "melee"
        ? (doRating(actor) ? "Do's hardened defence: an unarmed Do practitioner can block lethal Brawl and Melee blows (M20 p. 427)"
          : "Blocking a weapon bare-handed needs armour or something like it (Storyteller's call)") : `Roll ${doc.name ?? actor.name}'s reserved ${d.label.toLowerCase()} against this`,
      data: { ...data, target: uuid, type: d.type, wkind: weaponKind }
    });
  }
  return out;
}

/** Damage dice: weapon damage (+ Strength) + extra attack successes beyond the first (M20 p. 410). */
export function damagePool(actor, weapon, attackSuccesses, called = 0) {
  const w = weapon.system;
  const parts = [w.damage.strength ? { label: "Strength", value: actor.system.attributes.strength.value } : null,
    { label: weapon.name, value: w.damage.base },
    attackSuccesses > 1 ? { label: "extra successes", value: attackSuccesses - 1 } : null,
    // Called shots add damage dice equal to the difficulty increase (M20 p. 417).
    called ? { label: "called shot", value: called } : null].filter(Boolean);
  const pool = parts.reduce((t, p) => t + p.value, 0);
  return { pool, type: w.damage.type, auto: 0, parts, breakdown: poolBreakdown(parts, pool) };
}

/**
 * Before a roll that used to go straight to the dice (damage, soak, Rage, Paradox backlash): a small window with the
 * rules' values filled in, so an ad hoc effect can change the pool, difficulty or automatic successes.
 * @returns {Promise<{pool, difficulty, auto, needed, note}|null>} null when cancelled
 */
export async function adjustRoll({ actor, label, pool, difficulty = 6, auto = 0, needed = 1, breakdown = "", hint = "", showNeeded = false, button = "Roll" }) {
  const form = await formDialog({
    title: `${actor?.name ? actor.name + ": " : ""}${label}`, template: "dialog/adjust-roll.hbs", width: 400,
    data: { label, pool, difficulty, auto, needed, breakdown, hint, showNeeded }, label: button, icon: "fa-solid fa-dice-d10"
  });
  if (!form) return null;
  const out = { pool: Math.max(0, num(form.pool, pool)), difficulty: Math.max(2, num(form.difficulty, difficulty)),
    auto: Math.max(0, num(form.auto, auto)), needed: Math.max(1, num(form.needed, needed)) };
  const changed = [out.pool !== pool ? `pool ${pool} → ${out.pool}` : "", out.difficulty !== difficulty ? `difficulty ${difficulty} → ${out.difficulty}` : "",
    out.auto !== auto ? `${out.auto} automatic` : "", out.needed !== needed ? `${out.needed} needed` : ""].filter(Boolean);
  out.note = changed.length ? `adjusted: ${changed.join(", ")}` : "";
  return out;
}

/** Roll damage dice (difficulty 6, 1s ignored, after the adjust window) and offer to apply it. */
/** Roll damage; `direct` (the co-GM) rolls the pool as the rules give it, without the adjustment window. */
export async function rollDamage({ actor, pool, type = "lethal", label = "Damage", targets = [], auto = 0, breakdown = "", exchange = "", direct = false }) {
  const who = targets.map(u => fromUuidSync(u)?.name).filter(Boolean).join(", ");
  const source = `${actor?.name && !label.startsWith(actor.name) ? actor.name + "'s " : ""}${label}`;
  const adj = direct ? { pool, difficulty: 6, auto, needed: 1, note: "" } : await adjustRoll({ actor, label: `${label}: Damage`, pool, auto, breakdown, button: "Roll damage",
    hint: `${MTA.damageTypes[type] ?? type} damage${who ? ` to ${who}` : ""}. Difficulty 6, 1s ignored (M20 p. 410).` });
  if (!adj) return null;
  if (adj.pool !== pool) breakdown = `${breakdown ? breakdown + " → " : ""}adjusted to ${adj.pool}`;
  ({ pool, auto } = adj);
  const r = await rollPool({
    actor, title: `${label}: Damage`, subtitle: `${source}${who ? ` → ${who}` : ""} · ${pool} dice · ${MTA.damageTypes[type] ?? type}${adj.note ? ` · ${adj.note}` : ""}`, kind: "damage",
    pool, difficulty: adj.difficulty, ignoreOnes: true, autoSuccesses: auto, breakdown, flags: { damage: true, type, ...(exchange ? { exchange } : {}) }
  });
  if (r.successes > 0) {
    await appendToMessage(r.message, "", [
      { action: "apply", label: who ? `Soak & Apply to ${who}` : "Soak & Apply", icon: "fa-solid fa-shield-halved", tooltip: "The target rolls its own soak for this damage type (Stamina if it can, and the armour that stops it)",
        data: { amount: r.successes, type, targets: targets.join(","), soak: 1, source, exchange } },
      { action: "apply", label: "Apply (no soak)", icon: "fa-solid fa-heart-crack", data: { amount: r.successes, type, targets: targets.join(","), soak: 0, source, exchange } }
    ]);
  }
  return r;
}

/**
 * The parts of a soak pool for a damage type (M20 pp. 412-413): Stamina (for lethal and aggravated only if the
 * character can soak them), each piece of equipped armour, and any bonus soak.
 */
export function soakParts(actor, type) {
  const s = actor.system;
  const bonus = s.soak?.bonus ?? 0;
  if (actor.type === "spirit") return [{ label: "Willpower", value: s.willpower.value }, bonus ? { label: "bonus soak", value: bonus } : null].filter(Boolean);
  // Armour stops the damage types its Soaks setting covers; ordinary armour stops bashing and lethal.
  // Against aggravated damage, ordinary armour still counts if the character can soak aggravated; padding never does.
  const ARMOUR_RANK = { bashing: 1, lethal: 2, aggravated: 3 };
  const armour = actor.items.filter(i => i.type === "armor" && i.system.equipped && i.system.rating).map(i => {
    const rank = ARMOUR_RANK[i.system.soaks] ?? 2;
    const stops = rank >= ARMOUR_RANK[type] || (type === "aggravated" && s.soak.aggravated && rank >= 2);
    return stops ? { label: `Armour (${i.name})`, value: i.system.rating }
      : { label: `Armour (${i.name}) (doesn't stop ${type})`, value: 0, keep: true, note: true };
  });
  const stamina = type === "bashing" || (type === "lethal" && s.soak.lethal) || s.soak.aggravated ? [{ label: "Stamina", value: s.attributes.stamina.value }]
    : cinematicSoak(actor, type) ? [{ label: "Stamina (Cinematic Damage, difficulty 8)", value: s.attributes.stamina.value }]
    : [{ label: `Stamina (doesn't soak ${type})`, value: 0, keep: true, note: true }];
  if (type === "aggravated" && !s.soak.aggravated) return [...armour, bonus ? { label: "bonus soak", value: bonus } : null].filter(Boolean);
  return [...stamina, ...armour, bonus ? { label: "bonus soak", value: bonus } : null].filter(Boolean);
}

/** Optional rule Cinematic Damage (M20 p. 412): a human may soak lethal damage with Stamina, at difficulty 8. */
function cinematicSoak(actor, type) {
  const s = actor.system;
  return type === "lethal" && !s.soak?.lethal && ["mage", "mortal", "sorcerer"].includes(actor.type) && ruleOn("cinematic-damage");
}

/** Soak dice for a given damage type. */
export function soakPool(actor, type) {
  return soakParts(actor, type).reduce((t, p) => t + p.value, 0);
}

/** Roll soak for an actor and apply the remainder. */
export async function soakAndApply(actor, amount, type, { soak = true, source = "", exchange = "", rage = false, psychic = false } = {}) {
  let soaked = 0;
  const from = source ? ` from ${source}` : "";
  if (soak) {
    // A spirit's Rage against a mage (M20 p. 418): soak with the Spirit Sphere at 6, or with Arete/Avatar at 8.
    const spiritSoak = rage && actor.type === "mage";
    const sph = spiritSoak ? (actor.system.spheres?.spirit?.value ?? 0) : 0;
    const partsFor = psychic ? [{ label: "Willpower (psychic damage)", value: actor.system.willpower?.value ?? 0 }] : spiritSoak ? [sph ? { label: "Spirit Sphere", value: sph } : { label: "Arete (Avatar)", value: actor.system.effectiveArete ?? actor.system.arete ?? 0 }] : soakParts(actor, type);
    const base = spiritSoak || psychic ? partsFor[0].value : soakPool(actor, type);
    // The adjust window opens even with no soak dice, so an ad hoc effect (a ward, Life magick) can still add some.
    const adj = await adjustRoll({ actor, label: "Soak", pool: base, breakdown: poolBreakdown(partsFor, base), button: "Soak",
      difficulty: spiritSoak ? (sph ? 6 : 8) : cinematicSoak(actor, type) ? 8 : 6,
      hint: `${amount} ${type} damage${from}. Each success removes one level (M20 pp. 412-413). Cancel to apply nothing.` });
    if (!adj) return null;
    const pool = adj.pool;
    if (pool > 0 || adj.auto > 0) {
      const parts = [...partsFor, pool !== base ? { label: "adjusted", value: pool - base } : null].filter(Boolean);
      const r = await rollPool({ actor, title: "Soak", subtitle: `${pool} dice vs ${amount} ${type}${from}${adj.note ? ` · ${adj.note}` : ""}`, kind: "soak", pool,
        difficulty: adj.difficulty, ignoreOnes: true, autoSuccesses: adj.auto, parts, flags: exchange ? { exchange } : {} });
      soaked = r.successes;
    } else {
      await ChatMessage.implementation.create({
        speaker: ChatMessage.implementation.getSpeaker({ actor }),
        content: `<div class="mta-card mta-soak"><p><b>${actor.name}</b> cannot soak ${type} damage${foundry.utils.escapeHTML(from)}.</p></div>`,
        flags: { mta20: { kind: "soak", ...(exchange ? { exchange } : {}) } }
      }, messageOptions());
    }
  }
  const taken = Math.max(0, amount - soaked);
  const detail = `${from}${soak ? ` (${amount} damage, ${soaked} soaked)` : ""}`;
  if (taken > 0) await actor.applyDamage(taken, type, { detail, exchange });
  // One blow that does at least the victim's Stamina in damage stuns them until the end of the next turn (M20 p. 417).
  const stamina = actor.system.attributes?.stamina?.value ?? 0;
  if (taken > 0 && stamina && taken >= stamina && actor.type !== "spirit") {
    const tok = actor.getActiveTokens?.()[0];
    if (tok && !tok.document.hasStatusEffect?.("stun")) await tok.actor?.toggleStatusEffect?.("stun", { active: true }).catch(() => {});
    await actor._postHealthNote?.(`is <b>stunned</b> by the blow (${taken} damage ≥ Stamina ${stamina}): can do little but stagger until the end of next turn; attacks against them are at −2 (M20 p. 417)`, { exchange });
  }
  else if (soak) await actor._postHealthNote(`soaks all ${amount} ${type} damage${foundry.utils.escapeHTML(from)}`, { exchange });
  return taken;
}

/** Spirit attack: roll Rage (difficulty 6); each success is one health level (M20 p. 418). */
export async function rollRage(actor) {
  const targets = [...game.user.targets].map(t => t.document.uuid);
  const rage = actor.system.rage.value;
  const adj = await adjustRoll({ actor, label: "Rage Damage", pool: rage, breakdown: `Rage ${rage}`, button: "Roll damage", hint: "Each success is one level of damage (M20 p. 418)." });
  if (!adj) return null;
  const r = await rollPool({ actor, title: "Rage Damage", subtitle: `${adj.pool} dice${adj.note ? ` · ${adj.note}` : ""}`, kind: "damage", pool: adj.pool, difficulty: adj.difficulty,
    ignoreOnes: true, autoSuccesses: adj.auto, parts: [{ label: "Rage", value: rage }, adj.pool !== rage ? { label: "adjusted", value: adj.pool - rage } : null].filter(Boolean) });
  if (r.successes > 0) await appendToMessage(r.message, `<p class="mta-hint">A mage soaks Rage with the Spirit Sphere (difficulty 6) or with Arete/Avatar (difficulty 8) instead of Stamina (M20 p. 418): change the soak pool and difficulty in the Soak window.</p>`, [
    { action: "apply", label: "Soak & Apply", icon: "fa-solid fa-shield-halved", data: { amount: r.successes, type: "lethal", targets: targets.join(","), soak: 1, source: `${actor.name}'s Rage`, rage: 1 } },
    { action: "apply", label: "Apply (no soak)", icon: "fa-solid fa-heart-crack", data: { amount: r.successes, type: "lethal", targets: targets.join(","), soak: 0, source: `${actor.name}'s Rage` } }
  ]);
  return r;
}

/** Generic damage prompt from the health panel. */
export async function promptDamage(actor) {
  const form = await formDialog({ title: `${actor.name}: Take Damage`, template: "dialog/damage.hbs", data: { types: MTA.damageTypes }, label: "Apply", icon: "fa-solid fa-heart-crack", width: 360 });
  if (!form) return;
  const amount = Math.max(0, num(form.amount));
  if (!amount) return;
  if (form.mode === "heal") return actor.healDamage(amount, form.type);
  return soakAndApply(actor, amount, form.type, { soak: !!form.soak });
}

/* -------------------------------------------- */
/*  Chat buttons                                */
/* -------------------------------------------- */

export function registerChatListeners() {
  // "Reference" links in any window (Cast Magick, attacks): open the Mage Reference at that page.
  onEveryDocument("click", ev => {
    const a = ev.target.closest?.("a[data-reference]");
    if (!a) return;
    ev.preventDefault();
    openReference(a.dataset.reference);
  });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    html.querySelectorAll("[data-mta-action]").forEach(btn => btn.addEventListener("click", ev => onChatButton(ev, message)));
  });
}

async function onChatButton(event, message) {
  event.preventDefault();
  const b = event.currentTarget.dataset;
  const actor = b.actor ? await fromUuid(b.actor) : null;
  switch (b.mtaAction) {
    case "damage":
      if (actor && !actor.isOwner) return ui.notifications.warn("Only the attacker's owner can roll this damage.");
      return rollDamage({ actor, pool: num(b.pool), type: b.type, label: b.label, targets: b.targets ? b.targets.split(",") : [], auto: num(b.auto), breakdown: b.breakdown ?? "", exchange: b.exchange ?? "" });
    case "apply": {
      let targets = b.targets ? (await Promise.all(b.targets.split(",").map(u => fromUuid(u)))).filter(Boolean).map(t => t.actor ?? t) : [];
      if (!targets.length) targets = [...game.user.targets].map(t => t.actor).filter(Boolean);
      if (!targets.length) targets = canvas.tokens?.controlled.map(t => t.actor).filter(Boolean) ?? [];
      if (!targets.length) return ui.notifications.warn("Target or select the tokens that take the damage.");
      for (const t of targets) {
        if (!t.isOwner) { ui.notifications.warn(`You don't own ${t.name}; ask the Storyteller to apply the damage.`); continue; }
        await soakAndApply(t, num(b.amount), b.type, { soak: b.soak === "1", source: b.source ?? "", exchange: b.exchange ?? "", rage: b.rage === "1" });
      }
      return;
    }
    case "defend":
      return onDefend(b, actor);
    case "magickDamage": return magickDamage(b);
    case "setStatus": return setStatusOn(b);
    case "resistRoll": return resistRoll(message, b);
    case "joinIn": return joinIn(message, b);
    case "resistMind": return resistMind(b);
    case "destinyWp": {
      if (!actor?.isOwner) return;
      const w = actor.system.willpower; const n = Math.min(num(b.n), (w.max ?? 0) - (w.value ?? 0));
      event.currentTarget.disabled = true;
      return n > 0 ? actor.update({ "system.willpower.value": w.value + n }) : ui.notifications.info(`${actor.name}'s Willpower is already full.`);
    }
    case "extendTrait": {
      if (!actor?.isOwner) return;
      return rollTrait(actor, { first: b.first || undefined, second: b.second || undefined, difficulty: num(b.difficulty, 6), title: b.title || undefined, ext: JSON.parse(b.ext) });
    }
    case "retryTrait": {
      if (!actor?.isOwner) return;
      return rollTrait(actor, { first: b.first || undefined, second: b.second || undefined, difficulty: num(b.difficulty, 6) + 1, needed: num(b.needed, 1), title: b.title || undefined,
        hint: `Trying again after a failure: +1 difficulty (M20 p. 391).` });
    }
    case "divide":
      if (!game.user.isGM && !actor?.isOwner) return ui.notifications.warn("Only the caster's owner can divide these successes.");
      return divideAfter(message, b);
    case "backlash":
      if (!game.user.isGM && !actor?.isOwner) return;
      return rollBacklash(actor);
    case "staveOff": {
      if (!actor?.isOwner) return;
      const wp = actor.system.willpower?.value ?? 0;
      if (wp < 1) return ui.notifications.warn(`${actor.name} has no Willpower to spend.`);
      await actor.update({ "system.willpower.value": wp - 1, "flags.mta20.staved": { scene: canvas.scene?.id ?? "", paradox: actor.system.wheel.paradox } });
      return actor._postHealthNote?.(`spends Willpower to <b>stave off the backlash</b>: the Effect fails, and the backlash waits until the end of the scene, growing with any Paradox gained meanwhile (M20 p. 549)`);
    }
    case "permParadox": {
      if (!game.user.isGM) return ui.notifications.warn("The Storyteller sets permanent Paradox.");
      const n = await foundry.applications.api.DialogV2.prompt({ window: { title: "Permanent Paradox" }, content: `<p>How many points become permanent?</p><input type="number" name="n" value="1" min="1" max="10">`,
        ok: { callback: (_e, btn) => num(btn.form.elements.n.value) }, rejectClose: false });
      if (!n) return;
      const w = actor.system.wheel;
      return actor.update({ "system.wheel.permanent": Math.min(w.paradox, (w.permanent ?? 0) + n) });
    }
    case "burn":
      return rollDamage({ actor, pool: num(b.dice), type: b.type, label: "Paradox Burn", targets: [actor.uuid] });
    case "draw": {
      const table = await fromUuid(b.uuid);
      return table?.draw();
    }
    case "rollRequest":
      // A roll the Storyteller (or the co-GM) asked for: opens the usual roll window, filled in.
      if (!actor?.isOwner) return ui.notifications.warn(`Only ${actor?.name ?? "the character"}'s player can make this roll.`);
      // A chase leg's roll: driving a vehicle, or on foot (apps/chase.mjs listens for the result).
      if (b.vehicle) { const v = actor.items.get(b.vehicle); if (v) return import("./vehicles.mjs").then(V => V.driveVehicle(actor, v, { difficulty: num(b.difficulty, 6), chase: b.chase || "", hint: b.hint ?? "", direct: true })); }
      if (b.chase) return rollTrait(actor, { first: b.first || undefined, second: b.second || undefined, difficulty: num(b.difficulty, 6), hint: b.hint ?? "", chase: b.chase, title: b.title || undefined, direct: true });
      return rollTrait(actor, { first: b.first || undefined, second: b.second || undefined, difficulty: num(b.difficulty, 6), needed: num(b.needed, 1), dice: num(b.dice, 0), hint: b.hint ?? "", secret: b.secret === "1", queue: event.shiftKey });
    case "recast": {
      if (!actor?.isOwner) return ui.notifications.warn("Only the caster's owner can cast this again.");
      if (b.rote) {
        const rote = actor.items.get(b.rote);
        if (!rote) return ui.notifications.warn("That rote is no longer on the character sheet.");
        return castMagick(actor, { rote, queue: event.shiftKey, retry: num(b.retry) });
      }
      return castImprovised(actor, b.imp, { queue: event.shiftKey, retry: num(b.retry) });
    }
    case "saveRitual": {
      if (!actor?.isOwner) return;
      const wp = actor.system.willpower?.value ?? 0;
      if (wp < 1) return ui.notifications.warn(`${actor.name} has no Willpower to save the ritual.`);
      await actor.update({ "system.willpower.value": wp - 1 });
      event.currentTarget.disabled = true;
      const rote = b.rote ? actor.items.get(b.rote) : null;
      return castMagick(actor, { rote, extended: JSON.parse(b.ext), effect: b.effect });
    }
    case "extend": {
      if (!actor?.isOwner) return;
      const rote = b.rote ? actor.items.get(b.rote) : null;
      return castMagick(actor, { rote, extended: JSON.parse(b.ext), effect: b.effect });
    }
  }
}

/**
 * A target rolls a reserved defence against an attack card, and a new card shows what is left of the attack:
 * each defence success removes one attack success (M20 p. 411). A hit that survives gets a damage button
 * whose pool counts only the successes left.
 */
async function onDefend(b, attacker) {
  const doc = await fromUuid(b.target);
  const defender = doc?.actor ?? doc;
  if (!defender) return ui.notifications.warn("That target is no longer in the scene.");
  if (!defender.isOwner) return ui.notifications.warn(`Only ${defender.name}'s owner can roll this defence.`);
  const done = defender.flags?.mta20?.defended ?? [];
  if (done.includes(b.attack)) return ui.notifications.warn(`${defender.name} has already defended against this.`);
  const r = await Turn.useDefence(defender, b.type, { against: `${attacker?.name ? attacker.name + "'s " : ""}${b.label}` });
  if (!r) return;
  await defender.update({ "flags.mta20.defended": [...done, b.attack].slice(-30) }, { render: false });
  if (r.message?.isOwner) await r.message.update({ "flags.mta20.exchange": b.attack });
  const label = Turn.defencesFor(defender)[b.type]?.label ?? b.type;
  const attackHits = num(b.successes);
  // A defence that falls short of its successes needed (or botches) blocks nothing.
  const blocked = r.botch || r.outcome !== "success" ? 0 : r.successes;
  const left = Math.max(0, attackHits - blocked);
  const plural = n => `${n} success${n === 1 ? "" : "es"}`;
  const magick = b.kind === "magick";
  const name = doc.name ?? defender.name;
  const lines = [`<li><b>${foundry.utils.escapeHTML(b.label)}</b>: ${plural(attackHits)} − ${label} ${blocked}${r.botch ? " (botched)" : ""} = <b>${plural(left)}</b></li>`];
  const buttons = [];
  if (left <= 0) lines.push(`<li class="mta-good">${magick ? `${name}'s countermagick unravels the Effect.` : `${name} avoids the attack.`}</li>`);
  // Rebound (M20 p. 411): a weapon parry that beats a bare-handed attack hits back.
  if (b.type === "parry" && b.wkind === "brawl" && blocked > attackHits) {
    const blade = defender.items.find(i => i.type === "weapon" && i.system.kind === "melee" && i.system.equipped !== false);
    if (blade && attacker) {
      const dmg = damagePool(defender, blade, 1 + (blocked - attackHits));
      lines.push(`<li class="mta-good"><b>Rebound:</b> ${name}'s ${foundry.utils.escapeHTML(blade.name)} catches the bare-handed attacker.</li>`);
      buttons.push({ action: "damage", label: `Rebound damage (${dmg.pool} ${dmg.type})`, icon: "fa-solid fa-reply", data: { actor: defender.uuid, pool: dmg.pool, type: dmg.type, label: `${blade.name} (rebound)`, targets: attacker.getActiveTokens?.()[0]?.document?.uuid ?? attacker.uuid, auto: dmg.auto, breakdown: dmg.breakdown, exchange: b.attack } });
    }
  }
  else if (magick) lines.push(`<li class="mta-paradox">The Effect still takes hold on ${name} with ${plural(left)}.</li>`);
  else {
    lines.push(`<li class="mta-paradox">Still a hit on ${name}.</li>`);
    let weapon = b.weapon ? await fromUuid(b.weapon).catch(() => null) : null;
    if (!weapon && b.wdmg) weapon = { name: b.label, system: { damage: JSON.parse(b.wdmg) } };
    if (weapon && attacker) {
      const dmg = damagePool(attacker, weapon, left, num(b.called));
      buttons.push({ action: "damage", label: `Roll Damage (${dmg.pool} ${dmg.type})`, icon: "fa-solid fa-droplet",
        data: { actor: attacker.uuid, pool: dmg.pool, type: dmg.type, label: weapon.name, targets: b.target, auto: dmg.auto, breakdown: dmg.breakdown, exchange: b.attack } });
    }
  }
  const title = `${foundry.utils.escapeHTML(attacker?.name ? `${attacker.name}'s ${b.label}` : b.label)} against ${foundry.utils.escapeHTML(name)}'s ${label.toLowerCase()}`;
  await ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor: attacker ?? defender }),
    content: `<div class="mta-card mta-roll mta-defence-result ${left ? "success" : "failure"}"><header class="mta-card-head">${attacker?.img ? `<img src="${attacker.img}" alt=""/>` : ""}<div><h3>${title}</h3><div class="mta-card-sub">After the defence</div></div></header>`
      + `<ul class="mta-card-lines">${lines.join("")}</ul>${buttons.length ? `<div class="mta-card-buttons">${buttonsHtml(buttons)}</div>` : ""}<div class="mta-extra"></div></div>`,
    flags: { mta20: { kind: "defence", successes: left, attack: b.attack, exchange: b.attack, defence: { type: label, who: name, hits: attackHits, blocked, left, magick, botch: !!r.botch } } }
  }, messageOptions());
}

/** Re-export helpers used by sheets and macros. */
export { rollPool, Turn };
