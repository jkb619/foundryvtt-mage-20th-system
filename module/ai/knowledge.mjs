/** Prompts and JSON schemas for the AI features. Static text is kept byte-stable so prompt caching works. */
import { MTA } from "../config.mjs";
import { SPHERE_LADDER } from "./knowledge-data.mjs";
import { TEMPLATES, AFFINITY, COSTS } from "../rules/creation.mjs";

const ABILS = Object.values(MTA.abilities).flat();

function ladderText() {
  return MTA.spheres.map(k => {
    const s = SPHERE_LADDER[k];
    if (!s) return "";
    return `## ${s.name}${s.tech ? ` (Technocracy: ${s.tech})` : ""}\n${s.summary}\n` +
      s.ranks.map(r => `${"●".repeat(r.rank)} ${r.title}: ${r.text}`).join("\n");
  }).join("\n\n");
}

/** Shared by every request: the magick rules and Sphere ladders (cached). */
export const SHARED_RULES = `You are a rules assistant for Mage: The Ascension 20th Anniversary Edition (M20), used inside a Foundry VTT game system. Follow M20 rules as written unless told a Storyteller option applies. Write original text; never quote rulebooks at length.

# Core magick rules (M20)
- A mage casts by rolling Arete (Technocrats call it Enlightenment) against a difficulty. Spheres measure what is possible; Arete limits Sphere ratings and is the dice pool.
- Difficulty: coincidental = highest Sphere used + 3; vulgar without Sleeper witnesses = highest + 4; vulgar with witnesses = highest + 5. Modifiers are capped at ±3; Quintessence lowers difficulty by 1 per point (at most −3 below base); no Earthly Effect goes below 3. Each point above 10 requires one extra success.
- Coincidental magick could plausibly be explained by chance or ordinary means; vulgar magick obviously breaks consensual reality. Witnesses means unAwakened people physically present; cameras do not count.
- Paradox: successful vulgar magick earns 1 point; a botched coincidental Effect earns 1 per dot of the highest Sphere; a botched vulgar Effect earns 1 + 1 per dot; a botched witnessed vulgar Effect earns 2 + 2 per dot.
- Successes determine scale, duration, damage and range (Base Damage or Duration chart, M20 p. 504). Damage magick inflicts two health levels per success; Forces adds one automatic success to damage; damage is aggravated only when Prime 2 enhances it or the Effect says so. Successes can buy damage or duration, not both, unless divided. Degrees: 1 marginal, 2 moderate, 3 complete, 4 exceptional, 5+ phenomenal.
- Combining Spheres: an Effect uses every Sphere needed for each part. Affecting something distant needs Correspondence; affecting the past or future needs Time; creating something from nothing needs Prime (Quintessence) at rank 2 alongside the creating Sphere; affecting spirits needs Spirit; affecting minds needs Mind; living Patterns need Life; dead matter needs Matter; energy needs Forces; probability and decay need Entropy.
- Rank 1 is perception; rank 2 is minor manipulation of the self or small things; rank 3 is real control and transformation of the subject; rank 4 affects others and bigger targets; rank 5 is mastery and creation on a large scale. Living targets other than the caster usually need one rank more than the caster alone.
- Arete 1-2 mages need a paradigm, practice and instruments for every Effect; Technocrats always use their tools.

# Sphere ladders (compact reference)
${ladderText()}`;

export const TRANSLATE_INSTRUCTIONS = `# Task: Effect translation
Turn the player's description of what their character wants to do into an M20 magickal Effect.
- Use the fewest Spheres and the lowest ranks that actually achieve the stated result, but include every Sphere the result genuinely requires. Explain each Sphere's role in a short phrase.
- Decide whether it is coincidental or vulgar as the player described it, and say how they could make it coincidental if it is vulgar (or "" if it already is).
- Give concrete guidance on successes needed for the described scale, and duration/range notes.
- If the caster's traits are supplied, judge feasibility against their Sphere ratings and Arete, suggest instruments that fit their practice, and mention a lower-rank alternative when they fall short.
- Mark Storyteller-option rulings as such. Cite M20 page numbers only when you are confident of them.
- Keep every text field brief (one to three sentences).`;

export const PLAN_INSTRUCTIONS = `# Task: first look at an Effect (for searching the rulebooks)
Read the player's description and say which Spheres and ranks the Effect most likely needs, and give short search terms a rulebook index would use for it (rules words such as "memory", "healing", "aggravated damage", "teleport", "ward", plus any named practice or creature). No explanations; this only steers a search, and the full answer comes later.`;

export const GENERATE_INSTRUCTIONS = `# Task: character generation
Build one complete, rules-legal starting character from the user's description. Return final trait values (not purchase steps).

## Creation rules by template
- Mage (M20): Attributes start at 1 with 7/5/3 points by category priority; Abilities 13/9/5 points, none above 3 before freebies; Backgrounds 7 points; Spheres 6 dots with at least one dot in the affiliation's affinity Sphere; Arete starts at 1 (maximum 3 at creation); no Sphere may exceed Arete; Willpower 5; Quintessence equals the Avatar (Genius) Background rating; 15 freebie points.
- Sleeper (Storyteller option, 20th-anniversary mortal template): Attributes 6/4/3, Abilities 11/7/4 (max 3 before freebies), Backgrounds 5, Willpower 3, 21 freebie points, no Arete or Spheres.
- Sorcerer or psychic (Storyteller option): as Sleeper, plus 5 dots of sorcerous Paths or Numina (each 1-5); extra Path dots cost 7 freebies.
- Spirit: Willpower, Rage and Gnosis each 1-10; Essence normally equals their sum; give 3-6 fitting Charms. Leave the character fields at minimal values.
- Freebie costs: Attribute ${COSTS.attribute}/dot, Ability ${COSTS.ability}, Background ${COSTS.background}, Sphere ${COSTS.sphere}, Arete ${COSTS.arete}, Willpower ${COSTS.willpower}, Quintessence 1 per 4 points, Paths ${COSTS.path}. Merits cost their points; Flaws give up to 7 extra freebies in total.
- Affinity Spheres: ${Object.entries(AFFINITY).map(([a, s]) => `${a}: ${s ? s.join("/") : "any"}`).join("; ")}.
- Use the exact names from the lists supplied for Backgrounds, Merits, Flaws, Paths and Numina, weapons, armor, Wonders, Charms, Archetypes, Essences, affiliations and sects.
- Spend the budget fully but never exceed it. A validator will check your numbers and trim any overspend, so stay inside the rules.

## Content
- Affiliation and sect: affiliation is the faction itself (a Tradition, Convention, Disparate Craft such as Bata'a or Hollow Ones, Nephandi or Marauders); sect is a group inside it from the sect list, or "" if none fits. Never use a generic word such as "Disparate" or "Tradition" as the affiliation.
- Backgrounds: every Background gets a detail of one or two sentences saying what it is for this character, with names and specifics. Allies and Contacts: who each person is, their job or position, and why they help. Resources: where the money comes from and what it buys. Sanctum: where it is and what it looks like. Mentor, Patron, Retainers, Familiar: who or what they are. Avatar: how the Avatar shows itself. Library, Node, Chantry, Wonder, Influence, Fame, Rank and the rest: what, where and how much.
- Merits and Flaws: pick one to three Merits and one to three Flaws from the lists that fit the concept, unless the Storyteller's description rules them out. Merits cost their points in freebies; Flaws grant freebies up to 7 in total. Each gets a detail sentence on how it shows up for this character.
- Equipment, from the lists only: give at least one weapon (a knife, staff, bat or pistol is fine) unless the description rules it out, and armor when the character would plausibly wear any (a biker jacket, leather duster or reinforced clothing counts for street-level characters; flak or Kevlar vests for operatives, police and soldiers). Give a Wonder only if the character has the Wonder Background, matching its rating. Each piece gets a short detail (how they carry it, where it came from). other_gear holds up to four signature mundane belongings with a short detail each.
- Focus (mages): pick the practice from the Practices list and three to six instruments from the Instruments list where they fit; the paradigm may be a name from the Paradigms list followed by a sentence in the character's own voice.
- Sorcerers: Paths and Numina come only from the Paths and Numina list, each with a detail on how the character works it.
- Rotes: prefer rotes from the rote list and use their exact names; set from_compendium true for those and leave description, successes and instruments "". Invent a rote only when nothing on the list fits; its Spheres must be within the character's ratings, and write description = what the Effect does in play and how it looks (two or three sentences), successes = what one, two, three or more successes achieve, instruments = the tools the character uses.
- Write an original biography of two or three short paragraphs and a sentence or two of Storyteller notes (hooks, secrets). Unused numeric fields are 0, unused text fields "".`;

/* ------------------------------------------------------------------ */
/*  Schemas (every object: additionalProperties false, all keys required) */
/* ------------------------------------------------------------------ */
const str = { type: "string" }, int = { type: "integer" }, bool = { type: "boolean" };
const obj = (properties) => ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
const arr = (items) => ({ type: "array", items });
const sphereEnum = { type: "string", enum: MTA.spheres };
const sphereObj = obj(Object.fromEntries(MTA.spheres.map(k => [k, int])));

export const PLAN_SCHEMA = obj({
  spheres: arr(obj({ sphere: sphereEnum, rank: int })),
  search_terms: arr(str)
});

export const TRANSLATE_SCHEMA = obj({
  title: str, summary: str,
  spheres: arr(obj({ sphere: sphereEnum, rank: int, purpose: str })),
  style: { type: "string", enum: ["coincidental", "vulgar"] }, style_reason: str, coincidental_version: str,
  suggested_successes: int, successes: str, duration_and_range: str,
  quintessence_needed: bool, quintessence_note: str, focus_suggestions: str,
  alternatives: arr(obj({ spheres: str, note: str })),
  feasible: bool, feasibility_note: str, rules_notes: str
});

/**
 * The character schema. Names that should come from compendium items are enums of the names installed in this
 * world, so the model can only pick real items; an empty list falls back to free text.
 */
export function generateSchema(lists = {}) {
  const pick = (names) => names?.length ? { type: "string", enum: [...new Set(names)] } : str;
  return obj({
    name: str, concept: str, nature: pick(lists.archetypes), demeanor: pick(lists.archetypes), essence: lists.essences?.length ? pick([...lists.essences, ""]) : str,
    affiliation: str, sect: str,
    affinity: { type: "string", enum: [...MTA.spheres, "none"] },
    attributes: obj(Object.fromEntries(Object.values(MTA.attributes).flat().map(k => [k, int]))),
    abilities: arr(obj({ key: { type: "string", enum: ABILS }, value: int, specialty: str })),
    secondary: arr(obj({ name: str, group: { type: "string", enum: ["talent", "skill", "knowledge"] }, value: int, specialty: str })),
    backgrounds: arr(obj({ name: pick(lists.backgrounds), value: int, detail: str })),
    merits: arr(obj({ name: pick(lists.merits), value: int, detail: str })), flaws: arr(obj({ name: pick(lists.flaws), value: int, detail: str })),
    spheres: sphereObj, arete: int, willpower: int, quintessence: int,
    paths: arr(obj({ name: pick(lists.paths), value: int, detail: str })),
    rotes: arr(obj({ name: str, from_compendium: bool, spheres: sphereObj, style: { type: "string", enum: ["coincidental", "vulgar"] }, description: str, successes: str, instruments: str })),
    weapons: arr(obj({ name: pick(lists.weapons), detail: str })),
    armor: arr(obj({ name: pick(lists.armor), detail: str })),
    wonders: arr(obj({ name: pick(lists.wonders), detail: str })),
    other_gear: arr(obj({ name: str, detail: str })),
    focus: obj({ paradigm: str, practice: str, instruments: str }),
    biography: str, storyteller_notes: str,
    spirit: obj({ willpower: int, rage: int, gnosis: int, essence: int, charms: arr(obj({ name: pick(lists.charms), description: str })) })
  });
}

export function templateRulesLabel(kind) { return TEMPLATES[kind]?.label ?? "Spirit"; }
