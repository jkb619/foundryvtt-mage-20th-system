/**
 * Adventures' pregenerated characters: found in the world and in the modules' Actor compendiums (rules/pregens.mjs says
 * which), confirmed by the Storyteller in a list with tick boxes (plus "Show all characters" to add one the guess missed),
 * imported into the world when needed, and given to a player (ownership and their assigned character). Nothing is
 * imported or assigned without that confirmation. Used by first steps ("Player characters: make them, or use an
 * adventure's pregens") and by the AI Storyteller window's "Play the pregens".
 */
import { findPregens, pregenRecord } from "../rules/pregens.mjs";
import { t } from "../i18n.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const PCS = ["mage", "mortal", "sorcerer"];
const names = f => { const out = []; for (let x = f; x; x = x.folder) out.push(x.name); return out; };

/** Groups of world actors by their top folder (each group is judged on its own, as an adventure's set). */
function worldGroups() {
  const groups = new Map();
  for (const a of game.actors) { let top = a.folder; while (top?.folder) top = top.folder; const k = top?.id ?? ""; (groups.get(k) ?? groups.set(k, []).get(k)).push(a); }
  return [...groups.values()];
}

/** The pregens found: [{ uuid, id, name, img, source, inWorld (a world actor, or the world copy of a compendium one) }]. */
export async function adventurePregens() {
  const out = [], seen = new Set();
  const add = (e) => { const k = e.name.toLowerCase(); if (seen.has(k)) return; seen.add(k); out.push(e); };
  // The world: each top folder's actors (flag, folder name, then the guess within that group).
  for (const g of worldGroups()) {
    const found = new Set(findPregens(g.map(a => pregenRecord(a, names(a.folder)))).ids);
    for (const a of g) if (found.has(a.id)) add({ uuid: a.uuid, id: a.id, name: a.name, img: a.img, source: t("MTA20.Pregens.World"), inWorld: a });
  }
  // The modules' Actor compendiums.
  for (const pack of game.packs.filter(p => p.documentName === "Actor" && p.metadata.packageType === "module")) {
    let idx; try { idx = await pack.getIndex({ fields: ["type", "img", "folder", "flags.mta20.pregen", "prototypeToken.actorLink", "prototypeToken.disposition"] }); } catch { continue; }
    const folderNames = id => { const out = []; for (let f = pack.folders.get(id); f; f = f.folder ? pack.folders.get(f.folder?.id ?? f.folder) : null) out.push(f.name); return out; };
    const recs = [...idx].map(e => pregenRecord(e, folderNames(e.folder?.id ?? e.folder)));
    for (const id of findPregens(recs).ids) {
      const e = idx.get(id), world = game.actors.get(id) ?? game.actors.find(a => a.name === e.name && a.type === e.type);
      add({ uuid: e.uuid ?? `Compendium.${pack.collection}.Actor.${id}`, id, name: e.name, img: e.img, source: pack.metadata.label, inWorld: world ?? null });
    }
  }
  return out;
}

/** Every character that could be played (for "Show all characters"): world and module compendium mages, mortals, sorcerers. */
async function allCharacters() {
  const out = game.actors.filter(a => PCS.includes(a.type)).map(a => ({ uuid: a.uuid, id: a.id, name: a.name, img: a.img, source: t("MTA20.Pregens.World"), inWorld: a }));
  for (const pack of game.packs.filter(p => p.documentName === "Actor" && p.metadata.packageType === "module")) {
    let idx; try { idx = await pack.getIndex({ fields: ["type", "img"] }); } catch { continue; }
    for (const e of idx) if (PCS.includes(e.type) && !out.some(o => o.name === e.name)) out.push({ uuid: e.uuid ?? `Compendium.${pack.collection}.Actor.${e._id}`, id: e._id, name: e.name, img: e.img, source: pack.metadata.label, inWorld: null });
  }
  return out;
}

/**
 * The Storyteller confirms which characters are pregens: the found ones ticked, "Show all characters" to add others.
 * Returns the chosen entries, or null when cancelled.
 */
export async function confirmPregens({ found = null, title = "MTA20.Pregens.ConfirmTitle" } = {}) {
  if (!game.user.isGM) return null;
  found ??= await adventurePregens();
  const all = await allCharacters();
  const row = (e, on) => `<label class="mta-check mta-pregen-row"><input type="checkbox" name="pick" value="${esc(e.uuid)}" ${on ? "checked" : ""}> <img src="${esc(e.img || "icons/svg/mystery-man.svg")}" width="24" height="24" alt=""> <span>${esc(e.name)} <em class="mta-hint">${esc(e.source)}</em></span></label>`;
  const others = all.filter(e => !found.some(f => f.name === e.name));
  const content = `<p>${esc(t(found.length ? "MTA20.Pregens.ConfirmIntro" : "MTA20.Pregens.NoneFound"))}</p>
    <div class="mta-pregen-list">${found.map(e => row(e, true)).join("")}</div>
    ${others.length ? `<details class="mta-pregen-all"><summary>${esc(t("MTA20.Pregens.ShowAll"))}</summary><div class="mta-pregen-list">${others.map(e => row(e, false)).join("")}</div></details>` : ""}`;
  // Opening "Show all characters" makes the dialog taller: centre it again so its button stays on screen.
  const recentre = d => requestAnimationFrame(() => { const h = d.element?.offsetHeight ?? 0; d.setPosition({ top: Math.max(10, Math.round((window.innerHeight - h) / 2)) }); });
  const res = await foundry.applications.api.DialogV2.prompt({ window: { title }, classes: ["mta20", "mta-dialog", "mta-pregens-dialog"], position: { width: 460 }, content, rejectClose: false,
    render: (ev, d) => { d.element.querySelector(".mta-pregen-all")?.addEventListener("toggle", () => recentre(d)); recentre(d); },
    ok: { label: "MTA20.Pregens.Use", icon: "fa-solid fa-check", callback: (ev, btn) => [...btn.form.querySelectorAll("input[name=pick]:checked")].map(i => i.value) } });
  if (!res) return null;
  return [...found, ...others].filter(e => res.includes(e.uuid));
}

/** The world actors for chosen entries (compendium ones imported, keeping their ids so links to them work). */
export async function importPregens(list = []) {
  const out = [];
  for (const e of list) {
    if (e.inWorld) { out.push(e.inWorld); continue; }
    const doc = await fromUuid(e.uuid);
    if (!doc) continue;
    const pack = game.packs.get(doc.pack);
    const actor = game.actors.get(doc.id) ?? await game.actors.importFromCompendium(pack, doc.id, {}, { keepId: true });
    if (actor) { if (!actor.getFlag("mta20", "pregen")) await actor.setFlag("mta20", "pregen", true); out.push(actor); }
  }
  return out;
}

/** Give a player a character: they own it, and it becomes their assigned character. */
export async function assignPregen(actor, user) {
  if (!actor || !user) return;
  await actor.update({ [`ownership.${user.id}`]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER });
  await user.update({ character: actor.id });
  await fillIdentity(actor, user);
}

const inFlight = new Map();
/**
 * A character given to a player gets its Player (the player's name) and Chronicle (the adventure running) filled in.
 * Only blank fields, plus a Player still naming someone who had it before, or a Chronicle this filled for an earlier
 * adventure. With no adventure running, Chronicle is left alone. Runs on the active Game master, once per actor at a time.
 */
export function fillIdentity(actor, user) {
  if (!actor?.system?.identity || !user || user.isGM || !game.users.activeGM?.isSelf) return Promise.resolve(null);
  const key = `${actor.id}.${user.id}`;
  if (inFlight.has(key)) return inFlight.get(key);
  const job = (async () => {
    const id = actor.system.identity, was = actor.getFlag("mta20", "identityFilled") ?? {};
    const others = new Set(game.users.filter(u => u.id !== user.id).map(u => u.name));
    const upd = {}, filled = { ...was };
    const player = (id.player ?? "").trim();
    if (player !== user.name && (!player || others.has(player) || player === was.player)) { upd["system.identity.player"] = user.name; filled.player = user.name; }
    const { currentAdventure } = await import("./cogm-tools/story.mjs");
    const name = currentAdventure()?.name?.trim();
    const chron = (id.chronicle ?? "").trim();
    if (name && chron !== name && (!chron || chron === was.chronicle)) { upd["system.identity.chronicle"] = name; filled.chronicle = name; }
    if (!Object.keys(upd).length) return null;
    upd["flags.mta20.identityFilled"] = filled;
    await actor.update(upd);
    return upd;
  })().catch(err => { console.warn("mta20 | fill identity", err); return null; }).finally(() => inFlight.delete(key));
  inFlight.set(key, job);
  return job;
}

/** Any way a player gets a character (the chat card, the Storyteller's dialog, the Builder, User Configuration): fill it in. */
export function registerIdentityFill() {
  Hooks.on("updateUser", (user, changes) => {
    if (!("character" in changes) || !user.character || !game.users.activeGM?.isSelf) return;
    fillIdentity(user.character, user);
  });
}

/** First steps' "Use pregens": confirm, import, and say what's next. */
export async function usePregens() {
  const chosen = await confirmPregens();
  if (!chosen?.length) return null;
  const actors = await importPregens(chosen);
  ui.notifications.info(t("MTA20.Pregens.Imported", { n: actors.length, list: actors.map(a => a.name).join(", ") }));
  return actors;
}

/** Does the world have player characters from an adventure's pregens? (Flagged, or in a folder named for them; not the guess.) */
export function worldHasPregens() {
  if (game.actors.some(a => a.getFlag("mta20", "pregen") === true)) return true;
  return worldGroups().some(g => ["flag", "folder"].includes(findPregens(g.map(a => pregenRecord(a, names(a.folder)))).by));
}
