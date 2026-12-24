/**
 * Decorative webcam frames (Foundry's A/V camera views): the Mage frame (gold on purple, gold corner brackets, the
 * character's name in the heading font) with the system's UI theme on, and a gilt oval cameo in Victorian worlds
 * (styles/mta20-ui.css, styles/mta20-victorian.css). Here: small markers on each player's frame for their character:
 * health for everyone (like the combat tracker's wound badge), Willpower and a Paradox / Straits glow for the
 * Storyteller and the character's owner. Each player can turn the markers off (System Settings).
 * Double-click a frame (or its crosshair button) to find that player's character on the map: the view pans to the
 * token and pings it for everyone.
 */
import { crossfadeLoop } from "./living-portrait.mjs";
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const S = (k, d) => { try { return game.settings.get("mta20", k); } catch { return d; } };

export function registerCameraFrames() {
  game.settings.register("mta20", "cameraMarkers", {
    name: "Mage details on webcam frames",
    hint: "Under each player's webcam: their character's health (everyone sees it), Willpower and a glow when Paradox runs high (only the Storyteller and the character's owner).",
    scope: "client", config: true, type: Boolean, default: true, onChange: () => decorate()
  });
  game.settings.register("mta20", "cameraPortraits", {
    name: "Character portraits when the camera is off",
    hint: "When a player has no camera on, their webcam frame shows their character: the living portrait if it has one (a still picture if you prefer reduced motion), otherwise the character's picture.",
    scope: "client", config: true, type: Boolean, default: true, onChange: () => decorate()
  });
  for (const h of ["renderCameraViews", "renderCameraPopout"]) Hooks.on(h, () => queue());
  Hooks.on("updateActor", actor => { if (game.users.some(u => u.active && u.character?.id === actor.id)) queue(); });
  Hooks.on("updateUser", () => queue());
  Hooks.on("openDetachedWindow", () => queue());
  // A camera sent to its own window goes back to the dock when that window is closed, and after a reload (when the
  // window is gone): otherwise Foundry keeps it "popped out" as a floating panel over the dock.
  Hooks.on("closeDetachedWindow", () => setTimeout(() => redock(), 300));
  Hooks.once("ready", () => redock(true));
}

const DETACHED_KEY = "mta20.cameraDetached";
const ours = () => { try { return new Set(JSON.parse(localStorage.getItem(DETACHED_KEY) ?? "[]")); } catch { return new Set(); } };
const saveOurs = set => localStorage.setItem(DETACHED_KEY, JSON.stringify([...set]));

/** Put back in the dock every camera this system moved to a window whose window is no longer open. */
async function redock(all = false) {
  const set = ours();
  if (!set.size || !game.webrtc?.settings) return;
  let changed = false;
  for (const id of [...set]) {
    const app = popoutFor(id);
    if (!all && app?.window?.windowId) continue;
    set.delete(id); changed = true;
    try { await game.webrtc.settings.set("client", `users.${id}.popout`, false); } catch {}
    try { await app?.close(); } catch {}
  }
  if (!changed) return;
  saveOurs(set);
  try { await ui.webrtc?.render(); } catch {}
}

let pending = false;
function queue() {
  if (pending) return; pending = true;
  requestAnimationFrame(() => { pending = false; decorate(); });
}

/** Every document a camera can be in: the main window and any detached windows (moved to another monitor). */
function documents() {
  const docs = [document];
  for (const w of foundry.applications.detached?.windows?.values?.() ?? []) if (w?.window?.document && !docs.includes(w.window.document)) docs.push(w.window.document);
  return docs;
}

/* -------------------------------------------- */
/*  Moving cameras to another monitor           */
/* -------------------------------------------- */

const wait = ms => new Promise(r => setTimeout(r, ms));
const popoutFor = userId => [...foundry.applications.instances.values()].find(a => a.constructor.name === "CameraPopout" && a.element?.querySelector?.(`[data-user="${userId}"]`));

/** Pop a user's camera out of the dock (if it's docked) and return its window: the same steps as Foundry's own button. */
async function popOut(userId) {
  let app = popoutFor(userId);
  if (app) return app;
  const user = game.users.get(userId);
  const CameraPopout = foundry.applications.apps.av?.CameraPopout;
  if (!user || !CameraPopout) return null;
  await game.webrtc.settings.set("client", `users.${userId}.popout`, true);
  app = new CameraPopout({ user });
  await app.render({ force: true });
  await ui.webrtc.render();
  return app;
}

/** One camera in its own browser window, which can be dragged to another monitor. */
async function detachCamera(userId) {
  const app = await popOut(userId);
  if (!app) return ui.notifications.warn("That camera couldn't be popped out.");
  if (app.window?.windowId) return app.window?.host?.focus?.();
  const set = ours(); set.add(userId); saveOurs(set);
  await app.detachWindow();
}

/** Every webcam in its own browser window, in one click (each can be dragged to another monitor and sized freely). */
async function detachAll() {
  const ids = game.users.filter(u => u.active).map(u => u.id)
    .filter(id => document.querySelector(`#camera-views .camera-view[data-user="${id}"]`) || popoutFor(id));
  for (const id of ids) { await detachCamera(id); await wait(300); }
}

function addButtons(view) {
  const bar = view.querySelector(".control-bar");
  if (!bar || bar.querySelector("[data-mta-detach]")) return;
  const userId = view.dataset.user;
  const mk = (icon, tip, fn, key) => {
    const b = view.ownerDocument.createElement("button");
    b.type = "button"; b.className = `av-control ui-control icon fa-solid fa-fw ${icon}`; b.dataset.mtaDetach = key;
    b.dataset.tooltip = tip; b.setAttribute("aria-label", tip);
    b.addEventListener("click", ev => { ev.preventDefault(); ev.stopPropagation(); fn(); });
    bar.append(b);
  };
  mk("fa-location-crosshairs", "Find this character on the map (or double-click the frame)", () => pingCharacter(userId), "find");
  mk("fa-up-right-from-square", "Open this camera in its own window (drag it to another monitor)", () => detachCamera(userId), "one");
  view.addEventListener("dblclick", ev => { if (ev.target.closest?.(".control-bar, button, input")) return; ev.preventDefault(); pingCharacter(userId); });
  if (userId === game.user.id) mk("fa-table-cells-large", "Every webcam in its own window (drag them to another monitor)", () => detachAll(), "all");
}

/**
 * Pan to the player's character token on the current scene and ping it (everyone sees the ping, as with Foundry's
 * own). A hidden token is found only by the Storyteller, and then only panned to: a ping would show everyone where it is.
 */
export function pingCharacter(userId) {
  const user = game.users.get(userId);
  const actor = user?.character;
  if (!actor) return ui.notifications.info(`${user?.name ?? "That player"} has no character assigned.`);
  const tok = canvas?.ready ? canvas.tokens.placeables.find(t => t.actor?.id === actor.id && (game.user.isGM || !t.document.hidden)) : null;
  if (!tok) return ui.notifications.info(`${actor.name} isn't on this map.`);
  const { x, y } = tok.center;
  canvas.animatePan({ x, y, duration: 500 });
  if (!tok.document.hidden) canvas.ping({ x, y }, { style: CONFIG.Canvas.pings.types?.PULSE ?? "pulse" });
}

/** The name a frame shows for a character: a quoted nickname ("Pip"), else the first name after any title (Dr., Lady…). */
const TITLES = /^(dr|doctor|mr|mrs|ms|miss|mx|sir|dame|lady|lord|prof|professor|rev|reverend|father|sister|brother|capt|captain|col|colonel|sgt|agent|madame|mme|herr|frau)\.?$/i;
export function frameName(name) {
  const n = String(name ?? "").trim();
  const nick = n.match(/["“”']([^"“”']{2,24})["“”']/);
  if (nick) return nick[1];
  const words = n.split(/\s+/).filter(Boolean);
  return words.find(w => !TITLES.test(w)) ?? words[0] ?? n;
}

/** Foundry labels a frame with the first word of the character's name ("Dr."): use frameName instead. */
function fixName(view, actor) {
  const first = String(actor.name).trim().split(/\s+/)[0];
  const want = frameName(actor.name);
  if (first === want) return;
  for (const el of view.querySelectorAll(".player-name strong, .player-name span")) if (el.textContent.trim() === first) el.textContent = want;
}

function decorate() {
  for (const view of documents().flatMap(d => [...d.querySelectorAll(".camera-view[data-user]")])) {
    addButtons(view);
    portrait(view);
    view.querySelector(".mta-cam-marks")?.remove();
    view.classList.remove("mta-cam-paradox", "mta-cam-paradox-high");
    const actor = game.users.get(view.dataset.user)?.character;
    if (actor) fixName(view, actor);
    if (!actor || !S("cameraMarkers", true)) continue;
    const s = actor.system ?? {};
    const mine = game.user.isGM || actor.isOwner;
    const bits = [];
    const h = s.health;
    if (h?.status) {
      const out = h.penalty <= -99;
      bits.push(`<span class="hp ${h.penalty < 0 ? "hurt" : ""}" data-tooltip="Health"><i class="fa-solid fa-heart-pulse"></i> ${esc(out ? "Out" : h.status)}${h.penalty < 0 && !out ? ` ${h.penalty}` : ""}</span>`);
    }
    if (mine && s.willpower) bits.push(`<span data-tooltip="Willpower"><i class="fa-solid fa-fire-flame-curved"></i> ${s.willpower.value}</span>`);
    const p = s.wheel?.paradox ?? 0;
    if (mine && actor.type === "mage" && p >= 5) view.classList.add(p >= 10 ? "mta-cam-paradox-high" : "mta-cam-paradox");
    if (!bits.length) continue;
    const box = view.ownerDocument.createElement("div");
    box.className = "mta-cam-marks";
    box.innerHTML = bits.join("");
    view.querySelector(".video-container")?.after(box);
  }
}

/** With the camera off, the frame shows the player's character: its living portrait loop, or its picture. */
function portrait(view) {
  const box = view.querySelector(".video-container");
  if (!box) return;
  const actor = game.users.get(view.dataset.user)?.character;
  const camOn = !!view.querySelector("video.user-camera:not([hidden])");
  const want = !camOn && actor && S("cameraPortraits", true);
  const cur = box.querySelector(".mta-cam-portrait");
  const clear = () => box.querySelectorAll(".mta-cam-portrait").forEach(e => e.remove());
  if (!want) { clear(); return; }
  const still = view.ownerDocument.defaultView.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  const loop = !still && actor.getFlag("mta20", "livePortrait")?.src;
  const src = loop || actor.img;
  if (cur?.dataset.src === src) return;
  clear();
  // The still picture underneath; a loop plays over it as two cross-fading copies, so it never jumps when it restarts.
  const el = view.ownerDocument.createElement("img");
  el.className = "mta-cam-portrait"; el.dataset.src = src; el.src = actor.img; el.alt = actor.name;
  box.append(el);
  if (loop) crossfadeLoop(el, loop, 0.8, "mta-cam-portrait-live");
}
