/**
 * The world's era (System Settings → "Era"). Modern is M20 as written. Victorian Age (M20 Victorian Age, the
 * "Gaslit Mystery") keeps the same characters and Spheres but changes how magick is judged:
 *  - Coincidental / vulgar / vulgar witnessed become Elegant / Uncanny / Catastrophic (difficulty +3 / +4 / +5;
 *    the summary on p. 130 gives +4 for Uncanny, which p. 138 confirms; one line on p. 131 says +3),
 *    decided by the Territory, not by witnesses (pp. 130-131).
 *  - Paradox is called the Straits: Uncanny earns 1 even when it works, Catastrophic 2; an Elegant botch gives 1
 *    (pp. 131-133). A Flux State Territory doubles the Straits gained (p. 138).
 *  - Quiet can come from a backlash of 7 or more instead of 10 (p. 135).
 *  - Computer is replaced by Finance, a Knowledge (p. 120).
 * Each scene can name its Territory (Scene configuration); the Cast window shows what it favours.
 * The internal style keys stay coincidental / vulgar / witnessed, so rotes, cards and macros keep working.
 */
import { MTA } from "./config.mjs";

export const ERAS = { modern: "Modern (M20)", victorian: "Victorian Age (Gaslit Mystery)" };

export const isVictorian = () => { try { return game.settings.get("mta20", "era") === "victorian"; } catch { return false; } };

/** M20 Victorian Age pp. 137-139: what each Territory favours. */
export const TERRITORIES = {
  "": { label: "Not set", hint: "" },
  heartland: { label: "Heartland of Empire", hint: "Cities and industrial centres. Subtle magick and plausible technology are elegant; theatrical magick is uncanny at best, usually catastrophic. Overt \"superstitious\" workings in daylight and open view are one step harder (highest Sphere + 5) (p. 137)." },
  underworld: { label: "The Occult Underworld", hint: "Séance parlours, catacombs, temples, hidden laboratories. Uncanny magick that suits the place is easier to work here (p. 138)." },
  edges: { label: "The Edges of Dominion", hint: "Rural lands where the old ways hold. A native practitioner's subtle spells are elegant, obvious ones uncanny, extreme ones catastrophic; foreign Arts and Enlightened technology are uncanny at best, often catastrophic (p. 138)." },
  wild: { label: "The Wild Lands", hint: "Deep jungle, open plains, high peaks. Enlightened technology and elaborate rituals are catastrophic unless very subtle; the Straits strike as storms, quakes and blizzards (p. 139)." },
  flux: { label: "Flux State", hint: "A contested battleground: all Straits gained here are doubled, and what is acceptable changes from scene to scene (roll a d10: 1-3 Edges of Dominion, 4-6 Heartland of Empire, 7-10 Wild Lands) (p. 138)." }
};

/**
 * The setting brief every AI request gets in a Victorian world (added in ai/providers.mjs), so characters, stories,
 * items, maps and the co-GM all stay in period.
 */
export const VICTORIAN_BRIEF = `# Setting: the Victorian Age (M20 Victorian Age, the "Gaslit Mystery")
This world is set in the 19th century, roughly 1837-1901, not the present day. Everything you write must fit the period: gaslight, steam, telegraphs, railways, revolvers and muzzle-loaders, carriages, newspapers, séances and secret societies. No computers, telephones before the late 1870s, motorcars before the late 1880s, electricity in ordinary homes, or other modern things, unless they are the Order of Reason's secret marvels.
Terms of the era:
- Magick is Elegant (subtle, fits local beliefs), Uncanny (eerie and noticeable) or Catastrophic (world-shaking), judged by the Territory where it is cast (Heartland of Empire, the Occult Underworld, the Edges of Dominion, the Wild Lands, a Flux State), not by witnesses. Where a field uses the system's style keys, "coincidental" means Elegant and "vulgar" means Uncanny or Catastrophic.
- Paradox is called the Straits; its backlashes favour environmental harm, madness (Quiet), disappearances and slow decline.
- The Technocracy is the Order of Reason, its Conventions are Guilds (Guild of Analytical Reckoners, Society of Celestial Masters, Hippocratic Circle, Guild of Electrodyne Engineers, Void Seekers, Golden Guild, Invisible Exchequers, Lightkeepers, Brotherhood of Mechanicians, Skeleton Keys); its agents are Luminaries.
- The Traditions use their era names: Ahl-i-Batin, Akashayana, Chakravanti, Chorus Celestial, Dream-Speakers, Order of Hermes, Sahajiya, Verbenae. Crafts include the Bata'a, Hollow Ones, Wulong, Comanche Puha, Kopa Loei, Ngoma, Sisters of Hippolyta, Taftani, Dalou'laoshi, Jidai and Zulu Mechanists.
- Characters: the "computer" Ability key stands for Finance in this era. There are no Energy Weapons or Jetpack Abilities. Prefer period gear, weapons and drugs from the lists you are given.
Write about every culture with respect and without slurs or caricature; keep stakes personal and supernatural rather than present-day politics.`;

/** The system blocks for an AI request, with the era brief first in a Victorian world (stable, so prompt caching still works). */
export const withEra = system => isVictorian() && Array.isArray(system) && !system.includes(VICTORIAN_BRIEF) ? [VICTORIAN_BRIEF, ...system] : system;

/** Names that don't exist in the 1800s: left out of the generators' lists and random rolls in a Victorian world. */
export const ANACHRONISMS = new Set(["cyberkinesis", "cyberpathy", "necronics", "u.s. government (project twilight)", "extraordinary citizens of the technocratic union",
  "energy weapons", "jetpack", "computer"]);
export const anachronism = name => isVictorian() && ANACHRONISMS.has(String(name ?? "").toLowerCase());

/** The Territory of a scene (a scene flag), or "" when none is set. */
export const victorianResonance = () => { try { return isVictorian() && game.settings.get("mta20", "victorianResonance"); } catch { return false; } };

export const sceneTerritory = (scene = canvas?.scene) => (isVictorian() && scene?.getFlag("mta20", "territory")) || "";

/** Words the Victorian era renames in the system's windows and chat cards. */
const RENAME = [[/\bParadox\b/g, "Straits"], [/\bCoincidental\b/g, "Elegant"], [/\bcoincidental\b/g, "elegant"],
  [/\bcoincidentally\b/g, "elegantly"], [/\bVulgar\b/g, "Uncanny"], [/\bvulgar\b/g, "uncanny"],
  [/\bTechnocratic Union\b/g, "Order of Reason"], [/\bTechnocracy\b/g, "Order of Reason"], [/\bTechnocrats\b/g, "Luminaries"], [/\bTechnocrat\b/g, "Luminary"]];
const RENAME_TEST = /paradox|coincidental|vulgar|technocra/i;

function relabel(root) {
  if (!root || !isVictorian()) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.parentElement?.closest("textarea, script, style, .editor-content, .ProseMirror")) continue;
    let t = n.nodeValue;
    if (!RENAME_TEST.test(t)) continue;
    for (const [re, to] of RENAME) t = t.replace(re, to);
    n.nodeValue = t;
  }
  for (const el of root.querySelectorAll("[data-tooltip], [title], [placeholder]")) for (const a of ["data-tooltip", "title", "placeholder"]) {
    const v = el.getAttribute(a);
    if (v && RENAME_TEST.test(v)) { let t = v; for (const [re, to] of RENAME) t = t.replace(re, to); el.setAttribute(a, t); }
  }
}

export function registerEra() {
  game.settings.register("mta20", "era", {
    name: "Era",
    hint: "Victorian Age (M20 Victorian Age): magick is Elegant, Uncanny or Catastrophic by the scene's Territory, Paradox is called the Straits, Quiet comes sooner, and Finance replaces Computer. Characters and Spheres are unchanged.",
    scope: "world", config: true, type: String, choices: ERAS, default: "modern", requiresReload: true
  });
  game.settings.register("mta20", "victorianResonance", {
    name: "Victorian Age: Resonance instead of the Straits (optional)",
    hint: "Optional rule (M20 Victorian Age p. 133): a successful Uncanny or Catastrophic casting gives the caster a dot of Resonance, which fades within a day, instead of Straits points. Botches still give the Straits.",
    scope: "world", config: true, type: Boolean, default: false
  });
  if (!isVictorian()) return;
  const st = MTA.castingStyles;
  st.coincidental.label = "Elegant"; st.coincidental.base = 3;
  st.vulgar.label = "Uncanny"; st.vulgar.base = 4;
  st.witnessed.label = "Catastrophic"; st.witnessed.base = 5;
  MTA.abilityLabels.computer = "Finance";
  document.body.classList.add("mta20-victorian");
  Hooks.on("renderApplicationV2", (app, el) => {
    if (el?.classList?.contains("mta20") || app.document?.documentName === "Actor") relabel(el);
    // The AI windows say which era they write for.
    if (el?.matches?.(".mta-generator, .mta-tarot, .mta-item-gen, #mta20-cogm, .mta-journal-gen, .mta-maptest, .mta-builder")) {
      const title = el.querySelector(".window-header .window-title");
      if (title && !title.querySelector(".mta-era-badge")) title.insertAdjacentHTML("beforeend", ` <span class="mta-era-badge">Victorian Age</span>`);
    }
  });
  Hooks.on("renderChatMessageHTML", (msg, el) => { if (msg.getFlag?.("mta20", "kind")) relabel(el); });
  // The scene's Territory, in the Scene configuration (Basics tab).
  Hooks.on("renderSceneConfig", (app, html) => {
    if (!game.user.isGM) return;
    const root = html instanceof HTMLElement ? html : html[0];
    if (root.querySelector(".mta-territory")) return;
    const cur = app.document.getFlag("mta20", "territory") ?? "";
    const box = document.createElement("div");
    box.className = "form-group mta-territory";
    box.innerHTML = `<label>Territory (Victorian)</label><div class="form-fields"><select>${Object.entries(TERRITORIES).map(([k, t]) =>
      `<option value="${k}" ${k === cur ? "selected" : ""}>${t.label}</option>`).join("")}</select></div>
      <p class="hint">Decides what magick is elegant, uncanny or catastrophic here (M20 Victorian Age pp. 137-139). The Cast window shows it.</p>`;
    box.querySelector("select").addEventListener("change", ev => { ev.stopPropagation(); app.document.setFlag("mta20", "territory", ev.target.value); });
    const where = root.querySelector(".tab[data-tab=basics] .form-group") ?? root.querySelector(".form-group");
    if (where) where.before(box); else root.querySelector("form, .window-content")?.prepend(box);
  });
}
