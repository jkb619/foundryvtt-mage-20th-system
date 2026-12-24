/**
 * Films from play (Storyteller): a "film kit" for an AI video maker (Kling, Dreamina / Seedance, Higgsfield or a custom one; see filmProfile), written into
 * the world's own folder: Data/worlds/<world>/mta20-films/.
 *
 *  - Reference kits (kits/<name>/), made once and reused: four views of a character, item or place drawn from its own
 *    picture (front, three-quarter, profile, full figure; for a place: wide, reverse, ground level, detail), a
 *    prompt.txt describing it on screen, and for a character six voice samples in their game voice (voice.txt).
 *    Photoreal by default. Characters and items are shot on a plain studio backdrop so the video maker places them in
 *    each shot's own surroundings.
 *  - The film look: one block written per film (era, place, time of day, weather, light, palette, lens) that goes into
 *    every subject's and every shot's prompt, so the people and their surroundings are one world.
 *  - Make a film of this fight (a card when a combat ends): the AI turns the fight's log (attacks, rolls, damage, magick,
 *    narration) into a shot list; each shot gets a prompt file (camera, action, who's in frame and which reference files
 *    to attach, dialogue, sound, music, length, transition) and its spoken lines as audio. Plus script.md (the
 *    storyboard), music.txt and README.txt (how to take it to that video maker). Written to <story>/<fight>/: the story is the
 *    adventure the fight belongs to.
 */
import { generateStructured, aiReady, AiError } from "../ai/providers.mjs";
import { gmGet, gmSet, uuidKey, browseWarning, REAL_PHOTO_NOTE } from "../gm-store.mjs";
import { generateImages, imagesReady, canUpload, shrinkImage } from "../ai/images.mjs";
import { anyVoiceReady, speak } from "../ai/voice.mjs";
import { eraArt, isVictorian } from "../era.mjs";
import { fmt, dateAt } from "./clock.mjs";

const { DialogV2 } = foundry.applications.api;
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const strip = h => String(h ?? "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const cut = (t, n) => { t = String(t ?? ""); return t.length > n ? `${t.slice(0, n)}…` : t; };
export const slug = t => String(t ?? "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "untitled";
/** The world's film folder. */
export const filmRoot = () => `worlds/${game.world.id}/mta20-films`;
/**
 * Video-maker profiles: how a kit is laid out for the maker the Storyteller uses (world setting "filmMaker").
 *  - grouping: "elements" (each subject made once as a reusable character / Element; shots name them) or "files"
 *    (each shot lists the image files to attach).
 *  - maxRefs: Elements or files a generation; views: how many of a subject's four views it takes (1-4).
 *  - voice: "bind" (a voice profile bound to the character), "attach" (each shot's spoken lines attached as audio) or
 *    "none" (the maker makes no sound: the lines are laid over the take in an editor).
 *  - promptMax: the prompt box's character limit (0: none); lengths: the clip lengths it offers ("5,10", "4-15", "" any).
 * Kling: Elements of 4 images (1 main + 3) with a bound 5-30 s voice, up to 7 a generation, 2500-character prompts.
 * Dreamina / Seedance 2.0: up to 12 reference files, 4-15 s. Higgsfield: limits differ by model; set for Seedance there. "custom" is the world setting "filmCustom".
 */
export const MAKERS = { kling: "Kling (Elements)", seedance: "Dreamina / Seedance", higgsfield: "Higgsfield", other: "Another video maker", custom: "Custom (Configure → Custom video maker)" };
const PROFILES = {
  kling: { label: "Kling", grouping: "elements", maxRefs: 9, views: 4, voice: "bind", nameMax: 20, promptMax: 2500, lengths: "3-30", clipMax: 30, clipShots: 2, clipLines: "spoken", notes: "Elements need Kling's Omni reference mode (Kling 4.0): 3 to 30 seconds, several shots with hard cuts in one prompt (the clips/ files), 720p the cheapest. Type @ in the prompt and pick each Element the clip lists. Kling 4.5 makes up to 45 seconds with a 480p draft mode, but from a first and last frame only (no Elements): for it, make the clip's START FRAME image first and use it as the first frame." },
  seedance: { label: "Dreamina / Seedance", grouping: "files", maxRefs: 12, views: 4, voice: "attach", promptMax: 0, lengths: "4-15", clipMax: 15, clipShots: 2, notes: "" },
  higgsfield: { label: "Higgsfield", grouping: "files", maxRefs: 12, views: 4, voice: "attach", promptMax: 0, lengths: "4-15", clipMax: 30, clipShots: 2, notes:
    "Higgsfield runs several video models, and each has its own limits; these suit Seedance there (it takes many more references, named in the prompt with @: type @ and pick the file). A model with fewer references takes the first ones listed. For a close-up of someone talking, Intone (a talking character, up to 30 s of speech) can use the shot's audio." },
  other: { label: "your video maker", grouping: "files", maxRefs: 8, views: 4, voice: "attach", promptMax: 0, lengths: "", notes: "" }
};
export const CUSTOM_DEFAULT = { label: "My video maker", grouping: "files", maxRefs: 4, views: 2, voice: "attach", promptMax: 1500, lengths: "5,10", clipMax: 0, clipShots: 2, notes: "" };
const maker = () => { try { return game.settings.get("mta20", "filmMaker") || "kling"; } catch { return "kling"; } };
/** A profile, its values checked (a custom one can hold anything). */
export function filmProfile(key = maker()) {
  let raw = PROFILES[key];
  if (key === "custom") { try { raw = { ...CUSTOM_DEFAULT, ...(game.settings.get("mta20", "filmCustom") ?? {}) }; } catch { raw = CUSTOM_DEFAULT; } }
  raw ??= PROFILES.kling;
  const int = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
  return {
    key: PROFILES[key] || key === "custom" ? key : "kling",
    label: String(raw.label ?? "").trim() || "your video maker",
    grouping: raw.grouping === "elements" ? "elements" : "files",
    maxRefs: int(raw.maxRefs, 1, 50, 4), views: int(raw.views, 1, 4, 4), clipMax: int(raw.clipMax, 0, 120, 0), clipShots: int(raw.clipShots, 1, 10, 2), clipLines: raw.clipLines === "edit" ? "edit" : "spoken",
    voice: ["bind", "attach", "lipsync", "none"].includes(raw.voice) ? raw.voice : "attach", nameMax: int(raw.nameMax, 0, 200, 0),
    promptMax: int(raw.promptMax, 0, 100000, 0), lengths: String(raw.lengths ?? "").trim(), notes: String(raw.notes ?? "").trim()
  };
}
/** A shot's length snapped to one the maker offers: { sec, wanted }. */
export function snapLength(seconds, lengths) {
  const want = Math.max(1, Math.round(Number(seconds) || 5));
  const range = String(lengths ?? "").match(/^\s*(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)\s*$/);
  if (range) return { sec: Math.min(Number(range[2]), Math.max(Number(range[1]), want)), wanted: want };
  const opts = String(lengths ?? "").split(/[,\s]+/).map(Number).filter(n => n > 0);
  if (!opts.length) return { sec: want, wanted: want };
  return { sec: opts.reduce((b, n) => Math.abs(n - want) < Math.abs(b - want) ? n : b, opts[0]), wanted: want };
}
/** A subject's Element id, the same in every prompt and in the video maker's library: char_sera_quill_v1, loc_midnight_suds_v1. */
export function elementId(name, kind = "person") {
  // Short enough for any maker's name box (Kling's takes 20): a quoted nickname if there is one ("Pip"), else the name,
  // else its first and last words, else cut.
  const pre = kind === "place" ? "loc" : kind === "item" ? "prop" : "char", room = 20 - pre.length - 4;
  const nick = String(name ?? "").match(/["“]([^"”]+)["”]/)?.[1];
  const words = slug(nick ?? name).split("-").filter(Boolean);
  let core = words.join("_");
  if (core.length > room && words.length > 1) core = `${words[0]}_${words.at(-1)}`;
  if (core.length > room) core = core.slice(0, room).replace(/_+$/, "");
  return `${pre}_${core || "x"}_v1`;
}
/** Cut text to `max` characters at a word, marked. */
const cutWord = (t, max) => t.length <= max ? t : `${t.slice(0, Math.max(0, max - 1)).replace(/\s+\S*$/, "")}…`;
/** The film's photographic style (world setting "filmStyle"): both photoreal; neo-noir is the default grade and glass. */
export const FILM_STYLES = { noir: "Neo-noir (anamorphic, low-key)", natural: "Natural (plain photoreal)" };
const STYLES = {
  noir: "Photoreal live-action film still, shot on real 35mm film through vintage anamorphic lenses. Low-key, high-contrast light that comes only from the scene's own sources (lamps, sconces, windows, neon, fire, the action's own flashes): small pools of warm or cold light with deep shadow between them, the shadows lifted just enough to keep their texture, never crushed to flat black. Desaturated midtones, controlled highlights with soft halation, oval bokeh and horizontally stretched highlights, a gentle barrel curve and softer frame edges, fine organic grain. Real tactile surfaces with honest wear; no CGI or render look; no lens flares or light streaks. No text, no captions, no watermarks.",
  natural: "Photorealistic cinematic still, natural skin and material texture, real-world lighting, shot on 35mm film, shallow depth of field. No text, no captions, no watermarks."
};
const STYLE_SHORT = { noir: "Photoreal neo-noir still, 35mm anamorphic, low-key practical light", natural: "Photorealistic cinematic still" };
const filmStyle = () => { try { const v = game.settings.get("mta20", "filmStyle"); return STYLES[v] ? v : "noir"; } catch { return "noir"; } };
/** The style text for prompts. */
export const styleText = () => STYLES[filmStyle()];
/** Reference sheets of people and things stay clean studio photographs (so the video maker reads them plainly), on film. */
const SHEET = "Photoreal reference photograph shot on real 35mm film, natural skin and material texture with honest imperfections, fine organic grain, no CGI or render look. No text, no captions, no watermarks.";

/* ---------------- files ---------------- */

const made = new Set();
/** Make a folder in Data, a level at a time (Foundry makes one level per call). */
async function ensureDir(dir) {
  const FP = foundry.applications.apps.FilePicker.implementation;
  let path = "";
  for (const part of dir.split("/").filter(Boolean)) {
    path = path ? `${path}/${part}` : part;
    if (made.has(path)) continue;
    try { await FP.browse("data", path); } catch { await FP.createDirectory("data", path).catch(() => {}); }
    made.add(path);
  }
}
/** Save any file (text, audio, picture) in the Data folder; returns its path. */
export async function saveFile(dir, name, data, type = "text/plain") {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  await ensureDir(dir);
  const FP = foundry.applications.apps.FilePicker.implementation;
  const res = await FP.upload("data", dir, new File([blob], name, { type: blob.type || type }), {}, { notify: false });
  return res?.path ?? `${dir}/${name}`;
}
async function asDataUrl(src, max = 1024) {
  const { referenceImage } = await import("../ai/video.mjs");
  const r = await referenceImage(src, max);
  return `data:${r.mime};base64,${r.data}`;
}

/* ---------------- the film look ---------------- */

/**
 * The world a scene shows, for every prompt of a film or kit: the era (the scene's own, else the world's), the place,
 * time of day, weather, light, palette and lens. The AI fills it from the scene; this is the fallback.
 */
/** The time of day: the story's clock says what hour it is (the scene's darkness is how the map is lit, not the hour). */
function timeOfDay(dark = 0) {
  try {
    const h = dateAt().getUTCHours();
    return h < 5 ? "night, small hours" : h < 7 ? "dawn" : h < 12 ? "morning" : h < 17 ? "afternoon" : h < 20 ? "evening" : "night";
  } catch { return dark > 0.6 ? "night" : dark > 0.3 ? "dusk" : "day"; }
}
export function baseLook(scene = canvas?.scene) {
  const era = isVictorian() ? "the Victorian era, 1880s; period dress, gaslight, nothing modern" : "the present day; contemporary clothes, cars, phones, electric light";
  const weather = scene?.weather ? String(CONFIG.weatherEffects?.[scene.weather]?.label ? game.i18n.localize(CONFIG.weatherEffects[scene.weather].label) : scene.weather) : "";
  const dark = scene?.environment?.darknessLevel ?? 0;
  return { era, setting: scene?.name ?? "", time_of_day: timeOfDay(dark), weather: weather || "clear", light: "", palette: "", lens: "anamorphic 35mm, gentle film grain" };
}
export const lookText = l => `World and look (identical in every shot): ${styleText()} Era: ${l.era}. Setting: ${l.setting}. Time: ${l.time_of_day}. Weather: ${l.weather}.${l.light ? ` Light: ${l.light}.` : ""}${l.palette ? ` Palette: ${l.palette}.` : ""} Lens: ${l.lens}.`;

/* ---------------- reference kits ---------------- */

const KIT_TASK = `# Task: describe a character, item or place for an AI film's reference sheet
From its game record (and its picture, when given), write how it looks on screen, for a photoreal film: concrete and visual, the same every time. A person: apparent age, build, face, hair, skin, distinguishing marks, clothes and accessories as they'd wear them in this world's era, how they move. An item: size, materials, colours, wear, how it's held. A place: layout, surfaces, light sources, colours, what makes it recognisable.
Also, for a person, six short lines in their own voice for voice samples (varied: calm, angry, afraid, amused, a whisper, a shout), 5 to 15 words each, nothing that names the game or its rules. No real-world politics.`;
const KIT_SCHEMA = { type: "object", additionalProperties: false, required: ["on_screen", "wardrobe", "voice_note", "sample_lines"],
  properties: { on_screen: { type: "string" }, wardrobe: { type: "string" }, voice_note: { type: "string" }, sample_lines: { type: "array", items: { type: "string" } } } };
const VIEWS = {
  person: [["1-front", "front view, head and shoulders, looking at the camera"], ["2-three-quarter", "three-quarter view from the left, waist up"],
    ["3-back", "full figure from behind, head to toe, back to the camera, the hair and the back of the clothes clearly shown"], ["4-full", "full figure standing, head to toe, relaxed stance"]],
  item: [["1-front", "front view, centred"], ["2-angle", "three-quarter angle"], ["3-detail", "close detail of its most distinctive part"], ["4-in-hand", "held in a hand, for scale"]],
  place: [["1-wide", "wide establishing shot at eye level from a three-quarter angle for depth, a wide lens for a big space or a tighter one for a room"],
    ["2-reverse", "the reverse angle: the camera stands at the far end and looks back toward where the reference image was taken from, so the walls and objects behind that viewpoint are now in front"],
    ["3-ground", "a low camera just above the floor in the middle of the space, looking along it, the ceiling and its lights high above"],
    ["4-detail", "a tight close-up of one distinctive object or surface in this place, filling most of the frame, the rest out of focus behind it"]]
};

/** A subject's kit (on the document's flag), or null. */
/**
 * A document's reference kit: kept in the Storyteller's notes (its look and voice are written from GM-only notes), which
 * players can't open in Foundry's interface (Foundry still sends that journal to their browsers, as every world document).
 */
export const kitOf = doc => (doc && game.user.isGM ? gmGet(`filmKit.${uuidKey(doc)}`) : null);

/**
 * The picture a place's kit starts from: the scene's mood picture (the eye-level painting shown above the map) when it
 * has one, else its map, read as a layout seen from above. { src, map } or null.
 */
export function placePicture(scene) {
  const mood = scene?.getFlag?.("mta20", "mood")?.src;
  if (mood && !/\.(webm|mp4|m4v|ogv)(\?|$)/i.test(mood)) return { src: mood, map: false };
  // v14 keeps the map on the scene's level; older scenes on the scene itself.
  const level = scene?.levels?.get?.(scene.initialLevel) ?? scene?.levels?.contents?.[0];
  const bg = scene?.levels ? level?.background?.src : scene?.background?.src;
  const src = bg || scene?.thumb;
  return src ? { src, map: true } : null;
}

/** Everything the scene says about how it looks: its description, the Scene Builder's brief and mood-picture prompt, its narration. */
export function placeRecord(scene) {
  const b = scene?.getFlag?.("mta20", "builder") ?? {};
  return [
    ["Description", strip(scene?.getFlag?.("mta20", "description") ?? scene?.description ?? "")],
    ["The Storyteller's brief", b.prompt], ["The mood picture shows", b.moodPrompt],
    ["Narration", strip(scene?.getFlag?.("mta20", "narration")?.text ?? "")]
  ].filter(([, t]) => String(t ?? "").trim()).map(([k, t]) => `${k}: ${String(t).trim()}`).join("\n");
}

/**
 * Make (or remake) a reference kit for an actor, item or scene.
 * @returns the kit { dir, images[], prompt, voices[], kind }
 */
export async function makeKit(doc, { look = baseLook(), voices = true, onStep = () => {} } = {}) {
  if (!aiReady()) throw new AiError("Set up the AI Assistant first.", { kind: "config" });
  if (!imagesReady() || !canUpload()) throw new AiError("Reference pictures need a picture provider (AI Assistant → Pictures) and permission to save files.", { kind: "config" });
  const kind = doc.documentName === "Scene" ? "place" : doc.documentName === "Item" ? "item" : "person";
  const dir = `${filmRoot()}/kits/${slug(doc.name)}`;
  const pic = kind === "place" ? placePicture(doc) : null;
  const src = kind === "place" ? pic?.src : doc.img;
  const fromMap = !!pic?.map;
  const ref = src && !/mystery-man|icons\/svg/.test(src) ? await asDataUrl(src).catch(() => null) : null;
  onStep(`${doc.name}: describing…`);
  const record = kind === "person" ? [doc.system?.identity?.concept, strip(doc.system?.biography), doc.system?.identity?.affiliation].filter(Boolean).join(". ")
    : kind === "item" ? strip(doc.system?.description)
    : placeRecord(doc);
  const res = await generateStructured({ system: [KIT_TASK], schema: KIT_SCHEMA, name: "film_reference", maxTokens: 1500, images: ref ? [ref] : [],
    context: `${lookText(look)}${fromMap ? "\n\nThe picture is the place's battle map, seen from above: read it as a floor plan (layout, furniture, fittings, materials, colours, light) and describe the place as someone standing in it would see it." : ""}\n\n<record kind="${kind}" name="${esc(doc.name)}">\n${cut(record, 3000) || "(no notes: go by the picture and the name)"}\n</record>`,
    prompt: `Describe ${doc.name} for the reference sheet.` });
  const d = res.data;
  const describe = `${doc.name}: ${d.on_screen}${d.wardrobe && kind === "person" ? ` Wearing: ${d.wardrobe}` : ""}`;
  const backdrop = kind === "place"
    ? `${lookText(look)} Clean empty location plate: no people, no silhouettes, no animals, no readable text, signs or logos.`
    : `Era: ${look.era}. A seamless light-grey studio backdrop, one hard directional key light from front-left with crisp shadows and deep falloff, nothing else in frame; natural skin texture, no retouching; no text, labels or captions.`;
  const images = [];
  for (const [file, view] of VIEWS[kind]) {
    onStep(`${doc.name}: ${view}…`);
    // "Reference sheet" makes image models draw a labelled sheet (a border, the name in print): ask for one photograph.
    const { images: out } = await generateImages({ prompt: `${kind === "place" ? styleText() : SHEET} One single full-bleed photograph, ${view}, the picture filling the whole frame edge to edge: no border, no white margin, no panel, no caption, no name, no lettering of any kind. ${kind === "person" ? "Use the reference image as the strict identity reference: bone structure, face shape, eyes, nose, mouth, hairline and proportions stay recognisably the same person. " : ""}${kind === "place" && file !== "1-wide" ? "A different camera position and framing from the reference image (do not copy its composition): " : ""}${fromMap ? "The reference image is this place's map seen from above: show the same place at eye level as a real location, keeping its layout, furniture, fittings, colours and light; not a map, not from above." : `The same ${kind === "place" ? "place" : kind === "item" ? "object" : "person"} as the reference image, identical ${kind === "person" ? "face, build, hair and clothes" : kind === "place" ? "layout, furniture, materials, colours and light" : "shape, materials and colours"}.`} ${describe}. ${backdrop}`,
      n: 1, aspect: kind === "place" ? "16:9" : kind === "person" && file === "4-full" ? "9:16" : "1:1", reference: ref, feature: "Films" });
    // Lossless: these are references for a video maker, every detail counts.
    if (out[0]) images.push(await saveFile(dir, `${file}.png`, await shrinkImage(out[0].src, { maxSide: 1280, type: "image/png" }), "image/png"));
  }
  const prompt = `${describe}\n\n${kind === "person" ? `Voice: ${d.voice_note}\n\n` : ""}Reference views: ${images.map(p => p.split("/").pop()).join(", ")}.\nLook: photoreal, ${look.era}.`;
  await saveFile(dir, "prompt.txt", prompt);
  const voiceFiles = [];
  if (kind === "person" && voices && anyVoiceReady() && d.sample_lines?.length) {
    const { profileFor } = await import("./npc-voice.mjs");
    const p = await profileFor(doc).catch(() => null);
    for (const [i, line] of d.sample_lines.slice(0, 6).entries()) {
      onStep(`${doc.name}: voice sample ${i + 1} of 6…`);
      try { const { blob, ext } = await speak(line, { provider: p?.provider, voice: p?.voice, notes: p?.notes, speed: p?.speed, feature: "Films" }); voiceFiles.push(await saveFile(dir, `voice-${i + 1}.${ext}`, blob)); }
      catch (err) { console.warn("mta20 | film voice sample", err); break; }
    }
    // One longer clip (the lines read together) for makers that learn a voice from 5-30 seconds (Kling's voice binding).
    if (voiceFiles.length) {
      onStep(`${doc.name}: voice profile…`);
      try { const { blob, ext } = await speak(d.sample_lines.slice(0, 6).join(" … "), { provider: p?.provider, voice: p?.voice, notes: p?.notes, speed: p?.speed, feature: "Films" }); voiceFiles.push(await saveFile(dir, `voice-profile.${ext}`, blob)); }
      catch (err) { console.warn("mta20 | film voice profile", err); }
    }
    if (voiceFiles.length) await saveFile(dir, "voice.txt", `${doc.name}'s voice: ${d.voice_note}\n\n${d.sample_lines.slice(0, voiceFiles.length).map((l, i) => `voice-${i + 1}: ${l}`).join("\n")}\n`);
  }
  const kit = { kind, dir, images, prompt: describe, voices: voiceFiles, voiceNote: d.voice_note ?? "", made: Date.now() };
  await gmSet(`filmKit.${uuidKey(doc)}`, kit);
  return kit;
}

/* ---------------- a fight's film ---------------- */

/** What a fight left in chat (attacks, rolls, damage, magick, narration, lines), as text. */
export function fightLog({ from, to }) {
  return game.messages.contents.filter(m => (m.timestamp ?? 0) >= from && (m.timestamp ?? 0) <= to + 2000)
    .map(m => { const who = m.speaker?.alias || game.actors.get(m.speaker?.actor)?.name || m.author?.name || ""; const t = strip(`${m.flavor ?? ""} ${m.content ?? ""}`); return t ? `${who}: ${cut(t, 500)}` : ""; })
    .filter(Boolean).join("\n").slice(-24000);
}

/** The adventure a scene belongs to: its Scenes folder's name, else the one running now. */
export async function storyOf(scene) {
  const A = await import("./adventures.mjs");
  const names = new Set([scene?.folder?.name, scene?.folder?.folder?.name].filter(Boolean));
  const own = A.adventures().find(f => names.has(f.name));
  if (own) return own;
  return A.adventures().filter(f => A.advFlag(f).status === "running").sort((a, b) => (A.advFlag(b).startedAt ?? 0) - (A.advFlag(a).startedAt ?? 0))[0] ?? null;
}

const FILM_TASK = `# Task: a film of a fight from a Mage: The Ascension game, as shots for an AI video maker
You turn the log of a fight into a short cinematic film: 10 to 20 shots of 2 to 8 seconds each (the exchanges short, the held moments longer), in order, that tell the fight as it happened (who did what, in turn; hits, misses, botches, magick and its cost), seamlessly, like an action film. Vary the camera: establishing wide, tracking, low angle, over the shoulder, close-ups on decisive moments, slow motion for the biggest hit or a botch, a closing shot.`;
const STORY_TASK = (form, n = 1) => `# Task: a ${form === "trailer" ? "trailer" : "film episode"} of ${n > 1 ? `a story arc of ${n} adventures` : "an adventure"} from a Mage: The Ascension chronicle, as shots for an AI video maker
You turn what the group played (the session recaps win over the plan; the book chapter and the outcome tell how it went) into ${form === "trailer"
  ? (n > 1 ? `a 90 to 120 second trailer for the whole arc: 12 to 20 shots of 3 to 8 seconds, cut for intrigue: the hook of the first adventure, the threads that carry from one adventure to the next (the villain who got away, a debt, a place that keeps coming back), rising stakes across all ${n}, glimpses of each one's key moment, a final beat that leaves it open; never give away how the latest one ends. A narrator's voiceover can carry it in a few short lines.` : "a 60 to 90 second trailer: 8 to 14 shots of 3 to 8 seconds, cut for intrigue: the hook, rising stakes, glimpses of the key moments and people, a final beat that leaves it open; never give away the ending. A narrator's voiceover can carry it in a few short lines.")
  : (n > 1 ? `one episode per adventure, the ${n} in story order (the adventures are given oldest first): 8 to 12 shots of 4 to 10 seconds each, ${Math.min(36, n * 12)} at most in all; each episode opens on its first place and its title in the shot's title ("1. <adventure>: …"), tells its key beats, turning points and how it ended, and hands its loose thread to the next. A narrator's voiceover bridges the episodes, sparingly.` : "an episode that tells the adventure scene by scene: 14 to 24 shots of 4 to 10 seconds, in story order, each scene's key beat, the turning points and how it ended. A narrator's voiceover can bridge scenes, sparingly.")}
Vary the camera with intent (establishing wides for each place, close-ups for revelations, movement for action).`;
/** How a film moves as a whole: the craft of a good flow, for fights, trailers and episodes alike. */
export const FLOW = `# Flow: how the film moves as a whole
- Open on the hook. The first shot is the most arresting moment you have (a blow landing, a face lit by magick, a line that stops the room), not a slow establishing shot; show where we are right after, quickly.
- Shape it: setup, escalation, a turn, a short release. Each exchange is bigger than the one before; the turn is the surprise (a botch, magick slipping, the enemy getting back up, a secret said aloud).
- Rhythm. Alternate size and pace (tight, wide, tight; fast, fast, hold). When it is fighting, something lands every one or two seconds; after the biggest blow, one held breath before the next push.
- Contrast. Put opposites side by side: stillness before violence, a calm face in chaos, silence before the score hits, warm light against cold.
- Carry the energy across every cut. Each shot ends on a movement, a flash, dust or debris crossing the lens, or a look out of frame, and the next picks it up; match light or shape across a cut; keep the direction of travel and who stands on which side.
- Let sound shape it: the score drops out while someone gathers power and returns on the release; a line may run over a cut.
- End on a turn, not a fade: a look, a line, a door, a question left open. A trailer never resolves.
- Cut what drags: no shot that only repeats what the last one showed.`;
const SHOT_RULES = `- look: the one world every shot shares (era, setting, time of day, weather, light, palette, lens), consistent with the characters (their era and dress) and the places.
- Each shot: camera (ONE named move, from a start framing to an end framing, with the lens: e.g. "slow push in from a waist-up two-shot to a close-up on Sera, 35mm"; moves: static, push in, pull out, truck left/right, pan, tilt, crane up/down, orbit, handheld follow; never two moves at once), action (what happens, concretely and visually, in one sentence), beats (2 or 3 timed beats that fill the shot's seconds, e.g. "0-2s", "2-5s": each one visible physical action with its cause and effect: the swing, the contact, the reaction; never "they fight"), blocking (who is where in frame and which way they face, e.g. "Sera frame left facing right, the Thug frame right"; keep sides consistent from shot to shot, the 180-degree rule, unless a shot shows them crossing), subjects (names exactly as given, only who's in frame), place, dialogue (lines the characters say, in character, short; from the sources where they have them), narration (the narrator's voiceover over this shot, or empty), sfx (sound effects), music (the score at that moment), transition into the next shot, seconds.
- kind: what sort of shot it is, and write it the way that sort of shot is written:
  - establishing: the place first (people small or absent), a three-quarter view for depth, a wide lens for a big space and a tighter one for a room.
  - dialogue: the lines word for word (never paraphrased in the action); camera RULES rather than a shot plan (stay on one side of the line, each person in front of their own wall, the camera converging slowly as it heats); what each person wants FROM THE OTHER and the pauses between lines; nothing on the set that would distract (a glass that could fall); when a conversation runs over a cut, the next shot opens by repeating the last few words of the line before, so the edit can overlap.
  - fight: a list of moves in order: who stands where, each move (which limb, which target, where the feet land), how the one hit goes down and which way; the medium shows the move, the close-up sells the contact; a small stage around one landmark; end on movement so the next shot can cut on it.
  - crowd: the hero against the crowd; every extra visible has a job of their own (dancing, drinking, arguing, never in sync); nobody looks into the lens.
  - reveal: a change or a surprise; hide the change behind something in the foreground (a back, a door, a pillar), state the order of events exactly, and give sizes for anything small.
  - action: a chase, a spell, a fall: one clear line of motion across the frame, cause before effect.
  - quiet: a held moment: one small action, the breath, the eyes; the camera barely moves.
- story: one plain sentence of what happens in this shot and why, as a viewer who has seen nothing else would need it: who does what to whom, by name (e.g. "The Thug swings a pool cue at Sera; she ducks under it and stabs him in the side"). The video maker sees each clip on its own, so never rely on an earlier shot to explain this one. When someone speaks, the story, action and beats say only that they say their line ("Pip shouts her warning"), never its words or a paraphrase of them: the video maker speaks any words it reads as speech, so a paraphrase comes out as a second line.
- Name the person in every sentence that has an action ("the Thug", "Sera"); never "he", "she", "her knife" or "they": the video maker can't tell who is meant and gives the action to whoever is nearest.
- result: how the shot ends, as the viewer sees it: the visible effect on whoever the action lands on, held a moment (e.g. "the Bouncer is thrown back into the door frame and slides down it, stunned"), and who caused it still in frame where they can be; for a quiet or dialogue shot, the last look or reaction. Never just the moment of contact.
- props: every object a person holds or uses in the shot, with whose hand holds it, e.g. "a pool cue in the Thug's right hand", "a folding knife in Sera's left hand". List only what is already held (or worn) at the shot's first frame; something drawn or picked up during the shot is not listed here: the story and beats say who takes it and from where ("Sera draws a folding knife from her laundry bag"), and the next shot lists it. Nothing appears from nowhere. Name the object plainly, the same words every shot (a pool cue stays "a pool cue").
- Magick and other effects: say exactly where it comes from, the path it takes and where it stops (e.g. "blue sparks jump from the dryer's glass door to the next dryer's door, machine to machine along the row"), and that no one shoots it from their hands unless that is the effect. Spectacle never replaces the story: someone does something, something happens because of it.
- first_frame: what the shot's very first frame shows, exactly (who is where, facing which way, already doing what): it picks up exactly where the previous shot left them.
- acting: for each person in frame, what they want FROM THE OTHER person in this moment and how it shows (the eyes, the jaw, the breath, the hands), small and readable; eyes always engaged, never glassy.
- physics: the weight of what happens: contact, impact, what moves and how far, what breaks and stays broken; nothing floats.
- Movement: in every shot someone moves with intent and energy (a lunge, a slam, a dive, a recoil, a turn on the heel), written as verbs with direction and speed; "stands", "stays", "waits" or "watches" is never a shot's whole action, and the beats say what each body does. Action, fight and reveal shots use a moving camera (handheld follow, fast push in, tracking, whip pan, crash zoom), never static; save static for quiet and dialogue shots.
- Eyelines: each person looks at whoever they are acting on or reacting to (the caster at their target, the fighter at their opponent) and keeps looking through the shot, saying so in the beats ("Pip's eyes stay on the Bouncer"); nobody looks into the lens or smiles at it.
- Keep the cause in the picture: when someone's action or magick drives what happens, they stay in frame as it lands (in the foreground, over their shoulder, or at the edge of frame) and are in the shot's subjects, so the viewer sees who did it and where everyone stands.
- One space: shots in the same place keep its layout (where its doors, rows of machines and furniture are). Say in the camera or blocking which way the camera faces in the place (e.g. "facing the service door at the back, the dryer row along the left"), and keep each fixed thing on the same side as the camera turns.
- A hit, a spell or any blow shows its effect in the same shot, on screen: the contact, the body going, the beat after. Never end a shot on the moment of contact (the next shot may be made separately and never seen with this one); give the shot the seconds it needs.
- Every hit has four parts, in order: contact (the fist, foot or blade arrives and stops on the target), the body goes (the head whips along the blow's line, the body and feet follow), a beat (eyes shut, mouth open), the return (the eyes find the other, the face sets, the next move). Big blows load visibly first; a trained fighter's strikes start from where the hands already rest.
- Light stays the location's own light (its lamps, windows and fires); add only light the action makes (a spell, a muzzle flash).
- Fights are choreographed like a stunt team's: one clear exchange per shot, at most two people acting at once, real weight and momentum, impacts landing on a body part, reactions after contact; wide shots for geography, close-ups for impact. Characters keep their exact faces, hair and clothes from shot to shot; no one appears who isn't in subjects.
- music: a brief for the score (mood, tempo, instruments, where it rises and falls).
- Magick looks like the characters' style (a Hermetic's sigils, a technomancer's devices), coincidental magick looks like luck, vulgar magick is spectacular; Paradox shows as reality pushing back.
- Photoreal. No gore beyond what the sources say; no real-world politics; nothing that names the game or its rules on screen.`;
/** The shot list's shape; `places` names the places a shot can be in (a story), or a yes/no (a fight). */
const filmSchema = places => ({ type: "object", additionalProperties: false, required: ["title", "logline", "look", "music", "shots"],
  properties: {
    title: { type: "string" }, logline: { type: "string" },
    look: { type: "object", additionalProperties: false, required: ["era", "setting", "time_of_day", "weather", "light", "palette", "lens"],
      properties: { era: { type: "string" }, setting: { type: "string" }, time_of_day: { type: "string" }, weather: { type: "string" }, light: { type: "string" }, palette: { type: "string" }, lens: { type: "string" } } },
    music: { type: "string" },
    shots: { type: "array", items: { type: "object", additionalProperties: false, required: ["title", "seconds", "kind", "story", "result", "props", "camera", "action", "beats", "blocking", "first_frame", "acting", "physics", "subjects", "place", "dialogue", "narration", "sfx", "music", "transition"],
      properties: { title: { type: "string" }, seconds: { type: "integer" }, story: { type: "string" }, result: { type: "string" }, props: { type: "array", items: { type: "string" } }, camera: { type: "string" }, action: { type: "string" },
        beats: { type: "array", items: { type: "object", additionalProperties: false, required: ["at", "what"], properties: { at: { type: "string" }, what: { type: "string" } } } },
        kind: { type: "string", enum: ["establishing", "dialogue", "fight", "crowd", "reveal", "action", "quiet"] }, blocking: { type: "string" }, first_frame: { type: "string" }, acting: { type: "string" }, physics: { type: "string" }, subjects: { type: "array", items: { type: "string" } },
        place: places ? { type: "string", enum: [...new Set(["", ...places])] } : { type: "boolean" },
        dialogue: { type: "array", items: { type: "object", additionalProperties: false, required: ["speaker", "line", "delivery"], properties: { speaker: { type: "string" }, line: { type: "string" }, delivery: { type: "string" } } } },
        narration: { type: "string" }, sfx: { type: "string" }, music: { type: "string" }, transition: { type: "string" } } } }
  } });

/** The references for a shot, within the video maker's limit: two views of each person, then the place, then more views. */
function shotRefs(shot, kits, placeKit, prof = filmProfile()) {
  const out = [], people = shot.subjects.map(n => kits.get(n)).filter(Boolean), first = Math.min(2, prof.views);
  for (const k of people) out.push(...k.images.slice(0, first));
  if (placeKit) out.push(...placeKit.images.slice(0, first));
  for (const k of people) out.push(...k.images.slice(first, prof.views));
  return [...new Set(out)].slice(0, prof.maxRefs);
}

/**
 * The prompt to paste, in labelled sections (the order video models weigh them): what the references control, the first
 * frame and blocking, the camera, the action beat by beat, the acting, the physics, the exact dialogue, the light and
 * sound, the look, and what must hold. Cut down, least needed first, to the maker's prompt limit.
 */
function shotPrompt(s, { look, local, placeKit, placeName, prof }) {
  const spoken = prof.voice !== "none";
  const has = t => String(t ?? "").trim();
  const subj = s.subjects.filter(Boolean);
  const idOf = nm => elementId(nm, local.get(nm)?.kind ?? "person");
  const placeId = placeKit ? elementId(placeName, "place") : "";
  const refs = full => [
    ...subj.map(nm => `${idOf(nm)} = ${nm}: face, hair, build and clothes 100% as the reference${full && local.get(nm)?.prompt ? ` (${cutWord(local.get(nm).prompt.replace(/^[^:]*:\s*/, ""), 260)})` : ""}; pose, framing and light come from this prompt.`),
    placeKit ? `${placeId} = ${placeName}: layout, furniture, materials and light as the reference${full ? ` (${cutWord(placeKit.prompt.replace(/^[^:]*:\s*/, ""), 300)})` : ""}; its camera angle is not inherited.` : placeName ? `Location: ${placeName}.` : ""
  ].filter(Boolean);
  const beats = (s.beats ?? []).filter(b => has(b?.what)).map(b => `${b.at ? `${b.at}: ` : ""}${b.what}`);
  const lines = s.dialogue?.length
    ? (spoken ? s.dialogue.map(l => `${l.speaker} (${l.delivery}): "${l.line}"`) : [`${[...new Set(s.dialogue.map(l => l.speaker))].join(" and ")} speak (mouths moving, no audio).`]) : [];
  const vo = spoken && has(s.narration) ? `Voiceover (narrator): "${s.narration}"` : "";
  const shortLook = `Look: ${STYLE_SHORT[filmStyle()]}. ${look.era}; ${look.setting}; ${look.time_of_day}.`;
  const sec = (h, body) => (Array.isArray(body) ? body.filter(Boolean).length : has(body)) ? `${h}: ${Array.isArray(body) ? body.filter(Boolean).join(" ") : body}` : "";
  // The recipe for this kind of shot, as the film workflow writes them.
  const RECIPE = {
    establishing: "The place is the subject: hold it long enough to read the layout and the light.",
    dialogue: "Camera rules, not a shot plan: stay on one side of the line, each person in front of their own wall, the camera converging slowly as it heats; leave the pauses between lines.",
    fight: "Each move lands on its named target and stops there; the body goes with the blow, the feet follow, a beat, then the return. Medium for the move, close for the contact; end on movement.",
    crowd: "Every extra has a job of their own (dancing, drinking, talking), none in sync, nobody looking into the lens; the hero is the one thing in the room that isn't partying.",
    reveal: "The change happens hidden behind the foreground; events in exactly this order; small things at their stated size.",
    action: "One clear line of motion across the frame; cause before effect; real weight, nothing floats.",
    quiet: "One small action held: the breath, the eyes, the hands; the camera barely moves."
  };
  const recipe = RECIPE[s.kind] ?? "";
  const must = `Exactly ${subj.length || "no"} named ${subj.length === 1 ? "person" : "people"}${subj.length ? ` (${subj.join(", ")})` : ""}, no one else; faces, hair and clothes unchanged from the references in every frame; only the objects named, in the hands named; the events in exactly the order written, nothing added; no words spoken but the lines in quotes; the shot ends on the result of its action, never on the moment of contact${lines.length && spoken ? "; each line spoken exactly as written, complete to its last word" : ""}; no text or subtitles.`;
  // Levels drop or shorten the least needed sections first.
  const levels = [
    { refsFull: true, acting: true, physics: true, look: lookText(look), sfx: true, music: true },
    { refsFull: true, acting: true, physics: true, look: lookText(look), sfx: true, music: false },
    { refsFull: false, acting: true, physics: true, look: lookText(look), sfx: false, music: false },
    { refsFull: false, acting: true, physics: false, look: lookText(look), sfx: false, music: false },
    { refsFull: false, acting: false, physics: false, look: shortLook, sfx: false, music: false }
  ];
  const props = (s.props ?? []).map(p => String(p).trim()).filter(Boolean);
  const build = L => [
    has(s.story) ? `STORY: ${String(s.story).trim()}` : "",
    `${s.camera}${subj.length ? ` on ${subj.join(" and ")}` : ""}. ${beats.length ? beats.join(" ") : s.action}${has(s.result) ? ` Ends: ${String(s.result).trim().replace(/[.\s]*$/, "")}.` : ""}`,
    sec("FIRST FRAME", [s.first_frame, s.blocking ? `Blocking: ${String(s.blocking).replace(/[.\s]+$/, "")}.` : "", props.length ? `In hand from the first frame: ${props.join("; ")}.` : ""]),
    recipe ? sec(`${String(s.kind).toUpperCase()} SHOT`, recipe) : "",
    sec("REFERENCES", refs(L.refsFull)),
    L.acting ? sec("ACTING", s.acting) : "",
    L.physics ? sec("PHYSICS", s.physics) : "",
    sec("DIALOGUE", [...lines, vo]),
    sec("LIGHT", `the location's own light${look.light ? ` (${look.light})` : ""}, nothing added but what the action makes.`),
    L.sfx ? sec("SOUND", s.sfx) : "", L.music ? `Music: ${s.music}` : "",
    L.look,
    sec("MUST HOLD", must)
  ].filter(Boolean).join("\n");
  if (!prof.promptMax) return build(levels[0]);
  for (const L of levels) { const t = build(L); if (t.length <= prof.promptMax) return t; }
  return cutWord(build(levels.at(-1)), prof.promptMax);
}

/**
 * A character's kit from before voice profiles (1.8.97 and earlier) has the six samples but no voice-profile clip, the
 * one Kling binds: speak the samples (from voice.txt) as one clip in their game voice and add it to the kit.
 */
export async function ensureVoiceProfile(doc, k, { onStep = () => {} } = {}) {
  if (k?.kind !== "person" || !k.voices?.length || k.voices.some(p => /voice-profile/.test(p)) || !anyVoiceReady()) return k;
  try {
    const txt = await (await fetch(`${k.dir}/voice.txt`)).text();
    const lines = [...txt.matchAll(/^voice-\d+:\s*(.+)$/gm)].map(m => m[1].trim()).filter(Boolean);
    if (!lines.length) return k;
    onStep(`${doc.name}: voice profile…`);
    const { profileFor } = await import("./npc-voice.mjs");
    const p = await profileFor(doc).catch(() => null);
    const { blob, ext } = await speak(lines.slice(0, 6).join(" … "), { provider: p?.provider, voice: p?.voice, notes: p?.notes, speed: p?.speed, feature: "Films" });
    const path = await saveFile(k.dir, `voice-profile.${ext}`, blob);
    const kit = { ...k, voices: [...k.voices, path] };
    await gmSet(`filmKit.${uuidKey(doc)}`, kit);
    return kit;
  } catch (err) { console.warn("mta20 | voice profile for an older kit", err); return k; }
}

/** A picture as a PNG (already one: as it is). Lossless, so nothing more is lost on the way. */
async function asPng(blob) {
  if (/png/i.test(blob.type)) return blob;
  const bmp = await createImageBitmap(blob);
  const c = document.createElement("canvas"); c.width = bmp.width; c.height = bmp.height;
  c.getContext("2d").drawImage(bmp, 0, 0); bmp.close?.();
  return new Promise(r => c.toBlob(b => r(b ?? blob), "image/png"));
}

/** Kits for actors and scenes, made where missing (when asked). */
async function kitsFor(docs, { look, makeKits, voices, onStep }) {
  const out = new Map();
  for (const d of docs) {
    let k = kitOf(d);
    if (k && voices) k = await ensureVoiceProfile(d, k, { onStep });
    const hasPicture = d.documentName === "Scene" ? !!placePicture(d) : true;
    if (!k && makeKits && hasPicture) { try { k = await makeKit(d, { look, voices, onStep }); } catch (err) { if (err?.kind === "config") throw err; console.warn("mta20 | kit", err); } }
    if (k) out.set(d.name, k);
  }
  return out;
}

/**
 * Write a film kit to `dir`: the subjects' and places' references copied in, a prompt file per shot (with its lines and
 * voiceover spoken), script.md, music.txt, README.txt, and a Films journal. Returns { dir, title, shots, journal }.
 */
async function writeFilmKit({ dir, f, look, actors, kits, placeKits, sceneOf, voices, header, onStep }) {
  const prof = filmProfile();
  const copy = async (k, name) => {
    const out = [];
    // As PNG: lossless, and every video maker takes it (Kling, for one, refuses WebP).
    for (const p of k.images.slice(0, prof.views)) { onStep(`Copying ${name}'s references…`); out.push(await saveFile(`${dir}/subjects/${slug(name)}`, p.split("/").pop().replace(/\.\w+$/, ".png"), await asPng(await (await fetch(p)).blob()), "image/png")); }
    for (const p of k.voices ?? []) out.push(await saveFile(`${dir}/voices/${slug(name)}`, p.split("/").pop(), await (await fetch(p)).blob()));
    await saveFile(`${dir}/subjects/${slug(name)}`, "prompt.txt", `Element id: ${elementId(name, k.kind)}\n\n${k.prompt}\n\n${lookText(look)}`);
    if (k.kind === "person") await saveFile(`${dir}/subjects/${slug(name)}`, "element-video.txt", elementVideoPrompt(name, k, look));
    return { ...k, images: out.filter(p => /\.(webp|png|jpe?g)$/i.test(p)), voices: out.filter(p => /\.(mp3|wav|ogg)$/i.test(p)) };
  };
  const local = new Map(), places = new Map();
  for (const [n, k] of kits) local.set(n, await copy(k, n));
  for (const [n, k] of placeKits) places.set(n, await copy(k, n));
  const rel = p => p.slice(dir.length + 1);
  const { profileFor } = await import("./npc-voice.mjs");
  const say = async (text, { actor = null, delivery = "", file }) => {
    const p = actor ? await profileFor(actor).catch(() => null) : null;
    const { blob, ext } = await speak(text, { provider: p?.provider, voice: p?.voice, notes: [p?.notes, delivery].filter(Boolean).join("; "), speed: p?.speed, feature: "Films" });
    return saveFile(`${dir}/shots`, `${file}.${ext}`, blob);
  };
  const shots = [];
  for (const [i, s] of (f.shots ?? []).entries()) {
    const n = String(i + 1).padStart(2, "0");
    const placeName = sceneOf(s), placeKit = placeName ? places.get(placeName) : null;
    const refs = shotRefs(s, local, placeKit, prof);
    const len = snapLength(s.seconds, prof.lengths);
    const audio = [];
    if (voices && anyVoiceReady()) {
      for (const [j, l] of (s.dialogue ?? []).entries()) {
        onStep(`Shot ${n}: ${l.speaker}'s line…`);
        try { audio.push(await say(l.line, { actor: actors.find(a => a.name === l.speaker), delivery: l.delivery, file: `${n}-${j + 1}-${slug(l.speaker)}` })); } catch (err) { console.warn("mta20 | film line", err); }
      }
      if (String(s.narration ?? "").trim()) { onStep(`Shot ${n}: the voiceover…`); try { audio.push(await say(s.narration, { delivery: "a film trailer's narrator", file: `${n}-voiceover` })); } catch (err) { console.warn("mta20 | voiceover", err); } }
    }
    const prompt = shotPrompt(s, { look, local, placeKit, placeName, prof });
    const elements = [...s.subjects.filter(nm => local.has(nm)).map(nm => `  ${nm}  (subjects/${slug(nm)}/)  as ${elementId(nm, local.get(nm)?.kind)}`), ...(placeKit ? [`  ${placeName}  (subjects/${slug(placeName)}/)  as ${elementId(placeName, "place")}`] : [])].slice(0, prof.maxRefs);
    const audioHead = { lipsync: "Audio, the lines in the characters' game voices (Lip Sync the take to these for their own voices):", bind: "Audio (the lines in the characters' game voices; for the edit, if the maker's bound voices miss):", attach: "Attach this audio:", none: "Audio, to lay over the take in an editor:" }[prof.voice];
    const text = [`SHOT ${n} of ${f.shots.length}: ${s.title}`, `Length: ${len.sec} s${len.sec !== len.wanted ? ` (the shot wants ${len.wanted})` : ""}`, "§",
      START_NOTE, `PROMPT (paste this${prof.promptMax ? `; ${prompt.length} of ${prof.promptMax} characters` : ""}):`, prompt, "§",
      "ATTACH",
      prof.grouping === "elements"
        ? `Elements to use (${elements.length}, of the ${prof.maxRefs} allowed; each made once in ${prof.key === "kling" ? "Kling (Assets → Element)" : prof.label} from subjects/<name>/, the first view as the main image):\n${elements.join("\n") || "  (none)"}`
        : `Attach these references (${refs.length}, of the ${prof.maxRefs} allowed):\n${refs.map(p => `  ${rel(p)}`).join("\n") || "  (none)"}`,
      audio.length ? `${audioHead}\n${audio.map(p => `  ${rel(p)}`).join("\n")}` : "", "§",
      "NOTES",
      prof.voice === "none" && s.dialogue?.length ? `Dialogue:\n${s.dialogue.map(l => `  ${l.speaker} (${l.delivery}): "${l.line}"`).join("\n")}` : "",
      prof.voice === "none" && String(s.narration ?? "").trim() ? `Voiceover (narrator): "${s.narration}"` : "",
      prof.promptMax && !prompt.includes("Sound effects:") ? `Sound effects: ${s.sfx}` : "",
      prof.promptMax && !prompt.includes("Music:") ? `Music: ${s.music}` : "",
      `Transition: ${s.transition}`].filter(x => x !== "").join("\n").replace(/^§$/gm, "").replace(/\n{3,}/g, "\n\n");
    await saveFile(`${dir}/shots`, `${n}.txt`, text);
    shots.push({ n, ...s, seconds: len.sec, wanted: len.wanted, place: placeName, refs: refs.map(rel), audio: audio.map(rel) });
  }
  onStep("Writing the script…");
  const total = shots.reduce((t, s) => t + (Number(s.seconds) || 0), 0);
  const script = [`# ${f.title}`, "", `*${f.logline}*`, "", `*${START_NOTE}*`, "", `${header} · ${fmt()} · ${shots.length} shots, about ${total} s`, "", `**Look.** ${lookText(look)}`, "", `**Music.** ${f.music}`, "",
    ...shots.map(s => `## ${s.n}. ${s.title} (${s.seconds} s)\n**Camera:** ${s.camera}${s.place ? ` · *${s.place}*` : ""}\n\n${s.action}${s.beats?.length ? `\n\n${s.beats.map(b => `- *${b.at}* ${b.what}`).join("\n")}` : ""}${s.blocking ? `\n\n*Blocking:* ${s.blocking}` : ""}\n\n${s.dialogue?.length ? s.dialogue.map(l => `> **${l.speaker}** (${l.delivery}): ${l.line}`).join("\n") + "\n\n" : ""}${String(s.narration ?? "").trim() ? `> *Voiceover:* ${s.narration}\n\n` : ""}*Sound:* ${s.sfx} · *Music:* ${s.music} · *Then:* ${s.transition}\n`)].join("\n");
  await saveFile(dir, "script.md", script, "text/markdown");
  // The score as a map, second by second: each section where its shot sits in the cut.
  const mmss = t => `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, "0")}`;
  let at = 0;
  const map = shots.map(s => { const a = at; at += Number(s.seconds) || 0; return `${mmss(a)}–${mmss(at)}  (shot ${s.n}, ${s.kind ?? "shot"})  ${s.music}`; });
  await saveFile(dir, "music.txt", `${f.title}: the score, as a map\n\n${f.music}\n\n${map.join("\n")}\n\nTotal ${mmss(at)}. If a track comes back longer, move each section onto its time here rather than cutting the picture.\n`);
  // Clips: consecutive shots in one generation, where the maker makes several shots at once.
  if (prof.clipMax > 0) await writeClips({ dir, shots, look, local, places, prof, rel });
  await saveFile(dir, "README.txt", readmeFor(prof, f.title, shots.length));
  const jf = game.folders.find(x => x.type === "JournalEntry" && x.name === "Films") ?? await Folder.implementation.create({ name: "Films", type: "JournalEntry", color: "#3a1d5e" });
  const journal = await JournalEntry.implementation.create({ name: `Film: ${f.title}`, folder: jf.id, ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE }, flags: { mta20: { film: { dir, from: header } } },
    pages: [{ name: "Storyboard", type: "text", text: { content: `<p><b>Folder:</b> <code>Data/${esc(dir)}</code></p><p><em>${esc(f.logline)}</em></p><p>${esc(lookText(look))}</p>${shots.map(s => `<h3>${s.n}. ${esc(s.title)} (${s.seconds} s)</h3><p><b>${esc(s.camera)}</b>${s.place ? ` · <em>${esc(s.place)}</em>` : ""}</p><p>${esc(s.action)}</p>${s.dialogue?.length ? `<blockquote>${s.dialogue.map(l => `<p><b>${esc(l.speaker)}</b>: ${esc(l.line)}</p>`).join("")}</blockquote>` : ""}${String(s.narration ?? "").trim() ? `<p><em>Voiceover: ${esc(s.narration)}</em></p>` : ""}`).join("")}` } }] });
  return { dir, title: f.title, shots, journal };
}

const mergeLook = (base, l) => ({ ...base, ...Object.fromEntries(Object.entries(l ?? {}).filter(([, v]) => String(v ?? "").trim())) });

/**
 * Write a fight's film kit. `fight`: { name, scene (id), actors (uuids), from, to } (from the end-of-combat card).
 * @returns { dir, title, shots, journal }
 */
export async function makeFightFilm(fight, { story = null, makeKits = true, voices = true, onStep = () => {} } = {}) {
  if (!aiReady()) throw new AiError("Set up the AI Assistant first.", { kind: "config" });
  const scene = game.scenes.get(fight.scene) ?? canvas?.scene;
  const actors = (fight.actors ?? []).map(u => fromUuidSync(u)).filter(Boolean);
  const look0 = baseLook(scene);
  const kits = await kitsFor(actors, { look: look0, makeKits, voices, onStep });
  const placeKits = scene ? await kitsFor([scene], { look: look0, makeKits, voices: false, onStep }) : new Map();
  onStep("Writing the shot list…");
  const cast = actors.map(a => `- ${a.name}: ${kitOf(a)?.prompt ?? a.system?.identity?.concept ?? ""}`).join("\n");
  const narration = placeRecord(scene);
  const res = await generateStructured({ system: [`${FILM_TASK}\n${FLOW}\n${SHOT_RULES}`], schema: filmSchema(null), name: "fight_film", maxTokens: 9000,
    context: [`The scene: ${scene?.name ?? "unknown"}${narration ? `\n${cut(narration, 2000)}` : ""}\n${lookText(look0)}`, `<cast>\n${cast}\n</cast>`, `<fight_log>\n${fightLog(fight)}\n</fight_log>`].join("\n\n"),
    prompt: `Make the film of this fight. Subjects must be named exactly: ${actors.map(a => a.name).join(", ")}.` });
  const f = res.data;
  const storyFolder = story ?? await storyOf(scene);
  const dir = `${filmRoot()}/${storyFolder ? slug(storyFolder.name) : "other"}/${slug(f.title || fight.name)}-${Date.now().toString(36)}`;
  return writeFilmKit({ dir, f, look: mergeLook(look0, f.look), actors, kits, placeKits, sceneOf: s => (s.place === true && scene ? scene.name : ""), voices,
    header: `${fight.name}${storyFolder ? ` · ${storyFolder.name}` : ""}`, onStep });
}

/* ---------------- an adventure's film ---------------- */

/** The adventures a story film can reach back through: this one and those it followed, oldest first (as the book climbs it). */
export async function storyChain(folder) { return (await import("./book.mjs")).chainOf(folder); }

/**
 * What an adventure (and, with `back`, the adventures it followed, up to `back` of them; Infinity for all, back to the
 * first seed) is made of, for its film: sources per adventure (oldest first), the cast (its NPCs and the player
 * characters it names, across them all), its places.
 */
export async function storySources(folder, { back = 0 } = {}) {
  const A = await import("./adventures.mjs");
  const { chronicle } = await import("./chronicle.mjs");
  const { namesOf } = await import("./voice-input.mjs");
  const full = await storyChain(folder);
  const chain = full.slice(Math.max(0, full.length - 1 - (Number.isFinite(back) ? Math.max(0, back) : full.length)));
  const n = chain.length, share = x => Math.max(2500, Math.floor(x / n));
  const text = j => strip(j.pages.contents.map(p => p.text?.content ?? "").join(" "));
  const one = f => {
    const plan = A.journalsIn(f).filter(j => !j.getFlag("mta20", "adventureOutcome")).map(j => `<journal name="${esc(j.name)}">\n${cut(text(j), 5000)}\n</journal>`).join("\n").slice(0, share(12000));
    const recaps = A.adventureRecaps(f).map(j => `## ${j.name}\n${cut(text(j), 5000)}`).join("\n\n").slice(0, share(16000));
    const outcome = A.outcomeJournal(f) ? cut(text(A.outcomeJournal(f)), share(4000)) : "";
    const book = game.journal.find(j => (j.getFlag("mta20", "book")?.chapters ?? []).some(c => c.folder === f.id));
    const chapter = book ? (() => { const c = book.getFlag("mta20", "book").chapters.find(x => x.folder === f.id); return cut(text({ pages: { contents: [book.pages.get(c.page)].filter(Boolean) } }), share(9000)); })() : "";
    return { folder: f, plan, recaps, outcome, chapter };
  };
  const parts = chain.map(one);
  // One adventure: its sources as before. An arc: each adventure's sources inside its own tag, oldest first.
  const join = k => n === 1 ? parts[0][k] : parts.map((x, i) => x[k] ? `<adventure n="${i + 1}" name="${esc(x.folder.name)}">\n${x[k]}\n</adventure>` : "").filter(Boolean).join("\n");
  const plan = join("plan"), recaps = join("recaps"), outcome = join("outcome"), chapter = join("chapter");
  const all = `${plan} ${recaps} ${outcome} ${chapter}`.toLowerCase();
  const pcs = game.actors.filter(a => a.hasPlayerOwner && namesOf(a.name).some(nm => nm.length >= 3 && all.includes(nm.toLowerCase())));
  // NPCs from the latest adventure first, then the ones before it.
  const npcs = [...chain].reverse().flatMap(f => A.adventureActors(f).filter(a => !a.hasPlayerOwner));
  const cast = [...new Set([...pcs, ...npcs])].slice(0, n > 1 ? 12 : 10);
  const scenes = [...new Set([...chain].reverse().flatMap(f => { const sf = game.folders.find(x => x.type === "Scene" && x.name === f.name); return sf ? game.scenes.filter(sc => sc.folder?.id === sf.id || sc.folder?.folder?.id === sf.id) : []; }))].slice(0, n > 1 ? 6 : 4);
  const c = chronicle();
  const world = [...c.cast.filter(p => cast.some(a => a.name === p.name)).map(p => `- ${p.name} (${p.fate}): ${p.now}`), ...c.places.map(p => `- Place: ${p.name}: ${p.now}`)].join("\n");
  return { plan, recaps, outcome, chapter, cast, scenes, world, chain };
}

/**
 * Write an adventure's film kit: a trailer (60-90 s) or an episode (scene by scene).
 * @returns { dir, title, shots, journal }
 */
export async function makeStoryFilm(folder, { form = "trailer", back = 0, makeKits = true, voices = true, onStep = () => {} } = {}) {
  if (!aiReady()) throw new AiError("Set up the AI Assistant first.", { kind: "config" });
  const src = await storySources(folder, { back });
  if (!src.plan && !src.recaps && !src.outcome && !src.chapter) throw new Error(`"${folder.name}" has nothing to film yet (no journals, recaps, outcome or book chapter).`);
  const n = src.chain.length, arc = n > 1 ? `${src.chain[0].name} → ${folder.name}` : folder.name;
  const look0 = baseLook(src.scenes[0] ?? canvas?.scene);
  const kits = await kitsFor(src.cast, { look: look0, makeKits, voices, onStep });
  const placeKits = await kitsFor(src.scenes, { look: look0, makeKits, voices: false, onStep });
  onStep(`Writing the ${form}'s shot list…`);
  const placeNames = src.scenes.map(s => s.name);
  const res = await generateStructured({ system: [`${STORY_TASK(form, n)}\n${FLOW}\n${SHOT_RULES}`], schema: filmSchema(placeNames), name: "story_film", maxTokens: 12000,
    context: [lookText(look0), `<cast>\n${src.cast.map(a => `- ${a.name}: ${kitOf(a)?.prompt ?? a.system?.identity?.concept ?? ""}`).join("\n")}\n</cast>`,
      placeNames.length ? `<places>\nUse these names.\n${src.scenes.map(sc => `- ${sc.name}: ${kitOf(sc)?.prompt ?? (cut(placeRecord(sc).replace(/\n/g, " "), 800) || "(no description)")}`).join("\n")}\n</places>` : "", src.world ? `<chronicle>\n${src.world}\n</chronicle>` : "",
      src.chapter ? `<book_chapter>\n${src.chapter}\n</book_chapter>` : "", src.recaps ? `<what_happened_at_the_table>\n${src.recaps}\n</what_happened_at_the_table>` : "",
      src.outcome ? `<outcome>\n${src.outcome}\n</outcome>` : "", src.plan ? `<the_plan>\n${src.plan}\n</the_plan>` : ""].filter(Boolean).join("\n\n"),
    prompt: `Make the ${form} of ${n > 1 ? `the story arc of ${n} adventures, oldest first: ${src.chain.map(f => `"${f.name}"`).join(", then ")}` : `"${folder.name}"`}. Subjects must be named exactly: ${src.cast.map(a => a.name).join(", ") || "(no named cast)"}.` });
  const f = res.data;
  const dir = `${filmRoot()}/${slug(folder.name)}/${form}${n > 1 ? `-arc-${n}` : ""}-${slug(f.title || folder.name)}-${Date.now().toString(36)}`;
  return writeFilmKit({ dir, f, look: mergeLook(look0, f.look), actors: src.cast, kits, placeKits, sceneOf: s => (typeof s.place === "string" ? s.place : ""), voices,
    header: `${form === "trailer" ? "Trailer" : n > 1 ? "Episodes" : "Episode"} · ${arc}${n > 1 ? ` (${n} adventures)` : ""}`, onStep });
}

export async function storyFilmDialog(folder) {
  if (!game.user.isGM || !folder) return;
  if (!aiReady()) return ui.notifications.warn("Set up the AI Assistant first (Game Settings → Configure AI Assistant).");
  const chain = await storyChain(folder), last = chain.length - 1;
  // How far back: this adventure alone, or up the timeline tree to any adventure it followed (the first is the seed).
  const backRows = chain.length > 1 ? `<fieldset><legend>How far back</legend>${[...chain].reverse().map((f, k) => `<label class="mta-check"><input type="radio" name="back" value="${k}" ${k === 0 ? "checked" : ""}> ${k === 0 ? `<b>Just this adventure</b>: ${esc(folder.name)}` : `<b>Back to ${esc(f.name)}</b>${k === last ? " (where the story began)" : ""}: ${k + 1} adventures`}</label>`).join("")}<p class="hint">The story so far, oldest first: ${chain.map(f => esc(f.name)).join(" → ")}.</p></fieldset>` : "";
  const src = await storySources(folder, { back: last });
  const missing = [...src.cast, ...src.scenes].filter(d => !kitOf(d));
  const r = await DialogV2.prompt({
    window: { title: `A film kit: ${folder.name}`, icon: "fa-solid fa-film" }, classes: ["mta20", "mta-dialog"], position: { width: 620 },
    content: `<p>The AI turns this adventure (its book chapter, session recaps, outcome and plan, with the Chronicle) into shots for your AI video maker, with the references, the lines and a narrator's voiceover, in <code>Data/${esc(filmRoot())}/${esc(slug(folder.name))}/</code>.</p>
      <label class="mta-check"><input type="radio" name="form" value="trailer" checked> <b>Trailer</b>: 60 to 90 seconds (90 to 120 going back), the hook and the stakes, no ending given away</label>
      <label class="mta-check"><input type="radio" name="form" value="episode"> <b>Episode</b>: the adventure scene by scene, as it happened (going back: one episode per adventure)</label>
      ${backRows}
      <p><b>Cast${chain.length > 1 ? " (going all the way back)" : ""}:</b> ${src.cast.map(a => `${esc(a.name)}${kitOf(a) ? ' <i class="fa-solid fa-check" data-tooltip="Has a reference kit"></i>' : ""}`).join(", ") || "(none found)"}${src.scenes.length ? `<br><b>Places:</b> ${src.scenes.map(s => `${esc(s.name)}${kitOf(s) ? ' <i class="fa-solid fa-check"></i>' : ""}`).join(", ")}` : ""}</p>
      ${missing.length ? `<label class="mta-check"><input type="checkbox" name="kits" checked> Make reference kits for ${chain.length > 1 ? "those" : missing.length} without one (${chain.length > 1 ? `up to ${missing.length}, ` : ""}roughly $0.30 each)</label><p class="mta-hint">${esc(REAL_PHOTO_NOTE)}</p>` : ""}
      ${browseWarning("Film kits (their scripts and pictures)")}
      <label class="mta-check"><input type="checkbox" name="voices" ${anyVoiceReady() ? "checked" : "disabled"}> Speak the lines and the voiceover</label>`,
    ok: { label: "Make the film kit", icon: "fa-solid fa-film", callback: (ev, btn) => ({ form: btn.form.querySelector("input[name=form]:checked")?.value ?? "trailer", back: Number(btn.form.querySelector("input[name=back]:checked")?.value ?? 0), kits: !!btn.form.elements.kits?.checked, voices: !!btn.form.elements.voices?.checked }) },
    rejectClose: false
  });
  if (!r) return;
  const note = ui.notifications.info("Making the film kit…", { permanent: true });
  try {
    const out = await makeStoryFilm(folder, { form: r.form, back: r.back, makeKits: r.kits, voices: r.voices, onStep: t => { try { note?.update?.({ message: `Film: ${t}` }); } catch { /* old notifications */ } } });
    ui.notifications.info(`"${out.title}": ${out.shots.length} shots in Data/${out.dir}`);
    out.journal.sheet.render(true);
  } catch (err) { ui.notifications.error(`The film kit couldn't be made: ${err.message}`); }
  finally { try { note?.remove?.(); ui.notifications.remove?.(note); } catch { /* gone */ } }
}

/**
 * Clips: consecutive shots grouped into one generation of up to prof.clipMax seconds, the way multi-shot models are
 * prompted: one prompt with every shot timed, a hard cut between them, one clear action per shot, the unchanging things
 * repeated. Each clip also gets a start-frame prompt (the opening image; no end frame). Writes clips/NN.txt.
 */
async function writeClips({ dir, shots, look, local, places, prof, rel }) {
  // A clip holds as many shots as its length allows AND as fit, written short, in the prompt box (never cut a shot off).
  const groups = [], budget = prof.promptMax ? prof.promptMax - 700 : Infinity;
  const shortLen = s => 60 + String(s.story ?? "").length + String(s.camera ?? "").length + (s.beats ?? []).reduce((n, b) => n + String(b?.what ?? "").length + 1, 0) + (s.dialogue ?? []).reduce((n, l) => n + String(l.line ?? "").length + String(l.speaker ?? "").length + 30, 0);
  for (const s of shots) {
    const g = groups.at(-1), sec = Number(s.wanted ?? s.seconds) || 0, len = shortLen(s);
    if (g && g.shots.length < prof.clipShots && g.total + sec <= prof.clipMax && g.chars + len <= budget) { g.shots.push(s); g.total += sec; g.chars += len; } else groups.push({ shots: [s], total: sec, chars: len });
  }
  const has = t => String(t ?? "").trim();
  for (const [i, g] of groups.entries()) {
    const n = String(i + 1).padStart(2, "0");
    const people = [...new Set(g.shots.flatMap(s => s.subjects))].filter(nm => local.has(nm));
    const where = [...new Set(g.shots.map(s => s.place).filter(Boolean))];
    // One place for the clip: its layout from the place's kit, so every shot is the same room seen from another angle.
    const pk = where.length === 1 ? places.get(where[0]) : null;
    const roomText = (String(pk?.prompt ?? "").split(/\n\s*\n/).find(p => p.trim() && !/^(Element id|World and look)/i.test(p.trim())) ?? "").replace(/^[^:\n]*:\s*/, "").replace(/\s*No people, no text\.?\s*$/i, "").trim();
    // A line that only repeats one already said in this clip (the overlap the shot rules ask for across a cut, so an editor can
    // join two takes) is dropped: inside one generation there is no edit, and the maker would have them say it twice.
    const words = t => String(t ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim(), spoken = [], echo = new Set();
    for (const sh of g.shots) for (const [k, l] of (sh.dialogue ?? []).entries()) {
      const w = words(l.line);
      if (w && spoken.some(p => p.speaker === l.speaker && ` ${p.w} `.includes(` ${w} `))) echo.add(`${sh.n}-${k + 1}-`); else spoken.push({ speaker: l.speaker, w });
    }
    const said = sh => (sh.dialogue ?? []).filter((l, k) => !echo.has(`${sh.n}-${k + 1}-`));
    const propsOf = s => (s.props ?? []).map(p => String(p).trim()).filter(Boolean), seen = new Set(propsOf(g.shots[0]));
    // The prompt, kept short (the way multi-shot makers are prompted best): who is who, the one place, what is in hand, then
    // each shot as its story (cause and effect, by name) and its camera, the style, and one line of what must hold. Lines are
    // spoken by the maker ("spoken") or, more reliably, laid over the take from the kit's own audio ("edit": no speech here).
    const speech = prof.voice === "none" ? "edit" : prof.clipLines;
    const nick = nm => String(nm).match(/"([^"]+)"/)?.[1] ?? nm, short = t => people.reduce((x, nm) => x.split(nm).join(nick(nm)), String(t ?? ""));
    const start = {};
    let t = 0;
    // Whole sentences up to n characters (the first one at least, cut at a word if it alone is too long).
    const sentences = (t, n) => { const all = String(t).match(/[^.!?]+[.!?]+["')]*/g) ?? [String(t)]; let out = ""; for (const x of all) { if ((out + x).length > n && out) break; out += x; } return out.length > n ? `${cutWord(out, n).replace(/[.;,\s]*…?$/, "")}.` : out.trim(); };
    const clean = (t, n) => cutWord(String(t ?? "").trim(), n).replace(/[.;,\s]*…?$/, "");
    const shotText = (L) => { t = 0; cuts.length = 0; return g.shots.map((s, j) => {
      if (!j) { seen.clear(); propsOf(s).forEach(p => seen.add(p)); }
      const fresh = j ? propsOf(s).filter(p => !seen.has(p)) : []; fresh.forEach(p => seen.add(p));
      const a = t; t += Number(s.wanted ?? s.seconds) || 0; if (j) cuts.push(a); start[s.n] = a;
      const story = clean(short(has(s.story) ? s.story : s.action), L ? 200 : 140) + ".";
      const moves = (s.beats ?? []).map(b => short(b?.what).trim().replace(/[.\s]+$/, "")).filter(Boolean);
      const motion = moves.length ? ` Action: ${clean(moves.join(", then "), L ? 380 : 220)}.` : "";
      const lines = said(s).map(l => speech === "spoken" ? ` ${nick(l.speaker)} (${l.delivery}), once: "${l.line}"` : ` ${nick(l.speaker)} speaks (${l.delivery}), mouth moving, no audible words.`).join("");
      const vo = speech === "spoken" && has(s.narration) ? ` Voiceover: "${s.narration}"` : "";
      return `Shot ${j + 1} (${a}–${t} s): ${j && pk && s.place === where[0] ? "Same room. " : ""}${story}${motion} Camera: ${clean(short(s.camera), L ? 150 : 100)}.${has(s.result) ? ` Ends: ${clean(short(s.result), L ? 170 : 110)}.` : ""}${fresh.length ? ` Now held: ${short(fresh.join("; "))}.` : ""}${lines}${vo}`;
    }); };
    const cuts = [];
    let parts = shotText(1);
    const refs = [...people.map(nm => `${elementId(nm, local.get(nm)?.kind)} is ${nick(nm)}`)];
    const props = propsOf(g.shots[0]);
    const sfx = [...new Set(g.shots.map(s => String(s.sfx ?? "").trim().replace(/[.;\s]+$/, "")).filter(Boolean))].join("; ");
    let noSfx = false;
    const keep = `Keep: the same faces, clothes and room in every shot; everyone keeps their eyes on who they act on, never on the lens; nothing appears that isn't written${speech === "spoken" ? "; only the quoted lines are spoken, each once" : "; no one speaks aloud: the sound is the room and the action"}; no text on screen.`;
    const head = `Multi-shot video, ${t} seconds, ${g.shots.length} shot${g.shots.length === 1 ? "" : "s"}${cuts.length ? `, hard cut${cuts.length > 1 ? "s" : ""} at ${cuts.map(c => `${c} s`).join(", ")}` : ""}.`;
    const build = roomN => [head,
      refs.length ? `Cast, each exactly as their reference: ${refs.join("; ")}.` : "",
      pk ? `Place: ${elementId(where[0], "place")}, ${where[0]}${roomN && roomText ? `: ${sentences(roomText, roomN)}` : "."}` : "",
      props.length ? `In hand from the start: ${short(props.join("; "))}.` : "",
      ...parts,
      sfx && !noSfx ? `Sound: ${clean(sfx, 200)}.` : "",
      `Style: ${STYLE_SHORT[filmStyle()]}; ${look.era}; ${look.time_of_day}.`, keep].filter(Boolean).join("\n").replace(/\.\.+/g, ".");
    let prompt = build(320);
    for (const r of [120, 0]) if (prof.promptMax && prompt.length > prof.promptMax) prompt = build(r);
    if (prof.promptMax && prompt.length > prof.promptMax) { parts = shotText(0); prompt = build(0); }
    if (prof.promptMax && prompt.length > prof.promptMax) { noSfx = true; prompt = build(0); }
    if (prof.promptMax && prompt.length > prof.promptMax) prompt = cutWord(prompt, prof.promptMax);
    const shotList = g.shots.map(s => s.n).join(", ");
    const attach = prof.grouping === "elements"
      ? `Elements to use (${Math.min(prof.maxRefs, people.length + where.filter(w => places.has(w)).length)}, of the ${prof.maxRefs} allowed):\n${[...people.map(nm => `  ${nm}  (subjects/${slug(nm)}/)  as ${elementId(nm, local.get(nm)?.kind)}`), ...where.filter(w => places.has(w)).map(w => `  ${w}  (subjects/${slug(w)}/)  as ${elementId(w, "place")}`)].slice(0, prof.maxRefs).join("\n") || "  (none)"}`
      : `Attach these references (of the ${prof.maxRefs} allowed):\n${[...new Set(g.shots.flatMap(s => s.refs))].slice(0, prof.maxRefs).map(p => `  ${p}`).join("\n") || "  (none)"}`;
    const audio = [...new Set(g.shots.flatMap(s => s.audio))].filter(p => ![...echo].some(e => String(p).split("/").pop().startsWith(e)));
    const first = g.shots[0];
    const text = [`CLIP ${n} of ${groups.length}: shots ${shotList}`, `Length: ${t} s`, "",
      START_NOTE, `PROMPT (paste this${prof.promptMax ? `; ${prompt.length} of ${prof.promptMax} characters` : ""}):`, prompt, "",
      "ATTACH", attach, audio.length ? `${speech === "edit" ? "Lines and voiceover to lay over the take in an editor, from the start of the clip (each said once, in the game's voices):" : "Each line in the game's voice, from the start of the clip: the backup if the take's own voice is wrong (mute the take there and lay this over):"}\n${g.shots.flatMap(s => s.audio.filter(p => audio.includes(p)).map(p => `  ${start[s.n]} s  ${p}`)).join("\n")}` : "", "",
      "START FRAME (make this image first and use it as the clip's first frame; no end frame):",
      `Photoreal film still, 16:9, the opening frame of the clip: ${first.first_frame || first.action}${first.blocking ? ` Blocking: ${String(first.blocking).replace(/[.\s]+$/, "")}.` : ""}${(first.props ?? []).length ? ` In hand: ${first.props.join("; ")}.` : ""} ${refs.length ? `With ${refs.join("; ")}${pk ? `; ${elementId(where[0], "place")} as the place` : ""}.` : ""} ${lookText(look)} No text.`].filter(x => x !== null).join("\n").replace(/\n{3,}/g, "\n\n");
    await saveFile(`${dir}/clips`, `${n}.txt`, text);
  }
}

/** A prompt for a 10-second video character sheet: the character turning and in detail, then saying who they are in their voice. */
function elementVideoPrompt(name, k, look) {
  const desc = String(k.prompt ?? "").replace(/^[^:]*:\s*/, "");
  return `${elementId(name, "person")}: video character sheet for ${name}

Attach: 1-front (and the other views) as the image reference, voices/${slug(name)}/voice-profile.mp3 as the voice reference. 8 seconds (video Elements take 3 to 8), 16:9, audio on, no music.

Photoreal. Split screen, two equal vertical panels on one seamless light-grey studio backdrop, soft even key light, natural skin texture. ${look.era}.
The character from the reference, reproduced exactly: same face, hair, build, clothes and accessories. ${desc}
LEFT PANEL: full figure, centred, arms loose. For two seconds they turn slowly once in place; then hard cuts to still close-ups, about a second and a half each: the face, the hands, the clothes.
RIGHT PANEL: a static close-up from mid-chest to just above the head, facing the lens. They lift their eyes to the lens and say, in English, in the voice of the audio reference (its timbre, pitch, pace and manner${k.voiceNote ? `: ${k.voiceNote}` : ""}): "This is me. This is how I look, and this is how I sound." Natural lip sync, eyes engaged, natural blinks.
Exactly one person. No text, no captions, no music.
`;
}

const START_NOTE = "A starting point: the story, the fight and its beats, who is where and the lines are all in it. Edit it to your own taste (camera, pacing, how the magick looks) before you generate; video makers rarely get it right the first time.";

/** README.txt for the kit, in the profile's terms. */
function readmeFor(prof, title, n) {
  const views = prof.views === 1 ? "its front view" : `its ${prof.views} views`;
  const lengths = prof.lengths ? `Each shot's length is set to one ${prof.label} offers (${prof.lengths} s); "Length" in the shot says it.` : `Set the length to the shot's "Length".`;
  const prompt = prof.promptMax ? `The PROMPT block fits ${prof.label}'s ${prof.promptMax}-character box (the least needed details were dropped first; they're under NOTES).` : `The PROMPT block holds the whole shot, with the "World and look" line that keeps every shot in the same world.`;
  const voice = {
    bind: `For a character, bind their voice: ${prof.key === "kling" ? "in Create Element, under the pictures, + Voices → Upload " : ""}voices/<name>/voice-profile.mp3 (about 20 seconds of their game voice${prof.key === "kling" ? "; Kling takes MP3 or WAV up to 60 seconds" : ""}); the shorter voice-1…6 clips are there too. If a take's voice still drifts, its Lip Sync with the shot's line audio puts the game voice back.`,
    lipsync: `${prof.label} voices the lines itself from the prompt. For the character's own game voice, run the take through its Lip Sync with that shot's line audio (listed in the shot); or make the character a video Element from element-video.txt, whose sound carries the voice. voices/<name>/ has their voice-profile.mp3 and six samples.`,
    attach: `If the shot lists audio, attach it: those are the lines spoken in that shot, in the characters' voices (and the narrator's voiceover). voices/<name>/ has samples of each voice, for tools that learn a voice from samples.`,
    none: `${prof.label} makes no sound here: the shot's lines are spoken in the characters' voices as audio files; lay them over the take in an editor (the words are under NOTES).`
  }[prof.voice];
  const head = `${title}: a film kit for ${prof.label}

Made by the Mage: The Ascension 20th system for Foundry VTT. ${n} shots, each a file in shots/: PROMPT (paste it), ATTACH (what goes with it), NOTES.

The prompts are a starting point, not a finished film. The story, the fight and its beats, who stands where and every line are written in; the creative choices are yours. Expect to edit each prompt to your own taste (a camera move, the pacing, how the magick looks, a beat the maker keeps getting wrong) and to make a few takes. What you make once and keep: the subjects (faces and places) and the voices, reused in every film.
`;
  const clips = prof.clipMax ? `
Or several shots in one generation: each file in clips/ joins consecutive shots into one prompt of up to ${prof.clipMax} seconds, every shot timed with a hard cut between them. ${prof.grouping === "elements" ? `With Elements there is no first-frame slot (Kling's Omni reference takes Elements, images, a video and voices as references), so the START FRAME prompt at the end of the file is optional: an opening picture you can make and add as an image reference, or use as the first frame in a mode that takes one (no Elements there).` : `Make the clip's START FRAME image first (its prompt is at the end of the file) and give it as the first frame only, no end frame: one picture that tells the maker who is there, where, and how it is lit.`} Then attach what the clip lists, paste its PROMPT, set its length.${(prof.voice === "none" ? "edit" : prof.clipLines) === "spoken" ? " The maker speaks each clip's lines itself, which can land very well or come out wrong (said twice, reworded, or a word it made up): the clip lists each line in the game's voice with the second it starts at, so where a take's voice is wrong, mute it there and lay the game line over it in an editor." : ""}${(prof.voice === "none" ? "edit" : prof.clipLines) === "edit" ? " Nobody speaks in a clip: the makers say lines unreliably (twice, or reworded), so the clip lists each line's audio from the kit with the second it starts at; lay them over the take in an editor and every line is said once, word for word, in the game's voice" + (prof.key === "kling" ? " (Kling's Lip Sync can then match the mouths to it)." : ".") : ""}
` : "";
  const tail = `${clips ? "" : ""} Put the takes in order (01, 02, …) in any editor; open on the strongest moment (the first second is the hook); cut on movement, on a flash or on debris crossing the lens, and where a shot's first line repeats the last one's, choose where to cut inside the overlap. music.txt is the brief for the score.

To spend less: run drafts at the lowest resolution the maker offers, a few at once, only to check framing and who stands where; keep the best take and make just that one again at full quality.

subjects/<name>/: ${views} and prompt.txt (its Element id and how it looks on screen); for a character also element-video.txt: an optional prompt for a 10-second video character sheet (how they look and, with voices/<name>/voice-profile.mp3 attached, how they sound) to keep as their Element where the maker takes video Elements: face and voice then travel together into every shot. script.md: the whole storyboard.${prof.notes ? `\n\nNotes for ${prof.label}:\n${prof.notes}` : ""}
`;
  if (prof.grouping === "elements") return `${head}${clips}
Once: make each folder in subjects/ a reusable ${prof.key === "kling" ? "Element (Kling → Assets → Element → Create Element: 2–4 images, or one 3–8 s video)" : `character / element in ${prof.label}`}:
 1. Name it by its Element id (first line of its prompt.txt, e.g. char_sera_quill_v1): the shots use the same ids, so prompt and library always match. (Typing an id in a prompt doesn't attach anything: pick the Element too.)
 2. Upload ${views}: 1-front (or 1-wide for a place) as the main image${prof.views > 1 ? ", the others as additional images" : ""}.
 3. ${voice}

Then, shot by shot (shots/01.txt, 02.txt, …):
 4. New video with ${prof.key === "kling" ? "Elements" : "your saved elements"}; pick the ones listed under "Elements to use" (up to ${prof.maxRefs}).
 5. Paste the PROMPT block. ${prompt}
 6. ${lengths} Generate; keep the take you like.
 7.${tail}`;
  return `${head}${clips}
${prof.key === "seedance" ? "How to make it in Dreamina (Seedance), shot by shot:" : `How to make it in ${prof.label}, shot by shot:`}
 1. New video, with references${prof.key === "seedance" ? ' ("reference" or "all-round reference" mode)' : ""}.
 2. Upload the files listed under "Attach these references" (all inside this folder; up to ${prof.maxRefs}). They're views of the people and the place in the shot.
 3. ${voice}
 4. Paste the PROMPT block. ${prompt}
 5. ${lengths} Generate; keep the take you like.
 6.${tail}`;
}

/* ---------------- the custom video maker ---------------- */

const { ApplicationV2 } = foundry.applications.api;
/** Configure → "Custom video maker": the values of the "custom" profile. */
export class FilmCustomMaker extends ApplicationV2 {
  static DEFAULT_OPTIONS = { id: "mta20-film-custom", tag: "form", classes: ["mta20", "mta-dialog", "mta-film-custom"], window: { title: "Custom video maker", icon: "fa-solid fa-clapperboard", resizable: true }, position: { width: 560, height: "auto" } };

  async _renderHTML() {
    const c = filmProfile("custom");
    const sel = (name, opts, v) => `<select name="${name}">${Object.entries(opts).map(([k, l]) => `<option value="${k}" ${k === v ? "selected" : ""}>${l}</option>`).join("")}</select>`;
    const el = document.createElement("div");
    el.className = "mta-film-custom-body";
    el.innerHTML = `
      <p>For a video maker the built-in profiles don't cover: say how it takes references, voices and prompts, and the film kits are laid out to match.</p>
      <label>Name <input type="text" name="label" value="${esc(c.label)}"></label>
      <label>References ${sel("grouping", { files: "Image files attached to each shot", elements: "Saved characters / elements, made once and named in each shot" }, c.grouping)}</label>
      <label>Most references (files or elements) a generation <input type="number" name="maxRefs" min="1" max="50" value="${c.maxRefs}"></label>
      <label>Views of each subject (of the four made) <input type="number" name="views" min="1" max="4" value="${c.views}"></label>
      <label>Voices ${sel("voice", { attach: "Attach each shot's spoken lines as audio", bind: "Bind a voice sample to each character", lipsync: "The maker voices the lines; lip-sync to the game voices after", none: "No audio: lay the lines over the takes in an editor" }, c.voice)}</label>
      <label>Prompt limit, characters (0: none) <input type="number" name="promptMax" min="0" value="${c.promptMax}"></label>
      <label>Longest clip with several shots, seconds (0: one shot at a time) <input type="number" name="clipMax" min="0" max="120" value="${c.clipMax}"></label>
      <label>Most shots in one clip <input type="number" name="clipShots" min="1" max="10" value="${c.clipShots ?? 2}"></label>
      <label>Lines in a clip <select name="clipLines"><option value="spoken"${c.clipLines !== "edit" ? " selected" : ""}>the maker speaks them (the game audio listed as a backup)</option><option value="edit"${c.clipLines === "edit" ? " selected" : ""}>no speech: laid over the take from the kit's audio</option></select></label>
      <label>Clip lengths, seconds <input type="text" name="lengths" value="${esc(c.lengths)}" placeholder="5,10 or 4-15; empty: any"></label>
      <label>Notes for the README <textarea name="notes" rows="3" placeholder="Anything else to remember when making the film there">${esc(c.notes)}</textarea></label>
      <label class="mta-check"><input type="checkbox" name="use" checked> Lay this world's film kits out for it</label>
      <footer class="form-footer"><button type="submit"><i class="fa-solid fa-floppy-disk"></i> Save</button></footer>`;
    return el;
  }

  _replaceHTML(result, content) {
    content.replaceChildren(result);
    this.element.onsubmit = async ev => {
      ev.preventDefault();
      const f = this.element.elements;
      await game.settings.set("mta20", "filmCustom", { label: f.label.value, grouping: f.grouping.value, maxRefs: Number(f.maxRefs.value), views: Number(f.views.value), voice: f.voice.value, promptMax: Number(f.promptMax.value), clipMax: Number(f.clipMax.value), clipShots: Number(f.clipShots.value), clipLines: f.clipLines.value, lengths: f.lengths.value, notes: f.notes.value });
      if (f.use.checked) await game.settings.set("mta20", "filmMaker", "custom");
      ui.notifications.info(`Film kits: ${filmProfile("custom").label} saved.`);
      this.close();
    };
  }
}

/* ---------------- the end-of-combat card ---------------- */

export async function filmDialog(fight) {
  if (!game.user.isGM) return;
  if (!aiReady()) return ui.notifications.warn("Set up the AI Assistant first (Game Settings → Configure AI Assistant).");
  const actors = (fight.actors ?? []).map(u => fromUuidSync(u)).filter(Boolean);
  const A = await import("./adventures.mjs");
  const guess = await storyOf(game.scenes.get(fight.scene));
  const missing = actors.filter(a => !kitOf(a));
  const r = await DialogV2.prompt({
    window: { title: `Make a film: ${fight.name}`, icon: "fa-solid fa-film" }, classes: ["mta20", "mta-dialog"], position: { width: 620 },
    content: `<p>The AI turns this fight into a shot list for ${esc(filmProfile().label)} (change it in System Settings → Film kits are for): a prompt per shot, the references to attach, the lines spoken in the characters' voices, a storyboard and a music brief, in the world's folder.</p>
      <p><b>Cast:</b> ${actors.map(a => `${esc(a.name)}${kitOf(a) ? ' <i class="fa-solid fa-check" data-tooltip="Has a reference kit"></i>' : ""}`).join(", ")}</p>
      ${missing.length ? `<label class="mta-check"><input type="checkbox" name="kits" checked> Make reference kits for ${missing.length} without one (four photoreal views from their portrait, a description, six voice samples; roughly $0.30 each)</label><p class="mta-hint">${esc(REAL_PHOTO_NOTE)}</p>` : ""}
      ${browseWarning("Film kits (their scripts and pictures)")}
      <label class="mta-check"><input type="checkbox" name="voices" ${anyVoiceReady() ? "checked" : "disabled"}> Speak the shots' lines in the characters' voices</label>
      <label>Story <select name="story"><option value="">(other)</option>${A.adventures().map(f => `<option value="${f.id}" ${f.id === guess?.id ? "selected" : ""}>${esc(f.name)}</option>`).join("")}</select></label>
      <p class="mta-hint">Folder: <code>Data/${esc(filmRoot())}/&lt;story&gt;/&lt;the film&gt;/</code></p>`,
    ok: { label: "Make the film kit", icon: "fa-solid fa-film", callback: (ev, btn) => ({ kits: !!btn.form.elements.kits?.checked, voices: !!btn.form.elements.voices?.checked, story: btn.form.elements.story.value }) },
    rejectClose: false
  });
  if (!r) return;
  const note = ui.notifications.info("Making the film kit…", { permanent: true });
  try {
    const out = await makeFightFilm(fight, { story: r.story ? game.folders.get(r.story) : null, makeKits: r.kits, voices: r.voices,
      onStep: t => { try { note?.update?.({ message: `Film: ${t}` }); } catch { /* old notifications */ } } });
    ui.notifications.info(`"${out.title}": ${out.shots.length} shots in Data/${out.dir}`);
    out.journal.sheet.render(true);
  } catch (err) { ui.notifications.error(`The film kit couldn't be made: ${err.message}`); }
  finally { try { note?.remove?.(); ui.notifications.remove?.(note); } catch { /* gone */ } }
}

export function registerFilm() {
  game.settings.register("mta20", "filmMaker", {
    name: "Film kits are for", hint: "The video maker the film kits are laid out for: Kling (each character, item and place an Element with a bound voice; shots name the Elements), Dreamina / Seedance (shots list up to 12 reference files), Higgsfield (the same, with its notes), another video maker (loose files), or Custom (set it up under Custom video maker).",
    scope: "world", config: true, type: String, default: "kling", choices: MAKERS
  });
  game.settings.register("mta20", "filmStyle", {
    name: "Film style", hint: "The photographic style of film kits (reference views of places and every shot prompt). Both photoreal: Neo-noir is low-key light from the scene's own lamps and windows, anamorphic glass and film grain; Natural is plain real-world lighting.",
    scope: "world", config: true, type: String, default: "noir", choices: FILM_STYLES
  });
  game.settings.register("mta20", "filmCustom", { scope: "world", config: false, type: Object, default: { ...CUSTOM_DEFAULT } });
  game.settings.registerMenu("mta20", "filmCustomMenu", {
    name: "Custom video maker", label: "Set up a custom video maker", icon: "fa-solid fa-clapperboard",
    hint: "For a video maker the built-in profiles don't cover: how it takes references, voices, prompt length and clip lengths.",
    type: FilmCustomMaker, restricted: true
  });
  // When a fight ends: a card for the Storyteller to make its film (the fight's cast, scene and time span kept on it).
  Hooks.on("deleteCombat", combat => {
    if (!game.user.isGM || game.users.activeGM?.id !== game.user.id || !combat.started) return;
    // The world's actors (an unlinked token's copy goes when the token does; the kit belongs to the actor anyway).
    const actors = [...new Set(combat.combatants.map(c => (c.actor?.isToken ? game.actors.get(c.actorId ?? c.actor.id) : c.actor)?.uuid).filter(Boolean))];
    if (!actors.length) return;
    const fight = { name: `The fight at ${combat.scene?.name ?? "the scene"}`, scene: combat.scene?.id ?? null, actors, from: combat._stats?.createdTime ?? Date.now() - 3600000, to: Date.now(), rounds: combat.round };
    ChatMessage.implementation.create({ speaker: { alias: "Films" }, whisper: ChatMessage.implementation.getWhisperRecipients("GM").map(u => u.id), flags: { mta20: { filmFight: fight } },
      content: `<div class="mta-card"><p><i class="fa-solid fa-film"></i> <b>${esc(fight.name)}</b> is over (${combat.round} round${combat.round === 1 ? "" : "s"}).</p><button type="button" class="mta-chat-btn" data-mta-film><i class="fa-solid fa-film"></i> Make a film of this fight</button></div>` });
  });
  Hooks.on("renderChatMessageHTML", (m, html) => {
    const fight = m.getFlag("mta20", "filmFight"); if (!fight || !game.user.isGM) return;
    html.querySelector("[data-mta-film]")?.addEventListener("click", ev => { ev.preventDefault(); filmDialog(fight); });
  });
  // An adventure's film kit (trailer or episode), from its folder's right-click menu.
  Hooks.on("getFolderContextOptions", (app, options) => options.push({ label: "Make a film kit (trailer or episode)…", icon: "fa-solid fa-film",
    visible: h => { const f = fromUuidSync(h.closest(".directory-item")?.dataset.uuid); return game.user.isGM && f?.type === "JournalEntry" && !!f.getFlag("mta20", "adventure"); },
    onClick: (ev, h) => storyFilmDialog(fromUuidSync(h.closest(".directory-item")?.dataset.uuid)) }));
  // An actor's (or item's, or scene's) reference kit from its right-click menu.
  const kitOption = getDoc => ({ label: "Make a film reference kit", icon: "fa-solid fa-film", visible: li => game.user.isGM && !!getDoc(li),
    onClick: async (ev, li) => { const d = getDoc(li); if (!await DialogV2.confirm({ window: { title: `A film reference kit: ${d.name}` }, content: `<p>Four photoreal views of ${esc(d.name)}${d.documentName === "Actor" ? ", a description and six voice samples" : " and a description"}, made once and kept for every film.</p>${d.documentName === "Actor" ? `<p class="mta-hint">${esc(REAL_PHOTO_NOTE)}</p>` : ""}${browseWarning("Reference kits")}` })) return; try { ui.notifications.info(`Making ${d.name}'s reference kit…`); const k = await makeKit(d); ui.notifications.info(`${d.name}'s kit: ${k.images.length} views${k.voices.length ? `, ${k.voices.length} voice samples` : ""}, in Data/${k.dir}`); } catch (err) { ui.notifications.error(err.message); } } });
  Hooks.on("getActorContextOptions", (app, options) => options.push(kitOption(li => game.actors.get(li.dataset.entryId ?? li.dataset.documentId))));
  Hooks.on("getSceneContextOptions", (app, options) => options.push(kitOption(li => game.scenes.get(li.dataset.entryId ?? li.dataset.documentId))));
}
