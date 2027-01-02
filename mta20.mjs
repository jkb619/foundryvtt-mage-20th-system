/**
 * Mage: The Ascension (M20) for Foundry Virtual Tabletop.
 */
import { registerSorceryFx } from "./module/apps/sorcery-fx.mjs";
import { registerSphereSounds } from "./module/apps/sphere-sound.mjs";
import { registerCombatSounds } from "./module/apps/combat-sound.mjs";
import { registerHub, openHub } from "./module/apps/st-hub.mjs";
import { registerChase, openChase } from "./module/apps/chase.mjs";
import { registerVoiceInput } from "./module/apps/voice-input.mjs";
import { registerVoiceLearn } from "./module/apps/voice-learn.mjs";
import { registerAdventures } from "./module/apps/adventures.mjs";
import { registerRunAdventure } from "./module/apps/run-adventure.mjs";
import { registerPregenChat } from "./module/apps/pregen-chat.mjs";
import { registerIdentityFill } from "./module/apps/pregens.mjs";
import { registerChronicle, openChronicle } from "./module/apps/chronicle.mjs";
import { registerBook } from "./module/apps/book.mjs";
import { registerClock } from "./module/apps/clock.mjs";
import { registerTimeTravel } from "./module/apps/timetravel.mjs";
import { registerFilm } from "./module/apps/film.mjs";
import { registerChantry, ChantrySheet, createChantry } from "./module/apps/chantry.mjs";
import { registerCues, CueSheet, openCues, playCue, stopCue, makeCue, makeAll, createCue, playNarration, narrationCue } from "./module/apps/cues.mjs";
import { aiReady } from "./module/ai/providers.mjs";
import { tierAllows } from "./module/tiers.mjs";
/** Without the AI: what a window opened from a macro can still do (MTA20.AiNotice.<what>), or that the Basic tier turns it off. */
const aiNotice = what => { if (aiReady()) return; ui.notifications.info(game.i18n.format(tierAllows("ai") ? `MTA20.AiNotice.${what}` : "MTA20.AiNotice.Basic", { what: game.i18n.localize(`MTA20.AiNotice.Name.${what}`) })); };
import { registerEra } from "./module/era.mjs";
import { imagesReady } from "./module/ai/images.mjs";
import { MTA, localizeConfig } from "./module/config.mjs";
import { t } from "./module/i18n.mjs";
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
import { MtaCombatant, registerInitiative } from "./module/dice/initiative.mjs";
import { registerSettingsLayout } from "./module/settings-layout.mjs";
import { registerCameraFrames } from "./module/apps/camera-frames.mjs";
import { registerExperience, paysXp } from "./module/rules/experience.mjs";
import { registerLivingTokens } from "./module/apps/living-token.mjs";
import { registerPaintArt } from "./module/apps/paint-art.mjs";
import { registerImprovLog, openImprovLog } from "./module/apps/improv-log.mjs";
import { registerCogmBridge } from "./module/apps/cogm-bridge.mjs";
import { registerCogm, openCogm, askCogm } from "./module/apps/cogm.mjs";
import { registerAiSession, openAiSession } from "./module/apps/ai-session.mjs";
import { registerTiers, featureTier, applyTier } from "./module/tiers.mjs";
import { registerAdvanced, openAdvanced } from "./module/advanced.mjs";
import { registerSetupWizard, openSetupWizard } from "./module/apps/setup-wizard.mjs";
import { registerHelp, openHelp, helpCommand } from "./module/help/help.mjs";
import { registerA11y } from "./module/a11y.mjs";
import { registerTouch } from "./module/touch.mjs";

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
  CONFIG.Combatant.documentClass = MtaCombatant;   // (initiative with another pair of traits)
  CONFIG.Combat.initiative = { formula: "1d10 + @initiative.rating", decimals: 0 };

  Object.assign(CONFIG.Actor.dataModels, { mage: MageData, mortal: MortalData, spirit: SpiritData, creature: CreatureData, sorcerer: SorcererData });
  Object.assign(CONFIG.Item.dataModels, {
    path: ItemModels.PathData, ritual: ItemModels.RitualData, phenomenon: ItemModels.PhenomenonData, society: ItemModels.SocietyData, tool: ItemModels.ToolData,
    ability: ItemModels.AbilityData, background: ItemModels.BackgroundData, merit: ItemModels.MeritData,
    flaw: ItemModels.MeritData, rote: ItemModels.RoteData, weapon: ItemModels.WeaponData, armor: ItemModels.ArmorData,
    wonder: ItemModels.WonderData, sphere: ItemModels.SphereData, power: ItemModels.PowerData, gear: ItemModels.GearData, vehicle: ItemModels.VehicleData, cue: ItemModels.CueData, chantry: ItemModels.ChantryData,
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
  DSC.registerSheet(Actor, "mta20", MtaActorSheet, { types: ["mage", "mortal", "spirit", "creature", "sorcerer"], makeDefault: true, label: "MTA20.Core.Sheet.Actor" });
  DSC.registerSheet(Item, "mta20", MtaItemSheet, { makeDefault: true, label: "MTA20.Core.Sheet.Item" });
  DSC.registerSheet(Item, "mta20", CueSheet, { types: ["cue"], makeDefault: true, label: "MTA20.Core.Sheet.Cue" });
  DSC.registerSheet(Item, "mta20", ChantrySheet, { types: ["chantry"], makeDefault: true, label: "MTA20.Core.Sheet.Chantry" });

  registerSettings();
  registerTiers();
  registerAdvanced();
  registerHelp();
  registerEra();
  registerTokenRingSettings();
  registerHub();
  registerSetupWizard();
  registerAiSettings();
  document.body.classList.toggle("mta20-ui", game.settings.get("mta20", "uiTheme"));
  themeTextureVars();
  applyCursors(game.settings.get("mta20", "mageCursor"), { apply: false });
  registerHelpers();
  registerA11y();
  registerTouch();
  preloadTemplates();
  rolls.registerChatListeners();
  rolls.Turn.registerTurnHooks();
  registerCombatTracker();
  registerInitiative();
  registerSettingsLayout();
  registerCameraFrames();
  registerLivingTokens();
  registerPaintArt();
  registerImprovLog();
  registerCogmBridge();
  registerCogm();
  registerAiSession();
  registerDiceSoNice();
  registerNarrate();
  registerNarrateVideo();
  registerNarrateVoice();
  registerNpcVoice();
  registerParadox();
  registerSessionRecap();
  registerSphereFx();
  registerSphereSounds();
  registerCombatSounds();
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
  registerRunAdventure();
  registerPregenChat();
  registerIdentityFill();
  // Foundry's "Player Pronouns" field in User Configuration: not used by this system; the window leaves it out (the
  // avatar and the rest stay). On every render, so a detached or re-rendered window stays without it.
  Hooks.on("renderUserConfig", (app, html) => { (html instanceof HTMLElement ? html : html?.[0])?.querySelector('[name="pronouns"]')?.closest(".form-group")?.remove(); });
  registerChronicle();
  registerBook();
  registerClock();
  registerTimeTravel();
  registerFilm();
  registerChantry();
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
    // Opened from a macro or the API: each says what's missing without the AI (and what still works), then opens.
    generator: () => { aiNotice("Generator"); return new CharacterGenerator().render(true); },
    translator: () => { aiNotice("Translator"); return new EffectTranslator().render(true); },
    // game.mta20.tarot() opens the reader; game.mta20.tarot.reveal({ title, back, cards, size, reading, interval }) turns cards
    // over on every connected screen (a module's own art works; no compendium needed). The Storyteller only.
    tarot: Object.assign(() => { aiNotice("Tarot"); return new TarotReader().render(true); },
      { reveal: async data => { if (!game.user.isGM) return ui.notifications.warn(game.i18n.localize("MTA20.Tarot.RevealGmOnly")); return (await import("./module/apps/tarot-reveal.mjs")).revealToTable(data); } }),
    tarotDraw: (opts = {}) => { aiNotice("TarotDraw"); return tarotDraw(opts); },
    reference: (page = "spheres") => rolls.openReference(page),
    improvised: () => openImprovLog(),
    cogm: () => { aiNotice("Cogm"); return openCogm(); },
    /** The AI Storyteller: Start game, then Start playing (the co-GM as Game master, for a group or solo). */
    aiStoryteller: () => openAiSession(),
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
    advanced: () => openAdvanced(),
    welcome: () => new WelcomeApp().render(true),
    ledger: () => new RealityLedger().render(true),
    chase: () => openChase(),
    /** Chantry construction: a new Chantry (Storyteller), or open one by name or id. */
    chantry: (nameOrId = "") => {
      const c = game.items.find(i => i.type === "chantry" && (!nameOrId || i.id === nameOrId || i.name === nameOrId));
      return c ? c.sheet.render(true) : game.user.isGM ? createChantry() : ui.notifications.info(t("MTA20.Chantry.NoneYet"));
    },
    /** Remove imported: take out of the world what came from a module's (or system's) compendiums (Storyteller). */
    removeImported: async (sourceId = "") => (await import("./module/apps/remove-imported.mjs")).openRemoveImported(sourceId),
    /** Run a Journal folder (by name or id) with the AI Game Master: it becomes the adventure in progress, with a story bible. */
    runAdventure: async (nameOrId = "") => {
      const f = game.folders.find(x => x.type === "JournalEntry" && (x.id === nameOrId || x.name === nameOrId));
      return f ? (await import("./module/apps/run-adventure.mjs")).runWithAiGm(f) : ui.notifications.warn(t("MTA20.RunAdventure.Error.NoFolder", { name: nameOrId }));
    },
    /** The chantry generator: a whole cabal, its base and its opponents at once (Storyteller). */
    chantryGenerator: async () => (await import("./module/apps/chantry-generator.mjs")).openChantryGenerator(),
    cues: { open: openCues, play: playCue, stop: stopCue, make: makeCue, makeAll, create: createCue, narration: playNarration, narrationCue },
    hub: () => openHub(),
    setup: () => openSetupWizard(),
    /** The Help window at a page ("chase", "player-guide"…), or the answer /help <words> gives. */
    help: (page = "help") => openHelp(page),
    askHelp: (words = "") => helpCommand(words),
    tier: { get: featureTier, set: tier => applyTier(tier) },
    /** Hotbar and macro entry point: use an owned item by UUID. */
    useItem: async uuid => (await fromUuid(uuid))?.use(),
    /** Macro helper: cast magick with the selected token's actor. */
    cast: (actor = canvas.tokens?.controlled[0]?.actor ?? game.user.character) =>
      actor ? rolls.castMagick(actor) : ui.notifications.warn(t("MTA20.Core.Warn.SelectMageToken")),
    roll: (first, second, actor = canvas.tokens?.controlled[0]?.actor ?? game.user.character) =>
      actor ? rolls.rollTrait(actor, { first, second }) : ui.notifications.warn(t("MTA20.Core.Warn.SelectToken"))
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
    name: "MTA20.Settings.paradoxRule.Name",
    hint: "MTA20.Settings.paradoxRule.Hint",
    scope: "world", config: false, type: String, default: "m20",
    choices: { m20: "MTA20.Settings.paradoxRule.Choices.m20", revised: "MTA20.Settings.paradoxRule.Choices.revised" }
  });
  game.settings.register("mta20", "dividingSuccesses", {
    name: "MTA20.Settings.dividingSuccesses.Name",
    hint: "MTA20.Settings.dividingSuccesses.Hint",
    scope: "world", config: false, type: Boolean, default: false
  });
  game.settings.register("mta20", "sorcSimplifiedAspects", {
    name: "MTA20.Settings.sorcSimplifiedAspects.Name",
    hint: "MTA20.Settings.sorcSimplifiedAspects.Hint",
    scope: "world", config: false, type: Boolean, default: false
  });
  game.settings.register("mta20", "autoParadox", {
    name: "MTA20.Settings.autoParadox.Name",
    hint: "MTA20.Settings.autoParadox.Hint",
    scope: "world", config: true, type: Boolean, default: true
  });
  game.settings.register("mta20", "initiativeEachTurn", {
    name: "MTA20.Settings.initiativeEachTurn.Name",
    hint: "MTA20.Settings.initiativeEachTurn.Hint",
    scope: "world", config: false, type: Boolean, default: false
  });
  game.settings.register("mta20", "uiTheme", {
    name: "MTA20.Settings.uiTheme.Name",
    hint: "MTA20.Settings.uiTheme.Hint",
    scope: "client", config: true, type: Boolean, default: true,
    onChange: v => document.body.classList.toggle("mta20-ui", !!v)
  });
  registerCardZoomSetting();
  game.settings.register("mta20", "sceneColor", {
    name: "MTA20.Settings.sceneColor.Name",
    hint: "MTA20.Settings.sceneColor.Hint",
    scope: "world", config: true, type: new foundry.data.fields.ColorField({ nullable: false, initial: "#000000" }), default: "#000000"
  });
  game.settings.register("mta20", "mapMinSquares", {
    name: "MTA20.Settings.mapMinSquares.Name",
    hint: "MTA20.Settings.mapMinSquares.Hint",
    scope: "world", config: true, type: Number, range: { min: 0, max: 40, step: 1 }, default: 12
  });
  game.settings.register("mta20", "mageCursor", {
    name: "MTA20.Settings.mageCursor.Name",
    hint: "MTA20.Settings.mageCursor.Hint",
    scope: "client", config: true, type: Boolean, default: true,
    onChange: v => applyCursors(v)
  });
  game.settings.register("mta20", "whisperHealth", {
    name: "MTA20.Settings.whisperHealth.Name",
    hint: "MTA20.Settings.whisperHealth.Hint",
    scope: "world", config: true, type: Boolean, default: false
  });
}

/** The rules tables' labels (CONFIG.MTA is the same object) in Foundry's language, once its translations are loaded. */
Hooks.once("i18nInit", () => localizeConfig());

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
  const root = html?.nodeType === 1 ? html : html[0];
  // Gone again when the keys or the feature tier no longer allow it.
  if (!game.user.isGM || !(aiReady() || imagesReady())) return root?.querySelector(".mta-maptest-btn")?.remove();
  if (root.querySelector(".mta-maptest-btn")) return;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "mta-maptest-btn mta-ai";
  btn.innerHTML = `<i class="fa-solid fa-map"></i> ${t("MTA20.Core.Button.SceneBuilder")}`;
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
  btn.innerHTML = `<i class="fa-solid fa-scale-balanced"></i> ${t("MTA20.Core.Button.RealityLedger")}`;
  btn.addEventListener("click", () => game.mta20.ledger());
  const target = root.querySelector(".header-actions") ?? root.querySelector(".directory-header");
  target?.after(btn);
});

/** Journal Generator button in the Journal sidebar, for anyone who may create journal entries. */
Hooks.on("renderJournalDirectory", (app, html) => {
  const root = html?.nodeType === 1 ? html : html[0];
  if (!game.user.can("JOURNAL_CREATE") || !aiReady()) return root?.querySelector(".mta-journalgen-btn")?.remove();
  if (root.querySelector(".mta-journalgen-btn")) return;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "mta-journalgen-btn";
  btn.innerHTML = `<i class="fa-solid fa-feather-pointed"></i> ${t("MTA20.Core.Button.GenerateWithAI")}`;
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
      macro ??= await Macro.implementation.create({ name: t("MTA20.Core.Macro.CueName", { name: item.name }), type: "script", img: item.img, command });
      return game.user.assignHotbarMacro(macro, slot);
    }
    if (!item?.actor) return ui.notifications.warn(t("MTA20.Core.Warn.HotbarOwnedOnly"));
    const command = `game.mta20.useItem("${item.uuid}");`;
    let macro = game.macros.find(m => m.command === command);
    macro ??= await Macro.implementation.create({ name: `${item.actor.name}: ${item.name}`, type: "script", img: item.img, command });
    game.user.assignHotbarMacro(macro, slot);
  })();
  return false;
});

