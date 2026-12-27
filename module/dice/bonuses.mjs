/**
 * Bonuses that apply to one kind of roll: an item's own ("Ghost-step charm: +2 dice to dodge, in a fight") and the
 * Storyteller's scoped modifiers ("Kaede is wary: +1 die to dodge, this scene").
 *
 * A roll says what it is with a context: { kind, defence?, weapon?, traits? }
 *   kind: "trait" (a plain roll), "initiative" (a bonus adds to the rating, dice or not), "attack", "defence", "cast", "soak", "damage", "resistStatus", "resistMind"
 *   defence: "dodge" | "block" | "parry" | "countermagick"; weapon: "melee" | "brawl" | "ranged"; traits: the rolled keys.
 * A bonus says what it applies to (APPLIES, or "trait:<name>"), and matches() decides. A roll with no context only
 * takes bonuses that apply to all rolls, so nothing lands where it wasn't meant to.
 * Item bonuses show in the Conditions box like any other line (named after the item, ticked, removable); soak and
 * damage, which have no Conditions box, add them to the pool and show them in its breakdown.
 */
import { MTA } from "../config.mjs";
import { t } from "../i18n.mjs";

export const APPLIES = ["all", "initiative", "attack", "attack.melee", "attack.ranged", "damage", "dodge", "block", "parry", "countermagick", "soak", "cast", "resist.status", "resist.mind"];
export const WHEN = ["always", "equipped", "fight"];
const traitNames = () => [...Object.values(MTA.attributes).flat(), ...Object.values(MTA.abilities).flat()];

/** The "Applies to" choices for a select: the kinds of roll, then each Attribute and Ability. */
export function appliesChoices() {
  const key = k => `MTA20.Bonus.Applies.${k.replace(".", "_")}`;   // (language keys can't hold dots)
  const kinds = APPLIES.map(k => ({ value: k, label: t(key(k)) }));
  const traits = traitNames().map(k => ({ value: `trait:${k}`, label: t("MTA20.Bonus.Applies.trait", { name: MTA.attributeLabels[k] ?? MTA.abilityLabels[k] ?? k }) }));
  return [...kinds, ...traits];
}
export const appliesLabel = a => a?.startsWith?.("trait:")
  ? t("MTA20.Bonus.Applies.trait", { name: MTA.attributeLabels[a.slice(6)] ?? MTA.abilityLabels[a.slice(6)] ?? a.slice(6) })
  : t(`MTA20.Bonus.Applies.${(APPLIES.includes(a) ? a : "all").replace(".", "_")}`);

/** Casting takes no extra dice: gear doesn't raise Arete (M20: tools, foci and Wonders change the difficulty, or a Wonder
 *  rolls its own Arete). A dice bonus meant for casting becomes the same help as difficulty: +1 die -> -1 difficulty. */
export function castAsDiff(b) {
  if (b?.applies === "cast" && b.kind !== "diff") return { ...b, kind: "diff", value: -(Number(b.value) || 0) };
  return b;
}

/** A checked "applies to" from outside (the AI, a chat command): a known kind or trait, else null. */
export function validApplies(a) {
  const v = String(a ?? "all").trim();
  if (APPLIES.includes(v)) return v;
  if (v.startsWith("trait:")) { const n = v.slice(6).toLowerCase().replace(/\s+/g, ""); return traitNames().includes(n) ? `trait:${n}` : null; }
  return null;
}

/** Does a bonus for `applies` count on a roll with this context? */
export function matches(applies = "all", ctx = null) {
  if (!applies || applies === "all") return true;
  if (!ctx) return false;
  if (applies.startsWith("trait:")) { const n = applies.slice(6); return (ctx.traits ?? []).some(k => String(k ?? "").split(".").pop() === n); }
  switch (applies) {
    case "attack": return ctx.kind === "attack";
    case "attack.melee": return ctx.kind === "attack" && ["melee", "brawl"].includes(ctx.weapon);
    case "attack.ranged": return ctx.kind === "attack" && ctx.weapon === "ranged";
    case "dodge": case "block": case "parry": case "countermagick": return ctx.kind === "defence" && ctx.defence === applies;
    case "resist.status": return ctx.kind === "resistStatus";
    case "resist.mind": return ctx.kind === "resistMind";
    default: return ctx.kind === applies;   // damage, soak, cast
  }
}

/** Is an item's bonus in force now (always, while equipped, or only in a fight it's in)? */
function inForce(actor, item, when) {
  if (when === "equipped") return item.system?.equipped !== false;
  // In a fight from the moment it's set up, so a fight-only bonus counts on the initiative roll too.
  if (when === "fight") return !!game.combat && game.combat.combatants.some(c => c.actor?.uuid === actor.uuid || c.actorId === actor.id);
  return true;
}

/** The bonuses an actor's items give this roll, as rows for the Conditions box. */
export function itemBonuses(actor, ctx = null) {
  const out = [];
  for (const item of actor?.items ?? []) {
    (item.system?.bonuses ?? []).forEach((b, i) => {
      if (!b || !Number(b.value) || !matches(b.applies, ctx) || !inForce(actor, item, b.when)) return;
      if (ctx?.kind === "cast" && b.kind !== "diff") return;   // an item's dice never go into the Arete pool (an "all rolls" one included)
      out.push({ id: `item:${item.id}:${i}`, label: t("MTA20.Bonus.CondLabel", { item: item.name, applies: appliesLabel(b.applies) }), kind: b.kind === "diff" ? "diff" : "dice",
        value: Number(b.value), auto: true, item: item.id, hint: t("MTA20.Bonus.CondHint") });
    });
  }
  return out;
}

/** What an actor adds to its initiative rating: item bonuses and the Storyteller's modifiers for initiative (M20 p. 399 has
 *  no difficulty here, so dice and difficulty bonuses alike add points). Synchronous, for getRollData. */
export function initiativeBonus(actor, storyteller = []) {
  const rows = [...storyteller.filter(r => r.applies === "initiative"), ...itemBonuses(actor, { kind: "initiative" })];
  return { total: rows.reduce((n, r) => n + r.value, 0), parts: rows.map(r => ({ label: r.label, value: r.value })) };
}

/** For rolls without a Conditions box (soak, damage): the extra dice and difficulty, and the parts to show. */
export async function extraFor(actor, ctx) {
  const { storytellerConditions } = await import("./st-mods.mjs");
  const rows = [...storytellerConditions(actor, ctx).filter(r => r.applies && r.applies !== "all"), ...itemBonuses(actor, ctx)];
  const dice = rows.filter(r => r.kind === "dice").reduce((n, r) => n + r.value, 0);
  const diff = rows.filter(r => r.kind === "diff").reduce((n, r) => n + r.value, 0);
  return { dice, diff, parts: rows.filter(r => r.kind === "dice").map(r => ({ label: r.label, value: r.value })), notes: rows.filter(r => r.kind === "diff").map(r => `${r.label} ${r.value > 0 ? "+" : ""}${r.value} diff`) };
}
