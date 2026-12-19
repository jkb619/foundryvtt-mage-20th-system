import { MTA } from "../config.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ItemSheetV2 } = foundry.applications.sheets;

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
      deleteItem: MtaItemSheet.#onDelete
    }
  };

  static PARTS = { body: { template: "systems/mta20/templates/item/item-sheet.hbs", scrollable: [".mta-item-body"] } };

  get title() { return this.item.name; }

  async _prepareContext(options) {
    const ctx = await super._prepareContext(options);
    const item = this.item;
    const s = item.system;
    const TE = foundry.applications.ux.TextEditor.implementation;
    Object.assign(ctx, {
      item, system: s, type: item.type, editable: this.isEditable, config: MTA, owned: !!item.actor,
      typeLabel: game.i18n.localize(CONFIG.Item.typeLabels?.[item.type] ?? item.type),
      enriched: await TE.enrichHTML(s.description ?? "", { relativeTo: item, secrets: item.isOwner }),
      sphereList: MTA.spheres.map(k => ({ key: k, label: (s.technocratic && MTA.sphereTechLabels[k]) || MTA.sphereLabels[k], value: s.spheres?.[k] ?? 0 })),
      attributeOptions: Object.fromEntries(Object.entries(MTA.attributeLabels)),
      abilityOptions: Object.fromEntries(Object.entries(MTA.abilityLabels)),
      groupOptions: { talent: "Talent", skill: "Skill", knowledge: "Knowledge" },
      styleOptions: game.mta20?.rolls?.ROTE_STYLES ?? { coincidental: "Coincidental", vulgar: "Vulgar", either: "Coincidental or vulgar" },
      roteParadox: item.roteParadox,
      damageOptions: MTA.damageTypes, weaponKinds: MTA.weaponKinds, armorSoaks: MTA.armorSoaks, wonderKinds: MTA.wonderKinds,
      powerKinds: MTA.powerKinds, meritCategories: MTA.meritCategories
    });
    if (item.type === "sphere") {
      ctx.ranks = await Promise.all((s.ranks ?? []).map(async r => ({ ...r, enriched: await TE.enrichHTML(r.html, { relativeTo: item }) })));
    }
    for (const t of ["ability", "background", "merit", "flaw", "rote", "weapon", "armor", "wonder", "sphere", "power", "gear", "affiliation", "sect", "archetype", "essence", "concept", "paradigm", "practice", "instrument"]) ctx[`is_${t}`] = item.type === t;
    if (item.type === "affiliation") {
      ctx.affinityChoices = MTA.spheres.map(k => ({ key: k, label: (s.technocratic && MTA.sphereTechLabels[k]) || MTA.sphereLabels[k], on: s.affinity.includes(k) }));
      ctx.categoryOptions = { "Traditions": "Traditions", "Technocratic Union": "Technocratic Union", "Disparates": "Disparates", "Nephandi": "Nephandi", "Marauders": "Marauders" };
    }
    ctx.dropToSheet = ["affiliation", "sect", "archetype", "essence", "concept", "paradigm", "practice", "instrument"].includes(item.type);
    ctx.is_focus = ["paradigm", "practice", "instrument"].includes(item.type);
    // Per-character details only make sense once the item belongs to someone (or for loose world items being prepared).
    ctx.showDetail = !item.pack && ["background", "merit", "flaw", "power", "wonder", "weapon", "armor", "gear"].includes(item.type);
    ctx.detailHint = ({ background: "For this character: who or what it is, and why (e.g. which allies, what the Sanctum looks like)",
      merit: "How this shows up for this character", flaw: "How this shows up for this character" })[item.type] ?? "Notes for this character";
    ctx.usable = ctx.owned && ["weapon", "rote", "ability", "background", "power"].includes(item.type);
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
  static #onChat() { return this.item.toChat(); }
  static async #onDelete() {
    const item = this.item;
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: "Delete Item" },
      content: `<p>Delete <b>${item.name}</b> from ${item.actor?.name ?? "this character"}?</p>`
    });
    if (!ok) return;
    await this.close();
    return item.delete();
  }
}
