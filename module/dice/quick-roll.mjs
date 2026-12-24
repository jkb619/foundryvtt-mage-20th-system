/** Dice Roller: roll any pool against any difficulty, optionally needing several successes. */
import { rollPool, render } from "./pool.mjs";
import { t } from "../i18n.mjs";

export async function quickRoll({ actor = null } = {}) {
  actor ??= canvas.tokens?.controlled[0]?.actor ?? game.user.character ?? null;
  const content = await render("dialog/quick-roll.hbs", { actorName: actor?.name ?? "", willpowerLeft: actor?.system?.willpower?.value ?? null });
  const form = await foundry.applications.api.DialogV2.wait({
    window: { title: "MTA20.Dice.QuickRoll.Title", icon: "fa-solid fa-dice-d10" },
    classes: ["mta20", "mta-dialog"],
    position: { width: 440 },
    content, rejectClose: false,
    render: (event, dialog) => {
      const el = dialog.element;
      const upd = () => {
        const d = Number(el.querySelector("[name=difficulty]").value) || 6;
        const n = Number(el.querySelector("[name=needed]").value) || 1;
        const extra = Math.max(0, d - 10);
        const first = !extra ? t("MTA20.Dice.QuickRoll.Summary", { face: Math.min(d, 10) })
          : t(extra > 1 ? "MTA20.Dice.QuickRoll.SummaryOverOther" : "MTA20.Dice.QuickRoll.SummaryOverOne", { face: Math.min(d, 10), difficulty: d, extra });
        el.querySelector("[data-preview=summary]").textContent =
          `${first} ${n + extra > 1 ? t("MTA20.Dice.QuickRoll.NeededMany", { n: n + extra }) : t("MTA20.Dice.QuickRoll.NeededOne")}`;
      };
      el.addEventListener("input", upd); upd();
    },
    buttons: [
      { action: "roll", label: "MTA20.Common.Roll", icon: "fa-solid fa-dice-d10", default: true, callback: (e, b) => new foundry.applications.ux.FormDataExtended(b.form).object },
      { action: "cancel", label: "MTA20.Common.Cancel", icon: "fa-solid fa-xmark" }
    ]
  });
  if (!form || form === "cancel") return null;
  const pool = Math.max(0, Number(form.pool) || 0);
  const difficulty = Math.max(2, Number(form.difficulty) || 6);
  const needed = Math.max(1, Number(form.needed) || 1);
  return rollPool({
    actor: form.useActor ? actor : null,
    title: form.label?.trim() || t("MTA20.Dice.QuickRoll.DefaultTitle"),
    subtitle: [form.specialty && t("MTA20.Dice.QuickRoll.SubSpecialty"), form.ignoreOnes && t("MTA20.Dice.QuickRoll.SubIgnoreOnes")].filter(Boolean).join(" · "),
    pool, difficulty, needed, specialty: !!form.specialty, willpower: !!form.willpower, ignoreOnes: !!form.ignoreOnes,
    breakdown: t(pool === 1 ? "MTA20.Dice.QuickRoll.BreakdownOne" : "MTA20.Dice.QuickRoll.BreakdownOther", { n: pool })
  });
}
