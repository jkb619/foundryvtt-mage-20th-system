/**
 * The system's rolls, gathered in one place: everything that used to live in this file, so "import … from
 * "../dice/rolls.mjs"" and game.mta20.rolls keep working. The code itself is in focused modules beside it:
 *  - traits.mjs     trait rolls (any two traits), Willpower
 *  - natural.mjs    natural weapons (Bite, Claw...) from a creature's powers
 *  - cast.mjs       Cast Magick: difficulty, Paradox, the charts, rituals, dividing successes, improvised Effects,
 *                   Wonders, the Quiet, the Paradox backlash
 *  - combat.mjs     attacks, defences, damage, soak, Rage, the damage prompt
 *  - reference.mjs  the Mage Reference journal (in the Mage compendium module)
 *  - chat.mjs       the buttons on roll cards and the Reference links
 *  - helpers.mjs    the roll window, the adjust window, extra lines and buttons on a card
 */
import { rollPool } from "./pool.mjs";
import * as Turn from "./turn.mjs";

export { traitChoices, resolveTrait, rollTrait, rollWillpower } from "./traits.mjs";
export { naturalAttack, naturalDamage, powerAsWeapon } from "./natural.mjs";
export { magickDifficulty, paradoxGained, victorianResonanceDots, divideCost, successesNeeded, ROTE_STYLES, roteParadox, improvisedList, recordImprovised, castImprovised, forgetImprovised,
  castMagick, useWonder, pushBackQuiet, rollBacklash } from "./cast.mjs";
export { REFERENCE_ENTRY, referencePack, referenceDoc, openReference } from "./reference.mjs";
export { rollAttack, damagePool, rollDamage, soakParts, soakPool, soakAndApply, rollRage, promptDamage } from "./combat.mjs";
export { appendToMessage, adjustRoll } from "./helpers.mjs";
export { registerChatListeners } from "./chat.mjs";

/** Re-export helpers used by sheets and macros. */
export { rollPool, Turn };
