/**
 * Zone play on the canvas: what players see and the Token HUD buttons.
 *  - Faint zone outlines for everyone (names while Alt is held); the zone a dragged token would land in lights up.
 *  - Under each token you control: the zone it stands in, and "Sleepers" where vulgar magick would be witnessed (a
 *    mortal-type token in the zone, or the Storyteller's crowd mark on it).
 *  - With one token selected: a Close / Near / Far / Distant tag over every other token; red lines between engaged tokens.
 *  - Landing in a new zone floats "→ zone name" over the token; leaving a zone breaks engagement.
 *  - Token HUD: Step (to an adjacent zone), Engage (with targeted tokens in the same zone), Disengage.
 */
import { BANDS, zonesOf, hasZones, tokenZone, tokenCenter, bandBetween, engagedIds, adjacentZones, setEngaged, clearEngagement, stepTo,
  zoneHasSleepers, witnessText, isZone, registerZoneSocket } from "./zones.mjs";
import { t } from "../i18n.mjs";

const BAND_COLOR = { close: 0xff6b6b, near: 0xe8c46a, far: 0x8ec5ff, distant: 0x9a8fb0 };
let root = null, altHeld = false, pending = false;
const setting = k => { try { return game.settings.get("mta20", k); } catch { return true; } };
const textStyle = (size, fill = 0xf2eaff) => new PIXI.TextStyle({ fontFamily: "Cinzel, serif", fontSize: size, fill, stroke: 0x0d0616, strokeThickness: 4, align: "center" });

export function registerZoneOverlay() {
  game.settings.register("mta20", "zoneOutlines", {
    name: "MTA20.Settings.zoneOutlines.Name",
    hint: "MTA20.Settings.zoneOutlines.Hint",
    scope: "client", config: true, type: Boolean, default: true, onChange: () => schedule()
  });
  game.settings.register("mta20", "zoneBands", {
    name: "MTA20.Settings.zoneBands.Name",
    hint: "MTA20.Settings.zoneBands.Hint",
    scope: "client", config: true, type: Boolean, default: true, onChange: () => schedule()
  });
  Hooks.on("canvasReady", () => { root?.destroy({ children: true }); root = null; schedule(); refreshRegions(); });
  // Foundry can draw a new Region's fill before working out that it should only show on the Regions layer, leaving a
  // pale veil over the map until a reload. Ask for the visibility refresh as soon as a Region is drawn.
  Hooks.on("drawRegion", region => { region.renderFlags?.set({ refreshState: true }); setTimeout(() => region.renderFlags?.set({ refreshState: true }), 300); });
  // Regions added to the scene being viewed (Zones from walls, hand-drawn): recheck them all once drawing settles.
  Hooks.on("createRegion", region => { if (region.parent === canvas?.scene) { setTimeout(refreshRegions, 400); setTimeout(refreshRegions, 1500); } });
  Hooks.on("canvasTearDown", () => { root?.destroy({ children: true }); root = null; });
  for (const h of ["createRegion", "updateRegion", "deleteRegion", "createToken", "deleteToken", "updateToken", "controlToken", "targetToken", "refreshToken", "sightRefresh"]) Hooks.on(h, () => schedule());
  Hooks.on("highlightObjects", active => { altHeld = !!active; schedule(); });
  Hooks.on("moveToken", onMove);
  Hooks.on("renderTokenHUD", onTokenHud);
  Hooks.on("renderRegionConfig", onRegionConfig);
  Hooks.once("ready", () => registerZoneSocket());
}

/** Recheck every Region's visibility (see the drawRegion hook). */
function refreshRegions() {
  const go = () => { for (const r of canvas?.regions?.placeables ?? []) r.renderFlags?.set({ refreshState: true }); };
  go(); setTimeout(go, 300);
}

/** Redraw at most once per frame. */
export function schedule() {
  if (pending) return;
  pending = true;
  requestAnimationFrame(() => { pending = false; draw(); });
}

function layer() {
  if (root && !root.destroyed) return root;
  root = new PIXI.Container();
  root.eventMode = "none";
  root.zIndex = 50;
  root.outlines = root.addChild(new PIXI.Graphics());
  root.lines = root.addChild(new PIXI.Graphics());
  root.labels = root.addChild(new PIXI.Container());
  canvas.interface.addChild(root);
  return root;
}

function draw() {
  if (!canvas?.ready || !canvas.scene) return;
  const scene = canvas.scene;
  if (!hasZones(scene)) { root?.destroy({ children: true }); root = null; return; }
  const L = layer();
  L.outlines.clear(); L.lines.clear();
  for (const c of L.labels.removeChildren()) c.destroy();
  const zones = zonesOf(scene).filter(z => game.user.isGM || !z.hidden);
  // The zone a token being dragged would land in.
  const previews = canvas.tokens.preview?.children?.filter(t => t.document) ?? [];
  const dragZone = previews.length ? tokenZone(previews[0].document) : null;
  for (const z of zones) {
    const color = Number(foundry.utils.Color.from(z.color));
    const hot = dragZone?.id === z.id;
    if (!setting("zoneOutlines") && !hot) continue;
    for (const poly of z.polygons ?? []) {
      if (hot) L.outlines.beginFill(color, 0.16);
      L.outlines.lineStyle(hot ? 4 : 2, color, hot ? 0.95 : 0.5);
      L.outlines.drawShape(poly);
      if (hot) L.outlines.endFill();
    }
    if (altHeld || hot) {
      const b = z.polygons?.[0]?.getBounds?.();
      if (b) {
        const txt = new PIXI.Text(zoneHasSleepers(z) ? t("MTA20.Zones.NameSleepers", { name: z.name }) : z.name, textStyle(Math.max(16, canvas.dimensions.size * 0.22), color));
        txt.anchor.set(0.5); txt.position.set(b.x + b.width / 2, b.y + b.height / 2);
        L.labels.addChild(txt);
      }
    }
  }
  const tokens = canvas.tokens.placeables.filter(t => t.visible && !t.isPreview);
  // Engagement lines.
  const done = new Set();
  for (const t of tokens) for (const id of engagedIds(t.document)) {
    const o = canvas.tokens.get(id);
    const key = [t.id, id].sort().join();
    if (!o?.visible || done.has(key)) continue;
    done.add(key);
    L.lines.lineStyle(3, BAND_COLOR.close, 0.85).moveTo(t.center.x, t.center.y).lineTo(o.center.x, o.center.y);
  }
  // My tokens: which zone they stand in.
  const size = Math.max(13, canvas.dimensions.size * 0.16);
  for (const tk of canvas.tokens.controlled) {
    const z = tokenZone(tk.document);
    const txt = z ? (zoneHasSleepers(z) ? t("MTA20.Zones.NameSleepers", { name: z.name }) : z.name) : t("MTA20.Zones.NoZone");
    const label = new PIXI.Text(txt, textStyle(size, z ? Number(foundry.utils.Color.from(z.color)) : 0x9a8fb0));
    label.anchor.set(0.5, 0); label.position.set(tk.center.x, tk.bounds.bottom + 4);
    L.labels.addChild(label);
  }
  // With one token selected: the band to every other token.
  const me = canvas.tokens.controlled.length === 1 ? canvas.tokens.controlled[0] : null;
  if (me && setting("zoneBands")) for (const tk of tokens) {
    if (tk === me) continue;
    const band = bandBetween(me.document, tk.document);
    if (!band) continue;
    const tag = new PIXI.Text(band.label, textStyle(size, BAND_COLOR[band.key]));
    tag.anchor.set(0.5, 1); tag.position.set(tk.center.x, tk.bounds.top - 4);
    L.labels.addChild(tag);
  }
}

/** After a move: float the new zone's name and break engagement when a token leaves its zone. */
function onMove(doc, movement, operation, user) {
  if (doc.parent !== canvas.scene || !hasZones(doc.parent)) return;
  const from = movement?.origin ? tokenZone(doc, movement.origin) : null;
  const to = movement?.destination ? tokenZone(doc, movement.destination) : tokenZone(doc);
  if (from?.id === to?.id) return schedule();
  if (to) canvas.interface.createScrollingText(tokenCenter(doc, movement?.destination), t("MTA20.Zones.Entered", { name: to.name }),
    { anchor: CONST.TEXT_ANCHOR_POINTS.TOP, fontSize: 28, fill: Number(foundry.utils.Color.from(to.color)), stroke: 0x0d0616, strokeThickness: 4, jitter: 0 });
  if (user?.id === game.user.id && engagedIds(doc).length) clearEngagement(doc);
  schedule();
}

/** In a zone's Region settings: the Storyteller's crowd mark (Sleepers present with no tokens for them). */
function onRegionConfig(app, html) {
  const region = app.document;
  if (!game.user.isGM || !isZone(region)) return;
  const root = html?.nodeType === 1 ? html : html[0];
  if (root.querySelector(".mta-zone-crowd")) return;
  const box = document.createElement("div");
  box.className = "form-group mta-zone-crowd";
  box.innerHTML = `<label>${t("MTA20.Zones.CrowdLabel")}</label><div class="form-fields"><input type="checkbox" ${region.getFlag("mta20", "zone")?.crowd ? "checked" : ""}/></div>
    <p class="hint">${t("MTA20.Zones.CrowdHint")}</p>`;
  box.querySelector("input").addEventListener("change", ev => { ev.stopPropagation(); region.setFlag("mta20", "zone", { ...(region.getFlag("mta20", "zone") ?? {}), crowd: ev.target.checked }).then(schedule); });
  const where = root.querySelector(".tab.active .form-group") ?? root.querySelector(".form-group");
  if (where) where.before(box); else root.querySelector("form, .window-content")?.prepend(box);
}

/* ------------------------------------------------------------------ */
/*  Token HUD                                                          */
/* ------------------------------------------------------------------ */

function onTokenHud(hud, html) {
  const doc = hud.object?.document;
  if (!doc?.isOwner || !hasZones(doc.parent)) return;
  const root = html?.nodeType === 1 ? html : html[0];
  const col = root.querySelector(".col.left") ?? root.querySelector(".left");
  if (!col || col.querySelector(".mta-zone-btn")) return;
  const zone = tokenZone(doc);
  const btn = (icon, tip, fn) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "control-icon mta-zone-btn"; b.dataset.tooltip = tip;
    b.innerHTML = `<i class="${icon}"></i>`;
    b.addEventListener("click", ev => { ev.preventDefault(); ev.stopPropagation(); fn(); });
    col.append(b);
  };
  if (zone) btn("fa-solid fa-person-walking", t("MTA20.Zones.Hud.Step"), () => stepDialog(doc, zone));
  btn("fa-solid fa-hand-fist", t("MTA20.Zones.Hud.Engage"), () => engageTargets(doc));
  if (engagedIds(doc).length) btn("fa-solid fa-person-running", t("MTA20.Zones.Hud.Disengage"), () => clearEngagement(doc).then(schedule));
}

async function stepDialog(doc, zone) {
  const next = adjacentZones(zone);
  if (!next.length) return ui.notifications.info(t("MTA20.Zones.Step.NoNeighbours", { name: zone.name }));
  const choice = await foundry.applications.api.DialogV2.wait({
    window: { title: t("MTA20.Zones.Step.Title", { name: doc.name, zone: zone.name }), icon: "fa-solid fa-person-walking" }, classes: ["mta20", "mta-dialog"], rejectClose: false,
    content: `<p>${t(engagedIds(doc).length ? "MTA20.Zones.Step.ContentEngaged" : "MTA20.Zones.Step.Content")}</p>`,
    buttons: [...next.map((z, i) => ({ action: z.id, label: zoneHasSleepers(z) ? t("MTA20.Zones.Step.OptionSleepers", { name: z.name }) : z.name, icon: "fa-solid fa-arrow-right", default: i === 0 })),
      { action: "cancel", label: "MTA20.Common.Cancel", icon: "fa-solid fa-xmark" }]
  });
  const target = next.find(z => z.id === choice);
  if (target) await stepTo(doc, target);
}

async function engageTargets(doc) {
  const mine = tokenZone(doc);
  const targets = [...game.user.targets].map(t => t.document).filter(t => t.id !== doc.id);
  if (!targets.length) return ui.notifications.info(t("MTA20.Zones.Notify.NoTarget"));
  const reach = targets.filter(t => mine && tokenZone(t)?.id === mine.id);
  const far = targets.filter(t => !reach.includes(t));
  for (const t of reach) await setEngaged(doc, t, true);
  if (far.length) {
    const many = far.length > 1, names = far.map(tk => tk.name).join(", ");
    ui.notifications.warn(mine ? t(many ? "MTA20.Zones.Warn.NotInZoneOther" : "MTA20.Zones.Warn.NotInZoneOne", { names, zone: mine.name })
      : t(many ? "MTA20.Zones.Warn.NotInYourZoneOther" : "MTA20.Zones.Warn.NotInYourZoneOne", { names }));
  }
  if (reach.length) ui.notifications.info(t("MTA20.Zones.Notify.Engages", { name: doc.name, names: reach.map(tk => tk.name).join(", ") }));
  schedule();
}

/** For the roll dialogs: the band from an actor's token to the single targeted token, plus Sleepers in either zone. */
export function rangeContext(actor) {
  const targets = [...game.user.targets];
  const mine = canvas.tokens?.controlled.find(t => t.actor === actor) ?? actor?.getActiveTokens?.()[0];
  if (!mine || targets.length !== 1 || !hasZones(mine.document.parent)) {
    const z = mine ? tokenZone(mine.document) : null;
    return z ? { band: null, sleepers: zoneHasSleepers(z), witnesses: witnessText([z]), zone: z.name } : null;
  }
  const band = bandBetween(mine.document, targets[0].document);
  if (!band) return null;
  return { band, target: targets[0].name, sleepers: zoneHasSleepers(band.from) || zoneHasSleepers(band.to),
    witnesses: witnessText([band.from, band.to]), zone: band.from.name, BANDS };
}
