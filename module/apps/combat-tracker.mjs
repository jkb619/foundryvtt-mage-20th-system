/**
 * Mage details in Foundry's own combat tracker (sidebar and pop-out), in place of a separate panel:
 *  - Each fighter's row, for the Storyteller and the character's owner: health and wound penalty, Willpower, Paradox
 *    (mages), defences held in reserve (dodge, block, parry, countermagick, a desperate dodge) and the zone.
 *    Mages with 5+ Paradox glow amber, 10+ red (an NPC's glow only for the Storyteller), and other players see a wound badge on hurt fighters.
 *  - Under the acting fighter, for its owner: the actions planned this turn (multiple actions: each action's dice out of
 *    the shared pool, what is rolled and what is held for defence), with a button to open the sheet.
 * Each player can turn the details off (System Settings → "Mage details in the combat tracker").
 */
import * as Turn from "../dice/turn.mjs";
import { tokenZone } from "../zones/zones.mjs";
import { t } from "../i18n.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const S = (k, d) => { try { return game.settings.get("mta20", k); } catch { return d; } };
let queued = false;

export function registerCombatTracker() {
  game.settings.register("mta20", "trackerDetails", {
    name: "MTA20.Settings.trackerDetails.Name",
    hint: "MTA20.Settings.trackerDetails.Hint",
    scope: "client", config: true, type: Boolean, default: true, onChange: () => rerender()
  });
  Hooks.on("renderCombatTracker", (app, html) => decorate(html?.nodeType === 1 ? html : html[0], app));
  // Things the tracker doesn't redraw for by itself: a fighter's sheet changing, a turn plan or reserved defence.
  Hooks.on("updateActor", actor => { if (game.combat?.combatants.some(c => c.actor === actor || c.actorId === actor.id)) rerender(); });
  Hooks.on("mta20TurnPlan", rerender);
  // Objects holding a stored spell are items: redraw when one changes.
  for (const h of ["createItem", "updateItem", "deleteItem"]) Hooks.on(h, item => { if (item.type === "tool" && item.parent && game.combat?.combatants.some(c => c.actor === item.parent)) rerender(); });
}

/** Redraw every combat tracker (the sidebar and any pop-out), at most once per frame. */
function rerender() {
  if (queued) return; queued = true;
  requestAnimationFrame(() => {
    queued = false;
    const T = foundry.applications?.sidebar?.tabs?.CombatTracker;
    const apps = new Set([ui.combat, ...(T ? [...(foundry.applications.instances?.values() ?? [])].filter(a => a instanceof T) : [])]);
    for (const a of apps) if (a?.rendered) a.render();
  });
}

function decorate(root, app) {
  if (!root) return;
  const combat = app?.viewed ?? game.combat;
  if (!combat) return;
  const details = S("trackerDetails", true);
  root.querySelectorAll("li.combatant[data-combatant-id]").forEach(li => {
    const c = combat.combatants.get(li.dataset.combatantId);
    const a = c?.actor;
    li.classList.remove("mta-paradox-mid", "mta-paradox-high");
    const p = a?.system?.wheel?.paradox ?? 0;
    // The glow shows a player character's Paradox to everyone; an NPC's only to the Storyteller.
    if (a?.type === "mage" && p >= 5 && (a.hasPlayerOwner || game.user.isGM)) li.classList.add(p >= 10 ? "mta-paradox-high" : "mta-paradox-mid");
    li.querySelectorAll(".mta-ct-bits, .mta-wound").forEach(e => e.remove());
    if (!a) return;
    if (!(game.user.isGM || a.isOwner)) {
      // Everyone else sees only a wound badge, as before.
      const pen = a.system?.health?.penalty;
      if (pen < 0) li.querySelector(".token-name .name, .token-name")?.insertAdjacentHTML("beforeend", ` <span class="mta-wound">${pen <= -99 ? t("MTA20.CombatTracker.Out") : pen}</span>`);
      return;
    }
    if (!details) return;
    const bits = bitsFor(c);
    if (bits.length) li.querySelector(".token-name")?.insertAdjacentHTML("beforeend", `<div class="mta-ct-bits">${bits.join("")}</div>`);
    li.querySelectorAll("[data-ct-hung], [data-ct-stored]").forEach(el => el.addEventListener("click", async ev => {
      ev.preventDefault(); ev.stopPropagation();
      const { releaseHung, releaseStored } = await import("../dice/sorcery.mjs");
      if (el.dataset.ctHung) return releaseHung(a, el.dataset.ctHung);
      return releaseStored(a, a.items.get(el.dataset.ctStored));
    }));
  });
  root.querySelector(".mta-ct-plan")?.remove();
  const cur = combat.started ? combat.combatant : null;
  const plan = details && cur ? planFor(cur) : "";
  if (plan) {
    root.querySelector(`li.combatant[data-combatant-id="${cur.id}"]`)?.insertAdjacentHTML("afterend", plan);
    root.querySelector(".mta-ct-plan [data-ct=sheet]")?.addEventListener("click", ev => { ev.preventDefault(); ev.stopPropagation(); cur.actor?.sheet.render(true); });
  }
}

/** The short facts under a fighter's name. */
function bitsFor(c) {
  const a = c.actor, s = a.system ?? {}, bits = [];
  const h = s.health;
  if (h?.status) {
    const out = h.penalty <= -99;
    bits.push(`<span class="hp ${h.penalty < 0 ? "hurt" : ""}" data-tooltip="${h.penalty < 0 && !out ? t("MTA20.CombatTracker.HealthPenalty", { n: h.penalty }) : t("MTA20.CombatTracker.Health")}"><i class="fa-solid fa-heart-pulse"></i> ${esc(h.status ?? "")}${h.penalty < 0 && !out ? ` <b>${h.penalty}</b>` : ""}</span>`);
  }
  if (s.willpower) bits.push(`<span data-tooltip="${t("MTA20.Roll.Trait.Willpower")}"><i class="fa-solid fa-fire-flame-curved"></i> ${s.willpower.value}</span>`);
  // Sorcerers: hung spells and objects holding a stored spell, each released with one click (one action, this turn).
  for (const h of a.type === "sorcerer" ? s.hung ?? [] : [])
    bits.push(`<a class="mta-ct-hung" data-ct-hung="${esc(h.id)}" data-tooltip="${t(h.level > 1 ? "MTA20.CombatTracker.HungOther" : "MTA20.CombatTracker.HungOne", { path: esc(h.path), level: h.level, successes: h.successes, note: h.note ? ` · ${esc(h.note)}` : "", n: Math.max(1, h.level) })}"><i class="fa-solid fa-bolt"></i> ${esc(h.name)}</a>`);
  for (const it of a.items.filter(i => i.type === "tool" && i.system.stored?.path))
    bits.push(`<a class="mta-ct-hung" data-ct-stored="${it.id}" data-tooltip="${t(it.system.stored.trigger ? "MTA20.CombatTracker.StoredTrigger" : "MTA20.CombatTracker.Stored", { item: esc(it.name), name: esc(it.system.stored.name), path: esc(it.system.stored.path), level: it.system.stored.level, trigger: esc(it.system.stored.trigger) })}"><i class="fa-solid fa-gem"></i> ${esc(it.system.stored.name)}</a>`);
  if (a.type === "sorcerer" && (s.hung?.length ?? 0) >= 2) bits.push(`<span class="hurt" data-tooltip="${t("MTA20.CombatTracker.HungPenaltyTip")}">${t("MTA20.CombatTracker.HungPenalty", { n: Math.floor(s.hung.length / 2) })}</span>`);
  if (a.type === "mage" && s.wheel) bits.push(`<span class="px ${s.wheel.paradox >= 10 ? "high" : s.wheel.paradox >= 5 ? "mid" : ""}" data-tooltip="${t("MTA20.CombatTracker.Paradox")}"><i class="fa-solid fa-burst"></i> ${s.wheel.paradox}</span>`);
  const def = a.flags?.mta20?.defence ?? {};
  const all = Turn.defencesFor(a); const held = (def.reserved ?? []).map(r => `${all[r.type]?.label ?? Turn.DEFENCES[r.type]?.label ?? r.type} ${r.dice}`);
  if (def.desperate) held.push(t("MTA20.CombatTracker.DesperateDodge", { n: def.desperate }));
  if (held.length) bits.push(`<span class="def" data-tooltip="${t("MTA20.CombatTracker.Reserved")}"><i class="fa-solid fa-shield-halved"></i> ${esc(held.join(", "))}</span>`);
  try {
    const z = c.token ? tokenZone(c.token) : null;
    if (z?.name) bits.push(`<span data-tooltip="${t("MTA20.CombatTracker.Zone")}"><i class="fa-solid fa-location-dot"></i> ${esc(z.name)}</span>`);
  } catch { /* no zones on this scene */ }
  return bits;
}

/** The acting fighter's plan this turn, for its owner (the Storyteller for NPCs). */
function planFor(cur) {
  const a = cur.actor;
  if (!a?.isOwner) return "";
  const v = Turn.view(a);
  if (!v.active) return "";
  const acts = v.actions.map(x => `<li class="${x.rolled ? "done" : ""}">${x.n}. ${esc(x.label)} <b>${x.extra ? t("MTA20.CombatTracker.Free") : t("MTA20.CombatTracker.Dice", { n: x.dice })}</b>${x.defence ? ` <i>${t("MTA20.CombatTracker.Held")}</i>` : ""}${x.rolled ? ` <i class="fa-solid fa-check"></i>${x.result != null && typeof x.result !== "object" ? ` ${esc(x.result)}` : ""}` : ""}</li>`).join("") || `<li><i>${t("MTA20.CombatTracker.NothingPlanned")}</i></li>`;
  return `<li class="mta-ct-plan"><div class="ph"><i class="fa-solid fa-layer-group"></i> ${t(v.desperate ? "MTA20.CombatTracker.TurnDesperate" : "MTA20.CombatTracker.Turn", { name: esc(a.name), used: v.used, pool: v.pool })}${v.poolModText ? ` (${esc(v.poolModText)})` : ""}
    <a data-ct="sheet" data-tooltip="${t("MTA20.CombatTracker.OpenSheet")}"><i class="fa-solid fa-user"></i></a></div><ul>${acts}</ul></li>`;
}
