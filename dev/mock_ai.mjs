// Local mock of the AI providers' APIs, for testing the mta20 AI features with no cost: the Anthropic Messages API,
// the xAI and OpenAI Responses API, Gemini generateContent and Interactions, and each company's pictures, speech, speech
// to text, video, music and sound-effect endpoints, each answering in that API's own shape (see the docs cited in
// module/ai/*.mjs). Mounts: xAI and Anthropic at /v1, OpenAI at /openai/v1, Gemini at /gemini/v1beta, ElevenLabs at
// /elevenlabs/v1. New endpoints refuse a request that lacks the fields the real API requires (400), so a test that
// passes sent the right shape.
import http from "node:http";
import fs from "node:fs";
const LOG = process.argv[2] ?? "mock_ai_log.jsonl";

const character = {
  name: "Vivian Okafor", concept: "Retired stage magician", nature: "Bon Vivant", demeanor: "Showman", essence: "Questing",
  affiliation: "Cult of Ecstasy", sect: "Hollow-adjacent Sahajiya", affinity: "time",
  // Deliberately over budget: Attributes 8/6/4, Arete 4, Spheres 9 dots including Time 4 -> the repair pass must fix it.
  attributes: { strength: 2, dexterity: 4, stamina: 2, charisma: 5, manipulation: 4, appearance: 3, perception: 3, intelligence: 3, wits: 4 },
  abilities: [{ key: "subterfuge", value: 4, specialty: "Misdirection" }, { key: "expression", value: 3, specialty: "" }, { key: "awareness", value: 2, specialty: "" },
    { key: "alertness", value: 2, specialty: "" }, { key: "art", value: 3, specialty: "" }, { key: "empathy", value: 2, specialty: "" }, { key: "occult", value: 2, specialty: "" },
    { key: "etiquette", value: 2, specialty: "" }, { key: "stealth", value: 2, specialty: "" }, { key: "craft", value: 2, specialty: "Props" }, { key: "esoterica", value: 1, specialty: "" }],
  secondary: [{ name: "Sleight of Hand", group: "skill", value: 3, specialty: "" }],
  backgrounds: [{ name: "Avatar", value: 3 }, { name: "Contacts", value: 3 }, { name: "Resources", value: 2 }],
  merits: [{ name: "Acute Senses", value: 1 }], flaws: [{ name: "Nightmares", value: 1 }],
  spheres: { correspondence: 0, entropy: 2, forces: 0, life: 0, matter: 0, mind: 3, prime: 0, spirit: 0, time: 4 },
  arete: 4, willpower: 6, quintessence: 3, paths: [],
  rotes: [{ name: "The Card You Were Thinking Of", from_compendium: false, spheres: { correspondence: 0, entropy: 1, forces: 0, life: 0, matter: 0, mind: 1, prime: 0, spirit: 0, time: 0 }, style: "coincidental", description: "Reads a mark's choice and nudges the deck." },
    { name: "Stop the Clock", from_compendium: false, spheres: { correspondence: 0, entropy: 0, forces: 0, life: 0, matter: 0, mind: 0, prime: 0, spirit: 0, time: 4 }, style: "vulgar", description: "Freezes a moment." }],
  gear: ["Deck of marked cards", "Knife"],
  focus: { paradigm: "Reality is a performance that can be rewritten by the right misdirection.", practice: "Crazy Wisdom", instruments: "Cards, patter, stage props, music" },
  biography: "Vivian spent thirty years on cruise-ship stages.\n\nA séance in Chicago went wrong, and something answered.", storyteller_notes: "Her dead assistant's ghost may still be around.",
  spirit: { willpower: 0, rage: 0, gnosis: 0, essence: 0, charms: [] }
};
// A hedge sorcerer (asked for with the Sorcerer template's line): Paths, rituals on the ladder, a casting Attribute and
// affinity Path; one Willpower dot over budget, so the repair pass has something to do.
const sorcererCharacter = {
  name: "Marta Kessel", concept: "Bookbinder who reads fortunes", nature: "Survivor", demeanor: "Gallant", essence: "Pattern",
  affiliation: "", sect: "", affinity: "none",
  attributes: { strength: 2, dexterity: 3, stamina: 2, charisma: 2, manipulation: 2, appearance: 2, perception: 3, intelligence: 4, wits: 3 },
  abilities: [{ key: "occult", value: 3, specialty: "" }, { key: "academics", value: 3, specialty: "" }, { key: "investigation", value: 3, specialty: "" }, { key: "esoterica", value: 2, specialty: "" },
    { key: "alertness", value: 3, specialty: "" }, { key: "awareness", value: 2, specialty: "" }, { key: "empathy", value: 2, specialty: "" }, { key: "research", value: 3, specialty: "" }, { key: "craft", value: 1, specialty: "Bookbinding" }],
  secondary: [], backgrounds: [{ name: "Library", value: 3 }, { name: "Mentor", value: 2 }], merits: [], flaws: [],
  spheres: { correspondence: 0, entropy: 0, forces: 0, life: 0, matter: 0, mind: 0, prime: 0, spirit: 0, time: 0 }, arete: 0, willpower: 9, quintessence: 0,
  paths: [{ name: "Divination", value: 3, detail: "" }, { name: "Conjuration", value: 2, detail: "" }], phenomena: [],
  rituals: [{ name: "Reading the Leaves", path: "Divination", level: 1 }, { name: "The Second Sight", path: "Divination", level: 2 }, { name: "Calling the Lost Thing", path: "Conjuration", level: 1 }],
  casting_attribute: "intelligence", affinity_path: "Divination",
  rotes: [], gear: [], focus: { paradigm: "", practice: "", instruments: "" },
  biography: "Marta binds books in a cellar shop and reads fortunes for the neighbours.", storyteller_notes: "",
  spirit: { willpower: 0, rage: 0, gnosis: 0, essence: 0, charms: [] }
};
// A Victorian-era Hermetic (asked for with the Victorian mage line): Finance (the computer key) in her Knowledges.
const victorianCharacter = { ...character, name: "Lavinia Ashcombe", concept: "Hermetic scholar of the British Museum", affiliation: "Order of Hermes", sect: "House Bonisagus", affinity: "forces",
  abilities: [...character.abilities, { key: "computer", value: 2, specialty: "Consols" }],
  spheres: { correspondence: 1, entropy: 0, forces: 3, life: 0, matter: 0, mind: 1, prime: 1, spirit: 0, time: 0 }, arete: 3,
  biography: "Lavinia keeps the Museum's lesser catalogue and its larger secrets.", storyteller_notes: "" };
const effect = {
  title: "Forgotten Footsteps", summary: "The guard's memory of the intruders blurs, and the fire door's lock simply gives.",
  spheres: [{ sphere: "mind", rank: 3, purpose: "Erase a short recent memory" }, { sphere: "matter", rank: 2, purpose: "Shift the lock's tumblers" }],
  style: "coincidental", style_reason: "Guards misremember things and locks fail.", coincidental_version: "",
  difficulty: 6, suggested_successes: 3, successes: "Three successes erase the last few minutes cleanly.", duration_and_range: "Touch or line of sight; permanent for the memory.",
  quintessence_needed: false, quintessence_note: "", focus_suggestions: "A whispered patter and a flourish of a card.",
  alternatives: [{ spheres: "Mind 2", note: "Just make him look away for a moment." }], feasible: true, feasibility_note: "", rules_notes: "Mind 3 affects another's thoughts (M20 p. 524)."
};

// A deliberately wrong translation (for the rules guardrails): healing and teleporting with neither Life nor
// Correspondence 3, and difficulty 5 where Correspondence 2 vulgar is 6 by the rules. Asked for with "Patch and Pull test".
const wrongEffect = {
  title: "Patch and Pull", summary: "Pip's gunshot wound closes and the two of them blink home.",
  spheres: [{ sphere: "correspondence", rank: 2, purpose: "Reach home" }, { sphere: "prime", rank: 2, purpose: "Fuel the working" }],
  style: "vulgar", style_reason: "Wounds don't close and people don't vanish in front of anyone.", coincidental_version: "",
  difficulty: 5, suggested_successes: 3, successes: "Three successes close the wound and make the jump.", duration_and_range: "Touch; home.",
  quintessence_needed: false, quintessence_note: "", focus_suggestions: "A field dressing and a house key.",
  alternatives: [], feasible: true, feasibility_note: "", rules_notes: ""
};

const tarotJournal = { title: "The Chantry Under Siege", summary: "A week of pressure on the cabal's Chantry, ending in a chance to set things right.",
  sections: [{ heading: "The situation", text: "The Tower suggests a sudden crisis.\n\nThe Queen of Questing pushes back." }, { heading: "How it might end", text: "The Nine of Pattern promises order restored." }],
  npcs: [{ name: "Sister Odile", role: "A Chorister who warns them first" }], hooks: ["A crack appears in the Chantry wall overnight.", "A Syndicate buyer makes an offer."] };
const tarotRote = { name: "Lost in the Crowd", spheres: { correspondence: 0, entropy: 1, forces: 0, life: 0, matter: 0, mind: 2, prime: 0, spirit: 0, time: 0 }, style: "coincidental",
  description: "The mage slips into the rite's crowd and is simply overlooked.", successes: "One: a moment's cover. Three: the pursuers lose the trail.", instruments: "Dance, borrowed beads", practice: "Crazy Wisdom", cover: "A street festival where everyone is masked." };
const tarotWonder = { name: "The Hanged Man's Key", kind: "talisman", rating: 3, arete: 3, spheres: { correspondence: 2, entropy: 0, forces: 0, life: 0, matter: 0, mind: 0, prime: 0, spirit: 0, time: 1 },
  quintessence: 5, description: "An old iron key that opens a door to the moment you need.", technocratic: false };
const tarotReading = { title: "A Week of Storms", reading: "The cards turn on crisis and recovery.\n\nAuthority helps in the end.", hooks: ["Someone powerful watches.", "The Chantry's wards falter."] };

const chasePlan = { title: "Through the Night Market", setting: "Wet streets and a closing market", escaped: "They lose them among the stalls.", caught: "Boxed in at the loading dock.",
  legs: [1, 2, 3, 4].map(i => ({ name: `Leg ${i}`, narration: `The chase runs on: stretch ${i}.`, obstacle: `Obstacle ${i}`, foot: "attribute.dexterity|ability.athletics", foot_difficulty: 6, vehicle_difficulty: 6, botch: "A spill", damage: 3 })) };
const vehicleItem = { type: "vehicle", name: "Mock Courier Van", description: "A tired courier van.", image_prompt: "a van",
  weapon: { kind: "melee", attribute: "dexterity", ability: "melee", difficulty: 6, damage: 0, adds_strength: false, damage_type: "lethal", range: 0, rate: 0, clip: 0, conceal: "" },
  armor: { rating: 0, penalty: 0, soaks: "lethal" }, wonder: { kind: "talisman", rating: 0, arete: 0, counters: true, spheres: Object.fromEntries(["correspondence", "entropy", "forces", "life", "matter", "mind", "prime", "spirit", "time"].map(k => [k, 0])), quintessence: 0, technocratic: false, vulgar: false },
  bonuses: [], gear: { quantity: 0 }, vehicle: { cls: "truck", skill: "drive", safe: "60", max: "110", maneuver: 5, crew: 1, passengers: 2, durability: 4, sides: 0, structure: 7, exposed: false, weapons: "" } };

function answerFor(schema, hint = "") {
  const p = schema?.properties ?? {};
  // /help with AI: answers from the first help page it was given (a test can see which).
  if ("help_answer" in p) { const id = String(hint).match(/PAGE id=([\w-]+)/)?.[1] ?? "help"; return { help_answer: `Mock help answer from the ${id} page: open the window and follow its steps.`, page: id }; }
  // A floor plan with mistakes to repair: Study overlaps Hall, the Study-Vault door isn't on a shared wall, the Vault can't be reached, no way in.
  // Outdoors: a park with a gap no zone covers and a fence that walls the shed yard off (to be filled and opened).
  if ("width_cells" in p && "rooms" in p && "doors" in p && /park/i.test(hint)) return { name: "Smoke Plan Park", width_cells: 10, height_cells: 6, kind: "exterior", time_of_day: "night",
    rooms: [{ name: "Lawn", type: "lawn", notes: "open grass, no cover", rects: [{ x: 0, y: 0, w: 5, h: 6 }] }, { name: "Pond", type: "pond", notes: "deep water", rects: [{ x: 5, y: 0, w: 3, h: 3 }] },
      { name: "Shed yard", type: "yard", notes: "crates give cover", rects: [{ x: 8, y: 0, w: 2, h: 6 }] }],
    doors: [], windows: [], walls: [{ x1: 8, y1: 0, x2: 8, y2: 6 }], lights: [{ room: "Lawn", type: "lamp", x: 2, y: 2 }] };
  if ("width_cells" in p && "rooms" in p && "doors" in p) return { name: "Smoke Plan House", width_cells: 12, height_cells: 8, kind: "interior", time_of_day: "dusk",
    rooms: [{ name: "Hall", type: "hall", rects: [{ x: 0, y: 0, w: 6, h: 8 }] }, { name: "Study", type: "study", rects: [{ x: 4, y: 0, w: 4, h: 4 }] },
      { name: "Vault", type: "vault", rects: [{ x: 8, y: 4, w: 4, h: 4 }] }, { name: "Kitchen", type: "kitchen", rects: [{ x: 6, y: 4, w: 2, h: 4 }] }],
    doors: [{ a: "Hall", b: "Study", x: 5, y: 1, kind: "normal" }, { a: "Study", b: "Vault", x: 7, y: 3, kind: "secret" }, { a: "Hall", b: "Kitchen", x: 5, y: 6, kind: "locked" }],
    windows: [{ room: "Hall", x: 0, y: 4 }, { room: "Study", x: 6, y: 0 }],
    lights: [{ room: "Hall", type: "fireplace", x: 1, y: 1 }, { room: "Vault", type: "candle", x: 9, y: 5 }, { room: "Kitchen", type: "fluorescent", x: 6, y: 5 }] };
  // Run with the AI Game Master: a story bible drafted from an adventure's journals.
  if ("premise" in p && "starting_situation" in p && "scenes" in p && "secrets" in p) return { premise: "A missing lighthouse keeper and a light that still turns.",
    starting_situation: "The cabal arrives at the harbour at dusk.", scenes: [{ title: "The harbour", summary: "Asking around the docks.", clues: ["The keeper bought lamp oil last week."] },
      { title: "The lighthouse", summary: "Climbing the tower.", clues: ["Wet footprints on the stairs."] }],
    npcs: [{ name: "Smoke Run Keeper", role: "the missing keeper", agenda: "Keep the light burning at any cost." }, { name: "Harbour Master Vell", role: "harbour master", agenda: "Hush it up." }],
    secrets: ["The keeper never left the tower."] };
  // The chantry generator: names and words for a cabal (the dots come from the rules); one affiliation not on the list, to be replaced.
  if ("members" in p && "enemies" in p && "hooks" in p) return { name: "The Copper Lantern", form: "a closed tram depot", location: "at the end of the old line",
    paragraphs: ["Rails still run into the dark under the roof.", "A tram that never leaves holds the library."], hooks: ["The last tram rings its bell at midnight.", "A Sleeper buys the depot.", "The wards fail on the solstice."],
    members: [{ name: "Mock Member One", concept: "Night-shift tram mechanic", affiliation: "Verbenae", biography: "Fixes what others scrap." },
      { name: "Mock Member Two", concept: "Retired conductor", affiliation: "Not A Real Tradition", biography: "Knows every timetable." },
      { name: "Mock Member Three", concept: "Graffiti artist", affiliation: "Cult of Ecstasy", biography: "Paints the walls that move." }],
    enemies: [{ name: "Mock Enemy One", concept: "Transit authority auditor", agenda: "Close the depot for good." }, { name: "Mock Enemy Two", concept: "A smiling stranger", agenda: "Buy the Node." }] };
  // Chantry construction: Create / describe / draw.
  if ("paragraphs" in p && "picture" in p && "form" in p) return { name: "The Lantern House", form: "a shuttered lighthouse keeper's cottage", location: "a windy spit of land above the harbour", paragraphs: ["Salt crusts the shutters, and the lamp room above still turns on nights nobody climbs the stairs.", "The cellar holds a library in oilcloth, and the tide brings visitors the wards don't always like."], picture: "A weathered keeper's cottage under a dark lighthouse on a stormy spit of rock, a single warm window." };
  if ("paragraphs" in p) return { paragraphs: ["A battered brass lighter, warm to the touch even in the cold.", "It catches on the first strike, every time, and the flame leans toward whoever is lying."] };
  // The combat director: an NPC's turn (attack the first player character it finds, with its first weapon), an abort-dodge (no).
  if ("hold" in p && "action" in p && "intent" in p) return { hold: "none", action: "attack", target: "", weapon: "", improvised: "", mode: "single", called_shot: 0, shooter_cover: "none", item: "", heal: false, spheres: "", effect: "", style: "coincidental", say: "Hold it right there.", intent: "shoot the nearest one", hazard_kind: "none", hazard_amount: 0 };
  if ("dodge" in p && Object.keys(p).length === 1) return { dodge: false };
  if ("narration" in p) return { narration: "You step out of the rain into a hum of dryers. The fluorescent tubes buzz and stutter, and every machine is turning, though no one is here." };
  if ("spoken" in p) return { spoken: "Midnight at the Suds. Every dryer is turning, and not one of them has clothes inside." };
  if ("legs" in p && "escaped" in p) return chasePlan;
  if ("vehicle" in p && "image_prompt" in p) return vehicleItem;
  if ("prose" in p) return { prose: "Vex came in low, the machete a pale arc in the sodium light. Mara twisted aside a heartbeat too late, and the blade bit through her sleeve and into the meat of her arm.\n\nShe staggered back against the cold brick, blood slicking her fingers." };
  // A voice pick always asks for the first voice offered, so a test can see what was offered.
  if ("voice" in p && "notes" in p && "speed" in p && "sample" in p) return { voice: "__first__", notes: "steady", speed: 1, sample: "Stay behind me." };
  if ("sample_lines" in p) return { on_screen: "A wiry person in their forties with ink-stained fingers and a watchful stare.", wardrobe: "a long grey coat over a dark sweater",
    voice_note: "low, quick, dry", sample_lines: ["Stay behind me.", "That's not possible.", "Run!", "Ha, not bad.", "Quiet, listen.", "Get down!"] };
  if ("shots" in p && "look" in p) return { title: "Rinse Cycle", logline: "A brawl among the dryers.", music: "Low strings building to drums.",
    look: { era: "present day", setting: "a laundromat at midnight", time_of_day: "night", weather: "rain outside", light: "flickering fluorescent tubes", palette: "sickly green and cold blue", lens: "anamorphic 35mm" },
    shots: [{ title: "The standoff", seconds: 6, result: "Smoke Test NPC grips the cue tighter, eyes on Smoke Test Mage.", story: "Smoke Test Mage and Smoke Test NPC square up between the dryers; the NPC grips a pool cue.", props: ["a pool cue in Smoke Test NPC's right hand"], camera: "slow push in, low angle", action: "Two figures face each other between the dryers.", beats: [{ at: "0-3s", what: "The mage plants her feet." }, { at: "3-6s", what: "The NPC squares up, fists raised." }], blocking: "The mage frame left facing right, the NPC frame right", kind: "dialogue", first_frame: "Both already squared up between the dryers, the mage frame left.", acting: "The mage: calm, eyes on his hands. The NPC: jaw set, breathing hard.", physics: "Wet floor; every step squeaks; nothing breaks yet.", subjects: ["Smoke Test Mage", "Smoke Test NPC"], place: true,
      dialogue: [{ speaker: "Smoke Test Mage", line: "Walk away.", delivery: "quiet" }], narration: "", sfx: "dryers humming", music: "low strings", transition: "hard cut" },
      { title: "The swing", seconds: 4, result: "Smoke Test NPC slams into a dryer, which rocks, and turns back dazed.", story: "Smoke Test NPC lunges with the pool cue at Smoke Test Mage and stumbles past her into a dryer.", props: ["a pool cue in Smoke Test NPC's right hand", "a folding knife in Smoke Test Mage's left hand"], camera: "handheld close-up", action: "The NPC lunges; the mage sidesteps.", beats: [{ at: "0-2s", what: "The NPC lunges." }, { at: "2-4s", what: "The mage sidesteps; he stumbles past." }], blocking: "The NPC frame right moving left", kind: "fight", first_frame: "The NPC mid-lunge from frame right.", acting: "The NPC: all-in, eyes wide.", physics: "His weight carries him past and into a dryer, which rocks.", subjects: ["Smoke Test NPC"], place: false, dialogue: [{ speaker: "Smoke Test Mage", line: "Away.", delivery: "the tail of the line, overlapping the cut" }], narration: "Some nights, the dryers never stop.", sfx: "a fist whistling past", music: "drums kick in", transition: "smash cut to black" }] };
  if ("prose_chapter" in p) return { title: "Ledger and Lint", prose_chapter: "The dryers were turning when Sera reached the door.\n\nPip kicked the nearest one, and something inside kicked back.", continuity: "The cabal broke up the midnight drop; Odile escaped with the ledger." };
  if ("new_consequences" in p) return { factions: [{ name: "The Syndicate", now: "Buying up the blocks around the Chantry." }],
    schemes: [], new_schemes: [{ name: "The Ledger Gambit", goal: "Odile sells the Chantry's secrets to the highest bidder.", stages: ["Odile goes quiet", "Bidders gather", "The sale", "The Chantry is exposed"], every_days: 7 }],
    new_consequences: [{ effect: "A Syndicate buyer approaches the cabal with an offer for the Chantry.", when: "next", condition: "", in_days: 0 },
      { effect: "The ferry stops running at night.", when: "date", condition: "", in_days: 10 }], landed: [], dropped: [], timeline: "The Chantry held, but the ledger walked." };
  if ("rumours" in p) return { title: "Talk at the Chantry", rumours: ["Someone's paying cash for old Chantry deeds.", "A nun was seen boarding the night ferry with a locked case."] };
  if ("ripples" in p && "cast" in p) return { summary: "The cabal saved the Chantry, but Sister Odile slipped away with the ledger.", resolved: ["The wards hold again."],
    open_threads: ["Where did Odile take the ledger?"], ripples: ["A Syndicate buyer starts asking about the cabal."],
    cast: [{ name: "Sister Odile", fate: "escaped", now: "Hiding across the river with the ledger.", attitude: "Resents the cabal.", return: "bring" },
      { name: "Brother Kale", fate: "dead", now: "Buried under the Chantry.", attitude: "", return: "leave" }],
    items: [{ name: "The ledger", now: "With Odile." }], places: [{ name: "The Chantry", now: "Cracked but warded." }] };
  // Player handouts: one from a description, and an adventure's (asked for with the story when the setting is on).
  if ("player_text" in p) return { title: "The Polaroid from the Darkroom", player_text: "Written on the back in smudged pencil: \"Every dryer, every night.\"", image_prompt: "A water-damaged Polaroid of a laundromat at night." };
  if ("sections" in p && "handouts" in p) return { ...tarotJournal, handouts: [{ title: "Flyer from the Chantry Door", player_text: "LOST: one ledger, bound in green. Reward, no questions.", image_prompt: "A torn paper flyer pinned to an old oak door." },
    { title: "Odile's Note", player_text: "Meet me where the river forgets.", image_prompt: "" }] };
  if ("sections" in p) return tarotJournal;
  if ("cover" in p) return tarotRote;
  if ("quintessence" in p && "kind" in p) return tarotWonder;
  if ("hooks" in p && "reading" in p) return tarotReading;
  if ("attributes" in p) return /hedge sorcerer or psychic/.test(hint) ? sorcererCharacter : /Victorian-era mage of a Tradition/.test(hint) ? victorianCharacter : character;
  if ("style_reason" in p) return /Patch and Pull test/i.test(hint) ? wrongEffect : effect;
  // A Paradox backlash described: a Burn and a Flaw, so applying them can be checked.
  if ("story" in p && "rules" in p && "effects" in p) return { title: "Mock Backlash", story: "The lights burst around the mage as reality snaps back.", rules: "Burn: 2 bashing; Paradox Flaw: flickering lights.",
    effects: [{ kind: "burn", amount: 2, damage: "bashing", name: "", detail: "" }, { kind: "flaw", amount: 0, damage: "", name: "Flickering Lights", detail: "Lights flicker near the mage until sunrise." }] };
  return { ok: true };
}

/** A few bytes standing in for audio and video files, and a tiny WAV (RIFF header, 24 kHz mono 16-bit). */
const MP3 = Buffer.from([0xff, 0xfb, 0x90, 0x00, 0, 0, 0, 0]);
const MP4 = Buffer.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32, 0, 0, 0, 0, 0x6d, 0x70, 0x34, 0x32, 0x69, 0x73, 0x6f, 0x6d]);
const wav = () => { const n = 480, b = Buffer.alloc(44 + n); b.write("RIFF", 0); b.writeUInt32LE(36 + n, 4); b.write("WAVE", 8); b.write("fmt ", 12); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(24000, 24); b.writeUInt32LE(48000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(n, 40); return b; };
const PNG_B64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
/** An Interactions API answer: one model_output step holding the content. */
const interaction = (content, extra = {}) => ({ id: `int_mock_${Date.now().toString(36)}`, status: "completed", steps: [{ type: "model_output", content }], ...extra });
const ELEVEN_VOICES = [
  { voice_id: "el_mock_ada", name: "Ada", labels: { gender: "female", age: "middle aged", accent: "british", description: "warm" } },
  { voice_id: "el_mock_bram", name: "Bram", labels: { gender: "male", age: "old", accent: "irish", description: "gravelly" } }];

const server = http.createServer((req, res) => {
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS" };
  if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
  if (req.method === "DELETE") {
    // Gemini DELETE /voices/{id}, xAI DELETE /files/{id}.
    fs.appendFileSync(LOG, JSON.stringify({ method: "DELETE", url: req.url }) + "\n");
    res.writeHead(200, { ...cors, "Content-Type": "application/json" }); return res.end("{}");
  }
  if (req.method === "GET") {
    // Binary downloads first: an xAI video file's content.
    if (/\/v1\/files\/[^/]+\/content/.test(req.url)) { res.writeHead(200, { ...cors, "Content-Type": "video/mp4" }); return res.end(MP4); }
    res.writeHead(200, { ...cors, "Content-Type": "application/json" });
    // OpenAI (mounted at /openai/v1) and Gemini (mounted at /gemini/v1beta) model lists, and xAI picture models.
    if (req.url.startsWith("/openai/v1/models")) return res.end(JSON.stringify({ data: ["gpt-5", "gpt-5-mini", "gpt-image-1", "dall-e-3", "whisper-1", "text-embedding-3-small"].map(id => ({ id, object: "model" })) }));
    if (req.url.startsWith("/gemini/v1beta/models")) return res.end(JSON.stringify({ models: [
      { name: "models/gemini-2.5-pro", displayName: "Gemini 2.5 Pro", supportedGenerationMethods: ["generateContent"] },
      { name: "models/gemini-2.5-flash", displayName: "Gemini 2.5 Flash", supportedGenerationMethods: ["generateContent"] },
      { name: "models/gemini-2.5-flash-image", displayName: "Gemini 2.5 Flash Image", supportedGenerationMethods: ["generateContent"] },
      { name: "models/gemini-nano-banana-3", displayName: "Nano Banana 3", supportedGenerationMethods: [] },
      { name: "models/imagen-4.0-generate-001", displayName: "Imagen 4", supportedGenerationMethods: ["predict"] },
      { name: "models/text-embedding-004", displayName: "Embedding", supportedGenerationMethods: ["embedContent"] }] }));
    // xAI video job status: done at once, with the clip as an xAI file and its billed cost.
    if (/^\/v1\/videos\/[^/?]+/.test(req.url)) return res.end(JSON.stringify({ status: "done", video: { url: `http://localhost:${PORT}/v1/files/file_mock_vid/content`,
      file_output: { file_id: "file_mock_vid" } }, usage: { cost_in_usd_ticks: 6400000000 } }));
    // A Gemini interaction polled in background mode: finished, with the video inline.
    if (/^\/gemini\/v1beta\/interactions\/[^/?]+/.test(req.url)) return res.end(JSON.stringify(interaction([{ type: "video", mime_type: "video/mp4", data: MP4.toString("base64") }])));
    if (req.url.startsWith("/elevenlabs/v1/voices")) return res.end(JSON.stringify({ voices: ELEVEN_VOICES }));
    // xAI's voice list (enough voices that a story's characters can each have their own).
    if (req.url.startsWith("/v1/tts/voices")) return res.end(JSON.stringify({ voices: ["altair", "ara", "atlas", "aurora", "carina", "castor", "celeste", "cosmo", "eve", "helios", "iris", "kepler", "leo", "luna", "orion", "rex"]
      .map((id, i) => ({ voice_id: id, name: id[0].toUpperCase() + id.slice(1), gender: i % 2 ? "female" : "male" })) }));
    if (req.url.startsWith("/v1/image-generation-models")) return res.end(JSON.stringify({ models: [{ id: "grok-imagine-image", aliases: [] }] }));
    if (req.url.startsWith("/v1/models")) return res.end(JSON.stringify({ data: [
      { type: "model", id: "claude-opus-5-5", display_name: "Claude Opus 5.5", created_at: "2026-10-01T00:00:00Z" },
      { type: "model", id: "claude-sonnet-5-5", display_name: "Claude Sonnet 5.5", created_at: "2026-10-01T00:00:00Z" },
      { type: "model", id: "claude-haiku-5-5", display_name: "Claude Haiku 5.5", created_at: "2026-10-01T00:00:00Z" }],
      has_more: false, first_id: "claude-opus-5-5", last_id: "claude-haiku-5-5" }));
    if (req.url.startsWith("/v1/language-models")) return res.end(JSON.stringify({ models: [
      { id: "grok-4.7", aliases: ["grok-4", "grok-4-latest"], input_modalities: ["text", "image"], output_modalities: ["text"], prompt_text_token_price: 30000, cached_prompt_text_token_price: 7500, completion_text_token_price: 150000 },
      { id: "grok-4.7-fast", aliases: [], input_modalities: ["text"], output_modalities: ["text"], prompt_text_token_price: 2000, cached_prompt_text_token_price: 500, completion_text_token_price: 5000 }] }));
    return res.end("{}");
  }
  let raw = "";
  req.on("data", c => raw += c);
  req.on("end", () => {
    // Speech to text (multipart): xAI /stt, OpenAI /audio/transcriptions, ElevenLabs /speech-to-text.
    if (/\/(stt|audio\/transcriptions|speech-to-text)$/.test(req.url)) {
      fs.appendFileSync(LOG, JSON.stringify({ url: req.url, multipart: /form-data/.test(req.headers["content-type"] ?? ""), fields: [...raw.matchAll(/; name="([^"]+)"/g)].map(m => m[1]) }) + "\n");
      const fields = [...raw.matchAll(/; name="([^"]+)"/g)].map(m => m[1]);
      const ok = /form-data/.test(req.headers["content-type"] ?? "") && fields.includes("file") && (fields.includes("model") || fields.includes("model_id"))
        && (!req.url.endsWith("/stt") || fields[fields.length - 1] === "file");
      res.writeHead(ok ? 200 : 400, { ...cors, "Content-Type": "application/json" });
      return res.end(JSON.stringify(ok ? { text: "I check the door for wards before anyone touches it.", language: "en", duration: 2.5 } : { error: { message: `bad request: fields ${fields.join(",")}` } }));
    }
    // Speech (xAI TTS): a few bytes of "audio".
    if (req.url.endsWith("/tts")) { res.writeHead(200, { ...cors, "Content-Type": "audio/mpeg" }); return res.end(MP3); }
    const body = (() => { try { return JSON.parse(raw || "{}"); } catch { return {}; } })();
    fs.appendFileSync(LOG, JSON.stringify({ url: req.url, headers: { "anthropic-version": req.headers["anthropic-version"], "x-api-key": req.headers["x-api-key"] ? "(set)" : undefined, authorization: req.headers.authorization ? "(set)" : undefined, "anthropic-dangerous-direct-browser-access": req.headers["anthropic-dangerous-direct-browser-access"], "anthropic-beta": req.headers["anthropic-beta"] }, body }) + "\n");
    const json = (code, data) => { res.writeHead(code, { ...cors, "Content-Type": "application/json" }); return res.end(JSON.stringify(data)); };
    const bad = what => json(400, { error: { message: `mock: bad request (${what})` }, detail: { message: `mock: bad request (${what})` } });
    const bytes = (type, buf) => { res.writeHead(200, { ...cors, "Content-Type": type }); return res.end(buf); };
    const bearer = /^Bearer \S+/.test(req.headers.authorization ?? ""), xi = !!req.headers["xi-api-key"];
    const googleKey = !!req.headers["x-goog-api-key"] || /[?&]key=/.test(req.url);
    // OpenAI speech: POST /audio/speech { model, voice, input } → MP3 bytes.
    if (req.url.endsWith("/audio/speech")) return !bearer ? json(401, { error: { message: "no key" } }) : !(body.model && body.voice && body.input) ? bad("model, voice and input") : bytes("audio/mpeg", MP3);
    // ElevenLabs: speech, voice design, sound effects, music.
    if (/\/text-to-speech\/[^/?]+/.test(req.url)) return !xi ? json(401, { detail: { message: "no key" } }) : !(body.text && body.model_id) ? bad("text and model_id") : bytes("audio/mpeg", MP3);
    if (/\/text-to-voice\/design/.test(req.url)) return !xi ? json(401, {}) : !body.voice_description ? bad("voice_description")
      : json(200, { text: body.text ?? "A sample line the designer wrote for this voice, long enough to hear how it sounds.", previews: [1, 2, 3].map(i => ({ generated_voice_id: `gen_mock_${i}`, audio_base_64: MP3.toString("base64"), media_type: "audio/mpeg" })) });
    if (/\/text-to-voice$/.test(req.url.split("?")[0])) return !xi ? json(401, {}) : !(body.generated_voice_id && body.voice_name) ? bad("generated_voice_id and voice_name") : json(200, { voice_id: "el_mock_designed", name: body.voice_name });
    if (/\/sound-generation/.test(req.url)) return !xi ? json(401, {}) : !(body.text && body.duration_seconds) ? bad("text and duration_seconds") : bytes("audio/mpeg", MP3);
    if (/\/elevenlabs\/v1\/music/.test(req.url)) return !xi ? json(401, {}) : !(body.prompt && body.music_length_ms) ? bad("prompt and music_length_ms") : bytes("audio/mpeg", MP3);
    // xAI video: POST /videos/generations { model, prompt, ... } → { request_id }.
    if (req.url.endsWith("/videos/generations")) return !bearer ? json(401, {}) : !(body.model && body.prompt) ? bad("model and prompt") : json(200, { request_id: "vid_mock_1" });
    // Gemini voice design: POST /voices { store, voice: { model, type: "prompted", prompted: { input } } } → { id, sample_audio }.
    if (/\/gemini\/v1beta\/voices$/.test(req.url.split("?")[0])) return !googleKey ? json(403, {}) : !(body.voice?.model && body.voice?.type === "prompted" && body.voice?.prompted?.input) ? bad("voice.model, voice.type prompted, voice.prompted.input")
      : json(200, { id: `voice_mock_${Math.random().toString(36).slice(2, 8)}`, display_name: body.voice.display_name ?? "", type: "prompted", sample_audio: { data: wav().toString("base64"), mime_type: "audio/wav" } });
    // Gemini Interactions: pictures, speech, music, video and transcription, by what's asked for.
    if (/\/interactions$/.test(req.url.split("?")[0])) {
      if (!googleKey) return json(403, { error: { message: "API key missing" } });
      if (!body.model || !Array.isArray(body.input) && typeof body.input !== "string") return bad("model and input");
      const kind = body.response_format?.type;
      if (kind === "image") return !body.input.some?.(i => i.type === "text") ? bad("a text item") : json(200, interaction([{ type: "image", mime_type: "image/png", data: PNG_B64 }]));
      if (kind === "audio" && body.generation_config?.speech_config) {
        const turn = body.input?.[0];
        if (turn?.type !== "user_input" || !turn.content?.[0]?.text || !body.generation_config.speech_config?.[0]?.voice) return bad("a user_input turn with text, and speech_config[0].voice");
        return json(200, interaction([{ type: "audio", mime_type: "audio/wav", data: wav().toString("base64") }]));
      }
      if (kind === "audio") return json(200, interaction([{ type: "audio", mime_type: "audio/mp3", data: MP3.toString("base64") }]));
      if (kind === "video") return body.background ? json(200, { id: "int_mock_video", status: "in_progress" }) : json(200, interaction([{ type: "video", mime_type: "video/mp4", data: MP4.toString("base64") }]));
      if (body.input.some?.(i => i.type === "audio" && i.data && i.mime_type)) return json(200, interaction([{ type: "text", text: "I check the door for wards before anyone touches it." }]));
      return json(200, interaction([{ type: "text", text: "{}" }]));
    }
    // Pictures: OpenAI-style /images/generations (xAI and OpenAI), Imagen :predict, Gemini image :generateContent.
    const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    if (req.url.endsWith("/images/edits")) {
      res.writeHead(200, { ...cors, "Content-Type": "application/json" });
      // OpenAI's edits are multipart with image[]; xAI's are JSON with image.url.
      if (req.url.startsWith("/openai/")) {
        const fields = [...raw.matchAll(/; name="([^"]+)"/g)].map(m => m[1]);
        if (!["model", "prompt", "image[]"].every(f => fields.includes(f))) { res.writeHead(400); return res.end(JSON.stringify({ error: { message: `mock: fields ${fields.join(",")}` } })); }
        return res.end(JSON.stringify({ data: [{ b64_json: PNG }], usage: { input_tokens: 400, input_tokens_details: { text_tokens: 60, image_tokens: 340 }, output_tokens: 1056, total_tokens: 1456 } }));
      }
      // A picture painted over a reference comes back as that reference (a perfect painting), unless the prompt asks for drift.
      const ref = String(body.image?.url ?? "").match(/^data:([^;]+);base64,(.*)$/);
      if (ref && !/drift/i.test(body.prompt ?? "")) return res.end(JSON.stringify({ data: [{ b64_json: ref[2], mime_type: ref[1] }], usage: { cost_in_usd_ticks: 700000000 } }));
      return res.end(JSON.stringify({ data: [{ b64_json: PNG, mime_type: "image/png" }], usage: { cost_in_usd_ticks: 700000000 } }));
    }
    if (req.url.endsWith("/images/generations")) {
      res.writeHead(200, { ...cors, "Content-Type": "application/json" });
      return res.end(JSON.stringify({ data: Array.from({ length: body.n ?? 1 }, () => ({ b64_json: PNG })), ...(req.url.startsWith("/v1/") ? { usage: { cost_in_usd_ticks: 700000000 } }
        : req.url.startsWith("/openai/") ? { usage: { input_tokens: 50, input_tokens_details: { text_tokens: 50, image_tokens: 0 }, output_tokens: 1056, total_tokens: 1106 } } : {}) }));
    }
    if (req.url.includes(":predict")) {
      res.writeHead(200, { ...cors, "Content-Type": "application/json" });
      return res.end(JSON.stringify({ predictions: Array.from({ length: body.parameters?.sampleCount ?? 1 }, () => ({ bytesBase64Encoded: PNG, mimeType: "image/png" })) }));
    }
    if (req.url.includes(":generateContent")) {
      res.writeHead(200, { ...cors, "Content-Type": "application/json" });
      if (body.generationConfig?.responseModalities?.includes("AUDIO"))
        return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/L16;codec=pcm;rate=24000", data: Buffer.alloc(480).toString("base64") } }] }, finishReason: "STOP" }] }));
      if (body.contents?.[0]?.parts?.some(p => p.inline_data?.mime_type?.startsWith("audio/")))
        return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: "I check the door for wards before anyone touches it." }] }, finishReason: "STOP" }] }));
      if (body.generationConfig?.responseModalities?.includes("IMAGE"))
        return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: PNG } }] }, finishReason: "STOP" }] }));
      const data = answerFor(body.generationConfig?.responseJsonSchema, JSON.stringify(body.contents ?? ""));
      return res.end(JSON.stringify({ candidates: [{ content: { role: "model", parts: [{ text: JSON.stringify(data) }] }, finishReason: "STOP" }],
        usageMetadata: { promptTokenCount: 5000, cachedContentTokenCount: 3000, candidatesTokenCount: 600, thoughtsTokenCount: 200 }, modelVersion: req.url.split("/models/")[1].split(":")[0] }));
    }
    if (req.url.endsWith("/v1/messages") && body.tools?.length) {
      // The co-GM: first a narration tool call (a draft while Drafts first is on), then a short answer.
      const last = body.messages?.at(-1);
      const answered = Array.isArray(last?.content) && last.content.some(b => b.type === "tool_result");
      res.writeHead(200, { ...cors, "Content-Type": "application/json" });
      // "[mock:rules:<character>]": the rules guardrails' case. A roll request whose difficulty is wrong (9, where the
      // standard 6 plus Heavy rain +1 is 7) and uncited, and three rulings: cited, uncited, and a Storyteller's call.
      const firstUser = [...(body.messages ?? [])].reverse().find(m => m.role === "user" && (typeof m.content === "string" || m.content?.some?.(b => b.type === "text")));
      const asked = typeof firstUser?.content === "string" ? firstUser.content : (firstUser?.content ?? []).filter(b => b.type === "text").map(b => b.text).join(" ");
      const rules = /\[mock:rules:([^\]]+)\]/.exec(asked);
      const content = answered ? [{ type: "text", text: rules ? "Drafted the roll and gave three rulings." : "Drafted a short narration for you." }]
        : rules ? [{ type: "text", text: "Here's the roll and my rulings." },
          { type: "tool_use", id: "toolu_mock_roll", name: "request_roll", input: { character: rules[1], traits: ["Perception", "Alertness"], difficulty: 9, modifiers: [{ label: "Heavy rain", value: 1 }], reason: "Spot the watcher on the roof", source: "" } },
          { type: "tool_use", id: "toolu_mock_cited", name: "give_ruling", input: { question: "Casting difficulty", ruling: "Highest Sphere + 3 coincidental, + 4 vulgar, + 5 vulgar with witnesses.", source: "Mage Reference: Magick › Difficulty" } },
          { type: "tool_use", id: "toolu_mock_judge", name: "give_ruling", input: { question: "Does the rain hide the sigil?", ruling: "I'd say the rain washes the chalk sigil away within a scene.", source: "" } },
          { type: "tool_use", id: "toolu_mock_st", name: "give_ruling", input: { question: "Is the lock trick coincidental?", ruling: "I'd call it coincidental: locks fail.", source: "", storyteller_call: true } }]
        : [{ type: "text", text: "Here's a line for the table." }, { type: "tool_use", id: "toolu_mock1", name: "narrate", input: { text: "Rain drums on the laundromat's windows." } }];
      return res.end(JSON.stringify({ id: "msg_mock", type: "message", role: "assistant", model: body.model, stop_reason: answered ? "end_turn" : "tool_use", stop_details: null, content,
        usage: { input_tokens: 900, output_tokens: 120, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } }));
    }
    if (req.url.endsWith("/v1/messages")) {
      const data = answerFor(body.output_config?.format?.schema, JSON.stringify(body.messages ?? ""));
      res.writeHead(200, { ...cors, "Content-Type": "application/json" });
      return res.end(JSON.stringify({ id: "msg_mock", type: "message", role: "assistant", model: body.model, stop_reason: "end_turn", stop_details: null,
        content: [{ type: "text", text: JSON.stringify(data) }], usage: { input_tokens: 1200, output_tokens: 900, cache_read_input_tokens: 5400, cache_creation_input_tokens: 0, output_tokens_details: { thinking_tokens: 400 } } }));
    }
    if (req.url.endsWith("/responses")) {
      const data = answerFor(body.text?.format?.schema, JSON.stringify(body.input ?? ""));
      const delay = Number(process.env.MOCK_DELAY_MS || 0);
      setTimeout(() => {
        if (res.destroyed) return;
        res.writeHead(200, { ...cors, "Content-Type": "application/json" });
        res.end(JSON.stringify({ id: "resp_mock", model: body.model, output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(data) }] }],
          usage: { input_tokens: 6000, input_tokens_details: { cached_tokens: 5000 }, output_tokens: 800, output_tokens_details: { reasoning_tokens: 300 }, cost_in_usd_ticks: 13820000 } }));
      }, delay);
      return;
    }
    res.writeHead(404, cors); res.end("{}");
  });
});
const PORT = Number(process.env.MOCK_PORT || 30111);
server.listen(PORT, "127.0.0.1", () => console.log(`mock AI on 127.0.0.1:${PORT}`));
