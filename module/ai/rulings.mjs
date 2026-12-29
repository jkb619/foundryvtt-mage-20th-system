/**
 * The system's rulings: where M20 leaves a choice or contradicts itself, what this system does, each with its page.
 * Static text (byte-stable for prompt caching), sent with the AI's rules context (SHARED_RULES) and to the co-GM.
 * Settings the Storyteller can change are said as defaults.
 */
export const RULINGS = `# This system's rulings (where the books leave a choice or disagree)
- Countermagick is Arete at difficulty 7 (M20 p. 545), not the summary chart's 8 (p. 445); 8 only under the optional Revised Paradox rules (p. 550).
- Multiple actions take the lowest of the pools and share it out as the player chooses (pp. 388-389); extra actions from Time magick keep their full pools (p. 523).
- A threshold removes that many successes, so a threshold of 3 needs four successes (p. 388).
- Toxins use both printed charts; where they disagree the chapter's chart wins (p. 442 over p. 456: Tear Gas is rating 3). Rating 7 is difficulty 9 with a threshold of 3.
- Night-Folk counter magick with Wits + Occult, no more dice than their Gnosis or Rage, Glamour, True Faith or Willpower, at 7 or the caster's Arete, whichever is higher; never against immediate physical attacks (p. 546). A spirit, having no Wits + Occult, rolls Willpower: a Storyteller's ruling.
- Healing with Life follows the Damage column of the Base Damage chart (p. 504); each aggravated level healed costs the healer a point of Quintessence (pp. 407, 409).
- Ritual assistants add one automatic success each (at most five), once, to the first successful roll of the ritual; a botch loses them; they roll no dice. Only the Cult Background adds dice (p. 542).
- Pushing back the Quiet: three or more successes remove a point of Paradox; one or two make it more real; a botch brings a Hobgoblin (p. 556).
- The Burn (physical backlash) can't be soaked with armour when lethal or aggravated (p. 551).
- Balls of fire and other burning explosives roll damage at difficulty 4 (pp. 437-438, 455); a shock from a battery-powered source is bashing (p. 438).
- Starvation and thirst: the Stamina roll is difficulty 6 on the first day, one harder each day after; damage comes without a roll past 3 days a Stamina dot without food, 1 day a dot without water (p. 436).
- A Familiar holds five Paradox per dot and clears one a week; past that, all it holds bursts out on mage and Familiar alike (pp. 315-316).
- Enhancement, Sanctum and Totem cost two points a dot at creation (p. 253); under experience Enhancement and Sanctum cost double, and Backgrounds the story alone raises can't be bought (p. 336).
- Unfamiliar instruments add +2 to the difficulty, +1 once the mage is used to them (pp. 503, 566).
- Technocratic Sphere names (Data, Primal Utility, Dimensional Science) are an optional rule, on by default (p. 512); in the Victorian Age (with M20 Victorian Age) the Order of Reason has no Data yet and says Cosmologia and Essentia (M20 Victorian Age p. 130).
- Merits and Flaws are an optional rule, on by default (p. 642); so are the hedge magic complications (with M20 Sorcerer): witnesses, hanging spells, Quintessence and fast casting (M20 Sorcerer pp. 13-15).
- Hanging a sorcerer's spell (with M20 Sorcerer) costs one more Willpower point on top of the casting's (M20 Sorcerer p. 15).
- Going back in time is very hard (+3 difficulty, always vulgar, Paradox stacking) but possible unless the chronicle rules it out (M20 pp. 522-523; with How Do You DO That?, its p. 111).
- Do counts as Martial Arts dot for dot for maneuvers (p. 426); special Do techniques start at Do 2 (p. 428).
- The chase uses its own lead track, built on the Pursuit note of the Dramatic Feats chart (p. 405).
- A supplement's rules, items and options apply only when its PDF is in the Storyteller's library; the core book always applies.
- Known gaps, applied by hand: Dragon Tail Sweep deals the target's own Strength in bashing, Joint Lock its successes in lethal, Throw adds the movement to Strength (p. 449); a weapon Disarm is the weapon's difficulty +1 (p. 420); Taser and tear gas add no extra successes to damage (p. 453).`;
