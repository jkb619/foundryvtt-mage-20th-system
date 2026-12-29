import { aiReady } from "../ai/providers.mjs";
import { anyVoiceReady } from "../ai/voice.mjs";
import { MTA } from "../config.mjs";
import { t } from "../i18n.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ActorSheetV2 } = foundry.applications.sheets;
const TextEditor = () => foundry.applications.ux.TextEditor.implementation;
const T = "systems/mta20/templates/actor";

/** Item types that describe who a character is; dropping one fills in an identity field instead of adding an item. */
export const IDENTITY_TYPES = ["affiliation", "sect", "archetype", "essence", "concept", "paradigm", "practice", "instrument", "society"];

/**
 * Apply an Affiliation, Sect, Archetype or Essence item to an actor's identity fields.
 * Archetypes ask whether they are the Nature or the Demeanor.
 */
export async function applyIdentityItem(actor, item) {
  const upd = {};
  const isMage = actor.type === "mage";
  switch (item.type) {
    case "affiliation":
      upd["system.identity.affiliation"] = item.name;
      if (isMage) upd["system.technocratic"] = !!item.system.technocratic;
      break;
    case "society": {
      // A sorcerous society (M20 Sorcerer): it becomes the character's group; a sorcerer with no Affinity Path takes the
      // first of the society's favoured Paths it already has.
      if (actor.type === "spirit") return ui.notifications.warn(t("MTA20.Sheet.Identity.NoSociety"));
      upd["system.identity.affiliation"] = item.name;
      if (actor.type === "sorcerer" && !actor.system.casting?.affinity) {
        const fav = (item.system.paths ?? []).map(n => n.toLowerCase());
        const have = actor.items.find(i => i.type === "path" && fav.includes(i.name.toLowerCase()));
        if (have) upd["system.casting.affinity"] = have.name;
      }
      const fav = [...(item.system.paths ?? []), ...(item.system.phenomena ?? [])];
      if (fav.length) ui.notifications.info(t("MTA20.Sheet.Identity.SocietyFavours", { name: item.name, list: fav.join(", ") }));
      break;
    }
    case "sect":
      upd["system.identity.sect"] = item.name;
      if (!actor.system.identity?.affiliation && item.system.affiliation) upd["system.identity.affiliation"] = item.system.affiliation;
      break;
    case "paradigm":
    case "practice": {
      if (!isMage) return ui.notifications.warn(t("MTA20.Sheet.Identity.MagesOnlyFocus"));
      const cur = String(actor.system.focus?.[item.type] ?? "").trim();
      if (cur && cur !== item.name) {
        const ok = await foundry.applications.api.DialogV2.confirm({
          window: { title: t(`MTA20.Sheet.Identity.ReplaceTitle.${item.type}`) }, classes: ["mta20", "mta-dialog"], rejectClose: false,
          content: `<p>${t(`MTA20.Sheet.Identity.ReplaceContent.${item.type}`, { actor: foundry.utils.escapeHTML(actor.name), current: foundry.utils.escapeHTML(cur.slice(0, 200)), name: foundry.utils.escapeHTML(item.name) })}</p>`
        });
        if (!ok) return null;
      }
      upd[`system.focus.${item.type}`] = item.name;
      break;
    }
    case "instrument": {
      if (!isMage) return ui.notifications.warn(t("MTA20.Sheet.Identity.MagesOnlyFocus"));
      const list = String(actor.system.focus?.instruments ?? "").split(/\s*[,;\n]\s*/).filter(Boolean);
      if (list.some(x => x.toLowerCase() === item.name.toLowerCase())) return ui.notifications.info(t("MTA20.Sheet.Identity.AlreadyInstrument", { name: item.name, actor: actor.name }));
      upd["system.focus.instruments"] = [...list, item.name].join(", ");
      break;
    }
    case "concept":
      upd["system.identity.concept"] = item.name;
      break;
    case "essence":
      if (!isMage) return ui.notifications.warn(t("MTA20.Sheet.Identity.MagesOnlyEssence"));
      upd["system.identity.essence"] = item.name;
      break;
    case "archetype": {
      if (actor.type === "spirit") return ui.notifications.warn(t("MTA20.Sheet.Identity.NoNatureSpirit"));
      const which = await foundry.applications.api.DialogV2.wait({
        window: { title: t("MTA20.Sheet.Identity.ArchetypeTitle", { name: item.name }) },
        classes: ["mta20", "mta-dialog"],
        content: `<p>${t("MTA20.Sheet.Identity.ArchetypeUseAs", { name: foundry.utils.escapeHTML(item.name), actor: foundry.utils.escapeHTML(actor.name) })}</p>${item.system.willpower ? `<p class="mta-hint">${foundry.utils.escapeHTML(item.system.willpower)}</p>` : ""}`,
        rejectClose: false,
        buttons: [
          { action: "nature", label: "MTA20.Sheet.Header.Nature", icon: "fa-solid fa-heart", default: true },
          { action: "demeanor", label: "MTA20.Sheet.Header.Demeanor", icon: "fa-solid fa-masks-theater" },
          { action: "cancel", label: "MTA20.Common.Cancel", icon: "fa-solid fa-xmark" }
        ]
      });
      if (which !== "nature" && which !== "demeanor") return null;
      upd[`system.identity.${which}`] = item.name;
      break;
    }
  }
  await actor.update(upd);
  ui.notifications.info(t(`MTA20.Sheet.Identity.Set.${item.type}`, { actor: actor.name, name: item.name }));
  return null;
}

/** Sheet parts and tabs each actor type leaves out. */
function sheetSkips(t) {
  if (t === "spirit") return ["traits", "magick", "numina"];
  if (t === "sorcerer") return ["magick", "spirit"];
  if (t === "mortal" || t === "creature") return ["magick", "spirit", "numina"];
  return ["spirit", "numina"];
}

/** Hover help for a Path or phenomenon: its five dots, the ones this character knows marked (like the Sphere hovers). */
function numinaTip(item, rating, extra = []) {
  const e = foundry.utils.escapeHTML;
  const levels = item.system.levels ?? [];
  return `<div class="mta-sphere-tip"><b>${e(item.name)}</b> <small>(${rating ? t("MTA20.Sheet.Numina.TipHave", { n: rating }) : t("MTA20.Sheet.Numina.TipNotKnown")})</small>${
    levels.length ? `<ol>${levels.map((t, i) => `<li class="${i < rating ? "known" : ""}"><b>${"\u25CF".repeat(i + 1)}</b> ${e(t)}</li>`).join("")}</ol>` : ""}${
    extra.filter(Boolean).map(x => `<p>${x}</p>`).join("")}<small>${t("MTA20.Sheet.Numina.TipDots")}</small></div>`;
}

/** The Numina tab: Paths with their rituals, psychic phenomena, hung spells (M20 Sorcerer). */
function sorcererContext(actor) {
  const s = actor.system;
  const S = MTA.sorcerer;
  const items = t => actor.items.filter(i => i.type === t).sort((a, b) => (a.sort - b.sort) || a.name.localeCompare(b.name));
  const abilityOf = key => {
    const k = String(key ?? "").toLowerCase().replace(/\s+/g, "");
    if (s.abilities?.[k]) return { label: MTA.abilityLabels[k] ?? key, value: s.abilities[k].value };
    const sec = actor.items.find(i => i.type === "ability" && i.name.toLowerCase().replace(/\s+/g, "") === k);
    return { label: sec?.name ?? key ?? "—", value: sec?.system.value ?? 0 };
  };
  const rituals = items("ritual").sort((a, b) => a.system.level - b.system.level || a.name.localeCompare(b.name));
  const paths = items("path").map(p => {
    const ab = abilityOf(p.system.ability);
    const e = foundry.utils.escapeHTML;
    return { item: p, abilityLabel: ab.label, abilityValue: ab.value, capped: p.system.value > ab.value, affinity: s.casting.affinity === p.name,
      tip: numinaTip(p, Math.min(p.system.value, ab.value), [
        t(p.system.wpPerLevel ? "MTA20.Sheet.Numina.PathRollPerLevel" : "MTA20.Sheet.Numina.PathRoll", { attribute: e(MTA.attributeLabels[s.casting.attribute] ?? s.casting.attribute), ability: e(ab.label) }),
        p.system.spells ? "" : t("MTA20.Sheet.Numina.RitualsOnly"),
        p.system.failure ? t("MTA20.Sheet.Numina.PriceOfFailure", { text: e(p.system.failure) }) : ""]),
      known: (p.system.known ?? []).map(k => ({ id: k.id, name: k.name, intent: k.intent,
        level: Math.max(0, ...Object.values(k.dots ?? {}).map(Number)),
        aspects: Object.entries(k.dots ?? {}).map(([a, v]) => `${S.aspects[a]?.label ?? (p.system.special?.[Number(a.replace("special", ""))]?.name ?? a)} ${v}`).join(", ") })),
      rituals: rituals.filter(r => String(r.system?.path ?? "").toLowerCase() === String(p.name ?? "").toLowerCase()).map(r => {
        const tip = `<div class="mta-sphere-tip"><b>${e(r.name)}</b> <small>(${t("MTA20.Sheet.Numina.Level", { n: r.system.level })})</small><p>${e(r.system.effect || "")}</p><p><small>${e(r.system.time || t("MTA20.Sheet.Numina.RitualMinutes", { n: r.system.level * 10 }))} · ${e(S.ritualBoosts[r.system.boost] ?? "")}${r.system.successes > 1 ? ` · ${t("MTA20.Sheet.Numina.Successes", { n: r.system.successes })}` : ""}</small></p></div>`;
        return { id: r.id, name: r.name, img: r.img, system: r.system, tip };
      }) };
  });
  const named = new Set(paths.map(p => p.item.name.toLowerCase()));
  const psyCap = Math.floor((s.willpower?.max ?? 0) / 2);
  return {
    styles: S.styles, hedge: s.style !== "psychic", psychic: s.style !== "hedge",
    attributes: Object.fromEntries(Object.entries(MTA.attributeLabels)),
    pathNames: Object.fromEntries(paths.map(p => [p.item.name, p.item.name])),
    paths, loose: rituals.filter(r => !named.has(String(r.system?.path ?? "").toLowerCase())),
    phenomena: items("phenomenon").map(p => ({ item: p, over: p.system.value > psyCap,
      tip: numinaTip(p, Math.min(p.system.value, psyCap), [t("MTA20.Sheet.Numina.PhenomenonUse", { n: s.willpower?.max ?? 0 }),
        p.system.botch ? t("MTA20.Sheet.Numina.Botch", { text: foundry.utils.escapeHTML(p.system.botch) }) : ""]) })), psyCap,
    hung: s.hung ?? [], hungPenalty: Math.floor((s.hung?.length ?? 0) / 2)
  };
}

export class MtaActorSheet extends HandlebarsApplicationMixin(ActorSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["mta20", "mta-sheet", "actor"],
    position: { width: 860, height: 820 },
    window: { resizable: true },
    form: { submitOnChange: true },
    actions: {
      setDots: MtaActorSheet.#onSetDots,
      roll: MtaActorSheet.#onRoll,
      cast: MtaActorSheet.#onCast,
      maneuver: function () { return import("../dice/combat-extras.mjs").then(m => m.openManeuver(this.actor)); },
      ambush: function () { return import("../dice/combat-extras.mjs").then(m => m.rollAmbush(this.actor)); },
      openChantry: function (event, target) { game.items.get(target.dataset.chantryId)?.sheet.render(true); },
      backlash: MtaActorSheet.#onBacklash,
      wheel: MtaActorSheet.#onWheel,
      willpower: MtaActorSheet.#onWillpower,
      damage: MtaActorSheet.#onDamage,
      initiative: MtaActorSheet.#onInitiative,
      initiativeWith: MtaActorSheet.#onInitiativeWith,
      itemCreate: MtaActorSheet.#onItemCreate,
      itemEdit: MtaActorSheet.#onItemEdit,
      itemDelete: MtaActorSheet.#onItemDelete,
      itemUse: MtaActorSheet.#onItemUse,
      itemChat: MtaActorSheet.#onItemChat,
      itemToggle: MtaActorSheet.#onItemToggle,
      improvCast: MtaActorSheet.#onImprovCast,
      improvForget: MtaActorSheet.#onImprovForget,
      improvAll: () => game.mta20.improvised(),
      sorcCast: MtaActorSheet.#onSorcCast,
      sorcRitual: MtaActorSheet.#onSorcRitual,
      sorcPsychic: MtaActorSheet.#onSorcPsychic,
      sorcRelease: MtaActorSheet.#onSorcRelease,
      sorcDrop: MtaActorSheet.#onSorcDrop,
      sorcKnown: MtaActorSheet.#onSorcKnown,
      sorcForget: MtaActorSheet.#onSorcForget,
      sorcNewRitual: MtaActorSheet.#onSorcNewRitual,
      sorcReleaseStored: MtaActorSheet.#onSorcReleaseStored,
      sorcUseDose: MtaActorSheet.#onSorcUseDose,
      resonance: MtaActorSheet.#onResonance,
      npcTalk: MtaActorSheet.#onNpcTalk,
      seeking: MtaActorSheet.#onSeeking,
      spirit: MtaActorSheet.#onSpirit,
      turn: MtaActorSheet.#onTurn,
      exportPdf: MtaActorSheet.#onExportPdf
    }
  };

  static PARTS = {
    header: { template: `${T}/parts/header.hbs` },
    turn: { template: `${T}/parts/turn.hbs` },
    tabs: { template: `${T}/parts/tabs.hbs` },
    traits: { template: `${T}/parts/traits.hbs`, scrollable: [""] },
    magick: { template: `${T}/parts/magick.hbs`, scrollable: [""] },
    numina: { template: `${T}/parts/numina.hbs`, scrollable: [""] },
    combat: { template: `${T}/parts/combat.hbs`, scrollable: [""] },
    advantages: { template: `${T}/parts/advantages.hbs`, scrollable: [""] },
    spirit: { template: `${T}/parts/spirit.hbs`, scrollable: [""] },
    bio: { template: `${T}/parts/bio.hbs`, scrollable: [""] }
  };

  static TABS = {
    primary: {
      tabs: [
        { id: "traits", label: "MTA20.Sheet.Tab.Traits", icon: "fa-solid fa-user" },
        { id: "spirit", label: "MTA20.Sheet.Tab.Spirit", icon: "fa-solid fa-ghost" },
        { id: "magick", label: "MTA20.Sheet.Tab.Magick", icon: "fa-solid fa-wand-sparkles" },
        { id: "numina", label: "MTA20.Sheet.Tab.Numina", icon: "fa-solid fa-hand-sparkles" },
        { id: "combat", label: "MTA20.Sheet.Tab.Combat", icon: "fa-solid fa-khanda" },
        { id: "advantages", label: "MTA20.Sheet.Tab.Advantages", icon: "fa-solid fa-gem" },
        { id: "bio", label: "MTA20.Sheet.Tab.Bio", icon: "fa-solid fa-book-open" }
      ],
      initial: "traits"
    }
  };

  get title() { return this.actor.name; }

  _configureRenderOptions(options) {
    super._configureRenderOptions(options);
    const t = this.actor.type;
    options.parts = options.parts.filter(p => !sheetSkips(t).includes(p));
  }

  _getTabsConfig(group) {
    const cfg = foundry.utils.deepClone(super._getTabsConfig(group));
    const t = this.actor.type;
    cfg.tabs = cfg.tabs.filter(x => !sheetSkips(t).includes(x.id));
    if (t === "spirit") cfg.initial = "spirit";
    if (t === "mortal") cfg.tabs.find(x => x.id === "advantages").label = "MTA20.Sheet.Tab.AdvantagesMortal";
    if (t === "creature") cfg.tabs.find(x => x.id === "advantages").label = "MTA20.Sheet.Tab.AdvantagesCreature";
    if (!cfg.tabs.some(x => x.id === this.tabGroups[group])) this.tabGroups[group] = cfg.initial;
    return cfg;
  }

  async _prepareContext(options) {
    const ctx = await super._prepareContext(options);
    const actor = this.actor;
    const s = actor.system;
    Object.assign(ctx, {
      actor, system: s, type: actor.type, isMage: actor.type === "mage", isMortal: actor.type === "mortal", isSorcerer: actor.type === "sorcerer",
      isSpirit: actor.type === "spirit", isCreature: actor.type === "creature", scales: MTA.creatureScales, editable: this.isEditable, owner: actor.isOwner, isGM: game.user.isGM, aiText: aiReady(),
      config: MTA
    });
    if (actor.type !== "spirit") {
      ctx.attributeGroups = Object.entries(MTA.attributes).map(([group, keys]) => ({
        group, label: t(`MTA20.Sheet.AttributeGroup.${group}`),
        traits: keys.map(k => ({ key: k, label: MTA.attributeLabels[k], ...s.attributes[k], path: `system.attributes.${k}` }))
      }));
      ctx.abilityGroups = Object.entries(MTA.abilities).map(([group, keys]) => ({
        group, label: MTA.abilityGroupLabels[group],
        traits: keys.map(k => ({ key: k, label: MTA.abilityLabels[k], ...s.abilities[k], path: `system.abilities.${k}` })),
        secondary: actor.items.filter(i => i.type === "ability" && i.system.group === group).sort((a, b) => a.name.localeCompare(b.name))
      }));
      ctx.health = s.health;
      ctx.penaltyText = s.health.penalty <= -99 ? t("MTA20.Sheet.Penalty.Out") : s.health.penalty ? t("MTA20.Sheet.Penalty.Dice", { n: s.health.penalty }) : t("MTA20.Sheet.Penalty.None");
    }
    if (actor.type === "mage") {
      ctx.spheres = MTA.spheres.map(k => ({ key: k, label: actor.sphereLabel(k), ...s.spheres[k], path: `system.spheres.${k}` }));
      ctx.areteLabel = t(s.technocratic ? "MTA20.Sheet.Magick.Enlightenment" : "MTA20.Sheet.Magick.Arete");
      ctx.wheel = s.wheel;
      ctx.resonanceKinds = MTA.resonanceKinds;
      // Resonance is "extremely optional" (M20 p. 333): the panel shows only while its optional rule is on.
      ctx.resonanceOn = (await import("../rules/optional-rules.mjs")).ruleOn("resonance-trait");
      ctx.areteCapped = s.effectiveArete < s.arete;
      ctx.avatar = actor.items.find(i => i.type === "background" && /^avatar|^genius/i.test(i.name))?.system.value ?? 0;
      // Improvised Effects already cast, so they can be cast again without another trip to the AI.
      ctx.improvised = game.mta20.rolls.improvisedList(actor).map(e => ({
        ...e,
        sphereText: MTA.spheres.filter(k => e.spheres?.[k] > 0).map(k => `${actor.sphereLabel(k)} ${e.spheres[k]}`).join(", "),
        styleLabel: MTA.castingStyles[e.style]?.label ?? e.style,
        vulgar: e.style !== "coincidental",
        tip: [e.effect && e.effect !== e.title ? e.effect : "", e.summary, e.successes ? t("MTA20.Sheet.Magick.ImprovSuccesses", { n: e.successes }) : "",
          t((e.uses ?? 1) === 1 ? "MTA20.Sheet.Magick.ImprovCastOne" : "MTA20.Sheet.Magick.ImprovCastOther", { n: e.uses ?? 1 })].filter(Boolean).join(" · ")
      }));
    }
    const byType = t => actor.items.filter(i => i.type === t).sort((a, b) => (a.sort - b.sort) || a.name.localeCompare(b.name));
    if (actor.type === "sorcerer") ctx.sorc = sorcererContext(actor);
    // Group assets (M20 p. 301): the Chantries this character belongs to, with their size and Backgrounds.
    ctx.chantries = (await import("../apps/chantry.mjs")).chantriesOf(actor);
    // Merits & Flaws are an optional rule (M20 p. 642), on by default; off, the sheet leaves them out.
    ctx.meritsOn = (await import("../rules/optional-rules.mjs")).ruleOn("merits-and-flaws");
    ctx.items = {
      rotes: byType("rote"), weapons: byType("weapon"), vehicles: byType("vehicle"), armor: byType("armor"), wonders: byType("wonder"),
      backgrounds: byType("background"), merits: byType("merit"), flaws: byType("flaw"), powers: byType("power"),
      gear: byType("gear"), spheres: byType("sphere"), tools: byType("tool").filter(t => !["stored", "potion", "creation"].includes(t.system.kind)),
      made: byType("tool").filter(t => ["stored", "potion", "creation"].includes(t.system.kind))
    };
    ctx.armorTotal = ctx.items.armor.filter(a => a.system.equipped).reduce((t, a) => t + a.system.rating, 0);
    ctx.armorPenalty = ctx.items.armor.filter(a => a.system.equipped).reduce((t, a) => t + a.system.penalty, 0);
    if (actor.type !== "spirit") {
      ctx.soak = {
        bashing: game.mta20.rolls.soakPool(actor, "bashing"),
        lethal: game.mta20.rolls.soakPool(actor, "lethal"),
        aggravated: game.mta20.rolls.soakPool(actor, "aggravated")
      };
    }
    ctx.initiativeRating = s.initiative?.rating ?? 0;
    ctx.turnActive = game.mta20.rolls.Turn.isActive(actor);
    ctx.turnDesperate = game.mta20.rolls.Turn.isDesperate(actor);
    if (actor.type === "spirit") ctx.essencePct = s.essence.max ? Math.round(100 * s.essence.value / s.essence.max) : 0;
    const enrich = h => TextEditor().enrichHTML(h ?? "", { relativeTo: actor, secrets: actor.isOwner });
    ctx.enriched = { biography: await enrich(s.biography), notes: await enrich(s.notes) };
    ctx.xpLeft = s.experience ? s.experience.total - s.experience.spent : 0;
    if (s.identity) {
      const K = await import("../apps/clock.mjs");
      const age = K.ageOf(actor);
      ctx.ageInfo = { born: s.identity.born, ageless: s.identity.ageless, age, today: K.fmtDay(),
        text: age == null ? t("MTA20.Sheet.Bio.AgeUnset") : s.identity.ageless ? t("MTA20.Sheet.Bio.AgeAgeless", { age }) : t("MTA20.Sheet.Bio.AgeOn", { age, date: K.fmtDay() }) };
    }
    ctx.xpSpend = game.mta20?.paysXp?.(actor) ?? false;
    ctx.xpAffinity = actor.getFlag("mta20", "affinity") ?? "";
    ctx.xpSphereChoices = Object.fromEntries([["", t("MTA20.Sheet.Bio.XpNoAffinity")], ...MTA.spheres.map(k => [k, actor.sphereLabel(k)])]);
    ctx.xpLog = (s.experience?.log ?? "").split("\n").filter(Boolean).slice(-6).reverse();
    return ctx;
  }

  async _preparePartContext(partId, ctx, options) {
    ctx = await super._preparePartContext(partId, ctx, options);
    if (ctx.tabs?.[partId]) ctx.tab = ctx.tabs[partId];
    if (partId === "turn") ctx.turn = game.mta20.rolls.Turn.view(this.actor);
    return ctx;
  }

  /** A PDF button in the window's title bar (print-ready sheet; "Save as PDF" in the print dialog). */
  async _renderFrame(options) {
    const frame = await super._renderFrame(options);
    const header = frame.querySelector(".window-header");
    if (header && !header.querySelector("[data-action=exportPdf]")) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "header-control icon fa-solid fa-file-pdf";
      btn.dataset.action = "exportPdf";
      btn.dataset.tooltip = t("MTA20.Sheet.Frame.ExportPdfTip");
      btn.setAttribute("aria-label", t("MTA20.Sheet.Frame.ExportPdf"));
      const before = header.querySelector("[data-action=toggleControls], [data-action=close]");
      header.insertBefore(btn, before);
    }
    // Storyteller: begin a Seeking (mages).
    if (header && game.user.isGM && this.actor.type === "mage" && aiReady() && !header.querySelector("[data-action=seeking]")) {
      const s = document.createElement("button");
      s.type = "button"; s.className = "header-control icon fa-solid fa-eye mta-ai mta-ai-icon"; s.dataset.action = "seeking";
      s.dataset.tooltip = t("MTA20.Sheet.Frame.SeekingTip"); s.setAttribute("aria-label", t("MTA20.Sheet.Frame.Seeking"));
      header.insertBefore(s, header.querySelector("[data-action=exportPdf]"));
    }
    // Storyteller: talk as this character, in their voice.
    if (header && game.user.isGM && (aiReady() || anyVoiceReady()) && !header.querySelector("[data-action=npcTalk]")) {
      const tb = document.createElement("button");
      tb.type = "button"; tb.className = "header-control icon fa-solid fa-comment-dots mta-ai mta-ai-icon"; tb.dataset.action = "npcTalk";
      tb.dataset.tooltip = t("MTA20.Sheet.Frame.TalkTip"); tb.setAttribute("aria-label", t("MTA20.Sheet.Frame.Talk"));
      header.insertBefore(tb, header.querySelector("[data-action=exportPdf]"));
    }
    return frame;
  }

  static #onSeeking() { return import("../apps/seeking.mjs").then(m => m.startSeeking(this.actor)).catch(err => ui.notifications.error(err.message)); }
  static #onNpcTalk() { return import("../apps/npc-voice.mjs").then(m => m.npcTalk(this.actor)); }
  static #onExportPdf() { return import("../apps/print-sheet.mjs").then(m => m.exportActorPdf(this.actor)); }

  _onRender(context, options) {
    super._onRender(context, options);
    // A long name shrinks to fit the header instead of being cut off (down to 60% of the normal size).
    const nameInput = this.element.querySelector("input.mta-name");
    if (nameInput) {
      fitName(nameInput);
      nameInput.addEventListener("input", () => fitName(nameInput));
      this._nameObserver?.disconnect();
      this._nameObserver = new ResizeObserver(() => fitName(nameInput));
      this._nameObserver.observe(nameInput);
    }
    // Living portrait: the loop over the portrait, and the Bring to life button (owner or Storyteller).
    const pimg = this.element.querySelector("img.mta-portrait");
    if (pimg) import("../apps/living-portrait.mjs").then(m => m.mountLivingPortrait(this.actor, pimg));
    // Paint a portrait (AI) when the picture is still a placeholder (the Storyteller can always repaint).
    if (pimg) import("../apps/paint-art.mjs").then(m => m.mountPaintButton(this.actor, pimg));
    // Storyteller: the character's voice, chosen while preparing (Biography tab).
    const vp = this.element.querySelector("[data-voice-panel]");
    if (vp && game.user.isGM) import("../apps/npc-voice.mjs").then(m => m.mountVoiceEditor(this.actor, vp));
    // ...and, for a mage, the Avatar's own voice, heard in Seekings.
    const av = this.element.querySelector("[data-avatar-voice-panel]");
    if (av && game.user.isGM) import("../apps/npc-voice.mjs").then(m => m.mountVoiceEditor(this.actor, av, { slot: "avatar" }));
    // Right-click a dot row to clear it; right-click a wheel box to set Paradox.
    this.element.querySelectorAll(".mta-dots, .mta-boxes").forEach(el => el.addEventListener("contextmenu", ev => {
      ev.preventDefault();
      if (!this.isEditable) return;
      const min = Number(el.dataset.min ?? 0);
      this.actor.update({ [el.dataset.path]: min });
    }));
    this.element.querySelectorAll(".mta-wheel .mta-wbox").forEach(el => el.addEventListener("contextmenu", ev => {
      ev.preventDefault();
      if (!this.isEditable) return;
      const i = Number(el.dataset.index);
      this.actor.update({ "system.wheel.paradox": 20 - i });
    }));
    // "This turn" tray: extra-action ticks and the one-Willpower-per-turn picker.
    const Turn = game.mta20.rolls.Turn;
    this.element.querySelectorAll("[data-turn-extra]").forEach(el => el.addEventListener("change", ev => {
      ev.stopPropagation();
      Turn.setExtra(this.actor, el.dataset.turnExtra, el.checked);
    }));
    this.element.querySelector("[data-turn-wp]")?.addEventListener("change", ev => {
      ev.stopPropagation();
      Turn.setWillpower(this.actor, ev.target.value);
    });
    // Item rows can be dragged to the hotbar or other sheets.
    this.element.querySelectorAll("[data-item-id][draggable]").forEach(el => el.addEventListener("dragstart", ev => {
      const item = this.actor.items.get(el.dataset.itemId);
      if (item) ev.dataTransfer.setData("text/plain", JSON.stringify(item.toDragData()));
    }));
  }

  /** Resonance rows post only names and kinds; merge them into the stored array so dot ratings survive. */
  _prepareSubmitData(event, form, formData, updateData) {
    const data = super._prepareSubmitData(event, form, formData, updateData);
    const res = data.system?.resonance;
    if (res && !Array.isArray(res)) {
      const cur = this.actor.system.toObject().resonance;
      data.system.resonance = cur.map((r, i) => ({ ...r, ...(res[i] ?? {}) }));
    }
    return data;
  }

  /** Sphere reference items explain a Sphere; dropping one never embeds it. */
  async _onDropItem(event, item) {
    if (IDENTITY_TYPES.includes(item.type)) {
      if (!this.isEditable) return null;
      return applyIdentityItem(this.actor, item);
    }
    if (item.type === "sphere") {
      ui.notifications.info(t("MTA20.Sheet.Drop.SphereReference", { name: item.name }));
      return null;
    }
    return super._onDropItem(event, item);
  }

  /* ------------------------------------------ */

  static async #onSetDots(event, target) {
    if (!this.isEditable) return;
    const row = target.closest("[data-path]");
    const path = row.dataset.path;
    const min = Number(row.dataset.min ?? 0);
    let value = Number(target.dataset.value);
    const current = foundry.utils.getProperty(this.document, path) ?? 0;
    if (value === current) value = Math.max(min, value - 1);
    const arr = path.match(/^system\.resonance\.(\d+)\.(\w+)$/);
    if (arr) {
      const list = this.actor.system.toObject().resonance;
      list[Number(arr[1])][arr[2]] = value;
      return this.actor.update({ "system.resonance": list });
    }
    if (path.startsWith("items.")) {
      const [, id, ...rest] = path.split(".");
      return this.actor.items.get(id)?.update({ [rest.join(".")]: value });
    }
    await this.actor.update({ [path]: value });
  }

  /** Shift-click any roll button to add it to the turn's tray (M20 p. 388: multiple actions). */
  static #onRoll(event, target) {
    const { first, second, difficulty, defence, title } = target.dataset;
    return game.mta20.rolls.rollTrait(this.actor, { first, second, difficulty: difficulty ? Number(difficulty) : undefined, defence, title, queue: event.shiftKey });
  }

  static #onCast(event) { return game.mta20.rolls.castMagick(this.actor, { queue: event.shiftKey }); }
  static #onBacklash() { return game.mta20.rolls.rollBacklash(this.actor); }

  static async #onWheel(event, target) {
    const op = target.dataset.op;
    const w = this.actor.system.wheel;
    if (op === "q+") return this.actor.addQuintessence(1);
    if (op === "q-") return this.actor.update({ "system.wheel.quintessence": Math.max(0, w.quintessence - 1) });
    if (op === "p+") return this.actor.addParadox(1);
    if (op === "p-") return this.actor.update({ "system.wheel.paradox": Math.max(w.permanent, w.paradox - 1) });
    if (op === "box") {
      const i = Number(target.dataset.index);
      const q = i + 1 === w.quintessence ? i : i + 1;
      return this.actor.update({ "system.wheel.quintessence": Math.min(q, 20 - w.paradox) });
    }
  }

  static async #onWillpower(event, target) {
    const op = target.dataset.op;
    const wp = this.actor.system.willpower;
    if (op === "spend") return this.actor.spendWillpower(1);
    if (op === "regain") return this.actor.update({ "system.willpower.value": Math.min(wp.max, wp.value + 1) });
    if (op === "refresh") return this.actor.update({ "system.willpower.value": wp.max });
    if (op === "roll") return game.mta20.rolls.rollWillpower(this.actor);
  }

  static async #onDamage(event, target) {
    const op = target.dataset.op;
    if (op === "prompt") return game.mta20.rolls.promptDamage(this.actor);
    if (op === "heal") return this.actor.healDamage(1, target.dataset.type || null);
    if (["bashing", "lethal", "aggravated"].includes(op)) return this.actor.applyDamage(1, op);
    if (op === "soak") return game.mta20.rolls.promptDamage(this.actor);
  }

  static async #onInitiative() {
    const combat = game.combat;
    if (!combat) {
      const roll = await new Roll("1d10 + @initiative.rating", this.actor.getRollData()).evaluate();
      return roll.toMessage({ speaker: ChatMessage.implementation.getSpeaker({ actor: this.actor }), flavor: t("MTA20.Sheet.Combat.InitiativeFlavor") });
    }
    return this.actor.rollInitiative({ createCombatants: true });
  }

  /** Initiative with another pair of traits (Dexterity + Stealth from hiding): the Storyteller's call. */
  static async #onInitiativeWith() { const I = await import("../dice/initiative.mjs"); return I.initiativeWithFor(this.actor); }

  static async #onItemCreate(event, target) {
    const type = target.dataset.type;
    // A Secondary Ability: offer the Book of Secrets list (Pilot, Security, History...) before a blank one.
    if (type === "ability" && target.dataset.group) {
      const group = target.dataset.group;
      // The list is Book of Secrets' (pp. 18-34): only with the book in the library and its optional rule on.
      const { hasBookOfSecrets } = await import("../rules/books.mjs"), { ruleOn } = await import("../rules/optional-rules.mjs");
      const list = (await hasBookOfSecrets()) && ruleOn("bos-expanded-abilities") ? (MTA.secondaryAbilities?.[group] ?? {}) : {};
      const have = new Set(this.actor.items.filter(i => i.type === "ability").map(i => i.name.toLowerCase()));
      const esc = foundry.utils.escapeHTML;
      const opts = Object.entries(list).filter(([n]) => !have.has(n.toLowerCase()))
        .map(([n, d]) => `<option value="${esc(n)}">${esc(n)}: ${esc(d)}</option>`).join("");
      const pick = await foundry.applications.api.DialogV2.prompt({
        window: { title: t(`MTA20.Sheet.Secondary.Title.${group === "talent" ? "talent" : group === "skill" ? "skill" : "knowledge"}`, { actor: this.actor.name }), icon: "fa-solid fa-plus" },
        classes: ["mta20", "mta-dialog"],
        content: `<form class="mta-roll-form"><label>${t("MTA20.Sheet.Secondary.Ability")} <select name="name"><option value="">${t("MTA20.Sheet.Secondary.NewOwn")}</option>${opts ? `<optgroup label="${esc(t("MTA20.Sheet.Secondary.BookOfSecrets"))}">${opts}</optgroup>` : ""}</select></label>
          <p class="mta-hint">${t("MTA20.Sheet.Secondary.Hint")}</p></form>`,
        ok: { label: "MTA20.Common.Add", icon: "fa-solid fa-plus", callback: (e, b) => b.form.elements.name.value }, rejectClose: false
      });
      if (pick === null || pick === undefined) return;
      if (pick) {
        const [item] = await this.actor.createEmbeddedDocuments("Item", [{ name: pick, type: "ability",
          system: { group, value: 1, source: "Book of Secrets", description: `<p>${foundry.utils.escapeHTML(list[pick] ?? "")}.</p>` } }]);
        return item;
      }
    }
    const sub = target.dataset.group ? { group: target.dataset.group } : target.dataset.kind ? { kind: target.dataset.kind } : {};
    const named = ["ability", "background", "merit", "flaw", "rote", "weapon", "armor", "wonder", "power", "vehicle"];
    const name = t(`MTA20.Sheet.NewItem.${named.includes(type) ? type : "item"}`);
    const [item] = await this.actor.createEmbeddedDocuments("Item", [{ name, type, system: sub }]);
    item?.sheet.render(true);
  }

  static #item(target) { return this.actor.items.get(target.closest("[data-item-id]")?.dataset.itemId); }
  static #onItemEdit(event, target) { MtaActorSheet.#item.call(this, target)?.sheet.render(true); }
  static async #onItemDelete(event, target) {
    const item = MtaActorSheet.#item.call(this, target);
    if (!item) return;
    const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: "MTA20.Sheet.RemoveItem.Title" }, content: `<p>${t("MTA20.Sheet.RemoveItem.Content", { name: item.name, actor: this.actor.name })}</p>` });
    if (ok) return item.delete();
  }
  static #onItemUse(event, target) { return MtaActorSheet.#item.call(this, target)?.use({ queue: event.shiftKey }); }
  static #onImprovCast(event, target) {
    return game.mta20.rolls.castImprovised(this.actor, target.closest("[data-improv-id]")?.dataset.improvId, { queue: event.shiftKey });
  }
  static async #onSorcCast(event, target) {
    const item = this.actor.items.get(target.closest("[data-item-id]")?.dataset.itemId);
    if (!item) return;
    const { castPath } = await import("../dice/sorcery.mjs");
    return castPath(this.actor, item);
  }
  static async #onSorcRitual(event, target) {
    const item = this.actor.items.get(target.closest("[data-item-id]")?.dataset.itemId);
    if (!item) return;
    const { castRitual } = await import("../dice/sorcery.mjs");
    return castRitual(this.actor, item);
  }
  static async #onSorcPsychic(event, target) {
    const item = this.actor.items.get(target.closest("[data-item-id]")?.dataset.itemId);
    if (!item) return;
    const { usePhenomenon } = await import("../dice/sorcery.mjs");
    return usePhenomenon(this.actor, item);
  }
  static async #onSorcRelease(event, target) {
    const { releaseHung } = await import("../dice/sorcery.mjs");
    return releaseHung(this.actor, target.closest("[data-hung]")?.dataset.hung);
  }
  static async #onSorcKnown(event, target) {
    const path = this.actor.items.get(target.closest("[data-item-id]")?.dataset.itemId);
    const { castKnown } = await import("../dice/sorcery.mjs");
    if (path) return castKnown(this.actor, path, target.closest("[data-spell-id]")?.dataset.spellId);
  }
  static async #onSorcForget(event, target) {
    const path = this.actor.items.get(target.closest("[data-item-id]")?.dataset.itemId);
    const { forgetKnown } = await import("../dice/sorcery.mjs");
    if (path) return forgetKnown(path, target.closest("[data-spell-id]")?.dataset.spellId);
  }
  static async #onSorcReleaseStored(event, target) {
    const { releaseStored } = await import("../dice/sorcery.mjs");
    return releaseStored(this.actor, this.actor.items.get(target.closest("[data-item-id]")?.dataset.itemId));
  }
  static async #onSorcUseDose(event, target) {
    const { useDose } = await import("../dice/sorcery.mjs");
    return useDose(this.actor, this.actor.items.get(target.closest("[data-item-id]")?.dataset.itemId));
  }
  static async #onSorcNewRitual(event, target) {
    const path = this.actor.items.get(target.closest("[data-item-id]")?.dataset.itemId);
    const { createRitual } = await import("../dice/sorcery.mjs");
    if (path) return createRitual(this.actor, path);
  }
  static async #onSorcDrop(event, target) {
    const id = target.closest("[data-hung]")?.dataset.hung;
    return this.actor.update({ "system.hung": (this.actor.system.hung ?? []).filter(h => h.id !== id) });
  }
  static #onImprovForget(event, target) {
    return game.mta20.rolls.forgetImprovised(this.actor, target.closest("[data-improv-id]")?.dataset.improvId);
  }
  static #onItemChat(event, target) { return MtaActorSheet.#item.call(this, target)?.toChat(); }
  static #onItemToggle(event, target) {
    const item = MtaActorSheet.#item.call(this, target);
    return item?.update({ "system.equipped": !item.system.equipped });
  }

  static async #onResonance(event, target) {
    const list = foundry.utils.deepClone(this.actor.system.resonance);
    if (target.dataset.op === "add") list.push({ name: "", kind: "temperamental", value: 1 });
    else list.splice(Number(target.dataset.index), 1);
    return this.actor.update({ "system.resonance": list });
  }

  static async #onTurn(event, target) {
    const T = game.mta20.rolls.Turn;
    const a = this.actor;
    const id = target.closest("[data-turn-id]")?.dataset.turnId;
    switch (target.dataset.op) {
      case "toggle": return T.toggle(a);
      case "clear": return T.clear(a);
      case "rollAll": return T.rollAll(a);
      case "roll": return T.rollOne(a, id);
      case "remove": return T.remove(a, id);
      case "plus": return T.step(a, id, 1);
      case "minus": return T.step(a, id, -1);
      case "defence": return T.addDefence(a, target.dataset.type);
      case "pool+": return T.adjustPool(a, 1);
      case "pool-": return T.adjustPool(a, -1);
      case "desperate": return T.toggleDesperate(a);
      case "dodge": return T.desperateDodge(a);
    }
  }

  static async #onSpirit(event, target) {
    const op = target.dataset.op;
    const R = game.mta20.rolls;
    if (op === "rage") return R.rollRage(this.actor);
    if (op === "attack") return R.rollTrait(this.actor, { first: "willpower", title: t("MTA20.Sheet.Spirit.AttackTitle") });
    if (op === "gnosis") return R.rollTrait(this.actor, { first: "gnosis", title: t("MTA20.Sheet.Spirit.Gnosis") });
    if (op === "essence-") return this.actor.update({ "system.essence.value": Math.max(0, this.actor.system.essence.value - 1) });
    if (op === "essence+") return this.actor.update({ "system.essence.value": Math.min(this.actor.system.essence.max, this.actor.system.essence.value + 1) });
  }
}

/** Shrink an input's font until its text fits its width (never below 60% of the stylesheet's size). */
function fitName(input) {
  input.style.fontSize = "";
  const cs = getComputedStyle(input);
  const base = parseFloat(cs.fontSize);
  const width = input.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  if (!base || width <= 0) return;
  const ctx = (fitName.c ??= document.createElement("canvas").getContext("2d"));
  ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${base}px ${cs.fontFamily}`;
  const spacing = (parseFloat(cs.letterSpacing) || 0) * input.value.length;
  const text = cs.textTransform === "uppercase" ? input.value.toUpperCase() : input.value;
  const need = ctx.measureText(text).width + spacing;
  if (need > width) input.style.fontSize = `${Math.max(base * 0.6, Math.floor(base * width / need))}px`;
}
