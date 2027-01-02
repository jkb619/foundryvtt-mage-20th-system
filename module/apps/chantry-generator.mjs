/**
 * The chantry generator: a whole cabal at once, from Create Actor ("Chantry (cabal and base)") or
 * game.mta20.chantryGenerator(). One screen, sensible defaults, one Generate button.
 *
 * It reuses the system's own paths: members and opponents are rolled with the Character Generator's rules
 * (rules/creation.mjs randomSpec, created with spec-actor.mjs), Night-Folk with its creature template; the Chantry is a
 * normal Chantry item whose log holds the members' pooled Chantry dots, any Storyteller grant, the structure and the
 * Backgrounds bought for it (rules/chantry-gen.mjs plans it, rules/chantry.mjs checks every entry). Technocrats get an
 * assigned Construct and no Chantry item (p. 301). With the text AI and a concept, the AI writes the names, the place
 * and the hooks; the dots still come from the rules. Paid extras (portraits, a painted base through the Chantry
 * window's own draw, voices) only when ticked; the map opens the Scene Builder, which works by hand at the Basic tier.
 * Everything lands in a folder named after the chantry (Actors, Items, Journal). Works detached: data-actions only.
 */
import * as CH from "../rules/chantry.mjs";
import * as G from "../rules/chantry-gen.mjs";
import { isVictorian } from "../era.mjs";
import { t } from "../i18n.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const era = () => isVictorian() ? "victorian" : "modern";
/** A numbered list from lang/en.json (MTA20.ChantryGen.Table…), in order. */
export const table = path => Object.entries(foundry.utils.getProperty(game.i18n.translations, `MTA20.ChantryGen.Table.${path}`) ?? {})
  .sort(([a], [b]) => Number(a) - Number(b)).map(([, v]) => v);
const pickFrom = path => G.pick(table(path)) ?? "";
const tierLabel = key => t(`MTA20.Chantry.Tier.${key}`);

/** The era's factions for a mix, from the Character Builder's own table (Victorian Traditions, Crafts and Conventions in a Victorian world). */
export async function factionsFor(mix) {
  const C = await import("../rules/creation.mjs");
  const all = Object.keys(C.affinityTable());
  const tech = all.filter(n => C.isTechnocratic(n) && n !== "Order of Reason");
  const loose = ["Orphans", "Hollow Ones", "Disparate / Other", "Independent Technomancers"];
  if (mix === "technocrats") return tech;
  if (mix === "orphans") return all.filter(n => loose.includes(n) && n !== "Disparate / Other");
  if (mix === "tradition") return all.filter(n => !C.isTechnocratic(n) && !loose.includes(n));
  return all.filter(n => !C.isTechnocratic(n) && n !== "Disparate / Other");
}

const AI_TASK = `# Task: a cabal of mages, their Chantry and their enemies, for a Mage: The Ascension (M20) game
Write names and words only: the rules set every number. Keep to the counts and the affiliations you're given.
- "name": the Chantry's name. "form": what the place is (a shuttered cinema, a houseboat…). "location": where it is.
- "paragraphs": two or three short paragraphs: the place from the street and inside, what it holds, one tension to use.
- "hooks": three one-sentence story hooks tied to the place and the cabal.
- "members": one entry per member, in order, each with a name, a one-line concept, the affiliation from the list given for that member, and a two-sentence biography.
- "enemies": one entry per opponent, in order, each with a name, a one-line concept and a one-sentence agenda against the cabal.
- Original prose only, in your own words: never quote or closely paraphrase a sourcebook. No real-world politics, real public figures or current events. No faces in descriptions are needed.
Return JSON.`;
const AI_SCHEMA = {
  type: "object", additionalProperties: false, required: ["name", "form", "location", "paragraphs", "hooks", "members", "enemies"],
  properties: {
    name: { type: "string" }, form: { type: "string" }, location: { type: "string" },
    paragraphs: { type: "array", items: { type: "string" } }, hooks: { type: "array", items: { type: "string" } },
    members: { type: "array", items: { type: "object", additionalProperties: false, required: ["name", "concept", "affiliation", "biography"],
      properties: { name: { type: "string" }, concept: { type: "string" }, affiliation: { type: "string" }, biography: { type: "string" } } } },
    enemies: { type: "array", items: { type: "object", additionalProperties: false, required: ["name", "concept", "agenda"],
      properties: { name: { type: "string" }, concept: { type: "string" }, agenda: { type: "string" } } } }
  }
};

export class ChantryGenerator extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ["mta20", "mta-chantry-gen"],
    window: { title: "MTA20.ChantryGen.Title", icon: "fa-solid fa-place-of-worship", resizable: true },
    position: { width: 640, height: 760 },
    actions: { generate: ChantryGenerator.#onGenerate, again: ChantryGenerator.#onAgain, openChantry: ChantryGenerator.#onOpen, openJournal: ChantryGenerator.#onOpen }
  };
  static PARTS = { body: { template: "systems/mta20/templates/apps/chantry-generator.hbs", scrollable: [""] } };

  inputs = { name: "", members: 3, mix: "mixed", faction: "", sorcerer: false, base: "squat", features: { ...G.DEFAULT_FEATURES }, enemies: ["technocracy", "rival", ""],
    concept: "", portraits: false, paint: false, map: false, voice: false };
  busy = false; error = ""; result = null;

  async _prepareContext() {
    const { aiReady } = await import("../ai/providers.mjs");
    const { aiCan } = await import("../ai/caps.mjs");
    const { voiceOffer } = await import("../ai/voice-choice.mjs");
    const { hasSorcerer } = await import("../rules/books.mjs");
    const i = this.inputs, v = isVictorian(), techno = i.mix === "technocrats";
    const mixLabel = k => t(v && t(`MTA20.ChantryGen.MixOptVictorian.${k}`) ? `MTA20.ChantryGen.MixOptVictorian.${k}` : `MTA20.ChantryGen.MixOpt.${k}`);
    const enemyLabel = k => v && k === "technocracy" ? t("MTA20.ChantryGen.EnemyVictorian.technocracy") : t(`MTA20.ChantryGen.Enemy.${k}`);
    const bases = techno ? [["none", t("MTA20.ChantryGen.BaseNone")], ["construct", t("MTA20.ChantryGen.BaseConstruct")]]
      : [["none", t("MTA20.ChantryGen.BaseNone")], ...CH.TIERS.filter(x => x.key !== "none").map(x => [x.key, `${tierLabel(x.key)} (${x.min}+)`])];
    if (!bases.some(([k]) => k === i.base)) i.base = techno ? "construct" : "squat";
    const factions = i.mix === "tradition" ? await factionsFor("tradition") : [];
    const people = i.members + i.enemies.filter(Boolean).length;
    const ai = aiReady(), images = aiCan("images") && (await import("../ai/images.mjs")).canUpload();
    return {
      i, techno, busy: this.busy, error: this.error, result: this.result, isGM: game.user.isGM,
      counts: Object.fromEntries(Array.from({ length: G.MEMBERS.max }, (_, k) => [k + 1, String(k + 1)])),
      mixes: Object.fromEntries(G.MIXES.map(k => [k, mixLabel(k)])), factions: Object.fromEntries([["", t("MTA20.ChantryGen.FactionRandom")], ...factions.map(f => [f, f])]),
      showFaction: i.mix === "tradition", sorcererOk: !techno && await hasSorcerer(),
      bases: Object.fromEntries(bases), hasBase: i.base !== "none", baseHint: t(techno ? "MTA20.ChantryGen.BaseHintTechno" : "MTA20.ChantryGen.BaseHint"),
      features: techno ? [] : G.FEATURES.map(f => ({ key: f.key, label: t(`MTA20.ChantryGen.Feature.${f.key}`), bg: f.bg, story: !!f.bg && CH.storyOnly(f.bg), dots: i.features[f.key] ?? 0,
        dotOptions: f.bg ? [0, 1, 2, 3, 4, 5].map(n => ({ n, sel: (i.features[f.key] ?? 0) === n })) : null, on: !!i.features[f.key] })),
      enemySlots: i.enemies.map((k, idx) => ({ idx, options: [["", t("MTA20.ChantryGen.OppositionNone")], ...G.OPPOSITION.map(o => [o, enemyLabel(o)])].map(([v2, l]) => ({ v: v2, l, sel: v2 === k })) })),
      ai, aiCost: t("MTA20.ChantryGen.Ai.Cost"), images, voice: !!voiceOffer(), people,
      paidExtras: images || !!voiceOffer(), showExtras: images || !!voiceOffer() || i.base !== "none",
      portraitsLabel: t("MTA20.ChantryGen.Portraits", { n: people }),
      mapLabel: t(images ? "MTA20.ChantryGen.Map" : "MTA20.ChantryGen.MapBasic")
    };
  }

  _onRender() {
    const el = this.element, i = this.inputs;
    el.querySelectorAll("[data-field]").forEach(f => f.addEventListener("change", () => {
      const k = f.dataset.field, v = f.type === "checkbox" ? f.checked : f.value;
      if (k === "members") i.members = Math.max(G.MEMBERS.min, Math.min(G.MEMBERS.max, Number(v) || 1));
      else if (k === "enemy") i.enemies[Number(f.dataset.idx)] = v;
      else if (k === "feature") i.features[f.dataset.key] = f.type === "checkbox" ? (f.checked ? 1 : 0) : Number(v) || 0;
      else i[k] = v;
      if (["mix", "members", "enemy", "base"].includes(k)) { if (k === "mix") i.faction = ""; this.render(); }
    }));
  }

  static #onAgain() { this.result = null; this.error = ""; this.render(); }
  static #onOpen(ev, el) {
    const doc = el.dataset.action === "openChantry" ? game.items.get(this.result?.chantryId) : game.journal.get(this.result?.journalId);
    doc?.sheet.render(true);
  }

  static async #onGenerate() {
    if (!game.user.isGM) return ui.notifications.warn(t("MTA20.ChantryGen.Error.GmOnly"));
    const c = this.element.querySelector("[data-field=concept]"); if (c) this.inputs.concept = c.value.trim();
    const nm = this.element.querySelector("[data-field=name]"); if (nm) this.inputs.name = nm.value.trim();
    this.busy = true; this.error = ""; await this.render();
    try { this.result = await generateChantry(this.inputs); ui.notifications.info(t("MTA20.ChantryGen.Done", { name: this.result.name, members: this.result.members, enemies: this.result.enemies })); }
    catch (err) { console.error("mta20 | chantry generator", err); this.error = t("MTA20.ChantryGen.Error.Failed", { message: err.message }); }
    this.busy = false; this.render();
  }
}

/** Open the generator (Storyteller). */
export function openChantryGenerator() {
  if (!game.user.isGM) return ui.notifications.warn(t("MTA20.ChantryGen.Error.GmOnly"));
  return new ChantryGenerator().render(true);
}

/**
 * Make the cabal, its base and its opponents from the window's inputs. Returns { name, members, enemies, chantryId,
 * journalId, actorIds, folderIds, plan }. opts.ai: false skips the text AI even with a concept (tests).
 */
export async function generateChantry(inp, opts = {}) {
  const C = await import("../rules/creation.mjs");
  const SA = await import("../rules/spec-actor.mjs");
  const { aiReady } = await import("../ai/providers.mjs");
  const E = era(), techno = inp.mix === "technocrats", n = Math.max(1, Math.min(G.MEMBERS.max, Number(inp.members) || 1));
  const enemyKinds = (inp.enemies ?? []).filter(k => G.OPPOSITION.includes(k)).slice(0, G.ENEMIES.max);
  const pool = await factionsFor(inp.mix);
  // One Tradition: everyone shares the one picked (or one rolled); otherwise each member rolls their own.
  const one = inp.mix === "tradition" ? (inp.faction && pool.includes(inp.faction) ? inp.faction : G.pick(pool)) : null;
  const memberFactions = Array.from({ length: n }, () => one ?? G.pick(pool));
  const { hasSorcerer } = await import("../rules/books.mjs");
  const sorcererAt = !techno && inp.sorcerer && await hasSorcerer() ? n - 1 : -1;

  // The words: the AI with a concept (only when ready), else the tables.
  let words = null;
  if (inp.concept && opts.ai !== false && aiReady()) {
    try { words = await aiWords(inp, { memberFactions, enemyKinds, sorcererAt, techno, era: E, pool }); }
    catch (err) { ui.notifications.warn(t("MTA20.ChantryGen.Error.AiFailed", { message: err.message })); words = null; }
  }
  const name = (inp.name || words?.name || G.pick(table("ChantryName")).replace("{w}", G.pick(table("NameWord")))).slice(0, 100);
  const form = (words?.form || pickFrom(`${techno ? "ConstructForm" : "Form"}.${E}`)).slice(0, 200);
  const location = (words?.location || pickFrom(`Location.${E}`)).slice(0, 200);
  const base = inp.base ?? "none", chantryBase = !techno && base !== "none" && CH.TIERS.some(x => x.key === base), construct = techno && base === "construct";

  const folders = {};
  const folderFor = async type => folders[type] ??= (await Folder.implementation.create({ name, type, color: "#5a2d91" })).id;
  const made = { actors: [], items: [], journal: [] };
  const people = [];   // { actor, spec, role, kind, agenda }

  // Members.
  for (let k = 0; k < n; k++) {
    const w = words?.members?.[k];
    let spec;
    if (k === sorcererAt) { spec = C.randomSpec("sorcerer"); await SA.fillSorcerer(spec); }
    else {
      const aff = (w?.affiliation && pool.includes(w.affiliation)) ? w.affiliation : (memberFactions[k] || G.pick(pool));
      spec = C.randomSpec("mage", { affiliation: aff, technocratic: C.isTechnocratic(aff) });
    }
    spec.name = (w?.name || G.randomName(E)).slice(0, 100);
    spec.concept = (w?.concept || t("MTA20.ChantryGen.Member.Concept", { name })).slice(0, 200);
    if (w?.biography) spec.biography = `<p>${esc(w.biography)}</p>`;
    let dots = 0;
    if (chantryBase || construct) {
      const r = G.poolBackgrounds(spec.backgrounds, construct ? 1 + Math.floor(Math.random() * 3) : 3 + Math.floor(Math.random() * 3), "Chantry");
      spec.backgrounds = r.backgrounds; dots = r.dots;
      if (construct) { const b = spec.backgrounds.find(x => x.name === "Chantry"); if (b) b.detail = t("MTA20.ChantryGen.Member.Construct", { name }); }
    }
    people.push({ spec, role: "member", dots });
  }
  // Opponents: one NPC each, with an agenda.
  for (let k = 0; k < enemyKinds.length; k++) {
    const kind = enemyKinds[k], w = words?.enemies?.[k];
    let spec;
    if (kind === "nightfolk") {
      const { creatureToSpec } = await import("./generator.mjs");
      const a = G.pick(G.NIGHT_FOLK), L = `MTA20.ChantryGen.NightFolk.${a.key}`;
      spec = creatureToSpec({ ...a, name: w?.name || G.randomName(E), concept: w?.concept || t(`${L}.concept`), origin: t("MTA20.ChantryGen.NightFolk.origin"),
        attacks: a.attacks.map(x => ({ ...x, name: t(`${L}.attack`) })), powers: a.powers.map(x => ({ ...x, name: t(`${L}.power`), cost: "", description: t(`${L}.powerText`) })),
        weaknesses: [{ name: t(`${L}.weakness`), effect: t(`${L}.weaknessText`) }] });
    } else {
      const tech = await factionsFor("technocrats"), trad = await factionsFor("mixed");
      const aff = kind === "technocracy" ? G.pick(tech) : kind === "rival" ? G.pick(trad) : kind === "nephandi" ? "Nephandi" : "Marauder";
      spec = C.randomSpec("mage", { affiliation: aff, technocratic: kind === "technocracy" });
      spec.name = (w?.name || G.randomName(E)).slice(0, 100);
      if (w?.concept) spec.concept = w.concept.slice(0, 200);
    }
    const agenda = (w?.agenda || pickFrom(`Agenda.${kind}`)).slice(0, 300);
    spec.notes = `${spec.notes ?? ""}<p>${esc(t("MTA20.ChantryGen.Journal.Agenda", { agenda }))}</p>`;
    people.push({ spec, role: "enemy", kind, agenda });
  }

  // Portraits (paid, only when ticked) are painted before the actors exist, as the Generator does.
  const { aiCan } = await import("../ai/caps.mjs");
  if (inp.portraits && aiCan("images")) {
    const { paintPortrait } = await import("../ai/portrait.mjs");
    for (const p of people) { try { p.portrait = (await paintPortrait(p.spec)).src; } catch (err) { console.warn(`mta20 | portrait for ${p.spec.name}`, err); } }
  }
  const { voiceOffer } = await import("../ai/voice-choice.mjs");
  const voice = !!inp.voice && !!voiceOffer();
  const actorFolder = await folderFor("Actor");
  for (const p of people) {
    await SA.fillRotes(p.spec);
    const actor = await SA.createActorFromSpec(p.spec, { render: false, voice });
    if (!actor) continue;
    await actor.update({ folder: actorFolder });
    p.actor = actor; made.actors.push(actor.id);
    if (p.portrait) { const { applyPortrait } = await import("../ai/portrait.mjs"); await applyPortrait(actor, p.portrait).catch(err => console.warn(err)); }
  }
  const members = people.filter(p => p.role === "member" && p.actor), enemies = people.filter(p => p.role === "enemy" && p.actor);

  // The Chantry: a normal Chantry item, its log made of Storyteller entries the Chantry rules accept.
  const featureBgs = Object.fromEntries(G.FEATURES.filter(f => f.bg && (inp.features?.[f.key] ?? 0) > 0).map(f => [f.bg, Number(inp.features[f.key])]));
  const described = G.FEATURES.filter(f => !f.bg && inp.features?.[f.key]).map(f => f.key);
  let plan = null, item = null;
  const paras = (words?.paragraphs ?? []).map(p => String(p).trim()).filter(Boolean);
  if (chantryBase) {
    plan = G.planChantry({ contributions: members.map(p => ({ actor: p.actor.id, actorName: p.actor.name, points: p.dots })), tier: base, features: featureBgs });
    const by = game.user.name;
    const note = e => e.kind !== "award" ? "" : e.note === "members" ? t("MTA20.ChantryGen.Note.members") : e.note === "grant" ? t("MTA20.ChantryGen.Note.grant") : t("MTA20.ChantryGen.Note.story", { name: e.what });
    const log = plan.log.map(e => ({ ...e, by, user: game.user.id, note: note(e), what: e.kind === "raise" ? e.what : "" }));
    const desc = paras.length ? paras.map(p => `<p>${esc(p)}</p>`).join("")
      : `<p>${esc(t(`MTA20.ChantryGen.Table.Place.${base}`))} ${described.map(k => esc(t(`MTA20.ChantryGen.Table.Feature.${k}`))).join(" ")}</p>`;
    item = await Item.implementation.create({ name, type: "chantry", folder: await folderFor("Item"),
      system: { members: members.map(p => p.actor.id), leader: members[0]?.actor.id ?? "", form, location, description: desc, log } });
    made.items.push(item.id);
    if (inp.paint && aiCan("images")) { const { makeChantry } = await import("./chantry.mjs"); await makeChantry(item, { write: false, paint: true }); }
  }

  // The Storyteller's notes: overview, hooks, opposition (Storyteller only).
  const link = a => `@UUID[Actor.${a.id}]{${a.name}}`;
  const T = plan?.totals;
  const overview = [
    `<p><em>${esc(t("MTA20.ChantryGen.Journal.StOnly"))}</em></p>`,
    `<p>${esc(t("MTA20.ChantryGen.Journal.Place", { form: form.charAt(0).toUpperCase() + form.slice(1), location }))}</p>`,
    item ? `<p>@UUID[Item.${item.id}]{${esc(name)}} · ${esc(t("MTA20.ChantryGen.Journal.Size", { tier: tierLabel(T.tier.key), built: T.built }))}</p>
      <p>${esc(t("MTA20.ChantryGen.Journal.Pool", { members: plan.members, grant: plan.grant, story: plan.storyGrant }))}</p>
      <p><em>${esc(t("MTA20.ChantryGen.Journal.Discretion"))}</em></p>
      ${Object.keys(T.backgrounds).length ? `<p>${esc(t("MTA20.ChantryGen.Journal.Backgrounds", { list: Object.entries(T.backgrounds).map(([k, v]) => `${k} ${v}`).join(", ") }))}</p>` : ""}` : "",
    construct ? `<h3>${esc(t("MTA20.ChantryGen.Journal.Construct"))}</h3><p>${esc(t("MTA20.ChantryGen.Journal.ConstructLine", { form, location }))}</p>` : "",
    described.length ? `<p>${esc(t("MTA20.ChantryGen.Journal.Described", { list: described.map(k => t(`MTA20.ChantryGen.Feature.${k}`)).join(", ") }))}</p>` : "",
    paras.map(p => `<p>${esc(p)}</p>`).join(""),
    `<h3>${esc(t("MTA20.ChantryGen.Journal.Members"))}</h3><ul>${members.map(p => `<li>${link(p.actor)}: ${esc([p.spec.affiliation, p.spec.concept].filter(Boolean).join(", "))}</li>`).join("")}</ul>`
  ].join("");
  const hooks = (words?.hooks?.length ? words.hooks : shuffled(table("Hook")).slice(0, 3)).map(h => `<li>${esc(h)}</li>`).join("");
  const opposition = enemies.map(p => `<h3>${link(p.actor)}</h3><p>${esc(t(`MTA20.ChantryGen.Enemy.${p.kind}`))}${p.spec.affiliation ? ` (${esc(p.spec.affiliation)})` : ""}</p><p>${esc(t("MTA20.ChantryGen.Journal.Agenda", { agenda: p.agenda }))}</p>`).join("");
  const journal = await JournalEntry.implementation.create({ name, folder: await folderFor("JournalEntry"), pages: [
    { name: t("MTA20.ChantryGen.Journal.Overview"), type: "text", text: { content: overview } },
    { name: t("MTA20.ChantryGen.Journal.Hooks"), type: "text", text: { content: `<ul>${hooks}</ul>` } },
    ...(enemies.length ? [{ name: t("MTA20.ChantryGen.Journal.Opposition"), type: "text", text: { content: opposition } }] : [])
  ] });
  made.journal.push(journal.id);

  // The map: the Scene Builder, its description filled in (it shows its own costs; by hand at the Basic tier).
  if (inp.map && (chantryBase || construct)) {
    const { SceneBuilder } = await import("./scene-builder.mjs");
    const sb = new SceneBuilder();
    sb.description = `${name}: ${form}, ${location}. ${item ? tierLabel(T.tier.key) : ""}. ${described.map(k => t(`MTA20.ChantryGen.Table.Feature.${k}`)).join(" ")}`.slice(0, 1000);
    sb.render(true);
  }
  return { name, members: members.length, enemies: enemies.length, chantryId: item?.id ?? null, journalId: journal.id, actorIds: made.actors, folderIds: Object.values(folders), plan,
    line: plan ? t("MTA20.ChantryGen.PoolLine", { members: plan.members, grant: plan.grant, story: plan.storyGrant, built: T.built, bgs: Object.values(T.backgrounds).reduce((a, b) => a + b, 0), free: T.free }) : "",
    folderText: t("MTA20.ChantryGen.Result.Folder", { name: esc(name) }) };
}

const shuffled = list => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

/** The AI's words for the cabal (names, the place, hooks, agendas); the numbers never come from it. */
async function aiWords(inp, { memberFactions, enemyKinds, sorcererAt, techno, era: E, pool }) {
  const { generateStructured } = await import("../ai/providers.mjs");
  const { withHouseStyle } = await import("../advanced.mjs");
  const lines = memberFactions.map((f, k) => `Member ${k + 1}: ${k === sorcererAt ? "a hedge sorcerer (no affiliation)" : f ? `affiliation ${f}` : `affiliation one of: ${pool.join(", ")}`}.`);
  const foes = enemyKinds.map((k, i) => `Opponent ${i + 1}: ${t(`MTA20.ChantryGen.Enemy.${k}`)}.`);
  const r = await generateStructured({ system: withHouseStyle([AI_TASK], "narration"), name: "chantry_generator", schema: AI_SCHEMA, maxTokens: 2200, light: true, feature: "Chantry generator",
    context: `Era: ${E}.`, prompt: [`Concept: ${inp.concept}`, techno ? "They are Technocrats: their base is an assigned Construct, not a Chantry." : `Base: ${inp.base === "none" ? "none yet" : tierLabel(inp.base)}.`,
      inp.name ? `The Chantry is called ${inp.name}.` : "", ...lines, ...foes].filter(Boolean).join("\n") });
  return r.data ?? null;
}
