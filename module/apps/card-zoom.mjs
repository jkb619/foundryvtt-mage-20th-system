/**
 * Card zoom: rest the cursor on a card or picture for half a second to see it large; it goes away when the cursor leaves.
 * On touch screens (no hover) a quick tap shows it at once and the next tap hides it (a scroll or a long press doesn't).
 *
 * Works on, most specific first:
 *  - anything marked with data-mta-zoom (Tarot table cards, the querent, Tarot chips in chat and saved spreads);
 *  - any picture inside a chat message that is shown smaller than its real size: Tarot chips from older messages,
 *    item cards, roll-table results, handouts posted by modules. Speaker portraits in message headers are left alone;
 *  - any chat message itself: a larger, easier-to-read copy appears beside the chat panel.
 * Each player chooses how much of this they want with the "chatZoom" client setting (all / pictures / off).
 */
import { onEveryDocument } from "../detached.mjs";

const DELAY = 500;          // ms the cursor must rest on a card
const CHAT_IMG = ".chat-message img";
const SKIP = ".message-header img, .mta-card-head img, .mta-die, img.mta-glyph";
let box = null, timer = null, current = null;
const TAP_MOVE = 10, TAP_MS = 450;   // a touch that moves less than this, and lifts sooner, is a tap
/** The window the zoom shows in (the main page, or a detached window). */
let win = window;
const mode = () => { try { return game.settings.get("mta20", "chatZoom"); } catch { return "all"; } };

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));

/** Attributes that give an element the large preview. */
export function zoomAttrs(src, caption, reversed) {
  return `data-mta-zoom="${esc(src)}" data-mta-zoom-caption="${esc(caption)}"${reversed ? ' data-mta-zoom-rev="1"' : ""}`;
}

/** The zoomable element under an event target, if any. */
function zoomTarget(el) {
  if (!el?.closest) return null;
  const marked = el.closest("[data-mta-zoom]");
  const inChat = !!el.closest(".chat-message");
  const m = mode();
  if (marked) return inChat && m === "off" ? null : marked;   // the Tarot table always previews
  if (!inChat || m === "off") return null;
  const img = el.closest(CHAT_IMG);
  // Pictures shown noticeably smaller than they really are.
  if (img && !img.matches(SKIP) && img.complete && img.naturalWidth) {
    const r = img.getBoundingClientRect();
    if (r.width >= 24 && img.naturalWidth >= r.width * 1.3) return img;
  }
  if (m !== "all") return null;
  // The message itself, except while the cursor is on something you click or type in.
  if (el.closest("button, a, input, select, textarea, [data-action], [data-mta-action], .message-delete, .message-controls")) return null;
  return el.closest(".chat-message");
}

/** Picture, caption and orientation for a zoomable element. */
function describe(t) {
  if (t.matches(".chat-message")) return { message: true };
  if (t.dataset.mtaZoom) return { src: t.dataset.mtaZoom, caption: t.dataset.mtaZoomCaption ?? "", rev: t.dataset.mtaZoomRev === "1",
    w: 0, h: 0 };
  const chip = t.closest(".mta-tarot-chip");
  const caption = chip ? chip.querySelector("span")?.textContent ?? "" : (t.alt || t.title || "");
  return { src: t.currentSrc || t.src, caption, rev: !!chip?.classList.contains("rev"), w: t.naturalWidth, h: t.naturalHeight };
}

export function hideZoom() {
  clearTimeout(timer); timer = null; current = null;
  box?.classList.remove("show");
}

/** The per-player setting, registered at init. */
export function registerCardZoomSetting() {
  game.settings.register("mta20", "chatZoom", {
    name: "MTA20.Settings.chatZoom.Name",
    hint: "MTA20.Settings.chatZoom.Hint",
    scope: "client", config: true, type: String, default: "all",
    choices: { all: "MTA20.Settings.chatZoom.Choices.all", pictures: "MTA20.Settings.chatZoom.Choices.pictures", off: "MTA20.Settings.chatZoom.Choices.off" },
    onChange: () => hideZoom()
  });
}

/** A larger copy of a whole chat message, beside the chat panel. */
function showMessage(t) {
  const copy = t.cloneNode(true);
  copy.querySelectorAll("[id]").forEach(e => e.removeAttribute("id"));
  copy.classList.remove("collapsed");
  box.classList.add("message");
  box.replaceChildren(Object.assign(document.createElement("ol"), { className: "chat-log mta-zoom-msg" }));
  box.firstChild.append(copy);
  const scale = 1.5, baseW = Math.max(260, t.getBoundingClientRect().width);
  const w = Math.min(Math.round(baseW * scale), Math.round(win.innerWidth * 0.6));
  box.style.setProperty("--zw", `${w}px`); box.style.setProperty("--zscale", scale);
  box.style.maxHeight = `${Math.round(win.innerHeight * 0.85)}px`;
  box.style.left = "0px"; box.style.top = "0px"; box.classList.add("measuring");
  const r = t.getBoundingClientRect(), bh = Math.min(box.offsetHeight, win.innerHeight * 0.85), gap = 14;
  box.classList.remove("measuring");
  // The chat panel is usually on the right, so open to the left of the message (or the right if there is no room).
  let left = r.left - gap - w;
  if (left < 8) left = Math.min(r.right + gap, win.innerWidth - w - 8);
  const top = Math.max(8, Math.min(r.top, win.innerHeight - bh - 8));
  box.style.left = `${Math.max(8, left)}px`; box.style.top = `${top}px`;
  box.classList.add("show");
  current = t;
}

function show(t) {
  if (!t.isConnected) return;
  const d = describe(t);
  box ??= document.createElement("div");
  box.className = "mta20 mta-card-zoom";
  box.style.maxHeight = "";
  // In the card's own window: the main page, or a window detached to another monitor.
  const doc = t.ownerDocument ?? document;
  if (!box.isConnected || box.ownerDocument !== doc) doc.body.append(box);
  win = doc.defaultView ?? window;
  if (d.message) return showMessage(t);
  box.innerHTML = '<img alt=""/><div class="cap"></div>';
  const img = box.querySelector("img");
  img.src = d.src;
  img.classList.toggle("rev", d.rev);
  const cap = box.querySelector(".cap");
  cap.textContent = d.caption; cap.hidden = !d.caption;
  // Tarot cards: about 2.5 times the table card. Other pictures keep their shape, within most of the screen.
  const maxH = Math.min(d.w ? 480 : 360, Math.round(win.innerHeight * 0.8) - 40), maxW = Math.min(560, Math.round(win.innerWidth * 0.9) - 20);
  const ratio = d.w && d.h ? d.w / d.h : 0.6;
  let h = Math.min(maxH, d.h || maxH), w = Math.round(h * ratio);
  if (w > maxW) { w = maxW; h = Math.round(w / ratio); }
  box.style.setProperty("--zw", `${w}px`); box.style.setProperty("--zh", `${h}px`);
  const r = t.getBoundingClientRect(), gap = 14, boxH = h + (d.caption ? 34 : 14);
  let left = r.right + gap;
  if (left + w > win.innerWidth - 8) left = r.left - gap - w;
  left = Math.max(8, Math.min(left, win.innerWidth - w - 8));
  const top = Math.max(8, Math.min(r.top + r.height / 2 - boxH / 2, win.innerHeight - boxH - 8));
  box.style.left = `${left}px`; box.style.top = `${top}px`;
  box.classList.add("show");
  current = t;
}

/** Document-wide listeners, set up once at init. */
export function registerCardZoom() {
  let touch = false, press = null;
  // Touch: a quick tap shows the card (no hover delay) and a second tap on it hides it. Decided when the finger lifts, so
  // a scroll through the chat or a long press (a right-click) never zooms a card.
  onEveryDocument("pointerdown", ev => {
    touch = ev.pointerType === "touch" || ev.pointerType === "pen";
    if (!touch) return hideZoom();
    const t = zoomTarget(ev.target);
    press = { t, x: ev.clientX, y: ev.clientY, at: ev.timeStamp };
    if (current && t !== current) hideZoom();
  }, { capture: true, passive: true });
  onEveryDocument("pointerup", ev => {
    const p = press; press = null;
    if (!p || !(ev.pointerType === "touch" || ev.pointerType === "pen")) return;
    if (Math.hypot(ev.clientX - p.x, ev.clientY - p.y) > TAP_MOVE || ev.timeStamp - p.at > TAP_MS) return;
    if (p.t && p.t === current && box?.classList.contains("show")) return hideZoom();
    hideZoom();
    if (p.t) show(p.t);
  }, { capture: true, passive: true });
  onEveryDocument("pointercancel", () => { press = null; }, { capture: true, passive: true });
  onEveryDocument("mouseover", ev => {
    if (touch) return;   // browsers fake a mouseover after a tap; the tap already handled it
    const t = zoomTarget(ev.target);
    if (t && t === current) return;
    hideZoom();
    if (!t) return;
    current = t;
    timer = setTimeout(() => { if (current === t) show(t); }, DELAY);
  });
  onEveryDocument("mouseout", ev => {
    if (touch || !current) return;
    if (ev.relatedTarget && current.contains(ev.relatedTarget)) return;
    if (ev.target === current || current.contains(ev.target)) hideZoom();
  });
  onEveryDocument("mousemove", ev => { if (ev.movementX || ev.movementY) touch = false; }, { passive: true });
  for (const type of ["wheel", "keydown"]) onEveryDocument(type, hideZoom, { capture: true, passive: true });
}
