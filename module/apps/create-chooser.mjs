/**
 * Create Actor (the Actors sidebar): after the type, how to make it. The Character Builder (step by step), the Character
 * Generator (random, or with the AI), a Tarot reading (the AI and the compendium's deck), or Foundry's blank sheet. Each
 * opens the existing window with the type preset. What can't work isn't offered: the Tarot needs the text AI (none at
 * the Basic tier) and the deck; the Builder has no creatures; the types follow the PDF library (Sorcerers with M20 Sorcerer).
 * For the Storyteller, "Chantry (cabal and base)" makes a whole cabal at once with the chantry generator instead.
 */
import { t } from "../i18n.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));

/** Each window's own name for an actor type (mortal is a "sleeper" to them). */
export const KIND = { mage: "mage", mortal: "sleeper", sorcerer: "sorcerer", spirit: "spirit", creature: "creature" };
/** The chooser's own entry for a whole cabal (not an actor type). */
export const CHANTRY = "chantry-cabal";
/** The ways an actor type can be made, given what's ready: { builder, generator, tarot, blank, chantry }. Pure. */
export function methodsFor(type, { ai = false, deck = false } = {}) {
  if (type === CHANTRY) return { builder: false, generator: false, tarot: false, blank: false, chantry: true };
  const k = KIND[type];
  return { builder: !!k && k !== "creature", generator: !!k, tarot: !!k && ai && deck, blank: true, chantry: false };
}

/** Open the chosen window with the type preset. Returns the window (or Foundry's dialog result for a blank sheet). */
export async function openMethod(method, type, blank) {
  const kind = KIND[type];
  if (method === "chantry") { const { openChantryGenerator } = await import("./chantry-generator.mjs"); return openChantryGenerator(); }
  if (method === "builder") { const { CharacterBuilder } = await import("./builder.mjs"); return new CharacterBuilder({ spec: { kind } }).render(true); }
  if (method === "generator") { const { CharacterGenerator } = await import("./generator.mjs"); const g = new CharacterGenerator(); g.inputs.type = kind; return g.render(true); }
  if (method === "tarot") { const { TarotReader } = await import("./tarot.mjs"); const r = new TarotReader(); Object.assign(r.opts, { reading: "character", create: "actor", actorType: kind }); return r.render(true); }
  return blank?.(type);
}

/** The chooser itself. types: the creatable actor types; blank(type): Foundry's own Create Actor dialog for that type. */
export async function chooseCreation({ types, preset = "", blank }) {
  const { aiReady } = await import("../ai/providers.mjs");
  const ready = { ai: !!aiReady(), deck: !!game.modules.get("mta-compendium")?.active };
  const first = types.includes(preset) ? preset : types.includes("mage") ? "mage" : types[0];
  const label = k => game.i18n.localize(CONFIG.Actor.typeLabels?.[k] ?? k);
  const cabal = game.user.isGM ? `<option value="${CHANTRY}">${esc(t("MTA20.CreateChooser.ChantryType"))}</option>` : "";
  const content = `<form class="mta-roll-form mta-create-chooser"><label>${t("MTA20.CreateChooser.Type")} <select name="type">${types.map(k => `<option value="${k}" ${k === first ? "selected" : ""}>${esc(label(k))}</option>`).join("")}${cabal}</select></label>
    <p class="mta-hint" data-how>${t("MTA20.CreateChooser.How")}${ready.ai ? ` ${t(ready.deck ? "MTA20.CreateChooser.HowAi" : "MTA20.CreateChooser.HowAiNoDeck")}` : ""}</p>
    <p class="mta-hint" data-how-chantry hidden>${t("MTA20.CreateChooser.HowChantry")}</p></form>`;
  const sync = el => {
    const type = el.querySelector("select[name=type]").value, m = methodsFor(type, ready);
    for (const [k, on] of Object.entries(m)) { const b = el.querySelector(`button[data-action="${k}"]`); if (b) b.hidden = !on; }
    el.querySelector("[data-how]").hidden = type === CHANTRY; el.querySelector("[data-how-chantry]").hidden = type !== CHANTRY;
  };
  const res = await foundry.applications.api.DialogV2.wait({
    window: { title: "MTA20.CreateChooser.Title", icon: "fa-solid fa-user-plus" }, classes: ["mta20", "mta-dialog", "mta-create-chooser-dialog"], position: { width: 460 }, content, rejectClose: false,
    buttons: [
      { action: "builder", label: "MTA20.CreateChooser.Builder", icon: "fa-solid fa-list-check", default: true, callback: (_e, b) => ({ method: "builder", type: b.form.elements.type.value }) },
      { action: "generator", label: "MTA20.CreateChooser.Generator", icon: "fa-solid fa-dice-d20", callback: (_e, b) => ({ method: "generator", type: b.form.elements.type.value }) },
      { action: "tarot", label: "MTA20.CreateChooser.Tarot", icon: "fa-solid fa-hat-wizard", class: "mta-ai", callback: (_e, b) => ({ method: "tarot", type: b.form.elements.type.value }) },
      { action: "blank", label: "MTA20.CreateChooser.Blank", icon: "fa-solid fa-file", callback: (_e, b) => ({ method: "blank", type: b.form.elements.type.value }) },
      { action: "chantry", label: "MTA20.CreateChooser.Chantry", icon: "fa-solid fa-place-of-worship", callback: () => ({ method: "chantry", type: CHANTRY }) }
    ],
    render: (_e, d) => {
      const el = d.element;
      el.querySelector('button[data-action="tarot"]')?.classList.add("mta-ai");
      el.querySelector("select[name=type]").addEventListener("change", () => sync(el));
      sync(el);
    }
  });
  if (!res || typeof res !== "object") return null;
  return openMethod(res.method, res.type, blank);
}
