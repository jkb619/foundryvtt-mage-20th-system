/**
 * "Build NPCs and map": turns an AI-written journal entry (flags.mta20.aiJournal) into play material.
 *  - NPCs: each ticked person becomes a full actor (Character Generator rules, or a Creature), with an AI portrait
 *    and token when xAI is set up, in an Actors folder named after the entry.
 *  - Places: each place in the entry can go to the Scene Builder; the built scene is linked to that place and the
 *    NPCs found there get tokens (hidden) in the zones they belong in. Older entries can have their places found by the AI.
 *  - Links: NPC and place names in the entry's text become links to the actors and scenes, and a "Cast" page lists them.
 * Build everything: one click makes the ticked NPCs (with portraits), the ticked items, a map for every place that has
 * none (the Scene Builder with no window), stages the NPCs' tokens hidden on their maps, and links it all, after one
 * confirmation with a rough cost.
 * Staging: in the zone matching the NPC's "where"; on maps without zones, in the named area the map reading found
 * (scene flag builder.areas); otherwise in a cluster at the middle.
 * Storyteller only.
 */
import { aiReady, AiError, generateStructured, aiConfig } from "../ai/providers.mjs";
import { voiceOffer } from "../ai/voice-choice.mjs";
import { aiCharacter } from "./generator.mjs";
import { createActorFromSpec } from "../rules/spec-actor.mjs";
import { portraitsReady, paintPortrait, applyPortrait } from "../ai/portrait.mjs";
import { SceneBuilder } from "./scene-builder.mjs";
import { zonesOf, zoneSpot } from "../zones/zones.mjs";
import { AiProgress } from "./progress.mjs";
import { aiItem, itemFolder, ITEM_KINDS } from "./item-generator.mjs";
import { imagesReady, canUpload } from "../ai/images.mjs";
import { musicReady, sfxReady } from "../ai/audio-gen.mjs";
import { t } from "../i18n.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
export const NPC_TYPES = {
  get sleeper() { return t("MTA20.JournalBuild.NpcType.sleeper"); }, get mage() { return t("MTA20.JournalBuild.NpcType.mage"); },
  get technocrat() { return t("MTA20.JournalBuild.NpcType.technocrat"); }, get sorcerer() { return t("MTA20.JournalBuild.NpcType.sorcerer"); },
  get spirit() { return t("MTA20.JournalBuild.NpcType.spirit"); }, get creature() { return t("MTA20.JournalBuild.NpcType.creature"); }
};

/** Words of three letters or more, for loose name matching. */
const words = s => String(s ?? "").toLowerCase().match(/[a-z]{3,}/g) ?? [];
const overlap = (a, b) => { const w = new Set(words(a)); return words(b).filter(x => w.has(x)).length; };

/** The entry's places, upgrading older entries (one mapPlace and sceneUuid) to the list form. */
export function placesOf(flag) {
  if (Array.isArray(flag?.places)) return flag.places;
  return flag?.mapPlace || flag?.sceneUuid ? [{ name: flag.title || t("MTA20.JournalBuild.DefaultPlaceName"), description: flag.mapPlace ?? "", sceneUuid: flag.sceneUuid ?? null }] : [];
}

/** The zone an NPC belongs in: the zone whose name shares the most words with their "where", else null. */
function zoneFor(zones, where) {
  let best = null, score = 0;
  for (const z of zones) { const s = overlap(where, z.name); if (s > score) { best = z; score = s; } }
  return best;
}

/** Whether an NPC belongs at a place: their place names it; NPCs with no place go to the first place. */
function belongs(n, place, places) {
  if (n.place) return n.place.toLowerCase() === place.name.toLowerCase() || (overlap(n.place, place.name) > 0 && !places.some(p => p !== place && p.name.toLowerCase() === n.place.toLowerCase()));
  return places[0] === place;
}

/**
 * Place the NPC tokens for one place on its scene, hidden, each in their zone (round the other zones when no name
 * matches; in a cluster at the middle when the scene has no zones). Actors already on the scene are skipped.
 */
export async function placeNpcTokens(journal, scene, place = null) {
  const flag = journal.getFlag("mta20", "aiJournal");
  const places = placesOf(flag);
  const zones = zonesOf(scene);
  const areas = zones.length ? [] : (scene.getFlag("mta20", "builder")?.areas ?? []).filter(a => a.points?.length);
  const inArea = new Map();
  let placed = 0, next = 0;
  for (const n of flag?.npcs ?? []) {
    if (place && !belongs(n, place, places)) continue;
    const actor = n.uuid ? await fromUuid(n.uuid) : null;
    if (!actor || scene.tokens.some(tk => tk.actorId === actor.id)) continue;
    const td = await actor.getTokenDocument({ hidden: true, x: 0, y: 0 }, { parent: scene });
    let spot = null;
    if (zones.length) spot = zoneSpot(zoneFor(zones, n.where) ?? zones[next++ % zones.length], td);
    else if (areas.length) {
      // The named area that matches "where" best (else the next area in turn); spread across its points.
      const a = zoneFor(areas, n.where) ?? areas[next++ % areas.length];
      const k = inArea.get(a.name) ?? 0; inArea.set(a.name, k + 1);
      const pt = a.points[k % a.points.length], s = scene.grid.size;
      spot = { x: Math.round(pt.x - td.width * s / 2), y: Math.round(pt.y - td.height * s / 2) };
    }
    if (!spot) {
      const d = scene.getDimensions(), s = scene.grid.size;
      spot = { x: Math.round(d.sceneX + d.sceneWidth / 2 + (placed % 5 - 2) * s), y: Math.round(d.sceneY + d.sceneHeight / 2 + Math.floor(placed / 5) * s) };
    }
    td.updateSource(spot);
    await scene.createEmbeddedDocuments("Token", [td.toObject()]);
    placed++;
  }
  return placed;
}

const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const LINK = /@UUID\[[^\]]*\]\{[^}]*\}/g;

/**
 * Turn names in HTML into Foundry content links (@UUID[...]{name}): the first mention in each paragraph or list item,
 * never inside headings, links or existing content links. Longer names first, so "Brother Ashe" wins over "Ashe".
 */
export function linkNames(html, links) {
  const sorted = [...links].filter(l => l.name && l.uuid).sort((a, b) => b.name.length - a.name.length);
  if (!sorted.length) return html;
  const root = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html").body.firstElementChild;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    if (node.parentElement.closest("a, h1, h2, h3, h4, h5, h6, code")) continue;
    let text = node.nodeValue;
    for (const l of sorted) {
      if (text.includes(`@UUID[${l.uuid}]`)) continue;   // already linked in this paragraph
      const re = new RegExp(`(?<![\\w{])${reEsc(l.name)}(?![\\w}])`);
      // Only outside existing content links.
      const parts = [];
      let last = 0, done = false;
      for (const m of text.matchAll(LINK)) { parts.push([text.slice(last, m.index), false], [m[0], true]); last = m.index + m[0].length; }
      parts.push([text.slice(last), false]);
      text = parts.map(([part, isLink]) => {
        if (isLink || done || !re.test(part)) return part;
        done = true;
        return part.replace(re, `@UUID[${l.uuid}]{${l.name}}`);
      }).join("");
    }
    node.nodeValue = text;
  }
  return root.innerHTML;
}

/**
 * Check the entry's saved NPC and scene links still lead somewhere: an NPC whose actor was deleted and remade is found
 * again by name; a deleted scene is forgotten. Saves the fixes on the entry.
 */
export async function resolveLinks(journal) {
  const flag = journal.getFlag("mta20", "aiJournal");
  if (!flag) return;
  let changed = false;
  const npcs = [];
  for (const n of flag.npcs ?? []) {
    let uuid = n.uuid;
    if (uuid && !(await fromUuid(uuid).catch(() => null))) {
      uuid = game.actors.find(a => a.name === n.name)?.uuid ?? null;
      changed = true;
    }
    npcs.push({ ...n, uuid });
  }
  const items = [];
  for (const it of flag.items ?? []) {
    let uuid = it.uuid;
    if (uuid && !(await fromUuid(uuid).catch(() => null))) { uuid = game.items.find(i => i.name === it.name)?.uuid ?? null; changed = true; }
    items.push({ ...it, uuid });
  }
  const places = [];
  for (const p of placesOf(flag)) {
    let sceneUuid = p.sceneUuid;
    if (sceneUuid && !(await fromUuid(sceneUuid).catch(() => null))) { sceneUuid = null; changed = true; }
    places.push({ ...p, sceneUuid });
  }
  if (changed || !Array.isArray(flag.places)) await journal.setFlag("mta20", "aiJournal", { ...flag, npcs, places, items });
}

/** Link every made NPC and built place in the entry's text pages (not the Cast page). Returns the pages changed. */
export async function linkJournal(journal) {
  await resolveLinks(journal);
  const flag = journal.getFlag("mta20", "aiJournal");
  const links = [
    ...(flag?.npcs ?? []).filter(n => n.uuid).map(n => ({ name: n.name, uuid: n.uuid })),
    ...placesOf(flag).filter(p => p.sceneUuid).map(p => ({ name: p.name, uuid: p.sceneUuid })),
    ...(flag?.items ?? []).filter(i => i.uuid).map(i => ({ name: i.name, uuid: i.uuid }))
  ];
  if (!links.length) return 0;
  const updates = [];
  const byName = new Map(links.map(l => [l.name, l.uuid]));
  for (const page of journal.pages) {
    if (page.type !== "text" || page.getFlag("mta20", "cast")) continue;
    const before = page.text.content ?? "";
    const fixed = before.replace(/@UUID\[([^\]]+)\]\{([^}]+)\}/g, (m, uuid, name) => byName.has(name) && byName.get(name) !== uuid ? `@UUID[${byName.get(name)}]{${name}}` : m);
    const after = linkNames(fixed, links);
    if (after !== before) updates.push({ _id: page.id, "text.content": after });
  }
  if (updates.length) await journal.updateEmbeddedDocuments("JournalEntryPage", updates);
  return updates.length;
}

/** Write (or rewrite) the entry's "Cast" page: links to every place's scene and every NPC made. */
export async function writeCastPage(journal) {
  await resolveLinks(journal);
  const flag = journal.getFlag("mta20", "aiJournal");
  const made = (flag?.npcs ?? []).filter(n => n.uuid);
  const maps = placesOf(flag).filter(p => p.sceneUuid);
  const things = (flag?.items ?? []).filter(i => i.uuid);
  if (!made.length && !maps.length && !things.length) return;
  const content = (maps.length ? `<h2>${t("MTA20.JournalBuild.Cast.Maps")}</h2><ul>${maps.map(p => `<li>@UUID[${p.sceneUuid}]{${esc(p.name)}}</li>`).join("")}</ul>` : "")
    + (made.length ? `<h2>${t("MTA20.JournalBuild.Cast.Npcs")}</h2><ul>${made.map(n => `<li>@UUID[${n.uuid}]{${esc(n.name)}}: ${esc(n.role)}${n.place || n.where ? ` <em>(${esc([n.place, n.where].filter(Boolean).join(", "))})</em>` : ""}</li>`).join("")}</ul>` : "")
    + (things.length ? `<h2>${t("MTA20.JournalBuild.Cast.Items")}</h2><ul>${things.map(i => `<li>@UUID[${i.uuid}]{${esc(i.name)}}${i.owner ? ` <em>${t("MTA20.JournalBuild.Cast.HeldBy", { name: esc(i.owner) })}</em>` : ""}</li>`).join("")}</ul>` : "");
  const page = journal.pages.find(p => p.getFlag("mta20", "cast"));
  if (page) await page.update({ "text.content": content });
  else await journal.createEmbeddedDocuments("JournalEntryPage", [{ name: t("MTA20.JournalBuild.Cast.PageName"), type: "text", text: { content }, flags: { mta20: { cast: true } } }]);
}

/** Links and the Cast page, after anything was made. */
async function refreshLinks(journal) {
  await writeCastPage(journal);
  await linkJournal(journal);
}

const PLACES_SCHEMA = {
  type: "object", additionalProperties: false, required: ["places", "npcs"],
  properties: {
    places: { type: "array", items: { type: "object", additionalProperties: false, required: ["name", "description"], properties: { name: { type: "string" }, description: { type: "string" } } } },
    npcs: { type: "array", items: { type: "object", additionalProperties: false, required: ["name", "place", "where"], properties: { name: { type: "string" }, place: { type: "string" }, where: { type: "string" } } } },
    items: { type: "array", items: { type: "object", additionalProperties: false, required: ["name", "brief", "owner"], properties: { name: { type: "string" }, brief: { type: "string" }, owner: { type: "string" } } } }
  }
};
const PLACES_TASK = `# Task: find the places in a Storyteller document
List every distinct location the players could visit in the document below (each scene's setting, a lair, a safehouse...), up to six. For each give a short name exactly as the document calls it, and a description for a top-down battle map in two or three sentences (its kind, size, layout, main areas, era and mood), in original words. Then, for each NPC named in the list given, say which of those places they are usually found in (its name, or "") and which part of it (or "").
Last, list the notable objects in the document the players might find, take, use or fight over (a relic, a Wonder or Device, an unusual weapon, a key document), up to five, each with its name as the document gives it, a brief of one or two sentences on what it is and does, and owner (the NPC who holds it, or "").`;

export class JournalBuilder extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ["mta20", "mta-journal-build"],
    window: { title: "MTA20.JournalBuild.WindowTitle", icon: "fa-solid fa-hammer", resizable: true },
    position: { width: 680, height: 720 },
    actions: { npcs: JournalBuilder.#onNpcs, map: JournalBuilder.#onMap, tokens: JournalBuilder.#onTokens, addPlace: JournalBuilder.#onAddPlace,
      findPlaces: JournalBuilder.#onFindPlaces, makeItems: JournalBuilder.#onItems, link: JournalBuilder.#onLink, cancel: JournalBuilder.#onCancel, open: JournalBuilder.#onOpen,
      buildAll: JournalBuilder.#onBuildAll }
  };
  static PARTS = { body: { template: "systems/mta20/templates/apps/journal-build.hbs", scrollable: [""] } };

  /** @param {{journal: JournalEntry, buildAll?: boolean}} options  buildAll: start Build everything once open (it still asks to confirm the cost). */
  constructor(options = {}) {
    super(options);
    this.journal = options.journal;
    this.autoBuildAll = !!options.buildAll;
    const flag = this.journal.getFlag("mta20", "aiJournal") ?? {};
    this.rows = (flag.npcs ?? []).map(n => ({ place: "", ...n, pick: !n.uuid }));
    this.places = placesOf(flag).map(p => ({ ...p }));
    this.items = (flag.items ?? []).map(i => ({ type: "auto", ...i, pick: !i.uuid }));
    this.portrait = true; this.tokens = true; this.itemPictures = true; this.soundscapes = false; this.voices = false;
  }

  get title() { return t("MTA20.JournalBuild.TitleFrom", { name: this.journal.name }); }

  busy = false; error = ""; note = "";
  #resolved = false;
  progress = new AiProgress(this);

  async _prepareContext() {
    if (!this.#resolved) {
      this.#resolved = true;
      await resolveLinks(this.journal);
      const flag = this.journal.getFlag("mta20", "aiJournal") ?? {};
      this.rows = (flag.npcs ?? []).map(n => ({ place: "", ...n, pick: !n.uuid }));
      this.places = placesOf(flag).map(p => ({ ...p }));
      this.items = (flag.items ?? []).map(i => ({ type: "auto", ...i, pick: !i.uuid }));
    }
    const places = [];
    for (const [i, p] of this.places.entries()) {
      const scene = p.sceneUuid ? await fromUuid(p.sceneUuid) : null;
      places.push({ ...p, i, scene: scene ? { uuid: scene.uuid, name: scene.name } : null, npcs: this.rows.filter(n => n.uuid && belongs(n, p, this.places)).length });
    }
    return {
      rows: this.rows.map((r, i) => ({ ...r, i, done: !!r.uuid, at: [r.place, r.where].filter(Boolean).join(", ") })), types: NPC_TYPES,
      places, portrait: this.portrait, tokens: this.tokens, canPaint: portraitsReady(), voices: this.voices, voiceOffer: voiceOffer(), aiReady: aiReady(), canMap: aiReady() && imagesReady(),
      items: this.items.map((r, i) => ({ ...r, i, done: !!r.uuid })), itemKinds: ITEM_KINDS, itemPictures: this.itemPictures, canPaintItems: imagesReady() && canUpload(), itemsLeft: this.items.some(r => !r.uuid),
      busy: this.busy, step: this.progress.step, error: this.error, note: this.note, soundscapes: this.soundscapes, canScape: (musicReady() || sfxReady()) && canUpload(),
      anyMade: this.rows.some(r => r.uuid) || this.places.some(p => p.sceneUuid) || this.items.some(i => i.uuid), anyLeft: this.rows.some(r => !r.uuid)
    };
  }

  _onFirstRender(context, options) {
    super._onFirstRender?.(context, options);
    if (this.autoBuildAll && aiReady()) { this.autoBuildAll = false; JournalBuilder.#onBuildAll.call(this); }
  }

  _onRender() {
    const el = this.element;
    el.querySelectorAll("[data-row]").forEach(row => {
      const r = this.rows[Number(row.dataset.row)];
      row.querySelector("[data-pick]")?.addEventListener("change", ev => { r.pick = ev.target.checked; });
      row.querySelector("[data-type]")?.addEventListener("change", ev => { r.type = ev.target.value; });
    });
    el.querySelectorAll("[data-place]").forEach(box => {
      const p = this.places[Number(box.dataset.place)];
      box.querySelector("[data-pname]")?.addEventListener("change", ev => { p.name = ev.target.value.trim(); this.#save(); });
      box.querySelector("[data-pdesc]")?.addEventListener("change", ev => { p.description = ev.target.value; this.#save(); });
    });
    el.querySelectorAll("[data-item]").forEach(row => {
      const r = this.items[Number(row.dataset.item)];
      row.querySelector("[data-pick]")?.addEventListener("change", ev => { r.pick = ev.target.checked; });
      row.querySelector("[data-type]")?.addEventListener("change", ev => { r.type = ev.target.value; });
    });
    el.querySelector("[data-field=itemPictures]")?.addEventListener("change", ev => { this.itemPictures = ev.target.checked; });
    el.querySelector("[data-field=portrait]")?.addEventListener("change", ev => { this.portrait = ev.target.checked; });
    el.querySelector("[data-field=voices]")?.addEventListener("change", ev => { this.voices = ev.target.checked; });
    el.querySelector("[data-field=tokens]")?.addEventListener("change", ev => { this.tokens = ev.target.checked; });
    el.querySelector("[data-field=soundscapes]")?.addEventListener("change", ev => { this.soundscapes = ev.target.checked; });
  }

  /** Save the rows and places back onto the entry. */
  async #save() {
    const flag = this.journal.getFlag("mta20", "aiJournal") ?? {};
    await this.journal.setFlag("mta20", "aiJournal", { ...flag, places: this.places, npcs: this.rows.map(({ pick, ...n }) => n), items: this.items.map(({ pick, ...i }) => i) });
  }

  static #onCancel() { this.progress.cancel(); }

  /** What Build everything would make, and a rough price (pictures ~$0.07, AI requests ~$0.01 each). */
  #plan() {
    const npcs = this.rows.filter(r => r.pick && !r.uuid), items = this.items.filter(r => r.pick && !r.uuid);
    const maps = this.places.filter(p => !p.sceneUuid && p.description?.trim());
    const paint = imagesReady() && canUpload();
    const pics = (this.portrait && portraitsReady() ? npcs.length : 0) + (this.itemPictures && paint ? items.length : 0) + (paint ? maps.length * 2 : 0);
    const asks = npcs.length * 3 + items.length + maps.length * 2;
    // A soundscape per new map: roughly music $0.40, effects $0.10 (generated once).
    const scapes = this.soundscapes && (musicReady() || sfxReady()) ? maps.length : 0;
    return { npcs, items, maps, pics, asks, scapes, cost: pics * 0.07 + asks * 0.01 + scapes * ((musicReady() ? 0.4 : 0) + (sfxReady() ? 0.1 : 0)), paint };
  }

  /** Make everything still missing, in order: NPCs, items, maps (which stage the NPCs), links. */
  static async #onBuildAll() { return this.buildAll(); }

  /**
   * Make everything still missing, in order: NPCs, items, maps (which stage the NPCs), links.
   * @param {{confirm?: boolean}} o  confirm: ask with the cost first (the window's button); the co-GM passes false.
   * @returns {Promise<{maps: string[], failed: string[], npcs: number, items: number}|null>}
   */
  async buildAll({ confirm = true } = {}) {
    if (!aiReady()) { this.error = t("MTA20.JournalBuild.Error.NoAi"); this.render(); return null; }
    const pl = this.#plan();
    if (!pl.npcs.length && !pl.items.length && !pl.maps.length) { this.note = t("MTA20.JournalBuild.Note.AllMade"); this.render(); return { maps: [], failed: [], npcs: 0, items: 0 }; }
    if (pl.maps.length && !pl.paint) { this.error = t("MTA20.JournalBuild.Error.MapsNeedPictures"); this.render(); return null; }
    const { DialogV2 } = foundry.applications.api;
    const list = (key, a, f) => a.length ? `<li><b>${t(key, { n: a.length })}</b> ${a.map(f).map(esc).join(", ")}</li>` : "";
    const ok = !confirm || await DialogV2.confirm({ window: { title: "MTA20.JournalBuild.Confirm.Title", icon: "fa-solid fa-wand-magic-sparkles" }, classes: ["mta20", "mta-dialog"],
      content: `<p>${t("MTA20.JournalBuild.Confirm.Intro")}</p><ul>${list("MTA20.JournalBuild.Confirm.Npcs", pl.npcs, r => r.name)}${list("MTA20.JournalBuild.Confirm.Items", pl.items, r => r.name)}${list("MTA20.JournalBuild.Confirm.Maps", pl.maps, p => p.name)}</ul>
        <p>${t(pl.scapes ? "MTA20.JournalBuild.Confirm.StagingSoundscapes" : "MTA20.JournalBuild.Confirm.Staging")}</p>
        <p class="mta-hint">${t(pl.pics === 1 ? "MTA20.JournalBuild.Confirm.CostOne" : "MTA20.JournalBuild.Confirm.CostOther", { pics: pl.pics, asks: pl.asks, cost: pl.cost.toFixed(2) })}</p>`,
      yes: { label: "MTA20.JournalBuild.Confirm.Title", icon: "fa-solid fa-wand-magic-sparkles" }, no: { label: "MTA20.Common.Cancel" } });
    if (!ok) return null;
    if (pl.npcs.length) await JournalBuilder.#onNpcs.call(this);
    if (this.progress.signal?.aborted) return null;
    if (pl.items.length) await JournalBuilder.#onItems.call(this);
    if (this.progress.signal?.aborted) return null;
    const built = [], failed = [];
    if (pl.maps.length) {
      this.busy = true; this.error = ""; this.note = "";
      const P = this.progress;
      P.start(t("MTA20.JournalBuild.Progress.StartingMaps"));
      await this.render();
      for (const [i, p] of pl.maps.entries()) {
        if (P.signal?.aborted) break;
        const tag = t("MTA20.JournalBuild.Progress.MapTag", { name: p.name, i: i + 1, n: pl.maps.length });
        try {
          const scene = await new SceneBuilder({ sceneName: p.name }).autoBuild({ description: p.description, signal: P.signal, onStep: step => P.set(t("MTA20.JournalBuild.Progress.TagStep", { tag, step })) });
          p.sceneUuid = scene.uuid;
          await this.#save();
          if (this.tokens) await placeNpcTokens(this.journal, scene, p);
          if (this.soundscapes && (musicReady() || sfxReady())) {
            try { const { buildSoundscape } = await import("./soundscape.mjs"); await buildSoundscape(scene, { confirm: false, source: "generated", onStep: step => P.set(t("MTA20.JournalBuild.Progress.TagStep", { tag, step })) }); }
            catch (err) { console.warn("mta20 | soundscape", err); failed.push(t("MTA20.JournalBuild.Failed.Soundscape", { name: p.name, error: err.message })); }
          }
          built.push(p.name);
          this.render();
        } catch (err) {
          if (err?.kind === "cancelled" || P.signal?.aborted) break;
          console.error("mta20 | build everything map", err);
          failed.push(t("MTA20.JournalBuild.Failed.Thing", { name: p.name, error: err.message }));
        }
      }
      P.stop(); this.busy = false;
      await refreshLinks(this.journal);
    }
    const made = { npcs: this.rows.filter(r => r.uuid).length, items: this.items.filter(r => r.uuid).length };
    this.note = t(built.length === 0 ? "MTA20.JournalBuild.Note.BuiltZero" : built.length === 1 ? "MTA20.JournalBuild.Note.BuiltOne" : "MTA20.JournalBuild.Note.BuiltOther",
      { n: built.length, list: built.join(", "), npcs: made.npcs, items: made.items });
    if (failed.length) this.error = `${this.error ? this.error + " " : ""}${t("MTA20.JournalBuild.Error.MapsNotBuilt", { list: failed.join("; ") })}`;
    ui.notifications.info(t("MTA20.JournalBuild.Notify.BuildAllDone", { name: this.journal.name }));
    this.render();
    return { maps: built, failed, ...made };
  }
  static async #onOpen(event, target) {
    const doc = await fromUuid(target.dataset.uuid);
    if (doc instanceof Scene) doc.view(); else doc?.sheet?.render(true);
  }

  static async #onNpcs() {
    const todo = this.rows.filter(r => r.pick && !r.uuid);
    if (!todo.length) { this.error = t("MTA20.JournalBuild.Error.TickNpc"); return this.render(); }
    if (!aiReady()) { this.error = t("MTA20.JournalBuild.Error.NoAi"); return this.render(); }
    const flag = this.journal.getFlag("mta20", "aiJournal") ?? {};
    this.busy = true; this.error = ""; this.note = "";
    const P = this.progress;
    P.start(t("MTA20.JournalBuild.Progress.Starting"));
    await this.render();
    const failed = [];
    let made = 0;
    try {
      const folder = game.folders.find(f => f.type === "Actor" && f.name === this.journal.name)
        ?? await Folder.implementation.create({ name: this.journal.name, type: "Actor", color: "#3a1d5e" });
      for (const [i, r] of todo.entries()) {
        const tag = t("MTA20.JournalBuild.Progress.Tag", { name: r.name, i: i + 1, n: todo.length });
        try {
          const at = [r.place, r.where].filter(Boolean).join(", ");
          const description = `Their name is ${r.name}. ${r.brief}\nRole: ${r.role}.${at ? ` Usually found: ${at}.` : ""}\nThey appear in "${flag.title || this.journal.name}": ${flag.summary ?? ""}`;
          // A sorcerer only with M20 Sorcerer in the library; without it they're built as a Sleeper.
          const type = r.type === "sorcerer" && !(await (await import("../rules/books.mjs")).hasSorcerer()) ? "sleeper" : r.type;
          const { spec } = await aiCharacter({ type, description, signal: P.signal, onStep: step => P.set(t("MTA20.JournalBuild.Progress.TagStep", { tag, step })) });
          spec.name = r.name;
          const actor = await createActorFromSpec(spec, { render: false, voice: !!this.voices && !!voiceOffer() });
          if (!actor) throw new Error(t("MTA20.JournalBuild.Error.ActorNotCreated"));
          await actor.update({ folder: folder.id });
          if (this.portrait && portraitsReady()) {
            P.set(t("MTA20.JournalBuild.Progress.TagStep", { tag, step: t("MTA20.JournalBuild.Progress.Portrait") }));
            try { const { src } = await paintPortrait(spec, { signal: P.signal }); await applyPortrait(actor, src); }
            catch (err) { if (err?.kind === "cancelled") throw err; console.error("mta20 | npc portrait", err); failed.push(t("MTA20.JournalBuild.Failed.Portrait", { name: r.name, error: err.message })); }
          }
          r.uuid = actor.uuid; r.pick = false; made++;
          await this.#save();
          this.render();
        } catch (err) {
          if (err?.kind === "cancelled" || P.signal?.aborted) throw err;
          console.error("mta20 | journal npc", err);
          failed.push(t("MTA20.JournalBuild.Failed.Thing", { name: r.name, error: err.message }));
        }
      }
    } catch (err) {
      this.error = err instanceof AiError ? err.message : t("MTA20.JournalBuild.Error.Stopped", { error: err.message });
    }
    P.stop(); this.busy = false;
    if (made) {
      await refreshLinks(this.journal);
      if (this.tokens) {
        let n = 0;
        for (const p of this.places) { const scene = p.sceneUuid ? await fromUuid(p.sceneUuid) : null; if (scene) n += await placeNpcTokens(this.journal, scene, p); }
        if (n) this.note = t(n > 1 ? "MTA20.JournalBuild.Note.PlacedOnMapsOther" : "MTA20.JournalBuild.Note.PlacedOnMapsOne", { n });
      }
    }
    if (failed.length) this.error = `${this.error ? this.error + " " : ""}${t("MTA20.JournalBuild.Error.NotMade", { list: failed.join("; ") })}`;
    if (made) ui.notifications.info(t(made > 1 ? "MTA20.JournalBuild.Notify.NpcsMadeOther" : "MTA20.JournalBuild.Notify.NpcsMadeOne", { n: made, name: this.journal.name }));
    this.render();
  }

  /** Make the ticked items with the AI Item Creator; an item whose owner has been made is also given to them. */
  static async #onItems() {
    const todo = this.items.filter(r => r.pick && !r.uuid);
    if (!todo.length) { this.error = t("MTA20.JournalBuild.Error.TickItem"); return this.render(); }
    if (!aiReady()) { this.error = t("MTA20.JournalBuild.Error.NoAi"); return this.render(); }
    const flag = this.journal.getFlag("mta20", "aiJournal") ?? {};
    this.busy = true; this.error = ""; this.note = "";
    const P = this.progress;
    P.start(t("MTA20.JournalBuild.Progress.Starting"));
    await this.render();
    const failed = [];
    let made = 0, given = 0;
    try {
      const folder = await itemFolder(this.journal.name);
      for (const [i, r] of todo.entries()) {
        const tag = t("MTA20.JournalBuild.Progress.Tag", { name: r.name, i: i + 1, n: todo.length });
        try {
          const { data } = await aiItem({ description: `Its name is ${r.name}. ${r.brief}${r.owner ? ` Held by ${r.owner}.` : ""}`, type: r.type || "auto",
            context: `The item appears in the Storyteller's story "${flag.title || this.journal.name}": ${flag.summary ?? ""}`, picture: this.itemPictures,
            signal: P.signal, onStep: step => P.set(t("MTA20.JournalBuild.Progress.TagStep", { tag, step })) });
          data.name = r.name;
          data.folder = folder?.id ?? null;
          const item = await Item.implementation.create(data);
          r.uuid = item.uuid; r.pick = false; made++;
          const owner = this.rows.find(n => n.uuid && n.name.toLowerCase() === String(r.owner).toLowerCase());
          const actor = owner ? await fromUuid(owner.uuid) : null;
          if (actor) { const d = item.toObject(); delete d._id; delete d.folder; await actor.createEmbeddedDocuments("Item", [d]); given++; }
          await this.#save();
          this.render();
        } catch (err) {
          if (err?.kind === "cancelled" || P.signal?.aborted) throw err;
          console.error("mta20 | journal item", err);
          failed.push(t("MTA20.JournalBuild.Failed.Thing", { name: r.name, error: err.message }));
        }
      }
    } catch (err) {
      this.error = err instanceof AiError ? err.message : t("MTA20.JournalBuild.Error.Stopped", { error: err.message });
    }
    P.stop(); this.busy = false;
    if (made) {
      await refreshLinks(this.journal);
      const key = !given ? (made > 1 ? "ItemsMadeOther" : "ItemsMadeOne") : given > 1 ? "ItemsMadeOtherGivenOther" : made > 1 ? "ItemsMadeOtherGivenOne" : "ItemsMadeOneGivenOne";
      this.note = t(`MTA20.JournalBuild.Note.${key}`, { n: made, folder: this.journal.name, given });
    }
    if (failed.length) this.error = `${this.error ? this.error + " " : ""}${t("MTA20.JournalBuild.Error.NotMade", { list: failed.join("; ") })}`;
    this.render();
  }

  static #onMap(event, target) {
    const p = this.places[Number(target.closest("[data-place]")?.dataset.place)];
    if (!p) return;
    const box = target.closest("[data-place]");
    p.name = box.querySelector("[data-pname]")?.value?.trim() || p.name;
    p.description = box.querySelector("[data-pdesc]")?.value?.trim() || p.description;
    if (!p.description) { this.error = p.name ? t("MTA20.JournalBuild.Error.DescribePlace", { name: p.name }) : t("MTA20.JournalBuild.Error.DescribeThePlace"); return this.render(); }
    const sb = new SceneBuilder({ sceneName: p.name, onBuilt: async scene => {
      p.sceneUuid = scene.uuid;
      await this.#save();
      await refreshLinks(this.journal);
      if (this.tokens) {
        const n = await placeNpcTokens(this.journal, scene, p);
        if (n) ui.notifications.info(t(n > 1 ? "MTA20.JournalBuild.Notify.PlacedOther" : "MTA20.JournalBuild.Notify.PlacedOne", { n, scene: scene.name }));
      }
      if (this.rendered) this.render();
    } });
    sb.description = p.description;
    sb.render(true);
  }

  static async #onTokens(event, target) {
    const p = this.places[Number(target.closest("[data-place]")?.dataset.place)];
    const scene = p?.sceneUuid ? await fromUuid(p.sceneUuid) : null;
    if (!scene) return;
    const n = await placeNpcTokens(this.journal, scene, p);
    this.note = n ? t(n > 1 ? "MTA20.JournalBuild.Note.PlacedOnSceneOther" : "MTA20.JournalBuild.Note.PlacedOnSceneOne", { n, scene: scene.name }) : t("MTA20.JournalBuild.Note.AllHaveTokens", { name: p.name });
    this.render();
  }

  static async #onAddPlace() {
    this.places.push({ name: t("MTA20.JournalBuild.NewPlace"), description: "", sceneUuid: null });
    await this.#save();
    this.render();
  }

  static async #onLink() {
    await writeCastPage(this.journal);
    const n = await linkJournal(this.journal);
    this.note = n ? t(n > 1 ? "MTA20.JournalBuild.Note.LinkedOther" : "MTA20.JournalBuild.Note.LinkedOne", { n }) : t("MTA20.JournalBuild.Note.NothingToLink");
    this.render();
  }

  /** Ask the AI for the places in the entry's text (for entries written before places were recorded). */
  static async #onFindPlaces() {
    if (!aiReady()) { this.error = t("MTA20.JournalBuild.Error.NoAi"); return this.render(); }
    const text = this.journal.pages.filter(p => p.type === "text" && !p.getFlag("mta20", "cast"))
      .map(p => `## ${p.name}\n${String(p.text.content ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()}`).join("\n\n").slice(0, 14000);
    this.busy = true; this.error = ""; this.note = "";
    const P = this.progress;
    P.start(t("MTA20.JournalBuild.Progress.Reading", { model: aiConfig().model }));
    await this.render();
    try {
      const res = await generateStructured({ light: true, system: [PLACES_TASK], prompt: `NPCs: ${this.rows.map(r => r.name).join("; ") || "(none)"}\n\nDocument "${this.journal.name}":\n${text}`,
        schema: PLACES_SCHEMA, name: "journal_places", maxTokens: 3000, signal: P.signal });
      const known = new Set(this.places.map(p => p.name.toLowerCase()));
      let added = 0;
      for (const p of res.data.places ?? []) if (p.name && !known.has(p.name.toLowerCase())) { this.places.push({ name: p.name, description: p.description ?? "", sceneUuid: null }); added++; }
      const knownItems = new Set(this.items.map(i => i.name.toLowerCase()));
      let addedItems = 0;
      for (const i of res.data.items ?? []) if (i.name && !knownItems.has(i.name.toLowerCase())) { this.items.push({ name: i.name, brief: i.brief ?? "", owner: i.owner ?? "", type: "auto", uuid: null, pick: true }); addedItems++; }
      for (const n of res.data.npcs ?? []) {
        const r = this.rows.find(x => x.name.toLowerCase() === String(n.name).toLowerCase());
        if (r && !r.place) { r.place = n.place ?? ""; r.where ||= n.where ?? ""; }
      }
      await this.#save();
      this.note = added || addedItems ? t(added === 1 ? (addedItems === 1 ? "MTA20.JournalBuild.Note.FoundOneOne" : "MTA20.JournalBuild.Note.FoundOneOther") : (addedItems === 1 ? "MTA20.JournalBuild.Note.FoundOtherOne" : "MTA20.JournalBuild.Note.FoundOtherOther"), { places: added, items: addedItems }) : t("MTA20.JournalBuild.Note.NothingFound");
    } catch (err) {
      console.error("mta20 | find places", err);
      this.error = err instanceof AiError ? err.message : t("MTA20.JournalBuild.Error.FindFailed", { error: err.message });
    }
    P.stop(); this.busy = false;
    this.render();
  }
}

/** Header button on AI-written journal entries (Storyteller only). */
export function registerJournalBuild() {
  Hooks.on("getHeaderControlsJournalEntrySheet", (app, controls) => {
    if (!game.user.isGM || !aiReady() || !app.document?.getFlag?.("mta20", "aiJournal")) return;
    controls.unshift({ icon: "fa-solid fa-hammer", label: t("MTA20.JournalBuild.Header.Label"), action: "mta20BuildFromEntry",
      onClick: () => new JournalBuilder({ journal: app.document }).render(true) });
  });
  // The ⋮ menu hides that entry, so AI-written entries also get a visible hammer on the title bar.
  Hooks.on("renderJournalEntrySheet", app => {
    const header = app.window?.header ?? app.element?.querySelector(".window-header");
    if (!header || header.querySelector(".mta-jbuild-head")) return;
    if (!game.user.isGM || !aiReady() || !app.document?.getFlag?.("mta20", "aiJournal")) return;
    const b = document.createElement("button");
    b.type = "button"; b.className = "header-control icon fa-solid fa-hammer mta-jbuild-head mta-ai mta-ai-icon";
    b.dataset.tooltip = t("MTA20.JournalBuild.Header.Tooltip"); b.setAttribute("aria-label", t("MTA20.JournalBuild.WindowTitle"));
    b.addEventListener("click", ev => { ev.preventDefault(); ev.stopPropagation(); new JournalBuilder({ journal: app.document }).render(true); });
    header.insertBefore(b, header.querySelector("[data-action=toggleControls], [data-action=close]"));
  });
}
