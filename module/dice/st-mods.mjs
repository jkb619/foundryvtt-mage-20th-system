/**
 * Storyteller modifiers: bonuses and penalties the Storyteller puts on other people's rolls, e.g. "High gravity: -1 die
 * for everyone in this scene" or "Pip is exhausted: -2 dice on her next roll".
 *
 * Each modifier has a name, an amount, whether it changes the dice pool or the difficulty, who it is on (the selected
 * characters, every player character, or everyone in a scene) and how long it lasts (the next roll, this scene, or until
 * removed). It shows up by itself in the Conditions box of the roll, attack and Cast Magick windows of the characters it
 * is on, marked as the Storyteller's; players see it but cannot change it. Next-roll modifiers are used up by the roll.
 *
 * Stored as flags: on the actor (flags.mta20.stMods) or on the scene (flags.mta20.stMods) for scene-wide ones.
 * Open the window with the scales button in the Token tools, or "/mod" in chat.
 */
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const KEY = "stMods";
const DURATIONS = { next: "Next roll only", scene: "This scene", always: "Until removed" };

const actorMods = actor => (actor?.getFlag?.("mta20", KEY) ?? []).filter(m => m.duration !== "scene" || m.sceneId === canvas.scene?.id);
const sceneMods = scene => scene?.getFlag?.("mta20", KEY) ?? [];
const fmt = m => `${m.value > 0 ? "+" : ""}${m.value} ${m.kind === "dice" ? (Math.abs(m.value) === 1 ? "die" : "dice") : "difficulty"}`;

/** The Storyteller's modifiers that apply to this actor's rolls now, as rows for the Conditions box. */
export function storytellerConditions(actor) {
  const token = actor?.getActiveTokens?.()[0]?.document ?? null;
  const scene = token?.parent ?? canvas?.scene ?? null;
  const own = actorMods(actor).map(m => ({ ...m, where: "actor" }));
  // Scene-wide: everyone on the scene, or only player characters.
  const pc = actor?.hasPlayerOwner;
  const wide = (token ? sceneMods(scene) : []).filter(m => m.who !== "pcs" || pc).map(m => ({ ...m, where: "scene" }));
  return [...own, ...wide].map(m => ({
    id: `st:${m.id}`, stId: m.id, label: `Storyteller: ${m.label}`, kind: m.kind, value: m.value, auto: true, storyteller: true,
    hint: `${DURATIONS[m.duration] ?? ""}${m.where === "scene" ? " · whole scene" : ""}. Set by the Storyteller.`
  }));
}

/** After a roll: use up the next-roll modifiers that were applied to it. */
export async function useUpStorytellerMods(actor, stIds = []) {
  if (!stIds.length || !actor?.isOwner) return;
  const mods = actor.getFlag("mta20", KEY) ?? [];
  const left = mods.filter(m => !(m.duration === "next" && stIds.includes(m.id)));
  if (left.length !== mods.length) await actor.setFlag("mta20", KEY, left);
}

/** Add a modifier to actors or to a scene. */
export async function addStorytellerMod({ target = "selected", label, kind = "dice", value = -1, duration = "scene" }) {
  if (!game.user.isGM) return ui.notifications.warn("Only the Storyteller can add roll modifiers.");
  const mod = { id: foundry.utils.randomID(8), label: String(label || "Modifier").slice(0, 80), kind, value: Number(value) || 0, duration, sceneId: canvas.scene?.id ?? null };
  if (!mod.value) return ui.notifications.warn("Give the modifier an amount (negative for a penalty).");
  if (target === "scene" || target === "scenePcs") {
    if (!canvas.scene) return ui.notifications.warn("No scene is open.");
    if (duration === "next") mod.duration = "scene";
    await canvas.scene.setFlag("mta20", KEY, [...sceneMods(canvas.scene), { ...mod, who: target === "scenePcs" ? "pcs" : "all" }]);
    return [canvas.scene.name];
  }
  const actors = target === "pcs"
    ? game.actors.filter(a => a.hasPlayerOwner && ["mage", "mortal", "sorcerer"].includes(a.type))
    : [...new Set(canvas.tokens?.controlled.map(t => t.actor).filter(Boolean) ?? [])];
  if (!actors.length) return ui.notifications.warn(target === "pcs" ? "No player characters found." : "Select the tokens first (or choose another target).");
  for (const a of actors) await a.setFlag("mta20", KEY, [...(a.getFlag("mta20", KEY) ?? []), mod]);
  return actors.map(a => a.name);
}

async function removeMod(where, docId, modId) {
  const doc = where === "scene" ? game.scenes.get(docId) : game.actors.get(docId);
  if (!doc) return;
  await doc.setFlag("mta20", KEY, (doc.getFlag("mta20", KEY) ?? []).filter(m => m.id !== modId));
}

/** A new scene ends this-scene modifiers on actors (scene-wide ones live on their scene and stop applying elsewhere). */
async function clearOldSceneMods() {
  if (!game.user.isGM) return;
  for (const a of game.actors) {
    const mods = a.getFlag("mta20", KEY);
    if (!mods?.length) continue;
    const keep = mods.filter(m => m.duration !== "scene" || m.sceneId === canvas.scene?.id);
    if (keep.length !== mods.length) await a.setFlag("mta20", KEY, keep);
  }
}

const { ApplicationV2 } = foundry.applications.api;

/** The Storyteller's window: add a modifier, see and remove the ones in play. */
export class StorytellerModsApp extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "mta-st-mods", tag: "form", classes: ["mta20", "mta-st-mods"],
    window: { title: "Roll modifiers (Storyteller)", icon: "fa-solid fa-scale-unbalanced", resizable: true },
    position: { width: 520, height: "auto" },
    form: { handler: StorytellerModsApp.#onAdd, closeOnSubmit: false },
    actions: { remove: StorytellerModsApp.#onRemove }
  };

  async _renderHTML() {
    const sel = canvas.tokens?.controlled.map(t => t.name) ?? [];
    const rows = [];
    if (canvas.scene) for (const m of sceneMods(canvas.scene)) rows.push({ where: "scene", doc: canvas.scene.id, who: m.who === "pcs" ? "Player characters in this scene" : "Everyone in this scene", m });
    for (const a of game.actors) for (const m of a.getFlag("mta20", KEY) ?? []) rows.push({ where: "actor", doc: a.id, who: a.name, m });
    const div = document.createElement("div");
    div.innerHTML = `
      <p class="mta-hint">A bonus or penalty on other people's rolls. It appears in their roll, attack and Cast Magick windows as a Storyteller line they can see but not change. Use a negative amount for a penalty.</p>
      <div class="mta-form-row">
        <label class="grow">What is it? <input type="text" name="label" placeholder="e.g. High gravity" required></label>
        <label>Amount <input type="number" name="value" value="-1" step="1"></label>
        <label>Changes <select name="kind"><option value="dice">the dice pool</option><option value="diff">the difficulty</option></select></label>
      </div>
      <div class="mta-form-row">
        <label class="grow">On <select name="target">
          <option value="scene">Everyone in this scene</option>
          <option value="scenePcs">Player characters in this scene</option>
          <option value="selected" ${sel.length ? "selected" : ""}>Selected tokens${sel.length ? ` (${esc(sel.slice(0, 4).join(", "))}${sel.length > 4 ? "…" : ""})` : " (none selected)"}</option>
          <option value="pcs">Every player character</option></select></label>
        <label>For <select name="duration">${Object.entries(DURATIONS).map(([k, v]) => `<option value="${k}" ${k === "scene" ? "selected" : ""}>${v}</option>`).join("")}</select></label>
      </div>
      <p class="mta-hint">For a difficulty change, a positive amount makes rolls harder (+1 difficulty); for dice, a negative amount takes dice away. "Next roll only" works on characters, not on a whole scene.</p>
      <footer class="form-footer"><button type="submit" class="mta-btn"><i class="fa-solid fa-plus"></i> Add modifier</button></footer>
      <h3>In play</h3>
      ${rows.length ? `<ul class="mta-st-list">${rows.map(r => `<li><b>${esc(r.m.label)}</b> ${fmt(r.m)} <small>${esc(r.who)} · ${DURATIONS[r.m.duration] ?? ""}</small>
        <a data-action="remove" data-where="${r.where}" data-doc="${r.doc}" data-mod="${r.m.id}" data-tooltip="Remove"><i class="fa-solid fa-xmark"></i></a></li>`).join("")}</ul>`
        : `<p class="mta-hint">No Storyteller modifiers in play.</p>`}`;
    return div;
  }

  _replaceHTML(result, content) { content.replaceChildren(result); }

  static async #onAdd(event, form) {
    const f = new foundry.applications.ux.FormDataExtended(form).object;
    const names = await addStorytellerMod({ target: f.target, label: f.label, kind: f.kind, value: f.value, duration: f.duration });
    if (names) ui.notifications.info(`Roll modifier "${f.label}" on ${names.join(", ")}.`);
    this.render();
  }

  static async #onRemove(_e, el) { await removeMod(el.dataset.where, el.dataset.doc, el.dataset.mod); this.render(); }
}

export function openStorytellerMods() {
  if (!game.user.isGM) return ui.notifications.warn("Only the Storyteller can set roll modifiers.");
  return new StorytellerModsApp().render({ force: true });
}

/** The scene's own roll modifiers, in the Scene configuration (Environment tab): the same scene-wide modifiers as the window. */
function sceneConfigBox(app, root) {
  const scene = app.document;
  root.querySelector(".mta-scene-mods")?.remove();
  const box = document.createElement("fieldset");
  box.className = "mta-scene-mods";
  const mods = sceneMods(scene);
  box.innerHTML = `<legend>Roll modifiers (Mage)</legend>
    <p class="hint">Bonuses and penalties on everyone's rolls in this scene (high gravity, choking smoke, a hallowed place). They show in each roll window as a Storyteller line. Weather and darkness above are added by themselves.</p>
    ${mods.length ? `<ul class="mta-st-list">${mods.map(m => `<li><b>${esc(m.label)}</b> ${fmt(m)} <small>${m.who === "pcs" ? "player characters" : "everyone"}</small> <a data-mod="${m.id}" data-tooltip="Remove"><i class="fa-solid fa-xmark"></i></a></li>`).join("")}</ul>` : `<p class="hint">None yet.</p>`}
    <div class="form-fields mta-scene-mod-add"><input type="text" data-f="label" placeholder="e.g. High gravity"><input type="number" data-f="value" value="-1" style="max-width:4em">
      <select data-f="kind"><option value="dice">dice</option><option value="diff">difficulty</option></select>
      <select data-f="who"><option value="all">everyone</option><option value="pcs">player characters</option></select>
      <button type="button" data-add><i class="fa-solid fa-plus"></i> Add</button></div>`;
  // These edit the scene straight away; they never submit the configuration form.
  box.addEventListener("change", ev => ev.stopPropagation());
  box.querySelectorAll("a[data-mod]").forEach(a => a.addEventListener("click", async ev => { ev.preventDefault(); await scene.setFlag("mta20", KEY, sceneMods(scene).filter(m => m.id !== a.dataset.mod)); sceneConfigBox(app, root); }));
  box.querySelector("[data-add]").addEventListener("click", async ev => {
    ev.preventDefault();
    const g = k => box.querySelector(`[data-f=${k}]`).value;
    const value = Number(g("value")) || 0;
    if (!g("label").trim() || !value) return ui.notifications.warn("Give the modifier a name and an amount (negative for a penalty).");
    await scene.setFlag("mta20", KEY, [...sceneMods(scene), { id: foundry.utils.randomID(8), label: g("label").trim().slice(0, 80), kind: g("kind"), value, duration: "scene", sceneId: scene.id, who: g("who") }]);
    sceneConfigBox(app, root);
  });
  const tab = root.querySelector(".tab[data-tab=environment]") ?? root.querySelector(".tab[data-tab=basics]") ?? root.querySelector("form");
  tab?.append(box);
}

export function registerStorytellerMods() {
  Hooks.on("renderSceneConfig", (app, html) => { if (game.user.isGM) sceneConfigBox(app, html instanceof HTMLElement ? html : html[0]); });
  Hooks.on("getSceneControlButtons", controls => {
    const tokens = controls.tokens ?? (Array.isArray(controls) ? controls.find(c => c.name === "token" || c.name === "tokens") : null);
    if (!tokens?.tools || !game.user.isGM) return;
    const tool = { name: "mtaRollMods", order: 95, title: "Roll modifiers for the players (Mage)", icon: "fa-solid fa-scale-unbalanced", button: true, onChange: () => openStorytellerMods() };
    if (Array.isArray(tokens.tools)) tokens.tools.push(tool); else tokens.tools.mtaRollMods = tool;
    const hz = { name: "mtaHazard", order: 96, title: "Hazard: fall, fire, electricity, ramming (Mage)", icon: "fa-solid fa-fire", button: true,
      onChange: () => import("./combat-extras.mjs").then(m => m.openHazard()) };
    if (Array.isArray(tokens.tools)) tokens.tools.push(hz); else tokens.tools.mtaHazard = hz;
    const gd = { name: "mtaGroupDamage", order: 97, title: "Damage the selected tokens (Mage)", icon: "fa-solid fa-burst", button: true,
      onChange: () => import("./combat-extras.mjs").then(m => m.openGroupDamage()) };
    if (Array.isArray(tokens.tools)) tokens.tools.push(gd); else tokens.tools.mtaGroupDamage = gd;
    const ch = { name: "mtaChase", order: 98, title: "Chase: the selected tokens and their vehicles (Mage)", icon: "fa-solid fa-person-running", button: true,
      onChange: () => import("../apps/chase.mjs").then(m => m.openChase()) };
    if (Array.isArray(tokens.tools)) tokens.tools.push(ch); else tokens.tools.mtaChase = ch;
  });
  Hooks.on("chatMessage", (log, message) => {
    const text = String(message).replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").trim();
    if (!/^\/(mod|mods|modifier|modifiers)\b/i.test(text)) return true;
    openStorytellerMods();
    return false;
  });
  Hooks.on("canvasReady", () => clearOldSceneMods());
  // Keep the window up to date when modifiers change elsewhere.
  for (const h of ["updateActor", "updateScene"]) Hooks.on(h, (doc, changed) => {
    if (foundry.utils.hasProperty(changed, `flags.mta20.${KEY}`) || foundry.utils.hasProperty(changed, `flags.mta20.-=${KEY}`)) foundry.applications.instances.get("mta-st-mods")?.render();
  });
}
