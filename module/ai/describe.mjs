/**
 * AI-written prose for things the Storyteller prepares ahead of the game: an item's description, a scene's
 * read-aloud narration, and the words of a voice cue. Each is one light text request; the result is shown for
 * the Storyteller to keep or edit, never sent to the table by itself.
 */
import { generateStructured, aiReady, AiError } from "./providers.mjs";
import { withHouseStyle } from "../advanced.mjs";
import { t } from "../i18n.mjs";

const plain = html => String(html ?? "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const need = () => { if (!aiReady()) throw new AiError(t("MTA20.Describe.Error.NoAi"), { kind: "config" }); };

const STYLE = `- Original prose only, in your own words: never quote or closely paraphrase a sourcebook.
- No real-world politics, real public figures or current events.
- Concrete senses (what is seen, heard, smelled), strong verbs, no purple prose.`;

/* ---------------- items ---------------- */

const ITEM_TASK = `# Task: write the description of an item for a Mage: The Ascension (M20) game
The Storyteller has an item (a weapon, Wonder, vehicle, rote, piece of gear, Background…) and wants a short description of it for its sheet.
- Two or three short paragraphs: what it is and looks like, how it is used or what it does in play, and one detail or rumour a Storyteller can use as a hook.
- Keep to the game facts given (ratings, Spheres, damage): describe them in story terms, don't restate the numbers.
${STYLE}
Return JSON: { "paragraphs": ["...", "..."] }`;
const PARA_SCHEMA = { type: "object", additionalProperties: false, required: ["paragraphs"], properties: { paragraphs: { type: "array", items: { type: "string" } } } };

/** The item's game facts, briefly, for the prompt. */
function itemFacts(item) {
  const s = item.system ?? {};
  const skip = new Set(["description", "detail", "source", "madeFrom", "src"]);
  const flat = (o, pre = "") => Object.entries(o ?? {}).flatMap(([k, v]) => {
    if (skip.has(k) || v === "" || v === null || v === 0 || v === false) return [];
    if (typeof v === "object" && !Array.isArray(v)) return flat(v, `${pre}${k}.`);
    return [`${pre}${k}: ${Array.isArray(v) ? v.join(", ") : v}`];
  });
  return flat(typeof s.toObject === "function" ? s.toObject() : s).slice(0, 40).join("; ");
}

/** A description for an item, as HTML paragraphs. guidance: what the Storyteller wants in it (optional). */
export async function writeItemDescription(item, { guidance = "", signal = null } = {}) {
  need();
  const type = game.i18n.localize(CONFIG.Item.typeLabels?.[item.type] ?? item.type);
  const res = await generateStructured({ system: withHouseStyle([ITEM_TASK], "narration"), name: "item_description", schema: PARA_SCHEMA, maxTokens: 1200, light: true, signal, feature: "Descriptions and narration",
    context: `Era: ${game.settings.get("mta20", "era") ?? "modern"}.`,
    prompt: `Item: ${item.name} (${type}).\nGame facts: ${itemFacts(item) || "none given"}.${item.actor ? `\nIt belongs to ${item.actor.name}.` : ""}${plain(item.system?.description) ? `\nThe current description (improve on it, keep its facts): ${plain(item.system.description).slice(0, 1500)}` : ""}${guidance ? `\nThe Storyteller wants: ${guidance}` : ""}` });
  const paras = (res.data?.paragraphs ?? []).map(p => String(p).trim()).filter(Boolean);
  if (!paras.length) throw new AiError(t("MTA20.Describe.Error.NoDescription"), { kind: "request" });
  return paras.map(p => `<p>${esc(p)}</p>`).join("");
}

/** Ask for guidance, write the description, and put it on the item (replacing the old one, after asking). */
export async function describeItem(item) {
  const had = !!plain(item.system?.description);
  const guidance = await foundry.applications.api.DialogV2.prompt({
    window: { title: t("MTA20.Describe.Dialog.Title", { name: item.name }), icon: "fa-solid fa-feather" }, classes: ["mta20", "mta-dialog"], rejectClose: false,
    content: `<p>${t(had ? "MTA20.Describe.Dialog.IntroReplace" : "MTA20.Describe.Dialog.Intro")}</p>
      <label class="mta-wide"><span>${t("MTA20.Describe.Dialog.GuidanceLabel")}</span><textarea name="guidance" rows="3" placeholder="${esc(t("MTA20.Describe.Dialog.GuidancePlaceholder"))}"></textarea></label>`,
    ok: { label: "MTA20.Describe.Dialog.WriteButton", icon: "fa-solid fa-feather", callback: (ev, btn) => btn.form.elements.guidance.value.trim() || " " }
  });
  if (guidance == null) return null;
  ui.notifications.info(t("MTA20.Describe.Writing", { name: item.name }));
  try {
    const html = await writeItemDescription(item, { guidance: guidance.trim() });
    await item.update({ "system.description": html });
    return html;
  } catch (err) { ui.notifications.error(err.message); console.error(err); return null; }
}

/* ---------------- scenes ---------------- */

const SCENE_TASK = `# Task: write the read-aloud narration for a place in a Mage: The Ascension game
The Storyteller reads (or plays, voiced) this when the characters arrive. Write it to the players, present tense, second person ("you").
- 60 to 140 words: first impression, then two or three sharp sensory details, then one thing that invites a closer look. No dialogue for the characters, nothing they do or decide.
- Show the World of Darkness in the mood: ordinary things a little wrong, without explaining magick.
- Use what you're told about the place (its name, areas, notes, the map picture if given). Leave out game terms.
${STYLE}
Return JSON: { "narration": "..." }`;
const NARR_SCHEMA = { type: "object", additionalProperties: false, required: ["narration"], properties: { narration: { type: "string" } } };

/** What's known about a scene: its name, zones, notes and journal, for the prompt. */
async function sceneFacts(scene) {
  const bits = [`Scene: ${scene.navName || scene.name}.`];
  const zones = scene.regions?.filter(r => r.getFlag("mta20", "zone")).map(r => r.name).filter(Boolean) ?? [];
  if (zones.length) bits.push(`Areas: ${zones.join(", ")}.`);
  if (scene.environment?.darknessLevel > 0.5 || scene.darkness > 0.5) bits.push("It is dark.");
  const j = scene.journal ? (scene.journal.pages?.contents ?? []).map(p => plain(p.text?.content)).join(" ").slice(0, 1500) : "";
  if (j) bits.push(`The Storyteller's notes: ${j}`);
  return bits.join("\n");
}

/** The narration for a scene. With picture: true, a small copy of the map goes along so the AI can see the place. */
export async function writeSceneNarration(scene, { guidance = "", picture = true, signal = null } = {}) {
  need();
  let images = [];
  const bg = scene.background?.src ?? scene.img;
  if (picture && bg) {
    try { const { referenceImage } = await import("./video.mjs"); const r = await referenceImage(bg, 768); images = [`data:${r.mime};base64,${r.data}`]; }
    catch (err) { console.warn("mta20 | narration: no map picture", err); }
  }
  const res = await generateStructured({ system: withHouseStyle([SCENE_TASK], "narration"), name: "scene_narration", schema: NARR_SCHEMA, maxTokens: 1000, light: true, signal, images, feature: "Descriptions and narration",
    context: `Era: ${game.settings.get("mta20", "era") ?? "modern"}.${images.length ? " The picture is the scene's map, seen from above: use it for what's there, not for the viewpoint." : ""}`,
    prompt: `${await sceneFacts(scene)}${guidance ? `\nThe Storyteller wants: ${guidance}` : ""}` });
  const text = String(res.data?.narration ?? "").trim();
  if (!text) throw new AiError(t("MTA20.Describe.Error.NoNarration"), { kind: "request" });
  return text;
}

/* ---------------- a voice cue's words ---------------- */

const WORDS_TASK = `# Task: write words to be spoken aloud in a Mage: The Ascension game
The Storyteller has described something to be voiced and played to the table: narration, or a character speaking. Write exactly the words to speak.
- Spoken words only: no stage directions, no quotation marks, no speaker labels, no sound descriptions in brackets.
- As long as the description needs, usually 30 to 120 words; never over 200. Natural rhythm for the ear, short sentences.
- A narrator speaks to the players in present tense, second person. A character speaks in their own voice and manner.
- Never spell an accent phonetically.
${STYLE}
Return JSON: { "spoken": "..." }`;
const WORDS_SCHEMA = { type: "object", additionalProperties: false, required: ["spoken"], properties: { spoken: { type: "string" } } };

/** The words for a voice cue from its description; speaker = an Actor (or null for the narrator). */
export async function writeCueWords(prompt, { speaker = null, signal = null } = {}) {
  need();
  const who = speaker ? `${speaker.name}: ${[speaker.type, speaker.system?.identity?.concept, speaker.system?.identity?.affiliation].filter(Boolean).join(", ")}. ${plain(speaker.system?.biography).slice(0, 800)}` : "The narrator (the Storyteller's voice).";
  const res = await generateStructured({ system: [WORDS_TASK], name: "cue_words", schema: WORDS_SCHEMA, maxTokens: 800, light: true, signal, feature: "Cues",
    context: `Era: ${game.settings.get("mta20", "era") ?? "modern"}.`, prompt: `Speaker: ${who}\nWhat to say: ${prompt}` });
  const text = String(res.data?.spoken ?? "").trim();
  if (!text) throw new AiError(t("MTA20.Describe.Error.NoWords"), { kind: "request" });
  return text;
}
