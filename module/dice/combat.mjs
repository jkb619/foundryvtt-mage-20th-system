/**
 * Combat: weapon attacks (ranges, cover, called shots, ammunition, Do), the targets' defences, damage, soak and
 * Rage, the generic damage prompt, and a defence rolled against an attack card.
 */
import { MTA } from "../config.mjs";
import { rollPool, messageOptions, poolBreakdown } from "./pool.mjs";
import * as Turn from "./turn.mjs";
import { extraFor } from "./bonuses.mjs";
import { rangeContext } from "../zones/overlay.mjs";
import { FDE, num, formDialog, queued, boostOf, setBoost, clearBoost, appendToMessage, buttonsHtml, adjustRoll } from "./helpers.mjs";
import { resolveTrait } from "./traits.mjs";
import { doRating, doAttack } from "../rules/do.mjs";
import { ruleOn } from "../rules/optional-rules.mjs";
import { autoConditions, mountConditions, readConditions, showConditionTotal, painPushed, pushThroughPain } from "./conditions.mjs";
import { useUpStorytellerMods } from "./st-mods.mjs";
import { maneuverAfterHit } from "./combat-extras.mjs";
import { packOnHit } from "./status-resist.mjs";
import { t, hasT } from "../i18n.mjs";

/** A damage type as a lower-case word in the text ("lethal"); an unknown type as it is. */
const dmgWord = type => hasT(`MTA20.Combat.DamageWord.${type}`) ? t(`MTA20.Combat.DamageWord.${type}`) : type;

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
    zoneNote: b === "close" ? t("MTA20.Combat.Zone.Close", { target: zr.target }) : t("MTA20.Combat.Zone.MeleeNeedsClose", { target: zr.target, band: zr.band.label }) };
  const rangeSel = { close: "short", near: "normal", far: "long", distant: "long" }[b];
  return { rangeSel, zoneWarn: b === "distant",
    zoneNote: b === "distant" ? t("MTA20.Combat.Zone.Distant", { target: zr.target })
      : t("MTA20.Combat.Zone.Band", { target: zr.target, band: zr.band.label, hint: zr.band.hint }) };
}

/**
 * Attack with a weapon item: Dexterity/Strength + Ability vs weapon difficulty.
 * opts.form: the dialog's choices given directly (no dialog), e.g. for the co-GM: {called, cover, mode, range, dice, ...};
 * opts.targets: target token documents instead of the user's targets.
 */
export async function rollAttack(actor, weapon, opts = {}) {
  if (!opts.direct && Turn.isDesperate(actor)) return ui.notifications.warn(t("MTA20.Roll.Warn.DesperateNothingElse"));
  if (Turn.abortedThisRound(actor)) ui.notifications.warn(t("MTA20.Turn.Abort.AlreadyUsed", { name: actor.name }));
  const toTray = queued(actor, opts);
  const w = weapon.system;
  const attr = resolveTrait(actor, `attribute.${w.attribute || "dexterity"}`);
  // Primary Ability, or a secondary Ability item of the same name (e.g. Archery).
  let abilKey = w.ability in (actor.system.abilities ?? {}) ? `ability.${w.ability}` : null;
  if (!abilKey) {
    const sec = actor.items.find(i => i.type === "ability" && i.name.toLowerCase().replace(/\s+/g, "") === String(w.ability).toLowerCase());
    if (sec) abilKey = `item.${sec.id}`;
  }
  const abil = abilKey ? resolveTrait(actor, abilKey) : { label: w.ability ? w.ability.replace(/^./, c => c.toUpperCase()) : t("MTA20.Combat.Untrained"), value: 0, spec: "" };
  const penalty = actor.system.woundPenalty ?? 0;
  const data = {
    ...attackZone(actor, w),
    weapon: weapon.name, attr, abil, difficulty: w.difficulty, penalty, ranged: w.kind === "ranged",
    specialty: (attr.value >= 4 && !!attr.spec) || (abil.value >= 4 && !!abil.spec), willpowerLeft: actor.system.willpower?.value ?? 0,
    damageText: w.damageText, rate: w.rate, toTray,
    boostAttack: boostOf(actor, "boostAttack"), focusOf: opts.focusOf ?? "", focusOfHtml: foundry.utils.escapeHTML(opts.focusOf ?? ""),
    do: doAttack(actor, weapon, abil.value),
    weaponLength: ruleOn("weapon-length") && ["melee", "brawl"].includes(w.kind),
    ammo: w.kind === "ranged" && w.clip > 0 ? { left: w.ammo, clip: w.clip, empty: w.ammo <= 0 } : null,
    canPushPain: penalty < 0 && !painPushed(actor) && (actor.system.willpower?.value ?? 0) > 0,
    ambush: actor.getFlag?.("mta20", "ambushDice") ?? 0,
    targetCover: MTA.targetCover, shooterCover: MTA.shooterCover,
    get advOpen() { return !!this.do; },
    inVehicle: [{ id: "", label: t("MTA20.Combat.InVehicle.None") }, { id: "inside", label: t("MTA20.Combat.InVehicle.Inside") },
      { id: "window", label: t("MTA20.Combat.InVehicle.Window") }, { id: "slit", label: t("MTA20.Combat.InVehicle.Slit") }]
  };
  const form = opts.form
    ? { difficulty: w.difficulty, dice: 0, needed: 1, called: 0, cover: 0, mode: "single", aimTurns: 1, range: data.rangeSel ?? "normal",
        specialty: data.specialty, willpower: false, wounds: !!penalty, ...opts.form }
    : await formDialog({ title: `${actor.name}: ${weapon.name}`, template: "dialog/attack.hbs", data,
      label: toTray ? "MTA20.Roll.AddToTurn" : "MTA20.Combat.AttackButton", icon: toTray ? "fa-solid fa-layer-group" : "fa-solid fa-crosshairs",
      render: (event, dialog) => {
        const el = dialog.element;
        const update = () => showConditionTotal(el, readConditions(new (FDE())(el.querySelector("form")).object));
        mountConditions(el, autoConditions(actor, { attack: true, dex: (w.attribute || "dexterity") === "dexterity",
          targets: opts.targets ?? [...game.user.targets].map(t => t.document), ctx: { kind: "attack", weapon: w.kind === "ranged" ? "ranged" : w.kind === "brawl" ? "brawl" : "melee", traits: [`attribute.${w.attribute || "dexterity"}`, `ability.${w.ability || "melee"}`] } }), update, { attack: w.kind === "ranged" ? "ranged" : "melee" });
        el.addEventListener("change", update); el.addEventListener("input", update); update();
      } });
  if (!form) return null;
  // Do (M20 pp. 426-427): roll Do instead of the weapon's Ability, Precision -1 on general maneuvers, lethal blows.
  const useDo = !!data.do && !!form.useDo;
  const abilUsed = useDo ? { label: t("MTA20.Combat.Do.Label"), value: data.do.value } : abil;
  const cond = readConditions(form);
  if (form.pushPain && cond.wounds && await pushThroughPain(actor)) { cond.dice -= cond.wounds; cond.parts.push({ label: t("MTA20.Roll.PushedPain"), value: -cond.wounds }); cond.notes.push(t("MTA20.Roll.PushedPainNote")); cond.wounds = 0; }
  // Without the window (the co-GM's direct attacks, a turn planned ahead), the wound penalty still counts, and so does
  // everything the window would have ticked by itself: the scene's darkness, the target's state, armour on Dexterity,
  // the Storyteller's modifiers.
  if (opts.form && form.wounds && penalty) { cond.dice += penalty; cond.parts.push({ label: t("MTA20.Combat.Note.Wounds"), value: penalty }); cond.notes.push(t("MTA20.Combat.Note.WoundsN", { n: penalty })); }
  if (opts.form && !opts.form.noAutoConditions) {
    const autos = autoConditions(actor, { attack: true, dex: (w.attribute || "dexterity") === "dexterity", targets: opts.targets ?? [...game.user.targets].map(x => x.document),
      ctx: { kind: "attack", weapon: w.kind === "ranged" ? "ranged" : w.kind === "brawl" ? "brawl" : "melee", traits: [`attribute.${w.attribute || "dexterity"}`, `ability.${w.ability || "melee"}`] } })
      .filter(c => c.auto && !c.off && c.id !== "wounds" && c.value);
    for (const c of autos) {
      if (c.kind === "dice") { cond.dice += c.value; cond.parts.push({ label: c.label, value: c.value }); } else cond.diff += c.value;
      cond.notes.push(`${c.label} ${c.value > 0 ? "+" : ""}${c.value}${c.kind === "dice" ? "" : " diff"}`);
      cond.list.push({ label: c.label, kind: c.kind, value: c.value });
      if (c.stId) cond.stIds.push(String(c.stId));
    }
  }
  let pool = attr.value + abilUsed.value + num(form.dice) + cond.dice;
  const parts = [{ label: attr.label, value: attr.value, keep: true }, { label: abilUsed.label, value: abilUsed.value, keep: true },
    num(form.dice) ? { label: t("MTA20.Roll.Bonus"), value: num(form.dice) } : null, ...cond.parts].filter(Boolean);
  let diff = num(form.difficulty, w.difficulty) + cond.diff;
  const notes = [...cond.notes];
  // Off-hand weapon (M20 p. 420) and reloading in the same turn (p. 419).
  if (form.offHand) { diff += 1; notes.push(t("MTA20.Combat.Note.OffHand")); }
  if (data.ambush && form.useAmbush) { pool += data.ambush; notes.push(t("MTA20.Combat.Note.Ambush", { n: data.ambush })); parts.push({ label: t("MTA20.Combat.Part.Ambush"), value: data.ambush }); await actor.unsetFlag("mta20", "ambushDice"); }
  if (data.ammo && form.reload) { pool -= 2; notes.push(t("MTA20.Combat.Note.Reloaded")); parts.push({ label: t("MTA20.Combat.Part.Reloading"), value: -2 }); await weapon.update({ "system.ammo": w.clip }); }
  const ammoNow = data.ammo ? (form.reload ? w.clip : w.ammo) : null;
  if (data.ammo && ammoNow <= 0) return ui.notifications.warn(t("MTA20.Combat.Warn.Empty", { name: weapon.name }));
  if (data.ammo && ["auto", "spray"].includes(form.mode) && ammoNow < Math.ceil(w.clip / 2)) {
    ui.notifications.warn(t("MTA20.Combat.Warn.HalfClip", { rounds: Math.ceil(w.clip / 2), name: weapon.name, n: ammoNow }));
    form.mode = "burst"; pool -= 7; diff -= 1; notes.splice(notes.findIndex(n => n === t("MTA20.Combat.Note.FullAuto") || n === t("MTA20.Combat.Note.Strafing")), 1, t("MTA20.Combat.Note.BurstNoAmmo"));
  }
  if (data.weaponLength && form.shorterWeapon) { pool -= 1; notes.push(t("MTA20.Combat.Note.ShorterWeapon")); parts.push({ label: t("MTA20.Combat.Part.ShorterWeapon"), value: -1 }); }
  if (data.do && form.doPrecision) { diff -= 1; notes.push(t("MTA20.Combat.Note.DoPrecision")); }
  const doType = data.do ? (form.doDamage || "lethal") : null;
  // Ranged options (M20 pp. 418-420)
  if (form.mode === "aim") {
    // A die per turn aimed, up to Perception, as the main text has it (M20 p. 418); the p. 447 chart prints +2 a turn.
    const aim = Math.min(num(form.aimTurns, 1), actor.system.attributes.perception.value);
    pool += aim + (form.scope ? 2 : 0); notes.push(t("MTA20.Combat.Note.Aimed"));
    parts.push({ label: t("MTA20.Combat.Part.Aiming"), value: aim }); if (form.scope) parts.push({ label: t("MTA20.Combat.Part.Scope"), value: 2 });
  }
  if (form.mode === "burst") { pool += 3; diff += 1; notes.push(t("MTA20.Combat.Note.Burst")); parts.push({ label: t("MTA20.Combat.Part.Burst"), value: 3 }); }
  if (form.mode === "auto") { pool += 10; diff += 2; notes.push(t("MTA20.Combat.Note.FullAuto")); parts.push({ label: t("MTA20.Combat.Part.FullAuto"), value: 10 }); }
  if (form.mode === "spray") { pool += 10; diff += 2; notes.push(t("MTA20.Combat.Note.Strafing")); parts.push({ label: t("MTA20.Combat.Part.Strafing"), value: 10 }); }
  // Range (M20 p. 419): 6 within the weapon's range, 4 point blank, 8 out to twice the range; a shift, so other modifiers still count.
  if (form.range === "short") { diff -= 2; notes.push(t("MTA20.Combat.Note.PointBlank")); }
  if (form.range === "long") { diff += 2; notes.push(t("MTA20.Combat.Note.LongRange")); }
  // Cover and Concealment (M20 p. 419): the target's cover, and the shooter's own position.
  const tc = MTA.targetCover.find(x => x.id === form.coverId), sc = MTA.shooterCover.find(x => x.id === form.shooterId);
  if (tc?.diff) { diff += tc.diff; notes.push(t("MTA20.Combat.Note.TargetCover", { cover: tc.label.replace(/ \(.*/, "").toLowerCase(), n: tc.diff })); }
  else if (num(form.cover)) { diff += num(form.cover); notes.push(t("MTA20.Combat.Note.TargetInCover", { n: num(form.cover) })); }
  if (sc?.diff) { diff += sc.diff; notes.push(`${sc.label.replace(/ \(.*/, "").toLowerCase()} +${sc.diff}`); }
  // A target inside a vehicle (M20 p. 459): a shot through a window is harder; otherwise the body protects them below 4 successes.
  if (form.inVehicle === "window") { diff += 3; notes.push(t("MTA20.Combat.Note.ThroughWindow")); }
  if (form.inVehicle === "slit") { diff += 5; notes.push(t("MTA20.Combat.Note.ThroughSlit")); }
  const called = num(form.called);
  if (called) { diff += called; notes.push(t("MTA20.Combat.Note.CalledShot", { n: called })); }
  // Magick enhances violence (M20 p. 414): the waiting bonus from an Effect.
  const boost = form.useBoost ? (data.boostAttack?.n ?? 0) : 0;
  if (boost) { diff = Math.max(2, diff - boost); notes.push(t("MTA20.Roll.MagickBoostNote", { n: boost })); }
  if (opts.focusOf) notes.push(t("MTA20.Combat.Note.FocusFor", { name: opts.focusOf }));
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
  // The attack's sound for everyone: the weapon's own, or its kind's.
  if (r) {
    const CS = await import("../apps/combat-sound.mjs");
    CS.combatSound(CS.attackSlot({ kind: w.kind, damageType: doType ?? w.damage?.type, base: w.damage?.base, clip: w.clip, doStrike: useDo }), { weapon: weapon.uuid ?? "" });
  }
  // Violence enhances magick (M20 p. 414): this act's successes lower the next casting's difficulty.
  if (form.powerMagick && r.successes > 0 && !r.botch) {
    await setBoost(actor, "boostMagick", r.successes, weapon.name);
    await appendToMessage(r.message, `<p class="mta-good">${t("MTA20.Combat.ViolenceEnhances", { name: actor.name, n: Math.min(3, r.successes) })}</p>`);
  }
  // A hit needs the successes the roll asked for (outcome counts "successes needed"); a shortfall is a miss.
  if (r.outcome === "success" && r.successes > 0) {
    // After-effects of the hit itself: the weapon on its wielder, the target's armour on a melee striker.
    import("./status-resist.mjs").then(SR => SR.afterHit({ attacker: actor, weapon, targets: targetDocs.map(x => x.uuid) })).catch(err => console.warn("mta20 | after hit", err));
    const dmg = damagePool(actor, weapon, r.successes, called);
    if (doType) dmg.type = doType;
    let extra = targets.length ? `<p class="mta-note">${t(targets.length > 1 ? "MTA20.Combat.TargetsOther" : "MTA20.Combat.TargetsOne", { names: targetDocs.map(x => x.name).join(", ") })}</p>` : "";
    if (form.inVehicle === "inside") extra += r.successes >= 4
      ? `<p class="mta-note">${t("MTA20.Combat.InsideVehicle.Through", { n: r.successes })}</p>`
      : `<p class="mta-warn">${t("MTA20.Combat.InsideVehicle.Stopped")}</p>`;
    const defend = defenceButtons(targets, DEFENCE_BY_KIND[w.kind] ?? ["dodge"],
      { attack: r.message.id, actor: actor.uuid, weapon: weapon.uuid ?? "", wdmg: JSON.stringify(w.damage), successes: r.successes, called, label: weapon.name, kind: "attack" }, w.kind);
    const mv = opts.maneuver ? maneuverAfterHit(opts.maneuver, targets, { successes: r.successes, attacker: actor.getActiveTokens?.()[0]?.document?.uuid ?? actor.uuid }) : { html: "", buttons: [] };
    // A maneuver that does no damage (a sweep) gets no damage button, only its effect.
    await appendToMessage(r.message, extra + mv.html, [...defend, ...mv.buttons, ...(w.damage?.none ? [] : [{
      action: "damage", label: t(defend.length ? "MTA20.Combat.RollDamageUndefended" : "MTA20.Combat.RollDamage", { pool: dmg.pool, type: dmgWord(dmg.type) }), icon: "fa-solid fa-droplet",
      data: { actor: actor.uuid, pool: dmg.pool, type: dmg.type, label: weapon.name, targets: targets.join(","), auto: dmg.auto, breakdown: dmg.breakdown, exchange: r.message.id, onhit: packOnHit(w) }
    }])]);
  }
  // A missed Tackle still sends the attacker sprawling unless they keep their feet (M20 p. 421, note 4).
  if (!(r.outcome === "success" && r.successes > 0) && opts.maneuver?.selfFall) {
    const me = actor.getActiveTokens?.()[0]?.document?.uuid ?? actor.uuid;
    await appendToMessage(r.message, "", [{ action: "setStatus", label: t("MTA20.Combat.ManeuverText.SelfFall"), icon: "fa-solid fa-person-falling-burst",
      data: { status: opts.maneuver.effect, targets: me, resist: opts.maneuver.resist ?? "", difficulty: opts.maneuver.selfFall, source: opts.maneuver.label ?? "" } }]);
  }
  if (w.kind === "ranged" && w.clip > 0) {
    const have = weapon.system.ammo;
    const used = form.mode === "burst" ? 3 : form.mode === "auto" || form.mode === "spray" ? have : 1;
    await weapon.update({ "system.ammo": Math.max(0, have - used) });
  }
  return r;
  };
  if (toTray) return Turn.add(actor, { label: weapon.name, detail: `${t("MTA20.Roll.DiceDifficulty", { dice: full, difficulty: diff })}${notes.length ? " · " + notes.join(", ") : ""}`, full, kind: "attack", willpower: !!form.willpower, exec });
  return exec();
}

/**
 * Which defences work against a weapon (M20 p. 411): anything can be dodged; a bare-handed attack can be blocked
 * or parried; a melee weapon can be parried, or blocked by someone armoured or otherwise able to take the blow;
 * thrown and ranged attacks can only be dodged.
 */
const DEFENCE_BY_KIND = { brawl: ["dodge", "block", "parry"], melee: ["dodge", "parry", "block"], thrown: ["dodge"], ranged: ["dodge"] };

/** Buttons for the targets' reserved defences against this attack or Effect. */
export function defenceButtons(targets, allowed, data, weaponKind = "") {
  const out = [];
  for (const uuid of targets) {
    const doc = fromUuidSync(uuid);
    const actor = doc?.actor ?? doc;
    if (!actor) continue;
    // Blinded (M20 p. 416): no dodge, block or parry.
    if (actor.statuses?.has?.("blind") || doc?.hasStatusEffect?.("blind")) { if (allowed.some(a => a !== "countermagick")) continue; }
    // Countering an Effect needs a Sphere it uses, unless the dice are a counter-Wonder's: its Prime counters any Sphere.
    const gadget = Turn.defencesFor(actor).countermagick?.wonder;
    // Night-Folk counter by their nature, any Sphere (M20 p. 546), but never an immediate-damage attack (a physical Effect).
    const offered = Turn.offeredDefences(actor, allowed).filter(d => d.type !== "countermagick" || (d.nightFolk ? !data.phys : (!data.spheres || gadget
      || data.spheres.split(",").some(k => (actor.system.spheres?.[k]?.value ?? 0) > 0))));
    // Nothing reserved in a fight: the target can still abort its declared action to dodge (M20 p. 411).
    if (!offered.length && allowed.includes("dodge") && game.combat?.started && actor.type !== "spirit" && Turn.canAbort(actor))
      out.push({ action: "defend", label: t("MTA20.Combat.Defend.AbortDodge", { name: doc.name ?? actor.name }), icon: "fa-solid fa-person-running", cls: "mta-defend",
        tooltip: t("MTA20.Combat.Defend.AbortDodgeTooltip"), data: { ...data, target: uuid, type: "dodge", wkind: weaponKind } });
    for (const d of offered) out.push({
      action: "defend", label: `${doc.name ?? actor.name}: ${d.label} (${d.dice})`, icon: d.icon, cls: "mta-defend",
      tooltip: d.type === "block" && weaponKind === "melee"
        ? (doRating(actor) ? t("MTA20.Combat.Defend.DoBlockTooltip")
          : t("MTA20.Combat.Defend.BareBlockTooltip")) : t("MTA20.Combat.Defend.RollReservedTooltip", { name: doc.name ?? actor.name, defence: d.label.toLowerCase() }),
      data: { ...data, target: uuid, type: d.type, wkind: weaponKind }
    });
  }
  return out;
}

/** Damage dice: weapon damage (+ Strength) + extra attack successes beyond the first (M20 p. 412). */
export function damagePool(actor, weapon, attackSuccesses, called = 0) {
  const w = weapon.system;
  const parts = [w.damage.strength ? { label: t("MTA20.Combat.Part.Strength"), value: actor.system.attributes.strength.value } : null,
    { label: weapon.name, value: w.damage.base },
    attackSuccesses > 1 ? { label: t("MTA20.Combat.Part.ExtraSuccesses"), value: attackSuccesses - 1 } : null,
    // Called shots add damage dice equal to the difficulty increase (M20 p. 418).
    called ? { label: t("MTA20.Combat.Part.CalledShot"), value: called } : null].filter(Boolean);
  const pool = parts.reduce((t, p) => t + p.value, 0);
  return { pool, type: w.damage.type, auto: 0, parts, breakdown: poolBreakdown(parts, pool) };
}

/** Roll damage dice (difficulty 6, 1s ignored, after the adjust window) and offer to apply it. */
/** Roll damage; `direct` (the co-GM) rolls the pool as the rules give it, without the adjustment window. */
export async function rollDamage({ actor, pool, type = "lethal", label = t("MTA20.Combat.Damage.DefaultLabel"), targets = [], auto = 0, breakdown = "", exchange = "", direct = false, onHit = "", noArmour = false }) {
  const who = targets.map(u => fromUuidSync(u)?.name).filter(Boolean).join(", ");
  const source = actor?.name && !label.startsWith(actor.name) ? t("MTA20.Combat.Damage.Source", { name: actor.name, label }) : label;
  // Items and Storyteller modifiers that add to damage: their dice in the pool, named in the breakdown.
  const ex = actor ? await extraFor(actor, { kind: "damage" }) : { dice: 0, diff: 0, parts: [] };
  if (ex.dice) { pool = Math.max(0, pool + ex.dice); breakdown = [breakdown, ...ex.parts.map(p => `${p.label} ${p.value > 0 ? "+" : ""}${p.value}`)].filter(Boolean).join(" + "); }
  const dmgDiff = Math.max(2, 6 + ex.diff);
  const adj = direct ? { pool, difficulty: dmgDiff, auto, needed: 1, note: "" } : await adjustRoll({ actor, label: t("MTA20.Combat.Damage.Title", { label }), pool, auto, breakdown, difficulty: dmgDiff, button: "MTA20.Combat.Damage.RollButton",
    hint: t(who ? "MTA20.Combat.Damage.HintTo" : "MTA20.Combat.Damage.Hint", { type: MTA.damageTypes[type] ?? type, who }) });
  if (!adj) return null;
  if (adj.pool !== pool) breakdown = `${breakdown ? breakdown + " → " : ""}${t("MTA20.Combat.Damage.AdjustedTo", { n: adj.pool })}`;
  ({ pool, auto } = adj);
  const r = await rollPool({
    actor, title: t("MTA20.Combat.Damage.Title", { label }), subtitle: `${source}${who ? ` → ${who}` : ""} · ${t("MTA20.Roll.DiceNote", { n: pool })} · ${MTA.damageTypes[type] ?? type}${adj.note ? ` · ${adj.note}` : ""}`, kind: "damage",
    pool, difficulty: adj.difficulty, ignoreOnes: true, autoSuccesses: auto, breakdown, flags: { damage: true, type, ...(exchange ? { exchange } : {}) }
  });
  if (r.successes > 0) {
    await appendToMessage(r.message, "", [
      { action: "apply", label: who ? t("MTA20.Combat.Apply.SoakTo", { who }) : t("MTA20.Combat.Apply.Soak"), icon: "fa-solid fa-shield-halved", tooltip: t("MTA20.Combat.Apply.SoakTooltip"),
        data: { amount: r.successes, type, targets: targets.join(","), soak: 1, source, exchange, onhit: onHit, ...(noArmour ? { noarmour: 1 } : {}) } },
      { action: "apply", label: t("MTA20.Combat.Apply.NoSoak"), icon: "fa-solid fa-heart-crack", data: { amount: r.successes, type, targets: targets.join(","), soak: 0, source, exchange, onhit: onHit } }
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
  if (actor.type === "spirit") return [{ label: t("MTA20.Roll.Trait.Willpower"), value: s.willpower.value }, bonus ? { label: t("MTA20.Combat.Soak.Bonus"), value: bonus } : null].filter(Boolean);
  // Armour stops the damage types its Soaks setting covers; ordinary armour stops bashing and lethal.
  // Against aggravated damage, ordinary armour still counts if the character can soak aggravated; padding never does.
  const ARMOUR_RANK = { bashing: 1, lethal: 2, aggravated: 3 };
  const armour = actor.items.filter(i => i.type === "armor" && i.system.equipped && i.system.rating).map(i => {
    const rank = ARMOUR_RANK[i.system.soaks] ?? 2;
    const stops = rank >= ARMOUR_RANK[type] || (type === "aggravated" && s.soak.aggravated && rank >= 2);
    return stops ? { label: t("MTA20.Combat.Soak.Armour", { name: i.name }), value: i.system.rating, armour: true }
      : { label: t("MTA20.Combat.Soak.ArmourDoesntStop", { name: i.name, type: dmgWord(type) }), value: 0, keep: true, note: true };
  });
  const stamina = type === "bashing" || (type === "lethal" && s.soak.lethal) || s.soak.aggravated ? [{ label: t("MTA20.Combat.Soak.Stamina"), value: s.attributes.stamina.value }]
    : cinematicSoak(actor, type) ? [{ label: t("MTA20.Combat.Soak.StaminaCinematic"), value: s.attributes.stamina.value }]
    : [{ label: t("MTA20.Combat.Soak.StaminaDoesntSoak", { type: dmgWord(type) }), value: 0, keep: true, note: true }];
  if (type === "aggravated" && !s.soak.aggravated) return [...armour, bonus ? { label: t("MTA20.Combat.Soak.Bonus"), value: bonus } : null].filter(Boolean);
  return [...stamina, ...armour, bonus ? { label: t("MTA20.Combat.Soak.Bonus"), value: bonus } : null].filter(Boolean);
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
export async function soakAndApply(actor, amount, type, { soak = true, source = "", exchange = "", rage = false, psychic = false, onHit = "", direct = false, armorHalf = false, noArmour = false } = {}) {
  let soaked = 0;
  const from = source ? ` ${t("MTA20.Combat.Soak.FromSource", { source })}` : "";
  const word = dmgWord(type);
  if (soak) {
    // A spirit's Rage against a mage (M20 p. 417): soak with the Spirit Sphere at 6, or with Arete/Avatar at 8.
    const spiritSoak = rage && actor.type === "mage";
    const sph = spiritSoak ? (actor.system.spheres?.spirit?.value ?? 0) : 0;
    let partsFor = psychic ? [{ label: t("MTA20.Combat.Soak.WillpowerPsychic"), value: actor.system.willpower?.value ?? 0 }] : spiritSoak ? [sph ? { label: t("MTA20.Combat.Soak.SpiritSphere"), value: sph } : { label: t("MTA20.Combat.Soak.AreteAvatar"), value: actor.system.effectiveArete ?? actor.system.arete ?? 0 }] : soakParts(actor, type);
    // A fall: armour counts half its rating, rounded down (M20 p. 440).
    if (armorHalf) partsFor = partsFor.map(p => p.armour ? { ...p, value: Math.floor(p.value / 2), label: t("MTA20.Combat.Soak.ArmourHalf", { label: p.label }) } : p);
    // The Burn: armour doesn't help against lethal or aggravated Burn (M20 p. 551); other protection still can.
    if (noArmour) partsFor = partsFor.map(p => p.armour ? { ...p, value: 0, label: t("MTA20.Combat.Soak.ArmourNoBurn", { label: p.label }) } : p);
    // Items and Storyteller modifiers that add to soak (a shield, a hardened coat): their dice in the pool, by name.
    const ex = await extraFor(actor, { kind: "soak" });
    const partsAll = [...partsFor, ...ex.parts];
    const base = Math.max(0, (spiritSoak || psychic ? partsFor[0].value : partsFor.reduce((n, p) => n + (p.value ?? 0), 0)) + ex.dice);
    const soakDiff = Math.max(2, (spiritSoak ? (sph ? 6 : 8) : cinematicSoak(actor, type) ? 8 : 6) + ex.diff);
    // The adjust window opens even with no soak dice, so an ad hoc effect (a ward, Life magick) can still add some.
    // direct: no adjust window (the co-GM soaking for an NPC): the pool and difficulty as they stand.
    const adj = direct ? { pool: base, difficulty: soakDiff, auto: 0, note: "" } : await adjustRoll({ actor, label: t("MTA20.Combat.Soak.Label"), pool: base, breakdown: poolBreakdown(partsAll, base), button: "MTA20.Combat.Soak.Label",
      difficulty: soakDiff,
      hint: t(source ? "MTA20.Combat.Soak.HintFrom" : "MTA20.Combat.Soak.Hint", { amount, type: word, source }) });
    if (!adj) return null;
    const pool = adj.pool;
    if (pool > 0 || adj.auto > 0) {
      const parts = [...partsAll, pool !== base ? { label: t("MTA20.Combat.Part.Adjusted"), value: pool - base } : null].filter(Boolean);
      const r = await rollPool({ actor, title: t("MTA20.Combat.Soak.Label"), subtitle: `${t(source ? "MTA20.Combat.Soak.SubtitleFrom" : "MTA20.Combat.Soak.Subtitle", { pool, amount, type: word, source })}${adj.note ? ` · ${adj.note}` : ""}`, kind: "soak", pool,
        difficulty: adj.difficulty, ignoreOnes: true, autoSuccesses: adj.auto, parts, flags: exchange ? { exchange } : {} });
      soaked = r.successes;
    } else {
      await ChatMessage.implementation.create({
        speaker: ChatMessage.implementation.getSpeaker({ actor }),
        content: `<div class="mta-card mta-soak"><p>${t(source ? "MTA20.Combat.Soak.CannotFrom" : "MTA20.Combat.Soak.Cannot", { name: actor.name, type: word, source: foundry.utils.escapeHTML(source) })}</p></div>`,
        flags: { mta20: { kind: "soak", ...(exchange ? { exchange } : {}) } }
      }, messageOptions());
    }
  }
  const taken = Math.max(0, amount - soaked);
  {
    // Armour with a sound of its own plays it when it turns a blow aside (there's no generic armour sound).
    const CS = await import("../apps/combat-sound.mjs");
    const armoured = actor.items?.some(i => i.type === "armor" && i.system.equipped && i.system.rating);
    if (taken <= 0 && soak && soaked > 0 && armoured) {
      // Armour with a sound of its own plays that.
      const own = actor.items.find(i => i.type === "armor" && i.system.equipped && i.system.rating && CS.hasOwnSound(i));
      if (own) CS.itemSound(own);
    }
  }
  const detail = `${from}${soak ? ` ${t("MTA20.Combat.Soak.DetailSoaked", { amount, soaked })}` : ""}`;
  if (taken > 0) await actor.applyDamage(taken, type, { detail, exchange });
  // The weapon's after-effect (a sedative dart, a stun baton): only a hit that gets through soak leaves it, after the wound;
  // the victim may resist it first (status-resist.mjs).
  if (taken > 0 && onHit) {
    const CS = await import("../apps/combat-sound.mjs");
    const SR = await import("./status-resist.mjs");
    const o = SR.unpackOnHit(onHit);
    if (CS.ON_HIT.includes(o.status)) await SR.offerStatus(actor, o.status, { resist: o.resist, difficulty: o.difficulty, source, exchange, delivery: o.delivery });
  }
  // A blow that lands (wounding or soaked) sets off armour that affects its own wearer.
  if (amount > 0 && source) { const SR = await import("./status-resist.mjs"); await SR.wearerStruck(actor, { exchange }); }
  // One blow that does at least the victim's Stamina in damage stuns them until the end of the next turn (M20 p. 417).
  const stamina = actor.system.attributes?.stamina?.value ?? 0;
  // (Not for someone the blow put out of action: stunned says nothing more then.)
  if (taken > 0 && stamina && taken >= stamina && actor.type !== "spirit" && !((actor.system.health?.penalty ?? 0) <= -99)) {
    const tok = actor.getActiveTokens?.()[0];
    if (tok && !tok.document.hasStatusEffect?.("stun")) await tok.actor?.toggleStatusEffect?.("stun", { active: true }).catch(() => {});
    // Stunned again while still stunned: the new stun runs from this round (M20 p. 416).
    else if (tok && game.combat?.started && tok.actor?.getFlag?.("mta20", "stunTurn")) await tok.actor.setFlag("mta20", "stunTurn", { ...tok.actor.getFlag("mta20", "stunTurn"), round: game.combat.round }).catch(() => {});
    await actor._postHealthNote?.(t("MTA20.Combat.Soak.StunnedNote", { taken, stamina }), { exchange });
  }
  else if (soak && taken <= 0) await actor._postHealthNote(t(source ? "MTA20.Combat.Soak.SoaksAllFrom" : "MTA20.Combat.Soak.SoaksAll", { amount, type: word, source: foundry.utils.escapeHTML(source) }), { exchange });
  return taken;
}

/** Spirit attack: roll Rage (difficulty 6); each success is one health level (M20 p. 417). */
export async function rollRage(actor) {
  const targets = [...game.user.targets].map(t => t.document.uuid);
  const rage = actor.system.rage.value;
  const adj = await adjustRoll({ actor, label: t("MTA20.Combat.Rage.Title"), pool: rage, breakdown: `${t("MTA20.Roll.Trait.Rage")} ${rage}`, button: "MTA20.Combat.Damage.RollButton", hint: t("MTA20.Combat.Rage.Hint") });
  if (!adj) return null;
  const r = await rollPool({ actor, title: t("MTA20.Combat.Rage.Title"), subtitle: `${t("MTA20.Roll.DiceNote", { n: adj.pool })}${adj.note ? ` · ${adj.note}` : ""}`, kind: "damage", pool: adj.pool, difficulty: adj.difficulty,
    ignoreOnes: true, autoSuccesses: adj.auto, parts: [{ label: t("MTA20.Roll.Trait.Rage"), value: rage }, adj.pool !== rage ? { label: t("MTA20.Combat.Part.Adjusted"), value: adj.pool - rage } : null].filter(Boolean) });
  if (r.successes > 0) await appendToMessage(r.message, `<p class="mta-hint">${t("MTA20.Combat.Rage.MageSoakHint")}</p>`, [
    { action: "apply", label: t("MTA20.Combat.Apply.Soak"), icon: "fa-solid fa-shield-halved", data: { amount: r.successes, type: "lethal", targets: targets.join(","), soak: 1, source: t("MTA20.Combat.Rage.Source", { name: actor.name }), rage: 1 } },
    { action: "apply", label: t("MTA20.Combat.Apply.NoSoak"), icon: "fa-solid fa-heart-crack", data: { amount: r.successes, type: "lethal", targets: targets.join(","), soak: 0, source: t("MTA20.Combat.Rage.Source", { name: actor.name }) } }
  ]);
  return r;
}

/** Generic damage prompt from the health panel. */
export async function promptDamage(actor) {
  const form = await formDialog({ title: t("MTA20.Combat.TakeDamage.Title", { name: actor.name }), template: "dialog/damage.hbs", data: { types: MTA.damageTypes }, label: "MTA20.Common.Apply", icon: "fa-solid fa-heart-crack", width: 360 });
  if (!form) return;
  const amount = Math.max(0, num(form.amount));
  if (!amount) return;
  if (form.mode === "heal") return actor.healDamage(amount, form.type);
  return soakAndApply(actor, amount, form.type, { soak: !!form.soak });
}

/**
 * A target rolls a reserved defence against an attack card, and a new card shows what is left of the attack:
 * each defence success removes one attack success (M20 p. 411). A hit that survives gets a damage button
 * whose pool counts only the successes left.
 */
export async function onDefend(b, attacker, { auto = false, abort = "" } = {}) {
  const doc = await fromUuid(b.target);
  const defender = doc?.actor ?? doc;
  if (!defender) return ui.notifications.warn(t("MTA20.Combat.Defend.TargetGone"));
  if (!defender.isOwner) return ui.notifications.warn(t("MTA20.Combat.Defend.OwnerOnly", { name: defender.name }));
  const done = defender.flags?.mta20?.defended ?? [];
  if (done.includes(b.attack)) return ui.notifications.warn(t("MTA20.Combat.Defend.Already", { name: defender.name }));
  const r = await Turn.useDefence(defender, b.type, { auto, abort, against: attacker?.name ? t("MTA20.Combat.Damage.Source", { name: attacker.name, label: b.label }) : b.label,
    ...(b.arete !== undefined && b.arete !== "" ? { attackerArete: Number(b.arete) } : {}) });
  if (!r) return;
  await defender.update({ "flags.mta20.defended": [...done, b.attack].slice(-30) }, { render: false });
  if (r.message?.isOwner) await r.message.update({ "flags.mta20.exchange": b.attack });
  const label = Turn.defencesFor(defender)[b.type]?.label ?? b.type;
  const attackHits = num(b.successes);
  // A defence that falls short of its successes needed (or botches) blocks nothing.
  const blocked = r.botch || r.outcome !== "success" ? 0 : r.successes;
  const left = Math.max(0, attackHits - blocked);
  const plural = n => t(n === 1 ? "MTA20.Combat.Defend.SuccessesOne" : "MTA20.Combat.Defend.SuccessesOther", { n });
  const magick = b.kind === "magick";
  const name = doc.name ?? defender.name;
  const lines = [`<li><b>${foundry.utils.escapeHTML(b.label)}</b>: ${plural(attackHits)} − ${label} ${blocked}${r.botch ? ` ${t("MTA20.Combat.Defend.Botched")}` : ""} = <b>${plural(left)}</b></li>`];
  const buttons = [];
  if (left <= 0) lines.push(`<li class="mta-good">${t(magick ? "MTA20.Combat.Defend.Unravels" : "MTA20.Combat.Defend.Avoids", { name })}</li>`);
  // Rebound (M20 p. 411): a weapon parry that beats a bare-handed attack hits back.
  if (b.type === "parry" && b.wkind === "brawl" && blocked > attackHits) {
    const blade = defender.items.find(i => i.type === "weapon" && i.system.kind === "melee" && i.system.equipped !== false);
    if (blade && attacker) {
      const dmg = damagePool(defender, blade, 1 + (blocked - attackHits));
      lines.push(`<li class="mta-good">${t("MTA20.Combat.Defend.Rebound", { name, weapon: foundry.utils.escapeHTML(blade.name) })}</li>`);
      buttons.push({ action: "damage", label: t("MTA20.Combat.Defend.ReboundDamage", { pool: dmg.pool, type: dmgWord(dmg.type) }), icon: "fa-solid fa-reply", data: { actor: defender.uuid, pool: dmg.pool, type: dmg.type, label: t("MTA20.Combat.Defend.ReboundLabel", { weapon: blade.name }), targets: attacker.getActiveTokens?.()[0]?.document?.uuid ?? attacker.uuid, auto: dmg.auto, breakdown: dmg.breakdown, exchange: b.attack } });
    }
  }
  // Every success cancelled: nothing more to say or roll.
  else if (left <= 0) { /* avoided or unravelled (said above) */ }
  // Short of the successes the Effect needed, it fizzles completely (M20 p. 545).
  else if (magick && left < (Number(b.needed) || 1)) lines.push(`<li class="mta-good">${t("MTA20.Combat.Defend.Fizzles", { n: left, needed: Number(b.needed) || 1 })}</li>`);
  else if (magick) {
    lines.push(`<li class="mta-paradox">${t("MTA20.Combat.Defend.EffectHolds", { name, successes: plural(left) })}</li>`);
    // Damage from the successes left (M20 pp. 502-504): the same button as the casting's, counting only what got through.
    // (Forces adds a success to damage, M20 p. 504; a single success without it does none.)
    if (b.dmg === "1" && left + (b.forces === "1" ? 1 : 0) < 2) lines.push(`<li class="mta-note">${t("MTA20.Combat.Defend.TooFewForDamage")}</li>`);
    if (b.dmg === "1" && left + (b.forces === "1" ? 1 : 0) >= 2) buttons.push({ action: "magickDamage", label: t(left === 1 ? "MTA20.Combat.Defend.DamageLeftOne" : "MTA20.Combat.Defend.DamageLeft", { n: left }), icon: "fa-solid fa-burst",
      data: { actor: attacker?.uuid ?? "", successes: left, forces: b.forces ?? "0", mindOnly: b.mindOnly ?? "0", aggr: b.aggr ?? "0", targets: b.target, label: b.label } });
  }
  else {
    lines.push(`<li class="mta-paradox">${t("MTA20.Combat.Defend.StillHit", { name })}</li>`);
    let weapon = b.weapon ? await fromUuid(b.weapon).catch(() => null) : null;
    if (!weapon && b.wdmg) weapon = { name: b.label, system: { damage: JSON.parse(b.wdmg) } };
    if (weapon?.system?.damage?.none) lines.push(`<li class="mta-note">${t("MTA20.Combat.Defend.KnocksDown", { name })}</li>`);
    else if (weapon && attacker) {
      const dmg = damagePool(attacker, weapon, left, num(b.called));
      buttons.push({ action: "damage", label: t("MTA20.Combat.RollDamage", { pool: dmg.pool, type: dmgWord(dmg.type) }), icon: "fa-solid fa-droplet",
        data: { actor: attacker.uuid, pool: dmg.pool, type: dmg.type, label: weapon.name, targets: b.target, auto: dmg.auto, breakdown: dmg.breakdown, exchange: b.attack, onhit: packOnHit(weapon.system) } });
    }
  }
  const what = foundry.utils.escapeHTML(attacker?.name ? t("MTA20.Combat.Damage.Source", { name: attacker.name, label: b.label }) : b.label);
  const title = t("MTA20.Combat.Defend.Title", { what, name: foundry.utils.escapeHTML(name), defence: label.toLowerCase() });
  await ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor: attacker ?? defender }),
    content: `<div class="mta-card mta-roll mta-defence-result ${left ? "success" : "failure"}"><header class="mta-card-head">${attacker?.img ? `<img src="${attacker.img}" alt=""/>` : ""}<div><h3>${title}</h3><div class="mta-card-sub">${t("MTA20.Combat.Defend.After")}</div></div></header>`
      + `<ul class="mta-card-lines">${lines.join("")}</ul>${buttons.length ? `<div class="mta-card-buttons">${buttonsHtml(buttons)}</div>` : ""}<div class="mta-extra"></div></div>`,
    flags: { mta20: { kind: "defence", successes: left, attack: b.attack, exchange: b.attack, defence: { type: label, who: name, hits: attackHits, blocked, left, magick, botch: !!r.botch } } }
  }, messageOptions());
}
