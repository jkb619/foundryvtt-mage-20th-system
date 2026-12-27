/**
 * Penalties and conditions for a roll: the box in the roll and attack windows that lists what makes this roll harder (or
 * easier), each with its effect, and adds them up.
 *
 * M20 splits them two ways (p. 386, and p. 435 for weather): conditions OUTSIDE the character (wind, rain, darkness, fog,
 * rough ground) raise the DIFFICULTY by 1 to 3; conditions INSIDE the character (wounds, fear, exhaustion, cold,
 * disorientation) take DICE away. Favourable conditions work the other way.
 *
 * Some are found automatically: the health level, the token's status effects, the scene's darkness and weather. The
 * Storyteller can change an amount, untick or remove any of them, and add more from a list or a custom line. Players see
 * the same list but cannot change the automatic ones (except unticking the wound penalty where a rule says it doesn't
 * apply), and can add conditions of their own.
 */
import { storytellerConditions, storytellerPrefix } from "./st-mods.mjs";
import { itemBonuses } from "./bonuses.mjs";
import { t } from "../i18n.mjs";
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));

/** Conditions to add by hand. kind: dice (value added to the pool) or diff (value added to the difficulty). */
export const CONDITION_CATALOGUE = [
  { id: "weather1", kind: "diff", value: 1, page: "M20 p. 417" },
  { id: "weather3", kind: "diff", value: 3, page: "M20 p. 417" },
  { id: "dim", kind: "diff", value: 1, page: "M20 pp. 386, 417" },
  { id: "dark", kind: "diff", value: 2, page: "M20 p. 416" },
  { id: "blind", kind: "diff", value: 2, page: "M20 p. 416" },
  { id: "opponents", kind: "diff", value: 2, page: "M20 p. 417", attack: "melee" },
  { id: "opponents3", kind: "diff", value: 3, page: "M20 p. 417", attack: "melee" },
  { id: "opponents4", kind: "diff", value: 4, page: "M20 p. 417", attack: "melee" },
  { id: "shield", kind: "diff", value: 1, page: "M20 p. 416", attack: "melee" },
  { id: "flank", kind: "diff", value: -1, page: "M20 p. 421", attack: "melee" },
  { id: "rear", kind: "diff", value: -2, page: "M20 p. 421", attack: "melee" },
  { id: "tDown", kind: "diff", value: -2, page: "M20 p. 416", attack: "both" },
  { id: "tStun", kind: "diff", value: -2, page: "M20 p. 417", attack: "both" },
  { id: "tStill", kind: "diff", value: -2, page: "M20 p. 416", attack: "both" },
  { id: "rough1", kind: "diff", value: 1, page: "M20 p. 446", attack: "both" },
  { id: "rough2", kind: "diff", value: 2, page: "M20 p. 446", attack: "both" },
  { id: "rough3", kind: "diff", value: 3, page: "M20 p. 446", attack: "both" },
  { id: "pressure", kind: "diff", value: 1, page: "M20 p. 386" },
  { id: "favour", kind: "diff", value: -1, page: "M20 p. 386" },
  { id: "favour2", kind: "diff", value: -2, page: "M20 p. 386" },
  { id: "umbra", kind: "diff", value: 1, page: "M20 p. 483" },
  { id: "fear", kind: "dice", value: -2, page: "M20 p. 386" },
  { id: "tired", kind: "dice", value: -1, page: "M20 pp. 386, 435" },
  { id: "cold", kind: "dice", value: -2, page: "M20 p. 435" },
  { id: "drunk", kind: "dice", value: -2, page: "M20 p. 386" },
  { id: "reload", kind: "dice", value: -2, page: "M20 p. 419", attack: "ranged" },
  { id: "carSlow", kind: "dice", value: -1, page: "M20 p. 459", attack: "ranged" },
  { id: "carMid", kind: "dice", value: -2, page: "M20 p. 459", attack: "ranged" },
  { id: "carFast", kind: "dice", value: -3, page: "M20 p. 459", attack: "ranged" },
  { id: "confident", kind: "dice", value: 1, page: "M20 p. 386" },
  { id: "focused", kind: "dice", value: 2, page: "M20 p. 386" }
];
for (const c of CONDITION_CATALOGUE) {
  const k = `MTA20.Conditions.Catalogue.${c.id}`;
  Object.defineProperty(c, "label", { get: () => t(`${k}.Label`), enumerable: true });
  if (["opponents4"].includes(c.id)) Object.defineProperty(c, "hint", { get: () => t(`${k}.Hint`), enumerable: true });
}

/** A token status for spirits that have taken physical form (M20 p. 417): blows only land on a materialized spirit. */
export function registerConditionStatuses() {
  if (!CONFIG.statusEffects.some(s => s.id === "materialized"))
    CONFIG.statusEffects.push({ id: "materialized", name: "MTA20.Conditions.MaterializedStatus", img: "icons/svg/aura.svg" });
  // Drugged or sedated (a dart, a gas, a needle): the system's own status, two dice off every roll until removed.
  if (!CONFIG.statusEffects.some(s => s.id === "sedated"))
    CONFIG.statusEffects.push({ id: "sedated", name: "MTA20.Conditions.SedatedStatus", img: "icons/svg/daze.svg" });
  // Sedated and stunned wear off when the fight ends (the Storyteller can remove them sooner from the token).
  if (!registerConditionStatuses.hooked) {
    registerConditionStatuses.hooked = true;
    Hooks.on("deleteCombat", combat => {
      if (!game.user.isGM || (game.users.activeGM && !game.users.activeGM.isSelf)) return;
      for (const c of combat.combatants) for (const s of ["sedated", "stun"]) if (c.actor?.statuses?.has(s)) c.actor.toggleStatusEffect(s, { active: false }).catch(() => {});
      for (const c of combat.combatants) if (c.actor?.getFlag?.("mta20", "stunTurn")) c.actor.unsetFlag("mta20", "stunTurn").catch(() => {});
    });
    // Stunned lasts until the end of the following combat turn, i.e. the next round (M20 p. 416): the round it struck
    // is kept; each of the stunned one's turns until then posts that they only stagger; past it, the status goes.
    Hooks.on("updateCombat", (combat, changes) => {
      if (!("turn" in changes) && !("round" in changes)) return;
      if (!game.user.isGM || (game.users.activeGM && !game.users.activeGM.isSelf)) return;
      stunTurns(combat).catch(err => console.warn("mta20 | stun", err));
    });
    Hooks.on("createActiveEffect", eff => {
      if (!eff.statuses?.has?.("stun") || !game.combat?.started) return;
      if (!game.user.isGM || (game.users.activeGM && !game.users.activeGM.isSelf)) return;
      const a = eff.parent; if (a?.documentName === "Actor") a.setFlag("mta20", "stunTurn", { round: game.combat.round }).catch(() => {});
    });
  }
}

/** The turn moved on: stuns past the end of the round after the one they struck in go; a stunned one's turn only staggers. */
async function stunTurns(combat) {
  for (const c of combat.combatants) {
    const a = c.actor; if (!a) continue;
    const f = a.getFlag("mta20", "stunTurn");
    if (!a.statuses?.has("stun")) { if (f) await a.unsetFlag("mta20", "stunTurn"); continue; }
    // Stunned by hand or before the fight: from this round.
    if (!f) { await a.setFlag("mta20", "stunTurn", { round: combat.round }); continue; }
    if (combat.round > f.round + 1) { await a.unsetFlag("mta20", "stunTurn"); await a.toggleStatusEffect("stun", { active: false }); }
  }
  const now = combat.combatant, a = now?.actor;
  if (!a?.statuses?.has("stun")) return;
  // Someone already out of action has nothing to lose to a stun: it simply goes.
  if ((a.system?.health?.penalty ?? 0) <= -99) { await a.unsetFlag("mta20", "stunTurn"); return a.toggleStatusEffect("stun", { active: false }); }
  const f = a.getFlag("mta20", "stunTurn") ?? { round: combat.round }, here = `${combat.round}:${now.id}`;
  if (f.noted === here) return;
  await a.setFlag("mta20", "stunTurn", { ...f, noted: here });
  await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor: a }), content: `<p>${t("MTA20.Conditions.StunnedTurn", { name: now.name, round: f.round + 1 })}</p>` });
}

/** Has this character spent Willpower to ignore wound penalties this turn (M20 p. 330)? */
export function painPushed(actor) {
  const f = actor?.getFlag?.("mta20", "pushPain");
  if (!f) return false;
  const c = game.combat;
  return c?.started ? f.combat === c.id && f.round === c.round && f.turn === c.turn : Date.now() - (f.at ?? 0) < 60000;
}
export async function pushThroughPain(actor) {
  const wp = actor.system.willpower?.value ?? 0;
  if (wp < 1) { ui.notifications.warn(t("MTA20.Conditions.NoWillpowerLeft", { name: actor.name })); return false; }
  const c = game.combat;
  await actor.update({ "system.willpower.value": wp - 1, "flags.mta20.pushPain": { combat: c?.id ?? "", round: c?.round ?? 0, turn: c?.turn ?? 0, at: Date.now() } });
  return true;
}

/** Weather effects (Foundry's scene weather) and their difficulty, M20 p. 417. */
/** [the label's key under MTA20.Conditions.Weather, difficulty] */
const WEATHER = { rain: ["Rain", 1], rainStorm: ["Rainstorm", 2], fog: ["Fog", 1], snow: ["Snow", 1], blizzard: ["Blizzard", 3] };

/** The conditions found automatically for this actor right now. */
/**
 * Hung spells (M20 Sorcerer p. 15): every two spells a sorcerer holds hung add +1 difficulty to ALL their rolls. This is
 * the one place that number is worked out: the Path roll and phenomenon maths (dice/sorcery.mjs) use it, and the row
 * below puts it in the Conditions box of every trait roll and attack window.
 */
export const hungSpellPenalty = n => Math.floor(Math.max(0, Number(n) || 0) / 2);

/**
 * Conditions that weigh on every roll the character makes, even the rolls that otherwise skip the Conditions box
 * (resisting magick, aborting to a defence): for now, a sorcerer's hung spells.
 */
/**
 * What weighs on a casting from the caster's own state. Arete isn't cut by wounds (M20 p. 406), but the system's Sedated
 * status says "two dice off every roll", and that includes magick.
 */
export function magickConditions(actor) {
  const token = actor?.getActiveTokens?.()[0]?.document ?? null;
  const has = id => actor?.statuses?.has?.(id) || token?.hasStatusEffect?.(id);
  return has("sedated") ? [{ id: "sedated", label: t("MTA20.Conditions.Auto.Sedated"), kind: "dice", value: -2, auto: true, hint: t("MTA20.Conditions.Auto.SedatedHint") }] : [];
}

export function alwaysConditions(actor) {
  const n = actor?.system?.hung?.length ?? 0, v = hungSpellPenalty(n);
  return v ? [{ id: "hung", label: t("MTA20.Conditions.Auto.HungSpells", { n }), kind: "diff", value: v, page: "M20 Sorcerer p. 15", auto: true, hint: t("MTA20.Conditions.Auto.HungSpellsHint") }] : [];
}

/**
 * The rows found automatically for an actor's roll: the shared place a roll's difficulty and dice are set for that
 * actor (the trait roll window, dice/traits.mjs, and the attack window, dice/combat.mjs, both start from it).
 */
export function autoConditions(actor, { attack = false, dex = null, targets = [], ctx = null } = {}) {
  // The Storyteller's own modifiers for this character or scene come first (those scoped to another kind of roll
  // left out), then the actor's items' bonuses for this roll, then what weighs on every roll.
  const roll = ctx ?? (attack ? { kind: "attack" } : null);
  const out = [...storytellerConditions(actor, roll), ...itemBonuses(actor, roll), ...alwaysConditions(actor)];
  // Armour slows Dexterity rolls (M20 p. 416): ticked when a Dexterity trait is in the roll.
  const armour = actor.items?.filter(i => i.type === "armor" && i.system.equipped && i.system.penalty > 0) ?? [];
  const ap = armour.reduce((t, i) => t + i.system.penalty, 0);
  if (ap) out.push({ id: "armour", label: t("MTA20.Conditions.Auto.Armour", { names: armour.map(i => i.name).join(", ") }), kind: "dice", value: -ap, page: "M20 p. 416",
    auto: true, dex: true, off: dex === false, hint: t("MTA20.Conditions.Auto.ArmourHint") });
  // The target's state (M20 pp. 416-417): easier to hit when stunned, knocked down or held.
  for (const tk of targets) {
    const ta = tk?.actor; if (!ta) continue;
    const st = id => ta.statuses?.has?.(id) || tk.hasStatusEffect?.(id);
    const nm = tk.name ?? ta.name;
    if (st("paralysis") || st("unconscious") || st("sleep")) out.push({ id: `t-helpless-${tk.id}`, label: t("MTA20.Conditions.Auto.Helpless", { name: nm }), kind: "diff", value: -2, page: "M20 p. 416", auto: true, hint: t("MTA20.Conditions.Auto.HelplessHint") });
    else if (st("stun")) out.push({ id: `t-stun-${tk.id}`, label: t("MTA20.Conditions.Auto.TargetStunned", { name: nm }), kind: "diff", value: -2, page: "M20 p. 417", auto: true });
    else if (st("prone") || st("restrain")) out.push({ id: `t-down-${tk.id}`, label: t("MTA20.Conditions.Auto.TargetDown", { name: nm }), kind: "diff", value: -2, page: "M20 p. 416", auto: true });
    if (ta.type === "spirit" && !st("materialized")) out.push({ id: `t-spirit-${tk.id}`, label: t("MTA20.Conditions.Auto.NotMaterialized", { name: nm }), kind: "diff", value: 0, page: "M20 p. 417", auto: true,
      hint: t("MTA20.Conditions.Auto.NotMaterializedHint") });
  }
  const wp = actor.system?.woundPenalty ?? 0;
  if (wp) {
    const level = actor.system?.health?.status ?? "";
    const pushed = painPushed(actor);
    out.push({ id: "wounds", label: t(level ? (pushed ? "MTA20.Conditions.Auto.WoundedLevelPushed" : "MTA20.Conditions.Auto.WoundedLevel") : pushed ? "MTA20.Conditions.Auto.WoundedPushed" : "MTA20.Conditions.Auto.Wounded", { level }), kind: "dice", value: wp, page: "M20 p. 406", auto: true, wounds: true,
      off: pushed, hint: t("MTA20.Conditions.Auto.WoundedHint") });
  }
  const token = actor.getActiveTokens?.()[0]?.document ?? null;
  const has = id => actor.statuses?.has?.(id) || token?.hasStatusEffect?.(id);
  if (has("blind")) out.push({ id: "blind", label: t("MTA20.Conditions.Auto.Blind"), kind: "diff", value: 2, page: "M20 p. 416", auto: true, hint: t("MTA20.Conditions.Auto.BlindHint") });
  if (has("fear")) out.push({ id: "fear", label: t("MTA20.Conditions.Auto.Fear"), kind: "dice", value: -2, page: "M20 p. 386", auto: true });
  if (has("deaf")) out.push({ id: "deaf", label: t("MTA20.Conditions.Auto.Deaf"), kind: "diff", value: 2, page: "M20 p. 386", auto: true, hint: t("MTA20.Conditions.Auto.DeafHint"), off: true });
  if (has("prone") && attack) out.push({ id: "prone", label: t("MTA20.Conditions.Auto.Prone"), kind: "diff", value: 0, page: "M20 p. 416", auto: true });
  if (has("sedated")) out.push({ id: "sedated", label: t("MTA20.Conditions.Auto.Sedated"), kind: "dice", value: -2, auto: true, hint: t("MTA20.Conditions.Auto.SedatedHint") });
  if (has("stun")) out.push({ id: "stun", label: t("MTA20.Conditions.Auto.Stun"), kind: "dice", value: 0, page: "M20 p. 417", auto: true });
  const scene = token?.parent ?? canvas?.scene;
  if (scene) {
    const w = WEATHER[scene.weather];
    if (w) out.push({ id: "weather", label: t("MTA20.Conditions.Auto.SceneWeather", { weather: t(`MTA20.Conditions.Weather.${w[0]}`) }), kind: "diff", value: w[1], page: "M20 p. 417", auto: true, hint: t("MTA20.Conditions.Auto.SceneWeatherHint") });
    const dark = scene.environment?.darknessLevel ?? scene.darkness ?? 0;
    const sees = token?.sight?.visionMode && token.sight.visionMode !== "basic";
    if (dark >= 0.5 && !sees) out.push({ id: "dark", label: t(dark >= 0.85 ? "MTA20.Conditions.Auto.DeepDarkness" : "MTA20.Conditions.Auto.Darkness"), kind: "diff", value: dark >= 0.85 ? 2 : 1,
      page: "M20 pp. 386, 416", auto: true, hint: t("MTA20.Conditions.Auto.DarknessHint"), off: !attack });
  }
  return out;
}

const fmt = c => t(c.kind === "dice" ? (Math.abs(c.value) === 1 ? "MTA20.Conditions.Fmt.DiceOne" : "MTA20.Conditions.Fmt.DiceOther") : "MTA20.Conditions.Fmt.Diff", { n: `${c.value > 0 ? "+" : ""}${c.value}` });
const valueTip = kind => t(kind === "dice" ? "MTA20.Conditions.Row.DiceTip" : "MTA20.Conditions.Row.DiffTip");

/** One row of the box. */
function rowHtml(c, i, gm) {
  const lock = c.auto && !gm;
  return `<div class="mta-cond${c.auto ? " auto" : ""}${c.storyteller ? " st" : ""}" data-cond="${i}"${c.dex ? " data-dex" : ""}>
    <input type="checkbox" name="cond.${i}.on" ${c.off ? "" : "checked"} ${lock && !c.wounds ? `onclick="return false"` : ""}>
    <span class="mta-cond-label" ${c.hint ? `data-tooltip="${esc(c.hint)}"` : ""}>${esc(c.label)}${c.page ? ` <small>${esc(c.page)}</small>` : ""}</span>
    <input type="number" name="cond.${i}.value" value="${c.value}" ${lock ? "readonly" : ""} data-tooltip="${valueTip(c.kind)}">
    <span class="mta-cond-kind">${lock ? t(c.kind === "dice" ? "MTA20.Conditions.Row.Dice" : "MTA20.Conditions.Row.Diff")
      : `<select class="mta-cond-kindsel" data-tooltip="${t("MTA20.Conditions.Row.KindTip")}"><option value="dice" ${c.kind === "dice" ? "selected" : ""}>${t("MTA20.Conditions.Row.Dice")}</option><option value="diff" ${c.kind !== "dice" ? "selected" : ""}>${t("MTA20.Conditions.Row.Diff")}</option></select>`}</span>
    <input type="hidden" name="cond.${i}.kind" value="${c.kind}"><input type="hidden" name="cond.${i}.label" value="${esc(c.label)}">
    ${c.wounds ? `<input type="hidden" name="cond.${i}.wounds" value="1">` : ""}${c.stId ? `<input type="hidden" name="cond.${i}.st" value="${esc(c.stId)}">` : ""}
    ${lock ? "" : `<a class="mta-cond-del" data-tooltip="${t("MTA20.Common.Remove")}"><i class="fa-solid fa-xmark"></i></a>`}
  </div>`;
}

/**
 * Put the conditions box into a roll window.
 * @param {HTMLElement} el      the window
 * @param {object[]} rows       the automatic conditions
 * @param {Function} onChange   called after any change
 * @param {boolean|string} attack  an attack: "melee" or "ranged" (or true) puts the combat chart's modifiers first
 */
export function mountConditions(el, rows, onChange, { attack = false } = {}) {
  const box = el.querySelector("[data-conditions]");
  if (!box) return;
  const gm = game.user.isGM;
  let n = rows.length;
  const opt = c => `<option value="${c.id}"${c.hint ? ` title="${esc(c.hint)}"` : ""}>${esc(c.label)} (${fmt(c)})</option>`;
  const fits = c => attack === true || c.attack === "both" || c.attack === attack;
  const combat = attack ? CONDITION_CATALOGUE.filter(c => c.attack && fits(c)) : [];
  const options = (combat.length ? `<optgroup label="${t(attack === "ranged" ? "MTA20.Conditions.Box.ChartRanged" : attack === "melee" ? "MTA20.Conditions.Box.ChartClose" : "MTA20.Conditions.Box.ChartCombat")}">${combat.map(opt).join("")}</optgroup><optgroup label="${t("MTA20.Conditions.Box.Other")}">` : "")
    + CONDITION_CATALOGUE.filter(c => !c.attack).map(opt).join("") + (combat.length ? "</optgroup>" : "");
  box.innerHTML = `<div class="mta-cond-head"><b>${t("MTA20.Conditions.Box.Head")}</b> <small>${t("MTA20.Conditions.Box.HeadNote")}</small></div>
    <div class="mta-cond-list">${rows.map((c, i) => rowHtml(c, i, gm)).join("") || `<p class="mta-hint mta-cond-none">${t("MTA20.Conditions.Box.None")}</p>`}</div>
    <div class="mta-cond-add"><select data-cond-pick><option value="">${t("MTA20.Conditions.Box.AddPick")}</option>${options}<option value="custom">${t("MTA20.Conditions.Box.CustomPick")}</option></select></div>
    <div class="mta-cond-total" data-cond-total></div>`;
  const list = box.querySelector(".mta-cond-list");
  box.querySelector("[data-cond-pick]").addEventListener("change", ev => {
    const id = ev.target.value; ev.target.value = "";
    if (!id) return;
    const c = id === "custom" ? { label: t("MTA20.Conditions.Box.CustomName"), kind: "diff", value: 1 } : { ...CONDITION_CATALOGUE.find(x => x.id === id) };
    list.querySelector(".mta-cond-none")?.remove();
    list.insertAdjacentHTML("beforeend", rowHtml(c, n++, true));
    if (id === "custom") {
      // A custom line: an editable name and a dice/difficulty switch.
      const row = list.lastElementChild;
      row.querySelector(".mta-cond-label").innerHTML = `<input type="text" class="mta-cond-name" value="${esc(t("MTA20.Conditions.Box.CustomName"))}">`;
      row.querySelector(".mta-cond-name").addEventListener("input", e => { row.querySelector('[name$=".label"]').value = e.target.value; });
    }
    onChange();
  });
  list.addEventListener("change", ev => {
    const sel = ev.target.closest?.(".mta-cond-kindsel");
    if (!sel) return;
    const row = sel.closest(".mta-cond");
    row.querySelector('[name$=".kind"]').value = sel.value;
    const v = row.querySelector('[name$=".value"]');
    v.value = -(Number(v.value) || 0);
    v.dataset.tooltip = valueTip(sel.value);
    onChange();
  });
  list.addEventListener("click", ev => {
    const del = ev.target.closest(".mta-cond-del");
    if (!del) return;
    del.closest(".mta-cond").remove();
    onChange();
  });
}

/** Add up the ticked conditions from the form values. */
export function readConditions(f) {
  const out = { dice: 0, diff: 0, wounds: 0, notes: [], parts: [], stIds: [], list: [] };
  const idx = new Set(Object.keys(f).map(k => k.match(/^cond\.(\d+)\./)?.[1]).filter(Boolean));
  for (const i of idx) {
    if (!f[`cond.${i}.on`]) continue;
    if (f[`cond.${i}.st`]) out.stIds.push(String(f[`cond.${i}.st`]));
    const v = Number(f[`cond.${i}.value`]) || 0;
    if (!v) continue;
    const label = String(f[`cond.${i}.label`] ?? t("MTA20.Conditions.DefaultLabel"));
    const prefix = storytellerPrefix();
    out.list.push({ label: prefix && label.startsWith(prefix) ? label.slice(prefix.length).trimStart() : label, kind: f[`cond.${i}.kind`] === "dice" ? "dice" : "diff", value: v });
    if (f[`cond.${i}.kind`] === "dice") {
      out.dice += v;
      if (f[`cond.${i}.wounds`]) out.wounds += v;
      out.parts.push({ label, value: v });
    } else out.diff += v;
    out.notes.push(t(f[`cond.${i}.kind`] === "dice" ? (Math.abs(v) === 1 ? "MTA20.Conditions.Note.DiceOne" : "MTA20.Conditions.Note.DiceOther") : "MTA20.Conditions.Note.Diff", { label, n: `${v > 0 ? "+" : ""}${v}` }));
  }
  return out;
}

/** The total line under the box. */
export function showConditionTotal(el, c) {
  const box = el.querySelector("[data-cond-total]");
  if (!box) return;
  const sign = n => `${n > 0 ? "+" : ""}${n}`;
  box.textContent = c.dice || c.diff ? t(c.dice && c.diff ? "MTA20.Conditions.Total.Both" : c.dice ? "MTA20.Conditions.Total.Dice" : "MTA20.Conditions.Total.Diff", { dice: sign(c.dice), diff: sign(c.diff) }) : t("MTA20.Conditions.Total.None");
}
