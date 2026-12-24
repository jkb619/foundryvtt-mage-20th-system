import { t } from "../i18n.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

/**
 * The Reality Ledger: a Storyteller overview of every player character's Willpower, Quintessence,
 * Paradox and health, with one-click Paradox, backlash and end-of-session Willpower refresh.
 */
export class RealityLedger extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "mta-reality-ledger",
    classes: ["mta20", "mta-ledger"],
    window: { title: "MTA20.Ledger.Title", icon: "fa-solid fa-scale-balanced", resizable: true },
    position: { width: 720, height: "auto" },
    actions: {
      paradox: RealityLedger.#onParadox,
      backlash: RealityLedger.#onBacklash,
      willpower: RealityLedger.#onWillpower,
      open: RealityLedger.#onOpen,
      refreshAll: RealityLedger.#onRefreshAll,
      scope: RealityLedger.#onScope,
      forget: RealityLedger.#onForget
    }
  };

  static PARTS = { body: { template: "systems/mta20/templates/apps/ledger.hbs" } };

  scope = "players";

  constructor(options) {
    super(options);
    this._hook = Hooks.on("updateActor", () => this.rendered && this.render());
    this._hook2 = Hooks.on("updateSetting", s => s.key === "mta20.realityNotices" && this.rendered && this.render());
  }

  _onClose(options) {
    Hooks.off("updateActor", this._hook);
    Hooks.off("updateSetting", this._hook2);
    super._onClose(options);
  }

  _actors() {
    const all = game.actors.filter(a => a.type !== "spirit" && a.type !== "creature");
    if (this.scope === "scene") {
      const ids = new Set(canvas.scene?.tokens.map(t => t.actor?.id).filter(Boolean));
      return all.filter(a => ids.has(a.id));
    }
    return all.filter(a => a.hasPlayerOwner);
  }

  async _prepareContext() {
    const rows = this._actors().map(a => {
      const s = a.system;
      return {
        id: a.id, name: a.name, img: a.img, type: a.type, isMage: a.type === "mage",
        wp: s.willpower, health: s.health, q: s.wheel?.quintessence ?? 0, p: s.wheel?.paradox ?? 0,
        perm: s.wheel?.permanent ?? 0, arete: s.arete ?? 0, danger: (s.wheel?.paradox ?? 0) >= 10 ? "high" : (s.wheel?.paradox ?? 0) >= 5 ? "mid" : ""
      };
    }).sort((a, b) => a.name.localeCompare(b.name));
    const { notices } = await import("./paradox.mjs");
    return { rows, scope: this.scope, empty: !rows.length, notices: notices() };
  }

  static #actor(target) { return game.actors.get(target.closest("[data-actor-id]").dataset.actorId); }
  static async #onParadox(event, target) {
    const a = RealityLedger.#actor(target);
    const w = a.system.wheel;
    if (target.dataset.op === "+") return a.addParadox(1);
    return a.update({ "system.wheel.paradox": Math.max(w.permanent, w.paradox - 1) });
  }
  static #onBacklash(event, target) { return game.mta20.rolls.rollBacklash(RealityLedger.#actor(target)); }
  static #onWillpower(event, target) {
    const a = RealityLedger.#actor(target);
    const wp = a.system.willpower;
    const v = target.dataset.op === "+" ? Math.min(wp.max, wp.value + 1) : Math.max(0, wp.value - 1);
    return a.update({ "system.willpower.value": v });
  }
  static #onOpen(event, target) { RealityLedger.#actor(target).sheet.render(true); }
  static async #onRefreshAll() {
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: "MTA20.Ledger.RefreshTitle" },
      content: `<p>${t("MTA20.Ledger.RefreshConfirm")}</p>`
    });
    if (!ok) return;
    for (const a of this._actors()) await a.update({ "system.willpower.value": a.system.willpower.max });
    ui.notifications.info(t("MTA20.Ledger.Refreshed"));
  }
  static #onScope(event, target) { this.scope = target.dataset.scope; this.render(); }
  static async #onForget(event, target) { const { removeNotice } = await import("./paradox.mjs"); await removeNotice(target.dataset.t); this.render(); }
}
