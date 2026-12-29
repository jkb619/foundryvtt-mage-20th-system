/**
 * Trait rolls: any two traits (Attribute + Ability by default), with the roll window, the conditions, specialities,
 * extended actions, resisted rolls and teamwork, trying again, and the Willpower roll.
 */
import { MTA } from "../config.mjs";
import { itemBonuses } from "./bonuses.mjs";
import { rollPool, messageOptions } from "./pool.mjs";
import * as Turn from "./turn.mjs";
import { FDE, num, formDialog, queued, inFight, boostOf, setBoost, clearBoost, appendToMessage } from "./helpers.mjs";
import { naturalAttack } from "./natural.mjs";
import { autoConditions, alwaysConditions, mountConditions, readConditions, showConditionTotal, painPushed, pushThroughPain } from "./conditions.mjs";
import { useUpStorytellerMods } from "./st-mods.mjs";
import { t } from "../i18n.mjs";

/* -------------------------------------------- */
/*  Trait rolls                                 */
/* -------------------------------------------- */

/** Everything an actor can roll, grouped for the dialog's select boxes. */
export function traitChoices(actor) {
  const s = actor.system;
  const attrs = Object.entries(MTA.attributeLabels).map(([k, label]) => ({ key: `attribute.${k}`, label, value: s.attributes?.[k]?.value ?? 0 }));
  const abil = [];
  for (const [group, keys] of Object.entries(MTA.abilities)) {
    for (const k of keys) abil.push({ key: `ability.${k}`, label: MTA.abilityLabels[k], value: s.abilities?.[k]?.value ?? 0, group });
  }
  for (const it of actor.items.filter(i => i.type === "ability")) abil.push({ key: `item.${it.id}`, label: it.name, value: it.system.value, group: it.system.group });
  const other = [];
  if (actor.type === "mage") {
    other.push({ key: "arete", label: t(s.technocratic ? "MTA20.Roll.Trait.Enlightenment" : "MTA20.Roll.Trait.Arete"), value: s.effectiveArete });
    for (const k of MTA.spheres) other.push({ key: `sphere.${k}`, label: actor.sphereLabel(k), value: s.spheres[k].value });
  }
  if (s.willpower) other.push({ key: "willpower", label: t("MTA20.Roll.Trait.Willpower"), value: s.willpower.max });
  if (actor.type === "spirit") {
    other.push({ key: "rage", label: t("MTA20.Roll.Trait.Rage"), value: s.rage.max }, { key: "gnosis", label: t("MTA20.Roll.Trait.Gnosis"), value: s.gnosis.max });
  }
  for (const it of actor.items.filter(i => i.type === "background" || i.type === "power")) {
    other.push({ key: `item.${it.id}`, label: it.name, value: it.system.value });
  }
  // A Wonder with its own Arete rolls that (a gadget's countermagick, a talisman): resolveTrait reads it the same way.
  for (const it of actor.items.filter(i => i.type === "wonder" && (i.system.arete ?? 0) > 0))
    other.push({ key: `item.${it.id}`, label: t("MTA20.Roll.Trait.WonderArete", { name: it.name }), value: it.system.arete });
  return { attrs, abil, other };
}

/** Resolve a trait key to {label, value, spec}. */
export function resolveTrait(actor, key) {
  if (!key) return { label: "", value: 0, spec: "" };
  const s = actor.system;
  const [group, k] = key.split(".");
  switch (group) {
    case "attribute": return { label: MTA.attributeLabels[k], value: s.attributes[k].value, spec: s.attributes[k].spec };
    case "ability": return { label: MTA.abilityLabels[k], value: s.abilities[k].value, spec: s.abilities[k].spec };
    case "sphere": return { label: actor.sphereLabel(k), value: s.spheres[k].value, spec: s.spheres[k].spec };
    case "arete": return { label: t(s.technocratic ? "MTA20.Roll.Trait.Enlightenment" : "MTA20.Roll.Trait.Arete"), value: s.effectiveArete, spec: "" };
    case "willpower": return { label: t("MTA20.Roll.Trait.Willpower"), value: s.willpower.max, spec: "" };
    case "rage": return { label: t("MTA20.Roll.Trait.Rage"), value: s.rage.max, spec: "" };
    case "gnosis": return { label: t("MTA20.Roll.Trait.Gnosis"), value: s.gnosis.max, spec: "" };
    case "item": {
      const it = actor.items.get(k);
      // A Wonder rolls with its own Arete (M20 p. 652).
      if (it?.type === "wonder") return { label: it.name, value: it.system.arete ?? 0, spec: "" };
      return { label: it?.name ?? "?", value: it?.system.value ?? 0, spec: it?.system.spec ?? "" };
    }
  }
  return { label: key, value: 0, spec: "" };
}

/**
 * Fill an empty trait slot with the usual partner so most rolls need no picking (the dialog still lets the player change it):
 * an Ability gets its usual Attribute; a power whose dice pool names traits uses them; a natural-weapon power rolls its
 * attack (Dexterity + Brawl at the maneuver's difficulty).
 */
function defaultTraits(actor, preset) {
  let { first, second, difficulty, hint } = preset;
  const itemOf = key => key?.startsWith("item.") ? actor.items.get(key.slice(5)) : null;
  if (!first && second?.startsWith("ability.")) {
    const attr = MTA.abilityAttribute[second.slice(8)];
    if (attr) first = `attribute.${attr}`;
  } else if (!first && itemOf(second)?.type === "ability") {
    first = `attribute.${MTA.abilityGroupAttribute[itemOf(second).system.group] ?? "dexterity"}`;
  }
  const power = itemOf(first);
  if (power?.type === "power" && !second) {
    const text = String(power.system.pool ?? "").toLowerCase();
    const named = [];
    for (const keys of Object.values(MTA.attributes)) for (const k of keys) if (text.includes(k)) named.push(`attribute.${k}`);
    for (const k of Object.values(MTA.abilities).flat()) if (text.includes(MTA.abilityLabels[k].toLowerCase())) named.push(`ability.${k}`);
    const nat = named.length ? null : naturalAttack(power.name);
    if (named.length >= 2) [first, second] = named;
    else if (named.length === 1) second = named[0];
    else if (nat) {
      first = nat.first ?? "attribute.dexterity"; second = "ability.brawl";
      if (!difficulty || difficulty === 6) difficulty = nat.difficulty;
      hint = hint || t("MTA20.Roll.NaturalHint", { maneuver: t(`MTA20.Combat.Natural.${nat.maneuver}`), ref: nat.ref ?? "M20 p. 448", name: power.name });
    }
  }
  return { ...preset, first, second, difficulty, hint };
}

/**
 * Roll any combination of two traits (Attribute + Ability by default).
 * @param {Actor} actor
 * @param {object} preset  {first, second, difficulty, title, dice, defence, queue, direct, cap, note, hint, forceWillpower, noWillpower}
 *   defence: "dodge"|"block"|"parry"|"countermagick" marks a defensive roll (reserved in the tray, or a desperate dodge).
 *   queue: add to the tray even if the actor's tray is off; direct: roll now even if it is on.
 *   cap: use at most this many dice (the action's share of a split pool).
 */
export async function rollTrait(actor, preset = {}) {
  preset = defaultTraits(actor, preset);
  if (!preset.direct && preset.defence) {
    if (Turn.isDesperate(actor)) {
      if (preset.defence === "dodge") return Turn.desperateDodge(actor);
      return ui.notifications.warn(t("MTA20.Roll.Warn.DesperateDodgeOnly"));
    }
    if (queued(actor, preset)) return Turn.addDefence(actor, preset.defence);
  } else if (!preset.direct && Turn.isDesperate(actor)) {
    return ui.notifications.warn(t("MTA20.Roll.Warn.DesperateTurnOff"));
  }
  const toTray = queued(actor, preset);
  const cap = num(preset.cap);
  // A vehicle's Maneuverability caps the driving pool (M20 p. 458).
  const maxPool = num(preset.maxPool);
  const choices = traitChoices(actor);
  const first = resolveTrait(actor, preset.first);
  const second = resolveTrait(actor, preset.second);
  const hasSpec = (first.value >= 4 && first.spec) || (second.value >= 4 && second.spec);
  // Wound penalties don't touch Arete rolls (M20 p. 406), a Wonder's own Arete included (a gadget's countermagick).
  const isArete = k => k === "arete" || (k?.startsWith?.("item.") && actor.items.get(k.slice(5))?.type === "wonder");
  const areteRoll = isArete(preset.first) || isArete(preset.second);
  // What kind of roll this is, for bonuses scoped to one (a defence, a resistance, or the traits rolled).
  const rollCtx = { ...(preset.ctx ?? { kind: preset.defence ? "defence" : "trait", defence: preset.defence }), traits: [preset.first, preset.second].filter(Boolean) };
  const noWounds = list => areteRoll ? list.filter(c => !c.wounds) : list;
  const penalty = areteRoll ? 0 : actor.system.woundPenalty ?? 0;
  const data = {
    choices, first: preset.first ?? "", second: preset.second ?? "", difficulty: preset.difficulty ?? 6, needed: preset.needed ?? 1,
    specialty: !!hasSpec, specNames: [first.value >= 4 && first.spec, second.value >= 4 && second.spec].filter(Boolean).join(", "),
    penalty, willpowerLeft: preset.noWillpower ? 0 : (actor.system.willpower?.value ?? 0),
    dice: num(preset.dice), cap, hint: preset.hint ?? "", toTray,
    forceWillpower: !!preset.forceWillpower, noWillpower: !!preset.noWillpower,
    boostAttack: preset.defence ? null : boostOf(actor, "boostAttack"), canPower: actor.type === "mage" && !preset.defence && !cap,
    canPushPain: !areteRoll && (actor.system.woundPenalty ?? 0) < 0 && !painPushed(actor) && (actor.system.willpower?.value ?? 0) > 0,
    pastLives: preset.defence ? 0 : actor.getFlag?.("mta20", "pastLives") ?? 0, dream: preset.defence ? 0 : actor.getFlag?.("mta20", "dream") ?? 0,
    ext: preset.ext ?? null
  };
  // Destiny and Past Lives are rolled at difficulty 8 (M20 pp. 312, 320).
  const bgOf = k => k?.startsWith?.("item.") ? actor.items.get(k.slice(5)) : null;
  if (!preset.difficulty && [preset.first, preset.second].some(k => /destiny|past lives/i.test(bgOf(k)?.name ?? ""))) data.difficulty = 8;
  // Without the window (preset.auto: the co-GM rolling an NPC's defence): what the window would send, with the
  // conditions it ticks by itself (armour only on a Dexterity roll).
  const autoForm = () => {
    const f = { first: preset.first ?? "", second: preset.second ?? "", difficulty: data.difficulty, needed: data.needed, dice: num(preset.dice), specialty: !!hasSpec, willpower: false };
    const dex = preset.first === "attribute.dexterity" || preset.second === "attribute.dexterity";
    noWounds(preset.noConditions ? [...alwaysConditions(actor), ...(preset.ctx ? itemBonuses(actor, rollCtx) : [])] : [...autoConditions(actor, { dex, ctx: rollCtx }), ...(preset.extraConds ?? [])]).filter(c => c.auto && !c.off && c.value).forEach((c, i) => {
      Object.assign(f, { [`cond.${i}.on`]: true, [`cond.${i}.value`]: c.value, [`cond.${i}.kind`]: c.kind, [`cond.${i}.label`]: c.label, ...(c.wounds ? { [`cond.${i}.wounds`]: true } : {}), ...(c.stId ? { [`cond.${i}.st`]: c.stId } : {}) });
    });
    return f;
  };
  const form = preset.auto ? autoForm() : await formDialog({
    title: t(toTray ? "MTA20.Roll.Dialog.TitleTray" : "MTA20.Roll.Dialog.TitleRoll", { name: actor.name }), template: "dialog/trait-roll.hbs", data,
    label: toTray ? "MTA20.Roll.AddToTurn" : "MTA20.Common.Roll", icon: toTray ? "fa-solid fa-layer-group" : "fa-solid fa-dice-d10",
    render: (event, dialog) => {
      const el = dialog.element;
      const update = () => {
        const f = new (FDE())(el.querySelector("form")).object;
        const a = resolveTrait(actor, f.first), b = resolveTrait(actor, f.second);
        // Armour's penalty is ticked whenever a Dexterity trait is in the roll (unless changed by hand).
        const dexIn = f.first === "attribute.dexterity" || f.second === "attribute.dexterity";
        el.querySelectorAll(".mta-cond[data-dex]:not([data-touched]) input[type=checkbox]").forEach(cb => { cb.checked = dexIn; });
        Object.assign(f, new (FDE())(el.querySelector("form")).object);
        const cond = readConditions(f);
        showConditionTotal(el, cond);
        el.querySelector("[data-preview=diff]").textContent = Math.max(2, num(f.difficulty, 6) + cond.diff);
        let pool = (f.useDream && data.dream ? data.dream : b.value) + a.value + num(f.dice) + cond.dice + (f.usePastLives ? data.pastLives : 0);
        const take = el.querySelector("[data-take-it]");
        if (take) take.hidden = !(Math.max(2, num(f.difficulty, 6) + cond.diff) <= 4 && pool >= 4 && !inFight(actor));
        // Multiple actions: this action's share of the split pool (M20 p. 388).
        if (cap > 0) pool = Math.min(pool, cap);
        if (maxPool > 0 && pool > maxPool) pool = maxPool;
        el.querySelector("[data-preview=pool]").textContent = Math.max(0, pool) + (maxPool > 0 && pool >= maxPool ? ` ${t("MTA20.Roll.Preview.Maneuverability", { n: maxPool })}` : "");
        // Every speciality on the chosen traits, with whether it counts yet (4+ dots) or is flavour.
        const specs = [a, b].filter(x => String(x.spec ?? "").trim()).map(x => {
          const d = { spec: foundry.utils.escapeHTML(x.spec), label: foundry.utils.escapeHTML(x.label), value: x.value };
          return x.value >= 4 ? `<span class="mta-spec-flag on">★</span> ${t("MTA20.Roll.Spec.Counts", d)}` : `<span class="mta-spec-flag">◇</span> ${t("MTA20.Roll.Spec.Flavour", d)}`;
        });
        const line = el.querySelector("[data-preview=spec]");
        line.innerHTML = specs.length ? t("MTA20.Roll.Spec.List", { list: specs.join(" · ") }) : t("MTA20.Roll.Spec.None");
      };
      mountConditions(el, noWounds(preset.noConditions ? [...alwaysConditions(actor), ...(preset.ctx ? itemBonuses(actor, rollCtx) : [])] : [...autoConditions(actor, { dex: preset.first === "attribute.dexterity" || preset.second === "attribute.dexterity", ctx: rollCtx }), ...(preset.extraConds ?? [])]), update);
      el.querySelector(".mta-cond-list")?.addEventListener("click", ev => { const r = ev.target.closest?.(".mta-cond[data-dex]"); if (r && ev.target.type === "checkbox") r.dataset.touched = "1"; });
      el.addEventListener("change", update);
      el.addEventListener("input", update);
      update();
    }
  });
  if (!form) return null;
  const a = resolveTrait(actor, form.first), b = resolveTrait(actor, form.second);
  const cond = readConditions(form);
  // Pushing through the pain (M20 p. 330): 1 Willpower, wound penalties ignored this turn.
  if (form.pushPain && cond.wounds && await pushThroughPain(actor)) { cond.dice -= cond.wounds; cond.parts.push({ label: t("MTA20.Roll.PushedPain"), value: -cond.wounds }); cond.notes.push(t("MTA20.Roll.PushedPainNote")); cond.wounds = 0; }
  const pen = cond.wounds;
  // Dream in place of the Ability, Past Lives dice (M20 pp. 312, 320): used up by this roll.
  const dreamUsed = form.useDream && data.dream ? data.dream : null;
  if (dreamUsed !== null) { cond.parts.push({ label: t("MTA20.Roll.DreamInPlace", { label: b.label }), value: dreamUsed - b.value }); cond.notes.push(t("MTA20.Roll.DreamNote")); await actor.unsetFlag("mta20", "dream"); }
  if (form.usePastLives && data.pastLives) { cond.parts.push({ label: t("MTA20.Roll.PastLives"), value: data.pastLives }); cond.notes.push(t("MTA20.Roll.PastLivesNote", { n: data.pastLives })); await actor.unsetFlag("mta20", "pastLives"); }
  let full = a.value + (dreamUsed ?? b.value) + num(form.dice) + cond.dice + (form.usePastLives ? data.pastLives : 0);
  if (maxPool > 0 && full > maxPool) { cond.notes.push(t("MTA20.Roll.CappedManeuverability", { n: maxPool })); full = maxPool; }
  const tBoost = form.useBoost ? (data.boostAttack?.n ?? 0) : 0;
  if (tBoost) { await clearBoost(actor, "boostAttack"); cond.notes.push(t("MTA20.Roll.MagickBoostNote", { n: tBoost })); }
  const diffFinal = Math.max(2, num(form.difficulty, 6) + cond.diff - tBoost);
  const title = preset.title ?? [a.label, b.label].filter(Boolean).join(" + ");
  if (form.takeIt && diffFinal <= 4 && full >= 4) {
    return ChatMessage.implementation.create({ speaker: ChatMessage.implementation.getSpeaker({ actor }),
      content: `<div class="mta-card mta-roll success"><header class="mta-card-head"><img src="${actor.img}" alt=""/><div><h3>${foundry.utils.escapeHTML(title)}</h3><div class="mta-card-sub">${t("MTA20.Roll.DiceDifficulty", { dice: full, difficulty: diffFinal })}</div></div></header><p class="mta-good">${t("MTA20.Roll.AutoSuccess")}</p></div>` }, messageOptions());
  }
  const notes = [...cond.notes];
  if (num(form.dice)) notes.push(t("MTA20.Roll.DiceNote", { n: `${num(form.dice) > 0 ? "+" : ""}${num(form.dice)}` }));
  const parts = [{ label: a.label, value: a.value, keep: true }, b.label ? { label: b.label, value: b.value, keep: true } : null,
    num(form.dice) ? { label: preset.diceLabel ?? t("MTA20.Roll.Bonus"), value: num(form.dice) } : null, ...cond.parts].filter(Boolean);
  const exec = ({ pool = full, willpower = !!form.willpower, note = preset.note ?? "" } = {}) => useUpStorytellerMods(actor, cond.stIds).then(() => rollPool({
    actor, title, subtitle: [...notes, note].filter(Boolean).join(" · "), pool: Math.max(0, Math.min(full, pool)), difficulty: diffFinal,
    specialty: !!form.specialty, willpower, penalty: pen, parts, needed: Math.max(1, num(form.needed, 1)),
    flags: { conds: cond.list, baseDiff: num(form.difficulty, 6), diff: diffFinal, ...(preset.chase ? { chase: preset.chase, chaseWho: actor.uuid } : {}) },
    whisper: preset.secret ? [...new Set([game.user.id, ...game.users.filter(u => u.isGM).map(u => u.id)])] : undefined
  })).then(async r => {
    // Destiny, Past Lives, Dream (M20 pp. 312, 320).
    const bg = [bgOf(form.first), bgOf(form.second)].find(i => i?.type === "background");
    if (bg && r && !r.botch && r.successes > 0) {
      if (/destiny/i.test(bg.name)) await appendToMessage(r.message, "", [{ action: "destinyWp", label: t("MTA20.Roll.Destiny.Label", { n: r.successes }), icon: "fa-solid fa-star", tooltip: t("MTA20.Roll.Destiny.Tooltip"), data: { actor: actor.uuid, n: r.successes } }]);
      if (/past lives/i.test(bg.name)) { await actor.setFlag("mta20", "pastLives", r.successes); await appendToMessage(r.message, `<p class="mta-good">${t("MTA20.Roll.PastLivesResult", { n: r.successes })}</p>`); }
      if (/dream|hypercram/i.test(bg.name)) { await actor.setFlag("mta20", "dream", bg.system.value); await appendToMessage(r.message, `<p class="mta-good">${t("MTA20.Roll.DreamResult", { n: bg.system.value })}</p>`); }
    }
    // Extended actions (M20 p. 389): add up successes; a failure makes no progress; a botch ruins it all.
    if (r && (form.extended || preset.ext)) {
      const ext = preset.ext ? { ...preset.ext } : { target: Math.max(2, num(form.extTarget, 5)), total: 0, rolls: 0 };
      ext.rolls += 1;
      let line;
      if (r.botch) line = `<li class="mta-paradox">${t("MTA20.Roll.Extended.Botch")}</li>`;
      else {
        ext.total += r.outcome === "success" ? r.successes : 0;
        line = `<li>${t(ext.rolls > 1 ? "MTA20.Roll.Extended.ProgressOther" : "MTA20.Roll.Extended.ProgressOne", { total: ext.total, target: ext.target, n: ext.rolls })}</li>${ext.total >= ext.target ? `<li class="mta-good">${t("MTA20.Roll.Extended.Done")}</li>` : ""}`;
      }
      await appendToMessage(r.message, `<ul class="mta-card-lines">${line}</ul>`, !r.botch && ext.total < ext.target ? [{ action: "extendTrait", label: t("MTA20.Common.Continue"), icon: "fa-solid fa-hourglass-half",
        data: { actor: actor.uuid, first: form.first ?? "", second: form.second ?? "", difficulty: num(form.difficulty, 6), title: preset.title ?? "", ext: JSON.stringify(ext) } }] : []);
    }
    // Abilities and magick (M20 p. 533): this roll's successes lower the next casting's difficulty.
    if (form.powerMagick && r?.successes > 0 && !r.botch) {
      await setBoost(actor, "boostMagick", r.successes, title);
      await appendToMessage(r.message, `<p class="mta-good">${t("MTA20.Roll.FocusesCasting", { n: Math.min(3, r.successes) })}</p>`);
    }
    // Resisted rolls and teamwork (M20 pp. 390-391): someone else can roll against this, or join in.
    if (r && !preset.defence && !cap && !preset.ext && !form.extended && !preset.noFollowUp) await appendToMessage(r.message, "", [
      { action: "resistRoll", label: t("MTA20.Roll.Resist.Label"), icon: "fa-solid fa-people-arrows", tooltip: t("MTA20.Roll.Resist.Tooltip"), data: { who: actor.name, successes: r.botch ? 0 : r.successes, difficulty: diffFinal, title } },
      { action: "joinIn", label: t("MTA20.Roll.JoinIn.Label"), icon: "fa-solid fa-people-group", tooltip: t("MTA20.Roll.JoinIn.Tooltip"), data: { successes: r.botch ? 0 : r.successes, difficulty: diffFinal, title } }]);
    // Trying again after a failure is at +1 difficulty, adding up (M20 p. 391).
    if (r?.outcome === "failure" && !preset.defence && !cap && !preset.noFollowUp) await appendToMessage(r.message, "", [{ action: "retryTrait", label: t("MTA20.Roll.Retry.Label"), icon: "fa-solid fa-arrow-rotate-right",
      tooltip: t("MTA20.Roll.Retry.Tooltip"), data: { actor: actor.uuid, first: form.first ?? "", second: form.second ?? "", difficulty: num(form.difficulty, 6), needed: num(form.needed, 1), title: preset.title ?? "" } }]);
    return r;
  });
  if (toTray) return Turn.add(actor, { label: title, detail: t("MTA20.Roll.DiceDifficulty", { dice: full, difficulty: diffFinal }), full, willpower: !!form.willpower, exec });
  if (cap > 0) return exec({ pool: cap, willpower: preset.forceWillpower || !!form.willpower });
  return exec();
}

/** Quick Willpower roll (pool = permanent Willpower). */
export async function rollWillpower(actor) {
  return rollTrait(actor, { first: "willpower", title: t("MTA20.Roll.Trait.Willpower") });
}
