# Mage: The Ascension (M20) for Foundry VTT

A standalone Foundry Virtual Tabletop game system for **Mage: The Ascension 20th Anniversary Edition**, styled like the books: purple grimoire sheets, ornate frames, book typefaces and d10 dice cards.

Built for Foundry VTT **v13–v14**. System id: `mta20`.

## Features

- **Mage interface theme**: the purple grimoire look for all of Foundry (sidebar, chat, tool bar, hotbar, players, scene tabs, combat tracker, journals, menus, dialogs, notifications and the pause screen), not just the sheets. Each player can turn it off in System Settings.
- **Mage cursor**: a gold, black-outlined arrow cursor while Foundry has focus (sharp on high-DPI screens). Each player can turn it off in System Settings.
- **Character sheets** for Mages, Sleepers / Sorcerers and Spirits: Attributes, Abilities (plus secondary Abilities), Spheres with Technocratic names, Arete, Willpower, Health with wound penalties, the Quintessence/Paradox wheel, Resonance, focus, rotes, Wonders, Backgrounds, Merits and Flaws.
- **Dice engine** following M20: difficulty, specialties (10s count twice), 1s cancel successes, botches, Willpower automatic successes, difficulties above 10, successes needed, degrees of success.
- **Magick casting**: difficulty from the highest Sphere (+3 coincidental, +4 vulgar, +5 vulgar with witnesses), modifiers capped at ±3, Quintessence, Willpower, automatic Paradox, extended rituals and Paradox backlash.
- **Combat**: initiative with M20 tie-breaks, weapon attacks (called shots, cover, aiming, bursts, full auto, range), damage, soak and an automatic health track.
- **Multiple actions** (M20 pp. 388, 411): turn on **Multiple actions** in a sheet's header (or shift-click any roll button) and the usual roll buttons add actions to a *This turn* tray instead of rolling. The tray takes the lowest pool as the shared pool, splits it evenly, lets you move dice between actions, gives one action the turn's Willpower point, and rolls them all at once. The **−/+** beside the shared pool grows or shrinks it when an Effect or the Storyteller allows more (or fewer) dice than the lowest pool; the roll cards note the adjustment. Dodge, block, parry and countermagick reserve dice to roll when an attack comes in; an action gained from Time magick keeps its full pool; **Desperate defence** allows only dodging, with one die fewer for each dodge after the first. The tray resets at the character's next turn in combat.
- **Defending from the attack card**: when a weapon attack hits a targeted token whose tray holds a reserved defence, the attack card gets a button for each one that works against it (anything can be dodged; bare-handed attacks can also be blocked or parried; melee weapons parried, or blocked by someone armoured; thrown and ranged attacks only dodged). A spell cast at a target holding countermagick gets a Countermagick button. The defender's owner clicks it, rolls the reserved dice, and a new card shows the attack's successes minus the defence's. A hit that survives gets a *Roll Damage* button that counts only the successes left, and the damage card's *Soak & Apply* rolls the defender's own soak. Each target can defend once per attack.
- **Rote style and Paradox**: a rote is *Coincidental*, *Vulgar*, or *Coincidental or vulgar* (castable either way). Its sheet, the rote list on the character sheet, its chat card and the cast dialog all show what it costs in Paradox for each way it can be cast, from its highest Sphere and the world's Paradox rule (for example: no Paradox on a coincidental success, a botch gives 3; vulgar, 1 on a success, 4 on a botch, 8 with Sleeper witnesses). The Effect Translator marks a vulgar Effect that has a coincidental version as *Coincidental or vulgar*.
- **Armour soaks**: each armour item has a *Soaks* setting: *Bashing only* (padding), *Bashing and lethal* (ordinary armour, the default) or *All damage* (magickal or supernatural protection). A soak roll counts only the worn armour that stops that damage, and the card names any that doesn't. Against aggravated damage, ordinary armour still counts for a character who can soak aggravated.
- **Purple and gold dice**: roll cards show purple dice with gold numbers, successes and 10s rimmed in gold. With Dice So Nice enabled, the 3D dice default to a *Mage: Purple & Gold* colour set (purple metal with gold numbers and edges); a player who has picked their own colours in Dice So Nice keeps them.
- **AI cost**: a small panel at the bottom left (above the player list) shows what this browser has spent on AI, text and pictures alike: **this session** and the running total of **all sessions**. Hover for the breakdown (requests, tokens, pictures, cost). The session total survives a reload and starts again when Foundry or the browser tab is closed, or when you click the arrow; the all-sessions total keeps growing until you reset it in the AI settings. The Storyteller always sees it; players see it once they have used the AI.
- **AI prose**: with an AI set up in the Storyteller's browser, roll cards (skills, magick, attacks and the rest) get a **Narrate** button for the Storyteller: the AI writes two or three lines of story, in italics, third person and past tense, from the roll, the characters and the scene. Combat cards (attack, defence, damage, soak, damage taken) and a spell met with countermagick form one exchange, and **Narrate exchange** tells it as a single passage, best once the damage is resolved. The **Narration** switch above the chat box sets who sees it (**GM only** or **Table**); whispered and blind rolls and hidden tokens are always narrated to the GM only.
- **Specialities at a glance**: each speciality on the sheet carries a marker: a gold ★ when it applies (the trait has 4+ dots, so each 10 counts twice when it fits) or a dim ◇ while it is only flavour. The roll window lists every speciality on the chosen traits with its state, and the PDF export shows the same markers.
- **Export to PDF**: the **PDF** button in a character's or item's title bar opens a print-ready page; choose *Save as PDF* in the print dialog. Characters print as a two-page record laid out like the M20 character sheet (identity, Attributes, Abilities, Spheres and Advantages with the Quintessence/Paradox wheel and Health; then Merits and Flaws, focus, rotes, powers, Wonders, combat, gear, portrait and history; Storyteller notes only when the Storyteller exports). Spirits get a one-page record, and items a one-page card with their stats and description. Black on white, in the system's book typefaces.
- **Every roll can be adjusted**: each roll opens a window with the rules' values filled in. Damage, soak, spirit Rage damage and Paradox backlash let you change the dice pool, difficulty and automatic successes; trait, defence and attack rolls also have **Successes needed** (a defence or attack that falls short blocks or hits nothing). Use it for ad hoc effects; the card notes any change.
- **Dice pool breakdown**: every roll card shows how its pool was made, for example *Stamina 2 + Armour (Riot vest) 4 = 6* for a soak, *Dexterity 3 + Melee 0 − wounds 1 = 2* for an attack, *Strength 3 + Knife 1 + extra successes 2 = 6* for damage, and the shared pool when a turn's actions are split.
- **Enlarge chat on hover**: rest the cursor on a chat message for half a second and a larger copy appears beside the chat panel; rest it on a picture in a message (a Tarot card, an item card, a roll-table result) and the picture is shown large. On a touch screen, tap instead. It disappears when the cursor moves off. Each player can choose messages and pictures, pictures only, or off in System Settings.
- **Scene Builder** (Storyteller, from the button at the top of the Scenes sidebar): describe a place and pick a style, and Grok paints candidate top-down maps (or use an image you already have). **Build scene** creates a gridless scene sized to the window on a black background, with the light sources placed, darkness set, and a painted mood picture. **Zones (experimental)**, off by default, also has the AI mark out zones as Regions for zone play. With **Walls and doors** ticked, walls and doors are found in the picture by image analysis (no AI): the map is asked to draw every wall in one colour (**Wall colour**, deep violet by default) and the walls are traced from that colour, falling back to the picture's darkest colour and then to contrast when a map ignores it. Wall thickness sets the scale for doors and windows. Caves and other natural places keep their curved rock edges, traced at any angle. With zones on, the rooms the walls enclose become the zones, linked through doors and openings; open ground around buildings is cut into a few outdoor zones; the AI names each zone. **Redo walls on this scene** and **Zones from walls** rebuild them on any scene, hand-drawn walls included. **Token size**: built scenes are scaled so a person-sized token is 5 feet across, from the AI's estimate of how wide the map is; the *Token size* button does the same for the scene you're viewing (you can correct the estimate), keeping lights and token positions in place. Uses the AI Assistant settings.
- **Zone play** (scenes whose Regions are marked as zones, as the Scene Builder makes them): faint zone outlines for everyone (names while Alt is held), the zone under each of your tokens (with a Sleepers tag), and with one token selected a Close / Near / Far / Distant tag over every other token. The Token HUD adds Step (to an adjacent zone), Engage (with targeted characters in your zone; red lines show who is engaged) and Disengage; leaving a zone breaks engagement and floats the new zone's name. The attack dialog presets range from the band and warns when melee isn't Close; the cast dialog flags a Distant target (Correspondence needed) and makes vulgar magick witnessed where Sleepers are present: any mortal's token in the caster's zone, or a zone the Storyteller has ticked as a *Crowd of Sleepers* in its Region settings. Each player can turn the outlines and band tags off in System Settings.
- **Mood panel**: a scene's mood picture (or short looping video) shows in a frame above the map. The Storyteller can show it full-screen to everyone, change it or remove it; each player can fold it to a tab or turn it off in System Settings.
- **Reality Ledger**: a Storyteller overview of every character's Willpower, Quintessence, Paradox and health.
- **Journal Generator**: the *Generate with AI* button in the Journal sidebar writes a journal entry from a short description: a story or plot, a place (Sanctum, Node, Realm, haunt), a group (cabal, Chantry, Construct, gang), lore, or an in-world handout (letter, report, diary page). Entries hold a summary, sections, the people involved and hooks; a handout keeps the document on its own page (ready for *Show Players*) with Storyteller notes on a second page. Your PDF library gives the AI facts and tone. With xAI set up, *Add a picture* paints an illustration for the first page, saved in `Data/mta20-journals`. Entries go in the *AI Journals* folder. Anyone who may create journal entries sees the button and uses their own AI key.
- **Item Creator**: *Generate with AI* in the Items sidebar makes an item from a short description. The AI chooses what it is (weapon, armour, Wonder, gear, rote, power, Merit, Flaw or Background) unless you pick, and fills in its rules: damage, difficulty and concealment; armour rating; a Wonder's kind, rating, Arete, Spheres and Quintessence; a rote's Spheres, style and successes. With xAI set up it can paint the item's picture. Items go in an *AI Items* folder (rotes in *Rotes*); drag them onto a sheet.
- **Build NPCs, items and maps** (Storyteller, in the ⋮ menu of an AI-written journal entry, or the button after generating one): the entry's NPCs come with a type, a short brief and the place they are found, so tick the ones you want and *Make ticked NPCs* builds each as a full character or Creature with the AI, with a portrait and token, in an Actors folder named after the entry. Every place in the entry is listed with a map description: *Map it* sends it to the Scene Builder, and the built scene takes the place's name, is linked to it, and gets the NPCs found there as hidden tokens (in their zones, if it has any). *Add a place* adds one by hand; *Find places and items with AI* reads an older entry and lists its places and items. The story's notable items are listed too: *Make ticked items* builds each with the Item Creator in an Items folder named after the entry, and an item whose owner has been made is also given to them. NPC, item and place names in the entry's text become links to the actors and scenes as they are made (or with *Link names in the entry*), links to remade actors are repaired by name, and a *Cast* page lists them all. Tarot story entries get the button too.
- **Creatures**: a *Creature* actor type for zombies, ghouls, beasts, Technocratic experiments and things from beyond the Horizon. It uses the normal character sheet with a threat scale (minion, threat or horror), weaknesses, extra health levels, lethal or aggravated soak, natural attacks as weapons and powers as rollable Power items. Creatures never count as Sleeper witnesses and stay off the Reality Ledger. Choose *Creature or monster* in the Character Generator (or as the Tarot's *As* choice) and describe one: the AI is shown the closest creatures from your bestiary compendium (Gods and Monsters templates such as the Vodou Zombi) and picks Gods and Monsters Special Advantages and creature Flaws from your compendium, with their rules text.
- **Round framed tokens**: a character's picture is turned into a round token with a bevelled metallic border coloured by kind (violet mages, silver Sleepers, blood-red creatures, teal spirits), saved next to the portraits; the square picture stays on the sheet. New portraits get one, and on first load every existing actor with a picture of its own is framed once (the default icons are already round). *Round framed tokens* in System Settings turns it off.
- **AI portraits**: with xAI (Grok) set up, the Character Generator and the Tarot's *Create with AI* paint a head-and-shoulders portrait from the character's appearance. It becomes the sheet picture and, framed, the token. In the generator you can see the portrait before creating the actor and press *Repaint* for another; a randomly rolled character gets a *Paint portrait* button. Portraits are saved as 512-pixel WebP files in `Data/mta20-portraits`. A player who may not upload files sends the picture to the Storyteller's client, which saves it. Untick *Paint a portrait* (or *Portrait* in the Tarot) to skip it.
- **Mage Tools** compendium (macros): Dice Roller, Character Builder, Character Generator, Effect Translator, Cast Magick, Reality Ledger, Paradox Backlash, Refresh Willpower, Tarot Reading.
- **Mage Tarot**: shuffle the deck, deal a Celtic Cross, circular (week or year), linear or single-card spread, turn the cards and get a reading for character creation, NPCs, plots, unexpected developments, spirits, Paradox and Quiet, coincidental cover or rites of passage. Optional AI interpretation, posting to chat, and **Create with AI**: build a character (Actor), a story journal entry, a rote or a Wonder from the spread, with the cards as the AI's brief. Rest the cursor on a face-up card for half a second to see it enlarged, on the table, in chat or in a saved spread. The card art and meanings come with the companion compendium.
- **Character Builder**: a step-by-step wizard that enforces the M20 creation rules, with drag-and-drop from compendia.
- **Identity and focus items**: Concept, Affiliation, Sect, Archetype, Avatar Essence, Paradigm, Practice and Instrument item types. Paradigms and Practices fill in a mage's focus; Instruments are added to the list. Drag one onto a character sheet or the Character Builder to fill in that field (Archetypes ask whether they're the Nature or the Demeanor; Affiliations also set the Affinity Sphere choices and the Technocratic names). The companion compendium ships all of them.
- **AI tools (optional)**: a Character Generator and an Effect Translator (its result can be cast, saved as a rote on the caster, or added with *Add to Rotes* to the Rotes folder in the Items sidebar; each suggested alternative has its own *Add to Rotes* and *Save on* buttons) using Anthropic (Claude) or xAI (Grok), with structured output, prompt caching, a validator that keeps generated characters rules-legal, and an optional local PDF library for retrieval. See *AI features* below.

## Installation

**From Foundry (recommended):** on the setup screen open **Game Systems → Install System**, paste this manifest URL into **Manifest URL** and press **Install**:

```
https://raw.githubusercontent.com/jkb619/foundryvtt-mage-20th-system/main/system.json
```

Foundry then offers updates whenever a new version is released. Your PDF library lives in the system's persistent storage folder, so updates keep it (uninstalling the system deletes it).

**With git:** clone this repository into your Foundry Data folder as `systems/mta20` (the folder name must match the system id):

```
cd <Foundry Data>/systems
git clone https://github.com/jkb619/foundryvtt-mage-20th-system.git mta20
```

Then create a world with **Mage: The Ascension (M20)** as its game system. The first time a world loads, the Storyteller sees a short welcome guide.

Content (NPCs, rotes, Wonders, journals, maps) is not part of this repository; the system works with any compendium built for it.

## AI features (optional)

Open **Game Settings → System Settings → Configure AI Assistant**:

- Choose **Anthropic** or **xAI (Grok)**, paste your own API key and press **Load models** to pick a model.
- The key is stored only in your browser (a client setting), never in the world.
- Each result shows the tokens used and the estimated cost; the settings keep a running total.
- **PDF library**: drop your own PDFs on the drop zone (or use *Choose a folder…*). They are stored in `systems/mta20/storage/mta20-library` (persistent storage, kept through Foundry updates), indexed locally with BM25, and only a few relevant passages are sent with each request: the Effect Translator first asks which Spheres apply and sends the core book's pages on those Spheres; the Character Generator sends the pages on any faction the description names; the Tarot reader searches on the dealt cards. Duplicate books, character sheets and Storyteller screens are skipped, and no single book fills every slot. Your PDFs are excluded from this repository by `.gitignore`.

If Foundry runs as administrator, Windows blocks dragging files into it; use the *Choose a folder…* button or open Foundry in a normal browser.

## Development

`dev/` holds the build tooling:

| File | Purpose |
|---|---|
| `dev/deploy.sh` | Copy the repo into a Foundry Data folder (`FOUNDRY_DATA=... sh dev/deploy.sh`); never deletes `storage/` |
| `dev/packsrc/` | JSON sources for the Mage Tools pack; compile with `npx @foundryvtt/foundryvtt-cli package pack -n mta20-macros --in dev/packsrc/mta20-macros --out packs` |
| `dev/gen_sys_art.py` | Regenerates the original textures, glyphs, icons and ornaments (Pillow + NumPy) |
| `dev/entry-anthropic.mjs` | esbuild entry used to bundle `@anthropic-ai/sdk` into `vendor/anthropic-sdk.mjs` |
| `dev/mock_ai.mjs`, `dev/test_providers.mjs` | A local mock of the Anthropic and Grok APIs and a Node test of the provider layer (no API key or cost) |

## Releasing a new version

1. Raise `version` in `system.json` and change the tag at the end of `download` to match (for example `v1.2.0`).
2. Commit, then tag and push: `git tag v1.2.0` and `git push origin main --tags`.

Foundry reads the manifest from `main`, sees the new version, and downloads GitHub's zip of that tag (the `dev/` folder is left out of it).

## Credits and licenses

This project's code and artwork are released under the [MIT License](LICENSE).


- Fonts: Cinzel, Cinzel Decorative, IM Fell English and EB Garamond, under the SIL Open Font License (see `fonts/OFL-*.txt`).
- `vendor/anthropic-sdk.mjs`: the Anthropic TypeScript SDK, MIT licence (`vendor/LICENSE-anthropic-sdk.txt`).
- `vendor/pdf.min.mjs`, `vendor/pdf.worker.min.mjs`: Mozilla PDF.js, Apache 2.0 (`vendor/LICENSE-pdfjs.txt`).
- All artwork, Sphere glyphs and rules summaries in this system are original.

This is an unofficial fan project for personal play. It contains no rulebook text; you need the Mage: The Ascension 20th Anniversary Edition books to play. Mage: The Ascension and World of Darkness are trademarks of Paradox Interactive AB; this project is not affiliated with or endorsed by them.
