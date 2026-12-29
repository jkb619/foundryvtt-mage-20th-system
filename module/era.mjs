/**
 * The world's era (System Settings → "Era"). Modern is M20 as written. Victorian Age (M20 Victorian Age, the
 * "Gaslit Mystery") keeps the same characters and Spheres but changes how magick is judged:
 *  - Coincidental / vulgar / vulgar witnessed become Elegant / Uncanny / Catastrophic (difficulty +3 / +4 / +5;
 *    the summary on p. 130 gives +4 for Uncanny, which p. 138 confirms; one line on p. 131 says +3),
 *    decided by the Territory, not by witnesses (pp. 130-131).
 *  - Paradox is called the Straits: Uncanny earns 1 even when it works, Catastrophic 2; an Elegant botch gives 1
 *    (pp. 130-131). A failed (not botched) Uncanny or Catastrophic casting gains 1, as a failed vulgar Effect does in
 *    M20, since Paradox rules apply to the Straits unless noted (p. 133). A Flux State Territory doubles the Straits
 *    gained (p. 139). Optional: 1 dot of Resonance instead of the Straits for a successful Uncanny or Catastrophic
 *    casting (pp. 133-134).
 *  - Quiet can come from a backlash of 7 or more instead of 10 (p. 135).
 *  - Computer is replaced by Finance, a Knowledge (p. 120).
 * Each scene can name its Territory (Scene configuration); the Cast window shows what it favours.
 * The internal style keys stay coincidental / vulgar / witnessed, so rotes, cards and macros keep working.
 */
import { MTA } from "./config.mjs";
import { t } from "./i18n.mjs";

/** The era setting's choices (keys: Foundry localizes them in its settings window). */
export const ERAS = { modern: "MTA20.Settings.era.Choices.modern", victorian: "MTA20.Settings.era.Choices.victorian" };

/** The era: the viewed scene's own (Configure Scene → Set in, Era) if it has one, else the world's. */
export const isVictorian = () => {
  try {
    const own = globalThis.canvas?.scene?.getFlag?.("mta20", "era");
    if (own) return own === "victorian";
    return game.settings.get("mta20", "era") === "victorian";
  } catch { return false; }
};

/**
 * M20 Victorian Age pp. 137-139: what each Territory favours. Deliberately hints only: the Cast window shows the
 * Territory's hint (the Heartland's +5 for overt "superstitious" workings in daylight included) and leaves the call to
 * the Storyteller, who sets the style; no Territory changes a difficulty by itself. Only the Flux State's doubled
 * Straits is applied (dice/cast.mjs). label and hint are in Foundry's language (getters);
 * labelEn and hintEn are the English, for AI instructions and context.
 */
const territory = (labelKey, hintKey, labelEn, hintEn) => ({
  get label() { return t(labelKey); }, get hint() { return hintKey ? t(hintKey) : ""; }, labelEn, hintEn
});
export const TERRITORIES = {
  "": territory("MTA20.Era.Territory.None.Label", null, "Not set", ""),
  heartland: territory("MTA20.Era.Territory.Heartland.Label", "MTA20.Era.Territory.Heartland.Hint", "Heartland of Empire", "Cities and industrial centres. Subtle magick and plausible technology are elegant; theatrical magick is uncanny at best, usually catastrophic. Overt \"superstitious\" workings in daylight and open view are one step harder (highest Sphere + 5) (pp. 137-138)."),
  underworld: territory("MTA20.Era.Territory.Underworld.Label", "MTA20.Era.Territory.Underworld.Hint", "The Occult Underworld", "Séance parlours, catacombs, temples, hidden laboratories. Uncanny magick that suits the place is easier to work here (p. 138)."),
  edges: territory("MTA20.Era.Territory.Edges.Label", "MTA20.Era.Territory.Edges.Hint", "The Edges of Dominion", "Rural lands where the old ways hold. A native practitioner's subtle spells are elegant, obvious ones uncanny, extreme ones catastrophic; foreign Arts and Enlightened technology are uncanny at best, often catastrophic (p. 138)."),
  wild: territory("MTA20.Era.Territory.Wild.Label", "MTA20.Era.Territory.Wild.Hint", "The Wild Lands", "Deep jungle, open plains, high peaks. Enlightened technology and elaborate rituals are catastrophic unless very subtle; the Straits strike as storms, quakes and blizzards (p. 139)."),
  flux: territory("MTA20.Era.Territory.Flux.Label", "MTA20.Era.Territory.Flux.Hint", "Flux State", "A contested battleground: all Straits gained here are doubled, and what is acceptable changes from scene to scene (roll a d10: 1-3 Edges of Dominion, 4-6 Heartland of Empire, 7-10 Wild Lands) (pp. 138-139).")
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

/** Fixed prompt wording that names the modern setting, and what it says in a Victorian world. */
const MODERN_WORDING = [
  [/\(modern World of Darkness\)/g, "(World of Darkness in the Victorian Age, the 19th century)"],
  [/World of Darkness: modern, gritty, uncanny/g, "World of Darkness in the Victorian Age: gaslit, foggy, uncanny"],
  [/World of Darkness mood: modern, gritty, moody light/g, "World of Darkness mood: the Victorian Age, gaslit, foggy, moody light, period costume and places"],
  [/modern urban gothic tabletop RPG \(World of Darkness(?:, present day)?\)/g, "gothic tabletop RPG set in the Victorian Age (World of Darkness, 19th century)"]
];
const eraWording = t => typeof t === "string" ? MODERN_WORDING.reduce((s, [re, to]) => s.replace(re, to), t) : t;

/**
 * The system blocks for an AI request: in a Victorian world the era brief comes first and fixed wording that names the
 * modern setting is changed to the Victorian one (the same text each time, so prompt caching still works).
 */
export const withEra = system => isVictorian() && Array.isArray(system) && !system.includes(VICTORIAN_BRIEF) ? [VICTORIAN_BRIEF, ...system.map(eraWording)] : system;

/** How a picture prompt names the game: "modern urban gothic ..." or its Victorian equivalent. */
export const eraArt = () => isVictorian() ? "gothic tabletop RPG set in the Victorian Age (World of Darkness, 19th century)" : "modern urban gothic tabletop RPG (World of Darkness, present day)";

const ERA_VISUAL = "Setting: the Victorian era, the 19th century (about 1837-1901). Period clothing, hairstyles, buildings, furniture, lighting (gaslight, oil lamps, candles) and objects only; nothing modern (no cars, telephones, electric street lights, plastic, modern clothes or modern guns).";
const ERA_MUSIC = "Setting: the Victorian era, the 19th century. Period instruments only (strings, piano, harmonium, church organ, brass band, music box, folk instruments of the place); no synthesisers, electric guitars, drum kits or drum machines.";
const ERA_SFX = "Victorian era, 19th century: period sounds only, nothing modern (no cars, sirens, phones, electric hum).";
const withLine = (p, line, max) => { p = String(p ?? ""); if (!isVictorian() || p.includes(line)) return p; return `${p.slice(0, max - line.length - 1)}\n${line}`; };
/** A picture or video prompt with the period line added in a Victorian world (kept under the providers' length limits). */
export const eraVisual = (p, max = 2000) => withLine(eraWording(p), ERA_VISUAL, max);
/** A music prompt with the period line added in a Victorian world. */
export const eraMusic = p => withLine(p, ERA_MUSIC, 2000);
/** A sound-effect prompt with the period line added in a Victorian world. */
export const eraSfx = p => withLine(p, ERA_SFX, 450);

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
const rename = t => RENAME_TEST.test(t) ? RENAME.reduce((s, [re, to]) => s.replace(re, to), t) : t;

/** An HTML string with the era's words in its text (not in tags or attributes): for pages built outside Foundry's windows, such as the printed sheet. */
export const eraHtml = html => isVictorian() ? String(html).replace(/>([^<]+)</g, (m, t) => `>${rename(t)}<`) : html;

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
    name: "MTA20.Settings.era.Name",
    hint: "MTA20.Settings.era.Hint",
    scope: "world", config: true, type: String, choices: ERAS, default: "modern", requiresReload: true
  });
  game.settings.register("mta20", "victorianResonance", {
    name: "MTA20.Settings.victorianResonance.Name",
    hint: "MTA20.Settings.victorianResonance.Hint",
    scope: "world", config: false, type: Boolean, default: false
  });
  if (isVictorian()) active = applyEra();
  // A scene can be set in another era than the world's: the labels (Elegant / Uncanny / Catastrophic, the Straits, Finance)
  // follow the scene being viewed, as the rules already do.
  Hooks.on("canvasReady", syncEra);
  Hooks.on("updateScene", (scene, changed) => { if (scene.id === globalThis.canvas?.scene?.id && foundry.utils.hasProperty(changed, "flags.mta20")) syncEra(); });
}

let active = null;   // the restore function while the era's tables are applied
/** Apply or put back the era's tables when the viewed scene's era differs from what's applied; open sheets redraw. */
export function syncEra() {
  const want = isVictorian();
  if (want === !!active) return;
  if (want) active = applyEra(); else { active(); active = null; }
  for (const app of foundry.applications.instances.values()) if (app.rendered && app.document?.documentName === "Actor") app.render();
}

let hooked = false;
/**
 * The Victorian era's tables (style names and difficulties, Finance for Computer) and its relabelling hooks. Runs at load
 * in a Victorian world; also callable later (a test with a Victorian scene). Returns a function that puts the modern
 * tables back. The hooks are added once and look at the era each time, so they do nothing once it's modern again.
 */
export function applyEra() {
  const saved = { styles: foundry.utils.deepClone(MTA.castingStyles), en: foundry.utils.deepClone(MTA.en?.castingStyles ?? {}), computer: MTA.abilityLabels.computer, enComputer: MTA.en?.abilityLabels?.computer,
    tech: { ...MTA.sphereTechLabels } };
  // The Order of Reason's Sphere names (VA p. 130): no Data yet (Correspondence keeps its name); Cosmologia; Essentia.
  for (const k of Object.keys(MTA.sphereTechLabels)) delete MTA.sphereTechLabels[k];
  Object.assign(MTA.sphereTechLabels, { spirit: "Cosmologia", prime: "Essentia" });
  // The era's names: English now (and in MTA.en, for the AI), in Foundry's language once its translations are loaded
  // (this runs after the tables are localized at i18nInit, see mta20.mjs).
  const ERA_NAMES = { coincidental: "Elegant", vulgar: "Uncanny", witnessed: "Catastrophic" };
  const st = MTA.castingStyles;
  st.coincidental.base = 3; st.vulgar.base = 4; st.witnessed.base = 5;
  for (const [k, label] of Object.entries(ERA_NAMES)) { st[k].label = label; if (MTA.en?.castingStyles?.[k]) MTA.en.castingStyles[k].label = label; }
  MTA.abilityLabels.computer = "Finance";
  if (MTA.en?.abilityLabels) MTA.en.abilityLabels.computer = "Finance";
  const localized = () => { for (const k of Object.keys(ERA_NAMES)) st[k].label = t(`MTA20.Era.Style.${k}`); MTA.abilityLabels.computer = t("MTA20.Era.Finance"); };
  if (game.i18n?.translations && Object.keys(game.i18n.translations).length) localized(); else Hooks.once("i18nInit", localized);
  document.body.classList.add("mta20-victorian");
  const restore = () => {
    for (const [k, v] of Object.entries(saved.styles)) Object.assign(MTA.castingStyles[k], v);
    for (const [k, v] of Object.entries(saved.en)) if (MTA.en?.castingStyles?.[k]) Object.assign(MTA.en.castingStyles[k], v);
    MTA.abilityLabels.computer = saved.computer; if (MTA.en?.abilityLabels) MTA.en.abilityLabels.computer = saved.enComputer;
    for (const k of Object.keys(MTA.sphereTechLabels)) delete MTA.sphereTechLabels[k];
    Object.assign(MTA.sphereTechLabels, saved.tech);
    document.body.classList.remove("mta20-victorian");
  };
  if (hooked) return restore;
  hooked = true;
  Hooks.on("renderApplicationV2", (app, el) => {
    if (el?.classList?.contains("mta20") || app.document?.documentName === "Actor") relabel(el);
    // The AI windows say which era they write for.
    if (isVictorian() && el?.matches?.(".mta-generator, .mta-tarot, .mta-item-gen, #mta20-cogm, .mta-journal-gen, .mta-maptest, .mta-builder, .mta-translator, .mta-scape, .mta-scape-menu, .mta-seeking, .mta-sorc-ai")) {
      const title = el.querySelector(".window-header .window-title");
      if (title && !title.querySelector(".mta-era-badge")) title.insertAdjacentHTML("beforeend", ` <span class="mta-era-badge">${t("MTA20.Era.Badge")}</span>`);
    }
  });
  // System cards (flagged, or built with the system's classes); players' own words are left alone.
  Hooks.on("renderChatMessageHTML", (msg, el) => { if (msg.getFlag?.("mta20", "kind") || el?.querySelector?.(".message-content [class*='mta-'], .message-content .mta20")) relabel(el); });
  // The scene's Territory, in the Scene configuration (Basics tab).
  Hooks.on("renderSceneConfig", (app, html) => {
    if (!game.user.isGM || !isVictorian()) return;
    const root = html?.nodeType === 1 ? html : html[0];
    if (root.querySelector(".mta-territory")) return;
    const cur = app.document.getFlag("mta20", "territory") ?? "";
    const box = document.createElement("div");
    box.className = "form-group mta-territory";
    box.innerHTML = `<label>${t("MTA20.Era.TerritoryField.Label")}</label><div class="form-fields"><select>${Object.entries(TERRITORIES).map(([k, t]) =>
      `<option value="${k}" ${k === cur ? "selected" : ""}>${t.label}</option>`).join("")}</select></div>
      <p class="hint">${t("MTA20.Era.TerritoryField.Hint")}</p>`;
    box.querySelector("select").addEventListener("change", ev => { ev.stopPropagation(); app.document.setFlag("mta20", "territory", ev.target.value); });
    const where = root.querySelector(".tab[data-tab=basics] .form-group") ?? root.querySelector(".form-group");
    if (where) where.before(box); else root.querySelector("form, .window-content")?.prepend(box);
  });
  return restore;
}
