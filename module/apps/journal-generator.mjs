/**
 * Journal Generator: a Storyteller document written by the AI from a short description, opened from the Journal
 * sidebar. Kinds: a story or plot, a place, a group, lore, or an in-world handout. Uses the PDF library for context
 * and, with xAI set up, can paint an illustration for the entry's first page.
 */
import { generateStructured, aiReady, usageText, aiConfig, AiError } from "../ai/providers.mjs";
import { SHARED_RULES } from "../ai/knowledge.mjs";
import { libraryContext } from "../ai/retrieval.mjs";

/**
 * What the writer reads before writing: passages from the Storyteller's PDFs and from the rules journals and Book Guides
 * (which cover the lesser-known groups and places of every book). Stories get more of both.
 */
async function storyContext(kind, desc) {
  const query = `${JOURNAL_KINDS[kind].label} ${desc.slice(0, 600)}`;
  const chunks = game.settings.get("mta20", "aiLibraryChunks") || 0;
  const pdf = await libraryContext(query, kind === "story" && chunks ? Math.max(chunks, 8) : null).catch(() => "");
  let guides = "";
  try {
    const { journalPassages } = await import("./rule-lookup.mjs");
    const hits = await journalPassages(desc.slice(0, 600), kind === "story" ? 6 : 3);
    if (hits.length) guides = `<journal_passages>\nFrom the rules journals and Book Guides (summaries of the Storyteller's books). Use the groups, places and details they name.\n${hits.map(h => `[${h.journal} › ${h.page}] ${String(h.text).slice(0, 900)}`).join("\n\n")}\n</journal_passages>`;
  } catch (err) { console.warn("mta20 | journal passages", err); }
  return [pdf, guides].filter(Boolean).join("\n\n");
}
import { imagesReady, generateImages, shrinkImage, imageFileName, canUpload, storeImage } from "../ai/images.mjs";
import { AiProgress } from "./progress.mjs";
import { AiSettingsApp } from "../ai/settings.mjs";
import { JournalBuilder } from "./journal-build.mjs";
import { eraArt } from "../era.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;
const FOLDER = "AI Journals";
const IMAGE_DIR = "mta20-journals";
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));

/** What each kind of entry holds; `task` goes to the AI, `example` is the description box's placeholder. */
export const JOURNAL_KINDS = {
  story: { label: "Story or plot", icon: "fa-book-open",
    example: "e.g. A Virtual Adept goes missing after posting about a 'perfect' algorithm; the Syndicate wants it, so does a Nephandus who taught her.",
    task: "a plot the Storyteller can run: the situation and what is really going on, three to five scenes or stages with where they happen and what the players can do, and how it might end (more than one way)." },
  location: { label: "Place (Sanctum, Node, Realm, haunt)", icon: "fa-location-dot",
    example: "e.g. A flooded subway station that a Verbena cabal uses as a Node; the Technocracy has noticed the Resonance.",
    task: "a place the players can visit: what it looks, sounds and smells like, its areas or rooms, who is found there and when, its Resonance, any Node, wards or Gauntlet rating, and what can happen there." },
  group: { label: "Group (cabal, Chantry, Construct, gang)", icon: "fa-people-group",
    example: "e.g. A Progenitor Construct hidden inside a private clinic in Seattle, run by a doctor who thinks she is curing death.",
    task: "a group: what it is and wants, how it is organised, its resources and territory, its leading members, its methods, its allies and enemies, and how it reacts when the players interfere." },
  lore: { label: "Lore (history, legend, secret)", icon: "fa-scroll",
    example: "e.g. The legend of the Weeping Saint, a Celestial Chorus relic that may be a Talisman or a Nephandic trap.",
    task: "a piece of setting lore: the story as it is usually told, what is actually true, who knows which version, the evidence that can be found, and how it can come into play." },
  handout: { label: "Handout (letter, report, diary page)", icon: "fa-envelope-open-text",
    example: "e.g. A torn diary page from a Sleeper journalist who photographed a vulgar Effect and is now being followed.",
    task: "an in-world document the players can be given: write the document itself in its author's voice, split into sections the way the document would be (entries, paragraphs of a letter, parts of a report). In the summary, add a short Storyteller note on who wrote it and what it reveals; npcs are the people it mentions." }
};

const TASK = `# Task: a journal entry for the Storyteller
Write the document asked for from the Storyteller's description: a short evocative title, a one-paragraph summary, three to six sections with headings, the NPCs involved with one-line roles (name and what they want), and three to five hooks to bring it into play.
Make it concrete and playable in the World of Darkness: names, places, motives, Spheres and Backgrounds where they fit. Original prose only; never copy the library passages, use them only for facts and tone.
For each NPC also give: type (mage, technocrat, sleeper, sorcerer, spirit or creature, whichever they are), brief (two or three sentences on their look, manner, what they want and what they can do: enough to build their character sheet from), place (the name of the place below where they are usually found, exactly as written there, or "") and where (the part of that place, or "").
items: the notable objects in the story the players might find, take, use or fight over (a relic, a Wonder or Device, an unusual weapon, a key document), up to five, each with its name as it appears in the text, a brief of one or two sentences on what it is and what it does, and owner (the NPC who holds it, exactly as named in npcs, or ""). Empty if there are none.
places: every distinct location the players could visit in this entry (each scene's setting, the lair, the safehouse...), up to six, each with a short name as it appears in the text and a description for a top-down battle map in two or three sentences (its kind, size, layout, main areas, era and mood). Empty if the entry has no such place.
image_prompt: one or two sentences describing a fitting picture for the entry (a scene, place or object, no people's faces in close-up, no text or lettering).`;

const SCHEMA = {
  type: "object", additionalProperties: false, required: ["title", "summary", "sections", "npcs", "hooks", "items", "places", "image_prompt"],
  properties: {
    title: { type: "string" }, summary: { type: "string" },
    sections: { type: "array", items: { type: "object", additionalProperties: false, required: ["heading", "text"], properties: { heading: { type: "string" }, text: { type: "string" } } } },
    npcs: { type: "array", items: { type: "object", additionalProperties: false, required: ["name", "role", "type", "brief", "place", "where"], properties: {
      name: { type: "string" }, role: { type: "string" }, type: { type: "string", enum: ["mage", "technocrat", "sleeper", "sorcerer", "spirit", "creature"] }, brief: { type: "string" }, place: { type: "string" }, where: { type: "string" } } } },
    hooks: { type: "array", items: { type: "string" } },
    items: { type: "array", items: { type: "object", additionalProperties: false, required: ["name", "brief", "owner"], properties: { name: { type: "string" }, brief: { type: "string" }, owner: { type: "string" } } } },
    places: { type: "array", items: { type: "object", additionalProperties: false, required: ["name", "description"], properties: { name: { type: "string" }, description: { type: "string" } } } },
    image_prompt: { type: "string" }
  }
};

const paras = t => String(t ?? "").split(/\n{2,}/).map(x => x.trim()).filter(Boolean).map(x => `<p>${esc(x)}</p>`).join("");

/** The AI's answer as journal pages: the text page, and an image page when a picture was painted. */
export function journalPages(d, kind, { image = null, description = "" } = {}) {
  const k = JOURNAL_KINDS[kind] ?? JOURNAL_KINDS.story;
  const handout = kind === "handout";
  const body = (d.sections ?? []).map(x => `<h2>${esc(x.heading)}</h2>${paras(x.text)}`).join("");
  const npcs = d.npcs?.length ? `<h2>${handout ? "People mentioned" : "Who's involved"}</h2><ul>${d.npcs.map(n => `<li><b>${esc(n.name)}</b>: ${esc(n.role)}</li>`).join("")}</ul>` : "";
  const hooks = d.hooks?.length ? `<h2>Hooks</h2><ul>${d.hooks.map(h => `<li>${esc(h)}</li>`).join("")}</ul>` : "";
  const pages = [];
  if (image) pages.push({ name: "Picture", type: "image", src: image, image: { caption: d.title } });
  if (handout) {
    pages.push({ name: "Handout", type: "text", text: { content: body } });
    pages.push({ name: "Storyteller notes", type: "text", text: { content: `${paras(d.summary)}${npcs}${hooks}<p class="mta-hint"><em>Written by the AI from: ${esc(description)}</em></p>` } });
  } else {
    pages.push({ name: k.label.replace(/ \(.*/, ""), type: "text", text: { content: `<p><em>${esc(d.summary)}</em></p>${body}${npcs}${hooks}<p class="mta-hint"><em>Written by the AI from: ${esc(description)}</em></p>` } });
  }
  return pages;
}

/**
 * What "Build from this entry" needs later: the NPCs with their briefs and the place for a map.
 * Kept on the entry as flags.mta20.aiJournal.
 */
export function aiJournalFlag(d, kind, description) {
  const kinds = ["mage", "technocrat", "sleeper", "sorcerer", "spirit", "creature"];
  return {
    kind, description, title: d.title ?? "", summary: d.summary ?? "",
    places: (d.places ?? []).filter(p => p.name).map(p => ({ name: p.name, description: p.description ?? "", sceneUuid: null })),
    items: (d.items ?? []).filter(i => i.name).map(i => ({ name: i.name, brief: i.brief ?? "", owner: i.owner ?? "", type: "auto", uuid: null })),
    npcs: (d.npcs ?? []).filter(n => n.name).map(n => ({ name: n.name, role: n.role ?? "", type: kinds.includes(n.type) ? n.type : "sleeper", brief: n.brief ?? "", place: n.place ?? "", where: n.where ?? "", uuid: null }))
  };
}

/**
 * Write an AI journal entry (a story, an NPC dossier...) without the window: the same prompt, picture and folder as the
 * Journal Generator. Returns the new JournalEntry.
 * @param {{kind?: string, description: string, picture?: boolean, signal?: AbortSignal, onStep?: (text) => void}} o
 */
export async function writeJournal({ kind = "story", description, picture = true, signal = null, onStep = () => {} }) {
  const desc = String(description ?? "").trim();
  if (!desc) throw new Error("Write a short description first.");
  if (!aiReady()) throw new Error("Set up the AI Assistant first (Game Settings → System Settings → Configure AI Assistant).");
  onStep("Searching your PDF library and the Book Guides…");
  const context = await storyContext(kind, desc);
  onStep(`Waiting for ${aiConfig().model}…`);
  const res = await generateStructured({ system: [SHARED_RULES, TASK], context,
    prompt: `Kind of entry: ${JOURNAL_KINDS[kind].label}. It should hold ${JOURNAL_KINDS[kind].task}\n\nDescription from the Storyteller:\n${desc}`,
    schema: SCHEMA, name: "journal_entry", maxTokens: 6000, signal });
  const d = res.data;
  let image = null;
  if (picture && imagesReady() && canUpload() && d.image_prompt) {
    onStep("Painting a picture…");
    try {
      const { images } = await generateImages({ prompt: `Atmospheric painted illustration for a ${eraArt()}, no text, no letters. ${d.image_prompt}`, n: 1, aspect: "16:9", signal });
      if (images[0]) image = await storeImage(await shrinkImage(images[0].src, { maxSide: 1280 }), IMAGE_DIR, imageFileName(d.title || "journal"));
    } catch (err) { if (err?.kind === "cancelled") throw err; console.error("mta20 | journal picture", err); }
  }
  const folder = game.folders.find(f => f.type === "JournalEntry" && f.name === FOLDER) ?? await Folder.implementation.create({ name: FOLDER, type: "JournalEntry", color: "#3a1d5e" });
  return JournalEntry.implementation.create({ name: d.title || JOURNAL_KINDS[kind].label, folder: folder.id, pages: journalPages(d, kind, { image, description: desc }),
    flags: { mta20: { aiJournal: aiJournalFlag(d, kind, desc) } } });
}

export class JournalGenerator extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ["mta20", "mta-journal-gen"],
    window: { title: "Journal Generator", icon: "fa-solid fa-feather-pointed", resizable: true },
    position: { width: 620, height: "auto" },
    actions: { generate: JournalGenerator.#onGenerate, cancel: JournalGenerator.#onCancel, open: JournalGenerator.#onOpen, build: JournalGenerator.#onBuild, settings: () => new AiSettingsApp().render(true) }
  };
  static PARTS = { body: { template: "systems/mta20/templates/apps/journal-generator.hbs" } };

  inputs = { kind: "story", description: "", picture: true, buildAll: false };
  busy = false; error = ""; created = null;
  progress = new AiProgress(this);

  async _prepareContext() {
    const k = JOURNAL_KINDS[this.inputs.kind];
    return {
      form: this.inputs, kinds: Object.fromEntries(Object.entries(JOURNAL_KINDS).map(([id, v]) => [id, v.label])), example: k.example,
      aiReady: aiReady(), canPaint: imagesReady() && canUpload(), busy: this.busy, step: this.progress.step, error: this.error, created: this.created, isGM: game.user.isGM
    };
  }

  _onRender() {
    this.element.querySelectorAll("[data-field]").forEach(el => el.addEventListener("change", () => {
      this.inputs[el.dataset.field] = el.type === "checkbox" ? el.checked : el.value;
      if (el.dataset.field === "kind") this.render();
    }));
  }

  static #onCancel() { this.progress.cancel(); }
  static async #onOpen() { (await fromUuid(this.created?.uuid))?.sheet?.render(true); }
  static async #onBuild() { const j = await fromUuid(this.created?.uuid); if (j) new JournalBuilder({ journal: j }).render(true); }

  static async #onGenerate() {
    const desc = this.element.querySelector("[data-field=description]")?.value?.trim() ?? "";
    this.inputs.description = desc;
    if (!desc) { this.error = "Write a short description first."; return this.render(); }
    if (!aiReady()) { this.error = "Set up the AI Assistant first (Game Settings → System Settings → Configure AI Assistant)."; return this.render(); }
    const kind = this.inputs.kind;
    this.busy = true; this.error = ""; this.created = null;
    const P = this.progress;
    P.start("Searching your PDF library…");
    await this.render();
    try {
      const context = await storyContext(kind, desc);
      P.set(`Waiting for ${aiConfig().model}…`);
      const res = await generateStructured({ system: [SHARED_RULES, TASK], context,
        prompt: `Kind of entry: ${JOURNAL_KINDS[kind].label}. It should hold ${JOURNAL_KINDS[kind].task}\n\nDescription from the Storyteller:\n${desc}`,
        schema: SCHEMA, name: "journal_entry", maxTokens: 6000, signal: P.signal });
      const d = res.data;
      let image = null, note = "";
      if (this.inputs.picture && imagesReady() && canUpload() && d.image_prompt) {
        P.set("Painting a picture…");
        try {
          const { images } = await generateImages({ prompt: `Atmospheric painted illustration for a ${eraArt()}, no text, no letters. ${d.image_prompt}`, n: 1, aspect: "16:9", signal: P.signal });
          if (images[0]) image = await storeImage(await shrinkImage(images[0].src, { maxSide: 1280 }), IMAGE_DIR, imageFileName(d.title || "journal"));
        } catch (err) {
          if (err?.kind === "cancelled") throw err;
          console.error("mta20 | journal picture", err);
          note = ` The picture failed: ${err.message}`;
        }
      }
      const folder = game.folders.find(f => f.type === "JournalEntry" && f.name === FOLDER) ?? await Folder.implementation.create({ name: FOLDER, type: "JournalEntry", color: "#3a1d5e" });
      const doc = await JournalEntry.implementation.create({ name: d.title || JOURNAL_KINDS[kind].label, folder: folder.id, pages: journalPages(d, kind, { image, description: desc }),
        flags: { mta20: { aiJournal: aiJournalFlag(d, kind, desc) } } });
      this.created = { uuid: doc.uuid, name: doc.name, usage: usageText(res) };
      if (note) this.error = `${doc.name} was created.${note}`;
      doc.sheet?.render(true);
      ui.notifications.info(`${doc.name} created in the ${FOLDER} folder.`);
      // Then build everything: the builder opens and starts at once (after its cost confirmation).
      if (this.inputs.buildAll && game.user.isGM) new JournalBuilder({ journal: doc, buildAll: true }).render(true);
    } catch (err) {
      console.error("mta20 | journal generator", err);
      this.error = err instanceof AiError ? err.message : `Writing it failed: ${err.message}`;
    }
    P.stop(); this.busy = false;
    this.render();
  }
}
