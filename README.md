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
- **Mage Tools** compendium (macros): Dice Roller, Character Builder, Character Generator, Effect Translator, Cast Magick, Reality Ledger, Paradox Backlash, Refresh Willpower, Tarot Reading, Tarot Draw.
- **Adventures that follow each other**: an adventure is a folder in the Journal sidebar (a story from the Journal Generator gets its own; imported ones like a published module already have one), and its Actors, Items and Scenes folders of the same name belong to it. When it's played, right-click the folder → **Close the adventure**: the AI reads its journals, the session recaps from its time, the co-GM's story bible and your notes, and drafts the outcome (resolved, open threads, ripples beyond it, and each NPC's fate with a suggestion: bring back, may appear, leave out) for you to edit and save. Then the Journal Generator's story form (and the co-GM's *create an adventure*) offers **New adventure seed** (from scratch) or **Follow adventure seed** (played adventures only): the new adventure grows out of that one's outcome, open threads and ripples, with the NPCs you choose to bring back, as the same actors (their notes get what happened to them). It goes in its own folder, marked as following the other, so chains (A → B → C) and branches build up; the players are taken to know the earlier adventures' people, items and places.
- **Write it as a book**: right-click an adventure's folder (or the book button on the Chronicle's timeline): that adventure and every one it followed back to its first seed, written as a novel, a chapter each, from their plans, what happened at the table (the session recaps, with their dialogue) and their outcomes, kept consistent by a running *story so far* and the Chronicle's cast and places. It goes in a journal, *The Book of …* (optionally with a painted picture per chapter, and readable by the players). Writing it again adds only the chapters it hasn't got; an adventure still being played gets a chapter *so far*, rewritten when new recaps arrive. One AI request per chapter.
- **The clock**: the story's date and time, on Foundry's world clock, from a start date fixed when the Storyteller first loads the world (today's date in a Modern world, 1 October 1888 in a Victorian one). The Chronicle window shows it with **+1 hour / +1 day / +1 week**, **Advance…** ("3d", "2 weeks", "1 month") and **Set date…**; a combat round moves it 3 seconds; `/time` shows it to anyone and `/time +3d` moves it (Storyteller). Adventures, session recaps, the Chronicle's timeline and chat messages are dated in the story (hover a message's time). Schemes can move **a stage every so many days** unless foiled, and consequences can land **on a date**; whenever time passes, **While time passed** lists what came due (scheme stages, consequences) for the Storyteller to apply, put off or drop, and can write Word on the street. The co-GM always knows the date. **Ages**: a character's Bio tab has **Born** (or type an age and the birth date is worked out) and **Doesn't age**; the age follows the clock, and birthdays show up when time passes. **Downtime recovery** (System Settings, off by default) adds the M20 rules to While time passed for player characters: healing on the Healing Damage chart (p. 407: times add up, the worst level first; with or without *rest and medical care*, which bashing at Wounded or worse and lethal or aggravated at Injured or worse need), a point of Willpower for each night's sleep (p. 332), Paradox under 5 fading a point a week if the mage does nothing overtly magickal (p. 550), and a Node's Quintessence (p. 321; *Node Quintessence per dot, per week*, 2 suggested, half as free Quintessence, half as Tass).
- **The Chronicle** (Storyteller tools → Chronicle, or `/chronicle`): what the adventures have done to the world, across all of them. Tabs for **the world now** (factions and how they stand), **schemes** (long plans in stages that advance or fall back), **consequences** (cause → effect → when it lands: the next adventure, later, or when a condition is met; waiting, landed or dropped), **cast and places** (each recurring NPC's fate, whereabouts, attitude and appearances), and the **timeline** as a tree of which adventure followed which. Closing an adventure adds it to the timeline and updates the cast and places from its outcome, then the AI proposes what it did to the wider world (faction changes, scheme moves, new consequences, waiting ones that landed) for you to tick and edit. Following an adventure tells the writer the consequences that are due and the schemes in motion; a new seed can be *set in this chronicle's world* (the dead stay dead) without continuing its threads. The co-GM reads a summary at level 3 and can read it all. **Word on the street** writes rumours for the players from what's due and what's changed, in a journal they can read, without secrets. The Chronicle journal itself is Storyteller-only: players' browsers never receive it.
- **Chases**: the token HUD's running figure (or `/chase`) puts people in a chase that runs in legs around a lead track, with Drive rolls capped by Maneuverability and foot rolls; the AI plans the legs from who is involved, the scene and its weather, or a built-in set does. **Prepare a chase** writes one for a scene before the game: its setting, legs (planned by the AI or the built-in set, then edited, or written by hand) and endings, but not who's in it. At the table, put the people in from their tokens as for any chase, then choose **Plan the chase** for a new one or **Run the prepared chase** to start the written one at once.
- **Cues**: voices, sound effects, music, videos and pictures the Storyteller plays or shows at any moment (Storyteller tools → Cues, or `/cues`), from a file or made by the AI ahead of the game from a description: the AI writes a voice's words, then voices them. Play a cue for everyone or preview it alone, from its sheet, the hotbar, a journal link (`@Cue[uuid]{label}`) or a scene's menu; a cue is marked out of date when what it was made from changes. Configure Scene has a **Narration** box the AI can write from the scene's name, areas and map, and every item sheet can have its description written by the AI. The **Mage Cues** compendium has one made example of each kind, Foundry's own door and ward sounds, arrival narration and big Mage moments with the words written, and sound, music, picture and video cues described for the AI to make.
- **Quick Tarot draws** (*Tarot Draw* macro): for an omen or a random answer in play. Say what it's about (optional), choose a reading and a single card or a spread; the cards turn over on everyone's screen (or only yours), the AI interprets them for the question (the card meanings without it), and with Voice the reading is read aloud. Nothing is created. The chat card can be played for the table again, and the Storyteller gets private notes on using the answer.
- **Mage Tarot**: shuffle the deck, deal a Celtic Cross, circular (week or year), linear or single-card spread, turn the cards and get a reading for character creation, NPCs, plots, unexpected developments, spirits, Paradox and Quiet, coincidental cover or rites of passage. Optional AI interpretation, posting to chat, and **Create with AI**: build a character (Actor), a story journal entry, a rote or a Wonder from the spread, with the cards as the AI's brief. Rest the cursor on a face-up card for half a second to see it enlarged, on the table, in chat or in a saved spread. The card art and meanings come with the companion compendium.
- **Character Builder**: a step-by-step wizard that enforces the M20 creation rules, with drag-and-drop from compendia.
- **Identity and focus items**: Concept, Affiliation, Sect, Archetype, Avatar Essence, Paradigm, Practice and Instrument item types. Paradigms and Practices fill in a mage's focus; Instruments are added to the list. Drag one onto a character sheet or the Character Builder to fill in that field (Archetypes ask whether they're the Nature or the Demeanor; Affiliations also set the Affinity Sphere choices and the Technocratic names). The companion compendium ships all of them.
- **Co-GM (optional)**: an AI (Grok, Claude, ChatGPT or Gemini in Foundry, or Claude Desktop) sees the table and helps the Storyteller, at the level you choose: 1 talks (narration, NPC voices, roll requests with a Roll button, rules lookups), 2 also moves NPC tokens, rolls and attacks for NPCs and runs combat turns, 3 runs NPC turns by itself; all as drafts you approve. See *Co-GM* below.
- **AI tools (optional)**: a Character Generator and an Effect Translator (its result can be cast, saved as a rote on the caster, or added with *Add to Rotes* to the Rotes folder in the Items sidebar; each suggested alternative has its own *Add to Rotes* and *Save on* buttons) using Anthropic (Claude) or xAI (Grok), with structured output, prompt caching, a validator that keeps generated characters rules-legal, and an optional local PDF library for retrieval. See *AI features* below.

## Installation

**From Foundry (recommended):** on the setup screen open **Game Systems → Install System**, paste this manifest URL into **Manifest URL** and press **Install**:

```
https://raw.githubusercontent.com/jkb619/foundryvtt-mage-20th-system/main/system.json
```

Foundry then offers updates whenever a new version is released. Your PDF library lives in the system's persistent storage folder, so updates keep it (uninstalling the system deletes it).

**What you need:** the Mage 20th core book. Supplement content appears when its PDF is in your PDF library (Storyteller tools → PDF library): the Victorian era with *M20 Victorian Age*, Sorcerer characters and their Paths, rituals, psychic powers, societies and tools with *M20 Sorcerer*, and each book's optional rules with that book. A world already set to the Victorian era, and sorcerers you already have, keep working. The companion compendium is optional: without it the system works in full except the Tarot deck's card art.

**With git:** clone this repository into your Foundry Data folder as `systems/mta20` (the folder name must match the system id):

```
cd <Foundry Data>/systems
git clone https://github.com/jkb619/foundryvtt-mage-20th-system.git mta20
```

Then create a world with **Mage: The Ascension (M20)** as its game system. The first time a world loads, the Storyteller sees a short welcome guide.

Content (NPCs, rotes, Wonders, journals, maps) is not part of this repository; the system works with any compendium built for it.

## AI features (optional)

Open **Game Settings → System Settings → Configure AI Assistant**:

- **Text & rules**: choose **Anthropic (Claude)**, **OpenAI (ChatGPT)**, **Google (Gemini)** or **xAI (Grok)**, paste your own API key and pick a model (the list loads by itself the first time; Anthropic and Grok show each model's price per million tokens). This model writes characters, creatures, items, journals, Effects and narration.
- **Light tasks model** (optional): a cheaper model for small jobs (narration, a map's width, finding places in a journal, an Effect's first look). Characters, creatures, items, journals and Effects stay on the main model; a light task that sends a picture uses the light model only if it can read pictures.
- **Pictures**: choose **xAI (Grok)**, **OpenAI (ChatGPT)** or **Google (Gemini, including Imagen)** for maps, portraits, item pictures, journal illustrations and mood pictures, with its own key and model (leave the key empty to reuse the text key when both are the same company). Midjourney has no official API, so it isn't offered.
- **Speech to text**: choose **xAI (Grok)**, **OpenAI**, **Google (Gemini)** or **ElevenLabs (Scribe)** to turn what someone says into words; it reuses that company's key from another section. **Test the microphone** records five seconds and shows what was heard. Claude doesn't take audio, so it isn't offered. Browsers allow the microphone only on https:// or localhost.
- **Speech to chat**: anyone at the table can hold **\\** (Configure Controls → Speech to chat; each person can change it) or the microphone button by the chat box and speak instead of typing. It only makes text: it never mutes or unmutes anyone, so voice chat (Foundry's or Discord) carries on, and its key isn't Foundry's own voice-chat push-to-talk key (`). The Storyteller's browser turns it into words with the speech-to-text provider above (players need no key; their clip goes to it over Foundry's connection and isn't kept). The words go into the speaker's chat box to check and send, or, with *Speech to chat: send at once* (each person's own setting), straight to chat as their character (the selected token, else their assigned character), marked as spoken. **Who "I" is:** on a player's own computer it's their character. At one shared computer, start with the name: *"Pip: I attack the alligator"* or *"Pip attacks the alligator"*; a player character's full or first name at the start makes the line theirs (and "Pip:" is taken off). A shared-computer "I…" with no name is flagged, and the co-GM asks who. **Learn who's speaking** (AI Assistant → Speech to text, off by default) learns each character's voice from the lines whose speaker is known (a name said first, or a selected token), then gives an unnamed "I…" to the matching character once it has three or more examples and is sure; when it's only close, it suggests ("Pip?") and leaves the line unnamed. Right-click a spoken line → **Spoken by…** corrects the speaker and teaches the voice. It runs a speech model in the browser (WavLM speaker verification, about 100 MB, downloaded once from Hugging Face); voiceprints stay only in that browser, and **Forget all voices** clears them. Tell your players before turning it on. The co-GM reads a spoken line as that character's words or, when it's "I…", as what the character does, so at level 3 players can simply talk to it. The Storyteller can turn it off in System Settings.
- Keys are stored only in your browser (client settings), never in the world.
- Each result shows the tokens used and the estimated cost; the settings keep a running total.
- **PDF library**: drop your own PDFs on the drop zone (or use *Choose a folder…*). They are stored in `systems/mta20/storage/mta20-library` (persistent storage, kept through Foundry updates), indexed locally with BM25, and only a few relevant passages are sent with each request: the Effect Translator first asks which Spheres apply and sends the core book's pages on those Spheres; the Character Generator sends the pages on any faction the description names; the Tarot reader searches on the dealt cards. Duplicate books, character sheets and Storyteller screens are skipped, and no single book fills every slot. Your PDFs are excluded from this repository by `.gitignore`.

If Foundry runs as administrator, Windows blocks dragging files into it; use the *Choose a folder…* button or open Foundry in a normal browser.

## Co-GM: an AI at your table

Optional. An AI can help you run the game as a **co-GM**. You stay the Storyteller; the co-GM can:

- **see** the current scene, a picture of the map, the characters, chat and rolls, combat, your journals and the rules (the Mage Reference, plus your PDF library if you set one up);
- **talk**: narrate (optionally aloud), speak as NPCs in their own voices, and ask a player for a roll (they get a **Roll** button with everything filled in).

**You choose how much it may do**, with the level buttons at the top of the Co-GM window (per world):

| Level | The AI can |
| --- | --- |
| **1. Co-GM** (default) | look at everything and talk: narration, NPC lines, roll requests |
| **2. Hands on the map** | also move and reveal NPC tokens (never player characters), roll and attack for NPCs, set the lighting and ambience, start fights, run turns and end fights |
| **3. Game master** | run the game: it answers the players, asks for rolls when the outcome is uncertain and narrates the result when the dice come back, answers private whispers privately, plays the NPCs and their turns (and rolls their damage), changes scenes, keeps a **story bible** as its memory, and in an empty world **creates a whole adventure** (the story, its NPCs with portraits, items and battle maps) before it starts |

**The story bible** is a journal only you can see (*Co-GM Story Bible*: Premise, Current situation, Threads and clues, NPCs and agendas, Secrets, Session log). At level 3, **Prepare the story bible** fills it from your journals and the scene; the AI reads it every turn, logs what happens and keeps the current situation up to date, so it remembers between sessions. You can edit it any time. **Start the session** opens play with a narration from it. In a world with no story journals and no maps yet, the Game master first **creates an adventure** (also a button: **Create an adventure**, from your idea or one it invents around the player characters): it writes the story, builds its NPCs, items and maps in the background (10 to 20 minutes, roughly $0.50 to $2; the builder window shows the progress), then prepares the story bible, moves to the first map and opens the session by itself.

Choosing level 3 turns Drafts first off (the AI acts at once); choosing level 1 or 2 turns it back on. You can tick or untick it yourself at any level. In an AI-run game the players play in chat as usual (actions, the Roll buttons, `/w gm` for private questions), or talk with **Speech to chat**, and the AI answers. Tick Drafts first to approve each step yourself.

At every level, **Drafts first** (on by default) holds each step for your approval; **Approve all** runs a whole drafted NPC turn in order. It never deletes anything but a finished fight, and only when you approve it. There are two ways to run it; pick one, or use both.

| | In Foundry | Claude Desktop (or Claude Code) |
| --- | --- | --- |
| AI | the text AI in your AI Assistant settings: Grok, Claude, ChatGPT or Gemini | Claude |
| Paid by | your API key (the cost panel tracks it) | your Claude plan |
| Install | nothing | a one-click extension |
| Works on | everything Foundry runs in | Windows and macOS (Claude Code: also Linux) |

### In Foundry (any AI provider)

1. Set up a text AI: **Game Settings → Configure Settings → System Settings → Configure AI Assistant** (see *AI features* above). The co-GM uses your main model; bigger models make better co-GMs.
2. Open the **Co-GM** window: type `/cogm` in chat, or use the **Co-GM** macro from the *Mage Tools* compendium (drag it to your hotbar).
3. Ask it anything: *"Pip wants to sneak past the alligator; what should she roll?"*, or use the quick buttons (*What's happening?*, *Suggest a twist*, *Describe the scene*, *NPCs' next move*).

- **Drafts first** (on by default): narration, NPC lines and roll requests wait in the window as drafts. **Post** (or **Post and read aloud**), **Edit** or **Discard** each one; nothing reaches the players until you post it. Untick it to let the co-GM post directly.
- **Listen to the table** (off by default; always on at level 3): the co-GM follows the players' chat and everyone's rolls and offers drafts by itself, for example narrating a failed roll; at level 2 and up it also plans each NPC's turn in a fight. Each update is an AI call, so it uses credit.
- **`/cogm your question`** in chat asks without opening the window; the answer is whispered to you, with a link to any drafts.
- The conversation is kept per world. The broom button in the window starts a new session.
- The window shows what the co-GM looked at (the scene, a sheet, a rule) and the session's AI cost.

### With Claude Desktop

**What you need**, on the computer where you open Foundry as the Storyteller:

| Your computer | Use | Also needs |
| --- | --- | --- |
| **Windows** or **macOS** | [Claude Desktop](https://claude.ai/download) and the one-click extension (steps below) | nothing else: Claude Desktop runs the extension itself |
| **Linux** (or if you prefer the terminal) | [Claude Code](https://docs.claude.com/en/docs/claude-code) | [Node.js](https://nodejs.org) 18 or newer (see *Using Claude Code* below) |

A Claude account is enough; this uses your Claude plan, not the API keys above. With **Drafts first** on, what Claude wants to say waits in the Co-GM window for you, just like the in-Foundry co-GM's drafts. Foundry itself can run on that computer or on a server: the co-GM always runs on *your* computer, next to Claude, and your browser connects the two.

#### Setup (Windows, macOS; about two minutes)

1. **Download the extension:** [mta20-cogm.mcpb](https://github.com/jkb619/foundryvtt-mage-20th-system/raw/main/mcp/mta20-cogm.mcpb). (It's also in the Foundry setup window in step 3.)
2. **Install it in Claude Desktop:** open **Settings → Extensions → Advanced settings → Install Extension…** and choose the downloaded file (or drag the file onto the Extensions page), then click **Install**. Double-clicking the file may not work: Windows doesn't always know which app opens `.mcpb` files. When it asks for the **Foundry address**, enter the address you open Foundry at in your browser, for example `http://localhost:30000` or `https://foundry.example.com`. Leave the port at 30099.
3. **Turn it on in Foundry:** log in as the Storyteller, open **Game Settings → Configure Settings → System Settings → Set up the co-GM**, and tick **Co-GM bridge**. That window shows the connection state and the address to copy for step 2.
4. **Ask Claude:** start a new chat and say *"Check the co-GM connection, then tell me what's happening at the table."* Foundry shows "Co-GM connected".

If Foundry runs on a server, your browser may ask whether the site may connect to devices on your local network the first time: allow it. That connection goes only to the co-GM on your own computer.

#### Using Claude Code (Linux, or any system)

1. Install [Node.js](https://nodejs.org) 18 or newer and [Claude Code](https://docs.claude.com/en/docs/claude-code).
2. Download [the co-GM server](https://github.com/jkb619/foundryvtt-mage-20th-system/raw/main/mcp/dist/server.mjs) (one file, nothing else to install) somewhere you'll keep it.
3. Register it, with your Foundry address and the path where you saved it:

   **Linux / macOS** (Terminal):
   ```
   claude mcp add mta20-cogm -e MTA20_FOUNDRY_URL=http://localhost:30000 -- node ~/mta20-cogm/server.mjs
   ```
   **Windows** (PowerShell):
   ```
   claude mcp add mta20-cogm -e MTA20_FOUNDRY_URL=http://localhost:30000 -- node "$env:USERPROFILE\mta20-cogm\server.mjs"
   ```
4. Do step 3 of the setup above (turn the bridge on in Foundry), then start `claude` and ask it to check the co-GM connection.

#### If Claude doesn't connect

- **"Foundry isn't connected"** from Claude: the bridge is off, or you're not logged in as the Storyteller. Tick it in the setup window.
- **Stays on "waiting for Claude"**: Claude starts the co-GM when a chat uses it. Open a new chat and ask it to check the connection. Check that the extension is enabled in Claude Desktop's Settings → Extensions.
- **Refused connection**: the Foundry address in the extension must match the address in your browser's address bar exactly (`http` or `https`, and the port).
- **Port in use**: pick another port in both places: the extension's settings and **Co-GM bridge port** in Foundry.

More detail, and the full list of what Claude can do: [mcp/README.md](mcp/README.md).

## Development

`dev/` holds the build tooling:

| File | Purpose |
|---|---|
| `dev/deploy.sh` | Copy the repo into a Foundry Data folder (`FOUNDRY_DATA=... sh dev/deploy.sh`); never deletes `storage/` |
| `dev/packsrc/` | JSON sources for the Mage Tools pack; compile with `npx @foundryvtt/foundryvtt-cli package pack -n mta20-macros --in dev/packsrc/mta20-macros --out packs` |
| `dev/cues.json`, `dev/build-cues.mjs` | The Mage Cues pack and its example files (`assets/cues`): `node dev/build-cues.mjs <Foundry>/resources/app/node_modules/classic-level` |
| `dev/gen_sys_art.py` | Regenerates the original textures, glyphs, icons and ornaments (Pillow + NumPy) |
| `dev/entry-anthropic.mjs` | esbuild entry used to bundle `@anthropic-ai/sdk` into `vendor/anthropic-sdk.mjs` |
| `mcp/` | The co-GM MCP server (`server.mjs`). `npm install`, then `npm run pack` bundles it into `dist/server.mjs` and the Claude Desktop extension `mta20-cogm.mcpb`; commit both |
| `dev/voice-model-test.mjs` | The real voice-learning model, not in the release check (downloads ~100 MB once): `node dev/voice-model-test.mjs <folder of Speaker1.wav, Speaker2.wav…>` with Foundry running; checks the same voice scores above different voices and that learning recognises each speaker |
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
