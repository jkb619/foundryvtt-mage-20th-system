/**
 * Primium: innate countermagick (M20 p. 545, "Innate Countermagick": it "automatically provides a countermagick roll" and
 * takes no action). Primium Countermeasures (M20 p. 659) buy 2-5 dice; NPCs list it as "Countermagick: N dice of Primium".
 * Here an item carries the dice (armour, a Wonder, gear such as an implant: system.primium); the bearer rolls the highest.
 * When an Effect lands on the bearer its dice are rolled by themselves at the countermagick difficulty the book suggests,
 * 7 (p. 545), and each success takes one of the Effect's away; below the successes it needed, the Effect fizzles.
 * The book doesn't say whether it also stops an Effect the bearer welcomes: as written ("automatically"), it rolls against
 * any Effect on them, and the card says that's the Storyteller's call. Only a Technocrat in good standing may have it
 * (p. 659): the item sheet says so, without stopping anyone.
 */
import { t } from "../i18n.mjs";

export const PRIMIUM_DIFFICULTY = 7;
/** The bearer's Primium dice: the highest any of their items carries. */
export const primiumDice = actor => Math.max(0, ...(actor?.items ?? []).map(i => Number(i.system?.primium) || 0));

/** Roll the target's Primium against an Effect's successes. Returns null with no Primium, else { dice, cancelled, left, fizzles }. */
export async function rollPrimium(target, { successes, needed = 1, title = "" } = {}) {
  const dice = primiumDice(target);
  if (!dice) return null;
  const { rollPool } = await import("./pool.mjs");
  const r = await rollPool({ actor: target, title: t("MTA20.Primium.Roll", { name: target.name }), subtitle: title, kind: "defence", pool: dice, difficulty: PRIMIUM_DIFFICULTY,
    parts: [{ label: t("MTA20.Primium.Dice"), value: dice }], flags: { primium: true } });
  const cancelled = Math.max(0, r.successes), left = Math.max(0, successes - cancelled);
  return { dice, cancelled, left, fizzles: left < Math.max(1, needed), message: r.message };
}
