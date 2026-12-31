import { MTA } from "../config.mjs";
import { TEMPLATES, BACKGROUND_NAMES, blankSpec, analyze, affinityOptions, avatarRating, affinityTable, isTechnocratic } from "../rules/creation.mjs";
import { createActorFromSpec } from "../rules/spec-actor.mjs";
import { withoutSorcerer } from "../rules/books.mjs";
import { t } from "../i18n.mjs";
import { voiceOffer } from "../ai/voice-choice.mjs";
import { techSphereName, ruleOn } from "../rules/optional-rules.mjs";

const { HandlebarsApplicationMixin, ApplicationV2, DialogV2 } = foundry.applications.api;

/** The steps of each kind: [id, label key]. */
const STEPS = {
  mage: [["concept", "Concept"], ["attributes", "Attributes"], ["abilities", "Abilities"], ["advantages", "Advantages"], ["magick", "SpheresArete"], ["focus", "FocusRotes"], ["review", "Review"]],
  sleeper: [["concept", "Concept"], ["attributes", "Attributes"], ["abilities", "Abilities"], ["advantages", "Advantages"], ["focus", "StoryGear"], ["review", "Review"]],
  sorcerer: [["concept", "Concept"], ["attributes", "Attributes"], ["abilities", "Abilities"], ["advantages", "Advantages"], ["magick", "PathsNumina"], ["focus", "StoryGear"], ["review", "Review"]],
  spirit: [["concept", "Concept"], ["spirit", "SpiritTraits"], ["review", "Review"]]
};
/** Which item types each drop zone accepts. */
const DROP = { identity: ["affiliation", "sect", "archetype", "essence", "concept"], focus: ["paradigm", "practice", "instrument"], backgrounds: ["background"], merits: ["merit"], flaws: ["flaw"], rotes: ["rote"], gear: ["weapon", "armor", "wonder", "gear"], charms: ["power"] };

export class CharacterBuilder extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ["mta20", "mta-builder"],
    window: { title: "MTA20.Builder.Title", icon: "fa-solid fa-hat-wizard", resizable: true },
    position: { width: 980, height: 820 },
    actions: {
      step: CharacterBuilder.#onStep, next: CharacterBuilder.#onNext, prev: CharacterBuilder.#onPrev,
      dot: CharacterBuilder.#onDot, remove: CharacterBuilder.#onRemove, addCustom: CharacterBuilder.#onAddCustom,
      addSecondary: CharacterBuilder.#onAddSecondary, kind: CharacterBuilder.#onKind, finish: CharacterBuilder.#onFinish,
      openPack: CharacterBuilder.#onOpenPack
    }
  };
  static PARTS = { body: { template: "systems/mta20/templates/apps/builder.hbs", scrollable: [".mta-builder-main"] } };

  constructor({ spec = null, ...options } = {}) {
    super(options);
    this.spec = spec ? foundry.utils.mergeObject(blankSpec(spec.kind), spec, { inplace: false }) : blankSpec("mage");
    this.step = "concept";
  }

  get steps() { return STEPS[this.spec.kind] ?? STEPS.mage; }

  async _prepareContext() {
    const s = this.spec;
    // Quintessence starts equal to the Avatar rating (M20 p. 257); only extra points cost freebies.
    if (s.kind === "mage" && s.quintessence < avatarRating(s)) s.quintessence = avatarRating(s);
    const a = analyze(s);
    const T = TEMPLATES[s.kind];
    const ctx = {
      spec: s, step: this.step, kind: s.kind, isMage: s.kind === "mage", isSpirit: s.kind === "spirit", isSorcerer: s.kind === "sorcerer",
      steps: this.steps.map(([id, label], i) => ({ id, label: t(`MTA20.Builder.Step.${label}`), n: i + 1, active: id === this.step })),
      isFirst: this.steps[0][0] === this.step, isLast: this.steps.at(-1)[0] === this.step,
      kinds: await withoutSorcerer({ mage: t("MTA20.Builder.Kind.mage"), sleeper: t("MTA20.Builder.Kind.sleeper"), sorcerer: t("MTA20.Builder.Kind.sorcerer"), spirit: t("MTA20.Builder.Kind.spirit") }),
      template: T, analysis: a, voiceOffer: voiceOffer(),
      templateLine: T?.ref ? t("MTA20.Builder.TemplateRef", { label: foundry.utils.escapeHTML(T.label), ref: foundry.utils.escapeHTML(T.ref) })
        : t("MTA20.Builder.Template", { label: foundry.utils.escapeHTML(T?.label ?? "") }),
      // The era's affiliations (the Victorian Age's Traditions, Order of Reason Conventions and Crafts in a Victorian world).
      affiliations: Object.fromEntries([...Object.keys(affinityTable()), ...(s.affiliation && !(s.affiliation in affinityTable()) ? [s.affiliation] : [])].map(k => [k, k])),
      affinityChoices: Object.fromEntries(affinityOptions(s).map(k => [k, MTA.sphereLabels[k]])),
      essences: { "": "—", ...Object.fromEntries(["Dynamic", "Pattern", "Primordial", "Questing"].map(e => [e, t(`MTA20.Builder.Essence.${e}`)])) },
      backgroundNames: BACKGROUND_NAMES, avatar: avatarRating(s), meritsOn: ruleOn("merits-and-flaws"), hasCompendium: !!game.packs.get("mta-compendium.m20-traits")
    };
    if (this.step === "attributes") ctx.attrGroups = Object.entries(MTA.attributes).map(([g, keys]) => ({
      g, label: t(`MTA20.Builder.AttrGroup.${g}`), pool: a.priorities?.attributes[g]?.pool, spent: a.priorities?.attributes[g]?.spent,
      traits: keys.map(k => ({ key: k, label: MTA.attributeLabels[k], value: s.attributes[k], spec: s.specs[k] ?? "", showSpec: s.attributes[k] >= 4 }))
    }));
    if (this.step === "abilities") ctx.abilGroups = Object.entries(MTA.abilities).map(([g, keys]) => ({
      g, label: MTA.abilityGroupLabels[g], pool: a.priorities?.abilities[g]?.pool, spent: a.priorities?.abilities[g]?.spent,
      traits: keys.map(k => ({ key: k, label: MTA.abilityLabels[k], value: s.abilities[k], spec: s.specs[k] ?? "", showSpec: s.abilities[k] >= 4 })),
      secondary: s.secondary.map((x, i) => ({ ...x, i })).filter(x => x.group === g)
    }));
    if (this.step === "magick" && s.kind === "mage") ctx.spheres = MTA.spheres.map(k => ({
      key: k, label: (s.technocratic && techSphereName(k)) || MTA.sphereLabels[k], value: s.spheres[k], affinity: k === s.affinity, over: s.spheres[k] > s.arete
    }));
    if (this.step === "review") {
      ctx.summary = {
        attrs: Object.values(MTA.attributes).flat().map(k => `${MTA.attributeLabels[k]} ${s.attributes[k]}`).join(", "),
        abils: [...Object.values(MTA.abilities).flat().filter(k => s.abilities[k] > 0).map(k => `${MTA.abilityLabels[k]} ${s.abilities[k]}`), ...s.secondary.map(x => `${x.name} ${x.value}`)].join(", ") || t("MTA20.Builder.None"),
        bgs: s.backgrounds.map(b => `${b.name} ${b.value}`).join(", ") || t("MTA20.Builder.None"),
        spheres: MTA.spheres.filter(k => s.spheres[k] > 0).map(k => `${MTA.sphereLabels[k]} ${s.spheres[k]}`).join(", "),
        merits: s.merits.map(m => `${m.name} (${m.value})`).join(", "), flaws: s.flaws.map(m => `${m.name} (${m.value})`).join(", "),
        rotes: s.rotes.map(r => r.name).join(", "), gear: s.gear.map(g => g.name).join(", "), paths: s.paths.map(p => `${p.name} ${p.value}`).join(", ")
      };
    }
    return ctx;
  }

  _onRender() {
    const el = this.element;
    // Bound inputs: name = spec path. Text saves quietly; selects and numbers re-render to refresh the budget.
    el.querySelectorAll("[data-bind]").forEach(inp => inp.addEventListener("change", ev => {
      const path = inp.dataset.bind;
      let v = inp.type === "checkbox" ? inp.checked : inp.value;
      if (inp.type === "number") v = Number(v) || 0;
      foundry.utils.setProperty(this.spec, path, v);
      if (path === "affiliation") {
        delete this.spec.affinityList;
        this.spec.technocratic = isTechnocratic(v);
        const aff = affinityTable()[v];
        if (aff && !aff.includes(this.spec.affinity)) this.spec.affinity = aff[0];
      }
      if (inp.tagName === "SELECT" || inp.type === "number" || inp.type === "checkbox" || inp.dataset.rerender) this.render();
    }));
    el.querySelector("select[data-kind-select]")?.addEventListener("change", ev => CharacterBuilder.#onKind.call(this, ev, ev.target));
    el.querySelectorAll("[data-drop]").forEach(zone => {
      zone.addEventListener("dragover", ev => { ev.preventDefault(); zone.classList.add("drag"); });
      zone.addEventListener("dragleave", () => zone.classList.remove("drag"));
      zone.addEventListener("drop", ev => this.#onDrop(ev, zone));
    });
  }

  async #onDrop(event, zone) {
    event.preventDefault();
    zone.classList.remove("drag");
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    const list = zone.dataset.drop;
    if (data?.type !== "Item") return ui.notifications.warn(t("MTA20.Builder.Warn.DropItem"));
    const item = await fromUuid(data.uuid);
    if (!item) return;
    if (!DROP[list].includes(item.type)) return ui.notifications.warn(t("MTA20.Builder.Warn.WrongType", { name: item.name, type: item.type, types: DROP[list].join(t("MTA20.Builder.OrJoiner")) }));
    const s = this.spec;
    if (list === "identity") return this.#applyIdentity(item);
    if (list === "focus") {
      s.focus ??= { paradigm: "", practice: "", instruments: "" };
      if (item.type === "instrument") {
        const l = String(s.focus.instruments ?? "").split(/\s*[,;\n]\s*/).filter(Boolean);
        if (!l.some(x => x.toLowerCase() === item.name.toLowerCase())) s.focus.instruments = [...l, item.name].join(", ");
      } else s.focus[item.type] = item.name;
      return this.render();
    }
    if (list === "rotes") {
      const over = MTA.spheres.filter(k => (item.system.spheres?.[k] ?? 0) > (s.spheres[k] ?? 0));
      if (over.length) ui.notifications.warn(t("MTA20.Builder.Warn.RoteNeeds", { name: item.name, needs: over.map(k => `${MTA.sphereLabels[k]} ${item.system.spheres[k]}`).join(", ") }));
      s.rotes.push({ name: item.name, uuid: item.uuid, spheres: { ...item.system.spheres }, style: item.system.style });
    } else if (list === "charms") s.spirit.charms.push({ name: item.name, uuid: item.uuid, description: "" });
    else if (list === "gear") s.gear.push({ name: item.name, uuid: item.uuid });
    else {
      if (s[list].some(e => e.name === item.name)) return ui.notifications.info(t("MTA20.Builder.Info.AlreadyListed", { name: item.name }));
      const v = list === "backgrounds" ? 1 : Math.max(1, Number(item.system.value) || 1);
      s[list].push({ name: item.name, value: v, uuid: item.uuid });
    }
    this.render();
  }

  /** Affiliation, Sect, Archetype or Essence dropped on the Concept step. */
  async #applyIdentity(item) {
    const s = this.spec;
    if (item.type === "affiliation") {
      s.affiliation = item.name;
      s.technocratic = !!item.system.technocratic;
      s.affinityList = [...(item.system.affinity ?? [])];
      const opts = s.affinityList.length ? s.affinityList : MTA.spheres;
      if (!opts.includes(s.affinity)) s.affinity = opts.length < MTA.spheres.length ? opts[0] : s.affinity;
    } else if (item.type === "sect") {
      s.sect = item.name;
      if (!s.affiliation && item.system.affiliation) s.affiliation = item.system.affiliation;
    } else if (item.type === "concept") {
      s.concept = item.name;
    } else if (item.type === "essence") {
      if (s.kind !== "mage") return ui.notifications.warn(t("MTA20.Builder.Warn.EssenceMagesOnly"));
      s.essence = item.name;
    } else if (item.type === "archetype") {
      const which = await DialogV2.wait({
        window: { title: t("MTA20.Builder.ArchetypeTitle", { name: item.name }) }, classes: ["mta20", "mta-dialog"], rejectClose: false,
        content: `<p>${t("MTA20.Builder.ArchetypeUse", { name: foundry.utils.escapeHTML(item.name) })}</p>`,
        buttons: [{ action: "nature", label: "MTA20.Builder.Nature", default: true }, { action: "demeanor", label: "MTA20.Builder.Demeanor" }, { action: "cancel", label: "MTA20.Common.Cancel" }]
      });
      if (which !== "nature" && which !== "demeanor") return;
      s[which] = item.name;
    }
    this.render();
  }

  static #onStep(event, target) { this.step = target.dataset.step; this.render(); }
  static #onNext() { const i = this.steps.findIndex(x => x[0] === this.step); this.step = this.steps[Math.min(i + 1, this.steps.length - 1)][0]; this.render(); }
  static #onPrev() { const i = this.steps.findIndex(x => x[0] === this.step); this.step = this.steps[Math.max(i - 1, 0)][0]; this.render(); }

  static #onKind(event, target) {
    const kind = target.value ?? target.dataset.kind;
    const keep = { name: this.spec.name, concept: this.spec.concept, nature: this.spec.nature, demeanor: this.spec.demeanor, biography: this.spec.biography };
    this.spec = Object.assign(blankSpec(kind), keep);
    this.render();
  }

  static #onDot(event, target) {
    const path = target.closest("[data-path]").dataset.path;
    const min = Number(target.closest("[data-path]").dataset.min ?? 0);
    let v = Number(target.dataset.value);
    const cur = foundry.utils.getProperty(this.spec, path);
    if (cur === v) v = Math.max(min, v - 1);
    foundry.utils.setProperty(this.spec, path, v);
    if (path === "arete") for (const k of MTA.spheres) this.spec.spheres[k] = Math.min(this.spec.spheres[k], v);
    if (path.startsWith("backgrounds") && this.spec.kind === "mage") this.spec.quintessence = Math.max(this.spec.quintessence, 0);
    this.render();
  }

  static #onRemove(event, target) {
    const list = target.dataset.list;
    const arr = foundry.utils.getProperty(this.spec, list);
    arr.splice(Number(target.dataset.index), 1);
    this.render();
  }

  static #onAddCustom(event, target) {
    const list = target.dataset.list;
    const row = target.closest(".mta-add-row");
    const name = row.querySelector("input[data-name], select[data-name]")?.value?.trim();
    if (!name) return;
    const val = Number(row.querySelector("input[data-value]")?.value) || 1;
    if (list === "gear") this.spec.gear.push({ name });
    else if (list === "spirit.charms") this.spec.spirit.charms.push({ name, description: "" });
    else foundry.utils.getProperty(this.spec, list).push({ name, value: val });
    this.render();
  }

  static #onAddSecondary(event, target) {
    const row = target.closest(".mta-add-row");
    const name = row.querySelector("input[data-name]").value.trim();
    if (!name) return;
    this.spec.secondary.push({ name, group: target.dataset.group, value: 1 });
    this.render();
  }

  static async #onOpenPack(event, target) {
    const pack = game.packs.get(target.dataset.pack);
    if (pack) pack.render(true);
    else ui.notifications.info(t("MTA20.Builder.Info.NoCompendium"));
  }

  static async #onFinish() {
    const a = analyze(this.spec);
    if (!a.ok) {
      const ok = await DialogV2.confirm({
        window: { title: "MTA20.Builder.RulesProblems" },
        content: `<p>${t("MTA20.Builder.BreaksRules", { n: a.errors.length })}</p><ul>${a.errors.map(e => `<li>${foundry.utils.escapeHTML(e)}</li>`).join("")}</ul><p>${t("MTA20.Builder.CreateAnyway")}</p>`
      });
      if (!ok) return;
    }
    const actor = await createActorFromSpec(this.spec, { voice: !!this.element?.querySelector("[data-voice]")?.checked && !!voiceOffer() });
    if (actor) {
      ui.notifications.info(t("MTA20.Builder.Info.Created", { name: actor.name }));
      // A player who has no character yet: this one is theirs (the AI Storyteller's "make your own").
      if (!game.user.isGM && !game.user.character) await game.user.update({ character: actor.id }).catch(() => {});
      try { await this.options.onCreated?.(actor); } catch (err) { console.warn("mta20 | builder onCreated", err); }
      this.close();
    }
  }
}
