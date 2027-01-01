/**
 * Magick: Cast Magick (difficulty, Paradox, the charts, rituals, dividing successes, magick and violence), improvised
 * Effects remembered per mage, Wonders, pushing back the Quiet, and the Paradox backlash.
 */
import { MTA } from "../config.mjs";
import { isVictorian, sceneTerritory, TERRITORIES, victorianResonance } from "../era.mjs";
import { aiReady } from "../ai/providers.mjs";
import { rollPool, messageOptions, overTenExtra } from "./pool.mjs";
import * as Turn from "./turn.mjs";
import { itemBonuses } from "./bonuses.mjs";
import { rangeContext } from "../zones/overlay.mjs";
import { FDE, num, setting, formDialog, queued, inFight, boostOf, setBoost, clearBoost, appendToMessage, adjustRoll } from "./helpers.mjs";
import { doRating } from "../rules/do.mjs";
import { readConditions, mountConditions, magickConditions } from "./conditions.mjs";
import { storytellerConditions, useUpStorytellerMods } from "./st-mods.mjs";
import { rollTrait } from "./traits.mjs";
import { rollAttack, defenceButtons, soakAndApply } from "./combat.mjs";
import { t } from "../i18n.mjs";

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
      ? t("MTA20.Cast.Zone.Distant", { target: zone.target })
      : t(b === "far" ? "MTA20.Cast.Zone.BandFar" : "MTA20.Cast.Zone.Band", { target: zone.target, band: zone.band.label }) });
  }
  if (isVictorian()) {
    const ter = TERRITORIES[sceneTerritory()];
    notes.push(ter?.hint ? { warn: sceneTerritory() === "flux", text: t("MTA20.Cast.Zone.Territory", { label: ter.label, hint: ter.hint }) }
      : { text: t("MTA20.Cast.Zone.NoTerritory") });
  } else if (zone?.sleepers) notes.push({ warn: true, text: t("MTA20.Cast.Zone.Sleepers", { who: zone.witnesses || zone.zone }) });
  return notes;
}

/**
 * Compute the casting difficulty using the M20 rules (pp. 501-503). Deliberately left out, as hints for the Storyteller:
 * the optional Thresholds rule (M20 p. 387: difficulties over 9 held at 9 for extra successes; listed "by hand" in the
 * Optional rules window) and the Victorian Heartland's +5 for overt workings in daylight (shown with the Territory in
 * the Cast window). Neither changes this number; over 10 is handled by the core rule (dice/pool.mjs, overTenExtra).
 */
export function magickDifficulty({ highest, style, mods = 0, quintessence = 0, boost = 0 }) {
  const baseAdd = MTA.castingStyles[style]?.base ?? 3;
  const base = highest + baseAdd;
  const capped = Math.max(-3, Math.min(3, mods));
  // Quintessence lowers the difficulty, but the final result can sit no more than 3 below the base,
  // and no Earthly Effect falls below difficulty 3.
  let diff = base + capped - quintessence;
  diff = Math.max(diff, base - 3, 3);
  // Violence enhances magick (M20 p. 414): up to -3 more from a focusing act of violence, never below 3. The p. 445 chart
  // gives it its own -3 maximum, so it stacks with Quintessence's -3 rather than sharing one cap.
  diff = Math.max(3, diff - Math.max(0, Math.min(3, boost)));
  const usefulQ = Math.max(0, base + capped - Math.max(base - 3, 3));
  return { base, capped, diff, usefulQ };
}

/** Quintessence a casting can spend: what was asked, no more than the Avatar rating allows in a turn, nor than the mage holds (M20 p. 332). */
export function usableQuintessence(asked, avatar, held) { return Math.max(0, Math.min(num(asked), num(avatar), num(held))); }

/**
 * Low permanent Willpower (M20 p. 329): below Arete, it limits the Sphere ratings a casting can use as well as its dice.
 * The limit (the permanent Willpower), or null when Willpower doesn't limit this mage.
 */
export function willpowerSphereLimit(sys) { return sys && sys.effectiveArete < sys.arete ? Math.max(0, sys.effectiveArete) : null; }
/** Sphere levels as cast under that limit: { lv, cut: [{ index, from, to }] } (no limit: unchanged). */
export function limitSpheres(asked, limit) {
  if (limit == null) return { lv: [...asked], cut: [] };
  const cut = [];
  const lv = asked.map((v, index) => { if (v > limit) { cut.push({ index, from: v, to: limit }); return limit; } return v; });
  return { lv, cut };
}

/** The most rolls a ritual can take: permanent Willpower + Arete (M20 p. 540). */
export function ritualMaxRolls(s) { return (s?.willpower?.max ?? 0) + (s?.arete ?? 0); }

/**
 * The optional Victorian rule "Resonance instead of the Straits" (M20 Victorian Age pp. 133-134): a successful Uncanny or
 * Catastrophic casting gives the caster 1 dot of Resonance (the rule says a dot, for either style) in place of its Straits.
 * Elegant castings, failures and botches give none (they keep their Straits, see paradoxGained).
 */
export function victorianResonanceDots(style, outcome) {
  return victorianResonance() && outcome === "success" && (style === "vulgar" || style === "witnessed") ? 1 : 0;
}

/** Paradox gained from one casting (M20 pp. 546-547; Revised option p. 550). */
export function paradoxGained({ style, highest, outcome }) {
  if (isVictorian()) {
    // M20 Victorian Age pp. 130-131: Elegant 0 (botch 1); Uncanny 1 (botch 1 + highest); Catastrophic 2 (botch 2 + 2 x highest).
    if (outcome === "botch") return style === "coincidental" ? 1 : style === "vulgar" ? 1 + highest : 2 + 2 * highest;
    if (style === "coincidental") return 0;
    // A failed Uncanny or Catastrophic casting (not a botch): the book gives no number, and Paradox rules apply to the
    // Straits unless noted (p. 133), so it gains 1 point, as a failed vulgar Effect gains 1 Paradox in M20 (p. 501).
    // The Resonance option (pp. 133-134) covers successes only, so a failure still takes its point.
    if (outcome !== "success") return 1;
    if (victorianResonance()) return 0;
    return style === "vulgar" ? 1 : 2;
  }
  const revised = setting("paradoxRule") === "revised";
  if (outcome === "botch") {
    if (style === "coincidental") return highest;
    if (style === "vulgar") return 1 + highest;
    return 2 + 2 * highest;
  }
  if (style === "coincidental") return 0;
  // The Revised option (p. 550) speaks only of successful vulgar Effects; a failed one keeps the main rule's 1 point.
  if (revised && outcome === "success") return style === "witnessed" ? highest + 1 : highest;
  return 1;
}

/**
 * Going back in time stacks Paradox (M20 p. 522). Rewinding by turns: one layer a turn. Travelling back by the Time
 * Sphere Timelines chart: two layers for each interval on it, so back 50 years (the chart's fourth row) is ×8.
 * back: { kind: "span", interval: 1-7 (the chart's rows) } or { kind: "turns", turns }. Returns { times, why }.
 */
export function backInTimeParadox(back) {
  if (!back) return { times: 1, why: "" };
  if (back.kind === "turns") {
    const turns = Math.max(1, Math.floor(num(back.turns, 1)));
    return { times: turns, why: turns > 1 ? t("MTA20.Cast.BackTime.Turns", { n: turns }) : "" };
  }
  const i = Math.max(1, Math.min(MTA.timeSpans.length, Math.floor(num(back.interval, 1))));
  return { times: 2 * i, why: t(i > 1 ? "MTA20.Cast.BackTime.SpanOther" : "MTA20.Cast.BackTime.SpanOne", { times: 2 * i, span: MTA.timeSpans[i - 1].label, n: i }) };
}

/* -------------------------------------------- */
/*  Optional rule: dividing successes (M20 p. 538) */
/* -------------------------------------------- */
// The chart's duration steps (M20 p. 504), each costing one success: scene, day, story, six months, then the
// Storyteller's option at five and permanent (at the Storyteller's option) at six.
export const DIV_MAX_STEP = 6;
/** The duration steps as the planner lists them ("One scene (+1)"…), in the current language. */
const divDurations = () => Array.from({ length: DIV_MAX_STEP + 1 }, (_, i) => t(`MTA20.Cast.Divide.Option.${i}`));
/** The span a time-release repeats over, for a duration step 1-6. */
const divInterval = step => step ? t(`MTA20.Cast.Divide.Interval.${step}`) : "";
/** A duration step's name, as the card says it. */
export const divDurationName = step => t(`MTA20.Cast.Divide.Name.${Math.max(0, Math.min(DIV_MAX_STEP, step))}`);
/** What a split costs: 1 per extra target, 1 per 2 health levels, 1 per duration step. */
export function divideCost({ targets = 0, damage = 0, duration = 0 }) { return Math.max(0, targets) + Math.ceil(Math.max(0, damage) / 2) + Math.max(0, Math.min(DIV_MAX_STEP, duration)); }
/** The planner's values from the Cast Magick form; the base comes from the Successes needed box. */
function divPlan(f, base = 1) {
  const p = { base: Math.max(1, base), targets: Math.max(0, num(f["div.targets"])), damage: Math.max(0, num(f["div.damage"])),
    type: f["div.type"] || "lethal", duration: Math.max(0, Math.min(DIV_MAX_STEP, num(f["div.duration"]))) };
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
    if (row) { n = Math.max(n, k); why.push(tp ? t("MTA20.Cast.Need.Teleport", { label: row.label, n: k }) : t("MTA20.Cast.Need.Reach", { range: row.range, n: k })); }
  }
  const time = num(f["need.time"]);
  if (has("time") && time) { const row = MTA.timeSpans.find(x => x.n === time); n = Math.max(n, time); why.push(`${row?.label ?? t("MTA20.Cast.Need.ThroughTime")} ${time}`); }
  if (f.gauntlet) { const g = MTA.gauntletNeed(num(f.gauntletRating, 6)); n = Math.max(n, g); why.push(t("MTA20.Cast.Need.Gauntlet", { rating: num(f.gauntletRating, 6), n: g })); }
  return { n, why: why.join(" · ") };
}
/** What a successful roll's successes reach on the charts, for the card. */
function chartReach(successes, lv, { divide = false } = {}) {
  const has = k => (lv[MTA.spheres.indexOf(k)] ?? 0) > 0;
  const out = [];
  // Forces adds one automatic success to damage (M20 p. 504), not to duration.
  const dd = MTA.damageOrDuration(successes), dmg = MTA.damageOrDuration(successes + (has("forces") ? 1 : 0))?.damage ?? 0;
  if (dd && !divide) out.push(t("MTA20.Cast.Chart.DamageOrDuration", { damage: dmg ? t(has("forces") ? "MTA20.Cast.Chart.HealthLevelsForces" : "MTA20.Cast.Chart.HealthLevels", { n: dmg }) : t("MTA20.Cast.Chart.NoDamage"), duration: dd.duration }));
  if (has("correspondence")) { const r = MTA.correspondenceRanges[Math.min(6, successes) - 1]; if (r) out.push(t("MTA20.Cast.Chart.Correspondence", { range: r.range, link: r.link })); }
  if (has("time")) { const span = [...MTA.timeSpans].reverse().find(x => successes >= x.n); if (span) out.push(t("MTA20.Cast.Chart.Time", { label: span.label })); }
  return out;
}
/** A damage type in words ("lethal"), for the card. */
const damageType = type => { const k = `MTA20.Cast.DamageType.${type}`; const s = t(k); return s === k ? type : s; };
/** A split in words, for the card. */
function divideText({ targets = 0, damage = 0, type = "lethal", duration = 0 }) {
  const bits = [];
  if (targets) bits.push(t("MTA20.Cast.Divide.Targets", { n: targets + 1 }));
  if (damage) bits.push(duration ? t("MTA20.Cast.Divide.DamageRepeating", { n: damage, type: damageType(type), interval: divInterval(duration) })
    : t("MTA20.Cast.Divide.Damage", { n: damage, type: damageType(type) }));
  if (duration && !damage) bits.push(duration >= 6 ? t("MTA20.Cast.Divide.Permanent") : duration === 5 ? t("MTA20.Cast.Divide.StorytellerDecides")
    : t("MTA20.Cast.Divide.Lasts", { duration: divDurationName(duration).toLowerCase() }));
  return bits.join(" · ") || t("MTA20.Cast.Divide.Nothing");
}
/** The card's buttons for a split: apply its damage, and spend any spare successes. */
function divideButtons({ actor, plan, spare, title, targets }) {
  const out = [];
  if (plan.damage > 0) out.push({ action: "apply", label: t("MTA20.Cast.Divide.ApplyButton", { n: plan.damage, type: damageType(plan.type) }), icon: "fa-solid fa-heart-crack",
    tooltip: t("MTA20.Cast.Divide.ApplyTip"), data: { amount: plan.damage, type: plan.type, soak: "1", source: title, targets: targets.join(",") } });
  if (spare > 0) out.push({ action: "divide", label: t(spare > 1 ? "MTA20.Cast.Divide.SpareButtonOther" : "MTA20.Cast.Divide.SpareButtonOne", { n: spare }), icon: "fa-solid fa-code-branch",
    tooltip: t("MTA20.Cast.Divide.SpareTip"),
    data: { actor: actor.uuid, spare, plan: JSON.stringify(plan), title, targets: targets.join(",") } });
  return out;
}
/** Damage from a casting's successes (M20 pp. 502-504, 543): amount from the Base Damage chart, the type the player's call. */
export async function magickDamage(b, message = null) {
  const s = num(b.successes) + (b.forces === "1" ? 1 : 0);
  const amount = s <= 1 ? 0 : s === 2 ? 2 : s === 3 ? 6 : s === 4 ? 8 : s === 5 ? 10 : s * 2;
  const def = b.mindOnly === "1" ? "psychic" : "lethal";
  const opts = Object.fromEntries(["psychic", "bashing", "lethal", "aggravated"].map(k => [k, t(`MTA20.Cast.DamageTypeLabel.${k}`)]));
  const hits = num(b.successes), many = hits > 1, forces = b.forces === "1";
  const lead = t(forces ? (many ? "MTA20.Cast.Damage.SuccessesForcesOther" : "MTA20.Cast.Damage.SuccessesForcesOne") : (many ? "MTA20.Cast.Damage.SuccessesOther" : "MTA20.Cast.Damage.SuccessesOne"), { n: hits, amount });
  const content = `<form class="mta-roll-form"><p class="mta-hint">${lead}
    ${t("MTA20.Cast.Damage.Aggravated")}</p>
    <div class="mta-form-row"><label>${t("MTA20.Cast.Damage.Amount")} <input type="number" name="amount" value="${amount}" min="0" max="40"></label>
    <label>${t("MTA20.Cast.Damage.Type")} <select name="type">${Object.entries(opts).map(([k, v]) => `<option value="${k}" ${k === def ? "selected" : ""}>${v}</option>`).join("")}</select></label>
    <label class="mta-check"><input type="checkbox" name="soak" checked><span>${t("MTA20.Cast.Damage.Soak")}</span></label></div></form>`;
  const f = await foundry.applications.api.DialogV2.prompt({ window: { title: t("MTA20.Cast.Damage.Title", { label: b.label }) }, classes: ["mta20", "mta-dialog"], content,
    ok: { label: "MTA20.Common.Apply", icon: "fa-solid fa-heart-crack", callback: (_e, btn) => new (FDE())(btn.form).object }, rejectClose: false });
  if (!f || !num(f.amount)) return;
  let targets = b.targets ? (await Promise.all(b.targets.split(",").map(u => fromUuid(u)))).filter(Boolean).map(x => x.actor ?? x) : [];
  if (!targets.length) targets = [...game.user.targets].map(x => x.actor).filter(Boolean);
  if (!targets.length) return ui.notifications.warn(t("MTA20.Cast.Damage.NeedTargets"));
  const psychic = f.type === "psychic";
  for (const target of targets) {
    if (!target.isOwner) { ui.notifications.warn(t("MTA20.Cast.Damage.NotOwner", { name: target.name })); continue; }
    await soakAndApply(target, num(f.amount), psychic ? "bashing" : f.type, { soak: !!f.soak, source: b.label, psychic, exchange: message?.id ?? "" });
  }
}

/** Health levels by the Base Damage chart's Damage column (M20 p. 504): 1 → 0, 2 → 2, 3 → 6, 4 → 8, 5 → 10, then ×2. Pure. */
export const chartLevels = s => s <= 1 ? 0 : s === 2 ? 2 : s === 3 ? 6 : s === 4 ? 8 : s === 5 ? 10 : s * 2;

/**
 * Aggravated healing costs the healer a point of Quintessence per level (M20 pp. 407, 409): { levels, cost, short } for
 * the levels wanted, the target's aggravated damage and the Quintessence the healer has. Pure.
 */
export function aggravatedHealCost(wanted, aggravated, quint) {
  const want = Math.max(0, Math.min(wanted, aggravated));
  const levels = Math.min(want, Math.max(0, quint));
  return { levels, cost: levels, short: want - levels };
}

/** Healing from a Life Effect's successes (M20 p. 504): the Damage column, without Forces' extra; the type the Storyteller's call. */
export async function magickHeal(b) {
  const types = Object.fromEntries(["lethal", "bashing", "aggravated"].map(k => [k, MTA.damageTypes[k] ?? k]));
  const amount = chartLevels(num(b.successes));
  const content = `<form class="mta-roll-form"><p class="mta-hint">${t("MTA20.Cast.Heal.Hint", { n: num(b.successes), amount })}</p>
    <div class="mta-form-row"><label>${t("MTA20.Cast.Heal.Amount")} <input type="number" name="amount" value="${amount}" min="0" max="40"></label>
    <label>${t("MTA20.Cast.Damage.Type")} <select name="type">${Object.entries(types).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></label></div></form>`;
  const f = await foundry.applications.api.DialogV2.prompt({ window: { title: t("MTA20.Cast.Heal.Title", { label: b.label }) }, classes: ["mta20", "mta-dialog"], content,
    ok: { label: "MTA20.Cast.Heal.Button", icon: "fa-solid fa-heart-pulse", callback: (_e, btn) => new (FDE())(btn.form).object }, rejectClose: false });
  if (!f || !num(f.amount)) return;
  let targets = b.targets ? (await Promise.all(b.targets.split(",").map(u => fromUuid(u)))).filter(Boolean).map(x => x.actor ?? x) : [];
  if (!targets.length) targets = [...game.user.targets].map(x => x.actor).filter(Boolean);
  if (!targets.length && b.actor) { const self = await fromUuid(b.actor); if (self) targets = [self]; }
  const healerDoc = b.actor ? await fromUuid(b.actor) : null, healer = healerDoc?.actor ?? healerDoc;
  for (const target of targets) {
    if (!target.isOwner) { ui.notifications.warn(t("MTA20.Cast.Damage.NotOwner", { name: target.name })); continue; }
    if (f.type === "aggravated" && healer) {
      // A point of Quintessence per aggravated level healed, from the healer (M20 pp. 407, 409).
      const quintKey = healer.system.wheel ? "system.wheel.quintessence" : "system.quintessence";
      const have = foundry.utils.getProperty(healer, quintKey) ?? 0;
      const c = aggravatedHealCost(num(f.amount), target.system.health?.aggravated ?? num(f.amount), have);
      if (c.short) ui.notifications.warn(t("MTA20.Cast.Heal.QuintShort", { name: healer.name, n: c.levels, short: c.short }));
      if (!c.levels) continue;
      await healer.update({ [quintKey]: have - c.cost });
      await target.healDamage(c.levels, "aggravated");
      await ChatMessage.implementation.create({ speaker: ChatMessage.implementation.getSpeaker({ actor: healer }), content: `<div class="mta-card"><p>${t("MTA20.Cast.Heal.QuintPaid", { name: foundry.utils.escapeHTML(healer.name), n: c.cost, target: foundry.utils.escapeHTML(target.name) })}</p></div>` });
      continue;
    }
    await target.healDamage(num(f.amount), f.type);
  }
}

/** A target resists a Mind Effect with Willpower (M20 p. 544): each success removes one of the Effect's. */
/** opts.auto: rolled without the window (an NPC resisting while the AI Game Master runs the game). */
export async function resistMind(b, { auto = false } = {}) {
  const doc = await fromUuid(b.target);
  const target = doc?.actor ?? doc;
  if (!target) return ui.notifications.warn(t("MTA20.Cast.Resist.Gone"));
  if (!target.isOwner) return ui.notifications.warn(t("MTA20.Cast.Resist.NotOwner", { name: target.name }));
  // Sleepers must spend a point of Willpower to fight it off; mages and Night-Folk resist for free.
  const sleeper = ["mortal", "sorcerer"].includes(target.type);
  if (sleeper) {
    const wp = target.system.willpower?.value ?? 0;
    if (wp < 1) return ui.notifications.warn(t("MTA20.Cast.Resist.NoWillpower", { name: target.name }));
    await target.update({ "system.willpower.value": wp - 1 });
  }
  const r = await rollTrait(target, { first: "willpower", difficulty: 6, title: t("MTA20.Cast.Resist.Title"), direct: true, auto, noConditions: true, ctx: { kind: "resistMind" },
    note: t(sleeper ? "MTA20.Cast.Resist.NoteSleeper" : "MTA20.Cast.Resist.Note", { label: b.label }), hint: t("MTA20.Cast.Resist.Hint") });
  if (!r) return;
  const hits = num(b.successes), blocked = r.botch || r.outcome !== "success" ? 0 : r.successes, left = Math.max(0, hits - blocked);
  await ChatMessage.implementation.create({ speaker: ChatMessage.implementation.getSpeaker({ actor: target }),
    flags: { mta20: { kind: "defence", exchange: b.attack, defence: { type: "Willpower", who: target.name, hits, blocked, left, magick: true, botch: !!r.botch } } },
    content: `<div class="mta-card mta-roll mta-defence-result ${left ? "success" : "failure"}"><ul class="mta-card-lines"><li>${t("MTA20.Cast.Resist.Line", { label: foundry.utils.escapeHTML(b.label), hits, blocked, left })}</li>
      <li class="${left ? "mta-paradox" : "mta-good"}">${left ? t(left > 1 ? "MTA20.Cast.Resist.HoldsOther" : "MTA20.Cast.Resist.HoldsOne", { name: foundry.utils.escapeHTML(target.name), n: left }) : t("MTA20.Cast.Resist.ThrowsOff", { name: foundry.utils.escapeHTML(target.name) })}</li></ul></div>` }, messageOptions());
}

/** Spend spare successes after the roll: a small form, then a new line and buttons on the card. */
export async function divideAfter(message, b) {
  const plan = JSON.parse(b.plan || "{}"), spare = num(b.spare);
  const content = `<form class="mta-roll-form"><p class="mta-hint">${t(spare > 1 ? "MTA20.Cast.Divide.AfterHintOther" : "MTA20.Cast.Divide.AfterHintOne", { n: spare })}</p>
    <div class="mta-form-row"><label>${t("MTA20.Cast.Form.ExtraTargets")} <input type="number" name="targets" value="0" min="0" max="${spare}"/></label>
    <label>${t("MTA20.Cast.Divide.MoreDamage")} <input type="number" name="damage" value="0" min="0" max="${spare * 2}" step="2"/></label></div>
    <div class="mta-form-row"><label>${t("MTA20.Cast.Form.DamageType")} <select name="type">${["lethal", "bashing", "aggravated"].map(k => `<option value="${k}" ${k === plan.type ? "selected" : ""}>${t(`MTA20.Cast.DamageTypeLabel.${k}`)}</option>`).join("")}</select></label>
    <label>${t("MTA20.Cast.Divide.LongerDuration")} <select name="duration">${Array.from({ length: DIV_MAX_STEP + 1 }, (_, i) => `<option value="${i}">${i ? t(i > 1 ? "MTA20.Cast.Divide.StepOther" : "MTA20.Cast.Divide.StepOne", { n: i }) : t("MTA20.Cast.Divide.NoChange")}</option>`).join("")}</select></label></div></form>`;
  const f = await foundry.applications.api.DialogV2.prompt({ window: { title: t("MTA20.Cast.Divide.AfterTitle", { title: b.title }) }, classes: ["mta20", "mta-dialog"], content,
    ok: { label: "MTA20.Cast.Divide.Spend", icon: "fa-solid fa-code-branch", callback: (_e, btn) => new (FDE())(btn.form).object }, rejectClose: false });
  if (!f) return;
  const add = { targets: num(f.targets), damage: num(f.damage) + (num(f.damage) % 2), duration: num(f.duration) };
  const cost = divideCost(add);
  if (cost > spare) return ui.notifications.warn(t("MTA20.Cast.Divide.TooCostly", { cost, spare }));
  if (!cost) return;
  const next = { ...plan, type: f.type || plan.type, targets: (plan.targets ?? 0) + add.targets, damage: (plan.damage ?? 0) + add.damage,
    duration: Math.min(DIV_MAX_STEP, (plan.duration ?? 0) + add.duration) };
  const left = spare - cost;
  const actor = await fromUuid(b.actor);
  // The card is rewritten with the new split: the old buttons for the split go, the new ones come.
  const tpl = document.createElement("template"); tpl.innerHTML = message.content;
  tpl.content.querySelectorAll('[data-mta-action="divide"], [data-mta-action="apply"]').forEach(x => x.remove());
  const line = tpl.content.querySelector("[data-divide-line]");
  if (line) line.innerHTML = `${t("MTA20.Cast.Divide.LineAfter", { text: divideText(next) })}${left ? ` · ${t("MTA20.Cast.Divide.Spare", { n: left })}` : ""}`;
  await message.update({ content: tpl.innerHTML });
  await appendToMessage(message, "", divideButtons({ actor, plan: next, spare: left, title: b.title, targets: b.targets ? b.targets.split(",") : [] }));
}

/** Rote styles: a rote can be cast only one way, or either way (coincidentally with the right cover, or openly). */
export const ROTE_STYLES = {
  get coincidental() { return t("MTA20.Cast.RoteStyle.coincidental"); },
  get vulgar() { return t("MTA20.Cast.RoteStyle.vulgar"); },
  get either() { return t("MTA20.Cast.RoteStyle.either"); }
};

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
  const s = Object.hasOwn(ROTE_STYLES, style) ? style : "coincidental";
  if (isVictorian()) {
    const pc = paradoxGained({ style: "witnessed", highest: h, outcome: "success" });
    const ele = t("MTA20.Cast.Rote.Elegant");
    const unc = t("MTA20.Cast.Rote.Uncanny", { pv, pc, bv, bw });
    return { label: ROTE_STYLES[s], lines: s === "either" ? [ele, unc] : [s === "vulgar" ? unc : ele],
      short: s === "either" ? t("MTA20.Cast.Rote.ShortVictorianEither", { pv }) : s === "vulgar" ? t("MTA20.Cast.Rote.ShortVictorianVulgar", { pv }) : t("MTA20.Cast.Rote.ShortVictorianCoincidental") };
  }
  const coin = t("MTA20.Cast.Rote.Coincidental", { bc });
  const vulg = t(pw !== pv ? "MTA20.Cast.Rote.VulgarWitnessed" : "MTA20.Cast.Rote.Vulgar", { pv, pw, bv, bw });
  return {
    label: ROTE_STYLES[s],
    lines: s === "either" ? [coin, vulg] : [s === "vulgar" ? vulg : coin],
    short: s === "either" ? t("MTA20.Cast.Rote.ShortEither", { pv })
      : s === "vulgar" ? t(pw !== pv ? "MTA20.Cast.Rote.ShortVulgarWitnessed" : "MTA20.Cast.Rote.ShortVulgar", { pv, pw }) : t("MTA20.Cast.Rote.ShortCoincidental", { bc })
  };
}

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
  if (!e) return ui.notifications.warn(t("MTA20.Cast.Improvised.Gone"));
  return castMagick(actor, { ...opts, improvId: e.id, effect: e.effect || e.title,
    preset: { spheres: e.spheres, style: e.style, title: e.title !== e.effect ? e.title : "", summary: e.summary, successes: e.successes } });
}

export async function forgetImprovised(actor, id) {
  return actor.setFlag("mta20", "improvised", improvisedList(actor).filter(x => x.id !== id));
}

/** Hover text for a Sphere in Cast Magick: what each rank does, the caster's own ranks marked. */
function sphereTip(k, rating, label) {
  const ranks = MTA.sphereRanks?.[k];
  if (!ranks) return "";
  const e = foundry.utils.escapeHTML;
  return `<div class="mta-sphere-tip"><b>${e(label)}</b> <small>${rating ? t("MTA20.Cast.Tip.YouHave", { n: rating }) : t("MTA20.Cast.Tip.NotKnown")}</small><ol>${ranks.map((r, i) =>
    `<li class="${i < rating ? "known" : ""}"><b>${"\u25CF".repeat(i + 1)}</b> ${e(r)}</li>`).join("")}</ol><small>${t("MTA20.Cast.Tip.RanksInclude")}</small></div>`;
}

/**
 * Cast a magickal Effect.
 * @param {Actor} actor  a mage
 * @param {object} [opts]  {rote: Item, extended: {target, total, rolls}}
 */
export async function castMagick(actor, opts = {}) {
  // Anyone may fire a Device or Talisman with its own Arete (M20 pp. 651-652: consors, extraordinary citizens); only a mage casts with their own.
  if (actor.type !== "mage" && !opts.wonder) return ui.notifications.warn(t("MTA20.Cast.Warn.NotMage"));
  if (!opts.direct && Turn.isDesperate(actor)) return ui.notifications.warn(t("MTA20.Cast.Warn.Desperate"));
  if (Turn.abortedThisRound(actor)) ui.notifications.warn(t("MTA20.Turn.Abort.AlreadyUsed", { name: actor.name }));
  // Extended rituals take many turns, so they never share a turn's split pool.
  const toTray = !opts.extended && queued(actor, opts);
  // A non-mage firing a Wonder: no Spheres or Arete of their own; the Paradox goes on their own wheel.
  const s = actor.type === "mage" ? actor.system : Object.assign(Object.create(actor.system), { spheres: Object.fromEntries(MTA.spheres.map(k => [k, { value: 0, spec: "" }])),
    arete: 0, effectiveArete: 0, technocratic: false, wheel: actor.system.wheel ?? { quintessence: 0, paradox: 0, permanent: 0 } });
  const rote = opts.rote ?? null;
  // A Talisman or Device casts with its own Arete; the user takes the Paradox (M20 p. 652).
  const wonder = opts.wonder ?? null;
  // Targets: the user's, or given (the co-GM casting for an NPC: token documents).
  const targetDocs = () => opts.targets ?? [...game.user.targets].map(x => x.document);
  if (wonder) opts.preset = { ...(opts.preset ?? {}), spheres: wonder.system.spheres, style: wonder.system.vulgar ? "vulgar" : "coincidental", title: wonder.name };
  // A Wonder burnt out by Paradox (M20 Book of Secrets p. 150) can't be used.
  if (wonder?.getFlag("mta20", "destroyed")) return ui.notifications.warn(t("MTA20.Cast.Absorb.Destroyed", { name: wonder.name }));
  // With M20 Book of Secrets (p. 150), a Wonder can soak up its own Paradox: a mage chooses before use, an unAwakened user can't
  // (it always goes into the Wonder). Without the book, the user takes it (M20 p. 652).
  const absorbRule = !!wonder && await (await import("../rules/books.mjs")).hasBookOfSecrets();
  const avatar = actor.items.find(i => i.type === "background" && /^avatar|^genius/i.test(i.name))?.system.value ?? 0;
  const resOn = (await import("../rules/optional-rules.mjs")).ruleOn("resonance-trait");
  const spheres = MTA.spheres.map(k => ({
    key: k, label: actor.sphereLabel(k), rating: s.spheres[k].value,
    value: rote ? rote.system.spheres[k] : (opts.preset?.spheres?.[k] ?? 0), tip: sphereTip(k, s.spheres[k].value, actor.sphereLabel(k))
  }));
  const rotes = actor.items.filter(i => i.type === "rote").map(r => ({ id: r.id, name: r.name, selected: r.id === rote?.id }));
  // Improvised Effects this mage has cast before, to cast again without the AI.
  const remembered = improvisedList(actor);
  const improvised = rote ? [] : remembered.map(e => ({ id: `imp:${e.id}`, name: e.title, selected: e.id === opts.improvId }));
  const zone = rangeContext(actor);
  const wpLimit = wonder ? null : willpowerSphereLimit(s);
  /** "Forces 3 (not 4), Prime 3 (not 5)": the Spheres Willpower held down. */
  const limitText = cut => cut.map(x => t("MTA20.Cast.LimitPart", { sphere: actor.sphereLabel(MTA.spheres[x.index]), to: x.to, from: x.from })).join(", ");
  /** "Arete", or "Enlightenment" for a Technocrat. */
  const areteWord = t(s.technocratic ? "MTA20.Cast.Enlightenment" : "MTA20.Cast.Arete");
  /** The rote's effect text, Spheres and success notes, shown in the dialog when a rote is chosen. */
  const rotePreview = async r => {
    if (!r) return "";
    const TE = foundry.applications.ux.TextEditor.implementation;
    const desc = await TE.enrichHTML(r.system.description || t("MTA20.Cast.Rote.NoDescription"), { relativeTo: r });
    const extra = [
      r.system.successes && `<p>${t("MTA20.Cast.SuccessesLine", { text: foundry.utils.escapeHTML(r.system.successes) })}</p>`,
      r.system.instruments && `<p>${t("MTA20.Cast.Rote.Instruments", { text: foundry.utils.escapeHTML(r.system.instruments) })}</p>`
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
      + `${picked.successes ? `<br><small>${t("MTA20.Cast.SuccessesLine", { text: e(picked.successes) })}</small>` : ""}` : "";
    box.hidden = !picked;
  };
  const data = {
    spheres, rotes, improvised, rote: rote ? { id: rote.id, name: rote.name, preview: await rotePreview(rote) } : null,
    style: castStyle(opts.preset?.style ?? (rote?.system.style === "vulgar" ? "vulgar" : "coincidental"), zone),
    zoneNotes: castZoneNotes(zone),
    // A caller can tick modifiers up front (preset.mods: ids), e.g. turning time backwards for time travel.
    // Resonance is an optional rule (M20 p. 333): its toggles only while it's on. Technocrats always need their focus
    // (pp. 329, 567): no casting "without your usual instruments" for them.
    styles: MTA.castingStyles, modifiers: MTA.magickModifiers.filter(m => (resOn || !["resonance", "badResonance"].includes(m.id)) && !(s.technocratic && m.id === "noFocus"))
      .map(m => ({ ...m, on: !!opts.preset?.mods?.includes?.(m.id) })),
    // Going back in time: how far, for the Paradox it stacks (M20 p. 522). Time travel fills it in (preset.back).
    backOn: !!opts.preset?.mods?.includes?.("backTime"), backTurns: opts.preset?.back?.kind === "turns",
    backTurnsN: Math.max(1, num(opts.preset?.back?.turns, 1)),
    backSpans: MTA.timeSpans.map((t, i) => ({ i: i + 1, label: t.label, times: 2 * (i + 1), sel: i + 1 === num(opts.preset?.back?.interval, 1) })),
    /** A reminder of the caster's Resonance traits; the suits/opposes toggles stay a manual call. */
    resonance: (resOn ? (s.resonance ?? []) : []).filter(r => r.name?.trim()).map(r => ({
      name: r.name.trim(), kind: MTA.resonanceKinds[r.kind] ?? r.kind, dots: "\u25CF".repeat(Math.max(0, r.value ?? 0))
    })),
    arete: wonder ? wonder.system.arete : s.effectiveArete,
    areteLabel: wonder ? t("MTA20.Cast.WonderArete", { name: wonder.name }) : wpLimit != null ? t("MTA20.Cast.AreteLimited", { arete: areteWord }) : areteWord,
    // Low permanent Willpower limits the Spheres as well as the dice (M20 p. 329); a Wonder casts with its own Arete.
    wpLimit, wpLimited: wpLimit != null, areteFull: s.arete, areteName: areteWord,
    quintessence: s.wheel.quintessence, avatar, willpowerLeft: s.willpower.value,
    absorbAsk: absorbRule && actor.type === "mage", absorbOn: (wonder?.getFlag("mta20", "absorbChoice") ?? "absorb") === "absorb",
    absorbHeld: wonder ? `${wonder.getFlag("mta20", "paradox") ?? 0}/${wonder.system.quintessence?.max ?? 0}` : "",
    extended: opts.extended ?? null, effect: opts.effect ?? "", toTray,
    divide: !opts.extended && setting("dividingSuccesses"), divDurations: divDurations(),
    needs: { feats: MTA.magickFeats, ranges: MTA.correspondenceRanges, teleport: MTA.teleportDestinations, time: MTA.timeSpans,
      feat: targetDocs().length ? 2 : 1 },
    targetWp: (() => { const t = targetDocs()[0]?.actor; return t ? Math.max(4, t.system?.willpower?.max ?? t.system?.willpower?.value ?? 0) : 0; })(),
    gauntlet: canvas.scene?.getFlag?.("mta20", "gauntlet") ?? 6,
    sanctum: actor.items.find(i => i.type === "background" && /sanctum|laboratory/i.test(i.name))?.system.value ?? 0,
    get sanctumBonus() { return this.sanctum >= 4 ? 2 : this.sanctum >= 2 ? 1 : 0; },
    modifierRetry: opts.retry ?? (opts.extended ? (opts.extended.fails ?? 0) : 0),
    fastCast: !opts.extended && inFight(actor) && !doRating(actor), doFocus: doRating(actor) > 0, boostMagick: boostOf(actor, "boostMagick"),
    weapons: opts.extended ? [] : actor.items.filter(i => i.type === "weapon").map(w => ({ id: w.id, name: w.name })),
    canTranslate: aiReady(),
    get advOpen() { return !!(this.fastCast || this.boostMagick || this.targetWp || this.sanctum && opts.extended); }
  };
  /**
   * opts.form → the dialog's fields: { spheres: {forces: 2}, style, effect, title, noInstruments, fastCast, feat, quintessence }.
   * The Spheres are a Wonder's or rote's when it has them; the conditions the window ticks by itself are on.
   */
  function directForm(o) {
    const f = { style: o.style === "vulgar" ? "vulgar" : o.style === "coincidental" ? "coincidental" : data.style === "witnessed" ? "vulgar" : data.style,
      roteId: rote?.id ?? "", effect: String(o.effect ?? ""), effectTitle: String(o.title ?? ""), modifier: num(o.modifier),
      fastCast: o.fastCast ?? data.fastCast, quintessence: Math.max(0, num(o.quintessence)), "need.feat": num(o.feat, data.needs.feat), "need.corr": "0", "need.time": "0" };
    const spheres = wonder ? wonder.system.spheres : rote ? rote.system.spheres : (o.spheres ?? {});
    for (const k of MTA.spheres) f[`sphere.${k}`] = num(spheres?.[k]);
    if (o.noInstruments) f["mod.noFocus"] = true;
    [...storytellerConditions(actor, { kind: "cast" }), ...itemBonuses(actor, { kind: "cast" }), ...magickConditions(actor)].filter(c => c.auto && !c.off && c.value).forEach((c, i) => {
      Object.assign(f, { [`cond.${i}.on`]: true, [`cond.${i}.value`]: c.value, [`cond.${i}.kind`]: c.kind, [`cond.${i}.label`]: c.label, ...(c.stId ? { [`cond.${i}.st`]: c.stId } : {}) });
    });
    return f;
  }
  const compute = f => {
    const asked = MTA.spheres.map(k => num(f[`sphere.${k}`]));
    // Permanent Willpower below Arete caps the Sphere levels used, as it caps the dice (M20 p. 329).
    const { lv, cut } = limitSpheres(asked, wpLimit);
    const highest = Math.max(0, ...lv);
    let mods = num(f.modifier);
    for (const m of MTA.magickModifiers) if (f[`mod.${m.id}`]) mods += m.value;
    // Fast-casting in a fight: +1, unless the mage focuses through martial arts or a weapon (M20 p. 415).
    const fast = !!f.fastCast && !f.violencePractice && !f.focusWeapon;
    if (fast) mods += 1;
    const boost = f.useBoost ? (data.boostMagick?.n ?? 0) : 0;
    const stc = readConditions(f);
    mods += stc.diff;
    // A ritual in the Sanctum is easier (M20 p. 324).
    if (f.sanctum && (f.extended || opts.extended)) mods -= data.sanctumBonus;
    const q = usableQuintessence(f.quintessence, avatar, s.wheel.quintessence);
    const md = magickDifficulty({ highest, style: f.style, mods, quintessence: q, boost });
    // Against a mind (M20 p. 519) or across the Gauntlet (p. 505) the base is the target's Willpower or the Gauntlet rating.
    const altBase = f.mindWp && data.targetWp ? data.targetWp + (f.drastic ? 3 : 0) : f.gauntlet ? num(f.gauntletRating, 6) : 0;
    if (altBase) {
      md.base = altBase;
      md.diff = Math.max(3, altBase + md.capped - q - Math.max(0, Math.min(3, boost)), altBase - 3);
    }
    const need = successesNeeded(f, lv);
    const back = f["mod.backTime"] ? backInTimeParadox({ kind: f["back.kind"], interval: f["back.interval"], turns: f["back.turns"] }) : { times: 1, why: "" };
    return { back, highest, lv, asked, cut, mods, q, fast, boost, stc, need, div: data.divide ? divPlan(f, need.n) : null, ...md };
  };
  // Without the window (the co-GM casting for an NPC): the form the window would have sent, from opts.form.
  const form = opts.form ? directForm(opts.form) : await formDialog({
    title: t("MTA20.Cast.Title", { name: actor.name }), template: "dialog/magick.hbs", data, label: t(toTray ? "MTA20.Cast.AddToTurn" : "MTA20.Cast.CastButton"),
    icon: toTray ? "fa-solid fa-layer-group" : "fa-solid fa-wand-sparkles", width: 560,
    render: (event, dialog) => {
      const el = dialog.element;
      const formEl = el.querySelector("form");
      const update = () => {
        const f = new (FDE())(formEl).object;
        const c = compute(f);
        const set = (k, v) => { const n = el.querySelector(`[data-preview=${k}]`); if (n) n.textContent = v; };
        const signed = `${c.capped >= 0 ? "+" : ""}${c.capped}`;
        set("base", c.base); set("mods", c.mods !== c.capped ? t("MTA20.Cast.Preview.Capped", { mods: signed, raw: c.mods }) : signed);
        set("q", c.q ? `−${c.q}` : "0");
        // Over 10: each point over asks for one extra success (see overTenExtra in pool.mjs).
        const over = overTenExtra(c.diff);
        set("diff", c.diff > 10 ? (over ? t("MTA20.Cast.Preview.RolledAt10Need", { diff: c.diff, n: over + 1 }) : t("MTA20.Cast.Preview.RolledAt10", { diff: c.diff })) : c.diff);
        set("paradoxOk", paradoxGained({ style: f.style, highest: c.highest, outcome: "success" }) * c.back.times);
        set("paradoxBotch", paradoxGained({ style: f.style, highest: c.highest, outcome: "botch" }) * c.back.times);
        const backRow = el.querySelector("[data-back]");
        if (backRow) {
          backRow.hidden = !f["mod.backTime"];
          for (const x of backRow.querySelectorAll("[data-back-kind]")) x.hidden = x.dataset.backKind !== (f["back.kind"] || "span");
          set("backWhy", c.back.why || t("MTA20.Cast.Preview.UsualParadox"));
        }
        // The chart rows for the Spheres in use (Correspondence, Time).
        for (const row of el.querySelectorAll("[data-need]")) row.hidden = !(c.lv[MTA.spheres.indexOf(row.dataset.need)] > 0);
        set("needN", over ? t("MTA20.Cast.Preview.PlusForDifficulty", { n: c.need.n, over }) : c.need.n);
        set("needWhy", c.need.why ? `(${c.need.why})` : "");
        if (c.div) {
          set("divNeeded", over ? t("MTA20.Cast.Preview.PlusForDifficulty", { n: c.div.needed, over }) : c.div.needed);
          set("divNote", c.div.needed > c.div.base ? `(${divideText(c.div)})` : t("MTA20.Cast.Preview.SpareAfter"));
        }
        const overcap = el.querySelector("[data-preview=overcap]");
        if (overcap) overcap.hidden = c.highest <= 0 || MTA.spheres.every((k, i) => c.asked[i] <= s.spheres[k].value);
        const wpcut = el.querySelector("[data-preview=wpcut]");
        if (wpcut) { wpcut.hidden = !c.cut.length; wpcut.textContent = c.cut.length ? t("MTA20.Cast.Preview.CastAt", { list: limitText(c.cut) }) : ""; }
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
        if (!description) return ui.notifications.warn(t("MTA20.Cast.Warn.DescribeFirst"));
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
      mountConditions(el, [...storytellerConditions(actor, { kind: "cast" }), ...itemBonuses(actor, { kind: "cast" }), ...magickConditions(actor)], update);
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
  if (c.highest <= 0) return ui.notifications.warn(t("MTA20.Cast.Warn.NoSphere"));
  const tooHigh = wonder ? [] : MTA.spheres.filter((k, i) => c.asked[i] > s.spheres[k].value);
  if (tooHigh.length) ui.notifications.warn(t("MTA20.Cast.Warn.TooHigh", { name: actor.name, spheres: tooHigh.map(k => actor.sphereLabel(k)).join(", ") }));
  const roteItem = form.roteId ? actor.items.get(form.roteId) : null;
  const sphereText = MTA.spheres.map((k, i) => [k, c.lv[i]]).filter(([, v]) => v > 0).map(([k, v]) => `${actor.sphereLabel(k)} ${v}`).join(", ");

  // Sphere specialty: the specialty of the highest Sphere used (M20 p. 512).
  const lead = MTA.spheres.find((k, i) => c.lv[i] === c.highest);
  const specialty = !!form.specialty;
  const ext = opts.extended ?? (form.extended && !toTray ? { target: Math.max(1, num(form.target, 1)), total: Math.max(0, num(form.collab)), rolls: 0,
    assist: Math.min(5, Math.max(0, num(form.assist))), cult: Math.min(5, Math.max(0, num(form.cult))), fails: 0, px: 0 } : null);
  // Ritual helpers (M20 p. 542): a Cult adds a die per dot (up to 5) to every roll; Enlightened assistants add automatic
  // successes instead (below), never dice.
  const ritualDice = ext ? (ext.cult ?? 0) : 0;
  if (form.extended && toTray) ui.notifications.info(t("MTA20.Cast.Warn.ExtendedToTray"));
  const title = roteItem?.name ?? (form.effectTitle || form.effect || wonder?.name || t("MTA20.Cast.DefaultTitle"));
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
    parts: [wonder ? { label: t("MTA20.Cast.WonderArete", { name: wonder.name }), value: wonder.system.arete } : { label: s.effectiveArete < s.arete ? t("MTA20.Cast.AretePartLimited", { arete: areteWord, rating: s.arete }) : areteWord, value: s.effectiveArete }, ...c.stc.parts, ...(ext?.assist ? [{ label: t("MTA20.Cast.Assistants"), value: ext.assist }] : []), ...(ext?.cult ? [{ label: t("MTA20.Cast.Cult"), value: ext.cult }] : [])],
    flags: { style: form.style, highest: c.highest, roteId: roteItem?.id ?? null, lead, targets: targetDocs().map(t => t.uuid) }
  });
  // A casting through a Wonder is the Wonder's, not one of the character's own Effects: not remembered as improvised.
  const improvId = roteItem || wonder ? null : await recordImprovised(actor, {
    title, effect: form.effect ?? "", style: form.style, summary: picked?.summary ?? "", successes: picked?.successes ?? "",
    spheres: Object.fromEntries(MTA.spheres.map((k, i) => [k, c.asked[i]]).filter(([, v]) => v > 0))
  });

  // Paradox
  let gained = paradoxGained({ style: form.style, highest: c.highest, outcome: r.outcome });
  // A Silent Wonder makes no Paradox unless a Sleeper sees the impossible (M20 p. 652): only a witnessed casting counts.
  if (wonder?.system.silent && form.style !== "witnessed") gained = 0;
  // Going back in time stacks the Paradox (M20 p. 522).
  const basePx = gained;
  if (gained > 0 && c.back.times > 1) gained *= c.back.times;
  // A Flux State Territory doubles the Straits (M20 Victorian Age p. 139); the optional rule trades them for Resonance.
  if (gained > 0 && sceneTerritory() === "flux") gained *= 2;
  const resonanceDots = victorianResonanceDots(form.style, r.outcome);
  const lines = [];
  const extras = `${c.fast ? t("MTA20.Cast.Card.InclFast") : ""}${c.q ? t("MTA20.Cast.Card.MinusQuintessence", { n: c.q }) : ""}${c.boost ? t("MTA20.Cast.Card.MinusViolence", { n: c.boost }) : ""}`;
  // Magick modifiers stop at ±3 (M20): when they were capped the card says so, or +3 looks like a mistake.
  const signedMods = `${c.capped >= 0 ? "+" : ""}${c.capped}`;
  lines.push(`<li>${t("MTA20.Cast.Card.Difficulty", { base: c.base, mods: c.mods !== c.capped ? t("MTA20.Cast.Preview.Capped", { mods: signedMods, raw: `${c.mods >= 0 ? "+" : ""}${c.mods}` }) : signedMods, extras, diff: r.requestedDifficulty })}</li>`);
  // Magick and violence (M20 pp. 413-415).
  if (c.boost) { await clearBoost(actor, "boostMagick"); lines.push(`<li class="mta-note">${t("MTA20.Cast.Card.ViolenceEnhances", { n: c.boost, from: foundry.utils.escapeHTML(data.boostMagick.from) })}</li>`); }
  if (form.enhanceAttack && r.outcome === "success" && r.successes > 0) {
    await setBoost(actor, "boostAttack", r.successes, title);
    lines.push(`<li class="mta-good">${t("MTA20.Cast.Card.MagickEnhances", { name: actor.name, n: Math.min(3, r.successes) })}</li>`);
  }
  if (c.cut.length) lines.push(`<li class="mta-paradox">${t("MTA20.Cast.Card.LimitedByWillpower", { list: limitText(c.cut), wp: wpLimit, arete: areteWord, rating: s.arete })}</li>`);
  if (c.q) lines.push(`<li>${t("MTA20.Cast.Card.QuintessenceSpent", { n: c.q })}</li>`);
  if (r.willpower) lines.push(`<li>${t("MTA20.Cast.Card.WillpowerSpent")}</li>`);
  if (resonanceDots) lines.push(`<li class="mta-paradox">${t("MTA20.Cast.Card.ResonanceOne", { n: resonanceDots })}</li>`);
  // Book of Secrets p. 150: the Wonder takes it (an unAwakened user's always; a mage's when chosen), up to its Quintessence;
  // past that, a backlash, and it usually destroys itself.
  const absorbed = absorbRule && gained > 0 && (actor.type !== "mage" || (opts.form ? true : form.absorb !== "self"));
  if (absorbRule && actor.type === "mage" && !opts.form) await wonder.setFlag("mta20", "absorbChoice", form.absorb === "self" ? "self" : "absorb");
  if (absorbed) {
    const held = (wonder.getFlag("mta20", "paradox") ?? 0) + gained, cap = wonder.system.quintessence?.max ?? 0;
    if (held > cap) {
      await wonder.update({ "flags.mta20.paradox": held, "flags.mta20.destroyed": true });
      lines.push(`<li class="mta-paradox">${t("MTA20.Cast.Absorb.Backlash", { name: foundry.utils.escapeHTML(wonder.name), n: held, cap })}</li>`);
    } else {
      await wonder.setFlag("mta20", "paradox", held);
      lines.push(`<li class="mta-paradox">${t("MTA20.Cast.Absorb.Held", { name: foundry.utils.escapeHTML(wonder.name), gained, n: held, cap })}</li>`);
    }
    gained = 0;
  }
  if (gained > 0) {
    const auto = setting("autoParadox");
    if (auto) await actor.addParadox(gained);
    const why = gained !== basePx && c.back.why;
    lines.push(`<li class="mta-paradox">${t(why ? (auto ? "MTA20.Cast.Card.ParadoxGainedWhy" : "MTA20.Cast.Card.ParadoxGainedWhyNotApplied") : (auto ? "MTA20.Cast.Card.ParadoxGained" : "MTA20.Cast.Card.ParadoxGainedNotApplied"), { n: gained, base: basePx, why: c.back.why })}</li>`);
  }
  let buttons = [];
  // The Feast of Nettles (M20 pp. 315-316): a Familiar can take the Paradox just gained off its mage.
  const { familiarOf } = await import("../rules/familiar.mjs");
  if (gained > 0 && familiarOf(actor)) buttons.push({ action: "familiarAbsorb", label: t("MTA20.Familiar.AbsorbButton", { n: gained }), icon: "fa-solid fa-paw",
    tooltip: t("MTA20.Familiar.AbsorbTip"), data: { actor: actor.uuid, n: gained, wheel: setting("autoParadox") ? 1 : 0 } });
  if (gained >= 5) {
    lines.push(`<li class="mta-paradox">${t("MTA20.Cast.Card.FiveOrMore")}</li>`);
    buttons.push({ action: "backlash", label: t("MTA20.Cast.Card.RollBacklash"), icon: "fa-solid fa-burst", data: { actor: actor.uuid } });
    buttons.push({ action: "staveOff", label: t("MTA20.Cast.Card.StaveOff"), icon: "fa-solid fa-hourglass", tooltip: t("MTA20.Cast.Card.StaveOffTip"), data: { actor: actor.uuid } });
  }
  if (ext) {
    ext.rolls += 1;
    // Every roll after the first builds a point of ritual Paradox (M20 p. 540): it clears on success, lands on a botch.
    if (ext.rolls > 1) ext.px = (ext.px ?? 0) + 1;
    if (r.botch) {
      if (!ext.saved && ext.total > 0) {
        lines.push(`<li class="mta-paradox">${t("MTA20.Cast.Card.RitualBotchSave")}</li>`);
        buttons.push({ action: "saveRitual", label: t("MTA20.Cast.Card.SaveRitual"), icon: "fa-solid fa-life-ring", data: { actor: actor.uuid, rote: roteItem?.id ?? "", effect: form.effect ?? "", ext: JSON.stringify({ ...ext, saved: true, total: ext.total - 1, fails: (ext.fails ?? 0) + 1 }) } });
      } else lines.push(`<li class="mta-paradox">${t("MTA20.Cast.Card.RitualRuined")}</li>`);
      if (ext.px) { if (setting("autoParadox")) await actor.addParadox(ext.px); lines.push(`<li class="mta-paradox">${t(setting("autoParadox") ? "MTA20.Cast.Card.RitualParadox" : "MTA20.Cast.Card.RitualParadoxNotApplied", { n: ext.px })}</li>`); }
    }
    else {
      if (r.outcome !== "success") ext.fails = (ext.fails ?? 0) + 1;
      ext.total += r.successes;
      // Enlightened assistants: one automatic success each, up to 5, only to enhance a successful roll, and lost on a botch (M20 p. 542).
      if (r.outcome === "success" && (ext.assist ?? 0) > 0 && !ext.assistAdded) {
        ext.total += ext.assist; ext.assistAdded = true;
        lines.push(`<li class="mta-good">${t("MTA20.Cast.Card.Assistants", { n: ext.assist })}</li>`);
      }
      lines.push(`<li>${t(ext.rolls > 1 ? "MTA20.Cast.Card.ExtendedOther" : "MTA20.Cast.Card.ExtendedOne", { total: ext.total, target: ext.target, n: ext.rolls })}</li>`);
      const maxRolls = ritualMaxRolls(s);
      if (ext.total < ext.target && ext.rolls < maxRolls) buttons.push({
        action: "extend", label: t("MTA20.Cast.Card.ContinueRitual"), icon: "fa-solid fa-hourglass-half",
        data: { actor: actor.uuid, rote: roteItem?.id ?? "", ext: JSON.stringify(ext), effect: form.effect ?? "" }
      });
      else if (ext.total >= ext.target) lines.push(`<li class="mta-good">${ext.px ? t("MTA20.Cast.Card.RitualCompleteClears", { n: ext.px }) : t("MTA20.Cast.Card.RitualComplete")}</li>`);
      else lines.push(`<li class="mta-paradox">${t("MTA20.Cast.Card.RitualOutOfRolls", { n: maxRolls })}</li>`);
    }
  }
  // Optional rule: dividing successes (M20 p. 538).
  if (c.div) {
    const spare = r.outcome === "success" ? Math.max(0, r.successes - c.div.needed) : 0;
    const planned = c.div.needed - c.div.base;
    const divLine = planned > 0 ? t("MTA20.Cast.Divide.LinePlanned", { base: c.div.base, planned, text: divideText(c.div) }) : t("MTA20.Cast.Divide.Line", { base: c.div.base, text: divideText(c.div) });
    lines.push(`<li class="mta-note" data-divide-line>${divLine}${spare ? ` · ${t("MTA20.Cast.Divide.Spare", { n: spare })}` : ""}</li>`);
    if (r.outcome === "success") buttons.push(...divideButtons({ actor, plan: c.div, spare, title, targets: targetDocs().map(x => x.uuid) }));
    if (r.outcome === "success" && c.div.damage && c.div.duration) lines.push(`<li class="mta-note">${t("MTA20.Cast.Divide.TimeRelease", { interval: divInterval(c.div.duration) })}</li>`);
  }
  // The charts (M20 p. 504): what was needed, and what the successes reach.
  if (!ext && r.outcome === "success") {
    const got = r.successes, need = c.div?.needed ?? c.need.n;
    const why = c.need.why + (c.div && c.div.needed > c.div.base ? ` ${t("MTA20.Cast.Need.Planned", { n: c.div.needed - c.div.base })}` : "");
    const result = got >= need + 3 ? t("MTA20.Cast.Card.Extraordinary", { n: got - need }) : got >= need ? t("MTA20.Cast.Card.Met") : t("MTA20.Cast.Card.ShortBy", { n: need - got });
    lines.push(`<li class="mta-note">${t("MTA20.Cast.Card.Needed", { need, why: foundry.utils.escapeHTML(why), result })}</li>`);
    for (const l of chartReach(got, c.lv, { divide: !!c.div })) lines.push(`<li class="mta-note">${l}</li>`);
  }
  if (roteItem?.system.successes) lines.push(`<li class="mta-note">${t("MTA20.Cast.SuccessesLine", { text: roteItem.system.successes })}</li>`);
  else if (!roteItem && picked?.successes) lines.push(`<li class="mta-note">${t("MTA20.Cast.SuccessesLine", { text: foundry.utils.escapeHTML(picked.successes) })}</li>`);
  // Primium on a target: innate countermagick, rolled by itself with no action (M20 pp. 545, 659); each success takes one of
  // the Effect's away, and below what it needed it fizzles. With one target the buttons below count only what got through.
  let rs = r.successes;
  if (!ext && r.outcome === "success" && r.successes > 0) {
    const { rollPrimium } = await import("./primium.mjs");
    const docs = targetDocs(), need0 = c.div?.needed ?? c.need?.n ?? 1;
    for (const d of docs) {
      const tgt = d.actor ?? d; if (!tgt?.items) continue;
      const p = await rollPrimium(tgt, { successes: r.successes, needed: need0, title });
      if (!p) continue;
      lines.push(`<li class="${p.fizzles ? "mta-good" : "mta-paradox"}">${t(p.fizzles ? "MTA20.Primium.CardFizzles" : "MTA20.Primium.Card", { name: foundry.utils.escapeHTML(tgt.name), dice: p.dice, n: p.cancelled, left: p.left, needed: need0 })}</li>`);
      lines.push(`<li class="mta-note">${t("MTA20.Primium.Welcome")}</li>`);
      if (docs.length === 1) rs = p.left;
    }
  }
  // A target holding countermagick in reserve can roll it against this Effect; each success cancels one of the Effect's.
  const targets = targetDocs().map(t => t.uuid);
  // The successes the Effect needed (the card's "Needed" line): short of them it does no damage or healing by default.
  const neededN = c.div?.needed ?? c.need?.n ?? 1, metNeed = rs >= neededN;
  // Can this Effect do aggravated damage at all (M20 p. 543, Spheres and Damage; summarised on p. 504)? Any Sphere charged with Prime 2 and a point
  // of Quintessence; fire or electrical Forces (or "aggravated" in what it says it does: the rote's text or the effect
  // typed in); a vulgar Effect based on Entropy, Life or Prime (its highest Sphere); Entropy from Rank 4. Otherwise
  // its damage is lethal (bashing for Mind alone).
  const aggrText = `${roteItem?.system?.description ?? ""} ${roteItem?.system?.successes ?? ""} ${form.effect ?? ""} ${form.effectTitle ?? ""}`;
  const lvOf = k => c.lv[MTA.spheres.indexOf(k)] ?? 0;
  const based = k => lvOf(k) > 0 && lvOf(k) === c.highest;
  const aggr = /\b(fire|flame|burn|lightning|electric|aggravated)/i.test(aggrText) || (lvOf("prime") >= 2 && (c.q ?? 0) >= 1) || lvOf("entropy") >= 4
    || (form.style !== "coincidental" && ["entropy", "life", "prime"].some(based)) ? 1 : 0;
  if (!ext && r.outcome === "success" && rs > 0 && targets.length) buttons.push(...defenceButtons(targets, form.physical ? ["dodge", "countermagick"] : ["countermagick"],
    { attack: r.message.id, actor: actor.uuid, successes: rs, needed: neededN, label: title, kind: "magick", spheres: MTA.spheres.filter((k, i) => c.lv[i] > 0).join(","),
      // For Night-Folk countering it (M20 p. 546): the Arete it was rolled with, and whether it's an immediate physical attack.
      arete: wonder ? wonder.system.arete : s.effectiveArete, ...(form.physical ? { phys: 1 } : {}),
      // What the damage button needs, so the countered card can offer damage from the successes left.
      ...(!c.div ? { dmg: 1, aggr, forces: c.lv[MTA.spheres.indexOf("forces")] > 0 ? 1 : 0, mindOnly: MTA.spheres.every((k, i) => k === "mind" || !c.lv[i]) && c.lv[MTA.spheres.indexOf("mind")] > 0 ? 1 : 0 } : {}) }));
  // Resisting a Mind Effect with Willpower (M20 p. 544): mages and Night-Folk free, Sleepers pay a point.
  if (!ext && r.outcome === "success" && rs > 0 && targets.length && c.lv[MTA.spheres.indexOf("mind")] > 0)
    for (const uuid of targets) { const d = fromUuidSync(uuid); buttons.push({ action: "resistMind", label: t("MTA20.Cast.Resist.Button", { name: d?.name ?? t("MTA20.Cast.Resist.Target") }), icon: "fa-solid fa-brain", cls: "mta-defend",
      tooltip: t("MTA20.Cast.Resist.ButtonTip"), data: { target: uuid, attack: r.message.id, actor: actor.uuid, successes: rs, label: title } }); }
  // Damage from the successes (M20 pp. 502-504, 543), when Dividing Successes isn't in use.
  // Forces adds a success to damage (M20 p. 504): one rolled success with Forces already does 2 levels.
  if (!ext && !c.div && r.outcome === "success" && metNeed && rs + (c.lv[MTA.spheres.indexOf("forces")] > 0 ? 1 : 0) >= 2) buttons.push({ action: "magickDamage", label: t("MTA20.Cast.Card.DamageButton"), icon: "fa-solid fa-burst",
    tooltip: t("MTA20.Cast.Card.DamageTip"),
    data: { actor: actor.uuid, successes: rs, forces: c.lv[MTA.spheres.indexOf("forces")] > 0 ? 1 : 0, mindOnly: MTA.spheres.every((k, i) => k === "mind" || !c.lv[i]) && c.lv[MTA.spheres.indexOf("mind")] > 0 ? 1 : 0,
      vulgar: form.style !== "coincidental" ? 1 : 0, aggr, targets: targets.join(","), label: title } });
  // Healing from the successes (M20 p. 504, the Base Damage or Duration chart's note): Life heals by the Damage column, so
  // 2 successes heal 2, 3 heal 6, 4 heal 8... (another's body needs Life 3).
  if (!ext && r.outcome === "success" && metNeed && rs >= 2 && c.lv[MTA.spheres.indexOf("life")] >= 2) buttons.push({ action: "magickHeal", label: t("MTA20.Cast.Card.HealButton"), icon: "fa-solid fa-heart-pulse",
    tooltip: t("MTA20.Cast.Card.HealTip"), data: { actor: actor.uuid, successes: rs, targets: targets.join(","), label: title } });
  // Try again at +1 (M20 pp. 391, 537).
  if (!ext && r.outcome === "failure") buttons.push({ action: "recast", label: t("MTA20.Cast.Card.TryAgain"), icon: "fa-solid fa-arrow-rotate-right",
    tooltip: t("MTA20.Cast.Card.TryAgainTip"), data: roteItem ? { actor: actor.uuid, rote: roteItem.id, retry: (opts.retry ?? 0) + 1 } : { actor: actor.uuid, imp: improvId ?? "", retry: (opts.retry ?? 0) + 1 } });
  // Cast it again later with the same Spheres, style and name, with no trip back to the AI.
  if (!ext) buttons.push({ action: "recast", label: t("MTA20.Cast.Card.CastAgain"), icon: "fa-solid fa-rotate-right",
    tooltip: t("MTA20.Cast.Card.CastAgainTip"), data: roteItem ? { actor: actor.uuid, rote: roteItem.id } : { actor: actor.uuid, imp: improvId ?? "" } });
  const focusWeapon = form.focusWeapon ? actor.items.get(form.focusWeapon) : null;
  if (focusWeapon) {
    // Violence as a focus (M20 p. 413): the attack is the casting, one action with two rolls.
    const weapon = foundry.utils.escapeHTML(focusWeapon.name);
    if (r.botch) lines.push(`<li class="mta-paradox">${t("MTA20.Cast.Card.ThroughBotch", { weapon })}</li>`);
    else if (r.outcome !== "success" && focusWeapon.system.kind === "ranged") lines.push(`<li class="mta-paradox">${t("MTA20.Cast.Card.ThroughNoFire", { weapon })}</li>`);
    else lines.push(`<li class="mta-note">${t(r.outcome === "success" ? "MTA20.Cast.Card.ThroughSuccess" : "MTA20.Cast.Card.ThroughFail", { weapon })}</li>`);
  }
  await appendToMessage(r.message, `<ul class="mta-card-lines">${lines.join("")}</ul>`, buttons);
  if (focusWeapon && !r.botch && !(r.outcome !== "success" && focusWeapon.system.kind === "ranged"))
    await rollAttack(actor, focusWeapon, { direct: true, focusOf: r.outcome === "success" ? title : t("MTA20.Cast.FocusFailed", { title }) });
  // Paradox package (apps/paradox.mjs): nudges, glitch, Consensus watch.
  Hooks.callAll("mta20Cast", { actor, message: r.message, style: form.style, outcome: r.outcome, gained, title, sphereText, witnesses: zone?.witnesses ?? "",
    successes: r.successes ?? 0, lead, spheres: Object.fromEntries(MTA.spheres.map((k, i) => [k, c.lv[i]]).filter(([, v]) => v > 0)),
    targets: targetDocs().map(t => t.uuid), item: (roteItem ?? wonder)?.uuid ?? "" });
  return r;
  };
  if (toTray) return Turn.add(actor, { label: title, detail: t("MTA20.Cast.TurnDetail", { n: full, arete: areteWord, diff: c.diff, spheres: sphereText }), full, kind: "magick", willpower: !!form.willpower, exec });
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
    if (have <= 0) return ui.notifications.warn(t("MTA20.Cast.Wonder.NoQuintessence", { name: item.name }));
    const prime = actor.system.spheres?.prime?.value ?? 0;
    // opts.auto (the AI Game Master's NPC): the window's default, up to 3 points, without asking.
    const n = opts.auto ? Math.min(have, 3) : await foundry.applications.api.DialogV2.prompt({ window: { title: t("MTA20.Cast.Wonder.DrawTitle", { name: item.name }) }, classes: ["mta20", "mta-dialog"],
      content: `<p>${prime < 2 ? t("MTA20.Cast.Wonder.DrawTextLowPrime", { name: item.name, n: have, actor: actor.name, prime }) : t("MTA20.Cast.Wonder.DrawText", { name: item.name, n: have })}</p><label>${t("MTA20.Cast.Wonder.Points")} <input type="number" name="n" value="${Math.min(have, 3)}" min="1" max="${have}"></label>`,
      ok: { label: "MTA20.Cast.Wonder.Draw", callback: (_e, b) => num(b.form.elements.n.value) }, rejectClose: false });
    if (!n) return;
    const take = Math.min(n, have), wheel = actor.system.wheel;
    await item.update({ "system.quintessence.value": have - take });
    await actor.update({ "system.wheel.quintessence": (wheel.quintessence ?? 0) + take });
    return actor._postHealthNote?.(t("MTA20.Cast.Wonder.Drew", { n: take, name: foundry.utils.escapeHTML(item.name) }));
  }
  if (w.kind === "fetish") return rollTrait(actor, { first: "willpower", difficulty: 7, title: t("MTA20.Cast.Wonder.WakeTitle", { name: item.name }), hint: t("MTA20.Cast.Wonder.WakeHint"), ...opts });
  if (w.arete > 0) return castMagick(actor, { ...opts, wonder: item });
  return item.toChat();
}

/** Push back a Quiet delusion (M20 pp. 330, 556): 1 Willpower and a Willpower roll at 7; success removes a point of Paradox. */
export async function pushBackQuiet(actor) {
  const wp = actor.system.willpower?.value ?? 0;
  if (wp < 1) return ui.notifications.warn(t("MTA20.Cast.Quiet.NoWillpower", { name: actor.name }));
  await actor.update({ "system.willpower.value": wp - 1 });
  const r = await rollTrait(actor, { first: "willpower", difficulty: 7, title: t("MTA20.Cast.Quiet.Title"), direct: true, note: t("MTA20.Cast.Quiet.Note"), hint: t("MTA20.Cast.Quiet.Hint") });
  // Rising Out of Quiet (M20 p. 556): all or nothing, three successes on the one roll take a point of Paradox off for the
  // scene; one or two make the delusion seem more real; a botch makes it a hobgoblin. The Willpower point is spent either way.
  if (r?.outcome === "success" && r.successes >= 3) {
    const w = actor.system.wheel;
    if (w.paradox > (w.permanent ?? 0)) await actor.update({ "system.wheel.paradox": w.paradox - 1 });
    await appendToMessage(r.message, `<p class="mta-good">${t("MTA20.Cast.Quiet.Fades")}</p>`);
  } else if (r?.outcome === "success") await appendToMessage(r.message, `<p class="mta-paradox">${t("MTA20.Cast.Quiet.MoreReal", { n: r.successes })}</p>`);
  else if (r?.outcome === "botch") await appendToMessage(r.message, `<p class="mta-paradox">${t("MTA20.Cast.Quiet.Hobgoblin")}</p>`);
  return r;
}

/* -------------------------------------------- */
/*  Paradox backlash                            */
/* -------------------------------------------- */

/** direct: rolled as the rules give it, without the adjustment window (the AI Game Master playing unattended). */
export async function rollBacklash(actor, { direct = false } = {}) {
  const w = actor.system.wheel;
  const pool = w.paradox; // permanent points are part of the Paradox total and count again
  if (pool <= 0) return ui.notifications.info(t("MTA20.Cast.Backlash.NoParadox", { name: actor.name }));
  const adj = direct ? { pool, difficulty: 6, auto: 0, note: "" } : await adjustRoll({ actor, label: t("MTA20.Cast.Backlash.Title"), pool, breakdown: t("MTA20.Cast.Backlash.Breakdown", { n: pool }), button: t("MTA20.Cast.Backlash.Button"), hint: t("MTA20.Cast.Backlash.Hint") });
  if (!adj) return null;
  const r = await rollPool({ actor, title: t("MTA20.Cast.Backlash.Title"), subtitle: t(adj.note ? "MTA20.Cast.Backlash.SubtitleNote" : "MTA20.Cast.Backlash.Subtitle", { n: adj.pool, diff: adj.difficulty, note: adj.note }), kind: "backlash",
    pool: adj.pool, difficulty: adj.difficulty, autoSuccesses: adj.auto,
    parts: [{ label: t("MTA20.Cast.Backlash.Paradox"), value: pool }, adj.pool !== pool ? { label: t("MTA20.Cast.Backlash.Adjusted"), value: adj.pool - pool } : null].filter(Boolean) });
  const discharge = r.botch ? Math.max(0, w.paradox - w.permanent) : Math.min(r.successes, Math.max(0, w.paradox - w.permanent));
  if (discharge) await actor.update({ "system.wheel.paradox": w.paradox - discharge });
  const table = await findTable(/paradox.*(backlash|flaw)/i);
  const buttons = [];
  if (table) buttons.push({ action: "draw", label: t("MTA20.Cast.Backlash.Draw", { name: table.name }), icon: "fa-solid fa-table-list", data: { uuid: table.uuid } });
  // Burn by tier (M20 p. 549): bashing up to 10 successes, lethal 11-20 (plus permanent Paradox from 16), aggravated from 21.
  if (!r.botch && r.successes > 0) {
    const type = r.successes <= 10 ? "bashing" : r.successes <= 20 ? "lethal" : "aggravated";
    buttons.push({ action: "burn", label: t("MTA20.Cast.Backlash.RollBurn", { type: damageType(type) }), icon: "fa-solid fa-fire", data: { actor: actor.uuid, dice: r.successes, type } });
    if (r.successes >= 16) buttons.push({ action: "permParadox", label: t("MTA20.Cast.Backlash.AddPermanent"), icon: "fa-solid fa-lock", tooltip: t("MTA20.Cast.Backlash.AddPermanentTip"), data: { actor: actor.uuid } });
  }
  await r.message.setFlag("mta20", "successes", r.botch ? 0 : r.successes);
  await appendToMessage(r.message, `<ul class="mta-card-lines"><li>${t("MTA20.Cast.Backlash.Discharged", { n: discharge })}</li><li>${MTA.backlashSummary(r.successes, r.botch)}</li></ul>`, buttons);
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
