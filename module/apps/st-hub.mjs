/**
 * The Storyteller's hub: every setting and tool of the system in one window, grouped, with the AI tools shown only
 * when the kind of AI they need is set up (a text key doesn't make videos). Opened from System Settings, the token
 * controls, the chat command /st, or game.mta20.hub().
 */
import { aiCaps, AI_KINDS } from "../ai/caps.mjs";

const { ApplicationV2 } = foundry.applications.api;
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const M = () => game.mta20;
const menu = key => () => { const m = game.settings.menus.get(`mta20.${key}`); if (m) new m.type().render(true); };

/** The tools: needs = the AI kind(s) they need ("music|sfx" = either). */
const SECTIONS = [
  { title: "Set up", icon: "fa-gears", tools: [
    { label: "Welcome guide", icon: "fa-circle-info", hint: "The tools, the AI features, costs, and your PDFs", run: () => M().welcome() },
    { label: "PDF library", icon: "fa-book", hint: "Your Mage PDFs: for the AI, /rule lookups and the optional rules", run: menu("pdfLibraryMenu") },
    { label: "AI Assistant", icon: "fa-wand-magic-sparkles", hint: "Providers and keys: text, pictures, video, voice, music, sound effects", run: () => M().aiSettings() },
    { label: "Optional rules", icon: "fa-scroll", hint: "Every optional rule in your books, off by default", run: menu("optionalRulesMenu") },
    { label: "Co-GM and Claude Desktop", icon: "fa-plug", hint: "The co-GM bridge for Claude Desktop", run: menu("cogmSetup") },
    { label: "Sphere sounds", icon: "fa-volume-high", hint: "The sound each Sphere makes when magick lands: built in, your own files, or AI-made", run: menu("sphereSoundMenu") },
    { label: "System settings", icon: "fa-sliders", hint: "The era, Paradox, automation and the rest", run: () => game.settings.sheet.render(true) },
    { label: "AI costs", icon: "fa-coins", hint: "What each provider and feature has cost", run: () => import("../ai/session-usage.mjs").then(m => m.showCostTracker()), needs: "text|images|video|voice|music|sfx" }
  ] },
  { title: "Run the scene", icon: "fa-masks-theater", tools: [
    { label: "Co-GM", icon: "fa-hat-wizard", hint: "An AI second Storyteller: rules, drafts, NPC turns, or the whole game", run: () => M().cogm(), needs: "text" },
    { label: "Roll modifiers", icon: "fa-scale-unbalanced", hint: "A bonus or penalty on the players' rolls: the blizzard, high gravity", run: () => import("../dice/st-mods.mjs").then(m => m.openStorytellerMods()) },
    { label: "Chase", icon: "fa-person-running", hint: "A chase in legs around a lead track, on foot or in vehicles", run: () => M().chase() },
    { label: "Group damage", icon: "fa-burst", hint: "Damage several tokens at once, each soaking", run: () => import("../dice/combat-extras.mjs").then(m => m.openGroupDamage()) },
    { label: "Hazards", icon: "fa-fire", hint: "Falls, fire, electricity, ramming", run: () => import("../dice/combat-extras.mjs").then(m => m.openHazard()) },
    { label: "Reality Ledger", icon: "fa-scale-balanced", hint: "Consensus, Paradox and what the world has noticed", run: () => M().ledger() },
    { label: "Rule lookup", icon: "fa-magnifying-glass", hint: "Type /rule and a question in chat, e.g. /rule soak aggravated", run: () => ui.notifications.info("Type /rule and your question in chat, e.g. /rule soak aggravated.") },
    { label: "Cues", icon: "fa-clapperboard", hint: "Voices, sounds, music, videos and pictures, ready to play at any moment (/cues)", run: () => M().cues.open() },
    { label: "Soundscape", icon: "fa-music", hint: "Music and sound for the scene", run: () => M().soundscape.open() },
    { label: "Session recap", icon: "fa-clock-rotate-left", hint: "The AI writes up the session from the chat log", run: () => M().sessionRecap(), needs: "text" },
    { label: "Previously on…", icon: "fa-film", hint: "A recap of last time, read to the table", run: () => M().previouslyOn() }
  ] },
  { title: "Create", icon: "fa-wand-sparkles", tools: [
    { label: "Character builder", icon: "fa-user-pen", hint: "Build a character by hand, step by step", run: () => M().builder() },
    { label: "Character generator", icon: "fa-user-astronaut", hint: "A character from a description, or rolled at random without AI", run: () => M().generator() },
    { label: "Item creator", icon: "fa-gem", hint: "Weapons, Wonders, vehicles, rotes… from a description", run: () => M().itemCreator(), needs: "text" },
    { label: "Adventure and journals", icon: "fa-book-open", hint: "Adventures, NPCs and handouts", run: () => M().journal(), needs: "text" },
    { label: "Chronicle", icon: "fa-timeline", hint: "What the adventures have done to the world: factions, schemes, consequences, the recurring cast (/chronicle)", run: () => import("./chronicle.mjs").then(m => m.openChronicle()) },
    { label: "Player handout", icon: "fa-envelope-open-text", hint: "A picture or video clip with text, made by hand or with AI, shown to the players when you choose", run: () => M().handout() },
    { label: "Scene builder", icon: "fa-map", hint: "A map with walls, lights and zones", run: () => M().sceneBuilder(), needs: "text|images" },
    { label: "Effect translator", icon: "fa-language", hint: "What Spheres an idea takes", run: () => M().translator(), needs: "text" },
    { label: "Tarot", icon: "fa-star", hint: "A reading for the story", run: () => M().tarot() }
  ] }
];

export class StorytellerHub extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "mta20-st-hub", classes: ["mta20", "mta-st-hub"],
    window: { title: "Storyteller tools", icon: "fa-solid fa-chess-king", resizable: true },
    position: { width: 640, height: "auto" },
    actions: { tool: StorytellerHub.#onTool }
  };

  async _renderHTML() {
    const caps = aiCaps();
    const can = t => !t.needs || String(t.needs).split("|").some(k => caps[k]);
    const hidden = SECTIONS.flatMap(s => s.tools).filter(t => !can(t));
    const div = document.createElement("div");
    div.innerHTML = `${SECTIONS.map((s, si) => `<section class="mta-hub-sec"><h3><i class="fa-solid ${s.icon}"></i> ${esc(s.title)}</h3><div class="mta-hub-grid">
      ${s.tools.map((t, ti) => can(t) ? `<button type="button" class="mta-hub-tool" data-action="tool" data-s="${si}" data-t="${ti}" data-tooltip="${esc(t.hint)}"><i class="fa-solid ${t.icon}"></i><span>${esc(t.label)}</span></button>` : "").join("")}
      </div></section>`).join("")}
      <p class="mta-hint">AI set up in this browser: ${Object.entries(AI_KINDS).map(([k, l]) => `<span class="${caps[k] ? "mta-good" : "mta-off"}">${caps[k] ? "✓" : "–"} ${l}</span>`).join(" · ")}.
      ${hidden.length ? ` ${hidden.length} AI tool${hidden.length > 1 ? "s are" : " is"} hidden until ${hidden.length > 1 ? "their" : "its"} kind of AI is set up (${esc(hidden.map(t => t.label).join(", "))}).` : ""}</p>`;
    return div;
  }
  _replaceHTML(result, content) { content.replaceChildren(result); }
  static #onTool(event, el) { const t = SECTIONS[el.dataset.s]?.tools[el.dataset.t]; return t?.run(); }
}

export function openHub() {
  if (!game.user.isGM) return ui.notifications.warn("The Storyteller tools are for the Storyteller.");
  return new StorytellerHub().render({ force: true });
}

export function registerHub() {
  game.settings.registerMenu("mta20", "stHubMenu", {
    name: "Storyteller tools", label: "Open the Storyteller tools", icon: "fa-solid fa-chess-king",
    hint: "Every setting and tool of the system in one place: set-up, running the scene, and creating.", type: StorytellerHub, restricted: true
  });
  Hooks.on("chatMessage", (log, message) => {
    const text = String(message).replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").trim();
    if (!/^\/(st|storyteller|tools)\b/i.test(text)) return true;
    openHub(); return false;
  });
  Hooks.on("getSceneControlButtons", controls => {
    if (!game.user.isGM) return;
    const tokens = controls.tokens ?? (Array.isArray(controls) ? controls.find(c => c.name === "token" || c.name === "tokens") : null);
    if (!tokens?.tools) return;
    const tool = { name: "mtaHub", order: 90, title: "Storyteller tools (Mage)", icon: "fa-solid fa-chess-king", button: true, onChange: () => openHub() };
    if (Array.isArray(tokens.tools)) tokens.tools.push(tool); else tokens.tools.mtaHub = tool;
  });
}
