import { MTA } from "../config.mjs";
import * as XP from "../rules/experience.mjs";
import { t } from "../i18n.mjs";
import { initiativeBonus } from "../dice/bonuses.mjs";
import { ruleOn } from "../rules/optional-rules.mjs";
import { storytellerConditions } from "../dice/st-mods.mjs";
import { initiativeRating } from "../dice/initiative.mjs";

export class MtaActor extends Actor {
  /**
   * Create Actor: first how to make it (the Builder, the Generator, a Tarot reading or a blank sheet: create-chooser.mjs),
   * then Foundry's own dialog for a blank one. Sorcerers only with M20 Sorcerer in the PDF library.
   */
  static async createDialog(data = {}, createOptions = {}, options = {}) {
    const { creatableActorTypes } = await import("../rules/books.mjs");
    const types = await creatableActorTypes(options.types ?? this.TYPES);
    const blank = type => super.createDialog({ ...data, type }, createOptions, { ...options, types });
    if (options.blank) return super.createDialog(data, createOptions, { ...options, types });
    const { chooseCreation } = await import("../apps/create-chooser.mjs");
    return chooseCreation({ types, preset: data.type ?? "", blank });
  }

  /** Label a Sphere using Technocratic names when the actor is a Technocrat. */
  sphereLabel(key) {
    // Technocratic Sphere names are an optional rule (M20 p. 512), on by default here; the Victorian Age has its own (VA p. 130).
    if (this.system.technocratic && MTA.sphereTechLabels[key] && ruleOn("technocratic-spheres")) return MTA.sphereTechLabels[key];
    return MTA.sphereLabels[key] ?? key;
  }

  getRollData() {
    const data = { ...super.getRollData() };   // (a copy: Foundry hands back this.system itself, and the bonus mustn't stick to it)
    const base = this.system.initiative ?? { rating: 0 };
    // Items and Storyteller modifiers for initiative ("+1 initiative from the ghost-step charm") add to the rating.
    const bonus = initiativeBonus(this, storytellerConditions(this, { kind: "initiative" }));
    data.initiative = { ...base, rating: (base.rating ?? 0) + bonus.total, bonus: bonus.total };
    return data;
  }

  /** Default token settings for each actor type. */
  async _preCreate(data, options, user) {
    if ((await super._preCreate(data, options, user)) === false) return false;
    const proto = { displayBars: CONST.TOKEN_DISPLAY_MODES.OWNER_HOVER, displayName: CONST.TOKEN_DISPLAY_MODES.OWNER_HOVER };
    if (["mage", "mortal", "creature", "sorcerer"].includes(this.type)) {
      Object.assign(proto, { bar1: { attribute: "health" }, bar2: { attribute: "willpower" } });
      if (this.type === "mage" && !data.prototypeToken?.actorLink) proto.actorLink = true;
    }
    if (this.type === "spirit") Object.assign(proto, { bar1: { attribute: "essence" }, bar2: { attribute: "willpower" } });
    if (!data.img) this.updateSource({ img: `systems/mta20/assets/icons/${this.type}.svg` });
    this.updateSource({ prototypeToken: foundry.utils.mergeObject(proto, data.prototypeToken ?? {}) });
  }

  /** Editing the health bar on a token converts the change into bashing damage or healing. */
  async _preUpdate(changed, options, user) {
    if ((await super._preUpdate(changed, options, user)) === false) return false;
    // Raising a trait pays for it with experience (when this character pays with experience); unaffordable raises are refused.
    if (user.id === game.user.id && XP.chargeActorUpdate(this, changed, options) === false) return false;
    // A Sphere the character's affiliation can never learn (the Batini and Entropy): a warning, the Storyteller's call.
    if (user.id === game.user.id && this.type === "mage") {
      const { FORBIDDEN_SPHERES } = await import("../rules/creation.mjs");
      const aff = foundry.utils.getProperty(changed, "system.identity.affiliation") ?? this.system.identity?.affiliation, rule = FORBIDDEN_SPHERES[aff];
      for (const k of rule?.spheres ?? []) {
        const v = foundry.utils.getProperty(changed, `system.spheres.${k}.value`);
        if (v > 0 && v > (this.system.spheres?.[k]?.value ?? 0)) ui.notifications.warn(t("MTA20.Creation.Warn.SphereForbiddenSheet", { name: this.name, affiliation: aff, sphere: MTA.sphereLabels[k], ref: rule.ref }));
      }
    }
    const hv = foundry.utils.getProperty(changed, "system.health.value");
    if (hv !== undefined && this.type !== "spirit" && !options.mtaHealth) {
      const h = this.system.health;
      const diff = h.value - hv;
      const upd = this._damageChanges(diff > 0 ? diff : 0, "bashing");
      if (diff < 0) Object.assign(upd, this._healChanges(-diff));
      delete changed.system.health.value;
      foundry.utils.mergeObject(changed, foundry.utils.expandObject(upd));
    }
  }

  /** Compute the update for taking damage, including bashing rolling over into lethal (M20 p. 406). */
  _damageChanges(amount, type) {
    const h = this.system.health;
    let { bashing, lethal, aggravated } = h;
    const max = h.max;
    for (let i = 0; i < amount; i++) {
      const filled = bashing + lethal + aggravated;
      // On a full track, worse damage pushes lesser damage off the chart; past that, the character dies.
      if (type === "aggravated") {
        aggravated++;
        if (filled >= max) { if (bashing) bashing--; else if (lethal) lethal--; }
      } else if (type === "lethal") {
        lethal++;
        if (filled >= max && bashing) bashing--;
      } else {
        // A full track turns further bashing damage into lethal, starting at the top.
        if (filled >= max) { if (bashing) { bashing--; lethal++; } else { lethal++; } }
        else bashing++;
      }
    }
    return { "system.health.bashing": bashing, "system.health.lethal": Math.min(lethal, 50), "system.health.aggravated": Math.min(aggravated, 50) };
  }

  /** Heal the least serious damage first unless a type is given. */
  _healChanges(amount, type = null) {
    let { bashing, lethal, aggravated } = this.system.health;
    for (let i = 0; i < amount; i++) {
      if ((!type || type === "bashing") && bashing) bashing--;
      else if ((!type || type === "lethal") && lethal) lethal--;
      else if ((!type || type === "aggravated") && aggravated) aggravated--;
    }
    return { "system.health.bashing": bashing, "system.health.lethal": lethal, "system.health.aggravated": aggravated };
  }

  async applyDamage(amount, type = "lethal", { detail = "", exchange = "" } = {}) {
    if (this.type === "spirit") {
      const e = this.system.essence;
      await this.update({ "system.essence.value": Math.max(0, e.value - amount) });
    } else await this.update(this._damageChanges(amount, type), { mtaHealth: true });
    return this._postHealthNote(t(`MTA20.Actor.HealthNote.Takes.${["bashing", "lethal", "aggravated"].includes(type) ? type : "other"}`, { n: amount, type, detail: foundry.utils.escapeHTML(detail) }), { exchange });
  }

  async healDamage(amount, type = null) {
    if (this.type === "spirit") {
      const e = this.system.essence;
      await this.update({ "system.essence.value": Math.min(e.max, e.value + amount) });
      return this._postHealthNote(t("MTA20.Actor.HealthNote.Heals.any", { n: amount }));
    }
    // Say what was actually healed: no more than the wounds there were.
    const hurt = () => ["bashing", "lethal", "aggravated"].reduce((n, k) => n + (Number(this.system.health?.[k]) || 0), 0);
    const before = hurt();
    await this.update(this._healChanges(amount, type), { mtaHealth: true });
    const n = Math.max(0, before - hurt());
    this._postHealthNote(t(`MTA20.Actor.HealthNote.Heals.${!n ? "none" : !type ? "any" : ["bashing", "lethal", "aggravated"].includes(type) ? type : "other"}`, { n, type }));
    return n;
  }

  _postHealthNote(text, { exchange = "" } = {}) {
    const s = this.system;
    const status = this.type === "spirit" ? t("MTA20.Actor.HealthNote.Essence", { value: s.essence.value, max: s.essence.max }) : s.health.status;
    const now = !s.health?.penalty || this.type === "spirit" ? t("MTA20.Actor.HealthNote.Now", { status })
      : s.health.penalty <= -99 ? t("MTA20.Actor.HealthNote.NowOut", { status }) : t("MTA20.Actor.HealthNote.NowPenalty", { status, n: s.health.penalty });
    return ChatMessage.implementation.create({
      speaker: ChatMessage.implementation.getSpeaker({ actor: this }),
      flags: { mta20: { kind: "health", ...(exchange ? { exchange } : {}) } },
      content: `<div class="mta-card mta-health-note"><img src="${this.img}" alt=""/><p>${t("MTA20.Actor.HealthNote.Line", { name: `<b>${this.name}</b>`, text })}<br><span>${now}</span></p></div>`,
      whisper: game.settings.get("mta20", "whisperHealth") ? ChatMessage.implementation.getWhisperRecipients("GM").map(u => u.id).concat([game.user.id]) : []
    });
  }

  /** Add Paradox to the wheel; Paradox cancels Quintessence when they meet (M20 p. 331). */
  async addParadox(n) {
    // Mages, and anyone who fires a Device or Talisman (M20 pp. 651-652: the Paradox goes on the user's wheel).
    if (!this.system.wheel) return;
    const w = this.system.wheel;
    const paradox = Math.min(20, w.paradox + n);
    const quintessence = Math.min(w.quintessence, 20 - paradox);
    await this.update({ "system.wheel.paradox": paradox, "system.wheel.quintessence": quintessence });
  }

  /** Gain Quintessence; it stops when it reaches the Paradox points. */
  async addQuintessence(n) {
    if (this.type !== "mage") return;
    const w = this.system.wheel;
    await this.update({ "system.wheel.quintessence": Math.max(0, Math.min(20 - w.paradox, w.quintessence + n)) });
  }

  async spendWillpower(n = 1) {
    const wp = this.system.willpower;
    if (wp.value < n) { ui.notifications.warn(t("MTA20.Actor.Warn.NoWillpower", { name: this.name })); return false; }
    await this.update({ "system.willpower.value": wp.value - n });
    return true;
  }
}

export class MtaItem extends Item {
  /** The Create Item dialog: Sorcerer Paths, rituals, psychic powers, societies and tools only with M20 Sorcerer. */
  static async createDialog(data = {}, createOptions = {}, options = {}) {
    const { creatableItemTypes } = await import("../rules/books.mjs");
    return super.createDialog(data, createOptions, { ...options, types: await creatableItemTypes(options.types ?? this.TYPES) });
  }

  async _preCreate(data, options, user) {
    if ((await super._preCreate(data, options, user)) === false) return false;
    if (!data.img) this.updateSource({ img: `systems/mta20/assets/icons/${this.type}.svg` });
    // A rote (or a new Ability or Background) on a character who pays with experience costs experience.
    if (this.parent instanceof Actor && user.id === game.user.id && options.mtaXp !== false) {
      // A story-only Background can't be bought with experience (M20 p. 336).
      const no = this.type === "background" ? XP.xpBackgroundRefusal(this.parent, this.name) : "";
      if (no) { ui.notifications.warn(no); return false; }
      const cost = XP.itemCost(this.parent, { ...data, type: this.type, system: this.system.toObject?.() ?? data.system });
      if (!XP.canAfford(this.parent, cost, `${this.name} (${this.type})`)) return false;
      if (cost) options.mtaXpCost = { ...(options.mtaXpCost ?? {}), [this.name]: cost };
    }
  }
  _onCreate(data, options, userId) {
    super._onCreate(data, options, userId);
    const cost = options.mtaXpCost?.[this.name];
    if (userId === game.user.id && cost && this.parent) XP.payForItem(this.parent, cost, this.type === "rote" ? t("MTA20.Item.XpRote", { name: this.name }) : this.name);
  }
  async _preUpdate(changed, options, user) {
    if ((await super._preUpdate(changed, options, user)) === false) return false;
    if (user.id === game.user.id && options.mtaXp !== false) {
      const raise = this.type === "background" && Number(foundry.utils.getProperty(changed, "system.value") ?? -1) > Number(this.system.value ?? 0);
      const no = raise ? XP.xpBackgroundRefusal(this.parent, this.name) : "";
      if (no) { ui.notifications.warn(no); return false; }
      const cost = XP.itemUpdateCost(this, changed);
      if (cost) {
        const field = this.type === "ritual" ? "level" : "value";
        const what = `${this.name} ${this.system[field]} → ${foundry.utils.getProperty(changed, `system.${field}`)}`;
        if (!XP.canAfford(this.parent, cost, what)) return false;
        this._mtaXpCost = cost; this._mtaXpWhat = what;
      }
    }
  }
  _onUpdate(changed, options, userId) {
    super._onUpdate(changed, options, userId);
    if (userId === game.user.id && this._mtaXpCost && this.parent) XP.payForItem(this.parent, this._mtaXpCost, this._mtaXpWhat);
    this._mtaXpCost = 0;
  }

  /** Using an item from the sheet or a hotbar macro. */
  async use({ queue = false } = {}) {
    const actor = this.actor;
    const R = game.mta20.rolls;
    if (!actor) return this.sheet.render(true);
    // An item's own sound, for everyone, when it's used. Weapons, rotes, casting Wonders and sorcery play theirs as they
    // roll (with the attack or the casting); everything else here.
    if ((this.system.sound || this.system.syrinscape) && !["weapon", "rote", "path", "ritual", "phenomenon"].includes(this.type) && !(this.type === "wonder" && this.system.arete > 0 && !["periapt", "matrix", "fetish"].includes(this.system.kind)))
      import("../apps/combat-sound.mjs").then(CS => CS.itemSound(this)).catch(() => {});
    switch (this.type) {
      case "weapon": return R.rollAttack(actor, this, { queue });
      case "rote": return R.castMagick(actor, { rote: this, queue });
      case "ability": return R.rollTrait(actor, { second: `item.${this.id}`, queue });
      case "power": {
        // A natural-weapon power (Bite, Claw...) that states its damage attacks like a weapon.
        const nat = R.powerAsWeapon(actor, this);
        if (nat) return R.rollAttack(actor, nat, { queue });
        return R.rollTrait(actor, { first: `item.${this.id}`, difficulty: this.system.difficulty || 6, title: this.name, queue });
      }
      case "background":
        return R.rollTrait(actor, { first: `item.${this.id}`, difficulty: this.system.difficulty || 6, title: this.name, queue });
      case "wonder": return R.useWonder(actor, this, { queue });
      case "vehicle": return import("../dice/vehicles.mjs").then(V => V.driveVehicle(actor, this, { queue }));
      case "gear": if (this.system.status) return import("../dice/status-resist.mjs").then(SR => SR.useSubstance(actor, this));
        return this.toChat();
      default: return this.toChat();
    }
  }

  /** For a rote: its style and what it costs in Paradox ({ label, short, lines }); null for other items. */
  get roteParadox() {
    return this.type === "rote" ? game.mta20?.rolls?.roteParadox?.(this.system.style, this.system.highest) ?? null : null;
  }

  async toChat() {
    const desc = await foundry.applications.ux.TextEditor.implementation.enrichHTML(this.system.description ?? "", { relativeTo: this });
    const px = this.roteParadox;
    const head = px ? `<div class="mta-rote-paradox"><p><b>${foundry.utils.escapeHTML(this.system.sphereText || "")}</b> · ${px.label}</p>${px.lines.map(l => `<p>${l}</p>`).join("")}</div>` : "";
    return ChatMessage.implementation.create({
      speaker: ChatMessage.implementation.getSpeaker({ actor: this.actor }),
      content: `<div class="mta-card mta-item-card"><header><img src="${this.img}" alt=""/><h3>${this.name}</h3></header>${head}<div class="mta-item-desc">${desc}</div></div>`
    });
  }
}

/** Initiative ties go to the higher rating (the pair a fighter rolled with, if not Dexterity + Wits), then Wits, then Dexterity (M20 p. 400). */
export class MtaCombat extends Combat {
  _sortCombatants(a, b) {
    const ia = Number.isNumeric(a.initiative) ? a.initiative : -Infinity;
    const ib = Number.isNumeric(b.initiative) ? b.initiative : -Infinity;
    if (ib !== ia) return ib - ia;
    const sa = a.actor?.system ?? {}, sb = b.actor?.system ?? {};
    const r = initiativeRating(b) - initiativeRating(a);
    if (r) return r;
    const w = (sb.attributes?.wits?.value ?? 0) - (sa.attributes?.wits?.value ?? 0);
    if (w) return w;
    const d = (sb.attributes?.dexterity?.value ?? 0) - (sa.attributes?.dexterity?.value ?? 0);
    if (d) return d;
    return a.id > b.id ? 1 : -1;
  }

  /** Optionally roll a fresh initiative each turn (M20 p. 399, option one). */
  async nextRound() {
    const r = await super.nextRound();
    if (game.settings.get("mta20", "initiativeEachTurn") && game.user.isGM) {
      // Keep the turn at the top of the new order: by default Foundry would follow last round's first combatant.
      await this.resetAll({ updateTurn: false });
      await this.rollAll({ updateTurn: false });
      if (this.turn !== 0) await this.update({ turn: 0 });
    }
    return r;
  }
}
