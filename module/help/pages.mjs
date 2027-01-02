/**
 * The help pages: a short page for every window and dialog the system opens, shipped as plain data (English; other
 * languages show these English pages). No compendium, no AI key needed. Read by module/help/help.mjs, which draws
 * them in the Help window, searches them for /help and the Storyteller tools, and gives them to the AI for answers.
 *
 * Nothing here touches Foundry when the file loads, so the rules tests (plain Node) can read it.
 *
 * A page:
 *   title     the page's heading
 *   group     where the index lists it (GROUPS)
 *   gm        Storyteller only (players don't see it in /help or the index)
 *   tier      a feature the feature tier can hide: "ai", "cogm", "stt" (hidden in Basic, or below Full)
 *   needs     the AI kind its window needs ("text", "images", "text|images"): the Storyteller tools' search only
 *             offers it when that kind is set up
 *   keys      more words people may search with
 *   open      opens the page's window (the Help window's "Open the window" button, /help <words>, the tools' search)
 *   purpose   what the window is for, a sentence or two
 *   steps     the common steps, in order
 *   settings  setting or settings-menu keys that change it (each must be registered; the tests check)
 *   commands  chat commands (each must be in COMMANDS and handled; the tests check)
 *   links     related pages (each must exist; the tests check)
 *   sections  longer pages (the player guide): [{ heading, text?, list? }]
 *
 * In any text: [[page:id]] or [[page:id|words]] links to a page, [[cmd:/chase]] shows a command, [[setting:key]] shows
 * a setting's name as Foundry shows it. The tests check every one of these too.
 */

const M = () => globalThis.game?.mta20;
const menu = key => () => { const m = globalThis.game?.settings?.menus?.get(`mta20.${key}`); if (m) return new m.type().render({ force: true }); };
/** The character this user plays (selected token first), for the sheet page. */
const mySheet = () => {
  const g = globalThis.game, a = globalThis.canvas?.tokens?.controlled?.[0]?.actor ?? g?.user?.character;
  if (a) return a.sheet.render({ force: true });
  return globalThis.ui?.notifications?.info(g?.i18n?.localize("MTA20.Help.NoCharacter"));
};

/** The index's groups, in order; their names are in lang/en.json (MTA20.Help.Group.<id>). */
export const GROUPS = ["start", "play", "story", "scene", "create", "ai", "settings"];

export const PAGES = {
  /* ---------------- getting started ---------------- */
  help: {
    title: "Using the help", group: "start", keys: "question mark help search tips",
    purpose: "Every window of the system has a [[page:help|?]] button in its title bar. It opens the page for that window: what it's for, the common steps, and the settings that change it.",
    steps: [
      "Press ? in any window's title bar to read its page.",
      "Type words in the search box at the top of this window to find a page.",
      "In chat, [[cmd:/help]] lists what you can use, and [[cmd:/help]] chase opens the chase window and its page.",
      "Links in a page open other pages. Back returns to the last one."
    ],
    settings: ["helpTips"],
    commands: ["/help"],
    links: ["player-guide", "hub"],
    sections: [
      { heading: "First-time tips", text: "The first time you open a main window, a short tip appears under its title bar. Close it, or choose Don't show again to stop all tips. [[setting:helpTips]] in System Settings turns them back on or off." },
      { heading: "Asking in your own words", text: "When the Storyteller has set up an AI text key and the feature tier allows AI, [[cmd:/help]] how do I run a chase? answers in plain words from these help pages only, and links the page it used. Without AI it searches the pages by keyword instead, so nothing is lost at a Basic table." }
    ]
  },
  "player-guide": {
    title: "Player guide", group: "start", keys: "player new beginner sheet roll cast speak privacy what can the storyteller see",
    purpose: "Everything a player needs on one page: your sheet, rolling, casting magick, speaking into chat, and what the Storyteller can see.",
    open: mySheet,
    links: ["character-sheet", "rolling", "casting", "speech", "rule-lookup"],
    commands: ["/help", "/rule", "/time", "/maneuver"],
    sections: [
      { heading: "Your sheet", list: [
        "Open your character from the Actors sidebar, or select your token and press the ? here.",
        "The tabs hold your traits, Magick (Spheres, Arete, rotes, the Quintessence and Paradox wheel), Combat, Advantages and your Chronicle notes.",
        "Click a dot to set a trait. Drag items (rotes, Wonders, gear) from a compendium or the Items sidebar onto the sheet.",
        "Health and Willpower are tracked on the sheet; damage you take is filled in for you."
      ] },
      { heading: "Rolling", list: [
        "Click a trait's name, or a roll button, to open the roll window. The pool and difficulty are filled in from the rules; change them if the Storyteller says so.",
        "Press Roll. The card in chat shows your successes, how the pool was made, and any botch.",
        "Shift-click roll buttons (or turn on Multiple actions in the sheet's header) to split your dice across several actions this turn.",
        "See [[page:rolling]] for more."
      ] },
      { heading: "Casting magick", list: [
        "On the Magick tab, press Cast Magick, or cast a rote from your list.",
        "Pick the Spheres, coincidental or vulgar, and whether Sleepers are watching. The difficulty follows the rules: highest Sphere +3 coincidental, +4 vulgar, +5 vulgar with witnesses.",
        "Spend Quintessence or Willpower if you want, then roll. Paradox is added for you when the rules say so.",
        "See [[page:casting]] for more."
      ] },
      { heading: "Speaking into chat", list: [
        "Type in the chat box as usual. When the Storyteller has turned on speech to chat, you can also hold the \\ key (or the microphone button by the chat box), speak, and let go.",
        "Your words appear in your chat box to check and send with Enter, or go straight to chat as your character if you turn on [[setting:sttSendNow]].",
        "It only makes text. It never mutes or unmutes you, so voice chat carries on.",
        "See [[page:speech]] for more."
      ] },
      { heading: "What the Storyteller can see", list: [
        "The Storyteller can open and change every character sheet, see every roll, and read every chat message, whispers included.",
        "When you speak into chat, your recording goes to the Storyteller's browser alone, which turns it into words. Only the words come back to you, and the recording isn't kept.",
        "Things the Storyteller marks Storyteller-only (their notes, the Chronicle, prepared chases, drafted rumours, film kits) are hidden in Foundry's interface: you can't open them or see them listed.",
        "Hidden isn't secret, though. Foundry sends every world document to every connected browser, whatever its ownership, including whispered messages that aren't shown to you. Anyone who opens the browser's developer tools can read them. Please don't."
      ] }
    ]
  },
  hub: {
    title: "Storyteller tools", group: "start", gm: true, keys: "hub st tools storyteller what can i do checklist first steps",
    open: () => M().hub(),
    purpose: "Every Storyteller tool in one window, grouped as Set up, Run the scene and Create. AI tools appear only when the kind of AI they need is set up and the feature tier allows them.",
    steps: [
      "Type in What can I do here? to find any feature by what you want to do. Press a result to open its window.",
      "Work down First steps for a new chronicle. Items tick themselves off when the world shows they're done; tick the rest by hand.",
      "Player characters: make them with the Character Builder, or Use pregens to play an adventure's pregenerated characters. The pregens found in the world and the modules' compendiums are listed for you to confirm (untick a wrong one, or add one from Show all characters); nothing is imported or given to a player until you confirm. When a player gets a character (by any route, User Configuration's Player Character included), its sheet's Player fills in with their name and Chronicle with the adventure running, where those are blank.",
      "When the AI Game Master runs the adventure (an adventure in progress, a text AI, the Full tier), it takes on making or choosing the characters, giving them out, setting the clock, the first roll and pointing players to /help: those steps say so instead of waiting for you.",
      "Press a tool to open it. Rest the cursor on a tool to see what it does.",
      "Open What players can see at the bottom to check what's visible to the players right now."
    ],
    settings: ["stHubMenu", "featureTierMenu"],
    commands: ["/st"],
    links: ["setup", "tiers", "player-guide"]
  },
  setup: {
    title: "Setup wizard", group: "start", gm: true, keys: "wizard first time new world tier keys",
    open: () => M().setup(),
    purpose: "Four steps to set up a new world: pick a feature tier, enter AI keys (for the AI tiers), add your PDFs to the PDF library, then a few things to try first.",
    steps: [
      "Pick Basic, AI-assisted, Full co-GM or Custom. The card says what each shows and costs.",
      "For an AI tier, open AI Assistant to enter your keys, or skip it.",
      "Add your PDFs to the PDF library. The core book is enough; supplements appear when their PDF is there.",
      "Try one of the suggestions. Not now stops the wizard opening by itself in this world."
    ],
    settings: ["setupWizardMenu", "featureTierMenu"],
    links: ["tiers", "ai-settings", "pdf-library", "hub"]
  },
  tiers: {
    title: "Feature tier", group: "start", gm: true, keys: "basic assisted full custom co-gm hide ai",
    open: menu("featureTierMenu"),
    purpose: "How much of the system the table sees. Basic hides every AI feature, AI-assisted adds the AI tools you start yourself, Full adds the co-GM, speech to chat and automatic handouts. Custom hides nothing.",
    steps: [
      "Pick a tier card. The line under the cards lists the settings it will change.",
      "Press Use this tier.",
      "A tier only hides things: your keys, voices and everything you made stay, and come back with a bigger tier.",
      "Change one of the tier's settings by hand and the world becomes Custom. Reset to tier default beside that setting puts it back."
    ],
    settings: ["featureTierMenu", "sttEnabled", "aiAutoHandouts", "aiVoiceAuto"],
    links: ["setup", "settings"]
  },
  welcome: {
    title: "Getting started guide", group: "start", keys: "welcome guide introduction",
    open: () => M().welcome(),
    purpose: "A short guide to the system's main features and where to find them.",
    steps: ["Read it through once.", "Follow its links to open the windows it describes."],
    settings: ["welcomeMenu"],
    links: ["setup", "help"]
  },

  /* ---------------- play ---------------- */
  "character-sheet": {
    title: "Character sheet", group: "play", keys: "actor sheet traits attributes abilities spheres arete willpower health portrait pdf export",
    open: mySheet,
    purpose: "A character's whole record: traits, Magick, combat, advantages and notes. Mages, Sleepers, sorcerers, creatures and spirits each get the parts they need.",
    steps: [
      "Click dots to set traits. Click a trait's name to roll it.",
      "Use the tabs: Traits, Magick, Combat, Advantages, Chronicle.",
      "Drag items onto the sheet from compendia or the Items sidebar.",
      "The PDF button in the title bar makes a print-ready page; choose Save as PDF in the print window."
    ],
    settings: ["tokenRings", "livingPortraits", "whisperHealth"],
    links: ["rolling", "casting", "item-sheet", "builder", "combat"]
  },
  "item-sheet": {
    title: "Item sheet", group: "play", keys: "item rote wonder weapon armour gear merit flaw background",
    purpose: "One item: a rote, Wonder, weapon, armour, gear, Merit, Flaw, Background or identity item, with its rules values.",
    steps: [
      "Fill in its values. Rotes show what they cost in Paradox each way they can be cast.",
      "Drag it onto a character sheet to give it to that character.",
      "Identity items (Affiliation, Archetype, Paradigm…) fill in the matching field when dropped on a sheet.",
      "Drugs, poisons, gases and flash-bangs are Equipment: Causes sets the status, Resisted with and Difficulty what the victim rolls (one success shrugs it off), Gets in by how. Target someone and press Use: the card offers the roll, or Apply without resisting. A weapon's On a hit has the same choices, and can affect its wielder instead.",
      "Armour can cause a status too: on whoever strikes it in melee (a shock harness) or on its wearer when struck. Armour and equipment can protect against a way in (a gas mask: breathed in, −2): resisting a drug or gas that gets in that way is easier, and the card says why.",
      "Weapons: On a hit leaves a status when the damage gets through soak (a sedative dart: Sedated, two dice off until the fight ends; the system's own ruling, since M20 has no sedative status). ",
      "Sound: weapons, armour, Wonders, rotes, gear, powers and sorcery can each have their own sound, played for everyone when the item is used, fired, cast or soaks a blow, in place of the usual one. Choose a file or press Make sound (AI, about a cent). Left empty, the usual sound plays. The Items sidebar has the same button on each item, and on its right-click menu; an Items folder's menu has Make missing sounds.",
      "Syrinscape: if your table uses Syrinscape, the Storyteller can choose a sound effect from the Syrinscape library for an item (Choose from Syrinscape). It plays instead of the file, for everyone through Syrinscape; a table without Syrinscape plays the file. With Syrinscape connected, Make sound looks in your library first (it's free) and offers the AI only if nothing fits.",
      "Wonders that counter magick: give one its own Arete (Enlightenment for a Technocratic Device) and Prime 2. Whoever carries it can then hold countermagick with its dice, mage or not, as a held defence for that turn; its Prime counters any Sphere. This is the system's reading for Devices, after Primium's countermagick (M20 p. 545), not the basic rule, which needs a dot in one of the Effect's Spheres."
    ],
    links: ["character-sheet", "item-creator", "descriptions", "combat-sounds"]
  },
  chantry: {
    title: "Chantry construction", group: "play", keys: "chantry construct base headquarters sanctum pool share experience xp group cabal library node backgrounds build",
    open: () => M().chantry(),
    purpose: "A Chantry the whole group builds together (M20 pp. 301-302 and 308-309). Members give their own experience to a shared pool, and the pool pays for the place and for Backgrounds tied to it. The Storyteller approves each gift and can undo anything.",
    steps: [
      "Storyteller: create an Item of the kind Chantry in the Items sidebar (or type game.mta20.chantry() in a macro), then add the characters as members (pick one, or drag them from the Actors sidebar onto Members). Their players can now open it.",
      "A member's player chooses their character and a number of points, then Give experience. The experience leaves the character at once (in its experience log) and waits as awaiting approval. Withdraw takes the offer back.",
      "Storyteller: Approve puts the points in the pool; Refuse gives the experience back. Undo on any later entry cancels it, and returns experience that was given.",
      "Spend the pool: Build puts points into the structure, and the place grows from Foundations to a Secure Squat (10 points), a Small Sanctuary (21), a Mystic Chantry (31), a Stronghold (71) and a Power Center (101). Each member then counts as having Chantry 1 to 5.",
      "Backgrounds of the Chantry (Library, Allies, Node…) cost one pooled point per dot. Story-only ones, marked with a feather (Arcane, Familiar, Mentor, Node, Patron, Resources, Wonder), are raised only by the Storyteller.",
      "Storyteller: Grant adds points without experience (a story reward, or members' own Chantry dots from character creation); a negative number takes points away. Removing a member can withdraw their points, which are lost to the pool, as the book says.",
      "With an AI key and a tier that allows AI, the Storyteller's Create / describe / draw button writes the place (form, location and description) from its size, Backgrounds and members, and paints a picture of it."
    ],
    sections: [
      { heading: "Rates and rules", text: "M20 lets a group pool points toward a Chantry and says the survivors may pool experience to make up a loss, but sets no experience price. [[setting:chantryXpRate]] sets it: 3 experience per point by default, the price of a new Background dot (p. 336). Technocrats can't pool toward a Chantry (p. 301). Everything else works at any tier, with no AI." },
      { heading: "When the pool is short", text: "If points leave (a member goes, or a gift is undone) after the pool was spent, the sheet shows how many points it is short. Members can give more, or the Storyteller undoes a purchase." },
      { heading: "A Storyteller must be connected", text: "Players observe the Chantry; their gifts and spending go to the Storyteller's browser, which checks and records them." }
    ],
    settings: ["chantryXpRate", "xpBackgrounds"],
    links: ["character-sheet", "item-sheet", "paint-art"]
  },
  "chantry-generator": {
    title: "Chantry generator", group: "create", keys: "chantry generator cabal coven base generate random members enemies opposition construct npc folder",
    open: () => M().chantryGenerator(),
    purpose: "A whole cabal at once: the members, the place they share and who stands against them, made by the rules (M20 pp. 301-309). Open it from Create Actor (Chantry (cabal and base)) or game.mta20.chantryGenerator() in a macro.",
    steps: [
      "Choose how many members (1 to 6) and who they are: one Tradition, a mix, Orphans or Technocrats. In a Victorian world the choices are the era's Traditions, Crafts and Order of Reason Conventions. With M20 Sorcerer in the PDF library, one of them can be a hedge sorcerer.",
      "Pick a base: none, or a size from Secure Squat to Power Center. Each member pools their Chantry dots (one point each, p. 309); where that doesn't reach the size, the rest is the Storyteller's grant, shown as its own entry in the Chantry's log. Technocrats can't pool toward a Chantry (p. 301): they get an assigned Construct instead, with no Chantry item.",
      "Base features with a Background (Library, Allies, Node…) cost a pooled point per dot. The story-only ones (feathered: Arcane, Familiar, Mentor, Node, Patron, Resources, Wonder) come from a Storyteller award. Wards, a hidden way in and a lookout are described only.",
      "Choose up to three opponents: a Technocratic Convention, a Nephandi cell, a Marauder, a rival chantry or Night-Folk. Each gets one NPC and an agenda.",
      "Generate. Everything lands in a folder named after the chantry: the members and opponents (Actors), the Chantry (Items) and the Storyteller's notes (Journal: overview, hooks and each opponent's agenda). The Chantry is a normal one: open it to add members, grant points or undo anything."
    ],
    sections: [
      { heading: "With the AI", text: "With a text AI set up (not at the Basic tier), a concept box appears: the AI writes the names, the place and the hooks from it, and the dots still come from the rules. Portraits, a painted picture of the base and voices are extras, each unticked, with its cost shown, and hidden when that service isn't set up." },
      { heading: "A map", text: "Tick the map box to open the Scene Builder with the base's description filled in. At the Basic tier you pick or upload the picture yourself; with the picture AI it can paint one, showing its cost first." }
    ],
    links: ["chantry", "generator", "scene-builder"]
  },
  rolling: {
    title: "Rolling dice", group: "play", keys: "roll dice pool difficulty specialty botch willpower successes quick roll",
    open: () => M().quickRoll(),
    purpose: "Every roll opens a window with the rules' values filled in: the pool, difficulty, Willpower and successes needed. The chat card shows the result and how the pool was made.",
    steps: [
      "Click a trait or a roll button, or use the Dice Roller macro for a quick roll.",
      "Check the pool and difficulty. More options holds the rarer choices.",
      "Press Roll. 1s cancel successes; 10s count twice on a specialty.",
      "Shift-click roll buttons to plan several actions this turn and roll them together."
    ],
    settings: ["optionalRulesMenu"],
    commands: ["/mod"],
    links: ["casting", "combat", "roll-mods", "optional-rules"]
  },
  casting: {
    title: "Casting magick", group: "play", keys: "cast magick effect spheres coincidental vulgar witnesses paradox quintessence rote ritual",
    open: () => M().cast(),
    purpose: "The Cast Magick window works out an Effect's difficulty from its highest Sphere and its style, takes Quintessence and Willpower, and adds Paradox by the rules.",
    steps: [
      "Press Cast Magick on the Magick tab, or cast a rote.",
      "Set the Spheres, coincidental or vulgar, and witnesses.",
      "Add modifiers (at most ±3), Quintessence and Willpower.",
      "Roll. An extended ritual keeps counting successes until it's done."
    ],
    settings: ["autoParadox", "paradoxRule", "sphereEffects", "sphereSounds"],
    links: ["paradox", "translator", "sorcery", "rolling"]
  },
  sorcery: {
    title: "Sorcery and psychic powers", group: "play", keys: "sorcerer hedge magic path ritual psychic phenomenon",
    purpose: "Sorcerers cast Path spells and rituals, and psychics use their powers, from the sheet. Each has its own look and sound on the map.",
    steps: [
      "On a sorcerer's sheet, cast a known Path spell, start a ritual, or use a psychic power.",
      "Fill in the window and roll.",
      "Hung spells weigh on later rolls until released."
    ],
    settings: ["sorcSimplifiedAspects", "sphereEffects", "sphereSounds"],
    links: ["character-sheet", "casting"]
  },
  combat: {
    title: "Combat", group: "play", keys: "attack damage soak initiative dodge block parry maneuver ambush hazard vehicle ram",
    purpose: "Attacks, defences, damage and soak by the M20 rules, with Mage details in Foundry's combat tracker.",
    steps: [
      "Start a combat in the Combat tracker and roll initiative (Dexterity + Wits + 1d10). When the Storyteller calls for another pair, such as Dexterity + Stealth from hiding, use Roll initiative with… on the fighter's right-click menu in the tracker, or the running figure by Initiative on the sheet's Combat tab.",
      "Attack from a weapon on the sheet. A hit gets a Roll Damage button; the target soaks and its health track fills in.",
      "Reserve a dodge, block or parry, and use it from the attack card.",
      "The Storyteller can deal damage to a group, or set a hazard (fire, falling, cold) for everyone in it."
    ],
    settings: ["trackerDetails", "initiativeEachTurn", "whisperHealth"],
    commands: ["/maneuver", "/ambush", "/damage", "/hazard"],
    links: ["rolling", "zones", "chase"]
  },
  speech: {
    title: "Speech to chat", group: "play", tier: "stt", keys: "speak voice microphone push to talk stt transcribe",
    purpose: "Hold a key, speak, and let go: what you said becomes a chat line from your character. It only makes text and never mutes anyone.",
    steps: [
      "The Storyteller turns on [[setting:sttEnabled]] and sets up speech to text in AI Assistant.",
      "Hold \\ (or the microphone button by the chat box), speak, and let go.",
      "Check the words in your chat box and press Enter, or turn on [[setting:sttSendNow]] to send them at once.",
      "At one shared computer, start with the character's name: \"Pip: I open the door\"."
    ],
    settings: ["sttEnabled", "sttSendNow", "voiceLearn"],
    links: ["player-guide", "ai-settings"]
  },
  "rule-lookup": {
    title: "Rule lookup", group: "play", keys: "rule rules lookup search pdf book page reference",
    purpose: "[[cmd:/rule]] followed by a question searches the Mage Reference and the compendium's rules journals, then your PDF library, and whispers you the best passages.",
    steps: [
      "Type /rule and your question in chat, for example /rule coincidental magick.",
      "Open the journal page, or the book's PDF page, from the answer.",
      "/rule pdf followed by words searches your PDFs only."
    ],
    commands: ["/rule"],
    settings: ["pdfLibraryMenu"],
    links: ["pdf-library"]
  },
  "tarot-draw": {
    title: "Tarot draw", group: "play", keys: "tarot omen card draw spread",
    open: () => M().tarotDraw(),
    purpose: "A quick Tarot draw for an omen or a random answer in play. The cards turn over on everyone's screen (or only yours).",
    steps: ["Say what it's about (optional).", "Choose a reading and one card or a spread.", "Draw. With AI the reading is interpreted for the question."],
    links: ["tarot"]
  },
  "optional-rules": {
    title: "Optional rules", group: "play", keys: "optional rules house rules book supplement",
    open: menu("optionalRulesMenu"),
    purpose: "The optional rules from M20 and its supplements, each with what it changes. The Storyteller turns them on; players can read which are in play.",
    steps: ["Filter the list, or open a rule to read it.", "Tick the rules you use and save.", "A supplement's rules appear when its PDF is in your PDF library."],
    settings: ["optionalRulesMenu", "paradoxRule", "dividingSuccesses", "doMasters", "xpBackgrounds"],
    commands: ["/optional", "/paradox-week"],
    links: ["pdf-library", "rolling"]
  },

  /* ---------------- running the story ---------------- */
  "roll-mods": {
    title: "Roll modifiers", group: "story", gm: true, keys: "modifier difficulty scene weather mods",
    open: () => import("../dice/st-mods.mjs").then(m => m.openStorytellerMods()),
    purpose: "Modifiers you set for the scene or for one character (rain, darkness, a wound) that every matching roll picks up.",
    steps: ["Open it with [[cmd:/mod]].", "Add a modifier for the scene or a character, with its difficulty change.", "Scene modifiers are cleared when you change scene."],
    commands: ["/mod"],
    links: ["rolling"]
  },
  chase: {
    title: "Chases", group: "story", gm: true, keys: "chase pursuit car drive run escape vehicle lead legs",
    open: () => M().chase(),
    purpose: "A chase in legs around a lead track, after M20's Pursuit (Dramatic Feats note #16, p. 405): the quarry starts with a head start, the pursuers' successes eat into it, and they catch up at 0; the quarry gets away at the escape mark. Drive rolls are capped by the vehicle's Maneuverability.",
    steps: [
      "Put people in the chase from their tokens (the running figure in the Token HUD).",
      "Plan the chase: the AI plans the legs from the scene, or a built-in set does. Or Run the prepared chase.",
      "Each leg, everyone rolls; the best quarry and pursuer successes move the lead.",
      "Prepare a chase ahead of the game to write its setting, legs and endings."
    ],
    settings: ["advancedMenu"],
    commands: ["/chase"],
    links: ["combat", "advanced"]
  },
  ledger: {
    title: "Reality Ledger", group: "story", gm: true, keys: "ledger willpower quintessence paradox health overview refresh",
    open: () => M().ledger(),
    purpose: "Every player character's Willpower, Quintessence, Paradox and health at a glance, with one-click Paradox, backlash and end-of-session Willpower refresh.",
    steps: ["Open it from the Actors sidebar or the Storyteller tools.", "Change a value, or press Backlash or Refresh."],
    links: ["paradox"]
  },
  paradox: {
    title: "Paradox and backlash", group: "story", keys: "paradox backlash quiet spirit flaw burn",
    purpose: "Paradox builds from vulgar magick. At the nudge mark, or on a vulgar botch, the Storyteller gets a card to roll the backlash; its effects apply with a click.",
    steps: [
      "Paradox is added by Cast Magick when the rules say so.",
      "Roll Backlash from the card. With AI, Describe backlash writes it to fit the magick that caused it.",
      "Apply what the backlash does: the Burn, a Paradox Flaw, Quiet, or a Paradox spirit.",
      "[[cmd:/quiet]] pushes back Quiet with a Willpower point."
    ],
    settings: ["paradoxNudgeAt", "paradoxGlitch", "autoParadox", "paradoxRule"],
    commands: ["/quiet"],
    links: ["casting", "ledger"]
  },
  chronicle: {
    title: "The Chronicle", group: "story", gm: true, keys: "chronicle world factions schemes consequences cast places timeline rumours",
    open: () => M().chronicle(),
    purpose: "What the adventures have done to the world: factions, schemes, consequences, the recurring cast and places, and the timeline. Storyteller-only.",
    steps: [
      "Use the tabs: the world now, schemes, consequences, cast and places, timeline.",
      "Close an adventure to add it to the timeline; the AI then proposes what it did to the wider world.",
      "Word on the street drafts rumours for the players; check each, then Publish to players.",
      "The clock bar at the top shows the story's date."
    ],
    commands: ["/chronicle"],
    links: ["clock", "adventures", "time-travel", "book"]
  },
  clock: {
    title: "The clock", group: "story", keys: "clock time date calendar week day advance downtime",
    open: () => M().chronicle(),
    purpose: "The story's date and time on Foundry's world clock. When time passes, schemes and dated consequences that came due are shown to the Storyteller to approve.",
    steps: [
      "In the Chronicle, press +1 hour, +1 day or +1 week, Advance… or Set date….",
      "Anyone can type [[cmd:/time]] to see the date; the Storyteller can type /time +3d to move it.",
      "A combat round moves the clock 3 seconds."
    ],
    settings: ["downtimeRecovery", "nodeQuintessence", "backwardTravel"],
    commands: ["/time"],
    links: ["chronicle", "time-travel"]
  },
  "time-travel": {
    title: "Time travel", group: "story", gm: true, keys: "time travel 1888 victorian era trip return home",
    open: () => import("../apps/timetravel.mjs").then(m => m.travelDialog()),
    purpose: "Send chosen characters to another date, or to a scene set in another time. Home time is held while they're away; Return home brings them back.",
    steps: ["Open Travel in time… from the Chronicle's clock bar or [[cmd:/timetravel]].", "Pick the travellers and the date.", "Return home… when the trip is over; what came due at home is reviewed then."],
    settings: ["backwardTravel", "era"],
    commands: ["/timetravel"],
    links: ["clock", "chronicle"]
  },
  adventures: {
    title: "Adventures", group: "story", gm: true, keys: "adventure folder close outcome follow story",
    purpose: "An adventure is a folder in the Journal sidebar. When it's played, close it: its outcome goes on the Chronicle, and the next adventure can follow it.",
    steps: [
      "Make a story with the Journal Generator, or put your own journals in a folder.",
      "When it's played, right-click the folder → Close the adventure, and edit the drafted outcome.",
      "A new story can follow a closed one, with its consequences and its cast."
    ],
    links: ["chronicle", "journal-generator", "book", "films"]
  },
  book: {
    title: "Write it as a book", group: "story", gm: true, tier: "ai", needs: "text", keys: "book novel chapter write story",
    purpose: "An adventure and every one it followed, written up as a novel, a chapter each, from their plans, recaps and outcomes.",
    steps: ["Right-click an adventure's folder → Write it as a book, or use the book button on the Chronicle's timeline.", "Choose the options and start.", "Writing it again adds only the chapters it hasn't got."],
    settings: ["advancedMenu"],
    links: ["adventures", "recap"]
  },
  recap: {
    title: "Session recap", group: "story", gm: true, tier: "ai", needs: "text", keys: "recap session summary previously on experience xp",
    open: () => M().sessionRecap(),
    purpose: "The AI reads the session's chat and writes a recap journal: what happened, open threads, the characters met, and suggested experience for each player character.",
    steps: ["Run it at the end of a session.", "Tick the experience awards to give and apply them.", "Previously on… posts the latest recap's intro for the table at the start of the next session."],
    settings: ["xpRoteCost"],
    links: ["diaries", "chronicle"]
  },
  diaries: {
    title: "Character diaries", group: "story", gm: true, tier: "ai", needs: "text", keys: "diary diaries journal first person",
    purpose: "After a session, a short first-person diary entry for each player character, built only from what that player could see in chat.",
    steps: ["Start it after a session.", "Each entry goes in the character's own diary, which only its owners can open."],
    links: ["recap"]
  },
  seekings: {
    title: "Seekings", group: "story", gm: true, tier: "ai", needs: "text", keys: "seeking avatar arete dream journey",
    purpose: "A guided solo dream-journey in which the AI plays a mage's Avatar. The Storyteller starts it; the player plays it.",
    steps: ["On a mage's sheet, press the eye in the title bar.", "Give an optional theme and the number of exchanges.", "The player answers; the Avatar replies. The Seeking is kept as a journal."],
    links: ["character-sheet"]
  },

  /* ---------------- the scene ---------------- */
  cues: {
    title: "Cues", group: "scene", gm: true, keys: "cue sound music video picture voice play board hotbar",
    open: () => M().cues.open(),
    purpose: "Voices, sounds, music, videos and pictures you play or show at any moment, from a file or made by the AI ahead of the game.",
    steps: [
      "Make a cue on the Cues board: pick a file, or describe it for the AI.",
      "Play it for everyone, or preview it alone.",
      "Drag a cue to the hotbar, or put @Cue[uuid]{label} in a journal to play it from there."
    ],
    commands: ["/cues"],
    links: ["soundscape", "ambience", "narration"]
  },
  soundscape: {
    title: "Soundscapes", group: "scene", gm: true, keys: "soundscape music playlist ambience combat music effects soundboard syrinscape",
    open: () => M().soundscape.open(),
    purpose: "Music, combat music, an ambience bed and sound effects for a scene, made by the AI from the scene and its journal and saved as Foundry playlists.",
    steps: ["Open it for a scene and choose what to make.", "The playlists are attached to the scene; combat music takes over in a fight.", "Use the soundboard for the effects."],
    links: ["ambience", "cues"]
  },
  ambience: {
    title: "Scene ambience", group: "scene", gm: true, keys: "ambience rain wind city background sound reverb",
    purpose: "Background sound made live in each player's browser (rain, wind, a city hum…), with no files to find. A tension layer fades in during combat.",
    steps: ["Turn it on from the mood panel's bar.", "Edit the layers and the space (open air, room, hall, cave).", "With AI, it can pick a mix from the scene's description."],
    settings: ["ambienceVolume"],
    links: ["soundscape", "mood"]
  },
  mood: {
    title: "Mood panel", group: "scene", keys: "mood picture panel spotlight",
    purpose: "The scene's mood picture (or a short looping video) in a frame above the map. The Storyteller can show it full-screen to everyone.",
    steps: ["Fold it to a tab, or turn it off in System Settings.", "Storyteller: Spotlight shows it to everyone; change or remove it from its bar."],
    settings: ["moodPanel"],
    links: ["scene-builder", "ambience"]
  },
  handouts: {
    title: "Player handouts", group: "scene", gm: true, keys: "handout picture clip letter show players",
    open: () => M().handout(),
    purpose: "Something to give the players: a picture or a video clip with a title and text, kept as a journal entry and shown with Foundry's Show to Players.",
    steps: [
      "Pick or upload a picture or clip, and write the title and text.",
      "Or describe it, and the AI writes the words and paints the picture.",
      "Create and show, or keep it hidden until the moment comes."
    ],
    settings: ["aiAutoHandouts"],
    links: ["journal-generator", "cues"]
  },
  zones: {
    title: "Zones", group: "scene", keys: "zone region range close near far engage step",
    purpose: "Scenes whose regions are zones show zone outlines, the zone under your tokens and range bands between tokens. The Token HUD adds Step, Engage and Disengage.",
    steps: ["Select one token to see the range band over every other token.", "Use Step in the Token HUD to move to a touching zone.", "Hold Alt to see the zones' names."],
    settings: ["zoneOutlines", "zoneBands"],
    links: ["scene-builder", "combat"]
  },
  narration: {
    title: "Narration, read aloud and video", group: "scene", gm: true, tier: "ai", needs: "text", keys: "narrate narration prose read aloud voice video play on table",
    purpose: "The Narrate button on roll cards turns a roll or a whole exchange into a short passage. Read aloud speaks it in the narrator's voice; Generate video makes a clip to play on the table.",
    steps: [
      "Press Narrate on a roll card, or Narrate exchange once the damage is resolved.",
      "The Narration switch above the chat box sets who sees the prose.",
      "Read aloud plays it for you or for the table."
    ],
    settings: ["aiVoiceAuto", "aiMenu"],
    links: ["npc-voices", "cues"]
  },

  /* ---------------- making things ---------------- */
  builder: {
    title: "Character Builder", group: "create", keys: "builder character creation new character freebie points",
    open: () => M().builder(),
    purpose: "A step-by-step window that makes a character by the M20 creation rules, with drag-and-drop from compendia.",
    steps: ["Pick the kind of character (Create Actor in the Actors sidebar asks how you want to make it: this Builder, the Character Generator, a Tarot reading when the AI and the compendium are ready, or a blank sheet).", "Work through each step; the window counts the dots and freebie points.", "Finish to create the actor."],
    links: ["generator", "character-sheet"]
  },
  generator: {
    title: "Character Generator", group: "create", tier: "ai", needs: "text", keys: "generator npc random character ai portrait creature",
    open: () => M().generator(),
    purpose: "Describe a character or creature and the AI makes it, rules-legal, with a portrait when a Pictures provider is set up.",
    steps: ["Describe who you want.", "Generate, look it over, Repaint the portrait if you like.", "Create it.",
      "A generated mage (rolled or by the AI, here, in the chantry generator, the Journal Builder or the Tarot) always has an Essence: the AI's choice, or else the one that fits the Nature, concept, affinity Sphere and faction best. The Character Builder leaves it to you and says when it's missing.",
      "A generated mage also gets two or three rotes it can cast: its own if it had them, else ones from your rote compendiums that suit its faction, practice and Spheres (supplements only with their PDF), else simple ones from its own Spheres."],
    links: ["builder", "paint-art"]
  },
  "item-creator": {
    title: "Item Creator", group: "create", tier: "ai", needs: "text", keys: "item creator generate weapon wonder rote gear",
    open: () => M().itemCreator(),
    purpose: "An item from a short description: the AI picks what kind it is and fills in its rules values.",
    steps: ["Describe the item, or pick its kind.", "Generate it. With a Pictures provider it can paint its picture.", "Drag it onto a sheet."],
    links: ["item-sheet", "generator"]
  },
  "journal-generator": {
    title: "Journal Generator", group: "create", gm: true, tier: "ai", needs: "text", keys: "journal generate story plot place group lore handout adventure",
    open: () => M().journal(),
    purpose: "A Storyteller document written by the AI from a short description: a story, a place, a group, lore, or an in-world handout.",
    steps: ["Pick the kind and describe it.", "Generate it. Your PDF library gives the AI facts and tone.", "For a story, Build NPCs and map turns it into play material."],
    settings: ["pdfLibraryMenu"],
    links: ["journal-build", "adventures", "handouts"]
  },
  "journal-build": {
    title: "Build NPCs and map", group: "create", gm: true, tier: "ai", needs: "text", keys: "build npcs map places journal",
    purpose: "Turns an AI-written journal entry into play material: its NPCs as actors, its places as scenes, and links between them.",
    steps: ["Open it from the entry's ⋮ menu.", "Tick the NPCs, items and places you want.", "Make them one by one, or Build everything."],
    links: ["journal-generator", "scene-builder"]
  },
  "scene-builder": {
    title: "Scene Builder", group: "create", gm: true, keys: "scene map builder battle map walls doors lights",
    open: () => M().sceneBuilder(),
    purpose: "From a description (or an image you have) to a ready scene: the map, its lights and darkness, walls and doors, and optionally zones and a mood picture.",
    steps: ["Describe the place and pick a style, or pick an image.", "Choose a map from the candidates.", "Build scene."],
    sections: [{ heading: "Walls and zones from a floor plan (AI)", text: "With Walls or Zones ticked and a text AI, the map is planned before it's painted: the AI lays the place out on a grid of 5-foot squares (rooms, doors that are normal, locked or secret, archways, windows, lights and the time of day; outdoors and in the Umbra, the areas that play differently, with their cover and terrain, and any fence or wall). The plan is checked and repaired (overlapping rooms trimmed, every room and zone given a way in, outdoor zones covering the whole map). A plain layout is drawn from it and the picture model paints over that layout, so the cost stays about one picture as before. The walls, doors, windows, lights and zones then come straight from the plan, not from reading the picture: walls that meet exactly, doors with sounds, windows you can see and shine through but not walk through, a light per lamp or fireplace plus daylight through the windows, and a zone per room or area. A drift check measures how many of the planned walls the painting kept and warns you when it strayed, so you can paint again. Then the planned walls, doors and windows are drawn over the painting (no AI, no cost) in the painting's own wall colour, so the map shows exactly the walls the scene has, and the map is cropped to the building plus a square around it. Redo walls and Rezone on such a scene rebuild from its plan, so walls and zones always agree. With neither box ticked, maps are painted as before; maps you bring are read from their picture." }],
    settings: ["mapMinSquares", "sceneColor", "advancedMenu"],
    links: ["zones", "mood", "journal-build"]
  },
  translator: {
    title: "Effect Translator", group: "create", tier: "ai", needs: "text", keys: "effect translator spheres what spheres do i need rote",
    open: () => M().translator(),
    purpose: "Describe what a mage wants to do; the AI says which Spheres and how many dots it takes, and whether it's coincidental or vulgar.",
    steps: ["Describe the Effect.", "Translate it.", "Cast it, save it as a rote on the caster, or Add to Rotes."],
    links: ["casting"]
  },
  tarot: {
    title: "Mage Tarot", group: "create", keys: "tarot deck spread celtic cross reading",
    open: () => M().tarot(),
    purpose: "Shuffle the deck, deal a spread, turn the cards and get a reading: for a character, an NPC, a plot or a twist.",
    steps: ["Pick a spread and a purpose.", "Deal and turn the cards.", "With AI, interpret the spread or Create with AI from it."],
    links: ["tarot-draw", "generator"]
  },
  "paint-art": {
    title: "Paint art", group: "create", tier: "ai", needs: "images", keys: "paint portrait picture art token",
    purpose: "A picture for a character, creature or item that still has placeholder art, painted by the Pictures provider.",
    steps: ["Press the brush on the sheet picture, or Paint picture in the sidebar's right-click menu.", "Confirm the price."],
    settings: ["tokenRings"],
    links: ["living-portraits", "generator"]
  },
  "living-portraits": {
    title: "Living portraits", group: "create", tier: "ai", needs: "video", keys: "living portrait animated token video loop",
    purpose: "A character's portrait turned into a short, quiet loop that plays on the sheet, and in the token too if you choose.",
    steps: ["Press Bring to life on the sheet's portrait.", "Confirm the price.", "Tick Animate the token too to play it in the token."],
    settings: ["livingPortraits", "livingTokens"],
    links: ["paint-art"]
  },
  descriptions: {
    title: "Descriptions and scene narration", group: "create", gm: true, tier: "ai", needs: "text", keys: "description write item description scene narration",
    purpose: "Every item sheet can have its description written by the AI, and Configure Scene has a Narration box the AI can write from the scene.",
    steps: ["Press the AI button by the description or the Narration box.", "Give it a nudge if you like, then accept or edit what it wrote."],
    links: ["item-sheet", "cues"]
  },
  films: {
    title: "Film kits", group: "create", gm: true, tier: "ai", needs: "text", keys: "film kit video maker higgsfield seedance custom trailer episode reference",
    purpose: "A shot list for an AI video maker, from a fight or an adventure, with reference kits for its people and places. Foundry stops at the kit: you build the film in the video maker.",
    steps: [
      "At the end of a fight, press Make a film of this fight; or right-click an adventure's folder → Make a film kit.",
      "The kit is written to the world's mta20-films folder.",
      "Open the kit's README in your video maker and follow it."
    ],
    settings: ["filmMaker", "filmStyle", "filmCustomMenu"],
    links: ["adventures"]
  },

  /* ---------------- AI ---------------- */
  "remove-imported": {
    title: "Remove imported", group: "settings", gm: true, keys: "remove delete imported compendium duplicates cruft fresh start adventure clean reset module",
    open: () => M().removeImported(),
    purpose: "Take out of the world everything that came from one module's (or system's) compendiums, so an adventure can start fresh without duplicates. No AI, no cost.",
    steps: [
      "Open it from the Storyteller tools (Remove imported) or game.mta20.removeImported(\"module-id\") in a macro.",
      "Pick the source (a module such as The Rooms That Weren't There, or the compendium module), and optionally one of its packs. Scan.",
      "Everything that came from it is listed by type, all ticked: what was dragged or imported from its packs (it records where it came from) and what its Adventure import made (the same ids, names and types). Untick anything to keep. Changed in play marks what was edited since it was imported.",
      "The adventure's own story bible, if it shipped one, goes with the rest. Journals the AI Game Master wrote in play inside the adventure's folders (a bible it drafted, recaps, outcomes) are listed unticked, since they didn't come from the module. Tokens of these actors on other scenes are offered, unticked.",
      "Delete warns that this is permanent (play changes on them are lost: back up the world if unsure), then asks once more with the total. Folders left empty go too; the compendium itself is never touched. If the adventure in progress is removed, it's no longer in progress."
    ],
    links: ["hub", "adventures"]
  },
  "run-adventure": {
    title: "Run any adventure with the AI Game Master", group: "ai", gm: true, tier: "cogm", needs: "text", keys: "run adventure ai game master module import journal folder story bible draft solo existing published",
    purpose: "The AI Game Master can run an adventure it didn't write: one from a module, or journals you wrote yourself. It works from a story bible, drafted from the adventure's journals for you to check.",
    steps: [
      "Right-click the adventure's folder in the Journal sidebar: Run with the AI Game Master. After you import a module's Adventure, the same offer appears in chat (only you see it). It needs a text AI, so it's hidden at the Basic tier.",
      "If another adventure is in progress, you're asked first. That one stays unfinished: run it again later to switch back. Each adventure keeps its own story bible.",
      "If the adventure already has a story bible (a module that ships one, or one from before), it's kept and nothing is asked of the AI.",
      "Otherwise the AI reads the folder's journals (a long adventure in parts that fit the model) and drafts the bible: the premise, the starting situation, the scenes in order with their clues, the NPCs and their agendas (linked to your actors where the names match), the secrets, and an empty session log. You see the estimated cost and decide first.",
      "The draft opens. Read it and change anything: the AI Game Master follows it. Only you can see it. Then open the AI Storyteller window: it says Continue with the adventure, for a group or one player alone."
    ],
    links: ["ai-storyteller", "cogm", "ai-settings"]
  },
  "ai-storyteller": {
    title: "AI Storyteller", group: "ai", gm: true, tier: "cogm", needs: "text", keys: "ai storyteller game master gm start game playing solo alone players join pregens characters chat choose",
    open: () => M().aiStoryteller(),
    purpose: "Run a game with the AI as Game master, for a group or for one player alone. Start game gets everything ready and lets the players join; Start playing opens the scene.",
    steps: [
      "Open it from the Storyteller tools (AI Storyteller). It lists what's missing, each with a button to fix it: the Full tier, an AI text key, a player (with a character, or one still to choose it in chat).",
      "The adventure: it carries on the one in progress, or makes one (a new one, or a follow-up of the last one played). To run an adventure it didn't write (a module's, or your own journals), right-click its Journal folder: Run with the AI Game Master.",
      "Characters: players choose their own, in chat. Ask the players in chat (or Start game) whispers each player without a character a card: a button per pregen, and Make your own. You confirm which characters are the pregens first; at Start game the ones found are used and a note tells you which. A player's click reaches your browser, which imports the pregen, gives them ownership and makes it their character; a pregen someone has shows as taken. Make your own opens the Character Builder on their screen (they need permission to create actors). Your browser must be connected for the pregen buttons to work. A player who connects later without a character gets their own card (one each), you get a note, and once the game has begun the AI Game Master brings their new character into the scene.",
      "Press Start game. The co-GM becomes the Game master (level 3) and Drafts first goes off: from here the game runs unattended, and nobody needs to watch your browser. A message tells the players the game is about to begin, and the list shows who has joined as they arrive. Pressing Start game also agrees to what the AI spends as it plays.",
      "Begin: when everyone's here, a player presses We're ready: begin on the waiting card (or you press Start playing). The AI reads its story notes and the last recap, opens the scene and asks what the players do.",
      "While it runs unattended, nothing waits on your browser: players make their choices in chat; an NPC's defence, resistance, status and damage are rolled and applied; a Paradox backlash is rolled, described for the table and applied; time passing takes its defaults; a failed AI request doesn't offer another provider (it tries again next time). Each is noted to you in a whisper for later.",
      "Item sounds: with a Sound effects key, the AI Game Master gives sounds to the items in the adventures it builds (reusing any that already exist for the same item, then a matching Syrinscape sound effect if your table uses Syrinscape, at most 25 new a time) and catches up its own NPCs' items when a fight starts. It tells you how many and the cost. Your items and the players' are never touched.",
      "Playing alone, in this window: with nobody else connected, tick the solo box and choose your character. While it's on, what you type in chat is spoken in character as them and the AI answers; a bar by the chat box says so, with Stop. /ooc lines, whispers and commands are left alone. Solo turns off by itself when a player connects or the world reloads.",
      "To take the game back, turn Drafts first on in the co-GM window (you then approve each step), or lower the level."
    ],
    links: ["cogm", "ai-settings", "tiers"]
  },
  cogm: {
    title: "Co-GM", group: "ai", gm: true, tier: "cogm", needs: "text", keys: "co-gm cogm assistant drafts listen narrate npc",
    open: () => M().cogm(),
    purpose: "An AI that sees the table and helps you run it. With Drafts first on, nothing reaches the table until you post it.",
    steps: [
      "Ask it something, or turn on Listen to the table so it offers drafts by itself.",
      "Post, edit or discard each draft.",
      "[[cmd:/cogm]] followed by a question asks it without opening the window; the answer is whispered to you."
    ],
    settings: ["cogmSetup", "advancedMenu"],
    commands: ["/cogm"],
    links: ["cogm-setup", "ai-settings"]
  },
  "cogm-setup": {
    title: "Co-GM with Claude Desktop", group: "ai", gm: true, tier: "cogm", keys: "claude desktop mcp bridge port",
    open: menu("cogmSetup"),
    purpose: "Connects Claude Desktop (through the system's MCP server) to this table, so it can read the table and help.",
    steps: ["Follow the window's steps to add the extension to Claude Desktop.", "Turn on [[setting:cogmBridge]].", "Check the port if it won't connect."],
    settings: ["cogmBridge", "cogmPort"],
    links: ["cogm"]
  },
  "npc-voices": {
    title: "NPC voices and the Talk window", group: "ai", gm: true, tier: "ai", needs: "voice|text", keys: "npc voice talk speak lines voice cast design",
    purpose: "Talk as a character in their own voice. The Talk window suggests short replies and speaks the line in chat as the character.",
    steps: [
      "Select an NPC's token and press Talk in its sheet's title bar.",
      "Pick a voice, or Pick from description, and Preview it.",
      "Suggest lines, or type one, then Speak."
    ],
    settings: ["aiMenu"],
    links: ["narration", "ai-settings"]
  },
  "ai-settings": {
    title: "AI Assistant", group: "ai", tier: "ai", keys: "ai key provider model anthropic claude openai gemini grok xai elevenlabs voice pictures video music speech use off disable section",
    open: () => M().aiSettings(),
    purpose: "Where you choose the AI providers and enter the keys for each kind of AI: text, pictures, video, voice, music, sound effects and speech to text. Keys are kept in this browser.",
    steps: [
      "Choose a provider for text and paste its key. Test it.",
      "Add the other kinds you want. Every section has its own key and uses only that one, so you can keep separate keys for separate features (Music and Sound effects, say). A section without a key says so; when another section already has a key for the same company, a Copy button offers it (only when you click).",
      "Save. The AI tools appear where they're needed.",
      "Each section folds up: its header keeps a Use box and a status (ready, no key, not chosen, off). Untick Use to stop a kind for now without removing its key: its buttons hide and nothing of that kind is sent. Text off also stops the co-GM and the AI Game Master. Tick it again to use it with the same key. Kept in this browser, like the keys."
    ],
    settings: ["aiMenu", "aiAutoHandouts", "aiVoiceAuto", "voiceLearn"],
    links: ["ai-cost", "pdf-library", "tiers"]
  },
  "ai-cost": {
    title: "AI cost", group: "ai", tier: "ai", keys: "cost money spend tokens usage",
    open: () => import("../ai/session-usage.mjs").then(m => m.showCostTracker()),
    purpose: "What this browser has spent on AI: this session, and all sessions. Hover for the breakdown by provider and feature.",
    steps: ["[[cmd:/cost]] opens it.", "The arrow starts this session's count again; the AI settings reset the all-sessions total."],
    commands: ["/cost"],
    links: ["ai-settings"]
  },
  "pdf-library": {
    title: "PDF library", group: "ai", gm: true, keys: "pdf library books supplements index",
    open: menu("pdfLibraryMenu"),
    purpose: "Your Mage PDFs, kept in the system's storage. Supplement content and their optional rules appear when their PDF is here; [[cmd:/rule]] and the AI read them.",
    steps: ["Add the PDFs to the library folder.", "Index them.", "The core book is enough; add supplements as you get them."],
    settings: ["pdfLibraryMenu"],
    links: ["rule-lookup", "optional-rules"]
  },

  /* ---------------- settings ---------------- */
  settings: {
    title: "System Settings", group: "settings", keys: "settings configure options system",
    open: () => globalThis.game?.settings?.sheet?.render({ force: true }),
    purpose: "Foundry's settings window. The Mage tab holds the system's settings and the buttons for its own settings windows.",
    steps: [
      "Open the Mage tab.",
      "Type in Find a Mage setting to show only the settings that match.",
      "A setting a feature tier controls shows what the tier recommends, with Reset to tier default.",
      "Settings marked for this browser only change your own computer."
    ],
    settings: ["uiTheme", "mageCursor", "chatZoom", "helpTips", "touchMode"],
    links: ["advanced", "tiers", "ai-settings", "touch"]
  },
  touch: {
    title: "Touch and phone mode", group: "settings", keys: "touch phone tablet mobile pinch zoom swipe finger screen awake target ruler measure waypoint lock view",
    open: () => globalThis.game?.settings?.sheet?.render({ force: true }),
    purpose: "Play from a phone or a tablet. Off until you turn it on with [[setting:touchMode]], and only for your own browser.",
    steps: [
      "Turn on [[setting:touchMode]] in System Settings on the phone or tablet you play on.",
      "On the map: drag one finger on empty ground to move around, pinch with two fingers on empty ground to zoom, and press and hold to ping.",
      "Tap your own token to select it, tap any token twice for its sheet, and press and hold a token you own for its token controls.",
      "Tap a token you don't own to target it (for an attack or an Effect); tap it again to clear the target.",
      "To measure, pick the Ruler in the map tools and drag one finger; touch the screen with a second finger to add a waypoint where the first one is.",
      "If the Storyteller has locked the view with the Lock View module, the map won't pan or zoom where it's locked.",
      "In a window, press and hold where you would right-click (it clears a row of dots, for example). On a character sheet, swipe sideways across the page to change tab.",
      "On a phone, the bar at the bottom has your character, a roll, Cast, the chat drawer, the map tools and this help. The Storyteller also gets the Storyteller tools.",
      "[[setting:touchWake]] keeps the screen from going dark while the game is open, where the browser allows it."
    ],
    settings: ["touchMode", "touchWake"],
    links: ["character-sheet", "casting", "settings"]
  },
  advanced: {
    title: "Advanced settings", group: "settings", gm: true, keys: "advanced chase film book rumours house style limits",
    open: () => M().advanced(),
    purpose: "Behaviours a Storyteller may want to tune: chase defaults, film kits, the book, rumours, and the house style for each AI feature.",
    steps: ["Type in the search box to find a setting.", "Change it and Save. Each field has Reset to default."],
    settings: ["advancedMenu"],
    links: ["settings", "chase", "films"]
  },
  "sphere-sounds": {
    title: "Sphere sounds", group: "settings", gm: true, keys: "sphere sound effect magick audio",
    open: menu("sphereSoundMenu"),
    purpose: "The sound each Sphere, Path and psychic power makes when it's cast. Use the built-in sounds, your own files, or make new ones with AI.",
    steps: ["Preview a sound.", "Pick a file for it, or make one with AI.", "Turn the sounds off for yourself with [[setting:sphereSounds]]."],
    settings: ["sphereSounds", "sphereSoundMenu"],
    links: ["casting"]
  },
  syrinscape: {
    title: "Syrinscape", group: "settings", gm: true, keys: "syrinscape sound effects moods music library token",
    open: menu("syrinscapeMenu"),
    purpose: "Connect your Syrinscape account, so its moods and sound effects play in every player's browser. Not AI: it works at every tier.",
    steps: ["Get your token from syrinscape.com/account/auth-token/ and paste it here; it stays on this computer.", "Press Test: it lists your library.",
      "Give an item a Syrinscape sound effect from its sheet (Choose from Syrinscape) or the Items sidebar's right-click menu. Scene soundscapes can use your moods too."],
    settings: ["syrinscapeMenu"],
    links: ["combat-sounds", "item-sheet"]
  },
  "combat-sounds": {
    title: "Combat sounds", group: "settings", gm: true, keys: "combat sound effect weapon gun shot audio item sounds",
    open: menu("combatSoundMenu"),
    purpose: "The sound of each attack when it's rolled: the weapon's own, or its kind's. Built in, your own files, or made with AI; any weapon can have its own.",
    steps: ["Preview a sound.", "Pick a file for it, or make one with AI (needs a Sound effects key).", "For one weapon: its sheet's Sound field, or the Weapons list here. Make sound fills in a description from the weapon for you to change.",
      "Any item can have a sound of its own too (its sheet's Sound field, or the button by it in the Items sidebar): see the Item sheet page.",
      "Playing with the AI Game Master (level 3)? It gives sounds to the items it puts in its own adventures, reusing any that already exist for the same item; yours and the players' are left alone.", "Turn the sounds off for yourself with [[setting:combatSounds]]."],
    settings: ["combatSounds", "combatSoundMenu"],
    links: ["sphere-sounds", "ai-storyteller"]
  }
};

/** The chat commands, for /help. Each must be handled by a chatMessage hook (the tests check). */
export const COMMANDS = [
  { cmd: "/help", page: "help", text: "List what you can use here, or search the help: /help chase." },
  { cmd: "/rule", page: "rule-lookup", text: "Look up a rule: /rule coincidental magick. /rule pdf <words> searches your PDFs." },
  { cmd: "/time", page: "clock", text: "Show the story's date. The Storyteller can move it: /time +3d." },
  { cmd: "/maneuver", page: "combat", text: "Choose a combat maneuver for your selected token." },
  { cmd: "/ambush", page: "combat", text: "Roll an ambush against your target." },
  { cmd: "/quiet", page: "paradox", text: "Push back Quiet with a Willpower point." },
  { cmd: "/optional", page: "optional-rules", text: "See which optional rules are in play." },
  { cmd: "/cost", page: "ai-cost", tier: "ai", text: "Open the AI cost window." },
  { cmd: "/st", page: "hub", gm: true, text: "Open the Storyteller tools." },
  { cmd: "/chase", page: "chase", gm: true, text: "Open the chase window." },
  { cmd: "/chronicle", page: "chronicle", gm: true, text: "Open the Chronicle." },
  { cmd: "/timetravel", page: "time-travel", gm: true, text: "Send characters to another time, or bring them home." },
  { cmd: "/cues", page: "cues", gm: true, text: "Open the Cues board." },
  { cmd: "/mod", page: "roll-mods", gm: true, text: "Set roll modifiers for the scene or a character." },
  { cmd: "/damage", page: "combat", gm: true, text: "Deal damage to a group, each soaking." },
  { cmd: "/hazard", page: "combat", gm: true, text: "Set a hazard: fire, falling, cold, drowning…" },
  { cmd: "/paradox-week", page: "optional-rules", gm: true, text: "A week passes: low Paradox fades for mages who did no overt magick." },
  { cmd: "/cogm", page: "cogm", gm: true, tier: "cogm", text: "Open the co-GM, or ask it: /cogm what's the difficulty?" }
];

/**
 * Which page each of the system's window classes opens (the class or a parent, by name). Every ApplicationV2 subclass
 * in module/ must be here; the tests check.
 */
export const CLASS_PAGES = {
  HelpWindow: "help",
  StorytellerHub: "hub", SetupWizard: "setup", FeatureTierApp: "tiers", WelcomeApp: "welcome",
  MtaActorSheet: "character-sheet", MtaItemSheet: "item-sheet", CueSheet: "cues", ChantrySheet: "chantry", ChantryGenerator: "chantry-generator", RemoveImportedApp: "remove-imported",
  StorytellerModsApp: "roll-mods", ChaseApp: "chase", RealityLedger: "ledger", ChronicleApp: "chronicle",
  CueBoard: "cues", HandoutMaker: "handouts", CharacterBuilder: "builder", CharacterGenerator: "generator",
  ItemGenerator: "item-creator", JournalGenerator: "journal-generator", JournalBuilder: "journal-build",
  SceneBuilder: "scene-builder", EffectTranslator: "translator", TarotReader: "tarot", SeekingApp: "seekings",
  FilmCustomMaker: "films", CogmWindow: "cogm", CogmSetup: "cogm-setup", AiSessionApp: "ai-storyteller",
  VoiceCastApp: "npc-voices", NpcTalkApp: "npc-voices", VoiceDesignApp: "npc-voices",
  AiSettingsApp: "ai-settings", AiCostTracker: "ai-cost", PdfLibraryApp: "pdf-library", PdfPage: "rule-lookup",
  AdvancedSettingsApp: "advanced", OptionalRulesApp: "optional-rules", SphereSoundApp: "sphere-sounds", CombatSoundApp: "combat-sounds", SyrinscapeApp: "syrinscape",
  // Foundry's own settings window, where the system's settings live.
  SettingsConfig: "settings"
};

/**
 * Which page a dialog opens, by the system file that opened it (found from the call stack when the dialog is made).
 * Every file in module/ that opens a DialogV2 or an ImagePopout must be here; the tests check. PASS_THROUGH files are
 * shared helpers: the file that called them names the page, and theirs is used only when no caller is found.
 */
export const FILE_PAGES = {
  "apps/remove-imported.mjs": "remove-imported",
  "apps/pregens.mjs": "hub",
  "ai/describe.mjs": "descriptions", "ai/providers.mjs": "ai-settings", "ai/settings.mjs": "ai-settings", "ai/video.mjs": "ai-settings",
  "apps/adventures.mjs": "adventures", "apps/ambience.mjs": "ambience", "apps/book.mjs": "book", "apps/builder.mjs": "builder", "apps/create-chooser.mjs": "builder", "apps/npc-voice.mjs": "npc-voices",
  "apps/chantry.mjs": "chantry", "apps/chase.mjs": "chase", "apps/combat-sound.mjs": "combat-sounds", "apps/chronicle.mjs": "chronicle", "apps/clock.mjs": "clock", "apps/cogm.mjs": "cogm",
  "apps/cues.mjs": "cues", "apps/diaries.mjs": "diaries", "apps/film.mjs": "films", "apps/journal-build.mjs": "journal-build",
  "apps/ledger.mjs": "ledger", "apps/living-portrait.mjs": "living-portraits", "apps/narrate-video.mjs": "narration",
  "apps/paint-art.mjs": "paint-art", "apps/paradox.mjs": "paradox", "apps/scene-builder.mjs": "scene-builder",
  "apps/seeking.mjs": "seekings", "apps/session-recap.mjs": "recap", "apps/soundscape.mjs": "soundscape",
  "apps/tarot-draw.mjs": "tarot-draw", "apps/timetravel.mjs": "time-travel", "apps/voice-learn.mjs": "speech",
  "dice/cast.mjs": "casting", "dice/chat.mjs": "rolling", "dice/combat-extras.mjs": "combat", "dice/combat.mjs": "combat",
  "dice/helpers.mjs": "rolling", "dice/quick-roll.mjs": "rolling", "dice/rolls.mjs": "rolling", "dice/traits.mjs": "rolling",
  "dice/sorcery.mjs": "sorcery", "dice/turn.mjs": "combat", "dice/initiative.mjs": "combat", "dice/vehicles.mjs": "combat",
  "sheets/actor-sheet.mjs": "character-sheet", "sheets/item-sheet.mjs": "item-sheet", "zones/overlay.mjs": "zones"
};
export const PASS_THROUGH = new Set(["dice/helpers.mjs", "dice/rolls.mjs"]);

/** The main windows that show a first-time tip (MTA20.Help.Tip.<page>), once per user. */
export const TIPS = ["help", "hub", "character-sheet", "chase", "chronicle", "cues", "cogm", "scene-builder", "builder", "ledger"];

/** Pages the player's /help points to first. */
export const PLAYER_START = ["player-guide", "character-sheet", "rolling", "casting"];

/** Words left out of searches. */
export const STOP_WORDS = new Set("a an and are as at be by can do does for from how i in is it me my of on or the to what when where which who why with you your".split(" "));
