/**
 * The buttons on roll cards (damage, soak, defences, rituals, backlash, roll requests...) and the "Reference" links,
 * wired up once for every chat message and window.
 */
import { num } from "./helpers.mjs";
import { openReference } from "./reference.mjs";
import { rollTrait } from "./traits.mjs";
import { rollDamage, soakAndApply, onDefend } from "./combat.mjs";
import { magickDamage, magickHeal, resistMind, divideAfter, rollBacklash, castMagick, castImprovised } from "./cast.mjs";
import { setStatusOn, resistRoll, joinIn } from "./combat-extras.mjs";
import { onEveryDocument } from "../detached.mjs";
import { t } from "../i18n.mjs";

/* -------------------------------------------- */
/*  Chat buttons                                */
/* -------------------------------------------- */

export function registerChatListeners() {
  // "Reference" links in any window (Cast Magick, attacks): open the Mage Reference at that page.
  onEveryDocument("click", ev => {
    const a = ev.target.closest?.("a[data-reference]");
    if (!a) return;
    ev.preventDefault();
    openReference(a.dataset.reference);
  });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    html.querySelectorAll("[data-mta-action]").forEach(btn => btn.addEventListener("click", ev => onChatButton(ev, message)));
  });
}

async function onChatButton(event, message) {
  event.preventDefault();
  const b = event.currentTarget.dataset;
  const actor = b.actor ? await fromUuid(b.actor) : null;
  switch (b.mtaAction) {
    case "damage":
      if (actor && !actor.isOwner) return ui.notifications.warn(t("MTA20.Dice.Chat.DamageOwnerOnly"));
      return rollDamage({ actor, pool: num(b.pool), type: b.type, label: b.label, targets: b.targets ? b.targets.split(",") : [], auto: num(b.auto), breakdown: b.breakdown ?? "", exchange: b.exchange ?? "", onHit: b.onhit ?? "" });
    case "apply": {
      let targets = b.targets ? (await Promise.all(b.targets.split(",").map(u => fromUuid(u)))).filter(Boolean).map(x => x.actor ?? x) : [];
      if (!targets.length) targets = [...game.user.targets].map(x => x.actor).filter(Boolean);
      if (!targets.length) targets = canvas.tokens?.controlled.map(x => x.actor).filter(Boolean) ?? [];
      if (!targets.length) return ui.notifications.warn(t("MTA20.Dice.Chat.ApplyNoTargets"));
      for (const tg of targets) {
        if (!tg.isOwner) { ui.notifications.warn(t("MTA20.Dice.Chat.ApplyNotOwner", { name: tg.name })); continue; }
        await soakAndApply(tg, num(b.amount), b.type, { soak: b.soak === "1", source: b.source ?? "", exchange: b.exchange ?? "", rage: b.rage === "1", onHit: b.onhit ?? "", noArmour: b.noarmour === "1", armorHalf: b.armorhalf === "1" });
      }
      return;
    }
    case "defend":
      return onDefend(b, actor);
    case "magickDamage": return magickDamage(b, message);
    case "magickHeal": return magickHeal(b);
    case "familiarAbsorb": {
      const a = await fromUuid(b.actor);
      if (message?.getFlag?.("mta20", "familiarDone")) return ui.notifications.info(game.i18n.localize("MTA20.Familiar.AlreadyDone"));
      const r = await import("../rules/familiar.mjs").then(F => F.familiarAbsorb(a?.actor ?? a, Number(b.n) || 0, { onWheel: b.wheel === "1" }));
      if (r && (message?.isOwner || game.user.isGM)) await message.setFlag("mta20", "familiarDone", true).catch(() => {});
      return r;
    }
    case "setStatus": return setStatusOn(b);
    case "resistStatus": return import("./status-resist.mjs").then(SR => SR.resistStatus(b, message));
    case "resistRoll": return resistRoll(message, b);
    case "joinIn": return joinIn(message, b);
    case "resistMind": return resistMind(b);
    case "destinyWp": {
      if (!actor?.isOwner) return;
      const w = actor.system.willpower; const n = Math.min(num(b.n), (w.max ?? 0) - (w.value ?? 0));
      event.currentTarget.disabled = true;
      return n > 0 ? actor.update({ "system.willpower.value": w.value + n }) : ui.notifications.info(t("MTA20.Dice.Chat.WillpowerFull", { name: actor.name }));
    }
    case "extendTrait": {
      if (!actor?.isOwner) return;
      return rollTrait(actor, { first: b.first || undefined, second: b.second || undefined, difficulty: num(b.difficulty, 6), title: b.title || undefined, ext: JSON.parse(b.ext) });
    }
    case "retryTrait": {
      if (!actor?.isOwner) return;
      return rollTrait(actor, { first: b.first || undefined, second: b.second || undefined, difficulty: num(b.difficulty, 6) + 1, needed: num(b.needed, 1), title: b.title || undefined,
        hint: t("MTA20.Roll.RetryHint") });
    }
    case "divide":
      if (!game.user.isGM && !actor?.isOwner) return ui.notifications.warn(t("MTA20.Dice.Chat.DivideOwnerOnly"));
      return divideAfter(message, b);
    case "backlash":
      if (!game.user.isGM && !actor?.isOwner) return;
      return rollBacklash(actor);
    case "staveOff": {
      if (!actor?.isOwner) return;
      const wp = actor.system.willpower?.value ?? 0;
      if (wp < 1) return ui.notifications.warn(t("MTA20.Dice.Chat.NoWillpowerToSpend", { name: actor.name }));
      await actor.update({ "system.willpower.value": wp - 1, "flags.mta20.staved": { scene: canvas.scene?.id ?? "", paradox: actor.system.wheel.paradox } });
      return actor._postHealthNote?.(t("MTA20.Dice.Chat.StaveOffNote"));
    }
    case "permParadox": {
      if (!game.user.isGM) return ui.notifications.warn(t("MTA20.Dice.Chat.PermParadoxGMOnly"));
      const n = await foundry.applications.api.DialogV2.prompt({ window: { title: "MTA20.Dice.Chat.PermParadoxTitle" }, content: `<p>${t("MTA20.Dice.Chat.PermParadoxAsk")}</p><input type="number" name="n" value="1" min="1" max="10">`,
        ok: { callback: (_e, btn) => num(btn.form.elements.n.value) }, rejectClose: false });
      if (!n) return;
      const w = actor.system.wheel;
      return actor.update({ "system.wheel.permanent": Math.min(w.paradox, (w.permanent ?? 0) + n) });
    }
    case "burn":
      return rollDamage({ actor, pool: num(b.dice), type: b.type, label: t("MTA20.Dice.Chat.ParadoxBurn"), targets: [actor.uuid] });
    case "draw": {
      const table = await fromUuid(b.uuid);
      return table?.draw();
    }
    case "rollRequest":
      // A roll the Storyteller (or the co-GM) asked for: opens the usual roll window, filled in.
      if (!actor?.isOwner) return ui.notifications.warn(actor?.name ? t("MTA20.Dice.Chat.RequestOwnerOnly", { name: actor.name }) : t("MTA20.Dice.Chat.RequestOwnerOnlyUnknown"));
      // A chase leg's roll: driving a vehicle, or on foot (apps/chase.mjs listens for the result).
      if (b.vehicle) { const v = actor.items.get(b.vehicle); if (v) return import("./vehicles.mjs").then(V => V.driveVehicle(actor, v, { difficulty: num(b.difficulty, 6), chase: b.chase || "", hint: b.hint ?? "", direct: true })); }
      if (b.chase) return rollTrait(actor, { first: b.first || undefined, second: b.second || undefined, difficulty: num(b.difficulty, 6), hint: b.hint ?? "", chase: b.chase, title: b.title || undefined, direct: true });
      return rollTrait(actor, { first: b.first || undefined, second: b.second || undefined, difficulty: num(b.difficulty, 6), needed: num(b.needed, 1), dice: num(b.dice, 0), hint: b.hint ?? "", secret: b.secret === "1", queue: event.shiftKey });
    case "recast": {
      if (!actor?.isOwner) return ui.notifications.warn(t("MTA20.Dice.Chat.RecastOwnerOnly"));
      if (b.rote) {
        const rote = actor.items.get(b.rote);
        if (!rote) return ui.notifications.warn(t("MTA20.Dice.Chat.RoteGone"));
        return castMagick(actor, { rote, queue: event.shiftKey, retry: num(b.retry) });
      }
      return castImprovised(actor, b.imp, { queue: event.shiftKey, retry: num(b.retry) });
    }
    case "saveRitual": {
      if (!actor?.isOwner) return;
      const wp = actor.system.willpower?.value ?? 0;
      if (wp < 1) return ui.notifications.warn(t("MTA20.Dice.Chat.NoWillpowerRitual", { name: actor.name }));
      await actor.update({ "system.willpower.value": wp - 1 });
      event.currentTarget.disabled = true;
      const rote = b.rote ? actor.items.get(b.rote) : null;
      return castMagick(actor, { rote, extended: JSON.parse(b.ext), effect: b.effect });
    }
    case "extend": {
      if (!actor?.isOwner) return;
      const rote = b.rote ? actor.items.get(b.rote) : null;
      return castMagick(actor, { rote, extended: JSON.parse(b.ext), effect: b.effect });
    }
  }
}
