/**
 * Touch and phone mode (setting touchMode, this browser only, off by default). Everything here is mta20's own; nothing
 * changes until a player turns it on.
 *
 * On the map (the Token layer):
 *   - one finger on empty map pans; a tap there clears the selection; a long press pings (Foundry's own long press)
 *   - two fingers pinch to zoom and pan together, whatever the layer
 *   - a double tap on a token opens its sheet; a long press on a token you own opens its token controls (the HUD)
 *   - a player's tap on a token they don't own targets it (again: clears it)
 *   - with the Ruler tool, one finger measures and a second finger touching down adds a waypoint
 *   - Lock View's scene locks (pan, zoom) are respected
 * In windows:
 *   - a long press is a right-click (clears a dot row, opens context menus), for browsers that don't send one
 *   - on a character sheet, a quick sideways swipe on the page moves to the next or previous tab
 * On a phone-sized screen (body.mta20-touch-phone), Foundry's side panels give way to one bar at the bottom:
 * my character, roll, cast, chat (a drawer), the map tools and help (and the Storyteller tools for the GM).
 * Optionally (touchWake), the screen stays on while the game is open.
 *
 * styles/mta20-touch.css holds the look; the narrow window layout itself is in styles/mta20-access.css.
 */
import { t } from "./i18n.mjs";

const S = k => { try { return game.settings.get("mta20", k); } catch { return undefined; } };
export const touchOn = () => !!S("touchMode");
let phoneOverride = null; // the smoke test's stand-in for a phone-sized screen
const PHONE = () => phoneOverride ?? (window.innerWidth < 900 || window.innerHeight < 500);

const LONG_MS = 550, MOVE_PX = 10, DOUBLE_MS = 350;
let wakeLock = null;
let listenersOn = false;

/* ---------------- settings ---------------- */

export function registerTouchSettings() {
  game.settings.register("mta20", "touchMode", {
    name: "MTA20.Settings.touchMode.Name", hint: "MTA20.Settings.touchMode.Hint",
    scope: "client", config: true, type: Boolean, default: false,
    onChange: () => applyTouch()
  });
  game.settings.register("mta20", "touchWake", {
    name: "MTA20.Settings.touchWake.Name", hint: "MTA20.Settings.touchWake.Hint",
    scope: "client", config: true, type: Boolean, default: true,
    onChange: () => keepAwake()
  });
}

/** Turn the mode on or off for this browser (on ready, and when the setting changes). */
export function applyTouch() {
  const on = touchOn();
  document.body.classList.toggle("mta20-touch", on);
  setPhone();
  if (on && !listenersOn) addListeners();
  if (!on && listenersOn) removeListeners();
  if (on) { buildBar(); quietResolutionNotice(); } else { document.getElementById("mta20-touchbar")?.remove(); setChat(false); setTools(false); }
  keepAwake();
}

function setPhone() {
  const phone = touchOn() && PHONE();
  document.body.classList.toggle("mta20-touch-phone", phone);
  if (!phone) { setChat(false); setTools(false); }
}

/* ---------------- the bottom bar (phones) ---------------- */

/** The bar's character: a player's own (assigned) character first; for the Storyteller, the selected token's. */
export function myActor() {
  const selected = canvas?.tokens?.controlled?.[0]?.actor ?? null;
  if (game.user.isGM) return selected ?? game.user.character ?? null;
  return game.user.character ?? selected ?? game.actors?.find(a => a.isOwner && a.type === "mage") ?? null;
}

const BUTTONS = () => [
  { id: "sheet", icon: "fa-solid fa-user", label: "MTA20.Touch.Bar.Character", run: () => { const a = myActor(); if (a) a.sheet.render({ force: true }); else ui.notifications.info(t("MTA20.Touch.NoCharacter")); } },
  { id: "roll", icon: "fa-solid fa-dice-d10", label: "MTA20.Touch.Bar.Roll", run: () => game.mta20.quickRoll({ actor: myActor() }) },
  { id: "cast", icon: "fa-solid fa-wand-sparkles", label: "MTA20.Touch.Bar.Cast", run: () => game.mta20.cast(myActor() ?? undefined) },
  { id: "chat", icon: "fa-solid fa-comments", label: "MTA20.Touch.Bar.Chat", run: () => setChat(!document.body.classList.contains("mta20-chat-open")) },
  { id: "tools", icon: "fa-solid fa-map", label: "MTA20.Touch.Bar.Map", run: () => setTools(!document.body.classList.contains("mta20-tools-open")) },
  ...(game.user.isGM ? [{ id: "hub", icon: "fa-solid fa-hat-wizard", label: "MTA20.Touch.Bar.Storyteller", run: () => game.mta20.hub() }] : []),
  { id: "help", icon: "fa-solid fa-circle-question", label: "MTA20.Touch.Bar.Help", run: () => game.mta20.help("touch") }
];

function buildBar() {
  if (document.getElementById("mta20-touchbar")) return;
  const bar = document.createElement("nav");
  bar.id = "mta20-touchbar";
  bar.setAttribute("aria-label", t("MTA20.Touch.Bar.Label"));
  for (const b of BUTTONS()) {
    const el = document.createElement("button");
    el.type = "button"; el.dataset.touch = b.id;
    el.innerHTML = `<i class="${b.icon}" aria-hidden="true"></i><span>${t(b.label)}</span>`;
    el.addEventListener("click", () => { try { b.run(); } catch (err) { console.warn("mta20 | touch bar", err); } });
    bar.append(el);
  }
  document.body.append(bar);
}

/** The chat drawer: Foundry's sidebar on its chat tab, sliding up over the map. */
export function setChat(open) {
  document.body.classList.toggle("mta20-chat-open", !!open);
  document.querySelector('#mta20-touchbar [data-touch="chat"]')?.setAttribute("aria-pressed", String(!!open));
  if (!open) return;
  setTools(false);
  try { ui.sidebar?.expand?.(); ui.sidebar?.changeTab?.("chat", "primary"); ui.chat?.scrollBottom?.(); } catch { /* sidebar not ready */ }
}
/** The map tools: Foundry's scene controls and scene list, shown again on top of the map. */
export function setTools(open) {
  document.body.classList.toggle("mta20-tools-open", !!open);
  document.querySelector('#mta20-touchbar [data-touch="tools"]')?.setAttribute("aria-pressed", String(!!open));
  if (open) setChat(false);
}

/** Foundry warns about the screen size on every phone; in touch mode that's expected, so the warning goes. */
function quietResolutionNotice() {
  // Every one of Foundry's wordings: the screen's resolution, its zoomed size, the window's usable size.
  const starts = ["ERROR.RESOLUTION.Screen", "ERROR.RESOLUTION.Scale", "ERROR.RESOLUTION.Window"].map(k => game.i18n.localize(k)).filter(s => s && !s.startsWith("ERROR.")).map(s => s.split("{")[0].trim().slice(0, 40));
  if (!starts.length) return;
  const sweep = () => document.querySelectorAll("#notifications li, #notifications .notification").forEach(n => { const t = n.textContent.trim(); if (starts.some(s => t.startsWith(s))) n.remove(); });
  sweep(); setTimeout(sweep, 1500); setTimeout(sweep, 5000);
}

/* ---------------- keep the screen on ---------------- */

async function keepAwake() {
  const want = touchOn() && S("touchWake") && document.visibilityState === "visible";
  try {
    if (want && !wakeLock && navigator.wakeLock) { wakeLock = await navigator.wakeLock.request("screen"); wakeLock.addEventListener?.("release", () => { wakeLock = null; }); }
    else if (!want && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { wakeLock = null; /* not allowed here (no HTTPS, or battery saver) */ }
}

/* ---------------- gestures ---------------- */

const pointers = new Map();   // touch pointerId → { x, y, startX, startY, t, onBoard, mine, target }
let pinch = null;             // { dist, midX, midY, scale, pivot }
let pan = null;               // { id, lastX, lastY, moved }
let lastTap = null;           // { tokenId, t: the lift's event time }
let longTimer = null;
let swallowNextContext = 0;

const endedMine = new Set();  // fingers of ours just lifted (their pointerleave follows the lift)
let active = false;           // touch mode on in this browser (set by applyTouch)

const isBoard = el => el instanceof Element && !!el.closest("#board");
const canvasPoint = (x, y) => canvas?.canvasCoordinatesFromClient?.({ x, y }) ?? null;
function tokenAt(x, y) {
  const p = canvasPoint(x, y); if (!p) return null;
  return [...(canvas.tokens?.placeables ?? [])].reverse().find(tk => tk.visible && tk.bounds?.contains(p.x, p.y)) ?? null;
}
const stop = ev => { ev.stopPropagation(); ev.stopImmediatePropagation?.(); };

/**
 * The scene's view locks from the Lock View module, if it's on ({ pan, zoom }). Lock View guards Foundry's own pan,
 * which touch mode moves the map through, so its locks hold either way; reading them keeps a gesture from fighting it.
 */
let locksOverride = null;     // the smoke test's stand-in (Lock View isn't installed there)
export function viewLocks() {
  if (locksOverride) return locksOverride;
  try {
    if (!game.modules.get("LockView")?.active) return { pan: false, zoom: false };
    const l = canvas?.scene?.getFlag("LockView", "locks") ?? {};
    return { pan: !!l.pan, zoom: !!l.zoom };
  } catch { return { pan: false, zoom: false }; }
}
/** One finger on open map pans: on the Token layer with its Select tool (the Ruler and Target tools keep theirs). */
const panHere = () => canvas.activeLayer instanceof foundry.canvas.layers.TokenLayer && (game.activeTool ?? "select") === "select" && !viewLocks().pan;
const measuring = () => !!canvas?.controls?.ruler?.active;
const clearLong = () => { clearTimeout(longTimer); longTimer = null; };

function onDown(ev) {
  if (!active || ev.pointerType !== "touch") return;
  const onBoard = isBoard(ev.target);
  const rec = { x: ev.clientX, y: ev.clientY, startX: ev.clientX, startY: ev.clientY, t: Date.now(), at: ev.timeStamp, onBoard, mine: false, target: ev.target, pointerId: ev.pointerId };
  pointers.set(ev.pointerId, rec);

  if (onBoard && canvas?.ready) {
    const touches = [...pointers.values()].filter(p => p.onBoard);
    if (touches.length === 2) {
      // The first finger landed on a token, so Foundry is following it (a press, a drag): that carries on and the
      // second finger is ignored. A pinch starts from open map, where the first finger was already ours (panning).
      // Measuring with the Ruler (Foundry follows that finger): a second finger touching down adds a waypoint where
      // the first one is. Otherwise it's ignored.
      const first = touches.find(p => !p.mine && p.pointerId !== ev.pointerId);
      if (first) {
        rec.mine = true;
        if (measuring()) { const at = canvasPoint(first.x, first.y); if (at) try { canvas.controls.ruler._addDragWaypoint(at, { snap: true }); } catch (err) { console.debug("mta20 | touch: no waypoint", err); } }
        return stop(ev);
      }
      return startPinch(ev, touches);
    }
    if (touches.length > 2) { rec.mine = true; return stop(ev); }
    if (panHere() && !tokenAt(ev.clientX, ev.clientY)) {
      // Empty map under one finger: this gesture pans (Foundry would drag a selection box).
      rec.mine = true; pan = { id: ev.pointerId, lastX: ev.clientX, lastY: ev.clientY, moved: false };
      stop(ev); ev.preventDefault();
      clearLong(); longTimer = setTimeout(() => { if (pan && !pan.moved) { const p = canvasPoint(rec.x, rec.y); if (p && game.user.hasPermission("PING_CANVAS")) canvas.ping(p); pan = null; } }, LONG_MS);
    }
    return;
  }
  // In a window: a long press is a right-click.
  if (!(ev.target instanceof Element) || ev.target.closest("input, textarea, select, [contenteditable=true], #mta20-touchbar")) return;
  clearLong();
  // The timer gives a right-click while the finger is still down. If the page was too busy to run it on time, a
  // lift may be waiting in the queue: then the lift decides, from the touch's own times (see onUp).
  longTimer = setTimeout(() => {
    const p = pointers.get(ev.pointerId); if (!p || p.longPressed || Math.hypot(p.x - p.startX, p.y - p.startY) > MOVE_PX) return;
    if (performance.now() - p.at > LONG_MS + 150) return;
    longPress(p);
  }, LONG_MS);
}

function longPress(p) {
  swallowNextContext = Date.now();
  p.target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: p.x, clientY: p.y, button: 2 }));
  p.longPressed = true;
}

function startPinch(ev, touches) {
  clearLong();
  const [a, b] = touches;
  pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, midX: (a.x + b.x) / 2, midY: (a.y + b.y) / 2, scale: canvas.stage.scale.x };
  pan = null;
  for (const p of touches) p.mine = true;
  stop(ev); ev.preventDefault();
}

function onMove(ev) {
  if (!active || ev.pointerType !== "touch") return;
  const rec = pointers.get(ev.pointerId); if (!rec) return;
  rec.x = ev.clientX; rec.y = ev.clientY;
  if (Math.hypot(rec.x - rec.startX, rec.y - rec.startY) > MOVE_PX) clearLong();
  if (pinch && rec.mine) {
    const [a, b] = [...pointers.values()].filter(p => p.onBoard);
    if (a && b) {
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1, midX = (a.x + b.x) / 2, midY = (a.y + b.y) / 2;
      const locks = viewLocks();
      if (locks.pan && locks.zoom) return stop(ev);
      const scale = locks.zoom ? canvas.stage.scale.x : clampScale(pinch.scale * dist / pinch.dist);
      if (locks.pan) { canvas.pan({ scale }); return stop(ev); }   // zoom about the middle of the screen, the view stays put
      const s = canvas.stage.scale.x, pv = canvas.stage.pivot;
      // Keep the point between the fingers under the fingers while zooming, and follow it as they move.
      const before = canvasPoint(pinch.midX, pinch.midY);
      canvas.pan({ x: pv.x - (midX - pinch.midX) / s, y: pv.y - (midY - pinch.midY) / s, scale });
      const after = canvasPoint(midX, midY);
      if (before && after) canvas.pan({ x: canvas.stage.pivot.x + (before.x - after.x), y: canvas.stage.pivot.y + (before.y - after.y) });
      pinch.midX = midX; pinch.midY = midY;
    }
    return stop(ev);
  }
  if (pan && pan.id === ev.pointerId) {
    const dx = ev.clientX - pan.lastX, dy = ev.clientY - pan.lastY;
    if (!pan.moved && Math.hypot(rec.x - rec.startX, rec.y - rec.startY) <= MOVE_PX) return stop(ev);
    pan.moved = true; pan.lastX = ev.clientX; pan.lastY = ev.clientY;
    const s = canvas.stage.scale.x, pv = canvas.stage.pivot;
    canvas.pan({ x: pv.x - dx / s, y: pv.y - dy / s });
    return stop(ev);
  }
  if (rec.mine) stop(ev);
}

function onUp(ev) {
  if (!active || ev.pointerType !== "touch") return;
  const rec = pointers.get(ev.pointerId); pointers.delete(ev.pointerId);
  clearLong();
  if (!rec) return;
  if (rec.mine) { ev.__mta20Mine = true; endedMine.add(ev.pointerId); setTimeout(() => endedMine.delete(ev.pointerId), 600); }
  if (pinch) { if ([...pointers.values()].filter(p => p.onBoard).length < 2) pinch = null; return stop(ev); }
  if (pan && pan.id === ev.pointerId) {
    if (!pan.moved && Date.now() - rec.t < LONG_MS) canvas.tokens?.releaseAll?.();
    pan = null; return stop(ev);
  }
  if (rec.mine) return stop(ev);
  if (rec.onBoard && canvas?.ready && Math.hypot(rec.x - rec.startX, rec.y - rec.startY) <= MOVE_PX) {
    const tk = tokenAt(rec.x, rec.y);
    if (tk) {
      const now = ev.timeStamp;   // when the finger lifted, not when a busy page got round to it
      if (lastTap && lastTap.tokenId === tk.id && now - lastTap.t < DOUBLE_MS) {
        clearTimeout(lastTap.timer); lastTap = null;
        if (tk.actor?.testUserPermission(game.user, "LIMITED")) tk.actor.sheet.render({ force: true });
      } else {
        // A player's tap on a token they don't own targets it (or clears it), once it's clearly not a double tap.
        // The Storyteller owns every token (a tap selects); Foundry's Target tool targets on a tap by itself.
        clearTimeout(lastTap?.timer);
        const target = !game.user.isGM && !tk.isOwner && game.activeTool !== "target";
        const timer = target ? setTimeout(() => { if (!tk.destroyed && tk.document?.parent) tk.setTarget(!tk.isTargeted, { releaseOthers: true }); }, DOUBLE_MS) : null;
        lastTap = { tokenId: tk.id, t: now, timer };
      }
    }
    return;
  }
  // A hold the timer missed (a busy page): the lift came at least LONG_MS after the touch, without moving.
  const held = ev.timeStamp - rec.at >= LONG_MS && Math.hypot(rec.x - rec.startX, rec.y - rec.startY) <= MOVE_PX;
  if (!rec.longPressed && held && !rec.onBoard && rec.target instanceof Element && !rec.target.closest("input, textarea, select, [contenteditable=true], #mta20-touchbar")) longPress(rec);
  // After a long press (a right-click), the tap's own click would also press what's under the finger: drop it.
  if (rec.longPressed) {
    const eat = e => { stop(e); e.preventDefault(); };
    window.addEventListener("click", eat, { capture: true, once: true });
    setTimeout(() => window.removeEventListener("click", eat, { capture: true }), 400);
    return;
  }
  // A quick sideways swipe on a character sheet's page: next or previous tab.
  const dx = rec.x - rec.startX, dy = rec.y - rec.startY;
  if (!rec.longPressed && Math.abs(dx) > 70 && Math.abs(dy) < 45 && Date.now() - rec.t < 600) swipeTab(rec.target, dx < 0 ? 1 : -1);
}

/**
 * A finger that is ours (a pan, a pinch, an ignored second finger) must not reach PIXI at all, or Foundry sees a lift
 * it never saw start and treats it as a token drag (and fails). PIXI hears lifts on the window and the map's
 * pointerover / pointerleave: our listeners are on the window from init, before the map exists, so they run first.
 */
function willBeMine(ev) {
  if (!isBoard(ev.target) || !canvas?.ready) return false;
  if ([...pointers.values()].some(p => p.onBoard)) return true;                 // a second (or third) finger
  return panHere() && !tokenAt(ev.clientX, ev.clientY);  // a pan
}
function onOver(ev) {
  if (!active || ev.pointerType !== "touch") return;
  const rec = pointers.get(ev.pointerId);
  if (rec ? rec.mine : (ev.type === "pointerover" ? willBeMine(ev) : endedMine.has(ev.pointerId))) stop(ev);
}
function onCancel(ev) {
  if (!active || ev.pointerType !== "touch") return;
  pointers.delete(ev.pointerId); clearLong();
  if (pan?.id === ev.pointerId) pan = null;
  if (pinch && [...pointers.values()].filter(p => p.onBoard).length < 2) pinch = null;
}

/** A browser that sends its own right-click on a long press as well would get two: drop the second. */
function onContext(ev) {
  if (!active || !ev.isTrusted || !swallowNextContext) return;
  if (Date.now() - swallowNextContext < 800) { stop(ev); ev.preventDefault(); }
  swallowNextContext = 0;
}

const clampScale = s => {
  const { min = 0.1, max = 3 } = CONFIG.Canvas ?? {};
  return Math.max(CONFIG.Canvas?.minZoom ?? min, Math.min(CONFIG.Canvas?.maxZoom ?? max, s));
};

export function swipeTab(target, dir) {
  if (!(target instanceof Element) || target.closest(".mta-dots, .mta-boxes, input, textarea, select, .mta-wheel")) return false;
  const body = target.closest(".mta-tab-body"); if (!body) return false;
  const root = body.closest(".application.mta20"); if (!root) return false;
  const app = foundry.applications.instances.get(root.id); if (!app?.changeTab) return false;
  const tabs = [...root.querySelectorAll(".mta-tabs [data-tab]")].map(a => a.dataset.tab);
  const i = tabs.indexOf(body.dataset.tab), next = tabs[i + dir];
  if (i < 0 || !next) return false;
  app.changeTab(next, body.dataset.group ?? "primary");
  return true;
}

const onResize = () => setPhone();
const onVisible = () => keepAwake();

/** The pointer listeners go on once, at init (before Foundry makes the map); they do nothing while touch mode is off. */
function addPointerListeners() {
  window.addEventListener("pointerdown", onDown, { capture: true, passive: false });
  window.addEventListener("pointermove", onMove, { capture: true, passive: false });
  window.addEventListener("pointerup", onUp, { capture: true });
  window.addEventListener("pointercancel", onCancel, { capture: true });
  window.addEventListener("contextmenu", onContext, { capture: true });
  window.addEventListener("pointerover", onOver, { capture: true });
  window.addEventListener("pointerleave", onOver, { capture: true });
}
function addListeners() {
  listenersOn = true; active = true;
  window.addEventListener("resize", onResize);
  document.addEventListener("visibilitychange", onVisible);
}
function removeListeners() {
  listenersOn = false; active = false;
  window.removeEventListener("resize", onResize);
  document.removeEventListener("visibilitychange", onVisible);
  pointers.clear(); pinch = null; pan = null; clearLong();
}

/** Long press on a token you own: its token controls (Foundry's own long press only pings); and a guard on finishing a drag. */
function patchTokenLongPress() {
  const T = foundry.canvas.placeables.Token;
  const orig = T.prototype._onLongPress;
  if (orig?.__mta20Touch) return;
  const wrapped = function (event, origin) {
    if (touchOn() && this.isOwner && this.layer?.hud) {
      event.interactionData && (event.interactionData.cancelled = true);
      try { canvas.currentMouseManager?.cancel?.(event); } catch { /* nothing to cancel */ }
      return this.layer.hud.bind(this);
    }
    return orig.call(this, event, origin);
  };
  wrapped.__mta20Touch = true;
  T.prototype._onLongPress = wrapped;

  // Foundry v14 takes a touch lift on a token it shows as "hovered" (after a tap) for the end of a drag that never
  // began, then fails finishing it (no movement plans), and the token stays stuck mid-drag. In touch mode the
  // finish gets an empty set of plans instead, so it completes and the token is free again.
  const fin = T.prototype._finalizeDragLeft;
  if (fin && !fin.__mta20Touch) {
    const finished = function (event) {
      if (touchOn() && event) { event.interactionData ??= {}; event.interactionData.contexts ??= {}; }
      return fin.call(this, event);
    };
    finished.__mta20Touch = true;
    T.prototype._finalizeDragLeft = finished;
  }
}

/** Hooks: settings at init, the rest when the game is ready. */
export function registerTouch() {
  registerTouchSettings();
  addPointerListeners();
  // Before the map is drawn: each token binds its long-press handler when it's drawn, so a later patch would miss them.
  patchTokenLongPress();
  Hooks.once("ready", () => applyTouch());
}

/** For the tests: the gesture handlers, called with synthetic pointer events. */
export const _test = { onDown, onMove, onUp, onCancel, pointers: () => pointers, state: () => ({ pinch, pan }), listening: () => listenersOn,
  phone: v => { phoneOverride = v; setPhone(); }, locks: v => { locksOverride = v; } };
