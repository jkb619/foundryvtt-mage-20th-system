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
import { generateImages, imagesReady, canUpload, shrinkImage } from "../ai/images.mjs";
import { anyVoiceReady, speak } from "../ai/voice.mjs";
import { eraArt, isVictorian } from "../era.mjs";
import { fmt } from "./clock.mjs";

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
  kling: { label: "Kling", grouping: "elements", maxRefs: 7, views: 4, voice: "bind", promptMax: 2500, lengths: "5,10", notes: "" },
  seedance: { label: "Dreamina / Seedance", grouping: "files", maxRefs: 12, views: 4, voice: "attach", promptMax: 0, lengths: "4-15", notes: "" },
  higgsfield: { label: "Higgsfield", grouping: "files", maxRefs: 12, views: 4, voice: "attach", promptMax: 0, lengths: "4-15", notes:
    "Higgsfield runs several video models, and each has its own limits; these suit Seedance there (it takes many more references, named in the prompt with @: type @ and pick the file). A model with fewer references takes the first ones listed. For a close-up of someone talking, Intone (a talking character, up to 30 s of speech) can use the shot's audio." },
  other: { label: "your video maker", grouping: "files", maxRefs: 8, views: 4, voice: "attach", promptMax: 0, lengths: "", notes: "" }
};
export const CUSTOM_DEFAULT = { label: "My video maker", grouping: "files", maxRefs: 4, views: 2, voice: "attach", promptMax: 1500, lengths: "5,10", notes: "" };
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
    maxRefs: int(raw.maxRefs, 1, 50, 4), views: int(raw.views, 1, 4, 4),
    voice: ["bind", "attach", "none"].includes(raw.voice) ? raw.voice : "attach",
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
/** Cut text to `max` characters at a word, marked. */
const cutWord = (t, max) => t.length <= max ? t : `${t.slice(0, Math.max(0, max - 1)).replace(/\s+\S*$/, "")}…`;
const STYLE = "Photorealistic cinematic still, natural skin and material texture, real-world lighting, shot on 35mm film, shallow depth of field. No text, no captions, no watermarks.";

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
export function baseLook(scene = canvas?.scene) {
  const era = isVictorian() ? "the Victorian era, 1880s; period dress, gaslight, nothing modern" : "the present day; contemporary clothes, cars, phones, electric light";
  const weather = scene?.weather ? String(CONFIG.weatherEffects?.[scene.weather]?.label ? game.i18n.localize(CONFIG.weatherEffects[scene.weather].label) : scene.weather) : "";
  const dark = scene?.environment?.darknessLevel ?? 0;
  return { era, setting: scene?.name ?? "", time_of_day: dark > 0.6 ? "night" : dark > 0.3 ? "dusk" : "day", weather: weather || "clear", light: "", palette: "", lens: "anamorphic 35mm, gentle film grain" };
}
export const lookText = l => `World and look (identical in every shot): ${STYLE} Era: ${l.era}. Setting: ${l.setting}. Time: ${l.time_of_day}. Weather: ${l.weather}.${l.light ? ` Light: ${l.light}.` : ""}${l.palette ? ` Palette: ${l.palette}.` : ""} Lens: ${l.lens}.`;

/* ---------------- reference kits ---------------- */

const KIT_TASK = `# Task: describe a character, item or place for an AI film's reference sheet
From its game record (and its picture, when given), write how it looks on screen, for a photoreal film: concrete and visual, the same every time. A person: apparent age, build, face, hair, skin, distinguishing marks, clothes and accessories as they'd wear them in this world's era, how they move. An item: size, materials, colours, wear, how it's held. A place: layout, surfaces, light sources, colours, what makes it recognisable.
Also, for a person, six short lines in their own voice for voice samples (varied: calm, angry, afraid, amused, a whisper, a shout), 5 to 15 words each, nothing that names the game or its rules. No real-world politics.`;
const KIT_SCHEMA = { type: "object", additionalProperties: false, required: ["on_screen", "wardrobe", "voice_note", "sample_lines"],
  properties: { on_screen: { type: "string" }, wardrobe: { type: "string" }, voice_note: { type: "string" }, sample_lines: { type: "array", items: { type: "string" } } } };
const VIEWS = {
  person: [["1-front", "front view, head and shoulders, looking at the camera"], ["2-three-quarter", "three-quarter view from the left, waist up"],
    ["3-profile", "side profile from the right, head and shoulders"], ["4-full", "full figure standing, head to toe, relaxed stance"]],
  item: [["1-front", "front view, centred"], ["2-angle", "three-quarter angle"], ["3-detail", "close detail of its most distinctive part"], ["4-in-hand", "held in a hand, for scale"]],
  place: [["1-wide", "wide establishing shot at eye level"], ["2-reverse", "the reverse angle, looking back the other way"], ["3-ground", "low ground-level angle"], ["4-detail", "a close detail that makes the place recognisable"]]
};

/** A subject's kit (on the document's flag), or null. */
export const kitOf = doc => doc?.getFlag?.("mta20", "filmKit") ?? null;

/**
 * Make (or remake) a reference kit for an actor, item or scene.
 * @returns the kit { dir, images[], prompt, voices[], kind }
 */
export async function makeKit(doc, { look = baseLook(), voices = true, onStep = () => {} } = {}) {
  if (!aiReady()) throw new AiError("Set up the AI Assistant first.", { kind: "config" });
  if (!imagesReady() || !canUpload()) throw new AiError("Reference pictures need a picture provider (AI Assistant → Pictures) and permission to save files.", { kind: "config" });
  const kind = doc.documentName === "Scene" ? "place" : doc.documentName === "Item" ? "item" : "person";
  const dir = `${filmRoot()}/kits/${slug(doc.name)}`;
  const src = kind === "place" ? (doc.background?.src || doc.thumb) : doc.img;
  const ref = src && !/mystery-man|icons\/svg/.test(src) ? await asDataUrl(src).catch(() => null) : null;
  onStep(`${doc.name}: describing…`);
  const record = kind === "person" ? [doc.system?.identity?.concept, strip(doc.system?.biography), doc.system?.identity?.affiliation].filter(Boolean).join(". ")
    : kind === "item" ? strip(doc.system?.description) : strip(doc.getFlag?.("mta20", "narration")?.text ?? "");
  const res = await generateStructured({ system: [KIT_TASK], schema: KIT_SCHEMA, name: "film_reference", maxTokens: 1500, images: ref ? [ref] : [],
    context: `${lookText(look)}\n\n<record kind="${kind}" name="${esc(doc.name)}">\n${cut(record, 3000) || "(no notes: go by the picture and the name)"}\n</record>`,
    prompt: `Describe ${doc.name} for the reference sheet.` });
  const d = res.data;
  const describe = `${doc.name}: ${d.on_screen}${d.wardrobe ? ` Wearing: ${d.wardrobe}` : ""}`;
  const backdrop = kind === "place" ? `${lookText(look)}` : `Era: ${look.era}. Plain neutral grey studio backdrop, soft even light, nothing else in frame.`;
  const images = [];
  for (const [file, view] of VIEWS[kind]) {
    onStep(`${doc.name}: ${view}…`);
    const { images: out } = await generateImages({ prompt: `${STYLE} Reference sheet, ${view}. The same ${kind === "place" ? "place" : kind === "item" ? "object" : "person"} as the reference image, identical ${kind === "person" ? "face, build, hair and clothes" : "shape, materials and colours"}. ${describe}. ${backdrop}`,
      n: 1, aspect: kind === "place" ? "16:9" : kind === "person" && file === "4-full" ? "9:16" : "1:1", reference: ref, feature: "Films" });
    if (out[0]) images.push(await saveFile(dir, `${file}.webp`, await shrinkImage(out[0].src, { maxSide: 1280 })));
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
  await doc.setFlag("mta20", "filmKit", kit);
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
You turn the log of a fight into a short cinematic film: 8 to 16 shots of 4 to 10 seconds each, in order, that tell the fight as it happened (who did what, in turn; hits, misses, botches, magick and its cost), seamlessly, like an action film. Vary the camera: establishing wide, tracking, low angle, over the shoulder, close-ups on decisive moments, slow motion for the biggest hit or a botch, a closing shot.`;
const STORY_TASK = form => `# Task: a ${form === "trailer" ? "trailer" : "film episode"} of an adventure from a Mage: The Ascension chronicle, as shots for an AI video maker
You turn what the group played (the session recaps win over the plan; the book chapter and the outcome tell how it went) into ${form === "trailer"
  ? "a 60 to 90 second trailer: 8 to 14 shots of 3 to 8 seconds, cut for intrigue: the hook, rising stakes, glimpses of the key moments and people, a final beat that leaves it open; never give away the ending. A narrator's voiceover can carry it in a few short lines."
  : "an episode that tells the adventure scene by scene: 14 to 24 shots of 4 to 10 seconds, in story order, each scene's key beat, the turning points and how it ended. A narrator's voiceover can bridge scenes, sparingly."}
Vary the camera with intent (establishing wides for each place, close-ups for revelations, movement for action).`;
const SHOT_RULES = `- look: the one world every shot shares (era, setting, time of day, weather, light, palette, lens), consistent with the characters (their era and dress) and the places.
- Each shot: camera (angle, lens, movement), action (what happens, concretely and visually, one beat), subjects (names exactly as given, only who's in frame), place, dialogue (lines the characters say, in character, short; from the sources where they have them), narration (the narrator's voiceover over this shot, or empty), sfx (sound effects), music (the score at that moment), transition into the next shot, seconds.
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
    shots: { type: "array", items: { type: "object", additionalProperties: false, required: ["title", "seconds", "camera", "action", "subjects", "place", "dialogue", "narration", "sfx", "music", "transition"],
      properties: { title: { type: "string" }, seconds: { type: "integer" }, camera: { type: "string" }, action: { type: "string" }, subjects: { type: "array", items: { type: "string" } },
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

/** The prompt to paste: everything the shot needs, cut down (least needed first) to the maker's limit. */
function shotPrompt(s, { look, local, placeKit, placeName, prof }) {
  const spoken = prof.voice !== "none";
  const said = s.dialogue?.length ? (spoken ? `Dialogue: ${s.dialogue.map(l => `${l.speaker} (${l.delivery}): "${l.line}"`).join(" ")}` : `${[...new Set(s.dialogue.map(l => l.speaker))].join(" and ")} speak (mouths moving; no audio).`) : "";
  const vo = spoken && String(s.narration ?? "").trim() ? `Voiceover (narrator): "${s.narration}"` : "";
  const who = full => s.subjects.length ? `In frame: ${s.subjects.map(nm => full ? `${nm} (${local.get(nm)?.prompt ?? nm})` : nm).join("; ")}` : "";
  const where = full => placeKit && full ? `Location: ${placeKit.prompt}` : placeName ? `Location: ${placeName}` : "";
  const shortLook = `Look: ${STYLE.split(".")[0]}. ${look.era}; ${look.setting}; ${look.time_of_day}.`;
  // Each level drops or shortens the least needed part.
  const levels = [
    { look: lookText(look), who: who(true), where: where(true), sfx: true, music: true },
    { look: lookText(look), who: who(true), where: where(true), sfx: true, music: false },
    { look: lookText(look), who: who(true), where: where(false), sfx: false, music: false },
    { look: lookText(look), who: who(false), where: where(false), sfx: false, music: false },
    { look: shortLook, who: who(false), where: where(false), sfx: false, music: false }
  ];
  const build = L => [L.look, `Camera: ${s.camera}`, `Action: ${s.action}`, L.who, L.where, said, vo,
    L.sfx ? `Sound effects: ${s.sfx}` : "", L.music ? `Music: ${s.music}` : ""].filter(Boolean).join("\n");
  if (!prof.promptMax) return build(levels[0]);
  for (const L of levels) { const t = build(L); if (t.length <= prof.promptMax) return t; }
  return cutWord(build(levels.at(-1)), prof.promptMax);
}

/** Kits for actors and scenes, made where missing (when asked). */
async function kitsFor(docs, { look, makeKits, voices, onStep }) {
  const out = new Map();
  for (const d of docs) {
    let k = kitOf(d);
    const hasPicture = d.documentName === "Scene" ? !!(d.background?.src || d.thumb) : true;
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
    for (const p of k.images.slice(0, prof.views)) { onStep(`Copying ${name}'s references…`); out.push(await saveFile(`${dir}/subjects/${slug(name)}`, p.split("/").pop(), await (await fetch(p)).blob())); }
    for (const p of k.voices ?? []) out.push(await saveFile(`${dir}/voices/${slug(name)}`, p.split("/").pop(), await (await fetch(p)).blob()));
    await saveFile(`${dir}/subjects/${slug(name)}`, "prompt.txt", `${k.prompt}\n\n${lookText(look)}`);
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
    const elements = [...s.subjects.filter(nm => local.has(nm)).map(nm => `  ${nm}  (subjects/${slug(nm)}/)`), ...(placeKit ? [`  ${placeName}  (subjects/${slug(placeName)}/)`] : [])].slice(0, prof.maxRefs);
    const audioHead = { bind: "Audio (the lines in the characters' game voices; for the edit, if the maker's bound voices miss):", attach: "Attach this audio:", none: "Audio, to lay over the take in an editor:" }[prof.voice];
    const text = [`SHOT ${n} of ${f.shots.length}: ${s.title}`, `Length: ${len.sec} s${len.sec !== len.wanted ? ` (the shot wants ${len.wanted})` : ""}`, "§",
      `PROMPT (paste this${prof.promptMax ? `; ${prompt.length} of ${prof.promptMax} characters` : ""}):`, prompt, "§",
      "ATTACH",
      prof.grouping === "elements"
        ? `Elements to use (${elements.length}, of the ${prof.maxRefs} allowed; each made once in ${prof.key === "kling" ? "Kling's Element Library" : prof.label} from subjects/<name>/, the first view as the main image):\n${elements.join("\n") || "  (none)"}`
        : `Attach these references (${refs.length}, of the ${prof.maxRefs} allowed):\n${refs.map(p => `  ${rel(p)}`).join("\n") || "  (none)"}`,
      audio.length ? `${audioHead}\n${audio.map(p => `  ${rel(p)}`).join("\n")}` : "", "§",
      "NOTES",
      prof.voice === "none" && s.dialogue?.length ? `Dialogue:\n${s.dialogue.map(l => `  ${l.speaker} (${l.delivery}): "${l.line}"`).join("\n")}` : "",
      prof.voice === "none" && String(s.narration ?? "").trim() ? `Voiceover (narrator): "${s.narration}"` : "",
      prof.promptMax && !prompt.includes("Sound effects:") ? `Sound effects: ${s.sfx}` : "",
      prof.promptMax && !prompt.includes("Music:") ? `Music: ${s.music}` : "",
      `Transition: ${s.transition}`].filter(x => x !== "").join("\n").replace(/^§$/gm, "").replace(/\n{3,}/g, "\n\n");
    await saveFile(`${dir}/shots`, `${n}.txt`, text);
    shots.push({ n, ...s, seconds: len.sec, place: placeName, refs: refs.map(rel), audio: audio.map(rel) });
  }
  onStep("Writing the script…");
  const total = shots.reduce((t, s) => t + (Number(s.seconds) || 0), 0);
  const script = [`# ${f.title}`, "", `*${f.logline}*`, "", `${header} · ${fmt()} · ${shots.length} shots, about ${total} s`, "", `**Look.** ${lookText(look)}`, "", `**Music.** ${f.music}`, "",
    ...shots.map(s => `## ${s.n}. ${s.title} (${s.seconds} s)\n**Camera:** ${s.camera}${s.place ? ` · *${s.place}*` : ""}\n\n${s.action}\n\n${s.dialogue?.length ? s.dialogue.map(l => `> **${l.speaker}** (${l.delivery}): ${l.line}`).join("\n") + "\n\n" : ""}${String(s.narration ?? "").trim() ? `> *Voiceover:* ${s.narration}\n\n` : ""}*Sound:* ${s.sfx} · *Music:* ${s.music} · *Then:* ${s.transition}\n`)].join("\n");
  await saveFile(dir, "script.md", script, "text/markdown");
  await saveFile(dir, "music.txt", `${f.title}: the score\n\n${f.music}\n\n${shots.map(s => `${s.n}: ${s.music}`).join("\n")}\n`);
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
  const narration = strip(scene?.getFlag?.("mta20", "narration")?.text ?? "");
  const res = await generateStructured({ system: [`${FILM_TASK}\n${SHOT_RULES}`], schema: filmSchema(null), name: "fight_film", maxTokens: 9000,
    context: [`The scene: ${scene?.name ?? "unknown"}${narration ? `. ${cut(narration, 1200)}` : ""}. ${lookText(look0)}`, `<cast>\n${cast}\n</cast>`, `<fight_log>\n${fightLog(fight)}\n</fight_log>`].join("\n\n"),
    prompt: `Make the film of this fight. Subjects must be named exactly: ${actors.map(a => a.name).join(", ")}.` });
  const f = res.data;
  const storyFolder = story ?? await storyOf(scene);
  const dir = `${filmRoot()}/${storyFolder ? slug(storyFolder.name) : "other"}/${slug(f.title || fight.name)}-${Date.now().toString(36)}`;
  return writeFilmKit({ dir, f, look: mergeLook(look0, f.look), actors, kits, placeKits, sceneOf: s => (s.place === true && scene ? scene.name : ""), voices,
    header: `${fight.name}${storyFolder ? ` · ${storyFolder.name}` : ""}`, onStep });
}

/* ---------------- an adventure's film ---------------- */

/** What an adventure is made of, for its film: sources, its cast (its NPCs and the player characters it names), its places. */
export async function storySources(folder) {
  const A = await import("./adventures.mjs");
  const { chronicle } = await import("./chronicle.mjs");
  const { namesOf } = await import("./voice-input.mjs");
  const text = j => strip(j.pages.contents.map(p => p.text?.content ?? "").join(" "));
  const plan = A.journalsIn(folder).filter(j => !j.getFlag("mta20", "adventureOutcome")).map(j => `<journal name="${esc(j.name)}">\n${cut(text(j), 5000)}\n</journal>`).join("\n").slice(0, 12000);
  const recaps = A.adventureRecaps(folder).map(j => `## ${j.name}\n${cut(text(j), 5000)}`).join("\n\n").slice(0, 16000);
  const outcome = A.outcomeJournal(folder) ? cut(text(A.outcomeJournal(folder)), 4000) : "";
  const book = game.journal.find(j => (j.getFlag("mta20", "book")?.chapters ?? []).some(c => c.folder === folder.id));
  const chapter = book ? (() => { const c = book.getFlag("mta20", "book").chapters.find(x => x.folder === folder.id); return cut(text({ pages: { contents: [book.pages.get(c.page)].filter(Boolean) } }), 9000); })() : "";
  const all = `${plan} ${recaps} ${outcome} ${chapter}`.toLowerCase();
  const pcs = game.actors.filter(a => a.hasPlayerOwner && namesOf(a.name).some(n => n.length >= 3 && all.includes(n.toLowerCase())));
  const npcs = A.adventureActors(folder).filter(a => !a.hasPlayerOwner);
  const cast = [...new Set([...pcs, ...npcs])].slice(0, 10);
  const sf = game.folders.find(x => x.type === "Scene" && x.name === folder.name);
  const scenes = (sf ? game.scenes.filter(s => s.folder?.id === sf.id || s.folder?.folder?.id === sf.id) : []).slice(0, 4);
  const c = chronicle();
  const world = [...c.cast.filter(p => cast.some(a => a.name === p.name)).map(p => `- ${p.name} (${p.fate}): ${p.now}`), ...c.places.map(p => `- Place: ${p.name}: ${p.now}`)].join("\n");
  return { plan, recaps, outcome, chapter, cast, scenes, world };
}

/**
 * Write an adventure's film kit: a trailer (60-90 s) or an episode (scene by scene).
 * @returns { dir, title, shots, journal }
 */
export async function makeStoryFilm(folder, { form = "trailer", makeKits = true, voices = true, onStep = () => {} } = {}) {
  if (!aiReady()) throw new AiError("Set up the AI Assistant first.", { kind: "config" });
  const src = await storySources(folder);
  if (!src.plan && !src.recaps && !src.outcome && !src.chapter) throw new Error(`"${folder.name}" has nothing to film yet (no journals, recaps, outcome or book chapter).`);
  const look0 = baseLook(src.scenes[0] ?? canvas?.scene);
  const kits = await kitsFor(src.cast, { look: look0, makeKits, voices, onStep });
  const placeKits = await kitsFor(src.scenes, { look: look0, makeKits, voices: false, onStep });
  onStep(`Writing the ${form}'s shot list…`);
  const placeNames = src.scenes.map(s => s.name);
  const res = await generateStructured({ system: [`${STORY_TASK(form)}\n${SHOT_RULES}`], schema: filmSchema(placeNames), name: "story_film", maxTokens: 12000,
    context: [lookText(look0), `<cast>\n${src.cast.map(a => `- ${a.name}: ${kitOf(a)?.prompt ?? a.system?.identity?.concept ?? ""}`).join("\n")}\n</cast>`,
      placeNames.length ? `Places (use these names): ${placeNames.join(", ")}.` : "", src.world ? `<chronicle>\n${src.world}\n</chronicle>` : "",
      src.chapter ? `<book_chapter>\n${src.chapter}\n</book_chapter>` : "", src.recaps ? `<what_happened_at_the_table>\n${src.recaps}\n</what_happened_at_the_table>` : "",
      src.outcome ? `<outcome>\n${src.outcome}\n</outcome>` : "", src.plan ? `<the_plan>\n${src.plan}\n</the_plan>` : ""].filter(Boolean).join("\n\n"),
    prompt: `Make the ${form} of "${folder.name}". Subjects must be named exactly: ${src.cast.map(a => a.name).join(", ") || "(no named cast)"}.` });
  const f = res.data;
  const dir = `${filmRoot()}/${slug(folder.name)}/${form}-${slug(f.title || folder.name)}-${Date.now().toString(36)}`;
  return writeFilmKit({ dir, f, look: mergeLook(look0, f.look), actors: src.cast, kits, placeKits, sceneOf: s => (typeof s.place === "string" ? s.place : ""), voices,
    header: `${form === "trailer" ? "Trailer" : "Episode"} · ${folder.name}`, onStep });
}

export async function storyFilmDialog(folder) {
  if (!game.user.isGM || !folder) return;
  if (!aiReady()) return ui.notifications.warn("Set up the AI Assistant first (Game Settings → Configure AI Assistant).");
  const src = await storySources(folder);
  const missing = [...src.cast, ...src.scenes].filter(d => !kitOf(d));
  const r = await DialogV2.prompt({
    window: { title: `A film kit: ${folder.name}`, icon: "fa-solid fa-film" }, classes: ["mta20", "mta-dialog"], position: { width: 620 },
    content: `<p>The AI turns this adventure (its book chapter, session recaps, outcome and plan, with the Chronicle) into shots for your AI video maker, with the references, the lines and a narrator's voiceover, in <code>Data/${esc(filmRoot())}/${esc(slug(folder.name))}/</code>.</p>
      <label class="mta-check"><input type="radio" name="form" value="trailer" checked> <b>Trailer</b>: 60 to 90 seconds, the hook and the stakes, no ending given away</label>
      <label class="mta-check"><input type="radio" name="form" value="episode"> <b>Episode</b>: the adventure scene by scene, as it happened</label>
      <p><b>Cast:</b> ${src.cast.map(a => `${esc(a.name)}${kitOf(a) ? ' <i class="fa-solid fa-check" data-tooltip="Has a reference kit"></i>' : ""}`).join(", ") || "(none found)"}${src.scenes.length ? `<br><b>Places:</b> ${src.scenes.map(s => `${esc(s.name)}${kitOf(s) ? ' <i class="fa-solid fa-check"></i>' : ""}`).join(", ")}` : ""}</p>
      ${missing.length ? `<label class="mta-check"><input type="checkbox" name="kits" checked> Make reference kits for ${missing.length} without one (roughly $0.30 each)</label>` : ""}
      <label class="mta-check"><input type="checkbox" name="voices" ${anyVoiceReady() ? "checked" : "disabled"}> Speak the lines and the voiceover</label>`,
    ok: { label: "Make the film kit", icon: "fa-solid fa-film", callback: (ev, btn) => ({ form: btn.form.querySelector("input[name=form]:checked")?.value ?? "trailer", kits: !!btn.form.elements.kits?.checked, voices: !!btn.form.elements.voices?.checked }) },
    rejectClose: false
  });
  if (!r) return;
  const note = ui.notifications.info("Making the film kit…", { permanent: true });
  try {
    const out = await makeStoryFilm(folder, { form: r.form, makeKits: r.kits, voices: r.voices, onStep: t => { try { note?.update?.({ message: `Film: ${t}` }); } catch { /* old notifications */ } } });
    ui.notifications.info(`"${out.title}": ${out.shots.length} shots in Data/${out.dir}`);
    out.journal.sheet.render(true);
  } catch (err) { ui.notifications.error(`The film kit couldn't be made: ${err.message}`); }
  finally { try { note?.remove?.(); ui.notifications.remove?.(note); } catch { /* gone */ } }
}

/** README.txt for the kit, in the profile's terms. */
function readmeFor(prof, title, n) {
  const views = prof.views === 1 ? "its front view" : `its ${prof.views} views`;
  const lengths = prof.lengths ? `Each shot's length is set to one ${prof.label} offers (${prof.lengths} s); "Length" in the shot says it.` : `Set the length to the shot's "Length".`;
  const prompt = prof.promptMax ? `The PROMPT block fits ${prof.label}'s ${prof.promptMax}-character box (the least needed details were dropped first; they're under NOTES).` : `The PROMPT block holds the whole shot, with the "World and look" line that keeps every shot in the same world.`;
  const voice = {
    bind: `For a character, bind a voice: voices/<name>/voice-profile.mp3 (about 20 seconds of their game voice); the shorter voice-1…6 clips are there too.`,
    attach: `If the shot lists audio, attach it: those are the lines spoken in that shot, in the characters' voices (and the narrator's voiceover). voices/<name>/ has samples of each voice, for tools that learn a voice from samples.`,
    none: `${prof.label} makes no sound here: the shot's lines are spoken in the characters' voices as audio files; lay them over the take in an editor (the words are under NOTES).`
  }[prof.voice];
  const head = `${title}: a film kit for ${prof.label}

Made by the Mage: The Ascension 20th system for Foundry VTT. ${n} shots, each a file in shots/: PROMPT (paste it), ATTACH (what goes with it), NOTES.
`;
  const tail = ` Put the takes in order (01, 02, …) in any editor; music.txt is the brief for the score.

subjects/<name>/: ${views} and prompt.txt (how it looks on screen). script.md: the whole storyboard.${prof.notes ? `\n\nNotes for ${prof.label}:\n${prof.notes}` : ""}
`;
  if (prof.grouping === "elements") return `${head}
Once: make each folder in subjects/ a reusable ${prof.key === "kling" ? "Element (Kling → Element Library → new Element)" : `character / element in ${prof.label}`}:
 1. Name it as the folder's person, thing or place (the names the shots use).
 2. Upload ${views}: 1-front (or 1-wide for a place) as the main image${prof.views > 1 ? ", the others as additional images" : ""}.
 3. ${voice}

Then, shot by shot (shots/01.txt, 02.txt, …):
 4. New video with ${prof.key === "kling" ? "Elements" : "your saved elements"}; pick the ones listed under "Elements to use" (up to ${prof.maxRefs}).
 5. Paste the PROMPT block. ${prompt}
 6. ${lengths} Generate; keep the take you like.
 7.${tail}`;
  return `${head}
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
      <label>Voices ${sel("voice", { attach: "Attach each shot's spoken lines as audio", bind: "Bind a voice sample to each character", none: "No audio: lay the lines over the takes in an editor" }, c.voice)}</label>
      <label>Prompt limit, characters (0: none) <input type="number" name="promptMax" min="0" value="${c.promptMax}"></label>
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
      await game.settings.set("mta20", "filmCustom", { label: f.label.value, grouping: f.grouping.value, maxRefs: Number(f.maxRefs.value), views: Number(f.views.value), voice: f.voice.value, promptMax: Number(f.promptMax.value), lengths: f.lengths.value, notes: f.notes.value });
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
      ${missing.length ? `<label class="mta-check"><input type="checkbox" name="kits" checked> Make reference kits for ${missing.length} without one (four photoreal views from their portrait, a description, six voice samples; roughly $0.30 each)</label>` : ""}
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
    onClick: async (ev, li) => { const d = getDoc(li); try { ui.notifications.info(`Making ${d.name}'s reference kit…`); const k = await makeKit(d); ui.notifications.info(`${d.name}'s kit: ${k.images.length} views${k.voices.length ? `, ${k.voices.length} voice samples` : ""}, in Data/${k.dir}`); } catch (err) { ui.notifications.error(err.message); } } });
  Hooks.on("getActorContextOptions", (app, options) => options.push(kitOption(li => game.actors.get(li.dataset.entryId ?? li.dataset.documentId))));
  Hooks.on("getSceneContextOptions", (app, options) => options.push(kitOption(li => game.scenes.get(li.dataset.entryId ?? li.dataset.documentId))));
}
