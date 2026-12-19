/** Dice Roller: roll any pool against any difficulty, optionally needing several successes. */
import { rollPool, render } from "./pool.mjs";

export async function quickRoll({ actor = null } = {}) {
  actor ??= canvas.tokens?.controlled[0]?.actor ?? game.user.character ?? null;
  const content = await render("dialog/quick-roll.hbs", { actorName: actor?.name ?? "", willpowerLeft: actor?.system?.willpower?.value ?? null });
  const form = await foundry.applications.api.DialogV2.wait({
    window: { title: "Dice Roller", icon: "fa-solid fa-dice-d10" },
    classes: ["mta20", "mta-dialog"],
    position: { width: 440 },
    content, rejectClose: false,
    render: (event, dialog) => {
      const el = dialog.element;
      const upd = () => {
        const d = Number(el.querySelector("[name=difficulty]").value) || 6;
        const n = Number(el.querySelector("[name=needed]").value) || 1;
        const extra = Math.max(0, d - 10);
        el.querySelector("[data-preview=summary]").textContent =
          `Each die showing ${Math.min(d, 10)} or more is a success${extra ? `; difficulty ${d} counts as 10 with ${extra} extra success${extra > 1 ? "es" : ""} needed` : ""}. ` +
          `${n + extra > 1 ? `${n + extra} successes needed.` : "One success is enough."}`;
      };
      el.addEventListener("input", upd); upd();
    },
    buttons: [
      { action: "roll", label: "Roll", icon: "fa-solid fa-dice-d10", default: true, callback: (e, b) => new foundry.applications.ux.FormDataExtended(b.form).object },
      { action: "cancel", label: "Cancel", icon: "fa-solid fa-xmark" }
    ]
  });
  if (!form || form === "cancel") return null;
  const pool = Math.max(0, Number(form.pool) || 0);
  const difficulty = Math.max(2, Number(form.difficulty) || 6);
  const needed = Math.max(1, Number(form.needed) || 1);
  return rollPool({
    actor: form.useActor ? actor : null,
    title: form.label?.trim() || "Dice Roll",
    subtitle: [form.specialty && "specialty", form.ignoreOnes && "damage or soak (1s ignored)"].filter(Boolean).join(" · "),
    pool, difficulty, needed, specialty: !!form.specialty, willpower: !!form.willpower, ignoreOnes: !!form.ignoreOnes,
    breakdown: `${pool} ${pool === 1 ? "die" : "dice"} chosen in the Dice Roller`
  });
}
