/**
 * Vehicles (M20 pp. 458-462): driving and stunts, ramming, damage to the vehicle and the people inside, and the
 * exploding gas tank. The book treats vehicles mostly as story elements, so these are light helpers around the
 * usual rolls: a Drive roll capped by Maneuverability, the crash damage worked out from speed and Durability.
 */
import { MTA } from "../config.mjs";
import { rollTrait, rollDamage, appendToMessage } from "./rolls.mjs";
import { messageOptions } from "./pool.mjs";
import { ruleOn } from "../rules/optional-rules.mjs";
import { t } from "../i18n.mjs";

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
  if (want === "drive") return { key: "ability.drive", label: MTA.abilityLabels.drive, value: actor.system.abilities?.drive?.value ?? 0 };
  // Book of Secrets Secondary Abilities: Pilot (jetpacks are a Pilot specialty unless there's a Jetpack Ability), Helmsman for boats.
  const re = { pilot: /pilot/i, jetpack: /jetpack|pilot/i, helmsman: /helmsman/i }[want] ?? new RegExp(want, "i");
  const item = actor.items.filter(i => i.type === "ability" && re.test(i.name)).sort((a, b) => (/jetpack/i.test(b.name) ? 1 : 0) - (/jetpack/i.test(a.name) ? 1 : 0))[0];
  if (item) return { key: `item.${item.id}`, label: item.name, value: item.system.value ?? 0 };
  const label = { pilot: "Pilot", jetpack: "PilotOrJetpack", helmsman: "Helmsman" }[want];
  return { key: "ability.drive", label: MTA.abilityLabels.drive, value: actor.system.abilities?.drive?.value ?? 0,
    missing: t("MTA20.Vehicle.MissingSkill", { name: actor.name, skill: label ? t(`MTA20.Vehicle.Skill.${label}`) : want }) };
}

/** Drive or stunt: Dexterity + Drive (or Pilot), the pool capped by Maneuverability, +1 difficulty per 10 mph over the safe speed. */
export async function driveVehicle(actor, item, { queue = false, difficulty = 6, chase = "", hint = "", direct = false } = {}) {
  const v = item.system;
  if (v.wrecked) return ui.notifications.warn(t("MTA20.Vehicle.Wrecked", { name: item.name }));
  const sk = skillKey(actor, v);
  const safe = speedValue(v.safe, actor), speed = v.speed ?? 0;
  const over = safe !== null && speed > safe ? Math.floor((speed - safe) / 10) : 0;
  const extraConds = over ? [{ id: "overSpeed", label: t("MTA20.Vehicle.OverSpeed", { speed, over: speed - safe }), kind: "diff", value: over, page: "M20 p. 458", auto: true }] : [];
  const notes = [];
  if (sk.missing) notes.push(sk.missing);
  const min = MTA.vehicleClasses[v.cls]?.minSkill ?? 0;
  if (ruleOn("minimum-driving-skill") && sk.value < min)
    notes.push(t("MTA20.Vehicle.MinSkill", { n: min, name: actor.name }));
  return rollTrait(actor, {
    first: "attribute.dexterity", second: sk.key, difficulty, title: t("MTA20.Vehicle.DrivingTitle", { name: item.name }), queue, direct, chase: chase || undefined,
    maxPool: v.maneuver, extraConds,
    hint: [hint, t("MTA20.Vehicle.DriveHint", { n: v.maneuver }), ...notes].filter(Boolean).join(" ")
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
    window: { title: t("MTA20.Vehicle.Ram.Title", { name: item.name }), icon: "fa-solid fa-car-burst" }, classes: ["mta20", "mta-dialog"],
    content: `<form class="mta-roll-form">
      <p class="mta-hint">${MTA.vehicleClasses[v.cls]?.mass ? t("MTA20.Vehicle.Ram.HintMass", { n: v.durability, mass: MTA.vehicleClasses[v.cls].mass }) : t("MTA20.Vehicle.Ram.Hint", { n: v.durability })}</p>
      <div class="mta-form-row"><label>${t("MTA20.Vehicle.Ram.Speed")} <input type="number" name="mph" value="${v.speed || 30}" min="0" max="2000"/></label>
      <label class="mta-check"><input type="checkbox" name="strapped" checked/><span>${t("MTA20.Vehicle.Ram.Strapped")}</span></label></div></form>`,
    ok: { label: "MTA20.Vehicle.Ram.Button", icon: "fa-solid fa-car-burst", callback: (e, b) => new foundry.applications.ux.FormDataExtended(b.form).object },
    rejectClose: false
  });
  if (!f) return null;
  const mph = Math.max(0, Number(f.mph) || 0);
  const pool = MTA.ramDice({ durability: v.durability, cls: v.cls }, mph);
  const targets = [...game.user.targets].map(t => t.document.uuid);
  const r = await rollDamage({ actor, pool, type: "bashing", label: t("MTA20.Vehicle.Ram.Label", { name: item.name, mph }), targets,
    breakdown: MTA.vehicleClasses[v.cls]?.mass ? t("MTA20.Vehicle.Ram.BreakdownMass", { n: v.durability, speed: Math.floor(mph / 10), mass: MTA.vehicleClasses[v.cls].mass, pool })
      : t("MTA20.Vehicle.Ram.Breakdown", { n: v.durability, speed: Math.floor(mph / 10), pool }) });
  if (!r) return null;
  const shield = cover(v);
  const raw = Math.max(0, r.successes - shield);
  const inside = f.strapped ? Math.floor(raw / 2) : raw;
  const sum = t(`MTA20.Vehicle.Ram.${v.exposed ? "Exposed" : "Covered"}${f.strapped ? "Strapped" : ""}`, { n: r.successes, cover: shield });
  await appendToMessage(r.message, `<ul class="mta-card-lines"><li class="mta-note">${t("MTA20.Vehicle.Ram.Inside", { name: esc(item.name), sum, n: inside })}</li></ul>`,
    inside > 0 ? [{ action: "apply", label: t("MTA20.Vehicle.Ram.InsideButton", { n: inside }), icon: "fa-solid fa-shield-halved", tooltip: t("MTA20.Vehicle.Ram.InsideTooltip"),
      data: { amount: inside, type: "bashing", targets: "", soak: 1, source: t("MTA20.Vehicle.Ram.Source", { name: item.name }) } }] : []);
  return r;
}

/** Damage to the vehicle itself (M20 p. 458): what doesn't beat its Durability bounces off; the rest comes off its Structure. */
export async function hitVehicle(item, levels = null) {
  const v = item.system;
  if (levels === null) {
    const f = await DialogV2.prompt({
      window: { title: t("MTA20.Vehicle.Hit.Title", { name: item.name }), icon: "fa-solid fa-wrench" }, classes: ["mta20", "mta-dialog"],
      content: `<form class="mta-roll-form"><p class="mta-hint">${v.sides ? t("MTA20.Vehicle.Hit.HintSides", { n: v.durability, sides: v.sides, value: v.structure.value, max: v.structure.max }) : t("MTA20.Vehicle.Hit.Hint", { n: v.durability, value: v.structure.value, max: v.structure.max })}</p>
        <div class="mta-form-row"><label>${t("MTA20.Vehicle.Hit.Damage")} <input type="number" name="levels" value="1" min="0" max="100"/></label>${v.sides ? `<label class="mta-check"><input type="checkbox" name="side"/><span>${t("MTA20.Vehicle.Hit.Side", { n: v.sides })}</span></label>` : ""}</div></form>`,
      ok: { label: "MTA20.Common.Apply", icon: "fa-solid fa-wrench", callback: (e, b) => new foundry.applications.ux.FormDataExtended(b.form).object },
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
  const text = through ? `${t("MTA20.Vehicle.Hit.Through", { n, dur, through, left, max: v.structure.max })}${left <= 0 ? ` ${t("MTA20.Vehicle.Hit.Wrecked")}` : ""}` : t("MTA20.Vehicle.Hit.Bounces", { n, dur });
  return ChatMessage.implementation.create({ speaker: ChatMessage.implementation.getSpeaker({ actor: item.actor }),
    content: `<div class="mta-card"><header class="mta-card-head"><img src="${item.img}" alt=""/><div><h3>${esc(item.name)}</h3><div class="mta-card-sub">${t("MTA20.Vehicle.Hit.Sub")}</div></div></header><p>${text}</p></div>` }, messageOptions());
}

/** The gas tank goes up (M20 p. 459): about 12 dice of aggravated fire to everyone close. */
export async function explodeVehicle(actor, item) {
  const targets = [...game.user.targets].map(t => t.document.uuid);
  await item.update({ "system.structure.value": 0 });
  return rollDamage({ actor, pool: 12, type: "aggravated", label: t("MTA20.Vehicle.Explode.Label", { name: item.name }), targets,
    breakdown: t("MTA20.Vehicle.Explode.Breakdown") });
}

/** Fill a vehicle's traits from a row of the M20 charts. */
export function fromChart(name) {
  const row = MTA.vehicleChart.find(r => r.name === name);
  if (!row) return null;
  return { cls: row.cls, skill: row.skill, safe: row.safe, max: row.max, maneuver: row.maneuver, crew: row.crew, passengers: row.passengers,
    durability: row.durability, sides: row.sides, structure: { value: row.structure, max: row.structure }, exposed: row.exposed, weapons: row.weapons };
}
