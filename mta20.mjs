/**
 * Mage: The Ascension (M20) for Foundry Virtual Tabletop.
 */
import { registerSorceryFx } from "./module/apps/sorcery-fx.mjs";
import { registerSphereSounds } from "./module/apps/sphere-sound.mjs";
import { registerHub, openHub } from "./module/apps/st-hub.mjs";
import { registerChase, openChase } from "./module/apps/chase.mjs";
import { registerVoiceInput } from "./module/apps/voice-input.mjs";
import { registerVoiceLearn } from "./module/apps/voice-learn.mjs";
import { registerAdventures } from "./module/apps/adventures.mjs";
import { registerChronicle, openChronicle } from "./module/apps/chronicle.mjs";
import { registerBook } from "./module/apps/book.mjs";
import { registerClock } from "./module/apps/clock.mjs";
import { registerTimeTravel } from "./module/apps/timetravel.mjs";
import { registerFilm } from "./module/apps/film.mjs";
import { registerCues, CueSheet, openCues, playCue, stopCue, makeCue, makeAll, createCue, playNarration, narrationCue } from "./module/apps/cues.mjs";
import { aiReady } from "./module/ai/providers.mjs";
import { registerEra } from "./module/era.mjs";
import { imagesReady } from "./module/ai/images.mjs";
import { MTA } from "./module/config.mjs";
import { MageData, MortalData, SpiritData, CreatureData, SorcererData } from "./module/data/actor-models.mjs";
import * as ItemModels from "./module/data/item-models.mjs";
import { MtaActor, MtaItem, MtaCombat } from "./module/documents/documents.mjs";
import { MtaActorSheet } from "./module/sheets/actor-sheet.mjs";
import { MtaItemSheet } from "./module/sheets/item-sheet.mjs";
import { RealityLedger } from "./module/apps/ledger.mjs";
import { registerHelpers, preloadTemplates } from "./module/helpers.mjs";
import * as rolls from "./module/dice/rolls.mjs";
import { evaluatePool } from "./module/dice/pool.mjs";
import { registerAiSettings, maybeShowWelcome, AiSettingsApp, WelcomeApp } from "./module/ai/settings.mjs";
import { CharacterBuilder } from "./module/apps/builder.mjs";
import { CharacterGenerator } from "./module/apps/generator.mjs";
import { EffectTranslator } from "./module/apps/translator.mjs";
import { TarotReader } from "./module/apps/tarot.mjs";
import { tarotDraw } from "./module/apps/tarot-draw.mjs";
import { JournalGenerator } from "./module/apps/journal-generator.mjs";
import { registerJournalBuild } from "./module/apps/journal-build.mjs";
import { registerHandouts, openHandoutMaker } from "./module/apps/handouts.mjs";
import { registerItemGenerator, ItemGenerator } from "./module/apps/item-generator.mjs";
import { registerTokenRingSettings, applyTokenRings } from "./module/documents/token-rings.mjs";
import { SceneBuilder, realignBuiltScenes, fitSceneToWindow, removeGeneratedWalls, redoWalls, zonesFromWalls, rescaleScene } from "./module/apps/scene-builder.mjs";
import { registerPortraitSocket } from "./module/ai/portrait.mjs";
import { registerMoodPanel, spotlight as moodSpotlight, setMood } from "./module/apps/mood-panel.mjs";
import { registerZoneOverlay } from "./module/zones/overlay.mjs";
import * as zones from "./module/zones/zones.mjs";
import { registerCardZoom, registerCardZoomSetting } from "./module/apps/card-zoom.mjs";
import * as creation from "./module/rules/creation.mjs";
import { quickRoll } from "./module/dice/quick-roll.mjs";
import { registerDiceSoNice } from "./module/dice/dice-so-nice.mjs";
import { registerNarrate } from "./module/apps/narrate.mjs";
import { registerNarrateVideo, playOnTable } from "./module/apps/narrate-video.mjs";
import { registerNarrateVoice, readAloud } from "./module/apps/narrate-voice.mjs";
import { registerNpcVoice, npcTalk, speakAs, voiceCast } from "./module/apps/npc-voice.mjs";
import { registerParadox, glitch as paradoxGlitch } from "./module/apps/paradox.mjs";
import { registerSessionRecap, sessionRecap, previouslyOn } from "./module/apps/session-recap.mjs";
import { registerSphereFx, play as sphereFx } from "./module/apps/sphere-fx.mjs";
import { registerLivingPortraits, bringToLife } from "./module/apps/living-portrait.mjs";
import { registerTarotReveal } from "./module/apps/tarot-reveal.mjs";
import { registerAmbience, editAmbience, pickAmbience } from "./module/apps/ambience.mjs";
import { registerRuleLookup, ruleLookup } from "./module/apps/rule-lookup.mjs";
import { registerDiaries, writeDiaries } from "./module/apps/diaries.mjs";
import { registerSeekings, startSeeking } from "./module/apps/seeking.mjs";
import { registerSoundscapes, buildSoundscape, soundscapeDialog, soundboard, chooseSoundscape } from "./module/apps/soundscape.mjs";
import { registerSyrinscape } from "./module/apps/syrinscape.mjs";
import * as syrinscapeApi from "./module/apps/syrinscape.mjs";
import { registerUsageTracker } from "./module/ai/session-usage.mjs";
import { registerDo } from "./module/rules/do.mjs";
import { registerOptionalRules } from "./module/rules/optional-rules.mjs";
import { registerBooks } from "./module/rules/books.mjs";
import { registerStorytellerMods } from "./module/dice/st-mods.mjs";
import { registerConditionStatuses } from "./module/dice/conditions.mjs";
import { registerCombatExtras } from "./module/dice/combat-extras.mjs";
import { registerCombatTracker } from "./module/apps/combat-tracker.mjs";
import { registerCameraFrames } from "./module/apps/camera-frames.mjs";
import { registerExperience, paysXp } from "./module/rules/experience.mjs";
import { registerLivingTokens } from "./module/apps/living-token.mjs";
import { registerPaintArt } from "./module/apps/paint-art.mjs";
import { registerImprovLog, openImprovLog } from "./module/apps/improv-log.mjs";
import { registerCogmBridge } from "./module/apps/cogm-bridge.mjs";
import { registerCogm, openCogm, askCogm } from "./module/apps/cogm.mjs";

/**
 * The theme's page texture in Foundry's own --background and --sidebar-background variables. A relative url() in a CSS
 * variable is resolved where Foundry's stylesheet uses it (its /css folder), so the path is set here, made absolute.
 */
function themeTextureVars() {
  const tex = `url("${foundry.utils.getRoute("systems/mta20/assets/tex/page.webp")}")`;
  const style = document.getElementById("mta20-theme-vars") ?? Object.assign(document.createElement("style"), { id: "mta20-theme-vars" });
  style.textContent = `body.mta20-ui, body.mta20-ui .themed, body.mta20-ui .theme-dark, body.mta20-ui .theme-light {
  --sidebar-background: #120a1c ${tex} repeat;
  --background: #120a1c ${tex} repeat;
}`;
  document.head.append(style);
}

Hooks.once("init", () => {
  console.log("mta20 | Initialising Mage: The Ascension (M20)");
  CONFIG.MTA = MTA;

  CONFIG.Actor.documentClass = MtaActor;
  CONFIG.Item.documentClass = MtaItem;
  CONFIG.Combat.documentClass = MtaCombat;
  CONFIG.Combat.initiative = { formula: "1d10 + @initiative.rating", decimals: 0 };

  Object.assign(CONFIG.Actor.dataModels, { mage: MageData, mortal: MortalData, spirit: SpiritData, creature: CreatureData, sorcerer: SorcererData });
  Object.assign(CONFIG.Item.dataModels, {
    path: ItemModels.PathData, ritual: ItemModels.RitualData, phenomenon: ItemModels.PhenomenonData, society: ItemModels.SocietyData, tool: ItemModels.ToolData,
    ability: ItemModels.AbilityData, background: ItemModels.BackgroundData, merit: ItemModels.MeritData,
    flaw: ItemModels.MeritData, rote: ItemModels.RoteData, weapon: ItemModels.WeaponData, armor: ItemModels.ArmorData,
    wonder: ItemModels.WonderData, sphere: ItemModels.SphereData, power: ItemModels.PowerData, gear: ItemModels.GearData, vehicle: ItemModels.VehicleData, cue: ItemModels.CueData,
    affiliation: ItemModels.AffiliationData, sect: ItemModels.SectData, archetype: ItemModels.ArchetypeData, essence: ItemModels.EssenceData, concept: ItemModels.ConceptData, paradigm: ItemModels.FocusData, practice: ItemModels.FocusData, instrument: ItemModels.FocusData
  });

  CONFIG.Actor.trackableAttributes = {
    mage: { bar: ["health", "willpower"], value: ["arete", "wheel.quintessence", "wheel.paradox"] },
    mortal: { bar: ["health", "willpower"], value: [] },
    sorcerer: { bar: ["health", "willpower"], value: ["quintessence"] },
    creature: { bar: ["health", "willpower"], value: [] },
    spirit: { bar: ["essence", "willpower", "rage", "gnosis"], value: [] }
  };

  const DSC = foundry.applications.apps.DocumentSheetConfig;
  DSC.registerSheet(Actor, "mta20", MtaActorSheet, { types: ["mage", "mortal", "spirit", "creature", "sorcerer"], makeDefault: true, label: "Mage: The Ascension Sheet" });
  DSC.registerSheet(Item, "mta20", MtaItemSheet, { makeDefault: true, label: "Mage: The Ascension Item" });
  DSC.registerSheet(Item, "mta20", CueSheet, { types: ["cue"], makeDefault: true, label: "Mage: Cue" });

  registerSettings();
  registerEra();
  registerTokenRingSettings();
  registerHub();
  registerAiSettings();
  document.body.classList.toggle("mta20-ui", game.settings.get("mta20", "uiTheme"));
  themeTextureVars();
  applyCursors(game.settings.get("mta20", "mageCursor"), { apply: false });
  registerHelpers();
  preloadTemplates();
  rolls.registerChatListeners();
  rolls.Turn.registerTurnHooks();
  registerCombatTracker();
  registerCameraFrames();
  registerLivingTokens();
  registerPaintArt();
  registerImprovLog();
  registerCogmBridge();
  registerCogm();
  registerDiceSoNice();
  registerNarrate();
  registerNarrateVideo();
  registerNarrateVoice();
  registerNpcVoice();
  registerParadox();
  registerSessionRecap();
  registerSphereFx();
  registerSphereSounds();
  registerSorceryFx();
  registerLivingPortraits();
  registerTarotReveal();
  registerAmbience();
  registerRuleLookup();
  registerDiaries();
  registerSeekings();
  registerSoundscapes();
  registerSyrinscape();
  registerUsageTracker();
  registerDo();
  registerOptionalRules();
  registerBooks();
  registerStorytellerMods();
  registerConditionStatuses();
  registerCombatExtras();
  registerChase();
  registerCues();
  registerVoiceInput();
  registerVoiceLearn();
  registerAdventures();
  registerChronicle();
  registerBook();
  registerClock();
  registerTimeTravel();
  registerFilm();
  registerCardZoom();
  registerJournalBuild();
  registerHandouts();
  registerItemGenerator();
  registerMoodPanel();
  registerZoneOverlay();

  game.mta20 = {
    chronicle: openChronicle,
    config: MTA, rolls, evaluatePool, RealityLedger, creation,
    quickRoll: (opts = {}) => quickRoll(opts),
    builder: (spec = null) => new CharacterBuilder({ spec }).render(true),
    generator: () => new CharacterGenerator().render(true),
    translator: () => new EffectTranslator().render(true),
    tarot: () => new TarotReader().render(true),
    tarotDraw: (opts = {}) => tarotDraw(opts),
    reference: (page = "spheres") => rolls.openReference(page),
    improvised: () => openImprovLog(),
    cogm: () => openCogm(),
    askCogm: (q) => askCogm(q),
    paysXp,
    journal: () => new JournalGenerator().render(true),
    handout: () => openHandoutMaker(),
    itemCreator: () => new ItemGenerator().render(true),
    sceneBuilder: () => new SceneBuilder().render(true),
    mapTest: () => new SceneBuilder().render(true),
    mood: { show: moodSpotlight, set: setMood },
    video: { play: playOnTable },
    voice: { readAloud, speakAs },
    npcTalk, voiceCast, paradoxGlitch, sessionRecap, previouslyOn, sphereFx, bringToLife,
    ambience: { edit: editAmbience, pick: pickAmbience },
    rule: ruleLookup,
    diaries: writeDiaries,
    seeking: startSeeking,
    soundscape: { build: buildSoundscape, open: soundscapeDialog, board: soundboard, choose: chooseSoundscape },
    syrinscape: syrinscapeApi,
    removeGeneratedWalls: (scene = canvas.scene) => removeGeneratedWalls(scene),
    redoWalls: (scene = canvas.scene) => redoWalls(scene),
    zonesFromWalls: (scene = canvas.scene) => zonesFromWalls(scene),
    tokenSize: (scene = canvas.scene) => rescaleScene(scene),
    fitScene: () => fitSceneToWindow(),
    zones,
    aiSettings: () => new AiSettingsApp().render(true),
    welcome: () => new WelcomeApp().render(true),
    ledger: () => new RealityLedger().render(true),
    chase: () => openChase(),
    cues: { open: openCues, play: playCue, stop: stopCue, make: makeCue, makeAll, create: createCue, narration: playNarration, narrationCue },
    hub: () => openHub(),
    /** Hotbar and macro entry point: use an owned item by UUID. */
    useItem: async uuid => (await fromUuid(uuid))?.use(),
    /** Macro helper: cast magick with the selected token's actor. */
    cast: (actor = canvas.tokens?.controlled[0]?.actor ?? game.user.character) =>
      actor ? rolls.castMagick(actor) : ui.notifications.warn("Select a mage's token first."),
    roll: (first, second, actor = canvas.tokens?.controlled[0]?.actor ?? game.user.character) =>
      actor ? rolls.rollTrait(actor, { first, second }) : ui.notifications.warn("Select a token first.")
  };
});

/**
 * Mage cursor through Foundry's CONFIG.cursors: a gold arrow (hotspot at its tip) with a pressed version,
 * used for clickable things too. Sharp 2x images are used on high-DPI screens where the browser supports
 * image-set() for cursors. Text and grab cursors stay standard.
 */
function applyCursors(on, { apply = true } = {}) {
  const dir = "systems/mta20/assets/cursors";
  const hiDpi = globalThis.CSS?.supports?.("cursor", 'image-set(url("a.png") 1x, url("b.png") 2x) 2 2, default');
  const cursor = (name, x, y, fallback) => {
    if (!hiDpi) return { url: `${dir}/${name}.png`, x, y };
    const r = f => foundry.utils.getRoute(`${dir}/${f}`);
    return `image-set(url("${r(`${name}.png`)}") 1x, url("${r(`${name}@2x.png`)}") 2x) ${x} ${y}, ${fallback}`;
  };
  const C = CONST.CURSOR_STYLES;
  Object.assign(CONFIG.cursors, on ? {
    default: cursor("arrow", 2, 2, "default"), "default-down": cursor("arrow-down", 3, 3, "default"),
    pointer: cursor("arrow", 2, 2, "pointer"), "pointer-down": cursor("arrow-down", 3, 3, "pointer")
  } : { default: C.default, "default-down": C["default-down"], pointer: C.pointer, "pointer-down": C["pointer-down"] });
  if (apply) game.configureCursors?.();
}

function registerSettings() {
  registerExperience();
  game.settings.register("mta20", "paradoxRule", {
    name: "Paradox for successful vulgar magick",
    hint: "M20: one point per successful vulgar Effect. Revised option (M20 p. 550): one point per dot of the highest Sphere, plus one with witnesses.",
    scope: "world", config: false, type: String, default: "m20",
    choices: { m20: "M20 standard (1 point)", revised: "Revised option (highest Sphere)" }
  });
  game.settings.register("mta20", "dividingSuccesses", {
    name: "Optional rule: Dividing successes",
    hint: "M20 p. 538: successes beyond the Effect's base buy extra targets (1 each), damage (2 health levels each) or duration (one step each); with this rule an Effect does no damage and lasts only a turn unless successes are spent. Damage with duration repeats (time-release). Cast Magick gets a planner and the roll card a Divide successes button.",
    scope: "world", config: false, type: Boolean, default: false
  });
  game.settings.register("mta20", "sorcSimplifiedAspects", {
    name: "Sorcerers: Simplified Aspects",
    hint: "Optional rule (M20 Sorcerer p. 14): each Aspect of a spell costs a single success and works at the sorcerer's Path rating, so the difficulty is the main cost.",
    scope: "world", config: false, type: Boolean, default: false
  });
  game.settings.register("mta20", "autoParadox", {
    name: "Apply Paradox automatically",
    hint: "Add Paradox to the caster's wheel when a casting earns it.",
    scope: "world", config: true, type: Boolean, default: true
  });
  game.settings.register("mta20", "initiativeEachTurn", {
    name: "Roll initiative every turn",
    hint: "M20 offers two options (p. 399): one initiative for the whole scene, or a fresh roll each turn.",
    scope: "world", config: false, type: Boolean, default: false
  });
  game.settings.register("mta20", "uiTheme", {
    name: "Mage interface theme",
    hint: "Give all of Foundry's interface (sidebar, chat, tool bars, hotbar, menus and windows) the Mage grimoire look. Stored per player on this computer; turn it off for Foundry's normal look.",
    scope: "client", config: true, type: Boolean, default: true,
    onChange: v => document.body.classList.toggle("mta20-ui", !!v)
  });
  registerCardZoomSetting();
  game.settings.register("mta20", "sceneColor", {
    name: "Default scene background colour",
    hint: "The colour around and behind the map, set when a scene gets its map image (Foundry's default is grey). Blank scenes stay grey so their grid shows. A colour you chose yourself is never changed.",
    scope: "world", config: true, type: new foundry.data.fields.ColorField({ nullable: false, initial: "#000000" }), default: "#000000"
  });
  game.settings.register("mta20", "mapMinSquares", {
    name: "Minimum map size (squares)",
    hint: "Maps built with the Scene Builder cover at least this many 5-foot squares on the short side (and about 16:9 across), so a whole party has room to fight. A small place (a sewer, a corridor, one room) keeps its true scale and is shown with its surroundings. 0 turns the minimum off.",
    scope: "world", config: true, type: Number, range: { min: 0, max: 40, step: 1 }, default: 12
  });
  game.settings.register("mta20", "mageCursor", {
    name: "Mage cursor",
    hint: "Use an ornate gold arrow instead of the normal mouse pointer. Stored per player on this computer.",
    scope: "client", config: true, type: Boolean, default: true,
    onChange: v => applyCursors(v)
  });
  game.settings.register("mta20", "whisperHealth", {
    name: "Whisper damage reports to the Storyteller",
    hint: "Send health change notes only to GMs and the player who made the change.",
    scope: "world", config: true, type: Boolean, default: false
  });
}

Hooks.once("ready", () => {
  // Make the system's own glyph font and look available to every sheet.
  document.body.classList.add("mta20-system");
  // The Mage Reference is in the compendium module: without it, the windows' Reference links are hidden.
  document.body.classList.toggle("mta20-no-reference", !game.packs.get("mta-compendium.m20-reference"));
  game.configureCursors?.();
  maybeShowWelcome();
  registerPortraitSocket();
  applyTokenRings().catch(err => console.warn("mta20 | token rings", err));
  realignBuiltScenes().catch(err => console.warn("mta20 | Scene Builder repair", err));
  // Secrets older versions kept where players' browsers could read them move to Storyteller-only storage.
  import("./module/gm-store.mjs").then(m => m.migrateSecrets()).catch(err => console.warn("mta20 | moving secrets", err));
});

/** Reality Ledger button for the Storyteller in the Actors sidebar. */
/** Scene Builder scenes open zoomed so the map fills the window. */
Hooks.on("canvasReady", () => fitSceneToWindow());

/**
 * Scenes with a map get the world's background colour (black) around the map instead of Foundry's grey.
 * A blank scene keeps the grey until a map image is added, so its grid stays visible (the grid lines are black).
 * Colours someone has chosen are left alone: only Foundry's untouched default grey is replaced.
 */
const FOUNDRY_GREY = "#999999";
const sceneColor = () => String(game.settings.get("mta20", "sceneColor") || "#000000");
const isGrey = c => !c || String(c).toLowerCase() === FOUNDRY_GREY;

Hooks.on("preCreateScene", (scene, data) => {
  if (data.backgroundColor || data.levels?.some(l => l?.background?.color)) return;
  const color = sceneColor();
  const src = scene._source;
  const levels = src.levels ?? [];
  if (levels.length) {
    if (!levels.some(l => l.background?.src)) return;
    scene.updateSource({ levels: levels.map(l => l.background?.src && isGrey(l.background.color) ? { ...l, background: { ...l.background, color } } : l) });
  } else if (src.background?.src) scene.updateSource({ backgroundColor: color });
});

/** Adding a map image to a level (Level config, or a new level) turns its grey background to the world colour. */
function blackenOnImage(level, changes) {
  const newSrc = foundry.utils.getProperty(changes, "background.src");
  if (!newSrc || foundry.utils.hasProperty(changes, "background.color")) return;
  if (isGrey(level.background?.color ?? level._source?.background?.color)) foundry.utils.setProperty(changes, "background.color", sceneColor());
}
Hooks.on("preUpdateLevel", (level, changes) => blackenOnImage(level, changes));
Hooks.on("preCreateLevel", (level, data) => {
  if (data.background?.src && isGrey(data.background?.color)) level.updateSource({ "background.color": sceneColor() });
});
/** The Scene config sheet may send its levels inside the scene update instead. */
Hooks.on("preUpdateScene", (scene, changes) => {
  if (!Array.isArray(changes.levels)) return;
  for (const l of changes.levels) {
    const current = scene.levels?.get(l._id);
    if (current) blackenOnImage(current, l);
  }
});

/** Storyteller: Scene Builder button at the top of the Scenes sidebar (needs a text or picture AI key). */
Hooks.on("renderSceneDirectory", (app, html) => {
  if (!game.user.isGM || !(aiReady() || imagesReady())) return;
  const root = html?.nodeType === 1 ? html : html[0];
  if (root.querySelector(".mta-maptest-btn")) return;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "mta-maptest-btn mta-ai";
  btn.innerHTML = `<i class="fa-solid fa-map"></i> Scene Builder`;
  btn.addEventListener("click", () => game.mta20.sceneBuilder());
  const target = root.querySelector(".header-actions") ?? root.querySelector(".directory-header");
  target?.after(btn);
});

Hooks.on("renderActorDirectory", (app, html) => {
  if (!game.user.isGM) return;
  const root = html?.nodeType === 1 ? html : html[0];
  if (root.querySelector(".mta-ledger-btn")) return;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "mta-ledger-btn";
  btn.innerHTML = `<i class="fa-solid fa-scale-balanced"></i> Reality Ledger`;
  btn.addEventListener("click", () => game.mta20.ledger());
  const target = root.querySelector(".header-actions") ?? root.querySelector(".directory-header");
  target?.after(btn);
});

/** Journal Generator button in the Journal sidebar, for anyone who may create journal entries. */
Hooks.on("renderJournalDirectory", (app, html) => {
  if (!game.user.can("JOURNAL_CREATE") || !aiReady()) return;
  const root = html?.nodeType === 1 ? html : html[0];
  if (root.querySelector(".mta-journalgen-btn")) return;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "mta-journalgen-btn";
  btn.innerHTML = `<i class="fa-solid fa-feather-pointed"></i> Generate with AI`;
  btn.addEventListener("click", () => game.mta20.journal());
  const target = root.querySelector(".header-actions") ?? root.querySelector(".directory-header");
  target?.after(btn);
});

/** Dropping an owned item on the hotbar creates a macro that uses it. */
Hooks.on("hotbarDrop", (bar, data, slot) => {
  if (data.type !== "Item") return;
  (async () => {
    const item = await fromUuid(data.uuid);
    if (item?.type === "cue") {
      const command = `game.mta20.cues.play("${item.uuid}");`;
      let macro = game.macros.find(m => m.command === command);
      macro ??= await Macro.implementation.create({ name: `Cue: ${item.name}`, type: "script", img: item.img, command });
      return game.user.assignHotbarMacro(macro, slot);
    }
    if (!item?.actor) return ui.notifications.warn("Only items on a character can go on the hotbar.");
    const command = `game.mta20.useItem("${item.uuid}");`;
    let macro = game.macros.find(m => m.command === command);
    macro ??= await Macro.implementation.create({ name: `${item.actor.name}: ${item.name}`, type: "script", img: item.img, command });
    game.user.assignHotbarMacro(macro, slot);
  })();
  return false;
});

