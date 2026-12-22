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

/** Open a form dialog and resolve with its form data (or null if closed). */
async function formDialog({ title, template, data, label = "Roll", icon = "fa-solid fa-dice-d10", render: onRender, width = 440 }) {
  const content = await render(template, data);
  return DialogV2().wait({
    window: { title, icon: "fa-solid fa-moon" },
    classes: ["mta20", "mta-dialog"],
    position: { width },
    content,
    rejectClose: false,
    render: onRender,
    buttons: [{
      action: "roll", label, icon, default: true,
      callback: (event, button) => new (FDE())(button.form).object
    }, { action: "cancel", label: "Cancel", icon: "fa-solid fa-xmark" }]
  }).then(r => (r && r !== "cancel" ? r : null));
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
    forceWillpower: !!preset.forceWillpower, noWillpower: !!preset.noWillpower
  };
  const form = await formDialog({
    title: `${actor.name}: ${toTray ? "Add to This Turn" : "Roll Dice"}`, template: "dialog/trait-roll.hbs", data,
    label: toTray ? "Add to turn" : "Roll", icon: toTray ? "fa-solid fa-layer-group" : "fa-solid fa-dice-d10",
    render: (event, dialog) => {
      const el = dialog.element;
      const update = () => {
        const f = new (FDE())(el.querySelector("form")).object;
        const a = resolveTrait(actor, f.first), b = resolveTrait(actor, f.second);
        let pool = a.value + b.value + num(f.dice) + (f.wounds ? penalty : 0);
        // Multiple actions: this action's share of the split pool (M20 p. 388).
        if (cap > 0) pool = Math.min(pool, cap);
        el.querySelector("[data-preview=pool]").textContent = Math.max(0, pool);
        // Every speciality on the chosen traits, with whether it counts yet (4+ dots) or is flavour.
        const specs = [a, b].filter(t => String(t.spec ?? "").trim()).map(t => t.value >= 4
          ? `<span class="mta-spec-flag on">★</span> <b>${foundry.utils.escapeHTML(t.spec)}</b> (${foundry.utils.escapeHTML(t.label)} ${t.value}): applies when it fits; each 10 counts twice`
          : `<span class="mta-spec-flag">◇</span> <i>${foundry.utils.escapeHTML(t.spec)}</i> (${foundry.utils.escapeHTML(t.label)} ${t.value}): flavour until 4 dots`);
        const line = el.querySelector("[data-preview=spec]");
        line.innerHTML = specs.length ? `Specialities: ${specs.join(" · ")}` : "No specialities on these traits.";
      };
      el.addEventListener("change", update);
      el.addEventListener("input", update);
      update();
    }
  });
  if (!form) return null;
  const a = resolveTrait(actor, form.first), b = resolveTrait(actor, form.second);
  const pen = form.wounds ? penalty : 0;
  const full = a.value + b.value + num(form.dice) + pen;
  const title = preset.title ?? [a.label, b.label].filter(Boolean).join(" + ");
  const notes = [];
  if (pen) notes.push(`wounds ${pen}`);
  if (num(form.dice)) notes.push(`${num(form.dice) > 0 ? "+" : ""}${num(form.dice)} dice`);
  const parts = [{ label: a.label, value: a.value, keep: true }, b.label ? { label: b.label, value: b.value, keep: true } : null,
    num(form.dice) ? { label: preset.diceLabel ?? "bonus", value: num(form.dice) } : null, pen ? { label: "wounds", value: pen } : null].filter(Boolean);
  const exec = ({ pool = full, willpower = !!form.willpower, note = preset.note ?? "" } = {}) => rollPool({
    actor, title, subtitle: [...notes, note].filter(Boolean).join(" · "), pool: Math.max(0, Math.min(full, pool)), difficulty: num(form.difficulty, 6),
    specialty: !!form.specialty, willpower, penalty: pen, parts, needed: Math.max(1, num(form.needed, 1)),
    whisper: preset.secret ? [...new Set([game.user.id, ...game.users.filter(u => u.isGM).map(u => u.id)])] : undefined
  });
  if (toTray) return Turn.add(actor, { label: title, detail: `${full} dice · difficulty ${num(form.difficulty, 6)}`, full, willpower: !!form.willpower, exec });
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
export function magickDifficulty({ highest, style, mods = 0, quintessence = 0 }) {
  const baseAdd = MTA.castingStyles[style]?.base ?? 3;
  const base = highest + baseAdd;
  const capped = Math.max(-3, Math.min(3, mods));
  // Quintessence lowers the difficulty, but the final result can sit no more than 3 below the base,
  // and no Earthly Effect falls below difficulty 3.
  let diff = base + capped - quintessence;
  diff = Math.max(diff, base - 3, 3);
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
 * Open the Mage Reference journal (the system's compendium): "spheres", "successes" or "casting" picks the page.
 * Anyone can read it.
 */
export async function openReference(page = "spheres") {
  const pack = game.packs.get("mta20.mta20-reference");
  const doc = pack ? await pack.getDocument("mta20Reference01") : null;
  if (!doc) return ui.notifications.warn("The Mage Reference compendium is missing.");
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
    arete: s.effectiveArete, areteLabel: s.technocratic ? "Enlightenment" : "Arete",
    quintessence: s.wheel.quintessence, avatar, willpowerLeft: s.willpower.value,
    extended: opts.extended ?? null, effect: opts.effect ?? "", toTray,
    canTranslate: aiReady()
  };
  const compute = f => {
    const lv = MTA.spheres.map(k => num(f[`sphere.${k}`]));
    const highest = Math.max(0, ...lv);
    let mods = num(f.modifier);
    for (const m of MTA.magickModifiers) if (f[`mod.${m.id}`]) mods += m.value;
    const q = Math.max(0, Math.min(num(f.quintessence), avatar, s.wheel.quintessence));
    return { highest, lv, mods, q, ...magickDifficulty({ highest, style: f.style, mods, quintessence: q }) };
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
      el.addEventListener("change", update);
      el.addEventListener("input", update);
      update();
    }
  });
  if (!form) return null;
  const c = compute(form);
  if (c.highest <= 0) return ui.notifications.warn("Choose at least one Sphere for the Effect.");
  const tooHigh = MTA.spheres.filter((k, i) => c.lv[i] > s.spheres[k].value);
  if (tooHigh.length) ui.notifications.warn(`${actor.name} does not know ${tooHigh.map(k => actor.sphereLabel(k)).join(", ")} at that level.`);
  const roteItem = form.roteId ? actor.items.get(form.roteId) : null;
  const sphereText = MTA.spheres.filter((k, i) => c.lv[i] > 0).map((k, i) => `${actor.sphereLabel(k)} ${num(form[`sphere.${k}`])}`).join(", ");

  // Sphere specialty: the specialty of the highest Sphere used (M20 p. 517).
  const lead = MTA.spheres.find((k, i) => c.lv[i] === c.highest);
  const specialty = !!form.specialty;
  const ext = opts.extended ?? (form.extended && !toTray ? { target: Math.max(1, num(form.target, 1)), total: 0, rolls: 0 } : null);
  if (form.extended && toTray) ui.notifications.info("Extended rituals take several turns, so this one is added as a single casting roll.");
  const title = roteItem?.name ?? (form.effectTitle || form.effect || "Magickal Effect");
  const styleLabel = MTA.castingStyles[form.style].label;
  const full = s.effectiveArete;
  const exec = async ({ pool = full, willpower = !!form.willpower, note = "" } = {}) => {
  // Spend Quintessence first (declared before the roll).
  if (c.q > 0) await actor.update({ "system.wheel.quintessence": Math.max(0, actor.system.wheel.quintessence - c.q) });
  const r = await rollPool({
    actor, title, kind: "magick",
    subtitle: `${sphereText} · ${styleLabel}${note ? " · " + note : ""}`,
    pool: Math.min(full, pool), difficulty: c.diff, specialty, willpower,
    parts: [{ label: `${s.technocratic ? "Enlightenment" : "Arete"}${s.effectiveArete < s.arete ? ` (${s.arete}, limited by Willpower)` : ""}`, value: full }],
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
  lines.push(`<li><b>Difficulty</b> ${c.base} base ${c.capped >= 0 ? "+" : ""}${c.capped} mods${c.q ? ` −${c.q} Quintessence` : ""} = <b>${r.requestedDifficulty}</b></li>`);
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
  }
  if (ext) {
    ext.rolls += 1;
    if (r.botch) { lines.push(`<li class="mta-paradox">The botch ruins the whole extended Effect.</li>`); }
    else {
      ext.total += r.successes;
      lines.push(`<li><b>Extended:</b> ${ext.total} / ${ext.target} successes after ${ext.rolls} roll${ext.rolls > 1 ? "s" : ""}.</li>`);
      const maxRolls = s.willpower.max + s.arete; // M20 p. 538
      if (ext.total < ext.target && ext.rolls < maxRolls) buttons.push({
        action: "extend", label: "Continue Ritual", icon: "fa-solid fa-hourglass-half",
        data: { actor: actor.uuid, rote: roteItem?.id ?? "", ext: JSON.stringify(ext), effect: form.effect ?? "" }
      });
      else if (ext.total >= ext.target) lines.push(`<li class="mta-good">The ritual is complete.</li>`);
      else lines.push(`<li class="mta-paradox">The ritual has run out of rolls (Willpower + Arete = ${maxRolls}).</li>`);
    }
  }
  if (roteItem?.system.successes) lines.push(`<li class="mta-note"><b>Successes:</b> ${roteItem.system.successes}</li>`);
  else if (!roteItem && picked?.successes) lines.push(`<li class="mta-note"><b>Successes:</b> ${foundry.utils.escapeHTML(picked.successes)}</li>`);
  // A target holding countermagick in reserve can roll it against this Effect; each success cancels one of the Effect's.
  const targets = [...game.user.targets].map(t => t.document.uuid);
  if (!ext && r.outcome === "success" && r.successes > 0 && targets.length) buttons.push(...defenceButtons(targets, ["countermagick"],
    { attack: r.message.id, actor: actor.uuid, successes: r.successes, label: title, kind: "magick" }));
  // Cast it again later with the same Spheres, style and name, with no trip back to the AI.
  if (!ext) buttons.push({ action: "recast", label: "Cast again", icon: "fa-solid fa-rotate-right",
    tooltip: "Open Cast Magick with this Effect filled in", data: roteItem ? { actor: actor.uuid, rote: roteItem.id } : { actor: actor.uuid, imp: improvId ?? "" } });
  await appendToMessage(r.message, `<ul class="mta-card-lines">${lines.join("")}</ul>`, buttons);
  // Paradox package (apps/paradox.mjs): nudges, glitch, Consensus watch.
  Hooks.callAll("mta20Cast", { actor, message: r.message, style: form.style, outcome: r.outcome, gained, title, sphereText, witnesses: zone?.witnesses ?? "",
    successes: r.successes ?? 0, lead, spheres: Object.fromEntries(MTA.spheres.map((k, i) => [k, c.lv[i]]).filter(([, v]) => v > 0)),
    targets: [...game.user.targets].map(t => t.document.uuid) });
  return r;
  };
  if (toTray) return Turn.add(actor, { label: title, detail: `${full} dice (${s.technocratic ? "Enlightenment" : "Arete"}) · difficulty ${c.diff} · ${sphereText}`, full, kind: "magick", willpower: !!form.willpower, exec });
  return exec();
}

/** Add extra HTML and buttons to a posted roll card. */
function buttonsHtml(buttons = []) {
  return buttons.map(b => `<button type="button" class="mta-chat-btn${b.cls ? " " + b.cls : ""}" data-mta-action="${b.action}" ${Object.entries(b.data ?? {})
    .map(([k, v]) => `data-${k}="${foundry.utils.escapeHTML(String(v))}"`).join(" ")}${b.tooltip ? ` data-tooltip="${foundry.utils.escapeHTML(b.tooltip)}"` : ""}><i class="${b.icon}"></i> ${foundry.utils.escapeHTML(b.label)}</button>`).join("");
}

async function appendToMessage(message, html, buttons = []) {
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
  if (!r.botch && r.successes > 0 && r.successes <= 10) {
    buttons.push({ action: "burn", label: "Roll Burn (bashing)", icon: "fa-solid fa-fire", data: { actor: actor.uuid, dice: r.successes, type: "bashing" } });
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
    damageText: w.damageText, rate: w.rate, toTray
  };
  const form = opts.form
    ? { difficulty: w.difficulty, dice: 0, needed: 1, called: 0, cover: 0, mode: "single", aimTurns: 1, range: data.rangeSel ?? "normal",
        specialty: data.specialty, willpower: false, wounds: !!penalty, ...opts.form }
    : await formDialog({ title: `${actor.name}: ${weapon.name}`, template: "dialog/attack.hbs", data,
      label: toTray ? "Add to turn" : "Attack", icon: toTray ? "fa-solid fa-layer-group" : "fa-solid fa-crosshairs" });
  if (!form) return null;
  let pool = attr.value + abil.value + num(form.dice) + (form.wounds ? penalty : 0);
  const parts = [{ label: attr.label, value: attr.value, keep: true }, { label: abil.label, value: abil.value, keep: true },
    num(form.dice) ? { label: "bonus", value: num(form.dice) } : null, form.wounds && penalty ? { label: "wounds", value: penalty } : null].filter(Boolean);
  let diff = num(form.difficulty, w.difficulty);
  const notes = [];
  // Ranged options (M20 pp. 418-420)
  if (form.mode === "aim") {
    const aim = Math.min(num(form.aimTurns, 1), actor.system.attributes.perception.value);
    pool += aim + (form.scope ? 2 : 0); notes.push("aimed");
    parts.push({ label: "aiming", value: aim }); if (form.scope) parts.push({ label: "scope", value: 2 });
  }
  if (form.mode === "burst") { pool += 3; diff += 1; notes.push("three-round burst"); parts.push({ label: "burst", value: 3 }); }
  if (form.mode === "auto") { pool += 10; diff += 2; notes.push("full auto"); parts.push({ label: "full auto", value: 10 }); }
  if (form.mode === "spray") { pool += 10; diff += 2; notes.push("strafing (split successes between targets)"); parts.push({ label: "strafing", value: 10 }); }
  if (form.range === "short") { diff = 4; notes.push("point blank"); }
  if (form.range === "long") { diff = Math.max(diff, 8); notes.push("long range"); }
  if (num(form.cover)) { diff += num(form.cover); notes.push("target in cover"); }
  const called = num(form.called);
  if (called) { diff += called; notes.push(`called shot +${called}`); }
  const full = pool;
  const exec = async ({ pool = full, willpower = !!form.willpower, note = "" } = {}) => {
  pool = Math.min(full, pool);
  const targetDocs = opts.targets ?? [...game.user.targets].map(t => t.document);
  const targets = targetDocs.map(t => t.uuid);
  const r = await rollPool({
    actor, title: `${weapon.name}`, subtitle: `${attr.label} + ${abil.label}${notes.length ? " · " + notes.join(", ") : ""}${note ? " · " + note : ""}`,
    kind: "attack", pool: Math.max(0, pool), difficulty: diff, specialty: !!form.specialty, willpower, parts, needed: Math.max(1, num(form.needed, 1)),
    flags: { weapon: weapon.uuid, targets }
  });
  // A hit needs the successes the roll asked for (outcome counts "successes needed"); a shortfall is a miss.
  if (r.outcome === "success" && r.successes > 0) {
    const dmg = damagePool(actor, weapon, r.successes, called);
    const extra = targets.length ? `<p class="mta-note">Target${targets.length > 1 ? "s" : ""}: ${targetDocs.map(t => t.name).join(", ")}</p>` : "";
    const defend = defenceButtons(targets, DEFENCE_BY_KIND[w.kind] ?? ["dodge"],
      { attack: r.message.id, actor: actor.uuid, weapon: weapon.uuid ?? "", wdmg: JSON.stringify(w.damage), successes: r.successes, called, label: weapon.name, kind: "attack" }, w.kind);
    await appendToMessage(r.message, extra, [...defend, {
      action: "damage", label: `Roll Damage${defend.length ? " if undefended" : ""} (${dmg.pool} ${dmg.type})`, icon: "fa-solid fa-droplet",
      data: { actor: actor.uuid, pool: dmg.pool, type: dmg.type, label: weapon.name, targets: targets.join(","), auto: dmg.auto, breakdown: dmg.breakdown, exchange: r.message.id }
    }]);
  }
  if (w.kind === "ranged" && w.clip > 0) {
    const used = form.mode === "burst" ? 3 : form.mode === "auto" || form.mode === "spray" ? w.ammo : 1;
    await weapon.update({ "system.ammo": Math.max(0, w.ammo - used) });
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
    for (const d of Turn.offeredDefences(actor, allowed)) out.push({
      action: "defend", label: `${doc.name ?? actor.name}: ${d.label} (${d.dice})`, icon: d.icon, cls: "mta-defend",
      tooltip: d.type === "block" && weaponKind === "melee"
        ? "Blocking a weapon bare-handed needs armour or something like it (Storyteller's call)" : `Roll ${doc.name ?? actor.name}'s reserved ${d.label.toLowerCase()} against this`,
      data: { ...data, target: uuid, type: d.type }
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
    : [{ label: `Stamina (doesn't soak ${type})`, value: 0, keep: true, note: true }];
  if (type === "aggravated" && !s.soak.aggravated) return [...armour, bonus ? { label: "bonus soak", value: bonus } : null].filter(Boolean);
  return [...stamina, ...armour, bonus ? { label: "bonus soak", value: bonus } : null].filter(Boolean);
}

/** Soak dice for a given damage type. */
export function soakPool(actor, type) {
  return soakParts(actor, type).reduce((t, p) => t + p.value, 0);
}

/** Roll soak for an actor and apply the remainder. */
export async function soakAndApply(actor, amount, type, { soak = true, source = "", exchange = "" } = {}) {
  let soaked = 0;
  const from = source ? ` from ${source}` : "";
  if (soak) {
    const base = soakPool(actor, type);
    // The adjust window opens even with no soak dice, so an ad hoc effect (a ward, Life magick) can still add some.
    const adj = await adjustRoll({ actor, label: "Soak", pool: base, breakdown: poolBreakdown(soakParts(actor, type), base), button: "Soak",
      hint: `${amount} ${type} damage${from}. Each success removes one level (M20 pp. 412-413). Cancel to apply nothing.` });
    if (!adj) return null;
    const pool = adj.pool;
    if (pool > 0 || adj.auto > 0) {
      const parts = [...soakParts(actor, type), pool !== base ? { label: "adjusted", value: pool - base } : null].filter(Boolean);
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
  if (r.successes > 0) await appendToMessage(r.message, "", [
    { action: "apply", label: "Soak & Apply", icon: "fa-solid fa-shield-halved", data: { amount: r.successes, type: "lethal", targets: targets.join(","), soak: 1, source: `${actor.name}'s Rage` } },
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
  document.addEventListener("click", ev => {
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
        await soakAndApply(t, num(b.amount), b.type, { soak: b.soak === "1", source: b.source ?? "", exchange: b.exchange ?? "" });
      }
      return;
    }
    case "defend":
      return onDefend(b, actor);
    case "backlash":
      if (!game.user.isGM && !actor?.isOwner) return;
      return rollBacklash(actor);
    case "burn":
      return rollDamage({ actor, pool: num(b.dice), type: b.type, label: "Paradox Burn", targets: [actor.uuid] });
    case "draw": {
      const table = await fromUuid(b.uuid);
      return table?.draw();
    }
    case "rollRequest":
      // A roll the Storyteller (or the co-GM) asked for: opens the usual roll window, filled in.
      if (!actor?.isOwner) return ui.notifications.warn(`Only ${actor?.name ?? "the character"}'s player can make this roll.`);
      return rollTrait(actor, { first: b.first || undefined, second: b.second || undefined, difficulty: num(b.difficulty, 6), needed: num(b.needed, 1), dice: num(b.dice, 0), hint: b.hint ?? "", secret: b.secret === "1", queue: event.shiftKey });
    case "recast": {
      if (!actor?.isOwner) return ui.notifications.warn("Only the caster's owner can cast this again.");
      if (b.rote) {
        const rote = actor.items.get(b.rote);
        if (!rote) return ui.notifications.warn("That rote is no longer on the character sheet.");
        return castMagick(actor, { rote, queue: event.shiftKey });
      }
      return castImprovised(actor, b.imp, { queue: event.shiftKey });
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
    flags: { mta20: { kind: "defence", successes: left, attack: b.attack, exchange: b.attack } }
  }, messageOptions());
}

/** Re-export helpers used by sheets and macros. */
export { rollPool, Turn };
