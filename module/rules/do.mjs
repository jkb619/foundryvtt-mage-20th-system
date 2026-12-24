/**
 * Do, the Akashic Way (M20 pp. 292-293, 426-430). Do is a secondary Talent: an ability item named "Do" on the sheet.
 * What the system does with it:
 *  - Unarmed attacks may roll Dexterity + Do instead of the weapon's Ability (Do is used for everything once it is
 *    higher than Martial Arts; before that, Do maneuvers use Do and Martial Arts maneuvers use Martial Arts).
 *  - Precision: general combat maneuvers (Brawl strikes) are at -1 difficulty.
 *  - Unarmed blows deal lethal damage, or bashing if the Akashic chooses (declared before the roll).
 *  - Hardened defence: an unarmed Do practitioner can block lethal Brawl and Melee attacks (not bullets).
 *  - Do is a martial-arts focus: no fast-casting penalty in a fight (M20 p. 415).
 *  - The sheet owner is warned when Do outruns the eight limbs (two dots of limb Abilities per dot of Do).
 */
import { t } from "../i18n.mjs";

const isDo = i => i.type === "ability" && /^do$/i.test(i.name.trim());

/** The actor's Do rating (0 without it). */
export function doRating(actor) { return actor?.items?.find?.(isDo)?.system.value ?? 0; }

/** The actor's Martial Arts rating. */
export function martialArts(actor) { return actor?.system?.abilities?.martialarts?.value ?? 0; }

/** Abilities that belong to the eight limbs other than Dharmamukti (M20 p. 428). Athletics counts through Tricanmarga. */
const LIMB_CORE = ["athletics", "awareness", "enigmas", "meditation", "esoterica", "medicine", "survival", "art", "craft", "etiquette",
  "academics", "cosmology", "melee", "stealth", "subterfuge"];
const LIMB_SECONDARY = /^(acrobatics|belief systems|crafts?|art|cosmology)$/i;

/** Dots in limb Abilities (core and secondary). */
export function limbDots(actor) {
  const core = LIMB_CORE.reduce((t, k) => t + (actor.system?.abilities?.[k]?.value ?? 0), 0);
  const sec = actor.items.filter(i => i.type === "ability" && !isDo(i) && LIMB_SECONDARY.test(i.name.trim())).reduce((t, i) => t + (i.system.value ?? 0), 0);
  return core + sec;
}

/** Problems with this character's Do, for a warning. */
export function doWarnings(actor) {
  const d = doRating(actor);
  if (!d) return [];
  const out = [];
  const limbs = limbDots(actor);
  if (limbs < d * 2) out.push(t("MTA20.Rules.Do.Warn.Limbs", { n: d, need: d * 2, has: limbs }));
  if (d > 2 && !game.settings.get("mta20", "doMasters")) out.push(t("MTA20.Rules.Do.Warn.Starting"));
  return out;
}

/** For the attack dialog: how Do changes an unarmed attack. Null when Do doesn't apply. */
export function doAttack(actor, weapon, abilValue) {
  const d = doRating(actor);
  if (!d || weapon.system.kind !== "brawl") return null;
  const ma = martialArts(actor);
  return {
    value: d, ma,
    // Do replaces the weapon's Ability when it is at least as good, and always once it is above Martial Arts.
    useDo: d >= abilValue || d > ma,
    // General combat maneuvers (Brawl strikes) get Do's precision; Martial Arts and Do maneuvers use their normal difficulty.
    precision: weapon.system.ability === "brawl",
    lethal: true
  };
}

export function registerDo() {
  game.settings.register("mta20", "doMasters", {
    name: "MTA20.Settings.doMasters.Name",
    hint: "MTA20.Settings.doMasters.Hint",
    scope: "world", config: false, type: Boolean, default: false
  });
  // Warn the owner when Do is raised past what the limbs and the starting limit allow.
  const check = (item, changed) => {
    const actor = item.parent;
    if (!actor || !isDo(item) || !actor.isOwner || (changed && !("system" in changed) && !("name" in changed))) return;
    for (const w of doWarnings(actor)) ui.notifications.warn(t("MTA20.Rules.Do.Warn.Named", { name: actor.name, warning: w }));
  };
  Hooks.on("createItem", (item, _o, userId) => { if (userId === game.user.id) check(item); });
  Hooks.on("updateItem", (item, changed, _o, userId) => { if (userId === game.user.id) check(item, changed); });
}

