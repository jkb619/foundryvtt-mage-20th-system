/**
 * AI Item Creator: an item from a short description. The AI chooses what kind of item it is (weapon, armour, Wonder,
 * gear, rote, power, Merit, Flaw or Background) unless told, and fills in its rules: damage and difficulty, armour
 * rating, a Wonder's rating, Arete and Spheres, a rote's Spheres and style, and so on. With xAI set up it can also
 * paint the item's picture. Used from the Items sidebar and from "Build NPCs and map" for a story's items.
 */
import { MTA } from "../config.mjs";
import { generateStructured, aiReady, usageText, aiConfig, AiError } from "../ai/providers.mjs";
import { SHARED_RULES } from "../ai/knowledge.mjs";
import { libraryContext } from "../ai/retrieval.mjs";
import { imagesReady, generateImages, shrinkImage, imageFileName, canUpload, storeImage } from "../ai/images.mjs";
import { AiProgress } from "./progress.mjs";
import { AiSettingsApp } from "../ai/settings.mjs";
import { eraArt } from "../era.mjs";
import { withHouseStyle } from "../advanced.mjs";
import { t } from "../i18n.mjs";
import { APPLIES, WHEN, validApplies, castAsDiff } from "../dice/bonuses.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
export const ITEM_FOLDER = "AI Items";
const IMAGE_DIR = "mta20-items";

/** The kinds of item (labels localized when read: getters over MTA20.ItemGenerator.Kind.<key>). */
export const ITEM_KINDS = Object.defineProperties({}, Object.fromEntries(["auto", "weapon", "armor", "wonder", "gear", "vehicle", "rote", "power", "merit", "flaw", "background",
  "ritual", "path", "phenomenon", "tool"].map(k => [k, { get: () => t(`MTA20.ItemGenerator.Kind.${k}`), enumerable: true }])));
const SORC_TYPES = ["ritual", "path", "phenomenon", "tool"];

const TASK = `# Task: one item for the Storyteller
Make the item described. First choose its type:
- weapon: anything used to hurt someone (knife, pistol, bat, sword, claws on a glove). Fill weapon.
- armor: worn protection (vest, riot gear, leather duster). Fill armor.
- wonder: an enchanted or Enlightened object that holds magick: Talisman (casts Effects, has Arete), Artifact (permanent Effect, no Arete), Charm or Fetish (one Effect or a bound spirit), Periapt (stores Quintessence), Matrix, Grimoire, Technocratic Device or Invention. Fill wonder.
- gear: a mundane thing with no rules of its own (a phone, a lockpick set, a ledger). Fill gear.
- vehicle: anything people ride or drive: bikes, motorcycles, cars, trucks, military vehicles, aircraft, boats, jetpacks, a Technocratic or Etherite craft. Fill vehicle.
- rote: a learned magickal procedure rather than an object. Fill rote.
- power: a Spirit Charm or a creature's power. Fill power.
- Sorcerer items (M20 Sorcerer; unAwakened hedge magicians and psychics, no Arete, Spheres or Paradox):
  ritual: a named working of one hedge-magic Path, level 1-5, 10 minutes per level unless stated; boost "rank" (as if the Path were one rank higher), "successes" (bonus successes equal to the Path's Ability) or "unique" (an effect the Path's spells can't do; successes = successes it needs). path must be an installed Path when one fits. Fill ritual.
  path: a whole hedge-magic Path: its usual Ability, a practice, the general Aspects it uses (keys only), what each of its five levels allows, and its Price of Failure on a botch. spells false for a Path that works only through rituals. Fill path.
  phenomenon: a psychic power: what each of five levels allows, its botch, and mental true if Mind Shields can block it. Fill phenomenon.
  tool: a sorcerer's Tool of the Trade (a small helpful object, rating 1-3, bonus dice or a difficulty change), an Artifact (rating = Artifact Background dots), a potion or powder from Alchemy (uses = doses) or an Enchantment creation. Fill tool.
  Choose a Sorcerer type only when the description is about sorcerers, hedge magic, psychics, a ritual, potion or charm a sorcerer would make; mages' items stay wonders and rotes.
- merit, flaw, background: a trait rather than an object. Fill trait.
Unused sections: zeros, false and "".
Weapons (M20): knife difficulty 4, Strength +1 lethal; club Str +1 bashing; sword difficulty 6, Str +2 lethal; light pistol difficulty 6, 4 lethal, range 20, rate 3, clip 17; heavy pistol 6 lethal, range 30, rate 2, clip 7; shotgun 8 lethal, range 20, rate 1, clip 5; assault rifle 7 lethal, range 150, rate 3, clip 30. Firearms use Dexterity + Firearms; melee Dexterity + Melee; brawl Dexterity + Brawl; thrown Dexterity + Athletics. adds_strength is true for muscle-powered weapons. Conceal: P (pocket), J (jacket), T (trenchcoat), N (cannot hide).
Armour: rating 1 (reinforced clothing) to 5 (riot gear); penalty to Dexterity 0-3; soaks "lethal" for ordinary armour, "bashing" for padding that only stops blows, "aggravated" only for magickal or supernatural protection.
Wonders: rating 1-5 dots of the Wonder Background; Talismans have Arete about equal to their rating; Artifacts have 0; no Sphere above the rating; Periapts and Talismans may hold Quintessence; vulgar is true when its Effects are plainly impossible to Sleepers. Technocratic for Devices and Inventions. counters is true when a Wonder with its own Arete and Prime 2+ is made to stop magick (a null-field, a ward); false for one with Prime for another purpose (a Quintessence store, a Prime battery). touch (Wonders and gear) is true when it works only by contact: an injector, a charm pressed to the skin, a powder blown in a face; false when it works at a distance.
Vehicles (M20 pp. 458-462): cls cycle, car, truck, military, aircraft, boat or other; skill drive, pilot (aircraft), jetpack or helmsman (boats). safe and max are speeds in mph as text ("70"), "3x" for a multiple of the rider's Strength (bicycles), or words ("wind", "Mach 2"); +1 difficulty per 10 mph over safe. maneuver 0-10 caps the driving dice pool. durability: health levels its body stops (sides: a weaker side value for tanks, else 0); structure: damage before it's a wreck. exposed true when the body doesn't protect the rider (cycles, jetpacks, gyrocopters). weapons: mounted weapons in short, with difficulty, damage dice and range, or "" for none. Benchmarks from the charts (safe/max/maneuver/crew/passengers/durability/structure): ${MTA.vehicleChart.map(r => `${r.name} ${r.safe}/${r.max}/${r.maneuver}/${r.crew}/${r.passengers}/${r.durability}${r.sides ? `(${r.sides} sides)` : ""}/${r.structure}`).join("; ")}. A magickal or Enlightened vehicle can go past these, but say how in the description.
Rotes: the fewest Spheres at the lowest ranks that do the job (each 0-5), style coincidental, vulgar, or either (it can be hidden behind a plausible cover or cast openly), what one, two, three or more successes do, instruments and practice.
Powers: kind charm, path, ritual, numina or power; value is its rating or dice (1-5); cost such as "1 Willpower" or "none"; pool the roll used; difficulty 6-8.
Traits: value in points or dots; category physical, mental, social, supernatural or other.
bonuses: for a weapon, armour, Wonder or gear whose description gives a plain bonus to one kind of roll (a charm that adds 2 dice to dodge, goggles that take 1 off Perception difficulty in the dark, a lucky coin worth +1 initiative), up to three, each with applies (all, initiative, attack, attack.melee, attack.ranged, damage, dodge, block, parry, countermagick, soak, cast, resist.status, resist.mind, or trait with the trait's name in trait), kind dice or diff (negative diff makes it easier), value -3 to 3, and when: always, equipped (only while carried ready) or fight (only in a fight). A bonus to cast is always diff (a focus or Wonder makes magick easier; gear never adds dice to Arete), and a dice bonus for all rolls doesn't reach casting. Leave it empty when the item's own numbers already say it (a weapon's damage, armour's rating, a Wonder's Spheres) and for anything that's a magickal Effect rather than a steady bonus; a Wonder's bonus is the steady help it gives, not its Effects.
description: what it looks like, where it came from and how it works in play, in two or three short paragraphs of original prose. image_prompt: one sentence describing a picture of the item alone on a dark background (for a trait or rote, a symbol of it), no text or lettering.`;

const sphereObj = { type: "object", additionalProperties: false, required: MTA.spheres, properties: Object.fromEntries(MTA.spheres.map(k => [k, { type: "integer" }])) };
const S = { type: "string" }, I = { type: "integer" }, B = { type: "boolean" };
const obj = p => ({ type: "object", additionalProperties: false, required: Object.keys(p), properties: p });
const enm = l => ({ type: "string", enum: l });
export const ITEM_SCHEMA = obj({
  type: enm(Object.keys(ITEM_KINDS).filter(k => k !== "auto")), name: S, description: S, image_prompt: S,
  weapon: obj({ kind: enm(Object.keys(MTA.weaponKinds)), attribute: enm(["dexterity", "strength"]), ability: enm(["brawl", "melee", "firearms", "athletics"]),
    difficulty: I, damage: I, adds_strength: B, damage_type: enm(["bashing", "lethal", "aggravated"]), range: I, rate: I, clip: I, conceal: S }),
  armor: obj({ rating: I, penalty: I, soaks: { type: "string", enum: ["bashing", "lethal", "aggravated"] } }),
  wonder: obj({ kind: enm(Object.keys(MTA.wonderKinds)), rating: I, arete: I, spheres: sphereObj, quintessence: I, technocratic: B, vulgar: B, counters: B, touch: B }),
  gear: obj({ quantity: I, touch: B }),
  vehicle: obj({ cls: enm(Object.keys(MTA.vehicleClasses)), skill: enm(["drive", "pilot", "jetpack", "helmsman"]), safe: S, max: S, maneuver: I, crew: I, passengers: I,
    durability: I, sides: I, structure: I, exposed: B, weapons: S }),
  rote: obj({ spheres: sphereObj, style: enm(["coincidental", "vulgar", "either"]), successes: S, instruments: S, practice: S }),
  power: obj({ kind: enm(Object.keys(MTA.powerKinds)), value: I, cost: S, pool: S, difficulty: I }),
  trait: obj({ value: I, category: enm(Object.keys(MTA.meritCategories)) }),
  ritual: obj({ path: S, level: I, time: S, boost: enm(["rank", "successes", "unique"]), successes: I, difficulty: I, effect: S }),
  path: obj({ ability: S, practice: S, aspects: { type: "array", items: enm(Object.keys(MTA.sorcerer.aspects)) }, levels: { type: "array", items: S }, failure: S, spells: B, wp_per_level: B }),
  phenomenon: obj({ levels: { type: "array", items: S }, botch: S, mental: B }),
  tool: obj({ kind: enm(["tool", "artifact", "lesser", "potion", "creation"]), rating: I, effect: S, dice: I, difficulty: I, uses: I }),
  bonuses: { type: "array", items: obj({ applies: enm([...APPLIES, "trait"]), trait: S, kind: enm(["dice", "diff"]), value: I, when: enm(WHEN) }) }
});

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
const paras = t => String(t ?? "").split(/\n{2,}/).map(x => x.trim()).filter(Boolean).map(x => `<p>${esc(x)}</p>`).join("");
const spheres = (o, cap = 5) => Object.fromEntries(MTA.spheres.map(k => [k, clamp(o?.[k], 0, cap)]));

/** The AI's answer as Item creation data. */
export function itemFromAnswer(d, { source = t("MTA20.ItemGenerator.Source") } = {}) {
  const type = Object.keys(ITEM_KINDS).includes(d.type) && d.type !== "auto" ? d.type : "gear";
  const description = paras(d.description);
  const base = { name: d.name || ITEM_KINDS[type], type: type === "trait" ? "merit" : type, img: `systems/mta20/assets/icons/${type}.svg`, system: { description, source } };
  const w = d.weapon ?? {}, a = d.armor ?? {}, x = d.wonder ?? {}, r = d.rote ?? {}, p = d.power ?? {}, tr = d.trait ?? {};
  const ri = d.ritual ?? {}, pa = d.path ?? {}, ph = d.phenomenon ?? {}, to = d.tool ?? {};
  const five = l => (l ?? []).slice(0, 5).map(v => String(v ?? ""));
  switch (type) {
    case "weapon": Object.assign(base.system, { kind: w.kind || "melee", attribute: w.attribute || "dexterity", ability: w.ability || "melee", difficulty: clamp(w.difficulty || 6, 2, 10),
      damage: { base: clamp(w.damage, 0, 30), strength: !!w.adds_strength, type: w.damage_type || "lethal" }, range: clamp(w.range, 0, 2000), rate: clamp(w.rate, 0, 30), clip: clamp(w.clip, 0, 500), ammo: clamp(w.clip, 0, 500), conceal: w.conceal ?? "" }); break;
    case "armor": Object.assign(base.system, { rating: clamp(a.rating || 1, 0, 10), penalty: clamp(a.penalty, 0, 10), soaks: ["bashing", "lethal", "aggravated"].includes(a.soaks) ? a.soaks : "lethal" }); break;
    case "wonder": {
      const rating = clamp(x.rating || 1, 1, 5);
      Object.assign(base.system, { kind: x.kind || "talisman", rating, arete: clamp(x.arete, 0, 10), spheres: spheres(x.spheres, rating), technocratic: !!x.technocratic, vulgar: !!x.vulgar, counters: x.counters !== false, touch: !!x.touch,
        quintessence: { value: clamp(x.quintessence, 0, 200), max: clamp(x.quintessence, 0, 200) }, backgroundCost: rating });
      break;
    }
    case "gear": base.system.quantity = clamp(d.gear?.quantity || 1, 1, 9999); base.system.touch = !!d.gear?.touch; break;
    case "vehicle": { const v = d.vehicle ?? {}, structure = clamp(v.structure || 4, 0, 99);
      Object.assign(base.system, { cls: v.cls in MTA.vehicleClasses ? v.cls : "car", skill: ["drive", "pilot", "jetpack", "helmsman"].includes(v.skill) ? v.skill : "drive",
        safe: String(v.safe || "60"), max: String(v.max || "100"), maneuver: clamp(v.maneuver, 0, 10), crew: clamp(v.crew || 1, 0, 50), passengers: clamp(v.passengers, 0, 500),
        durability: clamp(v.durability, 0, 40), sides: clamp(v.sides, 0, 40), structure: { value: structure, max: structure }, exposed: !!v.exposed, weapons: String(v.weapons ?? "") }); break; }
    case "rote": Object.assign(base.system, { spheres: spheres(r.spheres), style: r.style || "coincidental", successes: r.successes ?? "", instruments: r.instruments ?? "", practice: r.practice ?? "" }); break;
    case "power": Object.assign(base.system, { kind: p.kind || "power", value: clamp(p.value, 0, 10), cost: p.cost ?? "", pool: p.pool ?? "", difficulty: clamp(p.difficulty || 6, 0, 10) }); break;
    case "merit": case "flaw": Object.assign(base.system, { value: clamp(tr.value || 1, 0, 10), category: tr.category || "other" }); break;
    case "background": Object.assign(base.system, { value: clamp(tr.value || 1, 0, 10), max: 5 }); break;
    case "ritual": { const level = clamp(ri.level || 1, 1, 5);
      Object.assign(base.system, { path: ri.path ?? "", level, time: ri.time || t("MTA20.ItemGenerator.RitualTime", { n: level * 10 }), boost: ["rank", "successes", "unique"].includes(ri.boost) ? ri.boost : "unique",
        successes: clamp(ri.successes || 1, 0, 30), difficulty: clamp(ri.difficulty, 0, 10), effect: ri.effect ?? "" }); break; }
    case "path": Object.assign(base.system, { value: 1, ability: String(pa.ability || "occult").toLowerCase().replace(/\s+/g, "") in MTA.abilityLabels ? String(pa.ability).toLowerCase().replace(/\s+/g, "") : (pa.ability || "occult"),
      practice: pa.practice ?? "", aspects: (pa.aspects ?? []).filter(k => k in MTA.sorcerer.aspects), levels: five(pa.levels), failure: pa.failure ?? "", spells: pa.spells !== false, wpPerLevel: !!pa.wp_per_level }); break;
    case "phenomenon": Object.assign(base.system, { value: 1, levels: five(ph.levels), botch: ph.botch ?? "", mental: !!ph.mental }); break;
    case "tool": Object.assign(base.system, { kind: ["tool", "artifact", "lesser", "potion", "creation"].includes(to.kind) ? to.kind : "tool", rating: clamp(to.rating, 0, 10), effect: to.effect ?? "",
      dice: clamp(to.dice, -10, 10), difficulty: clamp(to.difficulty, -5, 5), uses: to.kind === "potion" ? clamp(to.uses || 1, 1, 99) : 0 }); break;
  }
  // Item bonuses ("+2 dice to dodge"): checked, at most three, only on the types that carry them.
  if (["weapon", "armor", "wonder", "gear"].includes(type)) base.system.bonuses = (Array.isArray(d.bonuses) ? d.bonuses : []).map(b => ({
    applies: validApplies(b?.applies === "trait" ? `trait:${b.trait ?? ""}` : b?.applies), kind: b?.kind === "diff" ? "diff" : "dice", value: clamp(b?.value, -3, 3), when: WHEN.includes(b?.when) ? b.when : "always"
  })).map(castAsDiff).filter(b => b.applies && b.value).slice(0, 3);
  return base;
}

/** The Items folder for a name (made if missing). */
export async function itemFolder(name = ITEM_FOLDER) {
  return game.folders.find(f => f.type === "Item" && f.name === name) ?? Folder.implementation.create({ name, type: "Item", color: "#3a1d5e" });
}

/**
 * Make one item with the AI. type "auto" lets the AI choose. Returns { data, res, imagePrompt } (creation data, not yet
 * created), so callers can put it in a folder or on an actor.
 */
export async function aiItem({ description, type = "auto", context: extra = "", picture = false, signal = null, onStep = () => {} }) {
  // Sorcerer items (rituals, Paths, psychic powers, tools) only with M20 Sorcerer in the library.
  const sorcOk = await (await import("../rules/books.mjs")).hasSorcerer();
  if (!sorcOk && SORC_TYPES.includes(type)) type = "auto";
  onStep(t("MTA20.ItemGenerator.Step.Library"));
  const lib = await libraryContext(description.slice(0, 600)).catch(() => "");
  // Sorcerer items name a real Path where one fits: list the installed ones.
  let paths = "";
  if (sorcOk && (type === "auto" || SORC_TYPES.includes(type))) {
    const { listItems } = await import("../rules/spec-actor.mjs");
    const names = (await listItems("path")).map(p => p.name).sort();
    if (names.length) paths = `Installed hedge-magic Paths: ${names.join("; ")}`;
  }
  onStep(t("MTA20.ItemGenerator.Step.Waiting", { model: aiConfig().model }));
  const res = await generateStructured({ system: withHouseStyle([SHARED_RULES, TASK], "generators"), context: [extra, paths, lib].filter(Boolean).join("\n\n"),
    prompt: `${type !== "auto" ? `Type: ${type}.\n` : ""}Description from the Storyteller:\n${description}`, name: "item", maxTokens: 4000, signal,
    schema: sorcOk ? ITEM_SCHEMA : { ...ITEM_SCHEMA, properties: { ...ITEM_SCHEMA.properties, type: enm(Object.keys(ITEM_KINDS).filter(k => k !== "auto" && !SORC_TYPES.includes(k))) } } });
  if (type !== "auto") res.data.type = type;
  if (!sorcOk && SORC_TYPES.includes(res.data.type)) res.data.type = "gear";
  const data = itemFromAnswer(res.data);
  if (picture && imagesReady() && canUpload() && res.data.image_prompt) {
    onStep(t("MTA20.ItemGenerator.Step.Painting"));
    try {
      const { images } = await generateImages({ prompt: `Painted item illustration for a ${eraArt()}, the object alone, centred on a plain dark background, no text, no letters. ${res.data.image_prompt}`, n: 1, aspect: "1:1", signal });
      if (images[0]) data.img = await storeImage(await shrinkImage(images[0].src, { square: 400 }), IMAGE_DIR, imageFileName(data.name));
    } catch (err) { if (err?.kind === "cancelled") throw err; console.warn("mta20 | item picture", err); }
  }
  return { data, res };
}

export class ItemGenerator extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ["mta20", "mta-item-gen"],
    window: { title: "MTA20.ItemGenerator.Title", icon: "fa-solid fa-gem", resizable: true },
    position: { width: 600, height: "auto" },
    actions: { generate: ItemGenerator.#onGenerate, cancel: ItemGenerator.#onCancel, open: ItemGenerator.#onOpen, settings: () => new AiSettingsApp().render(true) }
  };
  static PARTS = { body: { template: "systems/mta20/templates/apps/item-generator.hbs" } };

  inputs = { type: "auto", description: "", picture: true };
  busy = false; error = ""; created = null;
  progress = new AiProgress(this);

  async _prepareContext() {
    const sorcOk = await (await import("../rules/books.mjs")).hasSorcerer();
    return { form: this.inputs, kinds: Object.fromEntries(Object.entries(ITEM_KINDS).filter(([k]) => sorcOk || !SORC_TYPES.includes(k))), aiReady: aiReady(), canPaint: imagesReady() && canUpload(), busy: this.busy, step: this.progress.step, error: this.error, created: this.created };
  }

  _onRender() {
    this.element.querySelectorAll("[data-field]").forEach(el => el.addEventListener("change", () => {
      this.inputs[el.dataset.field] = el.type === "checkbox" ? el.checked : el.value;
    }));
  }

  static #onCancel() { this.progress.cancel(); }
  static async #onOpen() { (await fromUuid(this.created?.uuid))?.sheet?.render(true); }

  static async #onGenerate() {
    const desc = this.element.querySelector("[data-field=description]")?.value?.trim() ?? "";
    this.inputs.description = desc;
    if (!desc) { this.error = t("MTA20.ItemGenerator.Error.NoDescription"); return this.render(); }
    if (!aiReady()) { this.error = t("MTA20.ItemGenerator.Error.NoAi"); return this.render(); }
    this.busy = true; this.error = ""; this.created = null;
    const P = this.progress;
    P.start(t("MTA20.ItemGenerator.Step.Starting"));
    await this.render();
    try {
      const { data, res } = await aiItem({ description: desc, type: this.inputs.type, picture: this.inputs.picture, signal: P.signal, onStep: t => P.set(t) });
      data.folder = (await itemFolder(data.type === "rote" ? "Rotes" : SORC_TYPES.includes(data.type) ? "Sorcerer Items" : ITEM_FOLDER))?.id ?? null;
      const item = await Item.implementation.create(data);
      this.created = { uuid: item.uuid, name: item.name, kind: game.i18n.localize(CONFIG.Item.typeLabels?.[item.type] ?? item.type), usage: usageText(res) };
      item.sheet?.render(true);
    } catch (err) {
      console.error("mta20 | item creator", err);
      this.error = err instanceof AiError ? err.message : t("MTA20.ItemGenerator.Error.Failed", { message: err.message });
    }
    P.stop(); this.busy = false;
    this.render();
  }
}

/** Item Creator button in the Items sidebar, for anyone who may create items. */
export function registerItemGenerator() {
  Hooks.on("renderItemDirectory", (app, html) => {
    const root = html?.nodeType === 1 ? html : html[0];
    if (!game.user.can("ITEM_CREATE") || !aiReady()) return root?.querySelector(".mta-itemgen-btn")?.remove();
    if (root.querySelector(".mta-itemgen-btn")) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "mta-itemgen-btn mta-ai";
    btn.innerHTML = `<i class="fa-solid fa-gem"></i> ${t("MTA20.ItemGenerator.GenerateWithAi")}`;
    btn.addEventListener("click", () => new ItemGenerator().render(true));
    (root.querySelector(".header-actions") ?? root.querySelector(".directory-header"))?.after(btn);
  });
}
