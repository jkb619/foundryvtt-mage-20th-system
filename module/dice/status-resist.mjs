/**
 * A status from a card that the victim may resist (like soak): a drug or poison, a weapon's after-effect, a maneuver
 * that knocks someone down. Instead of setting the status at once, the card offers "Resist with <trait>" (a roll at the
 * given difficulty; one success shrugs it off) and "Apply without resisting". With nothing to resist with, the status is
 * set at once, as before.
 *
 * A resist spec is "attribute.stamina", "willpower" or two traits joined by "+" ("attribute.dexterity+ability.athletics").
 */
import { t } from "../i18n.mjs";
import { messageOptions } from "./pool.mjs";
import { buttonsHtml } from "./helpers.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };

/** The traits a status can be resisted with (for item sheets). */
export const RESIST_CHOICES = ["", "attribute.stamina", "willpower", "attribute.dexterity+ability.athletics", "attribute.wits", "attribute.strength"];

/** "attribute.stamina+ability.athletics" → ["attribute.stamina", "ability.athletics"]. Pure, for the tests. */
export function resistParts(spec) { return String(spec ?? "").split("+").map(s => s.trim()).filter(Boolean).slice(0, 2); }

/** A weapon's (or item's) after-effect for card buttons: "status|resist|difficulty" ("" when none). Pure, for the tests. */
export function packOnHit(sys) { return sys?.onHit && (sys.onHitOn ?? "target") !== "wielder" ? [sys.onHit, sys.onHitResist ?? "", sys.onHitDiff ?? 7, sys.onHitDelivery ?? ""].join("|") : ""; }
/** "sedated|attribute.stamina|7" → { status, resist, difficulty }. Pure, for the tests. */
export function unpackOnHit(s) { const [status = "", resist = "", d = "", delivery = ""] = String(s ?? "").split("|"); return { status, resist, difficulty: num(d, 7) || 7, delivery }; }

/** The ways a substance gets in (protective armour and equipment name one). */
export const DELIVERIES = ["injected", "ingested", "inhaled", "contact"];

/**
 * What an actor wears or carries against a way in: [{ name, by }] from worn armour and equipment that protects against
 * it. Pure apart from reading the actor's items, for the tests.
 */
export function protectionFrom(actor, delivery) {
  if (!delivery) return [];
  return (actor?.items?.filter?.(i => (i.type === "armor" ? i.system.equipped !== false : i.type === "gear") && i.system.protects === delivery && (i.system.protectBy ?? 0) > 0) ?? [])
    .map(i => ({ name: i.name, by: i.system.protectBy }));
}

/** A toxin's damage in words: "4 lethal levels". */
function harmText(harm) { const h = unpackHarm(harm); return t(h.levels === 1 ? "MTA20.Combat.StatusResist.HarmOne" : "MTA20.Combat.StatusResist.HarmOther", { n: h.levels, type: game.mta20?.config?.damageTypes?.[h.type] ?? h.type }); }

/** A status's display name (Foundry's status list, the system's own, or the id). */
export function statusLabel(id) {
  const s = CONFIG.statusEffects?.find?.(x => x.id === id);
  return s ? game.i18n.localize(s.name ?? s.label ?? id) : id;
}

/** A resist spec in words: "Stamina", "Dexterity + Athletics". */
export function resistLabel(actor, spec) {
  const R = game.mta20.rolls;
  return resistParts(spec).map(k => actor ? R.resolveTrait(actor, k).label : k).join(" + ");
}

/** "4|lethal|1" (levels, type, drug) → { levels, type, drug }: a toxin's damage instead of a status (M20 pp. 441-442). Pure. */
export function unpackHarm(s) { const [n = "", type = "bashing", drug = "0"] = String(s ?? "").split("|"); return { levels: Math.max(0, num(n, 0)), type: type || "bashing", drug: drug === "1" }; }

async function apply(actor, status, source, exchange, harm = "") {
  if (harm) {
    // A toxin's levels, never soaked: the Stamina roll was the body's chance to fight it off (M20 p. 442).
    const h = unpackHarm(harm);
    if (h.levels) await game.mta20.rolls.soakAndApply(actor, h.levels, h.type, { soak: false, source: source || t("MTA20.Combat.Damage.DefaultLabel"), exchange });
    return;
  }
  const target = actor.getActiveTokens?.()[0]?.actor ?? actor;
  if (!target.statuses?.has?.(status)) await target.toggleStatusEffect?.(status, { active: true }).catch(() => {});
  await actor._postHealthNote?.(t("MTA20.Combat.OnHit.Applied", { status: statusLabel(status).toLowerCase(), source: esc(source || t("MTA20.Combat.Damage.DefaultLabel")) }), { exchange });
}

/**
 * Give a status to an actor, or offer them a resistance roll first. resist: a spec ("" = no roll); difficulty: the roll's.
 */
export async function offerStatus(actor, status, { resist = "", difficulty = 7, source = "", exchange = "", delivery = "", harm = "", needed = 1, dice = 0 } = {}) {
  if (!actor || (!status && !harm)) return null;
  if (!resistParts(resist).length) return apply(actor, status, source, exchange, harm);
  // A gas mask against something breathed in: the roll is easier by what it gives (difficulty never below 2).
  const guards = protectionFrom(actor, delivery);
  if (guards.length) difficulty = Math.max(2, difficulty - guards.reduce((n, g) => n + g.by, 0));
  const doc = actor.getActiveTokens?.()[0]?.document;
  const uuid = doc?.uuid ?? actor.uuid;
  const label = resistLabel(actor, resist), name = harm ? harmText(harm) : statusLabel(status);
  const buttons = [
    { action: "resistStatus", label: t("MTA20.Combat.StatusResist.Button", { trait: label, difficulty }), icon: "fa-solid fa-shield-heart",
      data: { target: uuid, status, resist, difficulty, source, exchange, ...(harm ? { harm, needed } : {}), ...(dice ? { dice } : {}) } },
    harm ? { action: "resistStatus", label: t("MTA20.Combat.StatusResist.NoResist"), icon: "fa-solid fa-person-falling", data: { target: uuid, harm, source, exchange, skip: 1 } }
      : { action: "setStatus", label: t("MTA20.Combat.StatusResist.NoResist"), icon: "fa-solid fa-person-falling", data: { targets: uuid, status, source } }
  ];
  return ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<div class="mta-card mta-status-resist"><p>${t("MTA20.Combat.StatusResist.Offer", { name: `<b>${esc(actor.name)}</b>`, status: `<b>${esc(name.toLowerCase())}</b>`, source: esc(source || t("MTA20.Combat.Damage.DefaultLabel")), trait: esc(label), difficulty })}</p>`
      + (num(needed, 1) > 1 ? `<p class="mta-note">${t("MTA20.Combat.StatusResist.Threshold", { n: num(needed, 1) })}</p>` : "")
      + (guards.length ? `<p class="mta-note">${t("MTA20.Combat.StatusResist.Protected", { list: esc(guards.map(g => `${g.name} −${g.by}`).join(", ")) })}</p>` : "")
      + `<div class="mta-card-buttons">${buttonsHtml(buttons)}</div></div>`,
    flags: { mta20: { kind: "statusResist", status, ...(exchange ? { exchange } : {}) } }
  }, messageOptions());
}

/** The card's "Resist" button: the victim rolls; a success keeps the status off. */
export async function resistStatus(b, message, { auto = false } = {}) {
  const doc = await fromUuid(b.target); const actor = doc?.actor ?? doc;
  if (!actor) return;
  if (!actor.isOwner) return ui.notifications.warn(t("MTA20.Combat.StatusResist.OwnerOnly", { name: actor.name }));
  if (message?.getFlag?.("mta20", "resolved")) return ui.notifications.info(t("MTA20.Combat.StatusResist.Done"));
  if (b.skip) { if (message?.isOwner || game.user.isGM) await message?.setFlag?.("mta20", "resolved", true).catch(() => {}); return apply(actor, b.status, b.source, b.exchange ?? "", b.harm ?? ""); }
  const [first, second = ""] = resistParts(b.resist);
  const name = b.harm ? harmText(b.harm) : statusLabel(b.status);
  const r = await game.mta20.rolls.rollTrait(actor, { first, second, difficulty: num(b.difficulty, 7), needed: num(b.needed, 1), dice: num(b.dice), title: t("MTA20.Combat.StatusResist.Title", { status: name }), direct: true, noFollowUp: true, auto, ctx: { kind: "resistStatus" },
    hint: t("MTA20.Combat.StatusResist.Hint", { status: name.toLowerCase() }) });
  if (!r) return;
  if (message?.isOwner || game.user.isGM) await message?.setFlag?.("mta20", "resolved", true).catch(() => {});
  if (r.outcome === "success" && !r.botch) return actor._postHealthNote?.(t("MTA20.Combat.StatusResist.ShrugsOff", { status: esc(name.toLowerCase()), source: esc(b.source || t("MTA20.Combat.Damage.DefaultLabel")) }), { exchange: b.exchange ?? "" });
  // A botched drug roll is an overdose (M20 p. 442): the Storyteller says how bad.
  if (r.botch && b.harm && unpackHarm(b.harm).drug) await actor._postHealthNote?.(t("MTA20.Combat.StatusResist.Overdose", { source: esc(b.source || "") }), { exchange: b.exchange ?? "" });
  return apply(actor, b.status, b.source, b.exchange ?? "", b.harm ?? "");
}

/**
 * Use equipment that causes a status (a drug, poison, gas, flash-bang) on the user's targets: each target may resist it
 * (the item's trait and difficulty). With no target, a reminder to pick one.
 */
export async function useSubstance(actor, item) {
  const targets = [...game.user.targets].map(tk => tk.actor).filter(Boolean);
  if (!targets.length) return ui.notifications.warn(t("MTA20.Combat.StatusResist.NeedTarget", { name: item.name }));
  const s = item.system, source = t("MTA20.Combat.Damage.Source", { name: actor.name, label: item.name });
  for (const tg of targets) await offerStatus(tg, s.status, { resist: s.statusResist ?? "", difficulty: s.statusDiff ?? 7, source, delivery: s.delivery ?? "" });
  return targets.length;
}

/**
 * After a hit lands (combat.mjs): the attacking weapon's after-effect on its wielder, and the struck target's armour
 * on the striker (melee and unarmed only). Each may be resisted.
 */
export async function afterHit({ attacker, weapon, targets = [] }) {
  const w = weapon?.system ?? {};
  if (attacker && w.onHit && w.onHitOn === "wielder")
    await offerStatus(attacker, w.onHit, { resist: w.onHitResist ?? "", difficulty: w.onHitDiff ?? 7, source: weapon.name, delivery: w.onHitDelivery ?? "" });
  if (!attacker || !["melee", "brawl"].includes(w.kind)) return;
  for (const uuid of targets) {
    const doc = fromUuidSync(uuid); const struck = doc?.actor ?? doc;
    for (const a of struck?.items?.filter?.(i => i.type === "armor" && i.system.equipped !== false && i.system.status && (i.system.statusOn ?? "striker") === "striker") ?? [])
      await offerStatus(attacker, a.system.status, { resist: a.system.statusResist ?? "", difficulty: a.system.statusDiff ?? 7, source: t("MTA20.Combat.Damage.Source", { name: struck.name, label: a.name }) });
  }
}

/** When a blow lands on someone (soak): their own armour's after-effect on them (power armour seizing up). */
export async function wearerStruck(actor, { exchange = "" } = {}) {
  for (const a of actor?.items?.filter?.(i => i.type === "armor" && i.system.equipped !== false && i.system.status && i.system.statusOn === "wearer") ?? [])
    await offerStatus(actor, a.system.status, { resist: a.system.statusResist ?? "", difficulty: a.system.statusDiff ?? 7, source: a.name, exchange });
}
