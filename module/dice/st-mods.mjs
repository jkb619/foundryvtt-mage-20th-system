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
import { t } from "../i18n.mjs";
import { matches, appliesChoices, appliesLabel, castAsDiff } from "./bonuses.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const KEY = "stMods";
const DURATIONS = { get next() { return t("MTA20.StMods.Duration.Next"); }, get scene() { return t("MTA20.StMods.Duration.Scene"); }, get always() { return t("MTA20.StMods.Duration.Always"); } };

const actorMods = actor => (actor?.getFlag?.("mta20", KEY) ?? []).filter(m => m.duration !== "scene" || m.sceneId === canvas.scene?.id);
const sceneMods = scene => scene?.getFlag?.("mta20", KEY) ?? [];
const fmt = m => t(m.kind === "dice" ? (Math.abs(m.value) === 1 ? "MTA20.Conditions.Fmt.DiceOne" : "MTA20.Conditions.Fmt.DiceOther") : "MTA20.Conditions.Fmt.Diff", { n: `${m.value > 0 ? "+" : ""}${m.value}` });

/** What a Storyteller line in the Conditions box starts with ("Storyteller:"), so the roll card can leave it off. */
export const storytellerPrefix = () => t("MTA20.StMods.CondLabel", { label: "" }).trimEnd();

/** The Storyteller's modifiers that apply to this actor's rolls now, as rows for the Conditions box. */
export function storytellerConditions(actor, ctx = null) {
  const token = actor?.getActiveTokens?.()[0]?.document ?? null;
  const scene = token?.parent ?? canvas?.scene ?? null;
  const own = actorMods(actor).map(m => ({ ...m, where: "actor" }));
  // Scene-wide: everyone on the scene, or only player characters.
  const pc = actor?.hasPlayerOwner;
  const wide = (token ? sceneMods(scene) : []).filter(m => m.who !== "pcs" || pc).map(m => ({ ...m, where: "scene" }));
  // A modifier scoped to one kind of roll (dodge, Perception...) only shows on those.
  // On a casting roll an all-rolls dice modifier is offered unticked: Arete isn't a usual dice pool, so it counts only if ticked.
  const castOpt = m => ctx?.kind === "cast" && m.kind === "dice" && (m.applies ?? "all") === "all";
  return [...own, ...wide].filter(m => matches(m.applies ?? "all", ctx)).map(m => ({
    id: `st:${m.id}`, stId: m.id, label: t("MTA20.StMods.CondLabel", { label: m.label }), kind: m.kind, value: m.value, auto: true, storyteller: true, applies: m.applies ?? "all",
    ...(castOpt(m) ? { off: true } : {}),
    hint: [t(m.where === "scene" ? "MTA20.StMods.CondHintScene" : "MTA20.StMods.CondHint", { duration: DURATIONS[m.duration] ?? "" }), castOpt(m) ? t("MTA20.StMods.CastOptional") : ""].filter(Boolean).join(" ")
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
export async function addStorytellerMod({ target = "selected", label, kind = "dice", value = -1, duration = "scene", applies = "all" }) {
  if (!game.user.isGM) return ui.notifications.warn(t("MTA20.StMods.Warn.GMOnlyAdd"));
  // (one for casting is a difficulty change: no dice into Arete)
  const mod = castAsDiff({ id: foundry.utils.randomID(8), label: String(label || t("MTA20.StMods.DefaultLabel")).slice(0, 80), kind, value: Number(value) || 0, duration, sceneId: canvas.scene?.id ?? null, applies: String(applies || "all") });
  if (!mod.value) return ui.notifications.warn(t("MTA20.StMods.Warn.NoAmount"));
  if (target === "scene" || target === "scenePcs") {
    if (!canvas.scene) return ui.notifications.warn(t("MTA20.StMods.Warn.NoScene"));
    if (duration === "next") mod.duration = "scene";
    await canvas.scene.setFlag("mta20", KEY, [...sceneMods(canvas.scene), { ...mod, who: target === "scenePcs" ? "pcs" : "all" }]);
    return [canvas.scene.name];
  }
  const actors = target === "pcs"
    ? game.actors.filter(a => a.hasPlayerOwner && ["mage", "mortal", "sorcerer"].includes(a.type))
    : [...new Set(canvas.tokens?.controlled.map(t => t.actor).filter(Boolean) ?? [])];
  if (!actors.length) return ui.notifications.warn(t(target === "pcs" ? "MTA20.StMods.Warn.NoPcs" : "MTA20.StMods.Warn.NoTokens"));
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
    window: { title: "MTA20.StMods.App.Title", icon: "fa-solid fa-scale-unbalanced", resizable: true },
    position: { width: 520, height: "auto" },
    form: { handler: StorytellerModsApp.#onAdd, closeOnSubmit: false },
    actions: { remove: StorytellerModsApp.#onRemove }
  };

  async _renderHTML() {
    const sel = canvas.tokens?.controlled.map(t => t.name) ?? [];
    const rows = [];
    if (canvas.scene) for (const m of sceneMods(canvas.scene)) rows.push({ where: "scene", doc: canvas.scene.id, who: t(m.who === "pcs" ? "MTA20.StMods.Target.ScenePcs" : "MTA20.StMods.Target.Scene"), m });
    for (const a of game.actors) for (const m of a.getFlag("mta20", KEY) ?? []) rows.push({ where: "actor", doc: a.id, who: a.name, m });
    const div = document.createElement("div");
    div.innerHTML = `
      <p class="mta-hint">${t("MTA20.StMods.App.Lead")}</p>
      <div class="mta-form-row">
        <label class="grow">${t("MTA20.StMods.App.What")} <input type="text" name="label" placeholder="${t("MTA20.StMods.App.WhatPlaceholder")}" required></label>
        <label>${t("MTA20.StMods.App.Amount")} <input type="number" name="value" value="-1" step="1"></label>
        <label>${t("MTA20.StMods.App.Changes")} <select name="kind"><option value="dice">${t("MTA20.StMods.App.KindDice")}</option><option value="diff">${t("MTA20.StMods.App.KindDiff")}</option></select></label>
      </div>
      <div class="mta-form-row">
        <label class="grow">${t("MTA20.StMods.App.On")} <select name="target">
          <option value="scene">${t("MTA20.StMods.Target.Scene")}</option>
          <option value="scenePcs">${t("MTA20.StMods.Target.ScenePcs")}</option>
          <option value="selected" ${sel.length ? "selected" : ""}>${sel.length ? t("MTA20.StMods.Target.SelectedSome", { names: `${esc(sel.slice(0, 4).join(", "))}${sel.length > 4 ? "…" : ""}` }) : t("MTA20.StMods.Target.SelectedNone")}</option>
          <option value="pcs">${t("MTA20.StMods.Target.Pcs")}</option></select></label>
        <label>${t("MTA20.StMods.App.For")} <select name="duration">${Object.entries(DURATIONS).map(([k, v]) => `<option value="${k}" ${k === "scene" ? "selected" : ""}>${v}</option>`).join("")}</select></label>
      </div>
      <div class="mta-form-row">
        <label class="grow">${t("MTA20.Bonus.AppliesTo")} <select name="applies">${appliesChoices().map(c => `<option value="${c.value}">${esc(c.label)}</option>`).join("")}</select></label>
      </div>
      <p class="mta-hint">${t("MTA20.StMods.App.AmountHint")}</p>
      <footer class="form-footer"><button type="submit" class="mta-btn"><i class="fa-solid fa-plus"></i> ${t("MTA20.StMods.App.AddButton")}</button></footer>
      <h3>${t("MTA20.StMods.App.InPlay")}</h3>
      ${rows.length ? `<ul class="mta-st-list">${rows.map(r => `<li><b>${esc(r.m.label)}</b> ${fmt(r.m)} <small>${esc(appliesLabel(r.m.applies ?? "all"))} · ${esc(r.who)} · ${DURATIONS[r.m.duration] ?? ""}</small>
        <a data-action="remove" data-where="${r.where}" data-doc="${r.doc}" data-mod="${r.m.id}" data-tooltip="${t("MTA20.Common.Remove")}"><i class="fa-solid fa-xmark"></i></a></li>`).join("")}</ul>`
        : `<p class="mta-hint">${t("MTA20.StMods.App.NoneInPlay")}</p>`}`;
    return div;
  }

  _replaceHTML(result, content) { content.replaceChildren(result); }

  static async #onAdd(event, form) {
    const f = new foundry.applications.ux.FormDataExtended(form).object;
    const names = await addStorytellerMod({ target: f.target, label: f.label, kind: f.kind, value: f.value, duration: f.duration, applies: f.applies });
    if (names) ui.notifications.info(t("MTA20.StMods.Added", { label: f.label, names: names.join(", ") }));
    this.render();
  }

  static async #onRemove(_e, el) { await removeMod(el.dataset.where, el.dataset.doc, el.dataset.mod); this.render(); }
}

export function openStorytellerMods() {
  if (!game.user.isGM) return ui.notifications.warn(t("MTA20.StMods.Warn.GMOnlySet"));
  return new StorytellerModsApp().render({ force: true });
}

/** The scene's own roll modifiers, in the Scene configuration (Environment tab): the same scene-wide modifiers as the window. */
function sceneConfigBox(app, root) {
  const scene = app.document;
  root.querySelector(".mta-scene-mods")?.remove();
  const box = document.createElement("fieldset");
  box.className = "mta-scene-mods";
  const mods = sceneMods(scene);
  box.innerHTML = `<legend>${t("MTA20.StMods.Scene.Legend")}</legend>
    <p class="hint">${t("MTA20.StMods.Scene.Hint")}</p>
    ${mods.length ? `<ul class="mta-st-list">${mods.map(m => `<li><b>${esc(m.label)}</b> ${fmt(m)} <small>${t(m.who === "pcs" ? "MTA20.StMods.Scene.WhoPcs" : "MTA20.StMods.Scene.WhoAll")}</small> <a data-mod="${m.id}" data-tooltip="${t("MTA20.Common.Remove")}"><i class="fa-solid fa-xmark"></i></a></li>`).join("")}</ul>` : `<p class="hint">${t("MTA20.StMods.Scene.None")}</p>`}
    <div class="form-fields mta-scene-mod-add"><input type="text" data-f="label" placeholder="${t("MTA20.StMods.App.WhatPlaceholder")}"><input type="number" data-f="value" value="-1" style="max-width:4em">
      <select data-f="kind"><option value="dice">${t("MTA20.StMods.Scene.KindDice")}</option><option value="diff">${t("MTA20.StMods.Scene.KindDiff")}</option></select>
      <select data-f="who"><option value="all">${t("MTA20.StMods.Scene.WhoAll")}</option><option value="pcs">${t("MTA20.StMods.Scene.WhoPcs")}</option></select>
      <button type="button" data-add><i class="fa-solid fa-plus"></i> ${t("MTA20.Common.Add")}</button></div>`;
  // These edit the scene straight away; they never submit the configuration form.
  box.addEventListener("change", ev => ev.stopPropagation());
  box.querySelectorAll("a[data-mod]").forEach(a => a.addEventListener("click", async ev => { ev.preventDefault(); await scene.setFlag("mta20", KEY, sceneMods(scene).filter(m => m.id !== a.dataset.mod)); sceneConfigBox(app, root); }));
  box.querySelector("[data-add]").addEventListener("click", async ev => {
    ev.preventDefault();
    const g = k => box.querySelector(`[data-f=${k}]`).value;
    const value = Number(g("value")) || 0;
    if (!g("label").trim() || !value) return ui.notifications.warn(t("MTA20.StMods.Warn.NoNameAmount"));
    await scene.setFlag("mta20", KEY, [...sceneMods(scene), { id: foundry.utils.randomID(8), label: g("label").trim().slice(0, 80), kind: g("kind"), value, duration: "scene", sceneId: scene.id, who: g("who") }]);
    sceneConfigBox(app, root);
  });
  const tab = root.querySelector(".tab[data-tab=environment]") ?? root.querySelector(".tab[data-tab=basics]") ?? root.querySelector("form");
  tab?.append(box);
}

export function registerStorytellerMods() {
  Hooks.on("renderSceneConfig", (app, html) => { if (game.user.isGM) sceneConfigBox(app, html?.nodeType === 1 ? html : html[0]); });
  Hooks.on("getSceneControlButtons", controls => {
    const tokens = controls.tokens ?? (Array.isArray(controls) ? controls.find(c => c.name === "token" || c.name === "tokens") : null);
    if (!tokens?.tools || !game.user.isGM) return;
    const tool = { name: "mtaRollMods", order: 95, title: t("MTA20.StMods.Tool.Mods"), icon: "fa-solid fa-scale-unbalanced", button: true, onChange: () => openStorytellerMods() };
    if (Array.isArray(tokens.tools)) tokens.tools.push(tool); else tokens.tools.mtaRollMods = tool;
    const hz = { name: "mtaHazard", order: 96, title: t("MTA20.StMods.Tool.Hazard"), icon: "fa-solid fa-fire", button: true,
      onChange: () => import("./combat-extras.mjs").then(m => m.openHazard()) };
    if (Array.isArray(tokens.tools)) tokens.tools.push(hz); else tokens.tools.mtaHazard = hz;
    const gd = { name: "mtaGroupDamage", order: 97, title: t("MTA20.StMods.Tool.GroupDamage"), icon: "fa-solid fa-burst", button: true,
      onChange: () => import("./combat-extras.mjs").then(m => m.openGroupDamage()) };
    if (Array.isArray(tokens.tools)) tokens.tools.push(gd); else tokens.tools.mtaGroupDamage = gd;
    const ch = { name: "mtaChase", order: 98, title: t("MTA20.StMods.Tool.Chase"), icon: "fa-solid fa-person-running", button: true,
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
