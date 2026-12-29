import { MTA } from "../config.mjs";
import { aiCan } from "../ai/caps.mjs";
import { t } from "../i18n.mjs";
import { castAsDiff } from "../dice/bonuses.mjs";
import { techSphereName } from "../rules/optional-rules.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ItemSheetV2 } = foundry.applications.sheets;

/** What a status can be resisted with, in words, for the item sheet's select. */
async function resistOptions() {
  const SR = await import("../dice/status-resist.mjs");
  const word = k => k === "willpower" ? t("MTA20.Roll.Trait.Willpower") : k.startsWith("attribute.") ? MTA.attributeLabels[k.slice(10)] : k.startsWith("ability.") ? MTA.abilityLabels[k.slice(8)] : k;
  return Object.fromEntries(SR.RESIST_CHOICES.map(k => [k, k ? SR.resistParts(k).map(word).join(" + ") : t("MTA20.Combat.OnHit.ResistNone")]));
}

export class MtaItemSheet extends HandlebarsApplicationMixin(ItemSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["mta20", "mta-sheet", "item"],
    position: { width: 620, height: 640 },
    window: { resizable: true },
    form: { submitOnChange: true },
    actions: {
      setDots: MtaItemSheet.#onSetDots,
      use: MtaItemSheet.#onUse,
      toChat: MtaItemSheet.#onChat,
      deleteItem: MtaItemSheet.#onDelete,
      familiarDied: MtaItemSheet.#onFamiliarDied,
      addBonus: MtaItemSheet.#onAddBonus, removeBonus: MtaItemSheet.#onRemoveBonus,
      exportPdf: MtaItemSheet.#onExportPdf,
      describe: MtaItemSheet.#onDescribe,
      soundPlay: MtaItemSheet.#onSound, soundPick: MtaItemSheet.#onSound, soundMake: MtaItemSheet.#onSound, soundClear: MtaItemSheet.#onSound, soundSyr: MtaItemSheet.#onSound, soundSyrClear: MtaItemSheet.#onSound,
      vehicleRam: MtaItemSheet.#onVehicle, vehicleHit: MtaItemSheet.#onVehicle, vehicleBoom: MtaItemSheet.#onVehicle, vehicleRepair: MtaItemSheet.#onVehicle
    }
  };

  static PARTS = { body: { template: "systems/mta20/templates/item/item-sheet.hbs", scrollable: [".mta-item-body"] } };

  get title() { return this.item.name; }

  /** A PDF button in the window's title bar (print-ready item card; "Save as PDF" in the print dialog). */
  async _renderFrame(options) {
    const frame = await super._renderFrame(options);
    const header = frame.querySelector(".window-header");
    if (header && !header.querySelector("[data-action=exportPdf]")) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "header-control icon fa-solid fa-file-pdf";
      btn.dataset.action = "exportPdf";
      btn.dataset.tooltip = t("MTA20.ItemSheet.ExportPdfTip");
      btn.setAttribute("aria-label", t("MTA20.Sheet.Frame.ExportPdf"));
      header.insertBefore(btn, header.querySelector("[data-action=toggleControls], [data-action=close]"));
    }
    return frame;
  }

  /** An item's own sound: hear it, pick a file, make one with the AI, or go back to the usual one. */
  static async #onSound(event, el) {
    const CS = await import("../apps/combat-sound.mjs");
    const w = this.item, a = el.dataset.action;
    if (a === "soundPlay") {
      if (CS.hasOwnSound(w)) return CS.playItemSound({ item: w.uuid });
      if (w.type === "weapon") return CS.playCombatSound({ slot: CS.attackSlot({ kind: w.system.kind, damageType: w.system.damage?.type, base: w.system.damage?.base, clip: w.system.clip }), weapon: w.uuid });
      return null;
    }
    if (a === "soundClear") return w.update({ "system.sound": "" });
    if (a === "soundSyrClear") return w.update({ "system.syrinscape": "", "system.syrinscapeName": "" });
    if (a === "soundSyr") return CS.pickSyrinscape(w);
    if (a === "soundPick") {
      const FP = foundry.applications.apps.FilePicker.implementation;
      return new FP({ type: "audio", current: w.system.sound ?? "", callback: path => w.update({ "system.sound": path }) }).render(true);
    }
    el.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i>`;
    if (!(await CS.makeItemSoundByHand(w))) this.render();
  }

  static #onExportPdf() { return import("../apps/print-sheet.mjs").then(m => m.exportItemPdf(this.item)); }

  async _prepareContext(options) {
    const ctx = await super._prepareContext(options);
    const item = this.item;
    const s = item.system;
    const TE = foundry.applications.ux.TextEditor.implementation;
    Object.assign(ctx, {
      item, system: s, type: item.type, editable: this.isEditable, config: MTA, owned: !!item.actor,
      typeLabel: game.i18n.localize(CONFIG.Item.typeLabels?.[item.type] ?? item.type),
      enriched: await TE.enrichHTML(s.description ?? "", { relativeTo: item, secrets: item.isOwner }),
      sphereList: MTA.spheres.map(k => ({ key: k, label: (s.technocratic && techSphereName(k)) || MTA.sphereLabels[k], value: s.spheres?.[k] ?? 0 })),
      attributeOptions: Object.fromEntries(Object.entries(MTA.attributeLabels)),
      abilityOptions: Object.fromEntries(Object.entries(MTA.abilityLabels)),
      groupOptions: { talent: t("MTA20.ItemSheet.Group.talent"), skill: t("MTA20.ItemSheet.Group.skill"), knowledge: t("MTA20.ItemSheet.Group.knowledge") },
      styleOptions: game.mta20?.rolls?.ROTE_STYLES ?? { coincidental: t("MTA20.ItemSheet.Style.coincidental"), vulgar: t("MTA20.ItemSheet.Style.vulgar"), either: t("MTA20.ItemSheet.Style.either") },
      roteParadox: item.roteParadox,
      damageOptions: MTA.damageTypes, weaponKinds: MTA.weaponKinds, armorSoaks: MTA.armorSoaks, wonderKinds: MTA.wonderKinds,
      powerKinds: MTA.powerKinds, meritCategories: MTA.meritCategories
    });
    {
      const CS = await import("../apps/combat-sound.mjs");
      if (["weapon", "gear", "armor"].includes(item.type)) {
        ctx.onHitOptions = Object.fromEntries(["", ...CS.ON_HIT].map(k => [k, t(`MTA20.Combat.OnHit.${k || "none"}`)]));
        ctx.deliveryOptions = Object.fromEntries(["", "injected", "ingested", "inhaled", "contact"].map(k => [k, t(`MTA20.ItemSheet.Delivery.${k || "none"}`)]));
        ctx.onHitOnOptions = { target: t("MTA20.Combat.OnHit.OnTarget"), wielder: t("MTA20.Combat.OnHit.OnWielder") };
        ctx.armorOnOptions = { striker: t("MTA20.Combat.OnHit.OnStriker"), wearer: t("MTA20.Combat.OnHit.OnWearer") };
      }
      ctx.resistOptions = await resistOptions();
      ctx.soundable = CS.canHaveSound(item);
      if (ctx.soundable) {
        ctx.soundKind = CS.usualSoundLabel(item);
        ctx.soundName = String(s.sound ?? "").split("/").pop();
        ctx.soundAi = this.isEditable && await CS.canMakeSounds();
        // Syrinscape: the Storyteller who controls it can choose one; anyone sees the one chosen.
        const Syr = await import("../apps/syrinscape.mjs");
        ctx.soundSyr = this.isEditable && game.user.isGM && Syr.syrinscapeAvailable();
        ctx.soundSyrShow = ctx.soundSyr || !!s.syrinscape;
      }
    }
    if (item.type === "sphere") {
      ctx.ranks = await Promise.all((s.ranks ?? []).map(async r => ({ ...r, enriched: await TE.enrichHTML(r.html, { relativeTo: item }) })));
    }
    for (const t of ["ability", "background", "merit", "flaw", "rote", "weapon", "armor", "wonder", "sphere", "power", "gear", "affiliation", "sect", "archetype", "essence", "concept", "paradigm", "practice", "instrument", "path", "ritual", "phenomenon", "society", "tool", "vehicle"]) ctx[`is_${t}`] = item.type === t;
    // Bonuses the item gives one kind of roll (dice/bonuses.mjs).
    ctx.bonusable = ["weapon", "armor", "wonder", "gear"].includes(item.type);
    if (ctx.bonusable) {
      const B = await import("../dice/bonuses.mjs");
      ctx.bonusRows = (s.bonuses ?? []).map((b, i) => ({ ...b, i, castOnly: b.applies === "cast" }));
      // Primium is for a Technocrat in good standing (M20 p. 659): a warning on a non-Technocrat's item, nothing stopped.
      ctx.primiumWarn = (s.primium ?? 0) > 0 && !!this.item.parent && !this.item.parent.system?.technocratic;
      ctx.bonusApplies = Object.fromEntries(B.appliesChoices().map(c => [c.value, c.label]));
      ctx.bonusKinds = { dice: t("MTA20.StMods.App.KindDice"), diff: t("MTA20.StMods.App.KindDiff") };
      ctx.bonusDiffOnly = { diff: ctx.bonusKinds.diff };
      ctx.bonusWhen = Object.fromEntries(B.WHEN.map(w => [w, t(`MTA20.Bonus.When${w[0].toUpperCase()}${w.slice(1)}`)]));
    }
    if (item.type === "vehicle") {
      ctx.vehicleClasses = Object.fromEntries(Object.entries(MTA.vehicleClasses).map(([k, v]) => [k, v.label]));
      ctx.vehicleSkills = { drive: t("MTA20.ItemSheet.VehicleSkill.drive"), pilot: t("MTA20.ItemSheet.VehicleSkill.pilot"), jetpack: t("MTA20.ItemSheet.VehicleSkill.jetpack"), helmsman: t("MTA20.ItemSheet.VehicleSkill.helmsman") };
      ctx.vehicleChart = Object.entries(MTA.vehicleClasses).map(([k, c]) => ({ label: c.label, rows: MTA.vehicleChart.filter(r => r.cls === k) })).filter(g => g.rows.length);
    }
    // Sorcerer items (M20 Sorcerer): their own badge, dot scales and the Path's own Aspects.
    ctx.is_sorcerer = ["path", "ritual", "phenomenon", "society", "tool"].includes(item.type);
    if (ctx.is_sorcerer) {
      ctx.ritualBoosts = MTA.sorcerer.ritualBoosts;
      ctx.toolKinds = Object.fromEntries(["tool", "artifact", "lesser", "potion", "creation", "stored"].map(k => [k, t(`MTA20.ItemSheet.ToolKind.${k}`)]));
      ctx.aspectKeys = Object.keys(MTA.sorcerer.aspects).join(", ");
      ctx.aspectsText = (s.aspects ?? []).join(", ");
      ctx.pathsText = (s.paths ?? []).join(", ");
      ctx.phenomenaText = (s.phenomena ?? []).join(", ");
      ctx.sorcLevels = (s.levels ?? []).map((text, i) => ({ dots: "●".repeat(i + 1), text })).filter(l => l.text);
      ctx.sorcSpecial = s.special ?? [];
    }
    if (item.type === "affiliation") {
      ctx.affinityChoices = MTA.spheres.map(k => ({ key: k, label: (s.technocratic && techSphereName(k)) || MTA.sphereLabels[k], on: s.affinity.includes(k) }));
      ctx.categoryOptions = { "Traditions": t("MTA20.ItemSheet.Category.Traditions"), "Technocratic Union": t("MTA20.ItemSheet.Category.Technocracy"), "Disparates": t("MTA20.ItemSheet.Category.Disparates"), "Nephandi": t("MTA20.ItemSheet.Category.Nephandi"), "Marauders": t("MTA20.ItemSheet.Category.Marauders") };
    }
    ctx.dropToSheet = ["affiliation", "sect", "archetype", "essence", "concept", "paradigm", "practice", "instrument"].includes(item.type);
    ctx.is_focus = ["paradigm", "practice", "instrument"].includes(item.type);
    // Per-character details only make sense once the item belongs to someone (or for loose world items being prepared).
    ctx.showDetail = !item.pack && ["background", "merit", "flaw", "power", "wonder", "weapon", "armor", "gear", "vehicle"].includes(item.type);
    ctx.detailHint = t(({ background: "MTA20.ItemSheet.DetailHint.background", merit: "MTA20.ItemSheet.DetailHint.merit", flaw: "MTA20.ItemSheet.DetailHint.merit" })[item.type] ?? "MTA20.ItemSheet.DetailHint.other");
    ctx.canDescribe = this.isEditable && !item.pack && aiCan("text");
    ctx.usable = ctx.owned && ["weapon", "rote", "ability", "background", "power", "vehicle"].includes(item.type);
    // A Familiar/Companion on a character: the Paradox it holds, and what happens if it dies (M20 pp. 315-316).
    if (item.type === "background" && item.parent && /familiar|companion/i.test(item.name) && (Number(item.system.value) || 0) > 0)
      ctx.familiar = { held: Number(item.getFlag("mta20", "familiarParadox") ?? 0) || 0, cap: 5 * (Number(item.system.value) || 0), feed: Number(item.system.value) || 0 };
    return ctx;
  }

  /** Turn the affinity checkboxes into the affinity array before the schema check, which would drop the unknown keys. */
  _processFormData(event, form, formData) {
    const data = super._processFormData(event, form, formData);
    const flags = data.system?.affinityFlags;
    if (flags) {
      data.system.affinity = MTA.spheres.filter(k => flags[k]);
      delete data.system.affinityFlags;
    }
    // Sorcerer items: comma-separated lists into arrays.
    const toList = v => String(v ?? "").split(",").map(x => x.trim()).filter(Boolean);
    for (const [field, key] of [["aspectsText", "aspects"], ["pathsText", "paths"], ["phenomenaText", "phenomena"]]) {
      if (data.system && field in data.system) { data.system[key] = toList(data.system[field]); delete data.system[field]; }
    }
    // A bonus for casting is a difficulty change only (no dice into Arete): a dice one turns into its difficulty match.
    const bn = data.system?.bonuses;
    if (bn && typeof bn === "object") for (const k of Object.keys(bn)) bn[k] = castAsDiff(bn[k]);
    return data;
  }

  static async #onSetDots(event, target) {
    if (!this.isEditable) return;
    const path = target.closest("[data-path]").dataset.path;
    let value = Number(target.dataset.value);
    if (foundry.utils.getProperty(this.item, path) === value) value -= 1;
    return this.item.update({ [path]: value });
  }
  static #onUse() { return this.item.use(); }
  static #onAddBonus() { return this.item.update({ "system.bonuses": [...(this.item.system.bonuses ?? []).map(b => ({ ...b })), { applies: "all", kind: "dice", value: 1, when: "always" }] }); }
  static #onRemoveBonus(_e, el) { const i = Number(el.dataset.index); return this.item.update({ "system.bonuses": (this.item.system.bonuses ?? []).filter((_, k) => k !== i).map(b => ({ ...b })) }); }
  static async #onDescribe() { const D = await import("../ai/describe.mjs"); return D.describeItem(this.item); }
  /** Vehicle buttons: ram or crash, damage, the exploding tank, repairs. */
  static async #onVehicle(event, target) {
    const V = await import("../dice/vehicles.mjs");
    const item = this.item, actor = item.actor;
    switch (target.dataset.action) {
      case "vehicleRam": return V.ramWith(actor, item);
      case "vehicleHit": return V.hitVehicle(item);
      case "vehicleBoom": return V.explodeVehicle(actor, item);
      case "vehicleRepair": return item.update({ "system.structure.value": item.system.structure.max });
    }
  }

  /** Choosing a vehicle from the M20 charts fills in its traits. */
  _onRender(context, options) {
    super._onRender?.(context, options);
    this.element.querySelector("[data-vehicle-preset]")?.addEventListener("change", async ev => {
      const name = ev.target.value;
      if (!name) return;
      const V = await import("../dice/vehicles.mjs");
      const sys = V.fromChart(name);
      if (sys) await this.item.update({ system: sys, ...(this.item.name === "New Vehicle" || this.item.name === t("MTA20.Sheet.NewItem.vehicle") || /^vehicle$/i.test(this.item.name) ? { name } : {}) });
    });
  }
  static #onChat() { return this.item.toChat(); }
  /** The Familiar dies: the mage's losses (M20 p. 316), after a confirmation. */
  static async #onFamiliarDied() {
    const actor = this.document.parent;
    if (!actor) return;
    const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: t("MTA20.Familiar.DiedConfirmTitle") }, content: `<p>${t("MTA20.Familiar.DiedConfirm", { name: foundry.utils.escapeHTML(this.document.name), n: 2 * (Number(this.document.system.value) || 0) })}</p>` });
    if (ok) await (await import("../rules/familiar.mjs")).familiarDies(actor, this.document);
  }

  static async #onDelete() {
    const item = this.item;
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: "MTA20.ItemSheet.DeleteTitle" },
      content: `<p>${item.actor ? t("MTA20.ItemSheet.DeleteContent", { name: item.name, actor: item.actor.name }) : t("MTA20.ItemSheet.DeleteContentNoActor", { name: item.name })}</p>`
    });
    if (!ok) return;
    await this.close();
    return item.delete();
  }
}
