/**
 * Remove imported (Storyteller only, no AI): take out of the world everything that came from one module's (or system's)
 * compendiums, for starting an adventure fresh without duplicates. rules/imported.mjs says what came from where: the
 * compendium source a dragged or imported document records, and the ids an Adventure import keeps (matched with the
 * type and name too).
 *  - A source, optionally one pack; Scan lists what came from it, grouped by type, every one ticked, with "changed in
 *    play" on those edited since (the source's own story bible too). Journals the AI Game Master wrote in play inside
 *    the adventure's folders (a drafted bible, recaps, outcomes) didn't come from the source: listed, unticked.
 *    Tokens of those actors on other scenes are offered, unticked, as a count.
 *  - Delete warns first, then asks once more with the total. Folders left empty go too. An adventure in progress that
 *    is removed (or whose folder stays) is no longer in progress.
 *  - Never touches what didn't come from the source, nor the compendium itself.
 * Works detached: everything is a data-action.
 */
import * as R from "../rules/imported.mjs";
import { t } from "../i18n.mjs";

const { ApplicationV2 } = foundry.applications.api;
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const COLL = () => ({ Actor: game.actors, Item: game.items, JournalEntry: game.journal, Scene: game.scenes, RollTable: game.tables, Macro: game.macros, Playlist: game.playlists, Cards: game.cards });
const AI_MEMORY = ["storyBible", "recap", "adventureOutcome", "improvLog", "chronicle"];
const aiMemory = j => j.documentName === "JournalEntry" && AI_MEMORY.some(k => j.getFlag?.("mta20", k));
const rec = d => ({ id: d.id, name: d.name, type: d.documentName, source: d._stats?.compendiumSource ?? d.flags?.core?.sourceId ?? "", created: d._stats?.createdTime ?? 0, modified: d._stats?.modifiedTime ?? 0 });

/** The modules and systems with compendiums: [{ id, label, packs: [{ id, label }] }]. */
export function sources() {
  const by = new Map();
  for (const p of game.packs) {
    const type = p.metadata.packageType; if (type === "world") continue;
    const id = p.metadata.packageName;
    if (!by.has(id)) by.set(id, { id, label: (type === "system" ? game.system : game.modules.get(id))?.title ?? id, packs: [] });
    by.get(id).packs.push({ id: p.collection, label: p.metadata.label });
  }
  return [...by.values()].sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * What came from a source: { entries: [{ uuid, type, name, how, changed, ticked, note }], folders: [ids], tokens: [{ scene, ids }], advFolders: [ids] }.
 * pack: one pack's collection id, or "" for the whole source.
 */
export async function scan(sourceId, pack = "") {
  const prefix = R.sourcePrefix(pack || sourceId);
  let keys = new Set();
  for (const p of game.packs.filter(x => x.metadata.packageName === sourceId && x.documentName === "Adventure" && (!pack || x.collection === pack))) {
    for (const adv of await p.getDocuments()) for (const k of R.adventureKeys(adv.toObject())) keys.add(k);
  }
  const entries = [];
  for (const [type, coll] of Object.entries(COLL())) for (const d of coll ?? []) {
    const how = R.fromSource(rec(d), prefix, keys);
    if (!how) continue;
    // Anything that came from the source goes by default, its own story bible included (changed in play is marked).
    entries.push({ uuid: d.uuid, id: d.id, type, name: d.name, how, changed: R.changedInPlay(rec(d)), ticked: true, note: "" });
  }
  const matchedFolders = game.folders.filter(f => R.fromSource(rec(f), prefix, keys)).map(f => f.id);
  // Journals the AI Game Master wrote inside the adventure's folders: listed, unticked.
  const inside = new Set(matchedFolders.flatMap(id => [id, ...(game.folders.get(id)?.getSubfolders(true) ?? []).map(f => f.id)]));
  for (const j of game.journal) if (aiMemory(j) && inside.has(j.folder?.id) && !entries.some(e => e.id === j.id)) entries.push({ uuid: j.uuid, id: j.id, type: "JournalEntry", name: j.name, how: "folder", changed: true, ticked: false, note: "memory" });
  // Tokens of those actors on scenes that stay.
  const actorIds = new Set(entries.filter(e => e.type === "Actor").map(e => e.id)), sceneIds = new Set(entries.filter(e => e.type === "Scene").map(e => e.id));
  const tokens = game.scenes.filter(s => !sceneIds.has(s.id)).map(s => ({ scene: s.id, ids: s.tokens.filter(tk => actorIds.has(tk.actorId)).map(tk => tk.id) })).filter(x => x.ids.length);
  const advFolders = matchedFolders.filter(id => game.folders.get(id)?.getFlag("mta20", "adventure"));
  return { entries, folders: matchedFolders, tokens, advFolders };
}

/** Delete what's ticked (and, if asked, the tokens), then the folders left empty; an adventure taken out is no longer in progress. */
export async function removeFound(found, { tokens = false } = {}) {
  const ticked = found.entries.filter(e => e.ticked), done = {};
  const touched = new Set(found.folders);
  for (const [type, coll] of Object.entries(COLL())) {
    const ids = ticked.filter(e => e.type === type).map(e => e.id).filter(id => coll?.get(id));
    for (const id of ids) { const f = coll.get(id)?.folder; for (let x = f; x; x = x.folder) touched.add(x.id); }
    if (ids.length) await coll.documentClass.deleteDocuments(ids);
    done[type] = ids.length;
  }
  if (tokens) for (const tk of found.tokens) { const s = game.scenes.get(tk.scene); const ids = tk.ids.filter(id => s?.tokens.get(id)); if (ids.length) await s.deleteEmbeddedDocuments("Token", ids); done.Token = (done.Token ?? 0) + ids.length; }
  // Folders: only those the source made or that held what was removed, and only once empty (deepest first).
  let gone = 0, again = true;
  while (again) {
    again = false;
    const empty = [...touched].map(id => game.folders.get(id)).filter(f => f && !f.contents?.length && !f.getSubfolders().length);
    if (empty.length) { await Folder.implementation.deleteDocuments(empty.map(f => f.id)); empty.forEach(f => touched.delete(f.id)); gone += empty.length; again = true; }
  }
  done.Folder = gone;
  for (const id of found.advFolders) { const f = game.folders.get(id); if (f?.getFlag("mta20", "adventure")) await f.unsetFlag("mta20", "adventure"); }
  return done;
}

export class RemoveImportedApp extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "mta20-remove-imported", classes: ["mta20", "mta-remove-imported"],
    window: { title: "MTA20.RemoveImported.Title", icon: "fa-solid fa-broom", resizable: true },
    position: { width: 640, height: Math.max(420, Math.min(760, (globalThis.innerHeight ?? 800) - 120)) },
    actions: { scan: RemoveImportedApp.#onScan, remove: RemoveImportedApp.#onRemove, all: RemoveImportedApp.#onAll }
  };
  static get instance() { return foundry.applications.instances.get("mta20-remove-imported"); }
  source = ""; pack = ""; found = null; tokens = false; busy = false; result = "";

  async _renderHTML() {
    if (!game.user.isGM) return `<p class="mta-warn">${esc(t("MTA20.RemoveImported.GmOnly"))}</p>`;
    const list = sources();
    if (!this.source) this.source = list.find(s => s.id !== game.system.id)?.id ?? list[0]?.id ?? "";
    const src = list.find(s => s.id === this.source);
    const f = this.found, groups = f ? R.TYPES.filter(ty => ty !== "Folder").map(ty => [ty, f.entries.filter(e => e.type === ty)]).filter(([, l]) => l.length) : [];
    const n = f ? f.entries.filter(e => e.ticked).length : 0, nt = f ? f.tokens.reduce((a, x) => a + x.ids.length, 0) : 0;
    const typeLabel = ty => { const k = foundry.utils.getDocumentClass(ty)?.metadata?.labelPlural; const l = k ? game.i18n.localize(k) : ty; return l && !l.startsWith("DOCUMENT.") ? l : ty; };
    const row = e => `<label class="mta-ri-row"><input type="checkbox" data-ri-pick="${esc(e.uuid)}" ${e.ticked ? "checked" : ""}>
      <span class="mta-ri-name">${esc(e.name)}${e.changed ? ` <em class="mta-warn">${esc(t("MTA20.RemoveImported.Changed"))}</em>` : ""}${e.note ? ` <em class="mta-hint">${esc(t(`MTA20.RemoveImported.Note.${e.note}`))}</em>` : ""}</span></label>`;
    return `<div class="mta-ri-body">
      <div class="mta-ri-head">
        <p class="mta-hint">${esc(t("MTA20.RemoveImported.Intro"))}</p>
        <div class="mta-form-row"><label class="grow">${esc(t("MTA20.RemoveImported.Source"))} <select data-ri-source>${list.map(s => `<option value="${esc(s.id)}" ${s.id === this.source ? "selected" : ""}>${esc(s.label)}</option>`).join("")}</select></label>
          <label class="grow">${esc(t("MTA20.RemoveImported.Pack"))} <select data-ri-pack><option value="">${esc(t("MTA20.RemoveImported.AllPacks"))}</option>${(src?.packs ?? []).map(p => `<option value="${esc(p.id)}" ${p.id === this.pack ? "selected" : ""}>${esc(p.label)}</option>`).join("")}</select></label>
          <button type="button" class="mta-btn" data-action="scan" ${this.busy ? "disabled" : ""}><i class="fa-solid fa-magnifying-glass"></i> ${esc(t("MTA20.RemoveImported.Scan"))}</button></div>
        ${this.result ? `<p class="mta-good">${esc(this.result)}</p>` : ""}
        ${f && !f.entries.length ? `<p class="mta-hint">${esc(t("MTA20.RemoveImported.Nothing", { name: src?.label ?? this.source }))}</p>` : ""}
      </div>
      <div class="mta-ri-list" data-ri-list>${f ? groups.map(([ty, l]) => `<details class="mta-ri-group" open><summary><b>${esc(typeLabel(ty))}</b> (${l.filter(e => e.ticked).length}/${l.length})
          <a data-action="all" data-type="${ty}">${esc(t("MTA20.RemoveImported.All"))}</a></summary><div class="mta-ri-rows">${l.map(row).join("")}</div></details>`).join("") : ""}</div>
      ${f?.entries.length ? `<div class="mta-ri-foot">
        ${nt ? `<label class="mta-check"><input type="checkbox" data-ri-tokens ${this.tokens ? "checked" : ""}> <span>${esc(t("MTA20.RemoveImported.Tokens", { n: nt }))}</span></label>` : ""}
        <p class="mta-warn"><i class="fa-solid fa-triangle-exclamation"></i> ${esc(t("MTA20.RemoveImported.Warning"))}</p>
        <button type="button" class="mta-btn mta-danger" data-action="remove" ${n && !this.busy ? "" : "disabled"}><i class="fa-solid fa-trash"></i> ${esc(t("MTA20.RemoveImported.Delete", { n }))}</button>
      </div>` : ""}
    </div>`;
  }
  _replaceHTML(result, content) { const top = content.querySelector("[data-ri-list]")?.scrollTop ?? 0; content.innerHTML = result; const l = content.querySelector("[data-ri-list]"); if (l) l.scrollTop = top; }
  _onRender() {
    const el = this.element;
    el.querySelector("[data-ri-source]")?.addEventListener("change", ev => { this.source = ev.target.value; this.pack = ""; this.found = null; this.result = ""; this.render(); });
    el.querySelector("[data-ri-pack]")?.addEventListener("change", ev => { this.pack = ev.target.value; this.found = null; this.result = ""; this.render(); });
    el.querySelector("[data-ri-tokens]")?.addEventListener("change", ev => { this.tokens = ev.target.checked; });
    for (const box of el.querySelectorAll("[data-ri-pick]")) box.addEventListener("change", () => { const e = this.found?.entries.find(x => x.uuid === box.dataset.riPick); if (e) e.ticked = box.checked; this.render(); });
  }

  static async #onScan() {
    this.busy = true; this.result = ""; await this.render();
    try { this.found = await scan(this.source, this.pack); }
    catch (err) { console.error("mta20 | remove imported", err); ui.notifications.error(err.message); }
    this.busy = false; this.render();
  }
  static #onAll(event, el) {
    const l = this.found?.entries.filter(e => e.type === el.dataset.type) ?? [];
    const on = !l.every(e => e.ticked); for (const e of l) if (e.note !== "memory" || on === false) e.ticked = on;
    this.render();
  }
  static async #onRemove() {
    const f = this.found; if (!f) return;
    const n = f.entries.filter(e => e.ticked).length + (this.tokens ? f.tokens.reduce((a, x) => a + x.ids.length, 0) : 0);
    const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: t("MTA20.RemoveImported.ConfirmTitle") }, rejectClose: false,
      content: `<p>${esc(t("MTA20.RemoveImported.Confirm", { n }))}</p><p class="mta-warn">${esc(t("MTA20.RemoveImported.Warning"))}</p>` });
    if (!ok) return;
    this.busy = true; await this.render();
    try {
      const done = await removeFound(f, { tokens: this.tokens });
      this.result = t("MTA20.RemoveImported.Done", { list: Object.entries(done).filter(([, v]) => v).map(([k, v]) => `${v} ${k}`).join(", ") || "0" });
      this.found = null;
    } catch (err) { console.error("mta20 | remove imported", err); ui.notifications.error(err.message); }
    this.busy = false; this.render();
  }
}

/** Open Remove imported (Storyteller), optionally on a source, scanning it at once. */
export async function openRemoveImported(sourceId = "") {
  if (!game.user.isGM) return ui.notifications.warn(t("MTA20.RemoveImported.GmOnly"));
  const app = RemoveImportedApp.instance ?? new RemoveImportedApp();
  if (sourceId) { app.source = sourceId; app.pack = ""; app.found = await scan(sourceId); }
  return app.render({ force: true });
}
