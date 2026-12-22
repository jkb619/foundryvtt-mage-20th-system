/**
 * Builds the "Mage Reference" journal compendium (packs/mta20-reference): the Spheres rank by rank, what successes
 * buy, and casting in brief. Written in the system's own words, with page references to the core book (M20); no
 * book text is copied. The Sphere ranks come from module/config.mjs (MTA.sphereRanks), the same text as the Cast
 * Magick hover.
 *   node dev/build-reference.mjs <path to Foundry's resources/app/node_modules/classic-level>
 * Writes dev/packsrc/mta20-reference/*.json too, for review.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { MTA } = await import(pathToFileURL(path.join(root, "module/config.mjs")).href);
const levelPath = process.argv[2];
if (!levelPath) { console.error("Give the path to classic-level (Foundry's resources/app/node_modules/classic-level)."); process.exit(1); }
const { ClassicLevel } = createRequire(import.meta.url)(levelPath);

const ENTRY = "mta20Reference01";
const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const dots = n => "\u25CF".repeat(n);
const table = (head, rows) => `<table><thead><tr>${head.map(h => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`;

/* -------------------------------------------- */
/*  Page 1: the Spheres                         */
/* -------------------------------------------- */
const spheres = `<p>What a mage can do at each rank of each Sphere, in brief. Each rank includes everything below it, and most Effects combine Spheres; the highest one used sets the difficulty. The full descriptions are in the core book's chapter on the Spheres. The same summaries appear when you hover a Sphere in Cast Magick.</p>
${MTA.spheres.map(k => `<h2>${MTA.sphereLabels[k]}</h2>${table(["Rank", "What it allows"], MTA.sphereRanks[k].map((t, i) => [`<b>${dots(i + 1)}</b>`, esc(t)]))}`).join("\n")}`;

/* -------------------------------------------- */
/*  Page 2: successes                           */
/* -------------------------------------------- */
const successes = `<p>How many successes an Effect needs, and what extra successes buy. Numbers follow the core book (M20 pp. 503-504 and 538-539); the wording and examples are this system's own.</p>
<h2>How many successes a feat needs</h2>
${table(["Feat", "Successes", "For example"], [
  ["Simple", "1", "sharpening your own senses, a tiny spark, a small change to yourself"],
  ["Standard", "2", "mending your own wounds, a flame in your hand, a nudge to someone's mood"],
  ["Difficult", "3", "healing aggravated wounds, a blast of fire, a deep change to your own shape, reading another mind"],
  ["Impressive", "4", "regrowing a lost limb, a firestorm, reshaping someone else, taking over a mind"],
  ["Mighty", "5 to 10", "making simple life, knocking down a wall, calling up strange beings, swaying a crowd"],
  ["Outlandish", "10 to 20", "making complex life, levelling a building, summoning creatures from other worlds"],
  ["Godlike", "20 or more", "permanently remaking your own Pattern, devastating a city"]
])}
<p>As a rule of thumb: an Effect on yourself needs <b>one</b> success; an Effect on someone or something else needs at least <b>two</b>; Effects that change the world around you start at about <b>five</b>.</p>
<h2>Damage or duration from the roll</h2>
<p>By default the successes rolled give <b>either</b> damage <b>or</b> duration, not both. With damage the Effect is instant; with duration it does no damage.</p>
${table(["Successes", "Damage", "Duration"], [
  ["1", "none", "one turn"], ["2", "2 health levels", "one scene"], ["3", "6 health levels", "one day"], ["4", "8 health levels", "one story"],
  ["5", "10 health levels", "six months"], ["6 or more", "2 per success", "the Storyteller's call"]
])}
<p>The damage column also gives the health levels healed with Life, and the Quintessence moved with Prime. The Storyteller may cap damage at 20 health levels.</p>
<h2>Dividing successes (optional rule, M20 p. 538)</h2>
<p>Instead of the chart above, each success beyond the Effect's base successes buys one of these. (Turn the rule on in System Settings: Cast Magick then plans the split and the roll card spends spare successes and applies the damage.)</p>
${table(["Spend a success on", "You get"], [
  ["<b>Targets</b>", "one more subject (not needed for Effects that hit an area anyway, like an explosion or a broadcast)"],
  ["<b>Damage</b>", "two health levels of damage (with this rule there is no damage unless you buy it)"],
  ["<b>Duration</b>", "one step up the duration ladder: turn → scene → day → story → six months (with this rule the Effect lasts only until next turn unless you buy more)"]
])}
<p><b>Planning ahead:</b> decide what you want before rolling and add it to the base. Example: two base successes, three targets (+2) and six health levels of damage (+3) means rolling for <b>7</b> successes.</p>
<h3>Time-release Effects (curses, poisons, lingering pain)</h3>
<p>Add duration to damage and the harm repeats. Each interval costs: <b>scene</b> 1 success · <b>day</b> 2 · <b>story</b> 3 · <b>six months</b> 4. Countermagick can end it.</p>
<h2>Correspondence: reaching a place or person</h2>
${table(["Successes", "How well you know the place", "Or your link to the target"], [
  ["1", "in sight", "a piece of their body"], ["2", "very familiar", "a close possession or companion"], ["3", "familiar", "a possession, a casual friend"],
  ["4", "visited once", "an acquaintance, or something they used once"], ["5", "only described to you", "something they touched briefly"], ["6 or more", "anywhere on Earth", "no link at all"]
])}
<h3>Teleporting</h3>
${table(["Successes", "Destination"], [["1", "somewhere you can perceive now"], ["2", "a very familiar place (home, your Sanctum)"], ["3", "a familiar place, or one you saw recently"], ["4", "a place you visited briefly"], ["5", "a place you only heard described"], ["6 or more", "blind: somewhere you know nothing about"]])}
<h2>What kind of damage magick does</h2>
<ul>
  <li><b>Bashing:</b> Mind Effects.</li>
  <li><b>Lethal:</b> most other Effects.</li>
  <li><b>Aggravated:</b> any Effect charged with Prime 2 and a point of Quintessence; fire and electricity from Forces; vulgar Entropy, Life or Prime that tears directly at the target's Pattern.</li>
  <li>Forces adds one automatic success to damage. Correspondence and Time do no damage on their own. Entropy harms only indirectly until rank 4, and then its damage is aggravated.</li>
</ul>
<h2>Resisting</h2>
<p>Successes a target rolls to dodge, soak, resist or counter the magick are taken away from the caster's successes before the result is worked out.</p>`;

/* -------------------------------------------- */
/*  Page 3: casting in brief                    */
/* -------------------------------------------- */
const casting = `<p>The steps the Cast Magick window follows (M20 pp. 501-504 and 528-547; Paradox pp. 546-548).</p>
<h2>The four steps at a glance (M20 pp. 528-547)</h2>
${table(["Step", "Ask yourself"], [
  ["<b>1. Effect</b>", "What exactly should happen? Which Spheres, at what level, make it happen?"],
  ["<b>2. Ability</b>", "How does the mage's practice and focus carry it out: which instruments or ritual? How long does it take? Will it look coincidental or vulgar? Is anyone helping, and could a mundane skill (Ability) help?"],
  ["<b>3. Roll</b>", "Roll Arete (Enlightenment) against the difficulty below, never under 3. Apply modifiers (at most +3 or -3). Roll combat Traits too if the Effect has to hit someone. Spend Quintessence or Willpower if wanted. Count successes; roll again for extended rituals if you need more."],
  ["<b>4. Results</b>", "Work out damage, duration and what is seen. Take away the successes the target rolled to dodge, soak, resist or counter. A success may still bring Paradox; a failure fizzles; a botch brings Paradox (table below). Five or more Paradox at once lets the Storyteller roll for a backlash."]
])}
<h2>1. Difficulty</h2>
${table(["How it looks", "Difficulty"], Object.values(MTA.castingStyles).map(s => [s.label, `highest Sphere + ${s.base}`]))}
<p>Modifiers (instruments, resonance, research, a Node, distraction and so on) add or take away up to 3. Spending Quintessence lowers it further, by up to 3 below the base and never below 3. Difficulty above 10 means extra successes are needed, one per point over.</p>
<h2>2. Roll Arete</h2>
<p>Roll your Arete (Enlightenment for Technocrats) against the difficulty. Spending Willpower adds one automatic success. In combat, the dice can be split between several actions.</p>
<h2>3. Results and Paradox</h2>
${table(["Outcome", "Coincidental", "Vulgar, no witnesses", "Vulgar, witnessed"], [
  ["Success", "no Paradox", "1 point", "1 point"],
  ["Botch", "1 per dot of the highest Sphere", "1 + 1 per dot", "2 + 2 per dot"]
])}
<p>Five or more Paradox gained at once lets the Storyteller roll for a backlash. A failure simply fizzles. (The world can use the Mage Revised Paradox rule instead: System Settings.)</p>
<h2>4. Long workings</h2>
<p>Rituals are extended rolls (M20 pp. 541-543): keep rolling and add up successes, up to Willpower + Arete rolls; a botch ruins the whole working.</p>`;

// The game tables (combat, maneuvers, weapons, hazards, magick charts...), written in dev/reference-tables.mjs.
const { extraPages } = await import(pathToFileURL(path.join(root, "dev/reference-tables.mjs")).href);
// Sorcerers (M20 Sorcerer): last, so the earlier pages keep their ids.
const { sorcererPages } = await import(pathToFileURL(path.join(root, "dev/reference-sorcerer.mjs")).href);
const { victorianPages } = await import(pathToFileURL(path.join(root, "dev/reference-victorian.mjs")).href);
const pages = [["The Spheres", spheres], ["Successes", successes], ["Casting in brief", casting], ...extraPages, ...sorcererPages(MTA), ...victorianPages()].map(([name, content], i) => ({
  _id: `mta20RefPage${String(i + 1).padStart(4, "0")}`, name, type: "text", title: { show: true, level: 1 }, text: { format: 1, content },
  sort: (i + 1) * 100000, ownership: { default: -1 }, flags: {}, system: {}, image: {}, video: { controls: true, volume: 0.5 }, src: null, category: null,
  _stats: { coreVersion: "14.371", systemId: "mta20", systemVersion: "1.8.57", createdTime: 1798416000000, modifiedTime: 1798416000000, lastModifiedBy: null, compendiumSource: null, duplicateSource: null }
}));
const entry = {
  _id: ENTRY, name: "Mage Reference: Rules and Tables", folder: null, sort: 0, ownership: { default: 0 }, flags: {}, categories: [],
  pages: pages.map(p => p._id),
  _stats: { coreVersion: "14.371", systemId: "mta20", systemVersion: "1.8.57", createdTime: 1798416000000, modifiedTime: 1798416000000, lastModifiedBy: null, compendiumSource: null, duplicateSource: null }
};

const src = path.join(root, "dev/packsrc/mta20-reference");
fs.mkdirSync(src, { recursive: true });
fs.writeFileSync(path.join(src, "reference.json"), JSON.stringify({ ...entry, pages }, null, 1));
const out = path.join(root, "packs/mta20-reference");
fs.rmSync(out, { recursive: true, force: true });
const db = new ClassicLevel(out, { valueEncoding: "json" });
await db.put(`!journal!${ENTRY}`, entry);
for (const p of pages) await db.put(`!journal.pages!${ENTRY}.${p._id}`, p);
await db.close();
console.log(`built ${out}: 1 entry, ${pages.length} pages`);
