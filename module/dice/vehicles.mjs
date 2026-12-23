/**
 * Vehicles (M20 pp. 457-462): driving and stunts, ramming, damage to the vehicle and the people inside, and the
 * exploding gas tank. The book treats vehicles mostly as story elements, so these are light helpers around the
 * usual rolls: a Drive roll capped by Maneuverability, the crash damage worked out from speed and Durability.
 */
import { MTA } from "../config.mjs";
import { rollTrait, rollDamage, appendToMessage } from "./rolls.mjs";
import { messageOptions } from "./pool.mjs";
import { ruleOn } from "../rules/optional-rules.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const { DialogV2 } = foundry.applications.api;

/** A speed in mph: a number, or a multiple of the rider's Strength ("3x"); null when it isn't one ("wind", "Mach 2"). */
export function speedValue(text, actor = null) {
  const t = String(text ?? "").trim();
  const x = t.match(/^(\d+(?:\.\d+)?)\s*x/i);
  if (x) return Math.round(Number(x[1]) * (actor?.system?.attributes?.strength?.value ?? 2));
  return /^\d+$/.test(t) ? Number(t) : null;
}

/** The trait key the vehicle is driven with: Drive, or a Pilot / Jetpack Ability the character has as an item. */
function skillKey(actor, v) {
  const want = v.skill || "drive";
  if (want === "drive") return { key: "ability.drive", label: "Drive", value: actor.system.abilities?.drive?.value ?? 0 };
  // Book of Secrets Secondary Abilities: Pilot (jetpacks are a Pilot specialty unless there's a Jetpack Ability), Helmsman for boats.
  const re = { pilot: /pilot/i, jetpack: /jetpack|pilot/i, helmsman: /helmsman/i }[want] ?? new RegExp(want, "i");
  const item = actor.items.filter(i => i.type === "ability" && re.test(i.name)).sort((a, b) => (/jetpack/i.test(b.name) ? 1 : 0) - (/jetpack/i.test(a.name) ? 1 : 0))[0];
  if (item) return { key: `item.${item.id}`, label: item.name, value: item.system.value ?? 0 };
  const label = { pilot: "Pilot", jetpack: "Pilot (or Jetpack)", helmsman: "Helmsman" }[want] ?? want;
  return { key: "ability.drive", label: "Drive", value: actor.system.abilities?.drive?.value ?? 0,
    missing: `${actor.name} has no ${label} Ability (a Book of Secrets Secondary Ability: add it with + Secondary Skill or Knowledge): rolling Drive instead.` };
}

/** Drive or stunt: Dexterity + Drive (or Pilot), the pool capped by Maneuverability, +1 difficulty per 10 mph over the safe speed. */
export async function driveVehicle(actor, item, { queue = false, difficulty = 6, chase = "", hint = "", direct = false } = {}) {
  const v = item.system;
  if (v.wrecked) return ui.notifications.warn(`${item.name} is wrecked: its Structure is gone (M20 p. 458).`);
  const sk = skillKey(actor, v);
  const safe = speedValue(v.safe, actor), speed = v.speed ?? 0;
  const over = safe !== null && speed > safe ? Math.floor((speed - safe) / 10) : 0;
  const extraConds = over ? [{ id: "overSpeed", label: `${speed} mph, ${speed - safe} over the safe speed`, kind: "diff", value: over, page: "M20 p. 458", auto: true }] : [];
  const notes = [];
  if (sk.missing) notes.push(sk.missing);
  const min = MTA.vehicleClasses[v.cls]?.minSkill ?? 0;
  if (ruleOn("minimum-driving-skill") && sk.value < min)
    notes.push(`Minimum Driving Skill (optional rule): this needs ${min} dots; below that ${actor.name} can only creep along in calm conditions (M20 p. 459).`);
  return rollTrait(actor, {
    first: "attribute.dexterity", second: sk.key, difficulty, title: `${item.name}: driving`, queue, direct, chase: chase || undefined,
    maxPool: v.maneuver, extraConds,
    hint: [hint, `Maneuverability ${v.maneuver}: at most ${v.maneuver} dice for driving it. Stunts start at difficulty 4 and go up with the craziness and the conditions (M20 p. 459). Don't botch.`, ...notes].filter(Boolean).join(" ")
  });
}

/** Who's inside and how hard the vehicle shields them: Durability (+ a truck's extra) unless it's a cycle, jetpack or the like. */
export function cover(v) {
  const c = MTA.vehicleClasses[v.cls] ?? MTA.vehicleClasses.other;
  return v.exposed ? 0 : (v.durability ?? 0) + (c.shield ?? 0);
}

/** Ram something (M20 p. 459): Durability + 1 die per 10 mph + the class's mass, bashing; those inside take it less the cover. */
export async function ramWith(actor, item) {
  const v = item.system;
  const f = await DialogV2.prompt({
    window: { title: `${item.name}: ram or crash`, icon: "fa-solid fa-car-burst" }, classes: ["mta20", "mta-dialog"],
    content: `<form class="mta-roll-form">
      <p class="mta-hint">Damage to whatever it hits: Durability ${v.durability} + 1 die per 10 mph${MTA.vehicleClasses[v.cls]?.mass ? ` + ${MTA.vehicleClasses[v.cls].mass} for its mass` : ""}, bashing (M20 p. 459). Target the tokens it hits first.</p>
      <div class="mta-form-row"><label>Speed (mph) <input type="number" name="mph" value="${v.speed || 30}" min="0" max="2000"/></label>
      <label class="mta-check"><input type="checkbox" name="strapped" checked/><span>People inside are strapped in (half damage)</span></label></div></form>`,
    ok: { label: "Roll the crash", icon: "fa-solid fa-car-burst", callback: (e, b) => new foundry.applications.ux.FormDataExtended(b.form).object },
    rejectClose: false
  });
  if (!f) return null;
  const mph = Math.max(0, Number(f.mph) || 0);
  const pool = MTA.ramDice({ durability: v.durability, cls: v.cls }, mph);
  const targets = [...game.user.targets].map(t => t.document.uuid);
  const r = await rollDamage({ actor, pool, type: "bashing", label: `${item.name} ramming at ${mph} mph`, targets,
    breakdown: `Durability ${v.durability} + ${Math.floor(mph / 10)} for speed${MTA.vehicleClasses[v.cls]?.mass ? ` + ${MTA.vehicleClasses[v.cls].mass} mass` : ""} = ${pool}` });
  if (!r) return null;
  const shield = cover(v);
  const raw = Math.max(0, r.successes - shield);
  const inside = f.strapped ? Math.floor(raw / 2) : raw;
  await appendToMessage(r.message, `<ul class="mta-card-lines"><li class="mta-note"><b>Those inside ${esc(item.name)}:</b> ${v.exposed ? `the rider isn't protected: ${r.successes}` : `${r.successes} − ${shield} cover`}${f.strapped ? ", halved for seat belts" : ""} = <b>${inside}</b> bashing to soak. Cinematic option: the important characters walk away, the extras don't (M20 p. 459).</li></ul>`,
    inside > 0 ? [{ action: "apply", label: `Those inside: Soak & Apply ${inside}`, icon: "fa-solid fa-shield-halved", tooltip: "Select or target the people inside first",
      data: { amount: inside, type: "bashing", targets: "", soak: 1, source: `${item.name}'s crash` } }] : []);
  return r;
}

/** Damage to the vehicle itself (M20 p. 458): what doesn't beat its Durability bounces off; the rest comes off its Structure. */
export async function hitVehicle(item, levels = null) {
  const v = item.system;
  if (levels === null) {
    const f = await DialogV2.prompt({
      window: { title: `${item.name}: damage`, icon: "fa-solid fa-wrench" }, classes: ["mta20", "mta-dialog"],
      content: `<form class="mta-roll-form"><p class="mta-hint">Health levels of damage from the hit. Up to its Durability (${v.durability}${v.sides ? `, sides ${v.sides}` : ""}) bounces off; the rest comes off its Structure (${v.structure.value}/${v.structure.max}).</p>
        <div class="mta-form-row"><label>Damage <input type="number" name="levels" value="1" min="0" max="100"/></label>${v.sides ? `<label class="mta-check"><input type="checkbox" name="side"/><span>Hit in the side (Durability ${v.sides})</span></label>` : ""}</div></form>`,
      ok: { label: "Apply", icon: "fa-solid fa-wrench", callback: (e, b) => new foundry.applications.ux.FormDataExtended(b.form).object },
      rejectClose: false
    });
    if (!f) return null;
    levels = Math.max(0, Number(f.levels) || 0);
    if (f.side) levels = { n: levels, side: true };
  }
  const side = typeof levels === "object" && levels?.side;
  const n = typeof levels === "object" ? levels.n : levels;
  const dur = side && v.sides ? v.sides : v.durability;
  const through = Math.max(0, n - dur);
  const left = Math.max(0, v.structure.value - through);
  await item.update({ "system.structure.value": left });
  const text = through ? `${n} levels: ${dur} stopped by its body, <b>${through}</b> off its Structure, ${left}/${v.structure.max} left.${left <= 0 ? " <b>It's wrecked.</b>" : ""}` : `${n} levels: all of it bounces off (Durability ${dur}).`;
  return ChatMessage.implementation.create({ speaker: ChatMessage.implementation.getSpeaker({ actor: item.actor }),
    content: `<div class="mta-card"><header class="mta-card-head"><img src="${item.img}" alt=""/><div><h3>${esc(item.name)}</h3><div class="mta-card-sub">Damage to the vehicle (M20 p. 458)</div></div></header><p>${text}</p></div>` }, messageOptions());
}

/** The gas tank goes up (M20 p. 459): about 12 dice of aggravated fire to everyone close. */
export async function explodeVehicle(actor, item) {
  const targets = [...game.user.targets].map(t => t.document.uuid);
  await item.update({ "system.structure.value": 0 });
  return rollDamage({ actor, pool: 12, type: "aggravated", label: `${item.name} explodes`, targets,
    breakdown: "An exploding car: about 12 dice of flaming aggravated damage; bigger vehicles more (M20 p. 459)" });
}

/** Fill a vehicle's traits from a row of the M20 charts. */
export function fromChart(name) {
  const row = MTA.vehicleChart.find(r => r.name === name);
  if (!row) return null;
  return { cls: row.cls, skill: row.skill, safe: row.safe, max: row.max, maneuver: row.maneuver, crew: row.crew, passengers: row.passengers,
    durability: row.durability, sides: row.sides, structure: { value: row.structure, max: row.structure }, exposed: row.exposed, weapons: row.weapons };
}
