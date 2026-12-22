/**
 * Penalties and conditions for a roll: the box in the roll and attack windows that lists what makes this roll harder (or
 * easier), each with its effect, and adds them up.
 *
 * M20 splits them two ways (p. 387, and p. 474 for weather): conditions OUTSIDE the character (wind, rain, darkness, fog,
 * rough ground) raise the DIFFICULTY by 1 to 3; conditions INSIDE the character (wounds, fear, exhaustion, cold,
 * disorientation) take DICE away. Favourable conditions work the other way.
 *
 * Some are found automatically: the health level, the token's status effects, the scene's darkness and weather. The
 * Storyteller can change an amount, untick or remove any of them, and add more from a list or a custom line. Players see
 * the same list but cannot change the automatic ones (except unticking the wound penalty where a rule says it doesn't
 * apply), and can add conditions of their own.
 */
import { storytellerConditions } from "./st-mods.mjs";
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));

/** Conditions to add by hand. kind: dice (value added to the pool) or diff (value added to the difficulty). */
export const CONDITION_CATALOGUE = [
  { id: "weather1", label: "Bad weather or terrain (rain, wind, ice, mud)", kind: "diff", value: 1, page: "M20 p. 417" },
  { id: "weather3", label: "Severe weather or terrain (storm, blizzard, burning building)", kind: "diff", value: 3, page: "M20 p. 417" },
  { id: "dim", label: "Poor light (dusk, smoke, fog)", kind: "diff", value: 1, page: "M20 pp. 387, 417" },
  { id: "dark", label: "Darkness (anything needing sight)", kind: "diff", value: 2, page: "M20 p. 416" },
  { id: "blind", label: "Blinded (anything needing sight; no dodge, block or parry)", kind: "diff", value: 2, page: "M20 p. 416" },
  { id: "opponents", label: "Fighting two opponents at close range", kind: "diff", value: 2, page: "M20 p. 417", attack: "melee" },
  { id: "opponents3", label: "Fighting three opponents at close range", kind: "diff", value: 3, page: "M20 p. 417", attack: "melee" },
  { id: "opponents4", label: "Fighting four or more opponents (the most it gets)", kind: "diff", value: 4, page: "M20 p. 417", attack: "melee",
    hint: "+1 per attacker, at most +4, on attack and defence rolls. A mage with an active Correspondence 1, Mind 1 or Time 2 sense ignores it." },
  { id: "shield", label: "Target behind a shield", kind: "diff", value: 1, page: "M20 p. 416", attack: "melee" },
  { id: "flank", label: "Attacking from the flank", kind: "diff", value: -1, page: "M20 p. 421", attack: "melee" },
  { id: "rear", label: "Attacking from behind", kind: "diff", value: -2, page: "M20 p. 421", attack: "melee" },
  { id: "tDown", label: "Target knocked down or held", kind: "diff", value: -2, page: "M20 p. 416", attack: "both" },
  { id: "tStun", label: "Target stunned", kind: "diff", value: -2, page: "M20 p. 417", attack: "both" },
  { id: "tStill", label: "Target can't move at all (the Storyteller may call it a hit)", kind: "diff", value: -2, page: "M20 p. 416", attack: "both" },
  { id: "rough1", label: "Rough conditions", kind: "diff", value: 1, page: "M20 p. 446", attack: "both" },
  { id: "rough2", label: "Very rough conditions", kind: "diff", value: 2, page: "M20 p. 446", attack: "both" },
  { id: "rough3", label: "Brutal conditions", kind: "diff", value: 3, page: "M20 p. 446", attack: "both" },
  { id: "pressure", label: "Hurried, distracted or under pressure", kind: "diff", value: 1, page: "M20 p. 387" },
  { id: "favour", label: "Favourable circumstances (good tools, time, help)", kind: "diff", value: -1, page: "M20 p. 387" },
  { id: "favour2", label: "Very favourable circumstances (ideal tools, perfect conditions)", kind: "diff", value: -2, page: "M20 p. 387" },
  { id: "umbra", label: "Unacclimated in the Umbra (attacks)", kind: "diff", value: 1, page: "M20 p. 484" },
  { id: "fear", label: "Frightened, shaken or disoriented", kind: "dice", value: -2, page: "M20 p. 387" },
  { id: "tired", label: "Exhausted, hungry or sleepless", kind: "dice", value: -1, page: "M20 pp. 387, 474" },
  { id: "cold", label: "Freezing cold or heatstroke", kind: "dice", value: -2, page: "M20 p. 474" },
  { id: "drunk", label: "Drunk, drugged or poisoned", kind: "dice", value: -2, page: "M20 p. 387" },
  { id: "reload", label: "Reloading and firing in the same turn", kind: "dice", value: -2, page: "M20 p. 419", attack: "ranged" },
  { id: "carSlow", label: "Firing from a moving vehicle, low speed", kind: "dice", value: -1, page: "M20 p. 459", attack: "ranged" },
  { id: "carMid", label: "Firing from a moving vehicle, fair speed", kind: "dice", value: -2, page: "M20 p. 459", attack: "ranged" },
  { id: "carFast", label: "Firing from a moving vehicle, high speed (worse on rough ground)", kind: "dice", value: -3, page: "M20 p. 459", attack: "ranged" },
  { id: "confident", label: "Confident, inspired or well prepared", kind: "dice", value: 1, page: "M20 p. 387" },
  { id: "focused", label: "Calm, rested and fully focused", kind: "dice", value: 2, page: "M20 p. 387" }
];

/** A token status for spirits that have taken physical form (M20 p. 417): blows only land on a materialized spirit. */
export function registerConditionStatuses() {
  if (!CONFIG.statusEffects.some(s => s.id === "materialized"))
    CONFIG.statusEffects.push({ id: "materialized", name: "Materialized (spirit)", img: "icons/svg/aura.svg" });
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
  if (wp < 1) { ui.notifications.warn(`${actor.name} has no Willpower left.`); return false; }
  const c = game.combat;
  await actor.update({ "system.willpower.value": wp - 1, "flags.mta20.pushPain": { combat: c?.id ?? "", round: c?.round ?? 0, turn: c?.turn ?? 0, at: Date.now() } });
  return true;
}

/** Weather effects (Foundry's scene weather) and their difficulty, M20 p. 417. */
const WEATHER = { rain: ["Rain", 1], rainStorm: ["Rainstorm", 2], fog: ["Fog", 1], snow: ["Snow", 1], blizzard: ["Blizzard", 3] };

/** The conditions found automatically for this actor right now. */
export function autoConditions(actor, { attack = false, dex = null, targets = [] } = {}) {
  // The Storyteller's own modifiers for this character or scene come first.
  const out = [...storytellerConditions(actor)];
  // Armour slows Dexterity rolls (M20 p. 416): ticked when a Dexterity trait is in the roll.
  const armour = actor.items?.filter(i => i.type === "armor" && i.system.equipped && i.system.penalty > 0) ?? [];
  const ap = armour.reduce((t, i) => t + i.system.penalty, 0);
  if (ap) out.push({ id: "armour", label: `Armour: ${armour.map(i => i.name).join(", ")} (Dexterity rolls)`, kind: "dice", value: -ap, page: "M20 p. 416",
    auto: true, dex: true, off: dex === false, hint: "Only for Dexterity-based rolls" });
  // The target's state (M20 pp. 416-417): easier to hit when stunned, knocked down or held.
  for (const t of targets) {
    const ta = t?.actor; if (!ta) continue;
    const st = id => ta.statuses?.has?.(id) || t.hasStatusEffect?.(id);
    const nm = t.name ?? ta.name;
    if (st("paralysis") || st("unconscious") || st("sleep")) out.push({ id: `t-helpless-${t.id}`, label: `${nm} cannot move: an automatic hit`, kind: "diff", value: -2, page: "M20 p. 416", auto: true, hint: "The Storyteller may simply rule it a hit" });
    else if (st("stun")) out.push({ id: `t-stun-${t.id}`, label: `${nm} is stunned`, kind: "diff", value: -2, page: "M20 p. 417", auto: true });
    else if (st("prone") || st("restrain")) out.push({ id: `t-down-${t.id}`, label: `${nm} is knocked down or held`, kind: "diff", value: -2, page: "M20 p. 416", auto: true });
    if (ta.type === "spirit" && !st("materialized")) out.push({ id: `t-spirit-${t.id}`, label: `${nm} is not materialized: physical blows pass through`, kind: "diff", value: 0, page: "M20 p. 417", auto: true,
      hint: "Only Spirit 2+ or Prime magick touches an un-materialized spirit. Toggle 'Materialized' on its token if it has taken form." });
  }
  const wp = actor.system?.woundPenalty ?? 0;
  if (wp) {
    const level = actor.system?.health?.status ?? "";
    const pushed = painPushed(actor);
    out.push({ id: "wounds", label: `Wounded${level ? ` (${level})` : ""}${pushed ? ": pushed through this turn" : ""}`, kind: "dice", value: wp, page: "M20 p. 406", auto: true, wounds: true,
      off: pushed, hint: "Not for soak or Arete rolls. Spend 1 Willpower to ignore it for a turn (M20 p. 330)." });
  }
  const token = actor.getActiveTokens?.()[0]?.document ?? null;
  const has = id => actor.statuses?.has?.(id) || token?.hasStatusEffect?.(id);
  if (has("blind")) out.push({ id: "blind", label: "Blinded (token status)", kind: "diff", value: 2, page: "M20 p. 416", auto: true, hint: "Anything needing sight; cannot dodge, block or parry" });
  if (has("fear")) out.push({ id: "fear", label: "Frightened (token status)", kind: "dice", value: -2, page: "M20 p. 387", auto: true });
  if (has("deaf")) out.push({ id: "deaf", label: "Deafened (token status)", kind: "diff", value: 2, page: "M20 p. 387", auto: true, hint: "Anything needing hearing", off: true });
  if (has("prone") && attack) out.push({ id: "prone", label: "Prone: must spend an action to stand (token status)", kind: "diff", value: 0, page: "M20 p. 416", auto: true });
  if (has("stun")) out.push({ id: "stun", label: "Stunned: can do little but stagger (token status)", kind: "dice", value: 0, page: "M20 p. 417", auto: true });
  const scene = token?.parent ?? canvas?.scene;
  if (scene) {
    const w = WEATHER[scene.weather];
    if (w) out.push({ id: "weather", label: `${w[0]} (scene weather)`, kind: "diff", value: w[1], page: "M20 p. 417", auto: true, hint: "Outdoors; the Storyteller decides whether it matters" });
    const dark = scene.environment?.darknessLevel ?? scene.darkness ?? 0;
    const sees = token?.sight?.visionMode && token.sight.visionMode !== "basic";
    if (dark >= 0.5 && !sees) out.push({ id: "dark", label: dark >= 0.85 ? "Deep darkness (scene)" : "Darkness (scene)", kind: "diff", value: dark >= 0.85 ? 2 : 1,
      page: "M20 pp. 387, 416", auto: true, hint: "Anything needing sight, where it is dark; untick in light", off: !attack });
  }
  return out;
}

const fmt = c => `${c.value > 0 ? "+" : ""}${c.value} ${c.kind === "dice" ? (Math.abs(c.value) === 1 ? "die" : "dice") : "difficulty"}`;

/** One row of the box. */
function rowHtml(c, i, gm) {
  const lock = c.auto && !gm;
  return `<div class="mta-cond${c.auto ? " auto" : ""}${c.storyteller ? " st" : ""}" data-cond="${i}"${c.dex ? " data-dex" : ""}>
    <input type="checkbox" name="cond.${i}.on" ${c.off ? "" : "checked"} ${lock && !c.wounds ? `onclick="return false"` : ""}>
    <span class="mta-cond-label" ${c.hint ? `data-tooltip="${esc(c.hint)}"` : ""}>${esc(c.label)}${c.page ? ` <small>${esc(c.page)}</small>` : ""}</span>
    <input type="number" name="cond.${i}.value" value="${c.value}" ${lock ? "readonly" : ""} data-tooltip="${c.kind === "dice" ? "Dice added (negative: taken away)" : "Added to the difficulty (negative: easier)"}">
    <span class="mta-cond-kind">${lock ? (c.kind === "dice" ? "dice" : "diff")
      : `<select class="mta-cond-kindsel" data-tooltip="Apply it to the dice pool or to the difficulty (target number). Switching keeps a penalty a penalty."><option value="dice" ${c.kind === "dice" ? "selected" : ""}>dice</option><option value="diff" ${c.kind !== "dice" ? "selected" : ""}>diff</option></select>`}</span>
    <input type="hidden" name="cond.${i}.kind" value="${c.kind}"><input type="hidden" name="cond.${i}.label" value="${esc(c.label)}">
    ${c.wounds ? `<input type="hidden" name="cond.${i}.wounds" value="1">` : ""}${c.stId ? `<input type="hidden" name="cond.${i}.st" value="${esc(c.stId)}">` : ""}
    ${lock ? "" : `<a class="mta-cond-del" data-tooltip="Remove"><i class="fa-solid fa-xmark"></i></a>`}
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
  const options = (combat.length ? `<optgroup label="${attack === "ranged" ? "Ranged" : attack === "melee" ? "Close" : "Combat"} combat chart (M20 pp. 416-421, 446)">${combat.map(opt).join("")}</optgroup><optgroup label="Other conditions">` : "")
    + CONDITION_CATALOGUE.filter(c => !c.attack).map(opt).join("") + (combat.length ? "</optgroup>" : "");
  box.innerHTML = `<div class="mta-cond-head"><b>Conditions, penalties and bonuses</b> <small>each can change the dice pool or the difficulty (switch it per line). M20's guide: outside conditions raise the difficulty, inside ones take dice (p. 387)</small></div>
    <div class="mta-cond-list">${rows.map((c, i) => rowHtml(c, i, gm)).join("") || `<p class="mta-hint mta-cond-none">None found. Add any that apply.</p>`}</div>
    <div class="mta-cond-add"><select data-cond-pick><option value="">Add a condition, penalty or bonus…</option>${options}<option value="custom">Custom…</option></select></div>
    <div class="mta-cond-total" data-cond-total></div>`;
  const list = box.querySelector(".mta-cond-list");
  box.querySelector("[data-cond-pick]").addEventListener("change", ev => {
    const id = ev.target.value; ev.target.value = "";
    if (!id) return;
    const c = id === "custom" ? { label: "Custom condition", kind: "diff", value: 1 } : { ...CONDITION_CATALOGUE.find(x => x.id === id) };
    list.querySelector(".mta-cond-none")?.remove();
    list.insertAdjacentHTML("beforeend", rowHtml(c, n++, true));
    if (id === "custom") {
      // A custom line: an editable name and a dice/difficulty switch.
      const row = list.lastElementChild;
      row.querySelector(".mta-cond-label").innerHTML = `<input type="text" class="mta-cond-name" value="Custom condition">`;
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
    v.dataset.tooltip = sel.value === "dice" ? "Dice added (negative: taken away)" : "Added to the difficulty (negative: easier)";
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
    const label = String(f[`cond.${i}.label`] ?? "condition");
    out.list.push({ label: label.replace(/^Storyteller:\s*/, ""), kind: f[`cond.${i}.kind`] === "dice" ? "dice" : "diff", value: v });
    if (f[`cond.${i}.kind`] === "dice") {
      out.dice += v;
      if (f[`cond.${i}.wounds`]) out.wounds += v;
      out.parts.push({ label, value: v });
    } else out.diff += v;
    out.notes.push(`${label} ${v > 0 ? "+" : ""}${v}${f[`cond.${i}.kind`] === "dice" ? (Math.abs(v) === 1 ? " die" : " dice") : " diff"}`);
  }
  return out;
}

/** The total line under the box. */
export function showConditionTotal(el, c) {
  const t = el.querySelector("[data-cond-total]");
  if (!t) return;
  t.textContent = c.dice || c.diff ? `Total: ${c.dice ? `${c.dice > 0 ? "+" : ""}${c.dice} dice` : ""}${c.dice && c.diff ? ", " : ""}${c.diff ? `${c.diff > 0 ? "+" : ""}${c.diff} difficulty` : ""}` : "No change to the roll.";
}
