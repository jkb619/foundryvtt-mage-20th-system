/**
 * The adventure's improvised Effects: one journal entry ("Improvised Effects") that everyone can read, listing every
 * improvised Effect cast by a player character (never the Storyteller's NPCs: their magick is the Storyteller's to
 * reveal), with its Spheres, style, summary, successes and how often it was cast. Each line
 * has a "Cast again" link for the caster's owners, so nothing needs another trip to the AI.
 *
 * Each mage keeps its own list (flags.mta20.improvised, see dice/cast.mjs); the Storyteller's client copies every change
 * into the journal's own record (flags.mta20.improvLog), which keeps entries even after a player removes them from the
 * character, so the adventure's history stays whole. The Storyteller may delete lines from the journal by hand.
 */
import { MTA } from "../config.mjs";
import { onEveryDocument } from "../detached.mjs";
import { t } from "../i18n.mjs";

const FLAG = "improvLog";
/** The journal's (and its page's) name when it is made; it is found by its flag, not its name. */
const NAME = () => t("MTA20.Improv.JournalName");
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
let chain = Promise.resolve();

/** The adventure's Improvised Effects journal, if it exists. */
export function improvJournal() { return game.journal.find(j => j.getFlag("mta20", FLAG)); }

export function registerImprovLog() {
  Hooks.on("updateActor", (actor, changes) => {
    if (!foundry.utils.hasProperty(changes, "flags.mta20.improvised") || game.user !== game.users.activeGM) return;
    chain = chain.then(() => syncActors([actor])).catch(err => console.error("mta20 | improvised log", err));
  });
  // Bring in what mages already remembered before the journal existed.
  Hooks.once("ready", () => {
    if (game.user !== game.users.activeGM) return;
    const casters = game.actors.filter(a => (a.getFlag("mta20", "improvised") ?? []).length);
    if (casters.length || improvJournal()) chain = chain.then(() => syncActors(casters, { quiet: true })).catch(err => console.error("mta20 | improvised log", err));
  });
  // "Cast again" links in the journal.
  onEveryDocument("click", async ev => {
    const a = ev.target.closest?.("a.mta-improv-cast");
    if (!a) return;
    ev.preventDefault();
    const actor = await fromUuid(a.dataset.actor);
    if (!actor) return ui.notifications.warn(t("MTA20.Improv.Warn.Gone"));
    if (!actor.isOwner) return ui.notifications.warn(t("MTA20.Improv.Warn.OnlyOwner", { name: actor.name }));
    const e = (actor.getFlag("mta20", "improvised") ?? []).find(x => x.id === a.dataset.imp);
    if (e) return game.mta20.rolls.castImprovised(actor, e.id, { queue: ev.shiftKey });
    // Removed from the character's own list: cast it from the journal's record.
    const rec = Object.values(improvJournal()?.getFlag("mta20", FLAG) ?? {}).find(r => r.actorUuid === actor.uuid && r.id === a.dataset.imp);
    if (!rec) return ui.notifications.warn(t("MTA20.Improv.Warn.NotRecorded"));
    return game.mta20.rolls.castMagick(actor, { queue: ev.shiftKey, effect: rec.effect || rec.title,
      preset: { spheres: rec.spheres, style: rec.style, title: rec.title !== rec.effect ? rec.title : "", summary: rec.summary, successes: rec.successes } });
  });
}

/** Open the journal (the Storyteller makes it if it is missing). */
export async function openImprovLog() {
  let j = improvJournal();
  if (!j && game.user.isGM) {
    await syncActors(game.actors.filter(a => (a.getFlag("mta20", "improvised") ?? []).length), { quiet: true, force: true });
    j = improvJournal();
  }
  if (!j) return ui.notifications.info(t("MTA20.Improv.Info.NoneYet"));
  return j.sheet.render(true);
}

/** One line per caster, name and Spheres, so an Effect removed from a sheet and cast again is not listed twice. */
function logKey(actor, e) {
  const name = (e.title ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 60);
  return `${actor.id}-${name}-${MTA.spheres.map(k => e.spheres?.[k] ?? 0).join("")}`;
}

/** Whose Effects the players' journal lists: player characters only. */
const listed = actor => !!actor?.hasPlayerOwner;

async function syncActors(actors, { quiet = false, force = false } = {}) {
  let j = improvJournal();
  const log = foundry.utils.deepClone(j?.getFlag("mta20", FLAG) ?? {});
  let changed = false, purged = false;
  actors = actors.filter(listed);
  // NPCs' Effects recorded by older versions come out (the players could read them).
  for (const [k, r] of Object.entries(log)) { const a = r.actorUuid ? fromUuidSync(r.actorUuid) : null; if (a && !listed(a)) { delete log[k]; changed = purged = true; } }
  for (const actor of actors) for (const e of actor.getFlag("mta20", "improvised") ?? []) {
    const key = logKey(actor, e);
    const sphereText = MTA.spheres.filter(k => e.spheres?.[k]).map(k => `${actor.sphereLabel(k)} ${e.spheres[k]}`).join(", ");
    const rec = { ...e, sphereText, actorUuid: actor.uuid, actorName: actor.name };
    // Uses add up across the times it was removed and cast again.
    const old = log[key];
    rec.prior = !old ? 0 : old.id !== rec.id ? (old.uses ?? 0) : (old.prior ?? 0);
    rec.uses = (e.uses ?? 1) + rec.prior;
    if (!(foundry.utils.equals ?? foundry.utils.objectsEqual)(log[key] ?? {}, rec)) { log[key] = rec; changed = true; }
  }
  if (!changed && !force) return;
  const content = render(log);
  if (!j && !Object.keys(log).length) return;
  if (!j) {
    j = await JournalEntry.create({
      name: NAME(), ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER },
      flags: { mta20: { [FLAG]: log } },
      pages: [{ name: NAME(), type: "text", text: { content } }]
    });
    if (!quiet) ui.notifications.info(t("MTA20.Improv.Info.Listed", { name: j.name }));
    return;
  }
  // Entries are only ever added or updated, so a merge keeps the record whole (after a purge, it's written anew).
  if (purged) await j.unsetFlag("mta20", FLAG);
  await j.update({ [`flags.mta20.${FLAG}`]: log });
  const page = j.pages.contents.find(p => p.type === "text") ?? null;
  if (page) await page.update({ "text.content": content });
  else await j.createEmbeddedDocuments("JournalEntryPage", [{ name: NAME(), type: "text", text: { content } }]);
}

function render(log) {
  const byCaster = new Map();
  for (const [key, r] of Object.entries(log)) {
    if (!byCaster.has(r.actorUuid)) byCaster.set(r.actorUuid, { name: r.actorName, list: [] });
    byCaster.get(r.actorUuid).list.push({ key, ...r });
  }
  const casters = [...byCaster.values()].sort((a, b) => a.name.localeCompare(b.name));
  const total = Object.keys(log).length;
  const head = `<p><em>${t("MTA20.Improv.Head")}</em></p><p>${t(total === 1 ? "MTA20.Improv.CountOne" : "MTA20.Improv.CountOther", { n: total })}</p>`;
  const sections = casters.map(c => {
    c.list.sort((a, b) => (b.last ?? 0) - (a.last ?? 0));
    const rows = c.list.map(r => {
      const spheres = r.sphereText || "—";
      const style = MTA.castingStyles[r.style]?.label ?? r.style ?? "";
      const when = r.last ? new Date(r.last).toLocaleDateString() : "";
      const desc = r.effect && r.effect !== r.title ? `<br><small>${esc(r.effect)}</small>` : "";
      return `<tr><td><a class="mta-improv-cast" data-actor="${esc(r.actorUuid)}" data-imp="${esc(r.id)}" data-tooltip="${esc(t("MTA20.Improv.CastAgain"))}"><i class="fa-solid fa-rotate-right"></i> <b>${esc(r.title)}</b></a>${desc}`
        + `${r.summary ? `<br>${esc(r.summary)}` : ""}${r.successes ? `<br><small><b>${t("MTA20.Improv.Successes")}</b> ${esc(r.successes)}</small>` : ""}</td>`
        + `<td>${esc(spheres)}</td><td>${esc(style)}</td><td>${r.uses ?? 1}×${when ? `<br><small>${esc(when)}</small>` : ""}</td></tr>`;
    }).join("");
    return `<h2>${esc(c.name)}</h2><table class="mta-improv-table"><thead><tr><th>${t("MTA20.Improv.Col.Effect")}</th><th>${t("MTA20.Improv.Col.Spheres")}</th><th>${t("MTA20.Improv.Col.Style")}</th><th>${t("MTA20.Improv.Col.Cast")}</th></tr></thead><tbody>${rows}</tbody></table>`;
  }).join("");
  return head + sections;
}
