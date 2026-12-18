/**
 * "Build from this entry": turns an AI-written journal entry (flags.mta20.aiJournal) into play material.
 *  - NPCs: each ticked person becomes a full actor (Character Generator rules, or a Creature), with an AI portrait
 *    and token when xAI is set up, in an Actors folder named after the entry.
 *  - Map: the entry's place goes to the Scene Builder; when the scene is built, it is linked here and the NPCs'
 *    tokens are placed (hidden) in the zones they belong in.
 * A "Cast" page on the entry links every NPC and the scene. Storyteller only.
 */
import { aiReady, AiError } from "../ai/providers.mjs";
import { aiCharacter } from "./generator.mjs";
import { createActorFromSpec } from "../rules/spec-actor.mjs";
import { portraitsReady, paintPortrait, applyPortrait } from "../ai/portrait.mjs";
import { SceneBuilder } from "./scene-builder.mjs";
import { zonesOf, zoneSpot, tokenZone } from "../zones/zones.mjs";
import { AiProgress } from "./progress.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
export const NPC_TYPES = { sleeper: "Sleeper", mage: "Mage", technocrat: "Technocrat", sorcerer: "Sorcerer or psychic", spirit: "Spirit", creature: "Creature or monster" };

/** Words of three letters or more, for matching an NPC's "where" to a zone name. */
const words = t => String(t ?? "").toLowerCase().match(/[a-z]{3,}/g) ?? [];

/** The zone an NPC belongs in: the zone whose name shares the most words with their "where", else null. */
function zoneFor(zones, where) {
  const w = new Set(words(where));
  if (!w.size) return null;
  let best = null, score = 0;
  for (const z of zones) {
    const s = words(z.name).filter(x => w.has(x)).length;
    if (s > score) { best = z; score = s; }
  }
  return best;
}

/**
 * Place the entry's NPC tokens on a scene, hidden, each in their zone (round the other zones when no name matches).
 * Actors that already have a token there are skipped. Returns the number placed.
 */
export async function placeNpcTokens(journal, scene) {
  const flag = journal.getFlag("mta20", "aiJournal");
  const zones = zonesOf(scene);
  let placed = 0, next = 0;
  for (const n of flag?.npcs ?? []) {
    const actor = n.uuid ? await fromUuid(n.uuid) : null;
    if (!actor || scene.tokens.some(t => t.actorId === actor.id)) continue;
    const td = await actor.getTokenDocument({ hidden: true, x: 0, y: 0 }, { parent: scene });
    let spot = null;
    if (zones.length) {
      const zone = zoneFor(zones, n.where) ?? zones[next++ % zones.length];
      spot = zoneSpot(zone, td);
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

/** Write (or rewrite) the entry's "Cast" page: links to every NPC made and to the scene. */
export async function writeCastPage(journal) {
  const flag = journal.getFlag("mta20", "aiJournal");
  const made = (flag?.npcs ?? []).filter(n => n.uuid);
  const scene = flag?.sceneUuid ? await fromUuid(flag.sceneUuid) : null;
  if (!made.length && !scene) return;
  const content = (scene ? `<h2>Map</h2><p>@UUID[${scene.uuid}]{${esc(scene.name)}}</p>` : "")
    + (made.length ? `<h2>NPCs</h2><ul>${made.map(n => `<li>@UUID[${n.uuid}]{${esc(n.name)}}: ${esc(n.role)}${n.where ? ` <em>(${esc(n.where)})</em>` : ""}</li>`).join("")}</ul>` : "");
  const page = journal.pages.find(p => p.getFlag("mta20", "cast"));
  if (page) await page.update({ "text.content": content });
  else await journal.createEmbeddedDocuments("JournalEntryPage", [{ name: "Cast", type: "text", text: { content }, flags: { mta20: { cast: true } } }]);
}

export class JournalBuilder extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ["mta20", "mta-journal-build"],
    window: { title: "Build from this entry", icon: "fa-solid fa-hammer", resizable: true },
    position: { width: 640, height: "auto" },
    actions: { npcs: JournalBuilder.#onNpcs, map: JournalBuilder.#onMap, tokens: JournalBuilder.#onTokens, cancel: JournalBuilder.#onCancel, open: JournalBuilder.#onOpen }
  };
  static PARTS = { body: { template: "systems/mta20/templates/apps/journal-build.hbs" } };

  /** @param {{journal: JournalEntry}} options */
  constructor(options = {}) {
    super(options);
    this.journal = options.journal;
    const flag = this.journal.getFlag("mta20", "aiJournal") ?? {};
    this.rows = (flag.npcs ?? []).map(n => ({ ...n, pick: !n.uuid }));
    this.mapPlace = flag.mapPlace || flag.summary || "";
    this.portrait = true; this.tokens = true;
  }

  get title() { return `Build from: ${this.journal.name}`; }

  busy = false; error = ""; note = "";
  progress = new AiProgress(this);

  async _prepareContext() {
    const flag = this.journal.getFlag("mta20", "aiJournal") ?? {};
    const scene = flag.sceneUuid ? await fromUuid(flag.sceneUuid) : null;
    return {
      rows: this.rows.map((r, i) => ({ ...r, i, done: !!r.uuid })), types: NPC_TYPES, mapPlace: this.mapPlace, portrait: this.portrait, tokens: this.tokens,
      canPaint: portraitsReady(), aiReady: aiReady(), busy: this.busy, step: this.progress.step, error: this.error, note: this.note,
      scene: scene ? { uuid: scene.uuid, name: scene.name } : null, anyMade: this.rows.some(r => r.uuid), anyLeft: this.rows.some(r => !r.uuid)
    };
  }

  _onRender() {
    const el = this.element;
    el.querySelectorAll("[data-row]").forEach(row => {
      const r = this.rows[Number(row.dataset.row)];
      row.querySelector("[data-pick]")?.addEventListener("change", ev => { r.pick = ev.target.checked; });
      row.querySelector("[data-type]")?.addEventListener("change", ev => { r.type = ev.target.value; });
    });
    el.querySelector("[data-field=portrait]")?.addEventListener("change", ev => { this.portrait = ev.target.checked; });
    el.querySelector("[data-field=tokens]")?.addEventListener("change", ev => { this.tokens = ev.target.checked; });
    el.querySelector("[data-field=mapPlace]")?.addEventListener("change", ev => { this.mapPlace = ev.target.value; });
  }

  /** Save the rows (types chosen, actors made) back onto the entry. */
  async #save(patch = {}) {
    const flag = this.journal.getFlag("mta20", "aiJournal") ?? {};
    await this.journal.setFlag("mta20", "aiJournal", { ...flag, ...patch, npcs: this.rows.map(({ pick, ...n }) => n) });
  }

  static #onCancel() { this.progress.cancel(); }
  static async #onOpen(event, target) { (await fromUuid(target.dataset.uuid))?.sheet?.render(true); }

  static async #onNpcs() {
    const todo = this.rows.filter(r => r.pick && !r.uuid);
    if (!todo.length) { this.error = "Tick at least one NPC to make."; return this.render(); }
    if (!aiReady()) { this.error = "Set up the AI Assistant first (Game Settings → System Settings → Configure AI Assistant)."; return this.render(); }
    const flag = this.journal.getFlag("mta20", "aiJournal") ?? {};
    this.busy = true; this.error = ""; this.note = "";
    const P = this.progress;
    P.start("Starting…");
    await this.render();
    const failed = [];
    let made = 0;
    try {
      const folder = game.folders.find(f => f.type === "Actor" && f.name === this.journal.name)
        ?? await Folder.implementation.create({ name: this.journal.name, type: "Actor", color: "#3a1d5e" });
      for (const [i, r] of todo.entries()) {
        const tag = `${r.name} (${i + 1} of ${todo.length})`;
        try {
          const description = `Their name is ${r.name}. ${r.brief}\nRole: ${r.role}.${r.where ? ` Usually found: ${r.where}.` : ""}\nThey appear in "${flag.title || this.journal.name}": ${flag.summary ?? ""}`;
          const { spec } = await aiCharacter({ type: r.type, description, signal: P.signal, onStep: t => P.set(`${tag}: ${t}`) });
          spec.name = r.name;
          const actor = await createActorFromSpec(spec, { render: false });
          if (!actor) throw new Error("the actor could not be created");
          await actor.update({ folder: folder.id });
          if (this.portrait && portraitsReady()) {
            P.set(`${tag}: painting a portrait…`);
            try { const { src } = await paintPortrait(spec, { signal: P.signal }); await applyPortrait(actor, src); }
            catch (err) { if (err?.kind === "cancelled") throw err; console.error("mta20 | npc portrait", err); failed.push(`${r.name}'s portrait (${err.message})`); }
          }
          r.uuid = actor.uuid; r.pick = false; made++;
          await this.#save();
          this.render();
        } catch (err) {
          if (err?.kind === "cancelled" || P.signal?.aborted) throw err;
          console.error("mta20 | journal npc", err);
          failed.push(`${r.name} (${err.message})`);
        }
      }
    } catch (err) {
      this.error = err instanceof AiError ? err.message : `Stopped: ${err.message}`;
    }
    P.stop(); this.busy = false;
    if (made) {
      await writeCastPage(this.journal);
      const scene = flag.sceneUuid ? await fromUuid(flag.sceneUuid) : null;
      if (scene && this.tokens) { const n = await placeNpcTokens(this.journal, scene); if (n) this.note = `Placed ${n} hidden token${n > 1 ? "s" : ""} on ${scene.name}.`; }
    }
    if (failed.length) this.error = `${this.error ? this.error + " " : ""}Not made: ${failed.join("; ")}.`;
    if (made) ui.notifications.info(`${made} NPC${made > 1 ? "s" : ""} made for ${this.journal.name}.`);
    this.render();
  }

  static #onMap() {
    const place = this.element.querySelector("[data-field=mapPlace]")?.value?.trim() || this.mapPlace;
    if (!place) { this.error = "Describe the place to map first."; return this.render(); }
    this.mapPlace = place;
    const sb = new SceneBuilder({ onBuilt: async scene => {
      await this.#save({ sceneUuid: scene.uuid, mapPlace: this.mapPlace });
      await writeCastPage(this.journal);
      if (this.tokens) {
        const n = await placeNpcTokens(this.journal, scene);
        if (n) ui.notifications.info(`Placed ${n} hidden NPC token${n > 1 ? "s" : ""} on ${scene.name}. Reveal them when the players meet them.`);
      }
      if (this.rendered) this.render();
    } });
    sb.description = place;
    sb.render(true);
  }

  static async #onTokens() {
    const flag = this.journal.getFlag("mta20", "aiJournal") ?? {};
    const scene = flag.sceneUuid ? await fromUuid(flag.sceneUuid) : null;
    if (!scene) return;
    const n = await placeNpcTokens(this.journal, scene);
    this.note = n ? `Placed ${n} hidden token${n > 1 ? "s" : ""} on ${scene.name}.` : "Every NPC made so far already has a token there.";
    this.render();
  }
}

/** Header button on AI-written journal entries (Storyteller only). */
export function registerJournalBuild() {
  Hooks.on("getHeaderControlsJournalEntrySheet", (app, controls) => {
    if (!game.user.isGM || !app.document?.getFlag?.("mta20", "aiJournal")) return;
    controls.unshift({ icon: "fa-solid fa-hammer", label: "Build NPCs and map", action: "mta20BuildFromEntry",
      onClick: () => new JournalBuilder({ journal: app.document }).render(true) });
  });
}
