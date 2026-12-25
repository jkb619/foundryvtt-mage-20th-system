// Local mock of the Anthropic Messages API and the Grok Responses API, for testing the mta20 AI features.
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
  armor: { rating: 0, penalty: 0, soaks: "lethal" }, wonder: { kind: "talisman", rating: 0, arete: 0, spheres: Object.fromEntries(["correspondence", "entropy", "forces", "life", "matter", "mind", "prime", "spirit", "time"].map(k => [k, 0])), quintessence: 0, technocratic: false, vulgar: false },
  gear: { quantity: 0 }, vehicle: { cls: "truck", skill: "drive", safe: "60", max: "110", maneuver: 5, crew: 1, passengers: 2, durability: 4, sides: 0, structure: 7, exposed: false, weapons: "" } };

function answerFor(schema, hint = "") {
  const p = schema?.properties ?? {};
  if ("paragraphs" in p) return { paragraphs: ["A battered brass lighter, warm to the touch even in the cold.", "It catches on the first strike, every time, and the flame leans toward whoever is lying."] };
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
  if ("attributes" in p) return character;
  if ("style_reason" in p) return /Patch and Pull test/i.test(hint) ? wrongEffect : effect;
  return { ok: true };
}

const server = http.createServer((req, res) => {
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "POST, OPTIONS" };
  if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
  if (req.method === "GET") {
    res.writeHead(200, { ...cors, "Content-Type": "application/json" });
    // OpenAI (mounted at /openai/v1) and Gemini (mounted at /gemini/v1beta) model lists, and xAI picture models.
    if (req.url.startsWith("/openai/v1/models")) return res.end(JSON.stringify({ data: ["gpt-5", "gpt-5-mini", "gpt-image-1", "dall-e-3", "whisper-1", "text-embedding-3-small"].map(id => ({ id, object: "model" })) }));
    if (req.url.startsWith("/gemini/v1beta/models")) return res.end(JSON.stringify({ models: [
      { name: "models/gemini-2.5-pro", displayName: "Gemini 2.5 Pro", supportedGenerationMethods: ["generateContent"] },
      { name: "models/gemini-2.5-flash", displayName: "Gemini 2.5 Flash", supportedGenerationMethods: ["generateContent"] },
      { name: "models/gemini-2.5-flash-image", displayName: "Gemini 2.5 Flash Image", supportedGenerationMethods: ["generateContent"] },
      { name: "models/imagen-4.0-generate-001", displayName: "Imagen 4", supportedGenerationMethods: ["predict"] },
      { name: "models/text-embedding-004", displayName: "Embedding", supportedGenerationMethods: ["embedContent"] }] }));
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
    if (req.url.endsWith("/tts")) { res.writeHead(200, { ...cors, "Content-Type": "audio/mpeg" }); return res.end(Buffer.from([0xff, 0xfb, 0x90, 0x00, 0, 0, 0, 0])); }
    const body = JSON.parse(raw || "{}");
    fs.appendFileSync(LOG, JSON.stringify({ url: req.url, headers: { "anthropic-version": req.headers["anthropic-version"], "x-api-key": req.headers["x-api-key"] ? "(set)" : undefined, authorization: req.headers.authorization ? "(set)" : undefined, "anthropic-dangerous-direct-browser-access": req.headers["anthropic-dangerous-direct-browser-access"], "anthropic-beta": req.headers["anthropic-beta"] }, body }) + "\n");
    // Pictures: OpenAI-style /images/generations (xAI and OpenAI), Imagen :predict, Gemini image :generateContent.
    const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    if (req.url.endsWith("/images/edits")) {
      res.writeHead(200, { ...cors, "Content-Type": "application/json" });
      return res.end(JSON.stringify({ data: [{ b64_json: PNG, mime_type: "image/png" }], usage: { cost_in_usd_ticks: 700000000 } }));
    }
    if (req.url.endsWith("/images/generations")) {
      res.writeHead(200, { ...cors, "Content-Type": "application/json" });
      return res.end(JSON.stringify({ data: Array.from({ length: body.n ?? 1 }, () => ({ b64_json: PNG })), ...(req.url.startsWith("/v1/") ? { usage: { cost_in_usd_ticks: 700000000 } } : {}) }));
    }
    if (req.url.includes(":predict")) {
      res.writeHead(200, { ...cors, "Content-Type": "application/json" });
      return res.end(JSON.stringify({ predictions: Array.from({ length: body.parameters?.sampleCount ?? 1 }, () => ({ bytesBase64Encoded: PNG, mimeType: "image/png" })) }));
    }
    if (req.url.includes(":generateContent")) {
      res.writeHead(200, { ...cors, "Content-Type": "application/json" });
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
