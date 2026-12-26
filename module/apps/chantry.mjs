/**
 * Chantry construction: a Chantry a group of characters builds together with their experience (M20 pp. 301-302,
 * 308-309; the maths is in rules/chantry.mjs).
 *
 * A Chantry is a world Item of type "chantry" (Items sidebar), never one on a character: several characters share
 * it, and a character can't hold another's Background. Its sheet shows the place (picture, form, where it is, its
 * size), the members and what each has given, the pool, the Backgrounds bought for it, and the log.
 *  - A member's player gives experience: it leaves the character at once and waits as "pending" until the
 *    Storyteller approves it. Refusing (or later undoing) it gives the experience back. A player may withdraw their
 *    own pending offer.
 *  - Members spend the pool on the structure (the place grows: Squat, Sanctuary, Chantry, Stronghold, Power Center)
 *    or on the Backgrounds tied to it, a point per dot. The story-only ones are the Storyteller's.
 *  - The Storyteller approves, refuses, undoes any entry, grants points (a story reward, or members' own Chantry dots),
 *    adds and removes members (a member who leaves takes their points: lost, p. 309).
 *  - With an AI key and a tier that allows AI: Create / describe / draw writes the place and paints it.
 * Players don't own the Chantry (they observe it): their changes go to the Storyteller's browser as a query, which
 * checks them (the sender must own the character) and writes them. So a Storyteller must be connected.
 * Works detached: everything is a data-action in the sheet or a dialog.
 */
import * as CH from "../rules/chantry.mjs";
import { adjustXp, xpLeft } from "../rules/experience.mjs";
import { t } from "../i18n.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ItemSheetV2 } = foundry.applications.sheets;
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const OBSERVER = () => CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER;
export const MEMBER_TYPES = ["mage", "mortal", "sorcerer"];
/** Pictures of the place go in the world's own folder (with the world when it moves). */
const imageDir = () => `worlds/${game.world.id}/mta20-chantries`;

/** The world's rate: experience per pooled point (3 by default). */
export function xpRate() {
  try { return Number(game.settings.get("mta20", "chantryXpRate")) || CH.DEFAULT_RATE; } catch { return CH.DEFAULT_RATE; }
}
const tierLabel = key => t(`MTA20.Chantry.Tier.${key}`);
const refusalText = r => r ? t(`MTA20.Chantry.Refuse.${r.key}`, r.data ?? {}) : "";
const logOf = item => (item.system.log ?? []).map(e => ({ ...e }));
const membersOf = item => (item.system.members ?? []).map(id => game.actors.get(id)).filter(Boolean);
const technocratic = a => !!a?.system?.technocratic;

/* ---------------- the Storyteller's browser: every change goes through here ---------------- */

const queues = new Map();
/** One change at a time per Chantry (two players giving at once each see the other's entry). */
function queued(item, fn) {
  const next = (queues.get(item.id) ?? Promise.resolve()).then(fn, fn);
  queues.set(item.id, next.catch(() => {}));
  return next;
}

/**
 * Make a change, as `user` (the sender, checked by Foundry's server). Returns { ok: true, message } or { error }.
 * op: give | withdraw | build | raise (members' players and the Storyteller) · approve | refuse | undo | award | lost |
 * addMember | removeMember | leader (the Storyteller only).
 */
export async function applyChange(item, op, data = {}, user = game.user) {
  if (!item || item.type !== "chantry") return { error: t("MTA20.Chantry.Refuse.Unknown") };
  return queued(item, async () => {
    const gm = !!user?.isGM;
    const log = logOf(item);
    const save = (patch, message) => item.update(patch).then(() => ({ ok: true, message }));
    const actor = data.actorId ? game.actors.get(data.actorId) : null;
    const owns = actor && (gm || actor.testUserPermission(user, "OWNER"));
    const member = actor && item.system.members.includes(actor.id);
    const points = Math.trunc(Number(data.points) || 0);
    const by = user?.name ?? "";
    const gmOnly = () => gm ? null : { error: t("MTA20.Chantry.Refuse.StOnly") };
    switch (op) {
      case "give": {
        if (!owns) return { error: t("MTA20.Chantry.Refuse.NotYours") };
        const rate = xpRate();
        const r = CH.refusal(log, "give", { points, xpLeft: xpLeft(actor), rate, member, technocratic: technocratic(actor) });
        if (r) return { error: refusalText(r) };
        const xp = CH.xpFor(points, rate);
        if (!await adjustXp(actor, xp, t("MTA20.Chantry.XpLog.Give", { name: item.name, n: points }))) return { error: refusalText({ key: "NoXp", data: { xp, left: xpLeft(actor) } }) };
        const e = CH.entry("give", { actor: actor.id, actorName: actor.name, user: user.id, points, xp, rate, status: gm && data.approve ? "approved" : "pending", by: gm && data.approve ? by : "" });
        const res = await save({ "system.log": [...log, e] }, t(e.status === "pending" ? "MTA20.Chantry.Done.GivePending" : "MTA20.Chantry.Done.Give", { name: actor.name, n: points, xp, chantry: item.name }));
        if (e.status === "pending" && !user.isSelf) ui.notifications.info(t("MTA20.Chantry.Done.ForStoryteller", { name: actor.name, n: points, chantry: item.name }));
        return res;
      }
      case "withdraw": {
        const e = log.find(x => x.id === data.entryId);
        const a = e && game.actors.get(e.actor);
        if (!e || e.kind !== "give" || e.status !== "pending") return { error: t("MTA20.Chantry.Refuse.AlreadyUndone") };
        if (!gm && !(a && a.testUserPermission(user, "OWNER"))) return { error: t("MTA20.Chantry.Refuse.NotYours") };
        if (a) await adjustXp(a, -CH.refundFor(e), t("MTA20.Chantry.XpLog.Back", { name: item.name, n: e.points }));
        Object.assign(e, { status: "undone", by, note: t("MTA20.Chantry.Note.Withdrawn") });
        return save({ "system.log": log }, t("MTA20.Chantry.Done.Withdrawn", { name: e.actorName, xp: e.xp }));
      }
      case "build":
      case "raise": {
        if (!gm && !(owns && member)) return { error: t("MTA20.Chantry.Refuse.NotMember") };
        const what = op === "raise" ? CH.addable(data.what) : "";
        const r = CH.refusal(log, op, { points, what: data.what, gm });
        if (r) return { error: refusalText(r) };
        const e = CH.entry(op, { actor: actor?.id ?? "", actorName: actor?.name ?? "", user: user.id, points, what, by });
        const msg = op === "build" ? t("MTA20.Chantry.Done.Build", { n: points, chantry: item.name, tier: tierLabel(CH.totals([...log, e]).tier.key) })
          : t("MTA20.Chantry.Done.Raise", { name: what, value: CH.totals([...log, e]).backgrounds[what] ?? 0 });
        return save({ "system.log": [...log, e] }, msg);
      }
      case "approve": {
        if (gmOnly()) return gmOnly();
        const e = log.find(x => x.id === data.entryId);
        if (!e || e.status !== "pending") return { error: t("MTA20.Chantry.Refuse.AlreadyUndone") };
        Object.assign(e, { status: "approved", by });
        return save({ "system.log": log }, t("MTA20.Chantry.Done.Approved", { name: e.actorName, n: e.points }));
      }
      case "refuse":
      case "undo": {
        if (gmOnly()) return gmOnly();
        const e = log.find(x => x.id === data.entryId);
        const r = CH.undoRefusal(log, data.entryId);
        if (r) return { error: refusalText(r) };
        const back = CH.refundFor(e), a = game.actors.get(e.actor);
        if (back && a) await adjustXp(a, -back, t("MTA20.Chantry.XpLog.Back", { name: item.name, n: e.points }));
        Object.assign(e, { status: e.status === "pending" ? "refused" : "undone", by });
        return save({ "system.log": log }, back ? t("MTA20.Chantry.Done.Refunded", { name: e.actorName, xp: back }) : t("MTA20.Chantry.Done.Undone"));
      }
      case "award":
      case "lost": {
        if (gmOnly()) return gmOnly();
        const r = CH.refusal(log, op, { points });
        if (r) return { error: refusalText(r) };
        const e = CH.entry(op, { actor: actor?.id ?? "", actorName: actor?.name ?? "", user: user.id, points, by, note: String(data.note ?? "").slice(0, 200) });
        return save({ "system.log": [...log, e] }, t(op === "award" ? "MTA20.Chantry.Done.Award" : "MTA20.Chantry.Done.Lost", { n: points }));
      }
      case "addMember": {
        if (gmOnly()) return gmOnly();
        if (!actor || !MEMBER_TYPES.includes(actor.type)) return { error: t("MTA20.Chantry.Refuse.NotCharacter") };
        if (member) return { ok: true };
        // The members' players see the Chantry (they observe it; their changes come here).
        const ownership = { ...item.ownership };
        for (const u of game.users) if (!u.isGM && actor.testUserPermission(u, "OWNER") && (ownership[u.id] ?? -1) < OBSERVER()) ownership[u.id] = OBSERVER();
        const patch = { "system.members": [...item.system.members, actor.id], ownership };
        if (!item.system.leader) patch["system.leader"] = actor.id;
        return save(patch, t("MTA20.Chantry.Done.Member", { name: actor.name, chantry: item.name }));
      }
      case "removeMember": {
        if (gmOnly()) return gmOnly();
        const id = data.actorId;
        const T = CH.totals(log), mine = T.byActor[id]?.points ?? 0;
        const patch = { "system.members": item.system.members.filter(m => m !== id) };
        if (item.system.leader === id) patch["system.leader"] = patch["system.members"][0] ?? "";
        // A member who leaves takes their points with them (p. 309): the pool loses them.
        if (data.withdraw && mine > 0) patch["system.log"] = [...log, CH.entry("lost", { actor: id, actorName: game.actors.get(id)?.name ?? T.byActor[id]?.name ?? "", user: user.id, points: mine, by, note: t("MTA20.Chantry.Note.Left") })];
        return save(patch, t("MTA20.Chantry.Done.Left", { name: game.actors.get(id)?.name ?? "", n: data.withdraw ? mine : 0 }));
      }
      case "leader": {
        if (gmOnly()) return gmOnly();
        if (!member) return { error: t("MTA20.Chantry.Refuse.NotMember") };
        return save({ "system.leader": actor.id }, "");
      }
      default: return { error: t("MTA20.Chantry.Refuse.Unknown") };
    }
  });
}

/** A change from this browser: made here by a Storyteller, else sent to the Storyteller's browser. Shows the result. */
export async function request(item, op, data = {}) {
  let r;
  try {
    if (game.user.isGM) r = await applyChange(item, op, data, game.user);
    else {
      const gm = game.users.activeGM;
      if (!gm) throw new Error(t("MTA20.Chantry.Error.NoGM"));
      if (!game.user.hasPermission("QUERY_USER")) throw new Error(t("MTA20.VoiceInput.Error.NoQueryPermission"));
      r = await gm.query("mta20.chantry", { itemId: item.id, op, data }, { timeout: 20000 });
    }
  } catch (err) { r = { error: err.message }; }
  if (r?.error) ui.notifications.warn(r.error);
  else if (r?.message) ui.notifications.info(r.message);
  return r;
}

/* ---------------- the AI: create, describe and draw the place ---------------- */

const CHANTRY_TASK = `# Task: describe a Chantry for a Mage: The Ascension (M20) game
A Chantry is the shared stronghold of a group of mages: their home, workshop, library and defence. The group built it together.
- Its size follows the points put into it: a Secure Squat is a hidden, cramped refuge with a few wards; a Small Sanctuary is a modest, warded home; a Mystic Chantry has paranormal trappings (a scrying pool, a spirit guardian, a door to somewhere else); a Stronghold and a Power Center are extensive and well defended, mundane and magickal alike.
- It may be anything that fits the members' practices: a woodland grove, a shuttered cinema, a basement lab, a lodge, a machine shop, an office floor.
- Show the Backgrounds bought for it in story terms (a Library is shelves and servers of lore; a Node is where power wells up; Allies and Retainers are people who come and go).
- Keep to what you're given; invent what's missing. If a name, form or place is given, keep it.
- Two or three short paragraphs: what it looks and feels like from the street and inside, what it holds, and one detail or tension a Storyteller can use as a hook.
- "picture": one sentence describing a single wide establishing view of the place for a painter (no people's faces, no text or signs to read).
- Original prose only, in your own words: never quote or closely paraphrase a sourcebook. No real-world politics, real public figures or current events. Concrete senses, strong verbs, no purple prose.
Return JSON: { "name": "...", "form": "...", "location": "...", "paragraphs": ["..."], "picture": "..." }`;
const CHANTRY_SCHEMA = { type: "object", additionalProperties: false, required: ["name", "form", "location", "paragraphs", "picture"],
  properties: { name: { type: "string" }, form: { type: "string" }, location: { type: "string" }, paragraphs: { type: "array", items: { type: "string" } }, picture: { type: "string" } } };

const plain = html => String(html ?? "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
/** What the AI is told about the place: its size, Backgrounds, members and what's already written. */
export function chantryFacts(item) {
  const s = item.system, T = CH.totals(s.log);
  const members = membersOf(item).map(a => [a.name, a.system?.identity?.affiliation, a.system?.focus?.practice ?? a.system?.identity?.practice].filter(Boolean).join(", "));
  const bgs = Object.entries(T.backgrounds).map(([k, v]) => `${k} ${v}`).join(", ");
  return [`Name: ${item.name}.`, `Size: ${tierLabel(T.tier.key)} (${T.built} points in its structure).`,
    s.form ? `Form: ${s.form}.` : "", s.location ? `Where: ${s.location}.` : "", bgs ? `Backgrounds tied to it: ${bgs}.` : "",
    members.length ? `Members: ${members.join("; ")}.` : "", plain(s.description) ? `What's written so far (improve on it, keep its facts): ${plain(s.description).slice(0, 1500)}` : ""].filter(Boolean).join("\n");
}

/** Ask what to make, then write the place and/or paint it. */
export async function aiChantry(item) {
  const { aiCan } = await import("../ai/caps.mjs");
  const canText = aiCan("text"), canPaint = aiCan("images") && (await import("../ai/images.mjs")).canUpload();
  if (!game.user.isGM || !(canText || canPaint)) return ui.notifications.warn(t("MTA20.Chantry.Ai.NotReady"));
  const res = await foundry.applications.api.DialogV2.prompt({
    window: { title: t("MTA20.Chantry.Ai.Title", { name: item.name }), icon: "fa-solid fa-wand-magic-sparkles" }, classes: ["mta20", "mta-dialog"], rejectClose: false,
    content: `<p>${t("MTA20.Chantry.Ai.Intro")}</p>
      ${canText ? `<label class="mta-check"><input type="checkbox" name="write" checked> <span>${t("MTA20.Chantry.Ai.Write")}</span></label>` : ""}
      ${canPaint ? `<label class="mta-check"><input type="checkbox" name="paint" checked> <span>${t("MTA20.Chantry.Ai.Paint")}</span></label>` : ""}
      <label class="mta-wide"><span>${t("MTA20.Chantry.Ai.Guidance")}</span><textarea name="guidance" rows="3" placeholder="${esc(t("MTA20.Chantry.Ai.GuidancePlaceholder"))}"></textarea></label>
      <p class="mta-hint">${t("MTA20.Chantry.Ai.Hint")}</p>`,
    ok: { label: "MTA20.Chantry.Ai.Go", icon: "fa-solid fa-wand-magic-sparkles", callback: (ev, btn) => {
      const f = btn.form.elements; return { write: !!f.write?.checked, paint: !!f.paint?.checked, guidance: f.guidance.value.trim() }; } }
  });
  if (!res || !(res.write || res.paint)) return null;
  return makeChantry(item, res);
}

/** Write (text AI) and paint (pictures AI) the place. Returns what changed. */
export async function makeChantry(item, { write = true, paint = true, guidance = "" } = {}) {
  const out = {};
  BUSY.add(item.id); item.sheet?.rendered && item.sheet.render();
  ui.notifications.info(t("MTA20.Chantry.Ai.Working", { name: item.name }));
  try {
    let look = "";
    if (write) {
      const { generateStructured } = await import("../ai/providers.mjs");
      const { withHouseStyle } = await import("../advanced.mjs");
      const r = await generateStructured({ system: withHouseStyle([CHANTRY_TASK], "narration"), name: "chantry_description", schema: CHANTRY_SCHEMA, maxTokens: 1400, light: true, feature: "Chantry",
        context: `Era: ${game.settings.get("mta20", "era") ?? "modern"}.`, prompt: `${chantryFacts(item)}${guidance ? `\nThe Storyteller wants: ${guidance}` : ""}` });
      const d = r.data ?? {};
      const paras = (d.paragraphs ?? []).map(p => String(p).trim()).filter(Boolean);
      if (!paras.length) throw new Error(t("MTA20.Describe.Error.NoDescription"));
      const patch = { "system.description": paras.map(p => `<p>${esc(p)}</p>`).join("") };
      if (!item.system.form && d.form) patch["system.form"] = String(d.form).slice(0, 200);
      if (!item.system.location && d.location) patch["system.location"] = String(d.location).slice(0, 200);
      if (d.name && (!item.name || item.name === t("MTA20.Chantry.NewName") || /^New /.test(item.name))) patch.name = String(d.name).slice(0, 100);
      await item.update(patch);
      Object.assign(out, patch);
      look = String(d.picture ?? "");
    }
    if (paint) {
      const I = await import("../ai/images.mjs");
      const { eraArt } = await import("../era.mjs");
      const s = item.system, T = CH.totals(s.log);
      const prompt = `Painted establishing view for a ${eraArt()}: a mages' stronghold, ${tierLabel(T.tier.key)}. ${look || [s.form, s.location].filter(Boolean).join(", ") || plain(s.description).slice(0, 400)} `
        + `${Object.keys(T.backgrounds).length ? `Hints of: ${Object.keys(T.backgrounds).join(", ")}. ` : ""}Moody, atmospheric, wide view, no text, no letters, no signs to read.`;
      const { images } = await I.generateImages({ prompt: prompt.slice(0, 1800), n: 1, aspect: "16:9", feature: "Chantry" });
      if (!images?.[0]) throw new Error(t("MTA20.PaintArt.Error.NoPicture"));
      const art = await I.storeImage(await I.shrinkImage(images[0].src, { maxSide: 1280 }), imageDir(), I.imageFileName(item.name));
      const patch = { "system.art": art };
      const { isPlaceholder } = await import("./paint-art.mjs");
      if (isPlaceholder(item.img)) patch.img = await I.storeImage(await I.shrinkImage(images[0].src, { square: 400 }), imageDir(), I.imageFileName(`${item.name}-icon`));
      await item.update(patch);
      Object.assign(out, patch);
    }
    ui.notifications.info(t("MTA20.Chantry.Ai.Done", { name: item.name }));
    return out;
  } catch (err) {
    ui.notifications.error(t("MTA20.Chantry.Ai.Failed", { message: err.message })); console.error(err);
    return null;
  } finally { BUSY.delete(item.id); item.sheet?.rendered && item.sheet.render(); }
}
const BUSY = new Set();

/* ---------------- the sheet ---------------- */

export class ChantrySheet extends HandlebarsApplicationMixin(ItemSheetV2) {
  static DEFAULT_OPTIONS = {
    classes: ["mta20", "mta-sheet", "item", "mta-chantry-sheet"],
    position: { width: 680, height: 760 },
    window: { resizable: true, icon: "fa-solid fa-chess-rook" },
    form: { submitOnChange: true },
    actions: {
      give: ChantrySheet.#onGive, build: ChantrySheet.#onBuild, raise: ChantrySheet.#onRaise, lower: ChantrySheet.#onRaise,
      approve: ChantrySheet.#onEntry, refuse: ChantrySheet.#onEntry, undo: ChantrySheet.#onEntry, withdraw: ChantrySheet.#onEntry,
      award: ChantrySheet.#onAward, addMember: ChantrySheet.#onAddMember, removeMember: ChantrySheet.#onRemoveMember, leader: ChantrySheet.#onLeader,
      openActor: ChantrySheet.#onOpenActor, ai: ChantrySheet.#onAi, pickArt: ChantrySheet.#onPickArt, showArt: ChantrySheet.#onShowArt
    }
  };
  static PARTS = { body: { template: "systems/mta20/templates/item/chantry-sheet.hbs", scrollable: [".mta-item-body"] } };
  get title() { return this.item.name; }

  async _prepareContext(options) {
    const ctx = await super._prepareContext(options);
    const item = this.item, s = item.system, gm = game.user.isGM;
    const T = CH.totals(s.log), rate = xpRate();
    const TE = foundry.applications.ux.TextEditor.implementation;
    const members = membersOf(item).map(a => {
      const mine = T.byActor[a.id] ?? { points: 0, xp: 0, pending: 0 };
      return { id: a.id, name: a.name, img: a.img, leader: s.leader === a.id, owned: a.isOwner, points: mine.points, xp: mine.xp, pending: mine.pending,
        xpLeft: a.system?.experience ? xpLeft(a) : null, hasXp: !!a.system?.experience, technocrat: technocratic(a) };
    });
    // Former members still in the log (left, or removed) are shown with what they gave.
    const mine = members.filter(m => m.owned && !m.technocrat);
    const nameOf = e => e.actorName || game.actors.get(e.actor)?.name || game.users.get(e.user)?.name || "";
    const statusLabel = { pending: t("MTA20.Chantry.Status.pending"), approved: t("MTA20.Chantry.Status.approved"), refused: t("MTA20.Chantry.Status.refused"), undone: t("MTA20.Chantry.Status.undone") };
    const log = [...s.log].reverse().map(e => {
      const a = game.actors.get(e.actor);
      return { ...e, who: nameOf(e), when: e.at ? new Date(e.at).toLocaleDateString() : "", statusLabel: e.status === "approved" && e.kind !== "give" ? "" : statusLabel[e.status] ?? e.status,
        text: t(`MTA20.Chantry.Log.${e.kind}`, { n: Math.abs(e.points), xp: e.xp, what: e.what, sign: e.points < 0 ? "−" : "+" }),
        canApprove: gm && e.status === "pending", canUndo: gm && e.status === "approved",
        canWithdraw: e.kind === "give" && e.status === "pending" && !!a?.isOwner && !gm, live: e.status === "approved" || e.status === "pending" };
    });
    const isMember = mine.length > 0;
    const backgrounds = CH.ADDABLE.map(name => ({ name, value: T.backgrounds[name] ?? 0, dotsText: "●".repeat(T.backgrounds[name] ?? 0), storyOnly: CH.storyOnly(name), max: CH.maxFor(name, gm),
      canRaise: (gm || (isMember && !CH.storyOnly(name))) && T.free > 0 && (T.backgrounds[name] ?? 0) < CH.maxFor(name, gm), canLower: gm && (T.backgrounds[name] ?? 0) > 0 }))
      .filter(b => b.value > 0 || b.canRaise || !b.storyOnly || gm);
    const candidates = gm ? game.actors.filter(a => MEMBER_TYPES.includes(a.type) && !s.members.includes(a.id)).sort((a, b) => (b.hasPlayerOwner - a.hasPlayerOwner) || a.name.localeCompare(b.name)).map(a => ({ id: a.id, name: a.name })) : [];
    const { aiCan } = await import("../ai/caps.mjs");
    Object.assign(ctx, {
      item, system: s, editable: this.isEditable, isGM: gm, T, rate, tier: { ...T.tier, label: tierLabel(T.tier.key), hint: t(`MTA20.Chantry.TierHint.${T.tier.key}`), nextLabel: T.tier.next ? tierLabel(T.tier.next.key) : "" },
      short: T.free < 0 ? -T.free : 0, free: Math.max(0, T.free), members, mine, isMember, canGive: mine.length > 0, backgrounds, log, candidates,
      tiers: CH.TIERS.filter(x => x.min > 0).map(x => ({ label: tierLabel(x.key), min: x.min, here: x.key === T.tier.key, dotsText: "●".repeat(x.dots) })),
      memberDots: T.tier.dots, rateText: t("MTA20.Chantry.RateText", { n: rate }),
      canAi: gm && !item.pack && (aiCan("text") || aiCan("images")), aiBusy: BUSY.has(item.id),
      enriched: await TE.enrichHTML(s.description ?? "", { relativeTo: item, secrets: item.isOwner })
    });
    return ctx;
  }

  /** Observers (the members' players) keep their own controls: their changes go to the Storyteller, not the form. */
  _toggleDisabled(disabled) {
    super._toggleDisabled(disabled);
    if (disabled) for (const el of this.element.querySelectorAll(".mta-ch-player")) el.disabled = false;
  }

  _onRender(context, options) {
    super._onRender?.(context, options);
    // Characters dragged from the Actors sidebar onto the members panel join (Storyteller).
    const zone = this.element.querySelector(".mta-ch-members");
    if (zone && game.user.isGM) {
      zone.addEventListener("dragover", ev => ev.preventDefault());
      zone.addEventListener("drop", async ev => {
        ev.preventDefault();
        let data; try { data = JSON.parse(ev.dataTransfer.getData("text/plain")); } catch { return; }
        if (data?.type !== "Actor") return;
        const a = await fromUuid(data.uuid);
        if (a) await request(this.item, "addMember", { actorId: a.id });
      });
    }
  }

  #field(name) { return this.element.querySelector(`[data-field="${name}"]`); }
  #num(name) { return Math.trunc(Number(this.#field(name)?.value) || 0); }

  static async #onGive() {
    const actorId = this.#field("giver")?.value, points = this.#num("givePoints");
    const a = game.actors.get(actorId);
    if (!a || points <= 0) return ui.notifications.warn(t("MTA20.Chantry.Refuse.NoPoints"));
    const xp = CH.xpFor(points, xpRate());
    const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: t("MTA20.Chantry.GiveTitle", { name: this.item.name }), icon: "fa-solid fa-hand-holding-heart" }, classes: ["mta20", "mta-dialog"],
      content: `<p>${t("MTA20.Chantry.GiveConfirm", { name: esc(a.name), xp, n: points, chantry: esc(this.item.name), left: xpLeft(a) })}</p><p class="mta-hint">${t(game.user.isGM ? "MTA20.Chantry.GiveHintGM" : "MTA20.Chantry.GiveHint")}</p>` });
    if (!ok) return;
    return request(this.item, "give", { actorId, points, approve: game.user.isGM });
  }
  static async #onBuild() {
    const points = this.#num("buildPoints");
    return request(this.item, "build", { actorId: this.#actingId(), points });
  }
  static async #onRaise(event, target) {
    const what = target.closest("[data-bg]")?.dataset.bg;
    return request(this.item, "raise", { actorId: this.#actingId(), what, points: target.dataset.action === "lower" ? -1 : 1 });
  }
  /** Who spends: the chosen giver (one of this player's members), else the first of theirs. */
  #actingId() { return this.#field("giver")?.value || membersOf(this.item).find(a => a.isOwner)?.id || ""; }
  static async #onEntry(event, target) {
    const entryId = target.closest("[data-entry]")?.dataset.entry;
    return request(this.item, target.dataset.action, { entryId });
  }
  static async #onAward() {
    const points = this.#num("awardPoints"), note = this.#field("awardNote")?.value ?? "", actorId = this.#field("awardActor")?.value ?? "";
    return request(this.item, points < 0 ? "lost" : "award", { points: Math.abs(points), note, actorId });
  }
  static async #onAddMember() { return request(this.item, "addMember", { actorId: this.#field("newMember")?.value }); }
  static async #onRemoveMember(event, target) {
    const id = target.closest("[data-actor-id]")?.dataset.actorId, a = game.actors.get(id);
    const pts = CH.totals(this.item.system.log).byActor[id]?.points ?? 0;
    const res = await foundry.applications.api.DialogV2.prompt({
      window: { title: t("MTA20.Chantry.RemoveTitle", { name: a?.name ?? "" }) }, classes: ["mta20", "mta-dialog"], rejectClose: false,
      content: `<p>${t("MTA20.Chantry.RemoveBody", { name: esc(a?.name ?? ""), chantry: esc(this.item.name) })}</p>
        ${pts > 0 ? `<label class="mta-check"><input type="checkbox" name="withdraw" checked> <span>${t("MTA20.Chantry.RemoveWithdraw", { n: pts })}</span></label>` : ""}`,
      ok: { label: "MTA20.Chantry.Remove", callback: (ev, btn) => ({ withdraw: !!btn.form.elements.withdraw?.checked }) }
    });
    if (!res) return;
    return request(this.item, "removeMember", { actorId: id, withdraw: res.withdraw });
  }
  static async #onLeader(event, target) { return request(this.item, "leader", { actorId: target.closest("[data-actor-id]")?.dataset.actorId }); }
  static #onOpenActor(event, target) { game.actors.get(target.closest("[data-actor-id]")?.dataset.actorId)?.sheet.render(true); }
  static #onAi() { return aiChantry(this.item); }
  static #onPickArt() {
    const FP = foundry.applications.apps.FilePicker.implementation;
    return new FP({ type: "image", current: this.item.system.art ?? "", callback: path => this.item.update({ "system.art": path }) }).render(true);
  }
  static #onShowArt() {
    const src = this.item.system.art;
    if (src) new foundry.applications.apps.ImagePopout({ src, window: { title: this.item.name }, uuid: this.item.uuid }).render(true);
  }
}

/* ---------------- set-up ---------------- */

export function registerChantry() {
  game.settings.register("mta20", "chantryXpRate", {
    name: "MTA20.Settings.chantryXpRate.Name", hint: "MTA20.Settings.chantryXpRate.Hint",
    scope: "world", config: true, type: Number, default: CH.DEFAULT_RATE,
    choices: Object.fromEntries(CH.RATES.map(r => [r, `MTA20.Settings.chantryXpRate.Choices.${r}`]))
  });
  // A player's change, sent to the Storyteller's browser alone; only the active Storyteller answers.
  CONFIG.queries["mta20.chantry"] = async (msg, { user } = {}) => {
    if (!game.users.activeGM?.isSelf) return { error: t("MTA20.Chantry.Error.NoGM") };
    if (!user?.active) return { error: t("MTA20.VoiceInput.Error.NotConnected") };
    const item = game.items.get(msg?.itemId);
    if (!item || item.type !== "chantry" || !item.testUserPermission(user, "OBSERVER")) return { error: t("MTA20.Chantry.Refuse.Unknown") };
    if (!["give", "withdraw", "build", "raise"].includes(msg.op)) return { error: t("MTA20.Chantry.Refuse.StOnly") };
    return applyChange(item, msg.op, msg.data ?? {}, user);
  };
  // A Chantry stays in the Items sidebar: dropped on a character it isn't copied, the character joins it instead.
  Hooks.on("preCreateItem", (item, data, options, userId) => {
    if (item.type !== "chantry" || !(item.parent instanceof Actor)) return;
    if (userId === game.user.id) {
      const src = game.items.find(i => i.type === "chantry" && i.name === item.name);
      if (src && game.user.isGM) request(src, "addMember", { actorId: item.parent.id });
      else ui.notifications.info(t("MTA20.Chantry.StaysInWorld"));
    }
    return false;
  });
  // Characters' and the Chantry's sheets follow each other: a member's experience, a new name, a change in the log.
  Hooks.on("updateActor", actor => {
    for (const i of game.items) if (i.type === "chantry" && i.system.members.includes(actor.id) && i.sheet?.rendered) i.sheet.render();
  });
  // …and the members' sheets show the Chantry's size and Backgrounds (Group assets).
  Hooks.on("updateItem", item => {
    if (item.type !== "chantry" || item.parent) return;
    for (const id of item.system.members) { const a = game.actors.get(id); if (a?.sheet?.rendered) a.sheet.render(); }
  });
}

/** The Chantries this character belongs to: [{ item, tier, dots }] (for the character sheet). */
export function chantriesOf(actor) {
  if (!actor) return [];
  return game.items.filter(i => i.type === "chantry" && i.system.members.includes(actor.id)).map(item => {
    const T = CH.totals(item.system.log);
    return { item, id: item.id, name: item.name, tier: tierLabel(T.tier.key), dots: T.tier.dots, backgrounds: Object.entries(T.backgrounds).map(([k, v]) => `${k} ${v}`).join(", ") };
  });
}

/** A new Chantry in the Items sidebar (Storyteller), opened. */
export async function createChantry(data = {}) {
  const item = await Item.implementation.create({ name: t("MTA20.Chantry.NewName"), type: "chantry", ...data });
  item?.sheet.render(true);
  return item;
}
