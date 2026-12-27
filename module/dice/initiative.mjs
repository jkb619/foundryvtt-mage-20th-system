/**
 * Initiative with other traits. M20's initiative is Dexterity + Wits + 1d10 (p. 399), but the Storyteller may call for
 * another pair: Dexterity + Stealth to open from hiding, Perception + Alertness for a sentry. "Roll initiative with…"
 * (the combat tracker's right-click menu, and the sheet) picks the pair; it is kept on the combatant, so Foundry's own
 * rolls (Roll All, the co-GM, a fresh roll each turn) use it until Dexterity + Wits is picked again. The roll's formula
 * names the pair ("1d10 + 6[Dexterity + Stealth]"); items' and the Storyteller's initiative bonuses still add.
 */
import { traitChoices, resolveTrait } from "./traits.mjs";
import { t } from "../i18n.mjs";

export const DEFAULT_POOL = { first: "attribute.dexterity", second: "attribute.wits" };
const FLAG = "initPool";
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const isDefault = p => !p || (p.first === DEFAULT_POOL.first && p.second === DEFAULT_POOL.second) || (p.first === DEFAULT_POOL.second && p.second === DEFAULT_POOL.first);

/** The pair a combatant rolls with, or null for the usual roll. */
export const poolOf = combatant => { const p = combatant?.getFlag?.("mta20", FLAG); return p?.first ? p : null; };

/** A pair's rating on an actor (the two traits, plus the initiative bonuses) and its label. */
export function poolRating(actor, pool) {
  const a = resolveTrait(actor, pool.first), b = pool.second ? resolveTrait(actor, pool.second) : { label: "", value: 0 };
  const bonus = actor.getRollData().initiative?.bonus ?? 0;
  return { rating: (a.value ?? 0) + (b.value ?? 0) + bonus, label: [a.label, b.label].filter(Boolean).join(" + ") };
}

/** A combatant's initiative rating, for ties (M20 p. 400): its own pair's, or the usual Dexterity + Wits. */
export function initiativeRating(combatant) {
  const p = poolOf(combatant), actor = combatant?.actor;
  if (!actor) return 0;
  return p ? poolRating(actor, p).rating : actor.getRollData().initiative?.rating ?? 0;
}

export class MtaCombatant extends Combatant {
  /** With a pair picked, the roll is 1d10 + that pair (named in the formula); otherwise the system's formula. */
  getInitiativeRoll(formula) {
    const p = poolOf(this);
    if (formula || !p || !this.actor) return super.getInitiativeRoll(formula);
    const { rating, label } = poolRating(this.actor, p);
    return foundry.dice.Roll.create(`1d10 + ${rating}[${label.replace(/[[\]]/g, "")}]`, this.actor.getRollData());
  }
}

/** Keep the pair on the combatant (the usual one clears it) and roll its initiative now. */
export async function rollInitiativeWith(combatant, pool) {
  if (isDefault(pool)) await combatant.unsetFlag("mta20", FLAG);
  else await combatant.setFlag("mta20", FLAG, { first: pool.first, second: pool.second || "" });
  return combatant.combat.rollInitiative([combatant.id]);
}

/** Ask which pair: an Attribute, plus an Attribute or Ability (default Dexterity + Wits, or the pair kept). */
export async function askPool(actor, current = null) {
  const { attrs, abil } = traitChoices(actor);
  const cur = current ?? DEFAULT_POOL;
  const opt = (list, sel) => list.map(o => `<option value="${o.key}" ${o.key === sel ? "selected" : ""}>${esc(o.label)} (${o.value})</option>`).join("");
  const content = `<p class="hint">${esc(t("MTA20.Initiative.With.Hint"))}</p>
    <div class="form-group"><label>${esc(t("MTA20.Initiative.With.First"))}</label><select name="first">${opt(attrs, cur.first)}</select></div>
    <div class="form-group"><label>${esc(t("MTA20.Initiative.With.Second"))}</label><select name="second"><option value="">${esc(t("MTA20.Initiative.With.None"))}</option>
      <optgroup label="${esc(t("MTA20.Initiative.With.Attributes"))}">${opt(attrs, cur.second)}</optgroup><optgroup label="${esc(t("MTA20.Initiative.With.Abilities"))}">${opt(abil, cur.second)}</optgroup></select></div>`;
  return foundry.applications.api.DialogV2.prompt({
    window: { title: t("MTA20.Initiative.With.Title", { name: actor.name }) }, content, rejectClose: false,
    ok: { label: t("MTA20.Initiative.With.Roll"), icon: "fa-solid fa-dice-d10", callback: (_e, button) => ({ first: button.form.elements.first.value, second: button.form.elements.second.value }) }
  });
}

/** From the sheet: in a fight, the actor's combatant (added if needed) rolls with the pair; outside one, a roll to chat. */
export async function initiativeWithFor(actor) {
  const combat = game.combat;
  let combatant = combat?.combatants.find(c => c.actor === actor || c.actorId === actor.id) ?? null;
  const pool = await askPool(actor, poolOf(combatant));
  if (!pool) return null;
  if (!combat) {
    const { rating, label } = poolRating(actor, pool);
    const roll = await new Roll(`1d10 + ${rating}[${label.replace(/[[\]]/g, "")}]`, actor.getRollData()).evaluate();
    return roll.toMessage({ speaker: ChatMessage.implementation.getSpeaker({ actor }), flavor: t("MTA20.Initiative.With.Flavor", { pool: label }) });
  }
  if (!combatant) {
    const tokens = actor.getActiveTokens().map(t => t.document);
    if (!tokens.length) return ui.notifications.warn(t("MTA20.Initiative.With.NoToken"));
    await TokenDocument.implementation.createCombatants(tokens, { combat });
    combatant = combat.combatants.find(c => c.actor === actor || c.actorId === actor.id);
  }
  return combatant ? rollInitiativeWith(combatant, pool) : null;
}

export function registerInitiative() {
  // The combat tracker's right-click menu: for the Storyteller, and for a player on their own fighter.
  Hooks.on("getCombatantContextOptions", (app, options) => {
    const get = li => app.viewed?.combatants.get(li.dataset.combatantId);
    options.splice(Math.min(3, options.length), 0, {
      label: "MTA20.Initiative.With.Menu", icon: "fa-solid fa-person-running",
      visible: li => { const c = get(li); return !!c?.actor && (game.user.isGM || c.isOwner); },
      onClick: async (_e, li) => { const c = get(li); if (!c?.actor) return; const pool = await askPool(c.actor, poolOf(c)); if (pool) await rollInitiativeWith(c, pool); }
    });
  });
}
