/**
 * The game tables for the "Mage Reference" journal (imported by dev/build-reference.mjs): dice, feats, combat,
 * maneuvers, weapons, health, hazards, vehicles, magick charts and experience, from Mage: The Ascension 20th
 * Anniversary Edition (M20, book page numbers) and its Storyteller's Screen.
 * Numbers, Trait names, difficulties and item names are the book's game mechanics; every note, intro and example
 * is written in this system's own words. No book prose is copied.
 */

const t = (head, rows) => `<table><thead><tr>${head.map(h => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
const ul = items => `<ul>${items.map(i => `<li>${i}</li>`).join("")}</ul>`;

/* -------------------------------------------- */
/*  1. Dice and difficulties                    */
/* -------------------------------------------- */
const dice = `<p>The core roll and everything that bends it. Chapter Eight of the core book (M20 pp. 384-395).</p>
<h2>The roll in brief</h2>
${ul([
  "Roll one d10 per dot in the Traits used. Each die that meets or beats the difficulty is a success. With no stated difficulty, use <b>6</b>.",
  "A 10 always counts as a success, unless the task was impossible to begin with.",
  "Each 1 rolled cancels one success. No successes at all and at least one 1 showing is a <b>botch</b>; more 1s make it worse.",
  "<b>Willpower:</b> spend one point (at most one per turn) for one automatic success. It also prevents a botch on that roll (p. 395).",
  "Tasks at difficulty 3 or 4 rarely need a roll, unless failure would be serious or the pool is under four dice (p. 386).",
  "<b>Automatic success:</b> if the dice pool equals or beats the difficulty and nothing important rides on it, skip the roll. Not for combat (p. 395)."
])}
<h2>Difficulties (M20 p. 387)</h2>
<p>How hard a task is. The examples are this system's own.</p>
${t(["Difficulty", "Task is...", "For example"], [
  ["3", "Trivial", "jumping a puddle"],
  ["4", "Easy", "following a recipe"],
  ["5", "Straightforward", "patching a bicycle tyre"],
  ["6", "Standard", "picking a simple lock"],
  ["7", "Challenging", "translating an old letter"],
  ["8", "Difficult", "fixing an engine from scrap"],
  ["9", "Extreme", "talking down an armed fanatic"]
])}
<p><b>Changing the odds (p. 386):</b> bad conditions raise the difficulty by +1 to +3; good ones lower it by -1 or -2. Inner troubles (pain, fear, confusion) take dice away instead; inner advantages add dice.</p>
<h2>Degrees of success (M20 p. 387)</h2>
<p>What a given number of successes means.</p>
${t(["Successes", "Result"], [["1", "Marginal"], ["2", "Moderate"], ["3", "Complete"], ["4", "Exceptional"], ["5 or more", "Phenomenal"]])}
<h2>Thresholds (optional rule, M20 p. 387)</h2>
<p>For near-impossible tasks: roll at difficulty 9 (not 10) and set a threshold. The threshold strips that many successes first; any 1s then cancel what is left.</p>
${t(["Threshold", "Successes you must roll"], [["1", "2"], ["2", "3"], ["3", "4"], ["4", "5"], ["5", "6"]])}
<h2>Kinds of action (M20 pp. 388-391)</h2>
<p>How each sort of action is rolled.</p>
${t(["Action", "How it works", "For example"], [
  ["<b>Reflexive</b>", "no roll, takes no time", "spending Willpower, soaking, a quick word"],
  ["<b>Simple</b>", "one roll; one success does it", "a punch, a snap judgement"],
  ["<b>Multiple</b>", "take the lowest of the pools involved and split it among the actions", "drawing a weapon and using it in one turn"],
  ["<b>Extended</b>", "several rolls; add successes up to a target total", "repairs, research, rituals"],
  ["<b>Resisted</b>", "both sides roll; the defender's successes cancel the actor's", "sneaking past a guard"],
  ["<b>Extended and resisted</b>", "a series of resisted rolls; most successes at the end wins", "a long chase, a debate"]
])}
${ul([
  "<b>Multiple actions:</b> Time 3 magick (or certain Traits) gives extra actions without splitting the pool (p. 389).",
  "<b>Extended rolls:</b> a failed roll makes no progress that time; a botch ruins the whole effort (p. 389).",
  "<b>Changing your mind in combat:</b> to swap a declared action for a defence, make a Willpower roll (difficulty 6) or spend 1 Willpower; the Storyteller decides (pp. 411, 416).",
  "<b>Teamwork (p. 391):</b> each helper rolls separately and the successes are added. A botch by anyone spoils the attempt, unless that character takes the botch on alone and drops out."
])}
<h2>Trying again (M20 p. 391)</h2>
<p>Each failure makes the next try harder. A genuinely new approach can count as a fresh attempt (p. 392).</p>
${t(["Earlier failed attempts", "Difficulty"], [["1", "+1"], ["2", "+2"], ["3", "+3"], ["4", "+4 (hardly worth it)"], ["5", "+5 (give up)"]])}
<h2>Complementary rolls (optional rule, M20 p. 389)</h2>
<p>A related roll can help the main one: each success after the first lowers the main roll's difficulty by 1, to a maximum of -3.</p>
<h2>Units of time (M20 p. 384)</h2>
${ul(["<b>Turn:</b> one simple action; about 3 seconds in action (a social turn can be minutes).", "<b>Scene:</b> one continuous episode in one place.", "<b>Chapter:</b> usually one game session.", "<b>Story:</b> a full tale of several chapters."])}`;

/* -------------------------------------------- */
/*  2. Movement and dramatic feats              */
/* -------------------------------------------- */
const feats = `<p>Initiative, how far a character moves in a turn, and the standard rolls for everyday feats. Chapter Nine, Parts I and II (M20 pp. 399-405).</p>
<h2>Initiative (M20 pp. 399-400)</h2>
${ul([
  "<b>Initiative:</b> Dexterity + Wits + one die. Highest acts first.",
  "<b>Ties:</b> the higher initiative rating goes first, then the higher Wits, then the higher Dexterity. Still tied: both act at once.",
  "Decide before the fight whether to roll once per scene or every turn, and keep to it.",
  "<b>Delaying:</b> you may hold your action until later in the turn. If you have not used it by the end of the turn, it is lost."
])}
<h2>Movement rates (M20 p. 401)</h2>
<p>Distance an average person covers in one turn.</p>
${t(["Move", "Distance per turn"], [
  ["Walk", "7 yards"],
  ["Jog", "12 + Dexterity yards"],
  ["Run", "20 + (3 x Dexterity) yards"],
  ["Swim", "8 + Dexterity yards (unskilled); 12 + Dexterity yards (skilled)"],
  ["Fly", "10 to 20 yards"],
  ["Climb", "10 feet (3.3 yards) per success normally; 15-20 feet in ideal conditions; 5 feet per success in poor conditions"]
])}
${ul([
  "Moving up to half your running distance still lets you act normally; beyond that, take one die off the other action per extra yard moved (pp. 401, 419).",
  "Full speed lasts about a minute or two (around 10 turns) per dot of Stamina.",
  "At Injured or worse, move at half speed (see the Health chart).",
  "To push past exhaustion, roll Stamina or Willpower, whichever is higher. A botch means you collapse or fall."
])}
<h2>Dramatic feats (M20 pp. 403-405)</h2>
<p>The usual dice pool and difficulty for common feats. "#" refers to the notes below the table.</p>
<h3>Physical feats</h3>
${t(["Feat", "Traits", "Difficulty", "Roll"], [
  ["Chase", "Dexterity + Athletics", "6", "Resisted and extended"],
  ["Climbing", "Dexterity + Athletics", "(varies) #1", "Extended; 1 success = 5 feet"],
  ["Demolition", "Strength + Athletics", "(varies)", "Extended; one roll per strike"],
  ["Flow-Arts", "Dexterity + Athletics", "5-9", "Standard; one roll per performance"],
  ["Foraging", "Perception + Survival", "7-9", "Extended; one roll = 2-5 hours"],
  ["Hunting", "Perception + Survival #2", "7-9", "Extended; one roll = 1-3 hours"],
  ["Jumping", "Strength", "3", "Standard; 2 feet up or 4 feet across per success"],
  ["Lifting", "Strength or Willpower", "(varies)", "see Feats of Strength below"],
  ["Resisting", "Willpower or Stamina", "+ 3 (varies)", "Standard or resisted; see Torture"],
  ["Sneaking", "Dexterity + Stealth", "#3", "Standard; see Spotting Sneak"],
  ["Swimming", "Stamina + Athletics or Swimming", "(varies)", "Extended; 1 success = 10 minutes (speed: see Movement rates)"]
])}
<h3>Art and science</h3>
${t(["Feat", "Traits", "Difficulty", "Roll"], [
  ["Computer", "Intelligence + Computers", "(varies)", "Standard or extended"],
  ["Craftwork", "Dexterity + Crafts #4", "(varies)", "Extended; one roll = a day, week or month, by task"],
  ["Design", "Intelligence + Crafts #4", "(varies)", "Extended"],
  ["Evaluation", "Perception + Art or Crafts", "(varies)", "Standard"],
  ["Gamesmanship", "Perception + Subterfuge #5", "(varies)", "Resisted"],
  ["Hacking", "Intelligence or Wits + Computer", "#6", "Extended and resisted"],
  ["Invention", "Intelligence + Craft or Technology", "(varies)", "Extended"],
  ["Jury-Rigging", "Wits + Technology", "(varies)", "Standard"],
  ["Performance", "Manipulation + Art #7", "(varies)", "Standard"],
  ["Programming", "Intelligence + Computer", "#6", "Extended"],
  ["Repair", "Intelligence + Technology", "(varies)", "Extended"],
  ["Research", "Intelligence + Research #8", "#9", "Extended"],
  ["Surfing", "Perception + Computer", "#9", "Extended"],
  ["Understanding", "Intelligence + Enigmas or Esoterica", "(varies)", "Standard"]
])}
<h3>Social occasions and intrigue</h3>
${t(["Feat", "Traits", "Difficulty", "Roll"], [
  ["Cryptography", "Intelligence + Knowledge #10", "8", "Extended #10"],
  ["Deception #11", "Manipulation + Subterfuge", "#12", "Resisted"],
  ["Eloquence #11", "Charisma + Expression", "7", "Standard"],
  ["Facedown #11", "Charisma + Intimidation", "8", "Resisted by the target's Willpower"],
  ["Fake-Out #11", "Manipulation + Streetwise", "#12", "Standard"],
  ["Gossip #11", "Manipulation + Subterfuge", "7", "Standard"],
  ["Impressing #11", "Charisma + Etiquette", "(varies)", "Standard"],
  ["Interpreting", "Perception + Empathy", "(varies)", "Standard"],
  ["Interrogation #11", "Manipulation + Intimidation", "6", "Resisted by the target's Willpower"],
  ["Poisoning", "Dexterity + Streetwise", "#12", "Standard"],
  ["Seduction #11", "Manipulation + Subterfuge or Seduction", "#12", "Resisted by the target's Willpower"],
  ["Spotting Sneak", "Perception + Stealth", "8", "Resisted; see Sneaking"],
  ["Spotting Supernatural", "Perception + Awareness", "(varies)", "Standard"],
  ["Torture #11", "Manipulation + Torture", "6", "Resisted; see Resisting #13"]
])}
<h3>Transportation</h3>
${t(["Feat", "Traits", "Difficulty", "Roll"], [
  ["Driving", "Dexterity + Drive", "#14", "Standard"],
  ["Evasion", "Dexterity + transport method", "#14", "Resisted #15"],
  ["Flight", "Dexterity + Flying or Jetpack", "#14", "Standard"],
  ["Piloting", "Dexterity or Wits + Pilot", "#14", "Standard"],
  ["Pursuit", "Dexterity + transport method", "#14", "Resisted #16; see Evasion"],
  ["Riding", "Dexterity + Riding", "#14", "Standard"],
  ["Sailing", "Wits + Crafts (Seamanship)", "#14", "Standard"]
])}
<h3>Notes</h3>
${ul([
  "<b>#1</b> \"Varies\" normally means 6, moved up or down by the situation.",
  "<b>#2</b> Intelligence may stand in for Perception (cunning over senses).",
  "<b>#3</b> Difficulty is the watcher's Perception + Awareness, or set by conditions: higher in light or open ground, lower in darkness or cover.",
  "<b>#4</b> Crafts means whichever Trait fits; an Art or a Knowledge can serve too.",
  "<b>#5</b> Or a Knowledge of the game itself; Manipulation + Intimidation to bluff, Perception + Intuition to read the other player, Intelligence + Enigmas for puzzles.",
  "<b>#6</b> Set by the system under attack (see The Book of Secrets).",
  "<b>#7</b> Dexterity, Stamina, Charisma or Appearance can replace Manipulation to suit the act; Expression, Intimidation or Seduction can stand in for a missing Art.",
  "<b>#8</b> Swap Research for Streetwise (dirt), Etiquette (high society), Computer (online) or another fitting Knowledge.",
  "<b>#9</b> By how available the facts are: 4 common knowledge, 6 normal, 8 hard to find, 9 + threshold secret, classified or lost.",
  "<b>#10</b> The Knowledge is whatever field the code uses (Esoterica, Science, etc.). Without the key, use Computer at +3 difficulty and twice the successes. Each roll is a day, week or month.",
  "<b>#11</b> Any Social Attribute will do.",
  "<b>#12</b> Difficulty is the observer's Wits + Subterfuge.",
  "<b>#13</b> One roll per turn. Each scene of mental torment costs the victim 1 temporary Willpower; each scene of physical torment does 1 health level (bashing or lethal; 2 if intense). Intense or lethal methods give the torturer -2 difficulty. A botch yields lies, a broken mind or a corpse.",
  "<b>#14</b> From 3-4 in calm conditions up to 9 + threshold in dangerous ones.",
  "<b>#15</b> On foot the quarry can roll Dexterity + Stealth (Wits + Stealth to use cover); the hunter resists with Perception + Subterfuge and must win to find them.",
  "<b>#16</b> The quarry starts 1-4 successes ahead (1 success = 2 yards on foot, 10 yards by car, 50 yards in big vehicles). Each pursuer success cancels one of the quarry's. Matching the quarry's total catches them; if the quarry gets more than double the pursuer's, they escape."
])}
<h2>Feats of strength (M20 p. 405)</h2>
<p>What a Strength-based pool can lift or break. The feats are described in this system's words.</p>
${t(["Dice pool", "Typical feat", "Lift"], [
  ["1", "crush a drinks can", "40 lbs."],
  ["2", "break a chair", "100 lbs."],
  ["3", "bust down a wooden door", "250 lbs."],
  ["4", "snap a 2 x 4", "400 lbs."],
  ["5", "smash open a metal fire door", "650 lbs."],
  ["6", "throw a motorcycle", "800 lbs."],
  ["7", "flip a small car", "900 lbs."],
  ["8", "bend and snap a lead pipe", "1000 lbs."],
  ["9", "punch through a cement wall", "1200 lbs."],
  ["10", "rip open a steel drum", "1500 lbs."],
  ["11", "punch through 1\" sheet metal", "2000 lbs."],
  ["12", "snap a streetlight post", "3000 lbs."],
  ["13", "throw a sedan", "4000 lbs."],
  ["14", "toss an SUV", "5000 lbs."],
  ["15", "hurl a pickup truck", "6000 lbs."]
])}`;

/* -------------------------------------------- */
/*  3. Combat: attacks, defences and modifiers  */
/* -------------------------------------------- */
const combat = `<p>Everything that changes an attack or defence roll, then how a combat turn runs. Chapter Nine, Part IV, and the Combat System Charts (M20 pp. 410-421, 445-447).</p>
<h2>Combat modifiers at a glance</h2>
<p>The quick list. "Diff" is a change to the difficulty; "dice" changes the dice pool.</p>
${t(["Situation", "Effect", "Page"], [
  ["<b>Range:</b> within the weapon's listed Range", "difficulty 6", "419, 453"],
  ["<b>Range:</b> up to twice the listed Range", "difficulty 8 (Storyteller may go higher)", "419, 453"],
  ["<b>Point blank</b> (within 2 yards)", "difficulty 4", "419, 447"],
  ["<b>Cover:</b> target lying flat", "+1 diff to hit it; shooter +0", "419, 446"],
  ["<b>Cover:</b> target moving", "+1 diff to hit it; shooter +1", "419, 446"],
  ["<b>Cover:</b> target behind a wall", "+2 diff to hit it; shooter +1", "419, 446"],
  ["<b>Cover:</b> only the head exposed", "+3 diff to hit it; shooter +2", "419, 446"],
  ["<b>Aiming</b> (needs 1+ dot in Firearms, Energy Weapons or Archery; stand still)", "text: +1 die per turn aimed, up to Perception; chart: +2 dice per turn", "418, 447"],
  ["<b>Scope</b>", "+2 dice, first shot only; sights also cut difficulty (see Gun sights)", "418, 454"],
  ["<b>Called shot:</b> medium target (arm, briefcase)", "+1 diff, +1 damage die", "418, 446"],
  ["<b>Called shot:</b> small target (head, hand, gun)", "+2 diff, +2 damage dice", "418, 446"],
  ["<b>Called shot:</b> precise target (eye, heart, kneecap)", "+3 diff, +3 damage dice", "418, 446"],
  ["<b>Flank attack</b>", "-1 diff", "421, 448"],
  ["<b>Rear attack</b>", "-2 diff", "421, 448"],
  ["<b>Several opponents</b> in close combat", "+1 diff per attacker to your attack and defence rolls (max +4); ignored with an active Correspondence 1, Mind 1 or Time 2 sensing Effect", "417, 446"],
  ["<b>Full-auto</b> (needs at least half a clip; empties it)", "+10 dice, +2 diff", "418, 447"],
  ["<b>Three-round burst</b> (uses 3 rounds)", "+3 dice, +1 diff; damage is one bullet's", "419, 447"],
  ["<b>Strafing</b>", "as full-auto (+10 dice, +2 diff); successes shared evenly among targets", "419, 447"],
  ["<b>Two guns</b>", "split the Dexterity + Firearms pool; +1 diff for the off hand", "420, 447"],
  ["<b>Thrown weapon</b>", "difficulty 6 (5 when close); +1 or +2 for distant targets or awkward objects", "420, 447"],
  ["<b>Forces 2 push</b> on a thrown object", "-1 diff per success, max -3", "420"],
  ["<b>Bow without Archery</b>", "+2 diff", "419"],
  ["<b>Reloading a clip</b> and firing in the same turn", "-2 dice to the shot", "419"],
  ["<b>Firing from a moving vehicle</b>", "-1 (slow) to -3 (fast), more over rough ground", "459"],
  ["<b>Shooting through a vehicle window</b>", "+3 diff (+5 or more for small windows)", "459"],
  ["<b>Attacker blinded</b>", "cannot dodge, block or parry; +2 diff to anything needing sight", "416, 446"],
  ["<b>Target knocked down</b>", "counts as immobilized until it spends an action to stand", "416, 446"],
  ["<b>Target immobilized</b>", "-2 diff if it can still move a little; automatic hit if it cannot move", "416, 446"],
  ["<b>Target stunned</b>", "-2 diff to hit it", "417, 446"],
  ["<b>Ambush</b> won by the attacker", "free attack before initiative; extra dice from spare successes (see Ambush below)", "416, 446"],
  ["<b>Rough weather or terrain</b>", "+1 to +3 diff", "417, 446"],
  ["<b>Facing a shield</b> in close combat", "+1 or +2 diff to hit, by shield size", "416, 447"],
  ["<b>Shorter weapon</b> (optional rule)", "-1 die to the one with the shorter weapon", "420"],
  ["<b>Fast-casting</b> magick in a fight", "+1 diff to the Arete roll (not for martial-arts or weapon foci, nor rituals prepared beforehand)", "415, 445"],
  ["<b>Do practitioner</b> using general maneuvers", "-1 diff", "427"],
  ["<b>Fighting in the Umbra</b> unacclimated", "+1 diff to attacks", "484"],
  ["<b>Wounded</b>", "dice penalty from the Health chart (not to soak or Arete)", "406"]
])}
<h2>Order of battle (M20 pp. 410, 445)</h2>
${ul(["<b>Initiative:</b> Dexterity + Wits + one die.", "<b>Attack:</b> does it hit?", "<b>Defence:</b> does the target avoid it?", "<b>Damage:</b> how much harm, after soak."])}
<h2>Attack rolls (M20 pp. 410-411, 445)</h2>
${t(["Attack with...", "Roll"], [
  ["Firearms (projectile guns)", "Dexterity + Firearms"],
  ["Hypertech energy guns", "Dexterity + Energy Weapons"],
  ["Bows and crossbows", "Dexterity + Archery"],
  ["Thrown weapons", "Dexterity + Athletics"],
  ["Hand-held weapons", "Dexterity + Melee"],
  ["Bare hands, claws, body", "Dexterity + Brawl (some maneuvers: Martial Arts, Athletics or Do)"],
  ["Magick", "Arete / Enlightenment; if a blow or shot must land, also roll the matching attack above"]
])}
<h2>Defences (M20 pp. 411-412, 445)</h2>
<p>Each defence success cancels one attack success. Defending and attacking in the same turn means splitting the pool.</p>
${t(["Defence", "Roll", "Difficulty", "Notes"], [
  ["<b>Dodge</b>", "Dexterity + Athletics (or Acrobatics, with room to move)", "6 on the chart; the text puts it at 5 against hand-to-hand and 9-10 against close gunfire", "needs space to move; works against visible magickal attacks too"],
  ["<b>Block</b>", "Dexterity + Brawl (or Martial Arts)", "varies: about 6 (a fist) to 8 (a table)", "hand-to-hand attacks only; lethal or aggravated blows can't be blocked without armour, Life magick, Martial Arts or Do. Martial artists can block thrown things and arrows: Dexterity + Martial Arts, difficulty 8"],
  ["<b>Parry</b>", "Dexterity + Melee (or Martial Arts)", "varies", "as a block, but with a weapon"],
  ["<b>Rebound</b> (after a parry)", "Dexterity + Melee, full pool", "normal", "if you parry a bare-handed attack with a weapon and beat the attacker's successes, you hit back: normal damage +1 die per extra success"],
  ["<b>Desperate defence</b>", "Dexterity + Athletics (or Acrobatics)", "as dodge", "nothing else that turn; full pool against the first attack, then one die less for each later attack"],
  ["<b>Countermagick</b>", "Arete", "8 on the chart (p. 445); 7 in the text (p. 545), 8 under Revised", "a full action; needs a dot in a Sphere the attack uses (see Magick charts)"],
  ["<b>Resisting mind attacks</b>", "Willpower", "6", "only if aware of the attack (p. 544)"]
])}
<h2>Damage (M20 pp. 412-413, 445)</h2>
${ul([
  "Roll the weapon's damage dice at difficulty 6; each success is one health level.",
  "Add one damage die for each attack success beyond the first, counted after the defender's successes are taken away.",
  "Then the target soaks (see Damage, soak, health and healing)."
])}
<h2>Cover (M20 pp. 419, 446)</h2>
<p>Cover makes a target harder to hit, but shooting from cover is harder too.</p>
${t(["Cover", "Difficulty to hit target", "Shooter's difficulty"], [["Lying flat", "+1", "0"], ["Moving", "+1", "+1"], ["Behind wall", "+2", "+1"], ["Only head exposed", "+3", "+2"]])}
<h2>Targeting a location (M20 pp. 418, 446)</h2>
<p>A called shot costs difficulty but adds damage, and can get past armour or knock something loose.</p>
${t(["Target size", "Difficulty", "Damage modifier"], [["Medium (arm, briefcase)", "+1", "+1 die"], ["Small (head, hand, gun)", "+2", "+2 dice"], ["Precise (eye, heart, kneecap)", "+3", "+3 dice"]])}
<h2>Ranged combat maneuvers (M20 p. 447)</h2>
<p>The chart of shooting options.</p>
${t(["Maneuver", "Traits", "Difficulty", "Damage"], [
  ["Aiming", "Dexterity + Firearms", "N/A", "+2 dice to hit per turn spent aiming (text: +1 per turn, max Perception)"],
  ["Full-Auto", "Dexterity + Firearms", "+2", "+10 dice"],
  ["Point Blank", "Dexterity + Firearms", "4", "Weapon"],
  ["Strafing", "Dexterity + Firearms", "+2", "Special"],
  ["3-Round Burst", "Dexterity + Firearms", "+1", "+3 dice to hit; damage as weapon"],
  ["Thrown Weapon", "Dexterity + Athletics", "6", "Weapon"],
  ["Two Weapons", "Dexterity + Firearms", "+1", "Special"]
])}
<h2>Special gun sights (M20 p. 454)</h2>
<p>Sights lower the difficulty once the shooter has taken the aiming time.</p>
${t(["Sight", "Difficulty reduction", "Notes"], [["Laser Sight", "-1", "one turn to aim"], ["Sniper Scope", "-2", "two turns to aim"], ["Night Vision Scope", "-1", "only in the dark; also lets the shooter see"], ["Computer Targeting", "-3", "one turn to aim"]])}
<p>Any scope also gives +2 dice, for the first shot only.</p>
<h2>Reloading and bows (M20 pp. 419-420)</h2>
${ul([
  "<b>Spare clip or speed-loader:</b> one action; the gun can still fire that turn at -2 dice. No roll needed with Firearms 1+, unless conditions are bad.",
  "<b>Revolver without a speed-loader:</b> a whole turn, no other action.",
  "<b>Refilling an empty clip:</b> Dexterity + Firearms, difficulty 6, one full turn.",
  "<b>Bows:</b> Dexterity + Archery; nocking and drawing is an automatic action first, unless Archery 3+ (then one action). A crossbow takes two turns to ready and fire. A botch snaps the string (replace with Wits + Crafts or Archery at +1).",
  "<b>Staking a vampire with an arrow:</b> at least 5 successes to hit and at least 3 health levels after soak."
])}
<h2>Ambush (M20 pp. 416, 446)</h2>
${ul([
  "Attacker's Dexterity + Stealth (+ Arcane) against the target's Perception + Alertness (difficulty 6 on the chart).",
  "<b>Attacker wins:</b> one attack before initiative, with extra dice for the spare successes (the text gives one die per leftover success; the chart, one per success after the first).",
  "<b>Tie:</b> attacker goes first, but the target may defend.",
  "<b>Target wins:</b> the ambush is spotted; roll initiative normally."
])}
<h2>Conditions (M20 pp. 416-417, 446)</h2>
${ul([
  "<b>Blinded:</b> no dodge, block or parry; +2 difficulty to anything that needs sight.",
  "<b>Knocked down:</b> one action to get up; until then, treat as immobilized.",
  "<b>Immobilized:</b> attackers get -2 difficulty if the target can still squirm, or hit automatically if it can't move at all.",
  "<b>Stunned:</b> if one blow's damage after soak equals (text) or exceeds (chart) the victim's Stamina, they can do little more than stagger until the end of the next turn; attacks against them get -2 difficulty.",
  "<b>Shields:</b> +1 or +2 to a melee attacker's difficulty; against missiles the shield's rating works as armour. Blocking a particular attack with it may need Dexterity + Melee and an action."
])}
<h2>Magick and violence (M20 pp. 413-415, 445)</h2>
<p>Three ways to mix a spell with a blow.</p>
${t(["Option", "Actions and rolls", "Effect"], [
  ["<b>Violence as focus</b>", "one action, two rolls: Arete, and the attack", "Arete decides whether the magick works; the attack roll decides whether it lands. A failed Arete roll can mean the gun does not fire. No pool split needed."],
  ["<b>Violence enhances magick</b>", "two actions, two rolls: attack first", "each attack success lowers the later Arete roll's difficulty by 1 (max -3)"],
  ["<b>Magick enhances violence</b>", "two actions, two rolls: Arete first", "each Arete success lowers the later attack's difficulty by 1 (max -3). Usually coincidental if it could pass for luck."]
])}
<p>Two actions in one turn means splitting the pool, or Time 3. Fast-casting in a fight: +1 difficulty. Countermagick strips only the magickal part; the fist or bullet still hits. A <b>Thunder Punch</b> (a Sphere trick behind a blow, p. 423) lowers the attack's difficulty by 1 per success, max -3.</p>
<h2>Spirit combat (M20 pp. 417-418, 445, 488)</h2>
${ul([
  "Spirits roll <b>Willpower</b> for initiative, to attack (difficulty 6, unless using a Charm), and to dodge; they soak with Willpower.",
  "Spirit damage: roll <b>Rage</b>, difficulty 6; each success is a health level, lethal or aggravated depending on the Charm.",
  "A mage with the Spirit Sphere (Dimensional Science) can soak spirit damage at difficulty 6. Without it: the chart says soak with Arete at difficulty 8; p. 417 says the Avatar Trait at 8; p. 488 says the Avatar Background.",
  "Unmaterialized spirits can't be hurt by most weapons or by Spheres other than Prime and Spirit. Spirit 2 is needed to touch one.",
  "<b>Spirit task difficulties (p. 488):</b> 3 easy, 5 simple, 6 straightforward, 8 difficult, 10 virtually impossible."
])}
<h2>General action roll (optional rule, M20 p. 414)</h2>
<p>Settle a fight against nameless thugs with a single resisted roll. A losing hero is beaten and captured, not killed.</p>
${t(["Difficulty", "Situation"], [["7", "Easy (a bar brawl against drunks)"], ["8", "Challenging (a shoot-out in a stairwell)"], ["9", "Hard (a melee on an icy rooftop)"], ["10", "Damn near impossible (a dozen trained guards at once)"]])}
<p><b>Mooks (optional, p. 414):</b> unnamed extras get only four health levels: Healthy, Hurt -1, Wounded -2, Crippled -5.</p>`;

/* -------------------------------------------- */
/*  4. Combat maneuvers                         */
/* -------------------------------------------- */
const maneuvers = `<p>Close-combat maneuvers from the Combat System Charts (M20 pp. 447-449), with the actions and minimum Abilities from the full entries (pp. 420-431). Damage types: B = bashing, L = lethal, A = aggravated.</p>
<h2>General hand-to-hand maneuvers (M20 pp. 420-422, 448)</h2>
<p>Anyone with the right body can use these. Mostly bashing.</p>
${t(["Maneuver", "Traits", "Difficulty", "Damage", "Actions"], [
  ["Bite", "Dexterity + Brawl", "5", "Strength +1 to +3 / B or L", "1"],
  ["Claw", "Dexterity + Brawl", "6", "Strength +1 to +3 / L or A", "1"],
  ["Disarm", "Dexterity + Melee", "+1 / 8 / 7", "Special #1", "1"],
  ["Flank / Rear Attack", "Dexterity + Ability", "-1 / -2", "As attack", "1"],
  ["Grapple", "Strength + Brawl", "6", "Strength or none / B", "1"],
  ["Kick", "Dexterity + Brawl", "7", "Strength +1 / B", "1"],
  ["Punch", "Dexterity + Brawl", "6", "Strength / B", "1"],
  ["Reading Opponent", "Perception + combat Trait", "6", "Special #2", "1"],
  ["Sweep", "Dexterity + Brawl (or Melee)", "8", "Special #3", "1"],
  ["Tackle", "Dexterity + Brawl", "7", "Strength + Special #4 / B", "1"]
])}
${ul([
  "<b>Bite:</b> a human bite does Strength in bashing; a shapechanged mage's teeth do lethal (never aggravated for a mage).",
  "<b>#1 Disarm:</b> +1 difficulty with a weapon; if your successes beat the foe's Strength, the weapon drops, otherwise you still do normal damage; a botch loses your own weapon. Bare-handed: Dexterity + Brawl, difficulty 8, one die fewer; with Martial Arts 3+, Dexterity + Martial Arts at difficulty 7.",
  "<b>Grapple:</b> choose a hold (the foe is stuck until his next action) or a crush (Strength damage each turn from the next turn on). To escape, win a resisted Strength + Brawl roll; beat the holder by two successes to reverse the hold. Claws or spikes make the damage lethal.",
  "<b>#2 Reading an opponent:</b> resisted against the foe's Wits + combat Trait; each success adds a die to your next action. Usable once per scene per dot of Wits; within about 20 feet unless using a Correspondence or Mind perception Effect.",
  "<b>#3 Sweep:</b> the target ends up on the ground (knocked down).",
  "<b>#4 Tackle:</b> needs a 2-yard run-up. Both roll Dexterity + Athletics (attacker 6, target 6 + the attacker's successes) or fall. Heavy or magickally boosted tacklers do lethal damage."
])}
<h2>Dirty fighting (M20 pp. 423-424, 447)</h2>
<p>Street brutality; needs at least three dots in Brawl and a background that explains it.</p>
${t(["Maneuver", "Traits", "Difficulty", "Damage", "Actions"], [
  ["Blinding", "Dexterity + Subterfuge", "9", "Special", "1"],
  ["Body Slam", "Dexterity + Brawl", "6", "Strength +2 / B or L", "2"],
  ["Curbstomp", "Strength + Brawl", "6", "Strength +2 / L", "2"],
  ["Haymaker", "Dexterity + Brawl", "7", "Strength +2 / B + knockdown", "1"],
  ["Head Butt", "Dexterity + Brawl", "6", "Strength +1 / B", "1"],
  ["Jab Pistol", "Dexterity + Brawl", "6", "As firearm +2 / L", "1"],
  ["Low Blow", "Dexterity + Brawl", "7", "Strength + stun / B or L", "1"],
  ["Pistol Whip", "Dexterity + Melee", "7", "Strength +2 / L", "1"]
])}
${ul([
  "<b>Blinding:</b> the foe is blind for one turn per success and loses two dice from his pools meanwhile. Nasty versions may add a level or two of lethal; 5+ successes may ruin the eyes.",
  "<b>Body Slam:</b> needs a successful grapple first; if the foe doesn't break free, slam him next action. Lethal on sharp or very hot surfaces.",
  "<b>Curbstomp:</b> the target must be stunned or held, plus a turn to set it up. Lethal, and may leave lasting injuries.",
  "<b>Haymaker:</b> the target is knocked back about a yard unless he makes a Strength roll (difficulty 8); a botch puts him on the ground.",
  "<b>Head Butt:</b> if the target soaks it all, the attacker is stunned for a turn; head-butting something armoured hurts the attacker instead.",
  "<b>Jab Pistol:</b> pistols only; uses Brawl, not Firearms.",
  "<b>Low Blow:</b> stuns the target one turn per health level after soak, unless he makes a Stamina roll (difficulty 8). Lethal with claws, blades or boosted force."
])}
<h2>Martial Arts maneuvers (M20 pp. 424-427, 449)</h2>
<p>Need the Martial Arts Ability at the listed level. "Hard" and "soft" are the two styles.</p>
${t(["Maneuver", "Minimum Ability", "Traits", "Difficulty", "Damage"], [
  ["Counter Throw", "Martial Arts 1, Athletics 1 (soft)", "Dexterity + Martial Arts", "6", "Special #1"],
  ["Death Strike", "Martial Arts 3 (hard)", "Dexterity + Martial Arts", "5", "Strength +2 / L"],
  ["Deflecting Block", "Martial Arts 2 (soft), Athletics or Acrobatics 2", "Dexterity + Martial Arts", "6", "Attacker's Strength / B #2"],
  ["Disarm", "Martial Arts 3", "Dexterity + Martial Arts", "7", "#3"],
  ["Dragon Tail Sweep", "Martial Arts 1 (hard), Athletics or Acrobatics 1", "Dexterity + Martial Arts", "8", "Opponent's Strength / B"],
  ["Elbow / Knee Strike", "Martial Arts 1 (any)", "Dexterity + Martial Arts", "5", "Strength +1 / B"],
  ["Flying Kick", "Martial Arts 1 (hard), Athletics or Acrobatics 1", "Dexterity + Martial Arts", "7", "Strength +2 / B"],
  ["Hard / Soft Strike", "Martial Arts 1 (any)", "Dexterity + Martial Arts", "hard 5 / soft 6", "Strength +1 / B"],
  ["Joint Lock", "Martial Arts 2 (any), Athletics or Acrobatics 2", "Dexterity + Martial Arts", "5", "Grapple + successes / L (entry: successes / L)"],
  ["Nerve Strike", "Martial Arts 3 (any)", "Dexterity + Martial Arts", "7", "Strength +3 / B #4"],
  ["Snake Step", "Martial Arts 1 (any), Athletics or Acrobatics 1", "Dexterity + Martial Arts", "hard 6 / soft 5", "Dodge + 3 dice"],
  ["Snap Kick", "Martial Arts 1 (hard)", "Dexterity + Martial Arts", "5", "Strength +1 / B"],
  ["Spinning Kick", "Martial Arts 2 (hard), Athletics or Acrobatics 2", "Dexterity + Martial Arts", "6", "Strength +3 / B"],
  ["Throw", "Martial Arts 2 (any)", "Dexterity + Martial Arts", "hard 7 / soft 6", "Strength + movement / B #5"],
  ["Thunder Kick", "Martial Arts 3 (hard), Athletics or Acrobatics 2", "Dexterity + Martial Arts", "7", "Strength +3 + successes / B"],
  ["Vital Strike", "Martial Arts 2 (hard)", "Dexterity + Martial Arts", "7", "Strength / L"],
  ["Withering Grasp", "Martial Arts 3 (soft)", "Dexterity + Martial Arts", "7", "Strength / B + disarm"]
])}
${ul([
  "<b>#1</b> Resisted: your Dexterity + Martial Arts against the attacker's Dexterity + Brawl, Melee or Martial Arts. Winning turns the attack aside and lets you throw him.",
  "<b>#2</b> Each success cancels one attack success; if you beat the attacker outright, he rolls Dexterity (difficulty 8) or takes his own Strength in bashing.",
  "<b>#3</b> As the bare-handed Disarm above.",
  "<b>#4</b> With 3+ successes, the target rolls Stamina (difficulty 8) or is stunned next turn.",
  "<b>#5</b> If your Dexterity + Martial Arts pool is at least the foe's Dexterity, he is thrown up to a yard per success.",
  "Thunder Kick can be used only once every five turns."
])}
<h2>Do special techniques (M20 pp. 427-431, 448)</h2>
<p>For Akashic Do (the chart lists a minimum of two dots in Do and four techniques at most).</p>
${t(["Technique", "Traits", "Difficulty", "Damage"], [
  ["Arrow Cutting", "Dexterity + Do", "7 / 9", "Deflect / Weapon"],
  ["Hurricane Throw", "Dexterity + Do", "8", "Strength +3 + successes / B"],
  ["Iron Shirt", "N/A", "6", "+1 soak die per dot of Do"],
  ["Kiaijutsu", "Special", "7 / N/A / 8", "Special"],
  ["Plum Blossom", "Dexterity + Do", "6", "Leaps"],
  ["Soft Fist", "Dexterity + Do", "7", "Attacker's Strength + weapon + successes"],
  ["10,000 Weapons", "Dexterity + Do", "N/A", "1 die per dot of Do / B; Weapon / L; or Weapon +1 / L"],
  ["Typhoon Kick", "Dexterity + Do", "8", "Strength +5 + successes"],
  ["Weapon Art", "as per attack", "N/A", "Special"]
])}
${ul([
  "<b>Do in general:</b> Do users may also use general and Martial Arts maneuvers (one dot of Do per dot of Martial Arts the maneuver needs), choosing bashing or lethal; never Dirty Fighting. General maneuvers get -1 difficulty.",
  "<b>Arrow Cutting:</b> difficulty 7 knocks aside an arrow-speed missile (not bullets); 9 catches it to throw back next action.",
  "<b>Iron Shirt:</b> adds Do to soak, but not against lethal (unless Cinematic Damage). A blow that exceeds Stamina still does at least one level.",
  "<b>Kiaijutsu</b> (once per combat): Stamina + Do (7) for +1 Stamina per success for three turns; or Manipulation + Do (target's Willpower +3) to frighten, +1 to the target's next difficulty per success (max +3); or Charisma + Do (8), adding successes to the next Expression, Leadership, Intimidation or performance roll.",
  "<b>Plum Blossom:</b> double jumping distance, or bound from object to object for a turn (plus a turn per two successes). Attacking from a leap: +1 difficulty, +2 damage dice.",
  "<b>Soft Fist:</b> beat the attacker's successes to redirect his blow; extra dice for successes beyond what was needed.",
  "<b>10,000 Weapons:</b> any object does 1 bashing die per dot of Do; a bashing weapon does lethal; a lethal weapon gets +1 die.",
  "<b>Typhoon Kick:</b> once every five turns; bashing or lethal by choice. Against a solid object, or a target that soaks it all, soak or take half the damage yourself.",
  "<b>Weapon Art:</b> one familiar weapon per dot of Melee; -1 difficulty with them, bashing weapons may do lethal, and Arrow Cutting works with them. Needs Dexterity + Do at least equal to Dexterity + Melee."
])}
<h2>Do, the Akashic Way (M20 pp. 292-293, 426-430)</h2>
<p>Add Do to a character as a secondary Talent named <b>Do</b>. The attack window then offers:</p>
<ul><li><b>Roll Do</b> instead of the weapon's Ability for unarmed attacks. Do maneuvers use Do and Martial Arts maneuvers use Martial Arts, until Do is higher; then Do is used for all of them.</li>
<li><b>Precision:</b> general combat maneuvers (a punch, a kick, a grapple) are at -1 difficulty.</li>
<li><b>Lethal blows:</b> unarmed hits deal lethal damage, or bashing if the Akashic pulls the blow (decided before the roll).</li>
<li><b>Hardened defence:</b> an unarmed Do practitioner can block lethal Brawl and Melee blows. Bullets still need special techniques.</li>
<li><b>A martial focus:</b> no fast-casting penalty when casting magick in a fight.</li></ul>
<p>Limits: a starting character has at most 2 dots (Akashics only; the "masters-level" option in System Settings lifts this), and each dot of Do needs two dots in the Abilities of the eight limbs. The sheet warns when Do outruns them. Special techniques: one per dot of Do after the first.</p>`;

/* -------------------------------------------- */
/*  5. Weapons and armor                        */
/* -------------------------------------------- */
const weapons = `<p>Weapon and armour statistics from the Combat System Charts (M20 pp. 447-454). Damage types: B = bashing, L = lethal, A = aggravated. Concealment: P = pocket, J = jacket, T = trenchcoat, N = can't be hidden.</p>
<h2>Melee weapons (M20 pp. 450-451)</h2>
<p>Roll Dexterity + Melee at the listed difficulty; damage is the listed dice.</p>
${t(["Weapon", "Difficulty", "Damage / Type", "Conceal", "Notes"], [
  ["<b>Axes</b>", "", "", "", ""],
  ["Hatchet", "6", "Strength +1 / L", "J", ""],
  ["Tomahawk", "6", "Strength +2 / L", "J", ""],
  ["Axe", "7", "Strength +3 / L", "N", ""],
  ["Great Axe", "7", "Strength +6 / L", "N", "#1"],
  ["Polearm", "7", "Strength +3 / L", "N", "#2"],
  ["<b>Blades</b>", "", "", "", ""],
  ["Stiletto", "4", "Strength +1 / L", "P", "#3"],
  ["Knife", "4", "Strength +1 / L", "P", ""],
  ["Short Sword", "5", "Strength +2 / L", "J", ""],
  ["Sword", "6", "Strength +2 / L", "T", ""],
  ["Katana", "6", "Strength +3 / L", "T", "#4"],
  ["Great Sword", "5", "Strength +6 / L", "N", "#1"],
  ["Sai", "5", "Strength +1 / L", "J", "#5, #6"],
  ["Hook Sword(s)", "7", "Strength +3 / L", "T", "used as a pair; #2, #5, #6"],
  ["<b>Clubbing weapons</b>", "", "", "", ""],
  ["Riot Baton", "5", "Strength +1 / B", "T", ""],
  ["Baseball Bat", "5", "Strength +2 / B", "T", ""],
  ["Crowbar", "6", "Strength +1 / L", "J", ""],
  ["Staff", "6", "Strength +1 / B", "N", ""],
  ["Iron Staff", "7", "Strength +3 / L", "N", "#1"],
  ["Mace", "6", "Strength +2 / L", "N", ""],
  ["Nunchaku", "7", "Strength +2 / B", "T", "#5, #7"],
  ["Spiked Club", "6", "Strength +2 / L", "T", ""],
  ["Huge Spiked Club", "7", "Strength +4 / L", "N", "#1"],
  ["<b>Fist-extension weapons</b>", "", "", "", ""],
  ["Sap", "4", "Strength +1 / B", "P", ""],
  ["Brass Knuckles", "6", "Strength / L", "P", ""],
  ["Spiked Gauntlet", "6", "Strength +1 / L", "J", ""],
  ["Hand Claws (small)", "6", "Strength +1 / L", "P", ""],
  ["Hand Claws (large)", "6", "Strength +2 / L", "P", ""],
  ["Katar", "6", "Strength +2 (type not printed)", "J", "#3, #5"],
  ["War Fan", "5", "Strength +2 / L", "J", "#5, #7"],
  ["Wind and Fire Wheel", "6", "Strength +3 / L", "N", "#6"],
  ["<b>Improvised weapons</b>", "", "", "", ""],
  ["Broken Bottle", "6", "Strength +1 / L", "P", "#8"],
  ["Chair", "7", "Strength +2 / B", "N", ""],
  ["Chainsaw", "8", "Strength +7 / L", "N", "#9"],
  ["Table", "8", "Strength +3 / B", "N", "#1"],
  ["<b>Whips and chains</b> (#10)", "", "", "", ""],
  ["Chain", "5", "Strength / B", "J", ""],
  ["Chain Whip", "6", "Strength +1 / L", "J", ""],
  ["Kusarigama", "7", "Strength +3 / B", "T", "#2, #6"],
  ["Manriki-Gusari", "7", "Strength +2 / L", "T", "#2, #6"],
  ["Flogger", "6", "Strength +1 / B", "(not printed)", ""],
  ["Barbed Cat", "6", "Strength / L", "J", ""],
  ["Whip", "6", "Strength / L", "J", ""],
  ["Bullwhip", "7", "Strength +1 / L", "J", ""]
])}
${ul([
  "<b>#1</b> Two-handed and very heavy: Strength 3 or more to use.",
  "<b>#2</b> Meant for two hands: +2 difficulty one-handed.",
  "<b>#3</b> Ignores up to three points of armour.",
  "<b>#4</b> Two-handed grip adds one damage die.",
  "<b>#5</b> +1 die when blocking with it.",
  "<b>#6</b> +2 dice on disarm attempts.",
  "<b>#7</b> Opponents block it at +1 difficulty.",
  "<b>#8</b> Falls apart after three uses.",
  "<b>#9</b> A botch hits the user.",
  "<b>#10</b> Can tangle a limb at +1 difficulty."
])}
<h2>Ranged weapons (M20 pp. 452-453)</h2>
<p>Roll Dexterity + Firearms (Archery for bows). <b>Range</b> in yards: within it, difficulty 6; up to double, 8; within 2 yards, 4. <b>Rate</b> is the most shots (or three-round bursts) per turn. <b>Clip</b> "+1" means a round can also sit in the chamber. All firearm and bow damage is lethal unless noted.</p>
${t(["Weapon", "Damage", "Range", "Rate", "Clip", "Conceal", "Notes"], [
  ["<b>Conventional guns</b>", "", "", "", "", "", ""],
  ["Revolver, Lt. (SW M640, .38 Special)", "4", "12", "3", "6", "P", ""],
  ["Revolver, Hvy. (Colt Anaconda, .44 Magnum)", "6", "35", "2", "6", "J", ""],
  ["Semi-Automatic Pistol, Lt. (Glock 17, 9mm)", "4", "20", "4", "17+1", "P", ""],
  ["Semi-Automatic Pistol, Hvy. (IMI Desert Eagle, .50 AE)", "5", "30", "3", "7+1", "J", ""],
  ["Rifle (Remington M-700, 30.06)", "8", "200", "1", "5+1", "N", ""],
  ["SMG, Small (Ingram Mac-10, 9mm)", "4", "25", "3", "30+1", "J", "#1"],
  ["SMG, Large (HK MP-5, 9mm)", "4", "50", "3", "30+1", "T", "#1"],
  ["Assault Rifle (AK-47, 7.62x39mm)", "7", "150", "3", "42+1", "N", "#1"],
  ["Shotgun, Sawed Off (Winchester Model 24, 12 Gauge)", "8", "10", "2", "2", "J", ""],
  ["Shotgun (Ithaca M-37, 12 Gauge)", "8", "20", "1", "5+1", "T", ""],
  ["Shotgun, Semi-Automatic (Benelli M4, 12 Gauge)", "8", "25", "3", "6+1", "T", ""],
  ["Shotgun, Assault (MPS AA-12, 12 Gauge)", "8", "50", "3", "32+1", "N", "#1"],
  ["<b>Technocracy sidearms</b> (#2)", "", "", "", "", "", ""],
  ["Biggs X-5 Model R Protector", "5", "40", "4", "12", "J", "#3"],
  ["Biggs X-5 Model A Protector", "5", "40", "4", "12+1", "J", "#1"],
  ["Biggs Mjollner Mk. IV", "10", "100", "1", "10", "T", "#4"],
  ["Castle-Graves WW-3", "8", "200", "3", "50+1", "N", "#1"],
  ["Bolan Mk.13 Weapons System", "(see #5)", "", "", "", "", "#1, #5"],
  ["HIT Mark Chain-Gun", "8", "150", "3", "200", "N", "#1"],
  ["<b>Bows</b> (#6)", "", "", "", "", "", ""],
  ["Short Bow", "4", "60", "1", "1", "N", ""],
  ["Hunting Bow", "5", "100", "1", "1", "N", ""],
  ["Long Bow", "5", "120", "1", "1", "N", ""],
  ["Crossbow, Commando", "3", "20", "1", "1", "J", "#7"],
  ["Crossbow", "5", "90", "1", "1", "T", ""],
  ["Crossbow, Hvy.", "6", "100", "1", "1", "N", ""],
  ["<b>Non-lethal</b>", "", "", "", "", "", ""],
  ["Taser", "5", "5", "1", "1", "P", "#8"],
  ["Tear Gas", "3", "3", "1", "5", "P", "#8"],
  ["Pacification Spray", "5", "3", "1", "5", "P", "#8"],
  ["<b>Military weapons</b> (#9)", "", "", "", "", "", ""],
  [".30 Caliber Machine Gun", "12", "800", "5", "100", "N", "#1"],
  [".50 Caliber Machine Gun", "16", "1000", "5", "200", "N", "#1, #10"],
  ["30 mm Cannon", "15", "1200", "8", "100", "N", "#1, #11"],
  ["M-79 Grenade Launcher", "6", "400", "1", "1", "N", "#12"],
  ["M-19 Grenade Launcher", "8", "600", "2", "1", "N", "#10, #12"],
  ["Flamethrower", "3 levels / turn, fire", "60", "1", "5", "N", "#12"],
  ["Rocket Launcher", "12-16", "500+", "1", "1", "N", "#12"]
])}
${ul([
  "<b>#1</b> Can fire full-auto, three-round bursts and strafe.",
  "<b>#2</b> Laser sights on all but the chain-gun; Sleepers can fire them, but the Technocracy hands them out only to its Extraordinary Citizens and above.",
  "<b>#3</b> A revolver that can pick which loaded round to chamber. Both Biggs X-5 models are composite and slip past metal detectors.",
  "<b>#4</b> Prone to jam on a failed roll in unEnlightened hands, so seldom issued to them.",
  "<b>#5</b> Main barrel works as an assault rifle (as the AK-47, 50-shot clip) or an auto-shotgun (as the AA-12, 20-shot clip), with an under-barrel grenade launcher (six-shot magazine) and laser sight. Needs Strength 3; little recoil.",
  "<b>#6</b> Bows: nocking and drawing is an automatic action; crossbows need two automatic actions to reload. Archery 3+ lets a bowman nock, draw and loose as one action (not with a crossbow).",
  "<b>#7</b> Folds away; one turn to unfold, then one action to load.",
  "<b>#8</b> Bashing, and successes add no extra damage. Tear gas and pacification spray also cost the target two dice for one turn per success.",
  "<b>#9</b> Needs a Heavy Weapons specialty in Firearms (and in the U.S. a Class C licence).",
  "<b>#10</b> Too heavy to carry; vehicle-mounted.",
  "<b>#11</b> Not normally portable (some HIT Marks and heavy cyborgs carry one). Halves armour.",
  "<b>#12</b> See Explosives (Hazards page)."
])}
<h2>Thrown weapons (M20 p. 453)</h2>
<p>Roll Dexterity + Athletics.</p>
${t(["Weapon", "Difficulty", "Damage / Type", "Conceal"], [["Knife", "6", "Strength / L", "P"], ["Shuriken", "7", "3 / L", "P"], ["Spear", "6", "Strength +1 / L", "N"], ["Stone", "5", "Strength / B", "varies"], ["Stone, Large", "5", "Strength +3 / B", "N"], ["Tomahawk", "6", "Strength +1 / L", "J"]])}
<h2>Special ammunition (M20 p. 454)</h2>
<p>Unusual rounds and what they do differently.</p>
${t(["Type", "Damage", "Effect"], [
  ["Ectoplasmic Disruptors", "5 / A", "aggravated burst against spirits and vampires; ordinary damage to other physical beings"],
  ["Explosive Shells", "6 / L", "small grenades: six dice on target, one die less per yard from impact (down to -6); shotguns and Technocratic guns only"],
  ["Flechettes", "7 / L", "darts: modern body armour protects 2 less, but old heavy armour counts double; shotguns and Technocratic guns only"],
  ["Incendiary Rounds", "4 / A", "phosphorus; burn for two dice of aggravated damage the turn after the hit; set flammables alight"],
  ["Rubber Bullets", "B", "the gun's normal damage, but bashing"],
  ["Taser Bullets", "5 / B", "5 levels of bashing for two turns; Technocratic ammo"],
  ["Tear Gas Rounds", "B", "a cloud of tear gas about 2 m across (see Toxins); shotguns and Technocratic guns only"],
  ["Teflon Bullets", "L", "the gun's normal damage; armour protects 1 less"]
])}
<h2>Armor and shields (M20 pp. 416, 447)</h2>
<p>Armour adds its rating to soak dice and lets a human soak lethal (and some aggravated, like fangs, but not fire or Life magick). The penalty comes off Dexterity-based pools. For shields, the rating is protection against missiles / added difficulty for a melee attacker.</p>
${t(["Armor", "Rating", "Dexterity penalty", "What it is"], [
  ["Tough Hide", "1-3", "0", "thick or armoured skin: animals, Bygones, constructs, shapechanged mages"],
  ["Cybernetic Armor", "1-4", "0", "built into the body (Enhancement Background)"],
  ["Reinforced Clothing", "1-2", "0", "padded, stiffened or mesh-lined clothes"],
  ["Enhanced Clothing", "1-5", "0", "ordinary-looking clothes strengthened with Matter"],
  ["Biker Jacket", "1", "-1", "heavy, practical leather"],
  ["Leather Duster", "2", "-2", ""],
  ["Cosplay Mail", "2", "-1", "modern costume armour"],
  ["Chainmail", "4", "-2", "real battle mail, heavier than costume mail"],
  ["Steel Breastplate", "3", "-2", ""],
  ["Full Plate", "5", "-2", "jointed knight's armour"],
  ["Kevlar Vest", "3", "-1", ""],
  ["Flak Vest", "4", "-2", ""],
  ["Riot Suit", "4", "-2", "heavy police armour"],
  ["Military Armor", "5", "-2", "full modern combat armour"],
  ["Alanson Hardsuit", "7", "-2", "Technocratic full-body hypertech armour (see p. 656)"],
  ["<b>Shields</b>", "", "", ""],
  ["Trash Can Lid", "3 / +1", "0", ""],
  ["Wooden Shield", "2 / +2", "-1", "reenactment or jousting shield"],
  ["Metal Shield", "4 / +2", "-2", "reenactment or jousting shield"],
  ["Riot Shield", "5 / +2", "-1", "police Plexiglas or windowed metal shield"]
])}`;

/* -------------------------------------------- */
/*  6. Damage, soak, health and healing         */
/* -------------------------------------------- */
const health = `<p>Damage types, soaking, wound penalties and recovery. Chapter Nine, Part III, and the combat rules (M20 pp. 406-409, 412-413, 446).</p>
<h2>Damage types (M20 pp. 406-408, 412)</h2>
${t(["Type", "Mark", "Typical sources", "Soak"], [
  ["<b>Bashing</b>", "/", "fists, clubs, short falls, mind attacks, most drugs", "anyone, Stamina at difficulty 6"],
  ["<b>Lethal</b>", "X", "blades, guns, long falls, electricity, deadly poisons", "only with armour (or the Cinematic Damage option)"],
  ["<b>Aggravated</b>", "*", "fire, acid, fangs and claws of monsters, radiation, Pattern-tearing magick", "only with special armour or magickal protection"]
])}
${ul([
  "Worse damage goes at the top of the Health track: a new lethal turns a / into an X; aggravated turns it into *. Whether you also add a new / below is the troupe's call (p. 412).",
  "Bashing that overflows Incapacitated starts turning boxes into X from the top; once all are X, any further damage kills (p. 406)."
])}
<h2>Soaking (M20 pp. 412-413, 445)</h2>
${ul([
  "Roll Stamina (plus armour) at difficulty 6. Each success removes one health level.",
  "<b>Cinematic Damage (optional, p. 412):</b> humans may soak lethal at difficulty 8 (the Storyteller may require Stamina 3+). Never aggravated.",
  "<b>Mind attacks:</b> soak with Willpower, not Stamina (p. 408).",
  "<b>Vulgar reality-warping attacks</b> (curses, transmutation, possession) can't be soaked without countermagick or specific protection (p. 545).",
  "<b>Spirit Rage:</b> see Spirit combat on the Combat page."
])}
<h2>The Health chart (M20 pp. 406, 446)</h2>
<p>Wound penalties come off every dice pool except Avatar, soak and Arete rolls.</p>
${t(["Health level", "Dice pool penalty", "Movement"], [
  ["Bruised", "0", "no limit; just sore"],
  ["Hurt", "-1", "no real limit"],
  ["Injured", "-1", "half normal movement"],
  ["Wounded", "-2", "no running; walking only"],
  ["Mauled", "-2", "hobble at most 3 yards per turn"],
  ["Crippled", "-5", "crawl 1 yard per turn"],
  ["Incapacitated", "N/A", "unconscious; cannot move"],
  ["Dead", "N/A", "dead"]
])}
<h2>Healing times (M20 pp. 406, 446)</h2>
<p>Time to recover each level with rest and basic care. Times add up: three lethal levels (Bruised, Hurt, Injured) take 1 day + 3 days + 1 week.</p>
${t(["Health level", "Bashing", "Lethal and aggravated"], [
  ["Bruised", "One hour", "One day"],
  ["Hurt", "One hour", "Three days"],
  ["Injured", "One hour", "One week"],
  ["Wounded", "One hour", "One month"],
  ["Mauled", "Three hours", "Two months"],
  ["Crippled", "Six hours", "Three months"],
  ["Incapacitated", "12 hours", "Five months"]
])}
${ul([
  "<b>Getting worse:</b> untreated lethal wounds below Hurt drop one level a day until stabilized with Intelligence + Medicine; past Incapacitated, the character dies (p. 407).",
  "<b>Treatment needed (p. 408):</b> someone with Medicine 2+ must treat bashing at Wounded or worse, and lethal or aggravated at Injured or worse; otherwise the harm lingers until Life 3 magick fixes it.",
  "<b>Good care:</b> top facilities can make healing one (at best two) rows faster (p. 408).",
  "<b>Aggravated damage</b> heals like lethal but can't be patched with first aid; healing it with Life 3 is vulgar and costs 1 Quintessence per level (pp. 407, 409).",
  "<b>Scars:</b> lethal wounds reaching Mauled or worse may leave lasting marks (p. 407)."
])}
<h2>Patch 'Em Up (optional rule, M20 p. 409)</h2>
<p>Battlefield first aid that gets fighters back up, at a price later.</p>
${ul([
  "Medic needs Medicine 3+ and gear: Wits + Medicine, difficulty 8; each success patches one level of lethal damage.",
  "After the story the patient needs at least two months to recover, doubling with each patch-up in the same story (2, 4, 8 months...).",
  "A patched character stays at -1 on everything except Arete and soak.",
  "Not for Stamina 1-2, nor for anyone at Crippled or Incapacitated. At most one patch-up per dot of the patient's Stamina.",
  "A botch makes the patient one level worse. The Storyteller may call for Stamina (difficulty 8) after each patch-up; failure brings a lasting Flaw."
])}
<h2>Things Man Was Not Meant to Know (optional rule, M20 p. 407)</h2>
${t(["Who", "Roll to keep it together"], [["Mage, ordinary horror", "Willpower, difficulty 6 or 7 (or lower)"], ["Mortal, ordinary horror", "Willpower, difficulty 8 or 9"], ["Mage, truly mind-breaking horror", "at least 1 success at difficulty 8 or 9"], ["Mortal, truly mind-breaking horror", "3 or more successes at difficulty 8 or 9"]])}
<p>Failure means fainting, freezing or flight, then bad dreams that fade. A botch can lead to a Flaw, a Seeking or Quiet. Severe shocks may also do a few dice of bashing (psychic trauma, p. 408).</p>`;

/* -------------------------------------------- */
/*  7. Hazards and objects                      */
/* -------------------------------------------- */
const hazards = `<p>Fire, shocks, falls, blasts, poisons and the toughness of things. Environmental Hazards and the Combat System Charts (M20 pp. 435-442, 454-457).</p>
<h2>Fire (M20 pp. 436, 454)</h2>
<p>Fire does aggravated damage each turn. A Stamina roll against the heat's difficulty means only a minor burn that turn; a botch means a serious injury. Roll again every turn in the flames.</p>
${t(["Health levels per turn", "Size of fire"], [["One", "torch; part of the body burned"], ["Two", "bonfire; half the body burned"], ["Three", "inferno; whole body engulfed"]])}
${t(["Soak difficulty", "Heat of fire"], [["3", "candle (first-degree burns)"], ["5", "campfire (second-degree burns)"], ["7", "Bunsen burner (third-degree)"], ["8", "electrical fire"], ["9", "chemical fire"], ["10", "molten lava or metal"]])}
${ul(["Flame-resistant clothing or armour halves fire damage; metal armour gives no protection from the heat.", "Life 3 magick protects against open flame; Life 2 and Body Control don't."])}
<h2>Electrocution (M20 pp. 438-439, 454)</h2>
<p>Small battery sources do bashing; mains power, third rails and lightning do lethal.</p>
${t(["Health levels per turn", "Electrical source"], [["Two", "minor; wall socket"], ["Four", "major; security fence"], ["Six", "severe; junction box"], ["Eight", "fatal; subway rail"]])}
${ul(["The victim is stunned at least one turn per health level taken.", "Pulling free: Strength roll, difficulty 9.", "Anything touching the victim, or a conductive surface, is shocked too.", "Reaching Incapacitated this way may leave permanent harm."])}
<h2>Falling (M20 p. 439)</h2>
${ul([
  "10 to 100 feet: one die of bashing per full 10 feet.",
  "Over 100 feet: the damage is lethal; a long fall does at most 10 dice of lethal.",
  "Landing on something sharp or jagged makes it all aggravated.",
  "Armour counts only half its rating (rounded down) against falls, unless built to cushion impact."
])}
<h2>Ramming and slamming (M20 p. 439)</h2>
${ul([
  "One die of bashing per 10 feet (3 yards) of speed at impact.",
  "If the object's Durability is higher than the person's Stamina, add one automatic bashing level.",
  "Two things colliding head-on take both impact pools combined, plus one automatic success per turn they were moving.",
  "A thrown object (not self-propelled or streamlined) loses 1 die after 20 feet, 2 after 30, 3 after 50.",
  "Armour protects normally. Weapons don't use this rule."
])}
<h2>Explosions (M20 pp. 437-438, 455)</h2>
<p>Roll the Blast Power dice (per pound, or per half gallon) at difficulty 6 for concussion blasts or 4 for fireballs; each success is a health level. Everyone in the Blast Area takes the full result, minus one success per yard beyond it.</p>
${t(["Explosive", "Blast Area", "Blast Power", "Burn", "Notes"], [
  ["Toxic Gas Grenade", "4", "N/A", "No", "#1"],
  ["Concussion Grenade", "3", "8 dice", "No", "#2"],
  ["Fragmentation Grenade", "3", "12 dice", "No", ""],
  ["Molotov Cocktail", "2", "8 dice", "Yes", "#3"],
  ["IED", "3-5", "8-15 dice", "Depends", "#4"],
  ["Suicide Bomb", "4-6", "10-15 dice", "Depends", "#5"],
  ["Gasoline", "3", "2", "Yes", "#3"],
  ["Gas Tank (car)", "5", "12 dice", "Yes", "#3"],
  ["Car Bomb", "5", "20 dice", "Depends", "#4"],
  ["Truck Bomb", "20", "30 dice", "Depends", "#4"],
  ["Blasting Powder", "1", "1", "Yes", "#6"],
  ["Dynamite", "3-5", "6 dice / stick", "Yes", ""],
  ["Nitroglycerin", "4", "3", "No", "#7"],
  ["Plastique", "1-6", "1-20", "No", "#8"],
  ["Napalm", "10-50", "Special", "Yes", "#9"],
  ["Small Rocket", "3-6", "10-15 dice", "No", ""],
  ["Artillery Shell", "10", "20-30 dice", "No", ""],
  ["Nuke", "1-30 miles", "(don't ask)", "Yes", "#3"]
])}
${ul([
  "<b>Blast Area</b> is in 10-foot steps from the centre. Damage is lethal unless noted.",
  "<b>#1</b> See Toxins. <b>#2</b> Bashing. <b>#3</b> Aggravated.",
  "<b>#4</b> May be incendiary (aggravated plus fire) or shrapnel (armour counts half).",
  "<b>#5</b> Kills the bomber; also as #4.",
  "<b>#6</b> Loose powder; also a blinding flash.",
  "<b>#7</b> Unstable liquid; may go off if jolted.",
  "<b>#8</b> Can be shaped; safe until set off by a detonator.",
  "<b>#9</b> Aggravated. Roll one die for how many dice hit a person, then roll that many dice each turn for 10 turns. Water won't put it out. Each dodge success removes one die."
])}
<h3>Taking cover from a blast (M20 pp. 437-438)</h3>
${ul([
  "<b>Behind solid cover:</b> the object soaks one success per point of its Durability and Structure; if it breaks and damage remains, you take the rest plus one level of lethal from debris. A glass window adds two levels of lethal shrapnel instead of protecting.",
  "<b>Going prone</b> (Dexterity + Athletics or Acrobatics): two fewer successes against you, except from fireballs.",
  "<b>Armour</b> absorbs one level of lethal per point, but you still take the full blast as bashing. It doesn't stop fire or radiation unless made to."
])}
${t(["Difficulty to dodge the blast", "Size of explosion"], [["6", "small (grenade, Molotov cocktail)"], ["8", "large (gas tanks, small bombs, IEDs)"], ["9 (T3 for the magickal dodge)", "huge (artillery, tanker trucks, truck bombs)"]])}
<p><b>Magickal dodge (optional, p. 438):</b> with at least two dots in a suitable Sphere (Entropy, Forces, Life, Matter or Time), roll Dexterity (or Wits) + Arete as a reflexive dodge: success halves the damage, 5+ successes leave only cosmetic harm. T3 = threshold of three. Building-levelling blasts can't be dodged this way.</p>
<h2>Toxins: poison, disease and drugs (M20 pp. 442-443, 456)</h2>
<p>The Toxin Rating is the health levels inflicted (B bashing, L lethal); the difficulty is for the victim's Stamina roll to resist. Drugs and poisons strike once or twice per dose unless resisted; long diseases strike weekly or monthly. A botched drug roll is an overdose.</p>
${t(["Toxin rating", "Difficulty", "Disease", "Poison or drug"], [
  ["One", "6", "Cold (B)", "Alcohol (B), Cocaine (B), Tear Gas (cloud, B)"],
  ["Two", "7", "Chicken Pox (B), Food Poisoning (B), MRSA (L)", "Methamphetamine (B), Methanol (L)"],
  ["Three", "7", "Influenza (B); Cancer, Early (L); Pneumonia (L)", "Ptomaine (B), Tainted Water (B), Belladonna (L)"],
  ["Four", "8", "HIV (L); Leprosy (L); Cancer, Advanced (L)", "Salmonella (B), Ammonia (L), Fouled Water (B)"],
  ["Five", "8", "Severe Flu (B/L); Cholera (B); Cancer, Extensive (L)", "Bleach (L), Industrial Waste (L), Chlorine Gas (L)"],
  ["Six", "9", "Bubonic Plague (L), Anthrax (L)", "Strong Acids (L)"],
  ["Seven", "9 / T3", "Ebola (avoid as cloud, L)", "Sarin (L), Cyanide (L), Acidic Sludge (L)"]
])}
${ul([
  "This is the p. 456 chart. The p. 442 version differs a little: THC (B) at One instead of Cocaine, Tear Gas (cloud) at Three, and no Chlorine Gas.",
  "Toxic clouds harm every turn without breathing gear and can't be dodged; avoid them with protective gear or Life 2. Many chemicals work through the skin. Wind or Forces 2+ can move a cloud.",
  "Medicine eases symptoms but can't cure; Life 2 cures yourself, Life 3 someone else (p. 442)."
])}
<h3>Common drugs (M20 pp. 443-444)</h3>
${t(["Drug", "Game effect"], [
  ["Alcohol", "one bashing die per two moderate drinks (one strong drink); Stamina roll per two drinks (5-6 for weak drinks, 8-9 for hard liquor): failure is -1 die to Perception and Dexterity pools, a botch knocks you out"],
  ["Cannabis", "Willpower roll: success +1 die to Perception pools, failure -1; may cost Dexterity and Willpower dice with long use; no physical damage"],
  ["Cocaine, crack, meth, speed", "one extra action per turn; -1 die on Willpower rolls for judgement; two bashing levels at the crash (+2 per repeated dose); Stamina (6) or act rashly, botch = overdose (double damage, lethal)"],
  ["Ecstasy (MDMA)", "bonus Willpower dice, +1-2 Perception dice for about an hour; a level or two of bashing on the way down; a botched Stamina roll may mean a seizure (1-3 lethal)"],
  ["Psychedelics", "-1 to -3 dice for the trip (4-12 hours); Willpower roll for a good or bad trip"],
  ["Opiates and sedatives", "ignore one or two levels of wound penalty; -1 die per dose to Dexterity and Social pools; one bashing level per dose; unmeasured doses need Stamina (failure = stupor, botch = coma or death)"]
])}
<h2>Holding breath, drowning and suffocation (M20 pp. 440-441, 456)</h2>
${t(["Stamina", "Holding breath"], [["1", "30 seconds"], ["2", "One minute"], ["3", "Two minutes"], ["4", "Four minutes"], ["5", "Eight minutes"], ["6", "15 minutes"], ["7", "20 minutes"], ["8", "30 minutes"], ["9", "45 minutes"], ["10", "One hour"]])}
${ul([
  "Each Willpower point spent adds 30 seconds.",
  "After that: one health level per turn, automatic and unsoakable; at Incapacitated, death follows a turn later. It heals like bashing (drowning may count as lethal).",
  "<b>Resuscitation</b> (Medicine 1+, within 10 minutes of death, 30 in very cold water): Wits + Medicine at difficulty 6, +1 per five minutes after the first; past 9, add thresholds. Life 3 can revive within those minutes; later, only Life 5."
])}
<h2>Hunger, thirst and harsh weather (M20 pp. 435-436)</h2>
${ul([
  "<b>Hunger:</b> after three days per dot of Stamina, one bashing level per day without food. Willpower can delay it a day per point.",
  "<b>Thirst:</b> after one day per dot of Stamina, one lethal level per day without water. Willpower can't delay it.",
  "A Stamina roll staves either off for a day: difficulty 6, +1 per day without. Neither can be soaked. Optional: -1 die to pools (not Stamina or Arete) per day of thirst or two days of hunger.",
  "<b>Bad weather:</b> usually +1 to +3 difficulty or -1 to -3 dice. Truly dangerous conditions do one bashing level per interval (one to four times an hour) unless a Stamina roll succeeds; suitable gear adds 1-3 dice, unsuitable gear subtracts. Life 2 protects.",
  "Vacuum or crushing depth do lethal (Life 3 protects); intense radiation does aggravated."
])}
<h2>Breaking things: Durability and Structure (optional rule, M20 pp. 439-440, 456-457)</h2>
<p><b>Durability</b> is the damage an object stops (its soak); <b>Structure</b> is the damage it takes before it stops working. Over twice its Structure, it is wrecked for good. Some aggravated attacks (mystic fire, werewolf claws) may halve Durability. Damaging Effects of Entropy, Matter or Prime (maybe Life on wood and plants) cut Durability by 2; transmuting an object needs a success per point of Durability.</p>
${t(["Durability", "The material is..."], [["1", "fragile: ordinary glass, thin wood, ceramic"], ["2", "breakable: sturdy glass, plywood, crockery"], ["3", "breakable but tough: interior door, safety glass, drywall, thin metal"], ["4", "strong and rigid"], ["5", "strong and flexible"], ["6", "solid"], ["7", "solid and thick"], ["8", "solid, thick and reinforced"], ["9", "thick, solid and dense"], ["10", "exceptionally strong and dense"], ["11+", "all but impenetrable"]])}
${t(["Structure", "The object is..."], [["1", "fragile: wine glass, light bulb"], ["2-3", "easily broken: window, laptop, drywall"], ["4-5", "sturdy but complex: car engine, camera, printer"], ["6-7", "sturdy and simple: table, plank, tyre, thick door, brick wall"], ["8-9", "thick and simple: stone wall, lamppost, metal bulkhead"], ["10", "thick and reinforced: safe, bank vault, foundations"], ["11+", "built to take a beating: airliner, ship, military vehicle"]])}
<h3>Sample objects and surfaces (M20 p. 457)</h3>
<p>"Damage" is the dice the object adds to a bashing attack when used as an improvised weapon (or when someone is slammed into it).</p>
${t(["Object or surface", "Durability", "Structure", "Damage", "Notes"], [
  ["<b>Barriers</b>", "", "", "", ""],
  ["Window", "1-3", "1-3", "1", "#1"], ["Plexiglas", "3-5", "5", "2", ""], ["Screen Door", "2", "2", "N/A", ""], ["Flimsy Door", "1", "5", "1", ""],
  ["Thick Door", "2-4", "5-7", "2", ""], ["Metal Door", "3-5", "6-8", "4", ""], ["Vault Door", "10", "10-18", "8", ""], ["Drywall", "3", "2-4", "1", "#2"],
  ["Wooden Wall", "3-5", "6-8", "2", "#2"], ["Brick Wall", "6-8", "6-8", "3", "#2"], ["Stone Wall", "6-9", "8-9", "3", "#2"], ["Steel Wall", "7-10", "8-15", "4", "#2"],
  ["Chain Link Fence", "2", "6", "1", "#2"], ["Wooden Fence", "2-4", "3-6", "2", "#2"], ["Metal Fence", "3-4", "7-10", "3", "#2"],
  ["<b>Furniture</b>", "", "", "", ""],
  ["Chair", "3-4", "4-6", "1-2", ""], ["Coffin", "2", "7", "2", ""], ["Computer", "1-3", "2-4", "1-2", ""], ["Couch", "3", "7", "3", ""], ["Lamp", "1-2", "2-3", "1", ""],
  ["Shelving Unit", "3-4", "6-7", "2", ""], ["Table / Desk", "2-4", "4-6", "2-3", ""], ["TV", "2", "2", "2", ""],
  ["<b>Street objects</b>", "", "", "", ""],
  ["Mailbox", "2-3", "2-6", "1-2", ""], ["Manhole Cover", "4", "6", "3", ""], ["Metal Bars", "4-8", "6-7", "2", ""], ["Street Light", "5", "8-9", "3", ""], ["Tree", "5-10", "10+", "3-5", "#3"]
])}
${ul(["<b>#1</b> Lethal if the glass is broken first; double for heavy glass.", "<b>#2</b> Being hit with a piece of it, or slammed into it.", "<b>#3</b> Varies a great deal with the tree."])}`;

/* -------------------------------------------- */
/*  8. Vehicles and technology                  */
/* -------------------------------------------- */
const vehicles = `<p>Vehicle statistics and the rules for crashes, chases and repairs. Part V: The Technological World (M20 pp. 458-464).</p>
<h2>Vehicle Traits (M20 p. 458)</h2>
${ul([
  "<b>Safe speed:</b> each 10 MPH over it adds +1 to driving difficulties. <b>Max speed</b> is the top speed (MPH).",
  "<b>Maneuverability:</b> the largest dice pool a driver can use with this vehicle.",
  "<b>Crew</b> needed to run it, plus passengers it carries.",
  "<b>Durability:</b> damage that bounces off the body; <b>Structure:</b> damage it takes before it stops working."
])}
<h2>Driving, crashes and gunfire (M20 pp. 459)</h2>
${ul([
  "<b>Stunt driving:</b> Dexterity + Drive (or Pilot, Jetpack...), difficulty 4 and up; capped by Maneuverability. Don't botch.",
  "<b>Ramming a person:</b> the vehicle's Durability in bashing dice, +1 die per 10 MPH, + the class's mass dice (cars +1, trucks +3, military +5).",
  "<b>Passengers in a crash:</b> take the damage minus the vehicle's Durability; half that if belted in.",
  "<b>Shooting from a moving vehicle:</b> -1 at low speed to -3 at high speed, more on rough ground.",
  "<b>Shooting at passengers:</b> the vehicle protects them unless the shooter gets 4+ successes; a shot through a window is +3 difficulty (+5 or more for small ones). Heavy weapons that beat the Durability may hit someone inside.",
  "<b>Shooting the fuel tank:</b> at least 3 successes to hit and 6+ health levels of damage; a car then explodes for about 12 dice of flaming aggravated damage."
])}
<h2>Minimum skill (optional rule, M20 p. 459)</h2>
${ul(["Car: Drive 1. Truck class: Drive 3.", "Bicycle: Athletics 1. Unicycle: Dexterity 3. Motorcycle: Drive 3 (or a Motorcycles specialty)."])}
<h2>Wheeled street vehicles (M20 p. 460)</h2>
<p>Speeds in MPH. Weapons notes are under the table.</p>
${t(["Vehicle", "Safe speed", "Max speed", "Maneuver", "Crew", "Durability", "Structure", "Weapons"], [
  ["<b>Cycles</b> (Durability does not protect the rider)", "", "", "", "", "", "", ""],
  ["Unicycle", "1 x Strength", "3 x Strength", "5", "1", "1", "3", "N/A"],
  ["Mountain Bike", "3 x Strength", "8 x Strength", "5", "1", "2", "4", "N/A"],
  ["Racing Bike", "4 x Strength", "10 x Strength", "6", "1", "2", "3", "N/A"],
  ["Dirt Bike (Motorcycle)", "50", "80", "9", "1", "4", "4", "N/A"],
  ["Light Motorcycle", "75", "130", "8", "1", "2", "3", "N/A"],
  ["Touring Motorcycle", "90", "170", "5", "1 (1 pass.)", "4", "4", "N/A"],
  ["Crotch Rocket", "100", "200", "7", "1", "2", "3", "N/A"],
  ["Badass Hypercycle", "120", "250", "7", "1", "5", "5", "#1"],
  ["ATV", "30", "70", "5", "1", "3", "5", "N/A"],
  ["<b>Cars</b> (mass adds +1 die of impact damage)", "", "", "", "", "", "", ""],
  ["Jeep", "60", "80", "6", "1 (4 pass.)", "4", "6", "#2"],
  ["Compact Car", "70", "130", "6", "1 (1 pass.)", "3", "3", "N/A"],
  ["Midsize Sedan", "70", "120", "5", "1 (3 pass.)", "3", "4", "N/A"],
  ["Station Wagon", "80", "120", "4", "1 (5 pass.)", "3", "5", "N/A"],
  ["Sports Car", "130", "200", "9", "1 (1 pass.)", "3", "4", "N/A"],
  ["Street Racer", "70", "240", "8", "1 (1 pass.)", "4", "4", "N/A"],
  ["Cop Car", "80", "200", "7", "1 (3 pass.)", "5", "5", "N/A"],
  ["Police Interceptor", "100", "250", "8", "1 (3 pass.)", "5", "5", "N/A"],
  ["Bond Q Division Supercar", "100", "250", "10", "1 (1 pass.)", "6", "5", "#2"],
  ["<b>Trucks</b> (mass adds +3 dice of impact damage; +3 protection to passengers)", "", "", "", "", "", "", ""],
  ["Limo", "70", "110", "4", "1 (5 pass.)", "4", "6", "N/A"],
  ["Armored Limo", "70", "100", "4", "1 (5 pass.)", "8", "6", "#2"],
  ["Stretch Car", "80", "100", "3", "1 (5-7 pass.)", "3", "5", "N/A"],
  ["Pickup Truck", "70", "110", "5-7", "1 (1-4 pass.)", "3", "6", "N/A"],
  ["SUV / Van", "60", "120", "6", "1 (3-7 pass.)", "4", "7", "N/A"],
  ["Armored Supervan", "50", "100", "5", "1 (3 pass.)", "10", "10", "N/A"],
  ["Off-Road Truck", "60", "90", "5", "1 (1-3 pass.)", "4", "7", "N/A"],
  ["Hummer", "80", "120", "5", "1 (1-5 pass.)", "5", "8", "#2"],
  ["Armored Car", "60", "80", "4", "1 (1-5 pass.)", "10", "10", "N/A"],
  ["RV", "60", "80", "3", "1 (1-5 pass.)", "3", "8", "N/A"],
  ["Bus", "60", "100", "3", "1 (20+ pass.)", "4", "8", "N/A"],
  ["Large Truck", "60", "110", "4-5", "1 (1 pass.)", "4", "6", "N/A"],
  ["Heavy Truck", "60", "100", "4", "1 (5+ pass.)", "6", "8", "N/A"],
  ["18-Wheeler", "70", "110", "4", "1 (1 pass.)", "5", "8", "N/A"]
])}
${ul([
  "<b>#1</b> Any two of: twin .30 caliber machine guns (Difficulty 6, Damage 12, Rate 5, Range 800 yards, 100 shots); oil slick jet (Difficulty 4, -6 to pursuers' Drive, 4 shots); smoke screen jet (Difficulty 4, -4 to pursuers' Perception and Drive, 4 shots); six rockets (Difficulty 8, Damage 15, Rate 1, Range 3000 yards, 1 shot); one 30 mm cannon (Difficulty 7, Damage 15, Rate 8, Range 1200 yards, 50 shots).",
  "<b>#2</b> Civilian versions are unarmed. Military versions mount one of: twin .30 caliber machine guns (as above); a 30 mm cannon (as above); a .50 caliber machine gun (Difficulty 7, Damage 12, Rate 5, Range 1000 yards, 200 shots); an M-19 grenade launcher (Difficulty 6, damage as grenade, Rate 1, Range 400 yards, 1 shot); a TOW rocket (Difficulty 6, Damage 16, Rate 1, Range 2500 yards, 1 shot)."
])}
<h2>Military vehicles (M20 p. 461)</h2>
<p>Need Drive 3 plus a specialty; mass adds +5 impact dice; Durability fully protects passengers.</p>
${t(["Vehicle", "Safe speed", "Max speed", "Maneuver", "Crew", "Durability", "Structure", "Weapons"], [
  ["APC", "30", "60", "4", "2 (11 pass.)", "12", "15", "as #2 above"],
  ["Riot Tank", "30", "50", "3", "2", "10", "15", "two M-19 grenade launchers (gas), two .30 caliber machine guns, a ram; can be sealed"],
  ["Light Tank", "20", "30 (on road)", "2", "4", "18 (front) / 15 (sides)", "18", "105 mm cannon (Difficulty 7, Damage 20, Rate 1, Range 1200 yards, 1 shot), two .50 caliber machine guns, two grenade launchers; can be sealed"],
  ["Heavy Tank", "30", "50 (on road)", "2", "4", "22 (front) / 20 (sides)", "25", "120 mm cannon (Difficulty 7, Damage 30, Rate 1, Range 2000 yards, 1 shot), three .50 caliber machine guns, four grenade launchers; can be sealed"]
])}
<h2>Aircraft (M20 p. 462)</h2>
<p>Need Pilot (military aircraft: Pilot 3 plus a specialty). Durability protects passengers except where noted.</p>
${t(["Vehicle", "Safe speed", "Max speed", "Maneuver", "Crew", "Durability", "Structure", "Weapons"], [
  ["Hot Air Balloon", "Wind", "Wind", "0", "1 (3 pass.)", "4", "4", "N/A"],
  ["<b>Jetpacks</b> (need the Jetpack Skill; Durability does not protect; technomagickal)", "", "", "", "", "", "", ""],
  ["Jetpack", "100", "250", "10", "1", "4", "4", "N/A"],
  ["Ornithopter", "120", "200", "10", "1", "4", "2", "N/A"],
  ["<b>Helicopters</b> (Pilot + Helicopter specialty; gyrocopter offers no protection)", "", "", "", "", "", "", ""],
  ["Gyrocopter", "70", "150", "5", "1", "3", "3", "N/A"],
  ["News Copter", "140", "220", "6", "1 (1 pass.)", "4", "6", "N/A"],
  ["Large Helicopter", "150", "250", "6", "2 (4 pass.)", "5", "6", "N/A"],
  ["Attack Chopper", "180", "280", "9", "3", "12", "10", "30 mm cannon, 16 TOW missiles, 16 rockets"],
  ["Military Utility Helicopter", "180", "280", "7", "3 (10 pass.)", "8", "10", "two .30 caliber machine guns; or two 30 mm cannons; or six rockets and two .30 caliber machine guns"],
  ["Black Helicopter", "200", "400", "10", "2", "13", "13", "two .30 caliber machine guns, two 30 mm cannons, 12 rockets, 16 TOW missiles; stealth (Arcane 5 except to Technocrats; Perception 6 to hear); Technocratic crew"],
  ["<b>Small planes</b> (Pilot; military jets need the Fighter Jet specialty)", "", "", "", "", "", "", ""],
  ["Small Prop", "110", "170", "5", "1 (3 pass.)", "5", "6", "N/A"],
  ["Medium Prop", "180", "230", "4", "2 (10 pass.)", "6", "8", "N/A"],
  ["Large Prop", "300", "400", "3", "2 (50 pass.)", "6", "10", "N/A"],
  ["Lear Jet", "350", "450", "4", "2 (20 pass.)", "8", "15", "N/A"],
  ["Fighter Jet", "Mach 2", "Mach 2.5", "7", "1", "8", "15", "20 mm cannon (Difficulty 7, Damage 15, Rate 3, Range 1000 yards, 100 shots); four Sidewinder missiles (Difficulty 8, Damage 15, Rate 2, range many miles); six Sparrow missiles (Difficulty 8, Damage 20, Rate 2, Range 30 miles); 14 smart bombs of 250 lb. (Difficulty 6, Damage 40)"]
])}
<h2>Modification and repair (M20 p. 463)</h2>
<p>Extended rolls of a fitting Attribute + Ability (Computer, Crafts, Hypertech, Science, Technology); each roll is an hour or two. A good workshop gives -1 to -3; no proper tools, +1 to +3.</p>
${t(["Job", "Difficulty", "Successes"], [
  ["Diagnostics", "6", "5"], ["Routine Maintenance", "4", "2"], ["Simple Repair", "4", "3"], ["Major Repair", "7", "10"], ["Extensive Repair", "7", "20"],
  ["Fitting New Part", "6", "10"], ["Security Override #1", "8", "3"], ["System Overhaul", "7", "15"], ["Minor Modification", "7", "5"], ["Major Modification", "8", "15"],
  ["New Capabilities", "8", "20"], ["Hotwiring #1", "5", "3"], ["Strip-n-Chop #1", "6", "15"], ["Electronic Malfunction", "5", "5"], ["Technical Glitch", "9", "2"],
  ["<b>Jury-Rig</b> (add to the job)", "+1", "+2"], ["<b>Quick-n-Dirty</b> (add to the job)", "+2", "+3"], ["<b>On the Fly</b> (add to the job)", "+3", "+5"]
])}
<p><b>#1</b> Wits + Streetwise at +2 difficulty also works. Jury-rigged improvements only last a scene or two before they start breaking down.</p>
<h2>Quality of device (M20 p. 463)</h2>
<p>Better-made things are harder to improve.</p>
${t(["Device is...", "Difficulty modifier"], [["Junk", "-2"], ["Cheap / poorly made", "-1"], ["Average commercial quality", "+0"], ["Expensive / high quality", "+2"], ["Custom made", "+3"], ["Cutting-edge prototype", "+4"]])}
<h2>Invention (M20 p. 463)</h2>
${t(["Invention", "Difficulty", "Successes"], [["Moderate improvement on an existing device", "8", "5"], ["Significant improvement on an existing device", "9", "10"], ["Brand-new device on new or unusual principles", "10", "20"]])}
<p><b>Enhancing with magick (p. 464):</b> a coincidental Arete roll with Matter, Prime or another Sphere; each success after the first adds a point of Durability or Structure, or one damage die per two successes.</p>`;

/* -------------------------------------------- */
/*  9. Magick charts                            */
/* -------------------------------------------- */
const magick = `<p>The magick charts not already on the Successes and Casting in brief pages (those cover feats, damage and duration, Correspondence ranges, teleporting, damage types and Paradox from a botch). From the Magickal Reference Charts and the rules for results and Paradox (M20 pp. 501-510, 543-551) and the Storyteller's Screen.</p>
<h2>Magickal difficulty modifiers (M20 p. 503)</h2>
<p>Situations that make an Effect easier or harder.</p>
${t(["Activity", "Difficulty modifier"], [
  ["<b>Tools and rituals</b>", ""],
  ["Using a personalized instrument", "-1"],
  ["Using a unique instrument", "-1"],
  ["Using a unique and specialized instrument", "-2 (total)"],
  ["Working with unfamiliar instruments", "+2 / +1"],
  ["Working without usual instruments", "+3"],
  ["Using instruments when you don't need to", "-1"],
  ["Using a personal item from the target (sympathetic magick)", "-1 to -3"],
  ["Appropriate Resonance (personal, instrument, ritual or Tass)", "-1"],
  ["Opposed Resonance (personal, instrument, ritual or Tass)", "+1"],
  ["Manipulating Mythic Threads / hypernarrative", "-1"],
  ["<b>Time and effort</b>", ""],
  ["Spending Quintessence", "-1 per point, max. -3"],
  ["Spending extra time (per additional turn each roll; max. -3)", "-1"],
  ["Fast-casting", "+1"],
  ["Turning time backwards", "+3"],
  ["<b>General circumstances</b>", ""],
  ["Researched lore about the subject before casting", "-1 to -3"],
  ["Near a Node", "-1 to -3"],
  ["Distant or hidden target or subject", "+1"],
  ["Juggling several Effects at once", "+1 per two Effects"],
  ["Mage distracted", "+1 to +3"],
  ["Mage in conflict with Avatar", "+1 to +3"],
  ["Domino Effect", "+1 per two coincidences after the first (p. 539)"],
  ["Outlandish to godlike feat", "+1 to +3"]
])}
${ul([
  "<b>Net cap:</b> all the modifiers together can't move the difficulty more than +3 or -3.",
  "<b>Limits:</b> never below 3, never above 10. With the Thresholds option the ceiling is 9, and each +1 past it becomes one more success needed.",
  "<b>Past 10:</b> each point that would push the difficulty above 10 means one extra success required instead (difficulty 10 with +3 needs at least 3 successes).",
  "<b>Both at once:</b> using Thresholds and going past the cap, each +1 above 9 adds a needed success (difficulty 9 with +3 needs at least 3 successes)."
])}
<h2>Degrees of success for Effects (M20 p. 503)</h2>
${t(["Result", "What it means"], [
  ["Botch", "the Effect and all the effort put in are lost; Paradox by vulgarity and the highest Sphere"],
  ["Total failure", "no successes; nothing happens; another try is at +1 difficulty"],
  ["Partial success", "about half the successes needed; a flawed result; may keep going at +1 difficulty"],
  ["Success", "all the successes needed; it works as planned"],
  ["Extraordinary success", "3 or more over what was needed; a bonus of the Storyteller's choosing (extra damage or duration, a fine item, a loyal spirit...)"]
])}
<h2>Time Sphere timelines (M20 pp. 505, 545)</h2>
<p>How far a Time Effect can look or reach into past or future. This is reach, not how long the Effect lasts.</p>
${t(["Successes", "Timespan"], [["One", "within a year"], ["Two", "five years"], ["Three", "20 years"], ["Four", "50 years"], ["Five", "100 years"], ["Six +", "500 years"], ["10+", "1000 years or more"]])}
<h3>Feats of Time magick (M20 p. 505)</h3>
<p>Stepping out of time, or ageing a target. Rewinding time is +3 difficulty; anything beyond personal perception is almost always vulgar.</p>
${t(["Successes", "Out of time / ageing", "Feat"], [
  ["Three", "yourself / slight ageing", "Difficult"],
  ["Four", "one other character / noticeable ageing", "Impressive"],
  ["Five", "several people or about a 10' x 10' area / severe ageing", "Mighty"],
  ["Eight", "a 25' x 25' area / ageing to decrepitude", "Mighty"],
  ["10-20", "an even larger area / ageing to near destruction", "Outlandish"],
  ["20+", "a huge, busy area or event / ageing out of existence", "Godlike"]
])}
<h2>Gauntlet ratings (M20 pp. 484, 505)</h2>
<p>Difficulty and successes to cross the Gauntlet (step sideways, or cast Spirit Effects across it).</p>
${t(["Area", "Difficulty #1", "Successes needed"], [["Node", "3", "One"], ["Deep Wilderness", "5", "Two"], ["Rural Countryside", "6", "Three"], ["Most Urban Areas", "7", "Four"], ["Downtown", "8", "Five"], ["Technocracy Lab #2", "9", "Five"]])}
${ul(["The rating can shift with time and place: a spooky night lowers it, a strictly ordered setting raises it.", "<b>#1</b> Under the Technocratic-victory metaplot, +1 in industrial areas, Avatar Storm or not.", "<b>#2</b> Counts as a Node for Dimensional Science.", "Spirit Effects on the same side of the Gauntlet use the normal difficulty (highest Sphere + 3/4/5) (p. 545)."])}
<h2>Illusions (M20 pp. 504-505)</h2>
<p>How much an illusion can do, by successes. It lasts a scene by default; each extra success buys one more step of duration or two levels of damage.</p>
${t(["Successes", "Illusion"], [["One", "simple, one sense"], ["Two", "simple and moving, one sense"], ["Three", "complex and still, or simple and moving with two senses"], ["Four", "complex and moving, several senses"], ["Five", "complex and reacting, many senses"], ["Six+", "complex and interactive, all senses"]])}
${ul([
  "<b>Mental</b> illusions (Mind 2+) exist only in the target's head and are usually coincidental. <b>\"Physical\"</b> ones (Forces 2+ / Prime 2+) are seen by everyone. <b>Immersive</b> ones need Forces 4+ / Prime 4+.",
  "Damage: Mind = bashing; Mind 3 / Life 3 = aggravated; Forces = bashing or lethal by element.",
  "<b>\"I disbelieve!\"</b> works only against mental illusions: roll Willpower and get 5 or more successes. Spot flaws in physical illusions with Perception + Alertness."
])}
${t(["How believable", "Difficulty to disbelieve"], [["Utterly impossible", "3"], ["Hard to swallow", "4"], ["Implausible", "5"], ["Possible", "6"], ["Probable", "7"], ["Likely", "8"], ["All too likely", "9"]])}
<h2>Resisting and countering magick (M20 pp. 543-546)</h2>
${ul([
  "<b>Dodging:</b> physical magickal attacks (fireballs, blades, bolts) can be dodged: Dexterity + Athletics (or Acrobatics), difficulty 6. Leftover successes after the dodge set the damage; a single leftover success means no damage.",
  "<b>Spotting hidden magick:</b> unseen attacks (curses, spirits, Entropy sabotage) need Perception + Awareness, difficulty 8.",
  "<b>Mind attacks:</b> a target who knows she is being attacked rolls Willpower, difficulty 6, as her dodge. Unaware, she takes the full Effect.",
  "<b>Soak:</b> physical-force attacks are soaked normally. Vulgar pure-reality attacks need countermagick or specific protection. Mental attacks: only Willpower.",
  "<b>Combined Spheres:</b> damage comes from the single most damaging Sphere; they don't add. Forces adds one success of damage (wind is bashing, fire and electricity aggravated); vulgar Life and Prime are aggravated, coincidental Life lethal; Matter and Spirit lethal unless boosted with Prime 2 and Quintessence; Time harms only with Matter or Life."
])}
${t(["Countermagick", "Requirements", "Roll", "Effect"], [
  ["<b>Basic</b>", "a dot in a Sphere the attack uses; a full action, before you have acted this turn", "Arete, difficulty 7 (8 under Revised; the combat chart says 8)", "each success cancels one of the caster's"],
  ["<b>Protective / offensive</b> (optional)", "as basic, plus Prime 1 and 1 Quintessence; full action", "Arete, +1 to dispel, +2 to reflect", "shields someone else; when reflecting, successes over the caster's hit the caster"],
  ["<b>Anti-magick</b> (optional)", "Prime; full turn", "Prime rating as dice, difficulty 8", "each success is +1 to enemy casters' difficulty and costs you 1 Quintessence"],
  ["<b>Unweaving</b> (optional)", "Prime 1 and a dot in every Sphere the Effect used", "Arete, +1 difficulty, extended", "takes apart a lasting Effect; established ones need 10 successes, great works 20 or more; spend at least as much Quintessence as the original used"],
  ["<b>Night-Folk</b>", "the creature sees it as a magickal attack", "Wits + Occult, capped by Gnosis or Rage, Willpower, Glamour or True Faith; difficulty 7 or the mage's Arete, whichever is higher", "basic countermagick; can't stop instant-damage or indirect attacks (p. 546)"]
])}
<h2>Paradox backlash roll (M20 pp. 506, 548-549)</h2>
<p>When a mage gains five or more Paradox in one go, the Storyteller may roll one die per point in the Paradox pool, difficulty 6. Each success sheds one point; the rest stays.</p>
${t(["Successes", "Result (summarised)"], [
  ["Botch", "all the Paradox drains away harmlessly"],
  ["None", "nothing happens, and nothing drains"],
  ["1-5", "shed 1 point per success; one die of bashing per success and a trivial Paradox Flaw"],
  ["6-10", "shed 1 point per success; a Burn of one bashing die per success, or a minor Paradox Flaw"],
  ["11-15", "the usual shedding, plus a lethal Burn or one of: a significant Flaw, a Paradox spirit, a mild Quiet"],
  ["16-20", "the usual shedding, plus a lethal Burn and either 1 permanent Paradox or two of: a severe Flaw, a Paradox spirit, a moderate Quiet, banishment to a Paradox Realm"],
  ["21+", "the usual shedding, plus an aggravated Burn and one of: 2 permanent Paradox, a drastic Flaw, a Paradox spirit, a severe Quiet, banishment to a Paradox Realm"]
])}
${ul([
  "<b>Holding it off (p. 549):</b> spend 1 Willpower; the Effect fails and the backlash waits until the end of the scene. Every new Paradox point meanwhile adds a die. At scene's end all non-permanent Paradox is released.",
  "<b>Nullifying:</b> Prime 5 and stored Quintessence cancel Paradox point for point.",
  "<b>Bleeding off:</b> a pool under 5 fades by 1 point a week if the mage does no active magick. Optionally, giving up magick entirely sheds up to 10 points: 1 a month for the first five, then 1 a week. At 10 or more, a backlash is inevitable.",
  "<b>Permanent Paradox</b> never drains, but counts in every backlash roll.",
  "<b>Flaw severity follows the backlash size (p. 551):</b> minor 6-10, severe 16-20, drastic 21+. Quiet usually threatens mages carrying 10 or more points.",
  "<b>Revised rule (optional, p. 550):</b> a successful vulgar Effect without witnesses gives 1 Paradox per dot of the highest Sphere; with witnesses, that +1. Pools of 5+ discharge at once."
])}
<h2>Levels of Quiet (M20 p. 506)</h2>
<p>The Paradox released into a Quiet sets its depth.</p>
${t(["Level", "Paradox discharged", "In brief"], [
  ["1", "1-3", "odd habits, small delusions, a slight drift from reality"],
  ["2", "4-6", "sees what others can't, denies what they see, acts strangely"],
  ["3", "7-10", "senses go wrong, vivid hallucinations, erratic or dangerous; hobgoblins may appear"],
  ["4", "11-15", "trapped in a mindscape, or a danger to everyone"],
  ["5", "16-20", "catatonic, or close to a Marauder without its Paradox immunity"],
  ["6", "21+", "becomes a Marauder (a Storyteller character)"]
])}
<h3>Types of Quiet (M20 p. 506)</h3>
${t(["Level", "Denial", "Madness", "Morbidity"], [
  ["1", "stubborn, projects blame", "small hallucinations", "drawn to death and decay"],
  ["2", "sees only what suits, hypocrisy", "frequent delusions, mood swings", "fixated on mortality"],
  ["3", "irrational; blind to what is denied", "wild hallucinations, overloaded senses", "bloodlust, macabre acts"],
  ["4", "deadly fanaticism", "mindscape or constant hobgoblins", "violent sociopathy"],
  ["5", "fanatical drone", "catatonia or dementia", "sadistic killer"],
  ["6", "Marauder", "Marauder", "Marauder"]
])}
<h3>Mindscape rolls (M20 p. 507)</h3>
<p>Difficulty for all of these is the Quiet level + 3.</p>
${t(["Task", "Dice pool"], [["Meditate into the mindscape", "Perception + Meditation"], ["Meditate into a Demesne", "Perception + Demesne"], ["Shorten time in the mindscape", "Wits + Enigmas, or Perception + Demesne"], ["Communicate with the outside", "Willpower"]])}
<h2>Quintessence in living things (M20 p. 507)</h2>
<p>Points that Prime can draw from one body.</p>
${t(["Subject", "Points"], [["Small animal (bird, cat, fox)", "5"], ["Large animal (wolf, horse, human)", "10"], ["Powerful animal (tiger, elephant, whale)", "15-25"], ["Changeling", "20-30"], ["Mage", "10-30 (by Quintessence Trait)"], ["Spirit", "Essence Trait"], ["Vampire", "10+ Blood Pool Trait"], ["Werecreature", "20+ Gnosis Trait"]])}
<h2>Aura colours and textures (M20 p. 507)</h2>
<p>What Mind 1 or Spirit 1 aura-reading shows.</p>
${t(["Feeling", "Colour"], [["Bitterness", "Brown"], ["Calm, devotion", "Blue"], ["Change, transformation", "Violet"], ["Compassion, affection", "Pink"], ["Empathy, sensitivity", "Green"], ["Enthusiasm, idealism", "Yellow"], ["Fear", "Orange"], ["Fury", "Dark red"], ["Pain, hatred", "Black"], ["Passion, anger", "Red"], ["Sadness", "Silver"], ["Uncertainty, depression", "Gray"], ["Spirituality, awareness", "Gold"], ["Truth, purity, faith", "White"]])}
${t(["Condition", "Texture"], [["Arousal", "bright"], ["Corruption", "pulsating"], ["Dementia, Quiet", "flickering"], ["Excitement", "crackling"], ["Faerie", "rainbow highlights"], ["Marauder", "hypnotic, swirling"], ["Fanatic", "intense colours"], ["Ghost", "weak, faded"], ["Magic / mage", "sparkling"], ["Nephandus", "(left unstated)"], ["Sickness, dying", "fading"], ["Vampire", "pale"], ["Werecreature", "bright, vibrant"]])}
<h2>Common magickal Effects (M20 pp. 508-510)</h2>
<p>The simplest Sphere combinations for common feats; other routes may work. A number in brackets is what's needed to affect someone else; "+" means the Effect grows with higher ranks; [brackets] mean the Sphere that fits.</p>
<h3>Body magick</h3>
${t(["Effect", "Spheres"], [
  ["Adapt to Environment", "Life 2 (3)"], ["Animate Corpse or Parts", "Life 2 / Prime 2"], ["Animate Bones and Remains", "Matter 2 / Prime 2"], ["Cause / Cure Disease", "Life 2 (3)"],
  ["Cosmetic Alteration", "Life 2 (3)"], ["Create Body", "Life 2 (simple) or 5 (complex) / Prime 2"], ["Duplicate Body", "Life 5 / Prime 2"], ["Grow New Limbs or Other Features", "Life 3 (4)"],
  ["Heal / Harm Living Being", "Life 2 (3)"], ["Heal / Harm Fae", "Life 3 / Mind 3"], ["Heal / Harm Vampire", "Life 3 / Matter 2"], ["Heal / Harm Werecreature", "Life 3 / Spirit 2"],
  ["Increase Physique / Traits", "Life 3 (4)"], ["Increase / Reduce Speed", "Time 3"], ["Revive Recently Dead", "Life 4 / Spirit 4 / Prime 3"], ["Rot Body", "Entropy 4; or Life 4"],
  ["Shapeshift", "Life 4 (5)"], ["Sleep Spell", "Mind 2 (suggest sleep); or Mind 4, Life 3, or both (instant sleep)"], ["Soak Aggravated Damage", "Life 3"],
  ["Transform a Body into an Element", "Life 3+ / [element's Sphere] 3+ (Life 4+ / [Sphere] 3+)"]
])}
<h3>Crafting Wonders (details: Appendix II, pp. 651-653)</h3>
${t(["Wonder", "Spheres"], [["Device", "Prime 4 + [Spheres of the Wonder's Effects]"], ["Fetish", "Spirit 4 (unwilling spirit); or Prime 4 (willing spirit)"], ["Periapt / Matrix", "Matter 5 (inanimate); or Life 5 (living) + Prime 3"], ["Talisman", "Prime 4 + [Spheres of the Wonder's Effects]"], ["Trinket", "Prime 2 (to consecrate), or [Spheres for its special properties]"]])}
<h3>Illusions</h3>
${t(["Effect", "Spheres"], [["Mental Illusions", "Mind 2+"], ["Mental Illusions That Inflict Damage", "Mind 3+; or Mind 3+ / Life 3+"], ["\"Physical\" Illusions", "Forces 2+ / Prime 2+"], ["Immersive Illusions", "Forces 4+ / Mind 4 / Prime 4+"]])}
<h3>Fate and fortune</h3>
${t(["Effect", "Spheres"], [["Alter Probability", "Entropy 2+"], ["Bless / Curse", "Entropy 3 / Life 3; or Prime 5"], ["Cause Decay", "Entropy 3+"], ["Spot Weakness", "Entropy 1"]])}
<h3>Spirit powers</h3>
${t(["Effect", "Spheres"], [["Awaken Object's Spirit", "Spirit 3"], ["Bless / Curse", "Entropy 3+; or Prime 5"], ["Command Spirit", "Mind 4 / Spirit 4"], ["Conjure Spirit", "Spirit 3"], ["Create Fetish", "see Crafting Wonders"], ["Drain Spirit's Essence", "Prime 4 / Spirit 4"], ["Harm Ghost", "Entropy 3 / Prime 2; or Spirit 3"], ["Harm Spirit", "Spirit 3 (works like Life 3)"], ["Open / Close Gateway", "Spirit 4"], ["See Spirits", "Spirit 1"], ["Speak to Spirits", "Spirit 2"], ["Step Sideways", "Spirit 3"], ["Touch Spirit", "Spirit 2"]])}
<h3>Objects and elements</h3>
${t(["Effect", "Spheres"], [
  ["Call Storm", "Forces 4+ / Prime 2"], ["Conjure Element", "Forces 3 / Prime 2 (fire, wind); or Matter 3 / Prime 2 (earth, metal, water); or Life 3 / Prime 2 (living wood)"],
  ["Conjure New Object", "Matter 3+ / Prime 2"], ["Conjure Physical Illusion", "Forces 2+ / Prime 2"], ["Direct Existing Elements", "Forces 2+"], ["Disintegrate an Object", "Entropy 3 / Time 3; or Matter 3"],
  ["Enchant Object / Organism", "see Crafting Wonders"], ["Invisibility / Silence Field", "Forces 2"], ["Invisibility on Living Being", "Forces 2 / Life 2"], ["Consecrate / Harden / Perfect an Object", "Matter 3+; or Prime 2"],
  ["Levitation / Flying", "Forces 2+; or Correspondence 3 / Life 2; or Matter 2"], ["Object Inflicts / Resists Aggravated Damage", "Prime 2"], ["Speed / Slow Velocity", "Forces 2+"],
  ["Transform Objects", "Matter 2+ / [fitting Sphere] 2"], ["Transform Forces", "Forces 3+ / [fitting Sphere] 2"]
])}
<h3>Perception and psychic powers</h3>
${t(["Effect", "Spheres"], [
  ["Astral Projection", "Mind 4+"], ["Astral Body of Light", "Mind 4+ / Spirit 3 / Prime 2"], ["Clairvoyance", "Correspondence 2; or Mind 3 / Correspondence 2"], ["Conceal / Alter Aura", "Mind 1 or Prime 2"],
  ["Conceal Avatar", "Spirit 2 / Mind 1"], ["Conceal Thoughts", "Mind 1"], ["Conjure Mental Illusions", "Mind 2+"], ["Enter a Dream", "Mind 3"], ["Influence Mood", "Mind 2"], ["Influence Subconscious", "Mind 3+"],
  ["Mind Control", "Mind 4"], ["Prophecy / Hindsight", "Mind 2 / Time 2; or Time 2"], ["Psychic Pain Blast", "Mind 3; or Mind 3 / Life 3 for aggravated damage"], ["Scramble Thoughts", "Mind 3"],
  ["See Auras", "Mind 1; or Spirit 1"], ["See Avatar", "Mind 3 / Prime 2 / Spirit 1"], ["See Through Another's Eyes", "Mind 3"], ["See Through Mental Illusions", "Mind 4"], ["Sense Energies", "[fitting Sphere] 1"],
  ["Share Perceptions", "Mind 2 / [fitting Sphere] 1"], ["Shield Mind", "Mind 1 (2)"], ["Telepathy", "Mind 3"], ["Telekinesis", "Forces 2+"], ["Translate Languages", "Mind 3; Mind 3 / Forces 2 so others understand too"]
])}
<h3>Time and distance</h3>
${t(["Effect", "Spheres"], [
  ["Affect Distant Object / Being", "Correspondence 2+"], ["Aging / Reversing Age *", "Time 3+ / Life 4 (living being) or Matter 2 (object)"], ["Conjure Earthly Being", "Correspondence 4 / Life 2"],
  ["Create Multiple Images", "Correspondence 3; or Forces 2+ / Prime 2"], ["Create Multiple Objects", "Correspondence 5 / Matter 3 / Prime 2"], ["Open Gateway Between Locations", "Correspondence 4"],
  ["Rewind Time", "Time 3 *"], ["Set Time Trigger", "Time 4"], ["Speed / Slow Time", "Time 3"], ["Teleport", "Correspondence 3 (4)"], ["Time Travel *", "Time 5"],
  ["Ward / Ban", "Correspondence 2+ / Prime 2+ / [fitting Sphere] 2+"]
])}
<p>* Turning back time is +3 difficulty and always vulgar.</p>
<h3>Quintessence energy</h3>
${t(["Effect", "Spheres"], [
  ["Absorb Quintessence", "Prime 3"], ["Channel Quintessence", "Prime 3"], ["Create New Node", "Prime 5"], ["Create Quintessence Weapon", "Prime 3 (1 Quintessence per health level dealt)"],
  ["Destroy by Draining Quintessence", "Prime 4 (object) or Prime 5 (creature)"], ["Drain Node", "Prime 4"], ["Drain Quintessence", "Prime 3"],
  ["Employ Periapt", "Prime 2, or Correspondence 2 / Prime 2 (Avatar rating to use it reflexively)"], ["Enchant Weapon / Armor", "Prime 2"], ["Energize Periapt", "Prime 3"],
  ["Fuel New Pattern", "Prime 2 / fitting Sphere"], ["Nullify Paradox", "Prime 5"], ["Refine Tass", "Prime 4"], ["Share / Exchange Quintessence", "Prime 3"], ["Tap Wellspring", "Prime 4"],
  ["Weave simple Body of Light", "Prime 2 (body only; no astral travel)"]
])}
<h2>The Umbra (M20 pp. 479, 484-485)</h2>
<p>How magick changes beyond the Gauntlet, and the optional Avatar Storm.</p>
${ul([
  "Prime and Mind work normally (sometimes at -1). Time and Forces are +1 difficulty. Life and Matter affect only things that came from the material world. Spirit acts as Life on spirits and Matter on their objects (Spirit 2 to touch one). Correspondence can't reach other Realms; teleporting there needs 3+ successes or lands somewhere random. Data doesn't work outside the Digital Web.",
  "Entropy in the Underworld: -2 difficulty, but it rouses the worst in ghosts.",
  "<b>Low Umbra:</b> all Arete rolls +2; Life and Prime always vulgar; Forces and Matter don't work; Time and Correspondence unreliable; only Mind and Spirit work properly.",
  "In the Umbra at large, mystic magick is generally coincidental; technomagick varies by region.",
  "<b>Avatar Storm (optional):</b> stepping (or reaching) sideways, roll permanent Paradox + Arete at difficulty 6; each success is a level of aggravated damage (lethal or bashing if the Storm is fading). Taking more than 4 levels may mean a Willpower roll (difficulty 3 + damage) against Quiet; Incapacitated means Quiet automatically. Mind 4-5 astral travel to the High Umbra avoids it."
])}`;

/* -------------------------------------------- */
/*  10. Experience                              */
/* -------------------------------------------- */
const experience = `<p>The cost of raising Traits and how experience is awarded (M20 pp. 253, 335-336).</p>
<h2>Experience costs (M20 pp. 253, 336)</h2>
<p>The price of the next dot. "Current rating" is the dots you have now; one dot at a time, with a reason in the story and the Storyteller's approval.</p>
${t(["Trait", "Cost"], [["New Ability", "3"], ["New Sphere", "10"], ["Affinity Sphere", "current rating x 7"], ["Other Sphere", "current rating x 8"], ["Arete", "current rating x 8"], ["Attribute", "current rating x 4"], ["Ability", "current rating x 2"], ["Background *", "current rating x 3"], ["Willpower", "current rating x 1"]])}
${ul([
  "* At the Storyteller's option; Backgrounds may only change through the story. Backgrounds that cost double at creation cost current rating x 6.",
  "<b>Optional rule (p. 336):</b> Allies, Backup, Chantry, Contacts, Enhancement, Influence, Library, Sanctum and Spies are reasonable to buy with experience (Enhancement and Sanctum at double cost). Arcane, Avatar, Destiny, Dream, Familiar, Mentor, Node, Patron, Resources, Requisitions, Secret Weapons, Totem and Wonder should change only through the story."
])}
<h2>Experience awards (M20 pp. 335-336)</h2>
<p>Typical points handed out.</p>
${t(["When", "Award", "For"], [
  ["End of each chapter", "1", "Automatic: everyone who took part"],
  ["End of each chapter", "1", "Learning curve: learned something that matters (the player says why)"],
  ["End of each chapter", "1", "Roleplaying: notably strong portrayal"],
  ["End of each chapter", "1", "Focus: bringing the mage's beliefs and practices to life in play"],
  ["End of each chapter", "1", "Heroism: real risk or sacrifice against the odds"],
  ["End of a story", "1", "Success: the group met its main goals"],
  ["End of a story", "1", "Danger: survived truly deadly threats"],
  ["End of a story", "1", "Wisdom: exceptional cleverness"],
  ["End of a story", "1", "Drama: memorable moments, at the Storyteller's discretion"]
])}
<h2>Freebie points at character creation (M20 p. 253)</h2>
${t(["Trait", "Cost"], [["Attribute", "5 per dot"], ["Ability", "2 per dot"], ["Background", "1 per dot"], ["Sphere", "7 per dot"], ["Arete", "4 per dot (max. total 3)"], ["Willpower", "1 per dot"], ["Quintessence", "1 per four dots"], ["Merit", "cost as per Merit"], ["Flaw", "bonus as per Flaw (max. total 7)"]])}`;

export const extraPages = [
  ["Dice and difficulties", dice],
  ["Movement and dramatic feats", feats],
  ["Combat: attacks, defences and modifiers", combat],
  ["Combat maneuvers", maneuvers],
  ["Weapons and armor", weapons],
  ["Damage, soak, health and healing", health],
  ["Hazards and objects", hazards],
  ["Vehicles and technology", vehicles],
  ["Magick charts", magick],
  ["Experience", experience]
];
