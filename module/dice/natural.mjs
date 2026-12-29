/**
 * Natural weapons: a creature power named for a bite, claw, gore or the like rolls as an attack, and its description
 * gives the damage, so it can be used like any weapon.
 */
import { t } from "../i18n.mjs";
import { booksNow } from "../rules/books.mjs";

/**
 * Natural weapons a creature power may be named for, and the M20 hand-to-hand maneuver each uses
 * (M20 p. 448 chart; gore from Gods and Monsters p. 203): the attack is Dexterity + Brawl (Strength + Brawl to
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
export function naturalAttack(name) {
  // The gore maneuver is Gods & Monsters' (p. 203): only with that book in the library.
  const gm = booksNow().has("Gods & Monsters");
  return NATURAL_ATTACKS.find(m => (gm || m.maneuver !== "Gore") && m.re.test(String(name ?? ""))) ?? null;
}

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
/** "Str + 2 lethal", "Str bashing", "5 dice lethal": a natural weapon's damage as the attack window shows it. */
function weaponDamageText(d) {
  const type = t(`MTA20.Combat.DamageWord.${d.type}`);
  if (d.strength) return d.base ? t("MTA20.Combat.WeaponDamage.StrPlus", { base: d.base, type }) : t("MTA20.Combat.WeaponDamage.Str", { type });
  return t(d.base === 1 ? "MTA20.Combat.WeaponDamage.DiceOne" : "MTA20.Combat.WeaponDamage.DiceOther", { base: d.base, type });
}

export function powerAsWeapon(actor, power) {
  const nat = naturalAttack(power?.name);
  if (!nat || power.system?.pool) return null;
  const damage = naturalDamage(power.system?.description, actor.system?.attributes?.strength?.value ?? 0, power.name);
  if (!damage) return null;
  return { name: power.name, uuid: "", system: { kind: "brawl", attribute: nat.first === "attribute.strength" ? "strength" : "dexterity", ability: "brawl",
    difficulty: nat.difficulty, damage, damageText: weaponDamageText(damage),
    range: 0, rate: 1, clip: 0, ammo: 0, conceal: "" } };
}
