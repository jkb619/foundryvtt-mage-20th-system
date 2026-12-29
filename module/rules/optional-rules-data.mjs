/**
 * The optional rules of the Mage 20th books (summaries in this system's own words; numbers and page references are the books').
 * Generated from the optional-rules inventory. Fields: id, name, book, page, summary, kind, mechanics, touches.
 */
export const OPTIONAL_RULES = [
 {
  "id": "archmastery",
  "name": "Archmastery (Sphere Ranks 6-10)",
  "book": "M20 core",
  "page": "p. 68",
  "summary": "Lets Sphere ratings climb past 5 into Archmastery ranks. The book strongly discourages it and defers the powers themselves to Masters of the Art.",
  "kind": "casting",
  "mechanics": "Raise the Sphere cap from 5 to 10 (and implicitly the Arete cap to match). No Rank 6-10 Effects are defined in M20; content must come from another source.",
  "touches": "Sphere/Arete maximums"
 },
 {
  "id": "marauder-compounded-insanity",
  "name": "Marauder Quiet per Botch Die",
  "book": "M20 core",
  "page": "p. 241",
  "summary": "A Marauder who botches vulgar magick gains Quiet for each 1 rolled instead of a flat single level.",
  "kind": "paradox",
  "mechanics": "Default: botched vulgar roll = +1 Quiet level. Option: +1 Quiet level per die showing 1 on that botched roll. Recovery unchanged (-1 compounded level per week among sane company, never below base Quiet).",
  "touches": "Quiet gained by Marauders on botched vulgar rolls"
 },
 {
  "id": "sanity-sinks",
  "name": "Sanity Sinks (Contagious Marauder Madness)",
  "book": "M20 core",
  "page": "p. 242",
  "summary": "Actualized Marauders can drag sane people into their delusions just by being around them.",
  "kind": "storytelling",
  "mechanics": "Creeping Weirdness: Sleepers spending a few minutes near the Marauder roll Perception + Awareness diff 6; failure = starts adopting the delusion, botch = fully absorbed. Lure of Dementia: per scene, Marauder's Arete vs each sane character's Willpower, contested, diff 6; each net Marauder success converts 1 Willpower point; when all Willpower is converted the victim shares the Marauder's Quiet (mages become temporary Marauders, others cultists). Roll once per scene, or every turn under prolonged physical contact. Already-insane Night-Folk are immune.",
  "touches": "Perception/Willpower rolls near actualized Marauders"
 },
 {
  "id": "minimum-abilities",
  "name": "Minimum Abilities for Focus",
  "book": "M20 core",
  "page": "p. 276",
  "summary": "When an Ability is used as the focus for an Effect, the mage needs at least as many dots in that Ability as the highest Sphere rank in the Effect.",
  "kind": "abilities",
  "mechanics": "Require Ability rating >= highest Sphere rank of any Effect that uses that Ability (e.g. Forces 3/Prime 2 via Art needs Art 3). Recommended at minimum for Computer, Do, Hypertech, Martial Arts, Science, Technology. (How Do You DO That? p. 59 suggests making it mandatory for martial-arts focused Effects.)",
  "touches": "casting magick roll (focus validation)"
 },
 {
  "id": "professional-skills-expert-knowledges",
  "name": "Professional Skills, Expert Knowledges (and Hobby Talents)",
  "book": "M20 core",
  "page": "p. 277",
  "summary": "Adds open-ended catch-all Ability categories for fields not covered by the standard list.",
  "kind": "abilities",
  "mechanics": "Add buyable Abilities 'Professional Skill: <field>' and 'Expert Knowledge: <field>' (optionally 'Hobby Talent: <field>'), each field bought separately as its own Ability with normal Ability costs (0-5 dots). Interacts with Well-Skilled Craftsman.",
  "touches": "character creation / Ability list"
 },
 {
  "id": "well-skilled-craftsman",
  "name": "The Well-Skilled Craftsman",
  "book": "M20 core",
  "page": "p. 279",
  "summary": "Broad Abilities can hold several specialties, so one Ability covers multiple related skill sets.",
  "kind": "abilities",
  "mechanics": "Pick one specialty even at 1 dot in the Ability. Once the Ability reaches 4 dots, additional specialties cost 4 XP each. Applies to Art, Athletics, Crafts, Firearms, Martial Arts, Melee, Academics, Esoterica, Lore, Politics, Science, plus Hobby/Professional/Expert Abilities. (Victorian Age p. 119 advises against it for that era.)",
  "touches": "XP costs (specialties)"
 },
 {
  "id": "body-control",
  "name": "Body Control Feats",
  "book": "M20 core",
  "page": "p. 285",
  "summary": "Practitioners with an Esoterica (Yoga/Body Control) specialty can achieve non-magickal feats of bodily discipline.",
  "kind": "abilities",
  "mechanics": "Requires Esoterica specialty Yoga or Body Control. Focus 2+ turns then roll Intelligence + Esoterica diff 7 (calm) or Wits + Esoterica diff 8 (stress). One feat at a time; each feat has a minimum Esoterica rating and success count (1-4 successes, 1-4 dots): Ignore Distraction, Moderated Sleep, Hold Breath (2 min per Stamina dot +1 min per success), Tolerate Temperature (no heat/cold penalties, -1 die fire/heat/frost damage), Transcend Pain (-1 to wound penalties for the scene), Slow Bleeding/Breathing (stabilize), Digestive Control (delay poison 1 hr/success), Death Trance (suspended animation 1 day/success).",
  "touches": "Esoterica rolls"
 },
 {
  "id": "differential-backgrounds",
  "name": "Differential Backgrounds",
  "book": "M20 core",
  "page": "p. 302",
  "summary": "A character may own several separate instances of the same Background, each tied to a distinct resource.",
  "kind": "backgrounds",
  "mechanics": "Allow multiple entries of the same Background (e.g. two Contacts networks, two Resources accounts), each bought at full price with no discount. Not allowed for Avatar, Arcane, Destiny, Dream, Requisitions.",
  "touches": "character creation / Backgrounds"
 },
 {
  "id": "resonance-trait",
  "name": "Resonance as a Trait",
  "book": "M20 core",
  "page": "pp. 333, 555, 560-561 (full system: Book of Secrets pp. 128-138)",
  "summary": "Tracks a mage's metaphysical signature as rated Traits with a one-word descriptor and flavor, granting a once-per-story bonus and coloring backlashes and Quiet.",
  "kind": "other",
  "mechanics": "Each Resonance Trait: signature word, flavor (Devotional/Elemental/Stabilizing/Temperamental), 0-5 dots. Start with 1 free dot; more at creation cost new rating x3 freebies; cannot be bought with XP (Storyteller awards/removes). Once per story, highest Resonance gives ONE bonus: Arete pool +1 (1-3 dots) or +2 (4-5 dots), OR +dots dice to a fitting Background or non-magickal Ability roll. Identify a signature: Int + Awareness diff 10 - dots (familiar: -2 per dot). Cloak: Willpower roll diff dots+3, each success hides 1 dot for ~1 hour per success. Reaching 5 dots (Resonance or Synergy) may trigger Arete roll diff 8 or fall into Quiet (M20 p. 555).",
  "touches": "character creation; Arete pool; Background/Ability pools; Quiet"
 },
 {
  "id": "raising-backgrounds-xp",
  "name": "Raising and Buying Backgrounds with XP",
  "book": "M20 core",
  "page": "p. 336",
  "summary": "Allows some Backgrounds to be bought or raised with experience points instead of only through story events.",
  "kind": "experience",
  "mechanics": "XP cost uses the Background line of the XP chart (current rating x3). Allowed: Allies, Backup, Chantry, Contacts, Enhancements, Influence, Library, Sanctum, Spies; Enhancements and Sanctum cost double. Story-only (not purchasable): Arcane, Avatar, Destiny, Dream, Familiar, Mentor, Node, Patron, Resources, Requisitions, Secret Weapons, Totem, Wonder.",
  "touches": "XP costs (Backgrounds)"
 },
 {
  "id": "thresholds",
  "name": "Thresholds",
  "book": "M20 core",
  "page": "p. 387 (also p. 536 for difficulties above 10)",
  "summary": "Very hard tasks demand extra successes beyond the first; difficulties that would exceed 10 convert into required extra successes.",
  "kind": "dice",
  "mechanics": "Storyteller sets a threshold N: the roll needs N+1 successes to succeed. For magick, each point of difficulty over 9 caps the difficulty at 9 and adds +1 to the threshold (difficulty 11 -> diff 9 with 3 successes needed).",
  "touches": "any trait roll; casting magick roll"
 },
 {
  "id": "complementary-rolls",
  "name": "Complementary Rolls",
  "book": "M20 core",
  "page": "p. 389",
  "summary": "A successful roll on a related task can make a following roll easier.",
  "kind": "dice",
  "mechanics": "Roll the supporting task first. Difficulty reduction on the main roll = successes - 1 (2 successes = -1, 3 = -2), maximum -3.",
  "touches": "any trait roll (assisted by a prior roll)"
 },
 {
  "id": "things-man-was-not-meant-to-know",
  "name": "Things Man Was Not Meant to Know",
  "book": "M20 core",
  "page": "p. 407",
  "summary": "Confronting cosmic horrors can force a Willpower roll, with lasting mental fallout on failure.",
  "kind": "storytelling",
  "mechanics": "Willpower roll: mages diff 6-7 (mortals 8-9); for catastrophic mysteries diff 8-9 with mage needing 1 success and mortals 3+. Failure: faint, freeze or flee, then temporary nightmares. Botch: may become a Psychological Flaw, a Seeking, or Quiet.",
  "touches": "Willpower roll (horror/sanity)"
 },
 {
  "id": "patch-em-up",
  "name": "Patch 'Em Up",
  "book": "M20 core",
  "page": "p. 409",
  "summary": "A skilled medic can temporarily remove lethal damage in the field so the wounded can keep fighting, at a heavy long-term cost.",
  "kind": "health",
  "mechanics": "Requires Medicine 3+ and medical gear. Wits + Medicine diff 8: each success removes 1 lethal level temporarily. Patched character: -1 to all rolls except Arete and soak; max patches per story = Stamina; not possible with Stamina 1-2 or at Crippled/Incapacitated. Botch worsens the patient one level. Afterward recovery takes 2 months, doubling per extra patch in the same story. Optional Stamina roll diff 8 per patch or gain a lasting Flaw.",
  "touches": "healing (field medicine)"
 },
 {
  "id": "cinematic-damage",
  "name": "Cinematic Damage",
  "book": "M20 core",
  "page": "p. 412",
  "summary": "Ordinary humans may soak lethal damage, action-movie style.",
  "kind": "damage",
  "mechanics": "All human characters (PCs and NPCs alike) may roll Stamina to soak lethal damage at difficulty 8. Storyteller may restrict to Stamina 3+. Still no soaking of aggravated damage without magick/special armor.",
  "touches": "soak roll (lethal)"
 },
 {
  "id": "general-action-rolls",
  "name": "General Action Rolls",
  "book": "M20 core",
  "page": "p. 414",
  "summary": "Resolve a whole fight against minor opponents with a single opposed roll instead of turn-by-turn combat.",
  "kind": "combat",
  "mechanics": "Player rolls Dexterity + combat/physical Ability vs Storyteller's pool for the opposition, resisted. Difficulty: 7 easy, 8 challenging, 9 hard, 10 near impossible. Winner takes the whole scene. A losing PC is captured/knocked out, taking some bashing (or 1-2 lethal) but is not killed.",
  "touches": "combat vs. mooks (whole fight resolved in one roll)"
 },
 {
  "id": "weapon-length",
  "name": "Weapon Length",
  "book": "M20 core",
  "page": "p. 420",
  "summary": "The fighter with the shorter weapon is at a disadvantage in melee.",
  "kind": "combat",
  "mechanics": "In hand-to-hand combat, the combatant with the shorter weapon loses 1 die from the attack pool.",
  "touches": "attack roll (melee)"
 },
 {
  "id": "drunken-style",
  "name": "Drunken Style / Broken Rhythm School",
  "book": "M20 core",
  "page": "p. 424",
  "summary": "An unpredictable martial style that is hard to read and defend against when the fighter has the initiative.",
  "kind": "combat",
  "mechanics": "Requires Martial Arts or Do 3+ and specialty Drunken Style or Broken Rhythm School. In turns where the fighter wins initiative: his attacks take +2 difficulty (as printed) and any block/dodge/disarm/counter against them takes +3 difficulty. No effect in turns he loses initiative. Defenders using Time-Sphere perception ignore the penalty; Mind reading does not help.",
  "touches": "attack roll; defender's block/dodge/parry"
 },
 {
  "id": "peaceful-way",
  "name": "Do: The Peaceful Way",
  "book": "M20 core",
  "page": "p. 428",
  "summary": "Akashic Do practitioners can channel the Way into peaceful, non-combat tasks for bonus successes.",
  "kind": "abilities",
  "mechanics": "Spend 1 Willpower, roll Do diff 8; each success adds 1 success to a subsequent mundane roll using an Associated Ability of one of the eight limbs. Not usable for Do combat maneuvers or the Shastamarga (weapons) limb Abilities.",
  "touches": "mundane Attribute + Ability rolls (Do practitioners)"
 },
 {
  "id": "dodging-the-blast",
  "name": "Dodging the Blast",
  "book": "M20 core",
  "page": "p. 438",
  "summary": "Mages can bend probability or physics to escape the worst of an explosion.",
  "kind": "combat",
  "mechanics": "Requires 2+ dots in Entropy, Forces, Life, Matter or Time. Reflexive Dexterity (or Wits) + Arete roll; difficulty 6 small blast (grenade, Molotov), 8 large (gas tank, IED), 9 with threshold 3 huge (artillery, truck bomb). Success = half damage; 5+ successes = no real damage. City-block-scale blasts cannot be dodged.",
  "touches": "explosion damage (reflexive magickal dodge)"
 },
 {
  "id": "bustin-stuff",
  "name": "Bustin' Stuff (Durability and Structure)",
  "book": "M20 core",
  "page": "pp. 439-440, 457",
  "summary": "Objects get Durability (soak) and Structure (health) so breaking things can be resolved mechanically.",
  "kind": "damage",
  "mechanics": "Durability absorbs that many damage levels (bashing and lethal alike; some aggravated sources halve it). Structure = levels before the object stops working; more than 2x Structure = destroyed; Structure never heals (needs repair or Matter). Damaging Entropy/Matter/Prime Effects reduce Durability by 2 (Life too vs organic, at ST option). Transmuting an object needs 1 success per Durability point (extended roll if short). Ramming: 1 bashing die per 10 ft of velocity, +1 automatic level if the object's Durability exceeds the victim's Stamina.",
  "touches": "damage vs. objects; Matter/Entropy/Prime transmutation"
 },
 {
  "id": "minimum-driving-skill",
  "name": "Minimum Driving Skill",
  "book": "M20 core",
  "page": "p. 459",
  "summary": "Some vehicles cannot be controlled competently without minimum training.",
  "kind": "abilities",
  "mechanics": "Car: Drive 1+. Trucks: Drive 3+. Bicycle: Athletics 1+. Unicycle: Dexterity 3+. Motorcycle: Drive 3+ (or Motorcycle specialty). Below minimum the character can only move slowly in calm conditions.",
  "touches": "Drive rolls (vehicle eligibility)"
 },
 {
  "id": "technocratic-spheres",
  "name": "Technocratic Alternative Spheres (Data, Primal Utility, Dimensional Science)",
  "book": "M20 core",
  "page": "pp. 467, 512, 524-527",
  "summary": "Technocrats may learn Data, Primal Utility or Dimensional Science in place of Correspondence, Prime or Spirit, each with its own reach and limits.",
  "kind": "casting",
  "mechanics": "Data replaces Correspondence (needs collected data and gear; cannot affect targets off the grid; -1 difficulty for all Digital Web magick). Primal Utility replaces Prime (energy from economic activity only). Dimensional Science replaces Spirit. A character cannot hold both a Technocratic Sphere and its mystic counterpart; converting drops that Sphere by 1 until Arete is raised. Generally Technocrats only (Data also open to technomancers such as Virtual Adepts).",
  "touches": "Sphere list; casting magick roll"
 },
 {
  "id": "avatar-storm",
  "name": "The Avatar Storm",
  "book": "M20 core",
  "page": "pp. 479-480",
  "summary": "The Revised-era storm of shredded Avatars damages mages who cross into the Umbra.",
  "kind": "spirits-umbra",
  "mechanics": "Crossing or reaching into the Umbra: roll permanent Paradox + Arete diff 6, each success = 1 aggravated level (lethal/bashing if the Storm is fading). Spells set through the Gauntlet lose successes the same way; Wonders roll their Arete and are destroyed past 2x Arete damage. Immune: spirits, shapeshifters, unAwakened sorcerers, Mind 4-5 astral travel, Paths of the Wyck, Stormwarden Merit. Shield of the Soul (Prime 3/Spirit 2 with Familiar/Totem) = roll Paradox only. Botched crossing traps the mage, losing 1 Avatar dot per turn. >4 levels of Storm damage: Willpower roll diff 3 + damage or Quiet. Roving Storms optional.",
  "touches": "stepping sideways / crossing the Gauntlet"
 },
 {
  "id": "verbena-old-roads",
  "name": "Verbenae and the Old Roads",
  "book": "M20 core",
  "page": "pp. 481-482",
  "summary": "Trusted Verbena can magickally locate entrances to the Paths of the Wyck.",
  "kind": "spirits-umbra",
  "mechanics": "Verbena only (trained and trusted). Correspondence 1 Effect, Arete roll vs local Gauntlet rating instead of normal difficulty; 3+ successes finds a significant Path, if one exists near a Node.",
  "touches": "Correspondence 1 Arete roll"
 },
 {
  "id": "acclimation",
  "name": "Otherworld Acclimation",
  "book": "M20 core",
  "page": "p. 482",
  "summary": "After long trips to the Otherworlds, travelers suffer temporary penalties back on Earth.",
  "kind": "spirits-umbra",
  "mechanics": "Unless the character has Umbral Affinity: up to 1 week away = none; 2-3 weeks = +1 physical difficulties 1-2 days; 4-5 weeks = +1 physical and +1 Forces/Life/Matter 1-2 days; 6-7 weeks = +2 physical 2 days then +1 a week, +1 Pattern magick 3 days; 8-9 weeks = +2 physical 4 days then +1 a week, +1 Pattern magick a week; 10+ weeks = +3 physical 4 days, +2 a week, +1 a week; +2 Pattern magick 3 days then +1 a week.",
  "touches": "physical rolls and Pattern magick after returning from the Umbra"
 },
 {
  "id": "spirit-rage-aggravated",
  "name": "Aggravated Spirit Rage Damage",
  "book": "M20 core",
  "page": "pp. 489-490",
  "summary": "Uses the deadlier Werewolf 20 convention where spirit Rage attacks inflict aggravated damage.",
  "kind": "spirits-umbra",
  "mechanics": "Spirit Rage damage becomes aggravated (Avatar Background may soak it if the ST allows). Blast Charm variant: spend 1 Essence and roll Rage as aggravated damage instead of paying 1/2/3 Essence per bashing/lethal/aggravated die.",
  "touches": "spirit attack damage (Rage, Blast charm)"
 },
 {
  "id": "umbrood-magick",
  "name": "Umbrood Magick",
  "book": "M20 core",
  "page": "p. 490",
  "summary": "A few mighty spirits get Arete and Spheres and work true magick.",
  "kind": "spirits-umbra",
  "mechanics": "Selected Umbrood NPCs have Arete and Sphere ratings. They use no focus and gain no Paradox; a botched vulgar Effect on Earth banishes them across the Gauntlet for at least 1 day per Arete dot.",
  "touches": "spirit NPC powers"
 },
 {
  "id": "dividing-successes",
  "name": "Dividing Successes (and Time-Release Damage)",
  "book": "M20 core",
  "page": "pp. 504, 538",
  "summary": "Successes above an Effect's base can be split among extra targets, damage and duration, including damage that repeats over time.",
  "kind": "casting",
  "mechanics": "Per success beyond Base Successes: +1 target, OR +2 damage levels (no default damage when dividing), OR +1 Duration step (1 = scene, 2 = day, 3 = story, 4 = six months, 5 = ST option, 6+ = permanent at ST option; base is one turn). Time-release damage intervals: scene 1, day 2, story 3, six months 4 successes each. If dividing in advance, add the purchased successes to the Base requirement. ST may cap damage at 20 levels.",
  "touches": "casting magick roll (success allocation)"
 },
 {
  "id": "magick-automatic-successes",
  "name": "Automatic Successes for Simple Magick",
  "book": "M20 core",
  "page": "p. 539",
  "summary": "Practiced, low-key coincidental tricks need no roll for skilled mages.",
  "kind": "casting",
  "mechanics": "If Arete >= the Effect's Sphere rank + 3, minor coincidental Effects that do not matter to the plot succeed without rolling. Not for vulgar magick (except in one's own Sanctum/Chantry/Realm where that practice is accepted) and never for combat rolls.",
  "touches": "casting magick roll (skip roll)"
 },
 {
  "id": "domino-effect",
  "name": "The Domino Effect",
  "book": "M20 core",
  "page": "p. 539",
  "summary": "Piling up noticeable coincidences in one scene makes further coincidences harder.",
  "kind": "casting",
  "mechanics": "Within one scene, noticeable coincidences raise the difficulty of later coincidences: +1 after 2, +2 after 5, +3 after 7, and so on. Personal, unnoticed Effects do not count.",
  "touches": "coincidental magick difficulty"
 },
 {
  "id": "rite-ceremony-great-work",
  "name": "Rite, Ceremony, and Great Work",
  "book": "M20 core",
  "page": "p. 541",
  "summary": "Sorts rituals into three tiers by required successes, each with its own time per roll.",
  "kind": "casting",
  "mechanics": "Rite: 1-5 successes, 1-2 rolls, under 5 minutes. Ceremony: 5-10 successes, each roll about 1 hour, up to 5 hours. Great Work: 10+ successes, each roll about 5 hours, open-ended. A Great Work can pause by spending 1 Willpower; resuming needs Wits + Esoterica (or Technology) at the ritual's base difficulty +1 per break taken.",
  "touches": "ritual (extended) casting"
 },
 {
  "id": "countermagick-protective",
  "name": "Protective / Offensive Countermagick",
  "book": "M20 core",
  "page": "p. 545",
  "summary": "Mages can counter an Effect aimed at someone else, or try to reflect it back at the caster.",
  "kind": "casting",
  "mechanics": "Full action; needs 1 dot in a Sphere of the incoming Effect plus Prime 1 and 1 Quintessence. Dispel at countermagick difficulty +1; reflect at +2, where each success above the caster's successes hits the caster as a success of that Effect.",
  "touches": "countermagick roll"
 },
 {
  "id": "countermagick-anti-magick",
  "name": "Anti-Magick",
  "book": "M20 core",
  "page": "p. 545",
  "summary": "Uses Prime (or Primal Utility) to harden local reality against other casters.",
  "kind": "casting",
  "mechanics": "Full-turn action: roll Prime rating as a pool, difficulty 8. Each success adds +1 difficulty to a target caster's Effect and costs the user 1 Quintessence.",
  "touches": "opposing caster's difficulty"
 },
 {
  "id": "countermagick-unweaving",
  "name": "Unweaving",
  "book": "M20 core",
  "page": "pp. 545-546",
  "summary": "A ritual to dismantle another mage's lasting Effect such as a ward, curse or gateway.",
  "kind": "casting",
  "mechanics": "Needs Prime 1 plus 1 dot in each Sphere of the original Effect. Roll at countermagick difficulty +1 and must beat the original caster's successes; established constructs need 10+ (20+ for major works). Must spend Quintessence at least equal to any Quintessence in the original Effect. Some Effects (Gilgul, instant damage, sensory, Realm-crafting) cannot be unwoven.",
  "touches": "dispelling lasting Effects"
 },
 {
  "id": "night-folk-countermagick-limits",
  "name": "Optional Limits on Night-Folk Countermagick",
  "book": "M20 core",
  "page": "p. 546",
  "summary": "Night-Folk and mortals cannot counter magick unless they have some magical knowledge.",
  "kind": "casting",
  "mechanics": "Non-mages may counter only if they have a mystic ability (e.g. vampire Thaumaturgy, hedge magic, or 1+ dot in Occult/Rituals for innately magical beings). Changelings may be barred from countering technomagick, or counter it at difficulty 9-10.",
  "touches": "countermagick by non-mages"
 },
 {
  "id": "paradox-cold-turkey",
  "name": "Shedding Paradox by Abstaining",
  "book": "M20 core",
  "page": "p. 549",
  "summary": "A mage who stops working magick entirely can slowly bleed off a Paradox pool.",
  "kind": "paradox",
  "mechanics": "Allowed only while the pool is 10 or less and the mage does no reality-altering magick: lose 1 Paradox per month for the first 5 points, then 1 per week.",
  "touches": "Paradox pool decay"
 },
 {
  "id": "paradox-revised",
  "name": "Paradox in Mage Revised (Reckoning)",
  "book": "M20 core",
  "page": "pp. 545, 550",
  "summary": "Uses the harsher Revised-era Paradox, where every vulgar Effect earns Paradox scaled by Sphere rank and larger pools discharge at once.",
  "kind": "paradox",
  "mechanics": "Successful vulgar without witnesses: Paradox = highest Sphere rank. Successful vulgar with witnesses: highest Sphere rank + 1. Constant bleeding: pools of 5+ backlash immediately (roll a backlash every vulgar use or botch). Reckoning metaplot also sets countermagick difficulty to 8 instead of 7.",
  "touches": "Paradox gained; backlash timing; countermagick difficulty"
 },
 {
  "id": "quiet-shaking-difficulty",
  "name": "Quiet-Scaled Difficulty to Shake Off Quiet",
  "book": "M20 core",
  "page": "p. 556",
  "summary": "Makes deeper Quiet harder to throw off.",
  "kind": "paradox",
  "mechanics": "Difficulty of the roll to shake off Quiet for a scene becomes Quiet level + 5 instead of the default 7 (still needs 3 successes in one roll).",
  "touches": "Willpower roll to resist Quiet in a scene"
 },
 {
  "id": "significant-instruments",
  "name": "Significant Instruments",
  "book": "M20 core",
  "page": "p. 588",
  "summary": "A deeply meaningful or unique focus tool can make magick easier or more coincidental.",
  "kind": "casting",
  "mechanics": "A culturally significant instrument either gives -1 Arete difficulty OR makes an otherwise vulgar Effect coincidental (not both). A personal or significant tool tied to one Sphere: -1 to that Sphere's Effects; if also unique, -2. Losing a unique instrument = working without focus; if destroyed, the bonus is gone until Arete rises.",
  "touches": "casting magick roll difficulty; coincidence"
 },
 {
  "id": "management-human-resources",
  "name": "Management and Human Resources (instrument)",
  "book": "M20 core",
  "page": "p. 595",
  "summary": "Socially powerful mages can use their underlings as the instrument through which their magick works.",
  "kind": "casting",
  "mechanics": "Requires 3+ dots in at least two of Allies, Backup, Contacts, Cult, Fame, Influence, Rank, Resources, Retainers, Spies, plus a fitting concept. Effects are carried out by mortals doing humanly possible things, so they are coincidental but slow.",
  "touches": "focus instrument / coincidence"
 },
 {
  "id": "social-conditioning",
  "name": "Social Conditioning and Reprogramming",
  "book": "M20 core",
  "page": "pp. 605-607",
  "summary": "Rules for organized brainwashing; when used on player characters it needs the player's agreement.",
  "kind": "other",
  "mechanics": "Initial Processing: Mind 3/Prime 2, Arete vs target Willpower + 3, each success removes 1 temporary Willpower; failures retry at +1, botch ends it. At 0 Willpower = 1st level of Conditioning. Further levels: extended resisted Arete vs permanent Willpower, diff 6, 1 net success per level (1 roll per day for Technocrats, 2 days Nephandi, a week others). Supporting social or brutal rolls lower difficulty. Sleeper cults: Charisma + Ability vs Willpower + 5.",
  "touches": "Mind magick vs Willpower (PCs)"
 },
 {
  "id": "reality-zones",
  "name": "Reality Zones",
  "book": "M20 core",
  "page": "pp. 611-617",
  "summary": "Regions favor particular paradigms and practices, so magick that fits the place works better than magick that fights it.",
  "kind": "casting",
  "mechanics": "Effects fitting the zone count as coincidental and may get -1 difficulty; effects clashing with it count as vulgar and may get +1 difficulty. Alternatively ignore zones and assume Technocratic Reality everywhere.",
  "touches": "coincidental/vulgar determination; casting difficulty"
 },
 {
  "id": "shifting-the-zone",
  "name": "Shifting the Zone",
  "book": "M20 core",
  "page": "pp. 615-616",
  "summary": "Players can change a region's reality zone by shifting what the local Masses believe.",
  "kind": "storytelling",
  "mechanics": "Dramatic story actions can change the three flexible zones; Earthly Foundations is almost immovable without vulgar magick. No dice system; the Storyteller tracks the zone change.",
  "touches": "none (narrative / setting state)"
 },
 {
  "id": "merits-and-flaws",
  "name": "Merits and Flaws",
  "book": "M20 core",
  "page": "pp. 642-651 (expanded list: Book of Secrets ch. 1)",
  "summary": "Turns on the Merits and Flaws system.",
  "kind": "character-creation",
  "mechanics": "Merits cost freebie points; Flaws give freebie points up to 7 points of Flaws. Normally bought only at creation; later via ST award, and Flaws can be bought off with XP.",
  "touches": "character creation (freebie points)"
 },
 {
  "id": "flaw-count-limit",
  "name": "One-or-Two Flaws Limit",
  "book": "M20 core",
  "page": "p. 642",
  "summary": "Replaces the 7-point Flaw cap with a cap on the number of Flaws.",
  "kind": "character-creation",
  "mechanics": "Instead of max 7 Flaw points, a character may take any 1 or 2 Flaws regardless of point value, and no more.",
  "touches": "character creation (Flaw limit)"
 },
 {
  "id": "powers-of-true-faith",
  "name": "Powers of True Faith",
  "book": "M20 core",
  "page": "p. 645",
  "summary": "Characters with True Faith can perform minor miracles beyond basic resistance.",
  "kind": "other",
  "mechanics": "Conviction: spend Faith like Willpower. Healing: Faith roll diff 6, 1 success heals 1 bashing/lethal level, 2 successes heal 1 aggravated (malignant Faith harms at the same rate). Intercession (stabilize the dying, etc.). Penance: Faith vs Willpower, diff = offender's Willpower. Shielding: Faith successes add to soak for one turn, even vs aggravated. Transmutation: minor miracles without Matter/Forces. Miracles cause no Paradox; the ST decides outcomes.",
  "touches": "True Faith rolls"
 },
 {
  "id": "wonder-higher-arete",
  "name": "Wonders with Higher Arete",
  "book": "M20 core",
  "page": "p. 653 (repeated Book of Secrets p. 151)",
  "summary": "A Wonder can have an Arete one higher than its dot rating for an extra point.",
  "kind": "backgrounds",
  "mechanics": "Pay +1 Background point (freebie/XP) for Wonder Arete = rating + 1. Quintessence capacity = 5 x Arete (e.g. 4-dot Arete 5 Talisman holds 25 and costs 9 points).",
  "touches": "Wonder Background cost"
 },
 {
  "id": "advantages",
  "name": "Advantages (Claws, Wings, Natural Armor...)",
  "book": "M20 core",
  "page": "p. 658 (expanded: Gods & Monsters)",
  "summary": "Lets characters (mostly via Enhancements) buy inhuman physical features.",
  "kind": "character-creation",
  "mechanics": "Armor: 1 soak die per point vs bashing/lethal; 1 agg soak die per 2 points. Claws/Fangs/Horns 3/5/7 pts (1/2/3 attacks): claws Str+2, fangs Str+1, horns Str+2, lethal (double cost = aggravated). Climbing pads 2: -2 climbing difficulty (min 2). Nightsight 3: see in near darkness; Per + Alertness diff 8 in total darkness. Rapid Healing: +1 healing chart category per 2 points. Wings 3/5: fly 13/20 yards per turn.",
  "touches": "character creation; soak; attacks; healing; movement"
 },
 {
  "id": "wild-talent",
  "name": "Wild Talent",
  "book": "M20 core",
  "page": "pp. 527-528",
  "summary": "Occasional uncontrolled bursts of magick far beyond a mage's normal capacity, run by the Storyteller.",
  "kind": "casting",
  "mechanics": "For a scene or two: +1 to +3 Arete dice, access to Spheres the mage lacks or ranks up to 3-5, entirely as the ST decides. Wild-talent Marauders add Avatar rating to Arete. Recommended for NPC Marauders only.",
  "touches": "casting magick roll (ST-controlled surge)"
 },
 {
  "id": "death-strike",
  "name": "The Death-Strike",
  "book": "M20 core",
  "page": "p. 528",
  "summary": "A dying mage can unleash one last Effect stronger than normal, then dies.",
  "kind": "casting",
  "mechanics": "One final Effect with +1 or +2 Arete dice and Sphere ranks 1-2 higher than normal; the mage dies afterward. Can be offensive or protective.",
  "touches": "casting magick roll (final act)"
 },
 {
  "id": "bos-expanded-abilities",
  "name": "Expanded Secondary Abilities",
  "book": "Book of Secrets",
  "page": "pp. 18-34",
  "summary": "Adds a large catalog of extra Talents, Skills and Knowledges (Cooking etc.), all flagged optional.",
  "kind": "abilities",
  "mechanics": "Adds new purchasable Abilities at standard costs; many can alternatively be modelled as Hobby Talents/Professional Skills/Expert Knowledges.",
  "touches": "character creation / Ability list"
 },
 {
  "id": "higher-flaw-limit",
  "name": "Higher Limits on Flaws",
  "book": "Book of Secrets",
  "page": "p. 35",
  "summary": "Exceptionally cursed characters may go past the 7-point Flaw cap.",
  "kind": "character-creation",
  "mechanics": "Raise the Flaw cap above 7 points, recommended hard maximum 13 points, at ST discretion.",
  "touches": "character creation (Flaw limit)"
 },
 {
  "id": "ghouled-mage-corruption",
  "name": "Ghouled Mage Corruption",
  "book": "Book of Secrets",
  "page": "p. 76",
  "summary": "A mage kept as a vampire's ghoul slowly loses her Awakening.",
  "kind": "other",
  "mechanics": "After being ghouled for (Avatar + Arete) years, lose 1 Avatar dot per year; then 1 Arete per year once Avatar is gone; at 0 Arete the Awakening is lost forever.",
  "touches": "Avatar and Arete loss over time"
 },
 {
  "id": "knockout-rules",
  "name": "Knocking People Unconscious",
  "book": "Book of Secrets",
  "page": "p. 102",
  "summary": "Bashing attacks can be used to knock someone out instead of killing them.",
  "kind": "combat",
  "mechanics": "Bashing damage reaching Incapacitated can render the target unconscious (attacker's choice) until healed back to Crippled; then Stunned until Wounded. A Knockout Blow stunt drops the target 1 turn per success, then stunned 1 more turn per success.",
  "touches": "bashing damage outcome"
 },
 {
  "id": "stunts",
  "name": "Cinematic Stunts",
  "book": "Book of Secrets",
  "page": "pp. 102-105, 110-111",
  "summary": "Adds flashy action-movie maneuvers with their own rolls and optional magickal boosts.",
  "kind": "combat",
  "mechanics": "Stunt list with Roll/Difficulty/Damage/Actions (e.g. All for One: Dex + Awareness diff 8, group shares one initiative for 1 turn per success; Alone in a Crowd: Manipulation + Intimidation diff 8; Hero Landing: Charisma + Athletics/Acrobatics diff 8, needs 3 dots, falls of 30 ft or less; Jackie Chan: Dex + Expression diff 8, 1 bashing level per success to everyone within 10 ft and stuns them; Knockout Blow; Pulling the Wool, etc.). Magick enhancement needs a successful Arete roll the turn before (or Time 3), usually -1 difficulty per success to max -3.",
  "touches": "special combat maneuvers"
 },
 {
  "id": "hollywood-reality",
  "name": "Hollywood Reality",
  "book": "Book of Secrets",
  "page": "p. 103",
  "summary": "Action-movie tropes count as believable, so some otherwise vulgar feats become coincidental.",
  "kind": "casting",
  "mechanics": "ST may rule feats that match mass-media movie tropes (car chases, one-punch knockouts, surviving big falls) as coincidental. Obviously supernatural feats stay vulgar; does not apply where mass media holds no sway.",
  "touches": "coincidental/vulgar determination"
 },
 {
  "id": "weapon-maneuvers",
  "name": "Advanced Weapon Maneuvers",
  "book": "Book of Secrets",
  "page": "pp. 106-110",
  "summary": "A menu of extra melee weapon techniques (Bash, Bind, Curtain of Blood, Stillness Strike, Thrust, etc.) plus a Mexican Standoff procedure.",
  "kind": "combat",
  "mechanics": "Each maneuver has Roll, Difficulty, Damage, Actions (e.g. Bash: weapon damage -1 die as bashing; Thrust: Dex + Ability, difficulty weapon +1, damage weapon +2, 3+ successes = 1 extra lethal per turn until treated). Requires Melee 3+, a Martial Arts weapon specialty, or Fencing/Kenjutsu. ST may allow all, some or none.",
  "touches": "melee attack options"
 },
 {
  "id": "certamen-optional-tactics",
  "name": "Certamen: Optional Tactics",
  "book": "Book of Secrets",
  "page": "pp. 112-115",
  "summary": "Extra options for Hermetic certamen duels.",
  "kind": "combat",
  "mechanics": "Intimidation (opponent shows 3+ more spheres: Willpower diff 4 + 1 per extra sphere or lose first initiative); Blocking (Wits + Aegis vs attacker's Gladius + 3); Botch drops Gladius/Aegis; Disarm (attack diff 9, each success disrupts 1 turn, 4+ destroys); Rearm (1 turn from reserve, 2 to conjure); Locus Dodge (Wits + Arete diff 6); Switching Spheres (1 turn; under stress Willpower diff 7); Surprise Intimidation; Refueling (Prime 2, diff 6, 1 Quintessence per success); Psychological Warfare (Social + Ability, -1 per success to the defender's next roll); Reshaping (Wits + Arete diff 5 winning / 7 losing); Tapping a Reserve; To the Pain (3 will points per permanent Willpower, Stamina rolls when hit); Attacking the Opponent.",
  "touches": "certamen duel rolls"
 },
 {
  "id": "certamen-special-sphere-effects",
  "name": "Certamen: Special Sphere Effects",
  "book": "Book of Secrets",
  "page": "p. 113",
  "summary": "Each Sphere grants its own edge when used as a certamen weapon, shield or reserve.",
  "kind": "combat",
  "mechanics": "Correspondence (reserve): +1 die per dot to attack or defense. Entropy (Gladius): +1 automatic success, burns 1 Quintessence per drain. Forces (Gladius): +1 die per 10 rolled (exploding). Life (Aegis): +1 soak die per dot. Matter: +1 die per dot to attack or defense. Mind: +1 difficulty per dot to rolls against it (may exceed +3). Prime (reserve): -1 difficulty per dot split between attack/defense. Spirit (Gladius): +1 drain per 10. Time (reserve): per dot above 1, spend 1 Quintessence for an extra action. Attacking a Correspondence/Prime/Time reserve sphere: +1 difficulty per dot.",
  "touches": "certamen duel rolls"
 },
 {
  "id": "child-mages",
  "name": "Child-Mages",
  "book": "Book of Secrets",
  "page": "pp. 115-116",
  "summary": "Creation rules for Awakened children and pre-teens.",
  "kind": "character-creation",
  "mechanics": "Pre-adolescents: 10 freebie points instead of 15; max 6 dots in Physical Attributes, Strength max 2; base Arete 2 (cap 3); usual 6 Sphere dots; must take Short and Child Flaws; usually Allies, Destiny, Mentor, Avatar 3+ (paid normally); 'innocents' may buy 1-3 True Faith.",
  "touches": "character creation"
 },
 {
  "id": "computer-hacking-rules",
  "name": "Computer Systems and Hacking",
  "book": "Book of Secrets",
  "page": "pp. 116-127",
  "summary": "Detailed rules for computer use, programming, cryptography and hacking, including the Digital Web.",
  "kind": "other",
  "mechanics": "Basic use needs Technology 1; advanced tasks need Computer 1+. Hacking: extended Intelligence + Computer rolls vs system difficulty (e.g. military mainframe: 10 successes, diff 8, ~5 hours), modified by passwords, crack code, Trinary computers (-2), etc.; inside a system, Wits + Computer buys 'useful items' (+1 die each); static vs active systems, sysadmins, alarms on botch.",
  "touches": "Computer rolls"
 },
 {
  "id": "negation-men",
  "name": "Negation Men (Marauder Arete as Countermagick)",
  "book": "Book of Secrets",
  "page": "p. 249",
  "summary": "Negation Marauders unconsciously suppress all magick around them.",
  "kind": "casting",
  "mechanics": "Roll the Negation Man's Arete against any magickal Effect within 15 ft per Arete dot; each success removes one success. He also counts as a Sleeper witness.",
  "touches": "countermagick (passive)"
 },
 {
  "id": "synergy-trait",
  "name": "Synergy Trait",
  "book": "Book of Secrets",
  "page": "p. 131 (also M20 pp. 560-561)",
  "summary": "A second Trait, parallel to Resonance, for affinity with the cosmic forces of Dynamism, Entropy and Stasis.",
  "kind": "other",
  "mechanics": "Same rules as the Resonance Trait (1 free dot, extra dots new rating x3 freebies, no XP, once-per-story bonus). Complementary Resonance and Synergy add together for a pool; contradictory ones subtract the smaller from the larger; unrelated ones use whichever fits.",
  "touches": "as Resonance Trait"
 },
 {
  "id": "wonder-crafting-detailed",
  "name": "Detailed Wonder Crafting",
  "book": "Book of Secrets",
  "page": "pp. 151-156",
  "summary": "A step-by-step alternative to the core Wonder crafting rules, with an optional Purification step.",
  "kind": "backgrounds",
  "mechanics": "Step 1 Foundation: extended rolls with the craft Abilities (recommend 1 Ability dot per Wonder dot, ideally 3+). Step 2 Energy: Prime Effect and Arete roll to gather Quintessence (matching Resonance helps). Step 3 Investment: Arete roll per the Crafting a Wonder chart; must know every Sphere at the needed rank and have Arete >= the Wonder's Arete. Optional Purification gives investment-roll bonuses by level. Self-crafted Wonders cost no XP/Background points. Groups use Acting in Concert.",
  "touches": "Wonder creation"
 },
 {
  "id": "wonder-features-flaws",
  "name": "Wonder Features and Flaws",
  "book": "Book of Secrets",
  "page": "pp. 156-158",
  "summary": "Wonders can carry beneficial features (even Merits or Backgrounds) or curses that change their cost.",
  "kind": "backgrounds",
  "mechanics": "Features raise and flaws lower the Wonder's point cost. A Wonder may grant a Merit or Background to its bonded owner while at hand. Sentient Wonders can be bought as Allies/Familiar/Mentor/Retainer. Jinx/Infernal Contraption Flaw may buy down a Wonder's cost.",
  "touches": "Wonder cost"
 },
 {
  "id": "hedge-simplified-aspects",
  "name": "Simplified Aspects",
  "book": "M20 Sorcerer",
  "page": "p. 14",
  "summary": "Makes hedge spells easier to track by having each Aspect cost one success at full Path rating.",
  "kind": "casting",
  "mechanics": "Each Aspect costs 1 success and applies at the caster's Path rating, instead of 1 success per Aspect rank.",
  "touches": "hedge magic success costs"
 },
 {
  "id": "hedge-countermagic",
  "name": "Hedge Countermagic and Unweaving",
  "book": "M20 Sorcerer",
  "page": "pp. 14-15",
  "summary": "Hedge magicians can resist or dispel magic with their Paths (listed under Complications, which the book calls largely optional).",
  "kind": "casting",
  "mechanics": "Counter: Affinity Path pool diff 8, each success removes one; zero successes cancels. Unweave: needs the same or a relevant Path, diff 8, must beat the original successes, can be extended. Works vs hedge and Awakened magic; other supernatural powers need Lore 2 + 3 XP each.",
  "touches": "countermagic (hedge)"
 },
 {
  "id": "hedge-hanging-spells",
  "name": "Hanging Spells",
  "book": "M20 Sorcerer",
  "page": "p. 15",
  "summary": "Prepare a hedge spell in advance and hold it for quick release.",
  "kind": "casting",
  "mechanics": "Spend 1 Willpower and 1 Quintessence (or Tass), roll and record results; release later in one turn. Every 2 spells held = +1 difficulty to all rolls.",
  "touches": "hedge magic casting time"
 },
 {
  "id": "hedge-witness-penalty",
  "name": "Witness Penalty for Hedge Magic",
  "book": "M20 Sorcerer",
  "page": "p. 15",
  "summary": "Sleeper witnesses strip successes from hedge spells.",
  "kind": "casting",
  "mechanics": "Remove successes by witness count: 1 = -1, 2-5 = -2, 6-10 = -3, 20-100 = -4, 100+ = -5.",
  "touches": "hedge magic successes"
 },
 {
  "id": "hedge-quintessence",
  "name": "Quintessence for Hedge Magic",
  "book": "M20 Sorcerer",
  "page": "p. 15",
  "summary": "Hedge magicians use Quintessence less efficiently than mages.",
  "kind": "casting",
  "mechanics": "2 Quintessence per -1 difficulty; requires the Quintessence Manipulation Path or suitably resonant Tass.",
  "touches": "hedge magic difficulty"
 },
 {
  "id": "hedge-fast-casting",
  "name": "Fast Casting and Extended Hedge Rolls",
  "book": "M20 Sorcerer",
  "page": "pp. 15-16",
  "summary": "Trade difficulty for speed, or take time to build successes.",
  "kind": "casting",
  "mechanics": "Fast cast: +1 difficulty per turn removed from the casting time (Conveyance 3 in 1 turn = +2). Taking time: cast as an extended action, each extra roll one turn.",
  "touches": "hedge magic casting time"
 },
 {
  "id": "hedge-teamwork",
  "name": "Hedge Magic Teamwork",
  "book": "M20 Sorcerer",
  "page": "p. 16",
  "summary": "Groups of hedge magicians cooperate on one spell or ritual.",
  "kind": "casting",
  "mechanics": "Leader must be able to cast alone; assistants with the Path (same practice/Ability) each roll: success = -1 difficulty, botch = +2; each helper beyond the first adds 1 turn (spell) or 10 minutes (ritual). Leader rolls last; a botch hits everyone.",
  "touches": "hedge magic difficulty"
 },
 {
  "id": "va-victorian-resonance",
  "name": "Victorian Resonance (Bold Signatures)",
  "book": "M20 Victorian Age",
  "page": "p. 133",
  "summary": "In the Victorian setting, any Resonance is at least easily noticed.",
  "kind": "other",
  "mechanics": "When using the Resonance Trait, a character with any Resonance counts as at least 2 dots (Discernable Flavor) for how visible it is.",
  "touches": "Resonance Trait"
 },
 {
  "id": "va-resonance-instead-of-straits",
  "name": "Resonance Instead of the Straits",
  "book": "M20 Victorian Age",
  "page": "pp. 133-134",
  "summary": "Successful reality-bending magick marks the caster with Resonance instead of building Straits.",
  "kind": "paradox",
  "mechanics": "On a SUCCESSFUL uncanny or catastrophic Effect, give 1 dot of fitting Resonance instead of the Straits points (1 dot for either style); these dots fade in about a day. Botches still earn Straits normally, and so do failures (1 point, as in M20).",
  "touches": "Straits (Paradox) gained on successful uncanny/catastrophic magick"
 },
 {
  "id": "va-alienism",
  "name": "Alienism",
  "book": "M20 Victorian Age",
  "page": "p. 159",
  "summary": "Early psychology lets investigators profile a criminal.",
  "kind": "abilities",
  "mechanics": "Perception + Investigation with an Alienism specialty: each success = one yes/no question to the ST about the perpetrator.",
  "touches": "Perception + Investigation (profiling)"
 },
 {
  "id": "va-teamwork-2",
  "name": "Teamwork 2.0",
  "book": "M20 Victorian Age",
  "page": "p. 161",
  "summary": "Practiced teams can absorb a member's botch.",
  "kind": "dice",
  "mechanics": "In pooled teamwork rolls, each botch (1 that would ruin the attempt) can be cancelled by spending 2 of the pooled successes; succeed if at least 1 success remains. If not enough successes, the botch stands (the botching player may take the failure alone).",
  "touches": "teamwork (pooled) rolls"
 },
 {
  "id": "va-military-tactics",
  "name": "Military Tactics",
  "book": "M20 Victorian Age",
  "page": "p. 163",
  "summary": "Trained officers can reposition their group before battle.",
  "kind": "combat",
  "mechanics": "Wits + Academics with a tactics specialty: each success = one free movement action for the party/unit (no attacks).",
  "touches": "movement actions"
 },
 {
  "id": "va-victorian-craft",
  "name": "Victorian Craft (Rapid Construction)",
  "book": "M20 Victorian Age",
  "page": "p. 164",
  "summary": "Awakened crafters can build machines far faster than normal.",
  "kind": "other",
  "mechanics": "Successes needed = Durability x Structure of the item; each success equals 1 hour of work (e.g. riot tank 10 x 15 = 150 successes / 150 hours).",
  "touches": "Dexterity + Crafts (extended)"
 },
 {
  "id": "va-submarine-warfare",
  "name": "Submarine Warfare",
  "book": "M20 Victorian Age",
  "page": "p. 164",
  "summary": "Basic stats for submarines and torpedoes.",
  "kind": "combat",
  "mechanics": "Submarine: speed 8-50 knots, Maneuver 1-2, Crew 8-150, Durability ~20, Structure 15. Torpedo: difficulty 8, damage 30, 1 turn to reload each tube.",
  "touches": "vehicle combat"
 },
 {
  "id": "va-high-noon",
  "name": "It's High Noon (Showdowns)",
  "book": "M20 Victorian Age",
  "page": "pp. 170-171",
  "summary": "A fast three-phase quickdraw duel system (terms, staredown, quickdraw), adaptable to other duels.",
  "kind": "combat",
  "mechanics": "Terms: agree stakes (fatal / crippling / sporting); without agreement use normal combat. Staredown: extended resisted Willpower vs opponent's Willpower until one gets successes = opponent's Willpower; winner adds opponent's Willpower to initiative. Quickdraw: initiative + 1 die; highest shoots first, ties simultaneous; one Dex + Firearms roll with no damage/soak; a hit ends the duel per the agreed stakes. Variant: other pools for sword or spell duels.",
  "touches": "duel resolution"
 },
 {
  "id": "va-true-grit",
  "name": "True Grit",
  "book": "M20 Victorian Age",
  "page": "p. 170",
  "summary": "Shot duelists can keep firing by burning Willpower, at a lethal price.",
  "kind": "combat",
  "mechanics": "In a High Noon showdown, a hit character may spend Willpower equal to the attacker's successes to return fire; repeat until one side can't or won't pay. Then each takes the successes paid as lethal damage plus lethal equal to Willpower spent, unsoakable.",
  "touches": "showdown damage"
 },
 {
  "id": "va-villain-master-plan-reversals",
  "name": "Gothic Villains: Master Plan and Reversals",
  "book": "M20 Victorian Age",
  "page": "pp. 174-175",
  "summary": "Story-device traits that let the Storyteller spring villainous twists and escapes in a controlled way.",
  "kind": "storytelling",
  "mechanics": "Master Plan pool (refreshed each session): 1 pt Twisting (reveal a sinister truth about an existing element), 2 pts Escalating (turn it against the PCs), 3 pts Conjuring (introduce a plausible new threat). Reversals 1-7: spend 1 to escape capture or defeat; the villain is out only when it reaches 0; visible to players; PCs may raise it back by being spared ('Right Where I Want You').",
  "touches": "Storyteller resources (villain)"
 },
 {
  "id": "hdydt-bit-of-spirit",
  "name": "A Bit of Spirit (Spirit 2 for Spirit-Based Practices)",
  "book": "How Do You DO That?",
  "page": "p. 16",
  "summary": "Mages whose magick works through spirits must add Spirit to their Effects.",
  "kind": "casting",
  "mechanics": "For mages whose focus draws on spirits, every Effect also requires Spirit 2 (Spirit 3+ to call actual spirit embodiments).",
  "touches": "Sphere requirements for Effects"
 },
 {
  "id": "hdydt-telekinesis-willpower",
  "name": "Willpower Cost for Heavy Telekinesis",
  "book": "How Do You DO That?",
  "page": "p. 36",
  "summary": "Moving especially big or heavy things with Forces costs Willpower.",
  "kind": "casting",
  "mechanics": "Spend 1 temporary Willpower when telekinetically moving an especially large or heavy target (in addition to the Willpower roll).",
  "touches": "casting cost"
 },
 {
  "id": "hdydt-sleeper-energy-work",
  "name": "Sleepers and Energy-Work",
  "book": "How Do You DO That?",
  "page": "p. 44",
  "summary": "Unawakened energy workers can sense and nudge Resonance without Prime.",
  "kind": "other",
  "mechanics": "Characters with Awareness 3+ and/or an energy-based Esoterica practice (reiki, t'ai chi, yoga, Tantra) may perceive and lightly manipulate Resonance and perhaps 1-2 Quintessence points; no true Prime Effects.",
  "touches": "mortal Resonance/Quintessence manipulation"
 },
 {
  "id": "hdydt-harvesting-sacrifice",
  "name": "Harvesting Quintessence Through Sacrifice",
  "book": "How Do You DO That?",
  "page": "pp. 49-51",
  "summary": "Allows (or forbids) drawing Quintessence from sacrifices.",
  "kind": "casting",
  "mechanics": "Prime 1 self-sacrifice: each success moves 1 Quintessence from your Pattern and gives -1 difficulty to the task. Prime 2 burnt offering: 1 point (Matter 2 + Prime 2: 1 per success). Prime 3 willing exchange. Living sacrifices yield per body: small animal 5, large animal/human 10, powerful animal 15-25, changeling 20-30, mage 10-30, spirit = Essence, vampire 10 + blood pool; unwilling sacrifices taint the mage.",
  "touches": "Quintessence gain"
 },
 {
  "id": "hdydt-resonance-wards",
  "name": "Resonance-Keyed Wards",
  "book": "How Do You DO That?",
  "page": "p. 96",
  "summary": "Wards can be keyed to block particular Resonance or Synergy.",
  "kind": "casting",
  "mechanics": "Allow wards whose objective is a type of Resonance/Synergy (e.g. a holy ward blocking Infernal essence).",
  "touches": "ward Effects"
 },
 {
  "id": "hdydt-paradigm-ward-lockout",
  "name": "Paradigm Ward Lockout",
  "book": "How Do You DO That?",
  "page": "p. 102",
  "summary": "Weaker mages may be unable to use magick at all inside a hostile paradigm ward.",
  "kind": "casting",
  "mechanics": "Awakened characters with Arete lower than the ward-maker's cannot use their Spheres inside a hostile Paradigm Ward.",
  "touches": "casting magick inside paradigm wards"
 },
 {
  "id": "hdydt-reversing-time",
  "name": "Going Back in Time",
  "book": "How Do You DO That?",
  "page": "p. 111",
  "summary": "Reversing time is allowed but very hard and Paradox-heavy.",
  "kind": "casting",
  "mechanics": "Any Effect that moves time backward (except Past/Future Sight) gets +3 difficulty and is always vulgar; difficulty over 9 becomes threshold successes; Paradox multiplies by the number of time increments reversed.",
  "touches": "Time magick difficulty and Paradox"
 },
 {
  "id": "hdydt-biochemistry-requirement",
  "name": "Biochemistry Requirement for Body-Chemistry Magick",
  "book": "How Do You DO That?",
  "page": "pp. 119-120",
  "summary": "Precise pheromone or body-chemistry manipulation needs scientific knowledge.",
  "kind": "abilities",
  "mechanics": "Require Science 3 with a biochemistry specialty to tweak body chemistry for influence; without it results are unreliable.",
  "touches": "Life/Mind influence Effects"
 },
 {
  "id": "hdydt-self-possession",
  "name": "Allies, Totems, and Self-Possession",
  "book": "How Do You DO That?",
  "page": "p. 124",
  "summary": "A character can let an allied spirit possess him and borrow its knowledge.",
  "kind": "spirits-umbra",
  "mechanics": "With Allies/Totem representing a spirit: voluntary possession needs no roll; while possessed, use the spirit's Ability ratings for Abilities you have at least 1 dot in, plus its languages; no Charms. Shapeshifters can't use it.",
  "touches": "spirit possession; Ability use"
 },
 {
  "id": "hdydt-possession-compatibility",
  "name": "Spirit Possession Compatibility",
  "book": "How Do You DO That?",
  "page": "p. 125",
  "summary": "How well a spirit suits its host changes how easily it can possess them.",
  "kind": "spirits-umbra",
  "mechanics": "Possession attack difficulty modifier: -1 deeply compatible, 0 aligned, +1 obviously conflicted (by Nature, Resonance, passions). Use only for extreme cases.",
  "touches": "possession attack difficulty"
 },
 {
  "id": "gm-troupe-play",
  "name": "Troupe Play",
  "book": "Gods & Monsters",
  "page": "p. 14",
  "summary": "Each player runs one mage plus several companion characters, and the Storyteller role can rotate.",
  "kind": "storytelling",
  "mechanics": "Players may create and control companion characters as well as their mage, playing one at a time per scene; companion Backgrounds become full characters.",
  "touches": "none (narrative / character ownership)"
 },
 {
  "id": "gm-nonhuman-characters",
  "name": "Non-Human Companion Characters",
  "book": "Gods & Monsters",
  "page": "p. 182",
  "summary": "Allows playable non-human characters such as aliens, androids and talking animals.",
  "kind": "character-creation",
  "mechanics": "Allow the companion types (aliens, androids/robots, animals, Bygones, etc.) with their Advantages, Flaws and Vulnerabilities, ST approval required.",
  "touches": "character creation"
 },
 {
  "id": "gm-player-spirit-characters",
  "name": "Player-Run Incarnate Spirits and Charms",
  "book": "Gods & Monsters",
  "page": "pp. 186, 214",
  "summary": "Players may run an embodied spirit or familiar and buy Charms for it.",
  "kind": "character-creation",
  "mechanics": "Allow PC incarnate spirits/familiars per the Familiar entry; Charms purchasable as described in Purchasing Charms.",
  "touches": "character creation (Charms)"
 },
 {
  "id": "gm-cultural-unbelief",
  "name": "Culture-Specific Unbelief",
  "book": "Gods & Monsters",
  "page": "p. 200",
  "summary": "Unbelief can depend on specific cultures, not only broad Reality Zones.",
  "kind": "paradox",
  "mechanics": "Apply Unbelief damage per local culture (e.g. an oni is fine in Tokyo but suffers fatal Unbelief in the Amazon).",
  "touches": "Unbelief Flaw damage"
 },
 {
  "id": "gm-weak-spot-random-hits",
  "name": "Weak Spot Hit by Chance",
  "book": "Gods & Monsters",
  "page": "p. 200",
  "summary": "Strong untargeted hits can strike a Weak Spot by luck.",
  "kind": "combat",
  "mechanics": "An untargeted attack scoring 6+ successes automatically applies the Weak Spot damage (2 unsoakable aggravated levels, or the defined condition).",
  "touches": "attack roll vs Weak Spot Flaw"
 },
 {
  "id": "gm-armor-aimed-bypass",
  "name": "Aimed Blows Bypass Natural Armor",
  "book": "Gods & Monsters",
  "page": "p. 201",
  "summary": "Aimed attacks can slip past natural armor.",
  "kind": "combat",
  "mechanics": "An aimed attack at about +3 difficulty (varies with armor type) ignores the Armor Advantage.",
  "touches": "attack roll vs Armor Advantage"
 },
 {
  "id": "gm-quills-aggravated",
  "name": "Aggravated Quills",
  "book": "Gods & Monsters",
  "page": "p. 210",
  "summary": "Quills/spines can inflict aggravated damage.",
  "kind": "damage",
  "mechanics": "Quill attacks deal aggravated damage for double the Advantage cost.",
  "touches": "quill attack damage"
 },
 {
  "id": "gm-psychotropic-toxin",
  "name": "Psychotropic Toxin",
  "book": "Gods & Monsters",
  "page": "p. 213",
  "summary": "A creature's toxin can be a drug instead of a poison.",
  "kind": "other",
  "mechanics": "Toxin Advantage delivers a chosen psychotropic drug effect (M20 pp. 443-444) for 1 turn per point spent.",
  "touches": "Toxin Advantage effect"
 },
 {
  "id": "initiative-each-turn",
  "name": "Initiative every turn",
  "book": "M20 core",
  "page": "p. 399",
  "summary": "Roll initiative again at the start of every turn instead of once for the whole scene.",
  "kind": "combat",
  "mechanics": "Each turn, every combatant rolls initiative afresh.",
  "touches": "initiative"
 },
 {
  "id": "do-masters-level",
  "name": "Do: masters-level chronicle",
  "book": "M20 core",
  "page": "p. 292",
  "summary": "Lift the starting limit of 2 dots of Do (Akashics only) for a chronicle of masters.",
  "kind": "character-creation",
  "mechanics": "Starting characters may take more than 2 dots of Do, and non-Akashics may start with it.",
  "touches": "character creation (Do warning)"
 }
];
