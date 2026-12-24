/**
 * Dice So Nice support: a purple and gold colour set in the Mage theme. It is registered as the
 * preferred one, so players who haven't chosen their own dice colours roll it; a player's own
 * choice in Dice So Nice's settings still wins. Does nothing when Dice So Nice isn't enabled.
 */
import { t } from "../i18n.mjs";

export const MTA_COLORSET = {
  name: "mta20-purple-gold",
  description: "Mage: Purple & Gold",
  category: "Mage: the Ascension",
  foreground: "#e9c75f",
  background: "#4b1f7a",
  outline: "#2a0f45",
  edge: "#d4af37",
  texture: "none",
  material: "metal"
};

export function registerDiceSoNice() {
  Hooks.once("diceSoNiceReady", dice3d => {
    // The shown names in the player's language (translations are loaded by the time Dice So Nice is ready).
    dice3d.addColorset({ ...MTA_COLORSET, description: t("MTA20.Dice.DiceSoNice.Description"), category: t("MTA20.Dice.DiceSoNice.Category") }, "preferred");
  });
}
