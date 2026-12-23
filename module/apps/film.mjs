/**
 * Films from play (Storyteller): a "film kit" for an AI video maker (Dreamina / Seedance and the like), written into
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
 *    storyboard), music.txt and README.txt (how to take it to Dreamina). Written to <story>/<fight>/: the story is the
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
const MAX_REFS = 12;   // Seedance 2.0 takes up to 12 reference files a generation (Dreamina's FAQ)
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
You turn the log of a fight into a short cinematic film: 8 to 16 shots of 4 to 10 seconds each, in order, that tell the fight as it happened (who did what, in turn; hits, misses, botches, magick and its cost), seamlessly, like an action film. Vary the camera: establishing wide, tracking, low angle, over the shoulder, close-ups on decisive moments, slow motion for the biggest hit or a botch, a closing shot.
- look: the one world every shot shares (era, setting, time of day, weather, light, palette, lens), consistent with the characters (their era and dress) and the scene.
- Each shot: camera (angle, lens, movement), action (what happens, concretely and visually, one beat), subjects (names exactly as given, only who's in frame), place (true when the location's references matter), dialogue (lines the characters say, in character, short; from the log where it has them), sfx (sound effects), music (the score at that moment), transition into the next shot, seconds.
- music: a brief for the score (mood, tempo, instruments, where it rises and falls).
- Magick looks like the characters' style (a Hermetic's sigils, a technomancer's devices), coincidental magick looks like luck, vulgar magick is spectacular; Paradox shows as reality pushing back.
- Photoreal. No gore beyond what the log says; no real-world politics; nothing that names the game or its rules on screen.`;
const FILM_SCHEMA = { type: "object", additionalProperties: false, required: ["title", "logline", "look", "music", "shots"],
  properties: {
    title: { type: "string" }, logline: { type: "string" },
    look: { type: "object", additionalProperties: false, required: ["era", "setting", "time_of_day", "weather", "light", "palette", "lens"],
      properties: { era: { type: "string" }, setting: { type: "string" }, time_of_day: { type: "string" }, weather: { type: "string" }, light: { type: "string" }, palette: { type: "string" }, lens: { type: "string" } } },
    music: { type: "string" },
    shots: { type: "array", items: { type: "object", additionalProperties: false, required: ["title", "seconds", "camera", "action", "subjects", "place", "dialogue", "sfx", "music", "transition"],
      properties: { title: { type: "string" }, seconds: { type: "integer" }, camera: { type: "string" }, action: { type: "string" }, subjects: { type: "array", items: { type: "string" } }, place: { type: "boolean" },
        dialogue: { type: "array", items: { type: "object", additionalProperties: false, required: ["speaker", "line", "delivery"], properties: { speaker: { type: "string" }, line: { type: "string" }, delivery: { type: "string" } } } },
        sfx: { type: "string" }, music: { type: "string" }, transition: { type: "string" } } } }
  } };

/** The references for a shot, within the video maker's limit: two views of each person, then the place, then more views. */
function shotRefs(shot, kits, placeKit) {
  const out = [], people = shot.subjects.map(n => kits.get(n)).filter(Boolean);
  for (const k of people) out.push(...k.images.slice(0, 2));
  if (shot.place && placeKit) out.push(...placeKit.images.slice(0, 2));
  for (const k of people) out.push(...k.images.slice(2));
  return [...new Set(out)].slice(0, MAX_REFS);
}

/**
 * Write a fight's film kit. `fight`: { name, scene (id), actors (uuids), from, to } (from the end-of-combat card).
 * @returns { dir, title, shots, journal }
 */
export async function makeFightFilm(fight, { story = null, makeKits = true, voices = true, onStep = () => {} } = {}) {
  if (!aiReady()) throw new AiError("Set up the AI Assistant first.", { kind: "config" });
  const scene = game.scenes.get(fight.scene) ?? canvas?.scene;
  const actors = (fight.actors ?? []).map(u => fromUuidSync(u)).filter(Boolean);
  const look0 = baseLook(scene);
  // Reference kits: made for those who haven't one.
  const kits = new Map();
  for (const a of actors) {
    let k = kitOf(a);
    if (!k && makeKits) { try { k = await makeKit(a, { look: look0, voices, onStep }); } catch (err) { if (err?.kind === "config") throw err; console.warn("mta20 | kit", err); } }
    if (k) kits.set(a.name, k);
  }
  let placeKit = scene ? kitOf(scene) : null;
  if (!placeKit && scene && makeKits && (scene.background?.src || scene.thumb)) { try { placeKit = await makeKit(scene, { look: look0, onStep }); } catch (err) { console.warn("mta20 | place kit", err); } }
  // The shot list.
  onStep("Writing the shot list…");
  const cast = actors.map(a => `- ${a.name}: ${kitOf(a)?.prompt ?? a.system?.identity?.concept ?? ""}`).join("\n");
  const narration = strip(scene?.getFlag?.("mta20", "narration")?.text ?? "");
  const res = await generateStructured({ system: [FILM_TASK], schema: FILM_SCHEMA, name: "fight_film", maxTokens: 9000,
    context: [`The scene: ${scene?.name ?? "unknown"}${narration ? `. ${cut(narration, 1200)}` : ""}. ${lookText(look0)}`, `<cast>\n${cast}\n</cast>`, `<fight_log>\n${fightLog(fight)}\n</fight_log>`].join("\n\n"),
    prompt: `Make the film of this fight. Subjects must be named exactly: ${actors.map(a => a.name).join(", ")}.` });
  const f = res.data;
  const look = { ...look0, ...Object.fromEntries(Object.entries(f.look ?? {}).filter(([, v]) => String(v ?? "").trim())) };
  // Where it goes: <story>/<fight>.
  const storyFolder = story ?? await storyOf(scene);
  const dir = `${filmRoot()}/${storyFolder ? slug(storyFolder.name) : "other"}/${slug(f.title || fight.name)}-${Date.now().toString(36)}`;
  // Subjects in the film's folder, so it travels as one.
  const copy = async (k, name) => { const out = []; for (const p of k.images) { onStep(`Copying ${name}'s references…`); out.push(await saveFile(`${dir}/subjects/${slug(name)}`, p.split("/").pop(), await (await fetch(p)).blob())); }
    for (const p of k.voices ?? []) out.push(await saveFile(`${dir}/voices/${slug(name)}`, p.split("/").pop(), await (await fetch(p)).blob()));
    await saveFile(`${dir}/subjects/${slug(name)}`, "prompt.txt", `${k.prompt}\n\n${lookText(look)}`); return out; };
  const local = new Map();
  for (const [n, k] of kits) { const files = await copy(k, n); local.set(n, { ...k, images: files.filter(p => /\.(webp|png|jpe?g)$/i.test(p)), voices: files.filter(p => /\.(mp3|wav|ogg)$/i.test(p)) }); }
  const placeLocal = placeKit ? { ...placeKit, images: (await copy(placeKit, scene.name)).filter(p => /\.(webp|png|jpe?g)$/i.test(p)) } : null;
  const rel = p => p.slice(dir.length + 1);
  // Shots: a prompt file each, and their lines spoken.
  const shots = [];
  for (const [i, s] of (f.shots ?? []).entries()) {
    const n = String(i + 1).padStart(2, "0"), refs = shotRefs(s, local, placeLocal);
    const audio = [];
    if (voices && anyVoiceReady()) for (const [j, l] of (s.dialogue ?? []).entries()) {
      const actor = actors.find(a => a.name === l.speaker);
      onStep(`Shot ${n}: ${l.speaker}'s line…`);
      try {
        const { profileFor } = await import("./npc-voice.mjs");
        const p = actor ? await profileFor(actor).catch(() => null) : null;
        const { blob, ext } = await speak(l.line, { provider: p?.provider, voice: p?.voice, notes: [p?.notes, l.delivery].filter(Boolean).join("; "), speed: p?.speed, feature: "Films" });
        audio.push(await saveFile(`${dir}/shots`, `${n}-${j + 1}-${slug(l.speaker)}.${ext}`, blob));
      } catch (err) { console.warn("mta20 | film line", err); }
    }
    const text = [`SHOT ${n} of ${f.shots.length}: ${s.title} (${s.seconds} s)`, "", lookText(look), "",
      `Camera: ${s.camera}`, `Action: ${s.action}`,
      s.subjects.length ? `In frame: ${s.subjects.map(nm => `${nm} (${local.get(nm)?.prompt ?? nm})`).join("; ")}` : "",
      s.place && placeLocal ? `Location: ${placeLocal.prompt}` : "",
      s.dialogue?.length ? `Dialogue:\n${s.dialogue.map(l => `  ${l.speaker} (${l.delivery}): "${l.line}"`).join("\n")}` : "Dialogue: none",
      `Sound effects: ${s.sfx}`, `Music: ${s.music}`, `Transition: ${s.transition}`, "",
      `Attach these references (${refs.length}, of the ${MAX_REFS} allowed):\n${refs.map(p => `  ${rel(p)}`).join("\n") || "  (none)"}`,
      audio.length ? `Attach this audio:\n${audio.map(p => `  ${rel(p)}`).join("\n")}` : ""].filter(x => x !== "").join("\n");
    await saveFile(`${dir}/shots`, `${n}.txt`, text);
    shots.push({ n, ...s, refs: refs.map(rel), audio: audio.map(rel) });
  }
  onStep("Writing the script…");
  const total = shots.reduce((t, s) => t + (Number(s.seconds) || 0), 0);
  const script = [`# ${f.title}`, "", `*${f.logline}*`, "", `${fight.name}${storyFolder ? ` · ${storyFolder.name}` : ""} · ${fmt()} · ${shots.length} shots, about ${total} s`, "", `**Look.** ${lookText(look)}`, "", `**Music.** ${f.music}`, "",
    ...shots.map(s => `## ${s.n}. ${s.title} (${s.seconds} s)\n**Camera:** ${s.camera}\n\n${s.action}\n\n${s.dialogue?.length ? s.dialogue.map(l => `> **${l.speaker}** (${l.delivery}): ${l.line}`).join("\n") + "\n\n" : ""}*Sound:* ${s.sfx} · *Music:* ${s.music} · *Then:* ${s.transition}\n`)].join("\n");
  await saveFile(dir, "script.md", script, "text/markdown");
  await saveFile(dir, "music.txt", `${f.title}: the score\n\n${f.music}\n\n${shots.map(s => `${s.n}: ${s.music}`).join("\n")}\n`);
  await saveFile(dir, "README.txt", README(f.title, shots.length));
  // A journal to find it again: the storyboard with the folder's path.
  const jf = game.folders.find(x => x.type === "JournalEntry" && x.name === "Films") ?? await Folder.implementation.create({ name: "Films", type: "JournalEntry", color: "#3a1d5e" });
  const journal = await JournalEntry.implementation.create({ name: `Film: ${f.title}`, folder: jf.id, ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE }, flags: { mta20: { film: { dir, fight: fight.name } } },
    pages: [{ name: "Storyboard", type: "text", text: { content: `<p><b>Folder:</b> <code>Data/${esc(dir)}</code></p><p><em>${esc(f.logline)}</em></p><p>${esc(lookText(look))}</p>${shots.map(s => `<h3>${s.n}. ${esc(s.title)} (${s.seconds} s)</h3><p><b>${esc(s.camera)}</b></p><p>${esc(s.action)}</p>${s.dialogue?.length ? `<blockquote>${s.dialogue.map(l => `<p><b>${esc(l.speaker)}</b>: ${esc(l.line)}</p>`).join("")}</blockquote>` : ""}`).join("")}` } }] });
  return { dir, title: f.title, shots, journal };
}

const README = (title, n) => `${title}: a film kit for an AI video maker

Made by the Mage: The Ascension 20th system for Foundry VTT. ${n} shots, each a file in shots/.

How to make it in Dreamina (Seedance), shot by shot:
 1. New video, with references ("reference" or "all-round reference" mode).
 2. Upload the files listed under "Attach these references" in the shot's .txt (all inside this folder;
    Seedance 2.0 takes up to 12). They're views of the people and the place in the shot.
 3. If the shot lists audio, attach it: those are the lines spoken in that shot, in the characters' voices.
    voices/<name>/ has six samples of each voice, for tools that learn a voice from samples.
 4. Paste the whole .txt as the prompt (the "World and look" block keeps every shot the same world).
 5. Set the length to the shot's seconds; generate; keep the take you like.
 6. Put the takes in order (01, 02, …) in any editor; music.txt is the brief for the score.

subjects/<name>/: four reference views and prompt.txt (how it looks on screen).
script.md: the whole storyboard.
`;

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
    content: `<p>The AI turns this fight into a shot list for an AI video maker (Dreamina / Seedance and the like): a prompt per shot, the references to attach, the lines spoken in the characters' voices, a storyboard and a music brief, in the world's folder.</p>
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
  // An actor's (or item's, or scene's) reference kit from its right-click menu.
  const kitOption = getDoc => ({ label: "Make a film reference kit", icon: "fa-solid fa-film", visible: li => game.user.isGM && !!getDoc(li),
    onClick: async (ev, li) => { const d = getDoc(li); try { ui.notifications.info(`Making ${d.name}'s reference kit…`); const k = await makeKit(d); ui.notifications.info(`${d.name}'s kit: ${k.images.length} views${k.voices.length ? `, ${k.voices.length} voice samples` : ""}, in Data/${k.dir}`); } catch (err) { ui.notifications.error(err.message); } } });
  Hooks.on("getActorContextOptions", (app, options) => options.push(kitOption(li => game.actors.get(li.dataset.entryId ?? li.dataset.documentId))));
  Hooks.on("getSceneContextOptions", (app, options) => options.push(kitOption(li => game.scenes.get(li.dataset.entryId ?? li.dataset.documentId))));
}
