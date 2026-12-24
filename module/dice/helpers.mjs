/**
 * Pieces every roll shares: the roll window (a form dialog, with its "More options" folds), the adjust window for rolls
 * that go straight to the dice (damage, soak, Rage, Paradox backlash), extra lines and buttons on a posted card, whether
 * a roll goes to the "This turn" tray, and the bonus that magick and violence pass to each other.
 */
import { render } from "./pool.mjs";
import * as Turn from "./turn.mjs";
import { t } from "../i18n.mjs";

const DialogV2 = () => foundry.applications.api.DialogV2;
export const FDE = () => foundry.applications.ux.FormDataExtended;
export const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
export const setting = k => game.settings.get("mta20", k);

/** Open a form dialog and resolve with its form data (or null if closed). */
export async function formDialog({ title, template, data, label = "MTA20.Common.Roll", icon = "fa-solid fa-dice-d10", render: onRender, width = 440 }) {
  const content = await render(template, data);
  return DialogV2().wait({
    window: { title, icon: "fa-solid fa-moon" },
    classes: ["mta20", "mta-dialog"],
    position: { width },
    content,
    rejectClose: false,
    render: (event, dialog) => { foldAdvanced(dialog.element); return onRender?.(event, dialog); },
    buttons: [{
      action: "roll", label, icon, default: true,
      callback: (event, button) => new (FDE())(button.form).object
    }, { action: "cancel", label: "MTA20.Common.Cancel", icon: "fa-solid fa-xmark" }]
  }).then(r => (r && r !== "cancel" ? r : null));
}

/**
 * "More options" folds in the roll windows: remembered open or closed per window (in this browser), and opened
 * when the window marks something inside as in play (data-force-open).
 */
function foldAdvanced(root) {
  for (const d of root.querySelectorAll("details[data-adv]")) {
    const key = `mta20.adv.${d.dataset.adv}`;
    d.open = d.hasAttribute("data-force-open") || localStorage.getItem(key) === "1";
    d.addEventListener("toggle", () => localStorage.setItem(key, d.open ? "1" : "0"));
  }
}

/** Whether a roll should go to the "This turn" tray instead of rolling now. */
export function queued(actor, opts) { return !opts.direct && (opts.queue || Turn.isActive(actor)); }

/* -------------------------------------------- */
/*  Magick and violence (M20 pp. 413-415)       */
/* -------------------------------------------- */
/** Is this actor in a combat that has started? (Fast-casting applies in a fight.) */
export function inFight(actor) { return !!game.combat?.started && game.combat.combatants.some(c => c.actor?.id === actor.id); }
/** A pending bonus from magick to the next attack, or from violence to the next casting: {n, from}. */
export const boostOf = (actor, key) => { const b = actor.getFlag?.("mta20", key); return b?.n > 0 ? b : null; };
export async function setBoost(actor, key, n, from) { await actor.setFlag("mta20", key, { n: Math.max(1, Math.min(3, n)), from }); }
export async function clearBoost(actor, key) { if (actor.getFlag?.("mta20", key)) await actor.unsetFlag("mta20", key); }

/** Add extra HTML and buttons to a posted roll card. */
export function buttonsHtml(buttons = []) {
  return buttons.map(b => `<button type="button" class="mta-chat-btn${b.cls ? " " + b.cls : ""}" data-mta-action="${b.action}" ${Object.entries(b.data ?? {})
    .map(([k, v]) => `data-${k}="${foundry.utils.escapeHTML(String(v))}"`).join(" ")}${b.tooltip ? ` data-tooltip="${foundry.utils.escapeHTML(b.tooltip)}"` : ""}><i class="${b.icon}"></i> ${foundry.utils.escapeHTML(b.label)}</button>`).join("");
}

export async function appendToMessage(message, html, buttons = []) {
  if (!html && !buttons.length) return;
  const btn = buttonsHtml(buttons);
  const tpl = document.createElement("template");
  tpl.innerHTML = message.content;
  const slot = tpl.content.querySelector(".mta-extra") ?? tpl.content.firstElementChild;
  slot.insertAdjacentHTML("beforeend", `${html}${btn ? `<div class="mta-card-buttons">${btn}</div>` : ""}`);
  await message.update({ content: tpl.innerHTML });
}

/**
 * Before a roll that used to go straight to the dice (damage, soak, Rage, Paradox backlash): a small window with the
 * rules' values filled in, so an ad hoc effect can change the pool, difficulty or automatic successes.
 * @returns {Promise<{pool, difficulty, auto, needed, note}|null>} null when cancelled
 */
export async function adjustRoll({ actor, label, pool, difficulty = 6, auto = 0, needed = 1, breakdown = "", hint = "", showNeeded = false, button = "MTA20.Common.Roll" }) {
  const form = await formDialog({
    title: actor?.name ? t("MTA20.Dice.Adjust.Title", { name: actor.name, label }) : label, template: "dialog/adjust-roll.hbs", width: 400,
    data: { label, pool, difficulty, auto, needed, breakdown, hint, showNeeded }, label: button, icon: "fa-solid fa-dice-d10"
  });
  if (!form) return null;
  const out = { pool: Math.max(0, num(form.pool, pool)), difficulty: Math.max(2, num(form.difficulty, difficulty)),
    auto: Math.max(0, num(form.auto, auto)), needed: Math.max(1, num(form.needed, needed)) };
  const changed = [out.pool !== pool ? t("MTA20.Dice.Adjust.Pool", { from: pool, to: out.pool }) : "",
    out.difficulty !== difficulty ? t("MTA20.Dice.Adjust.Difficulty", { from: difficulty, to: out.difficulty }) : "",
    out.auto !== auto ? t("MTA20.Dice.Adjust.Auto", { n: out.auto }) : "", out.needed !== needed ? t("MTA20.Dice.Adjust.Needed", { n: out.needed }) : ""].filter(Boolean);
  out.note = changed.length ? t("MTA20.Dice.Adjust.Note", { list: changed.join(", ") }) : "";
  return out;
}
