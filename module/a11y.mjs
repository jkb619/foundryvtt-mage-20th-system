/**
 * Accessibility for every mta20 window and chat card, applied after each render:
 *
 *  - Dot and box ratings become one keyboard slider each ("Forces 3 of 5"): Tab to it, then the arrow keys
 *    (or Home / End) set the rating and Enter or Space adds one, stopping at the top. The single dots are hidden
 *    from screen readers; the row speaks for them. Focus comes back to the same row after the sheet redraws.
 *  - Icon-only controls get a spoken name (their tooltip, else their title), and links that act as buttons
 *    become focusable buttons that Enter and Space press.
 *  - Images with no alt text get an empty one (decorative) or their title; windows get their title as a name.
 *  - Chat dice say what they are ("8, success"), not only by colour.
 *
 * Templates carry their own aria-labels where they can (the smoke test checks them); this fills the gaps left
 * by markup built in code.
 */
import { t } from "./i18n.mjs";

const wired = new WeakSet();
let pendingFocus = null; // { root id, data-path } of the slider the keyboard just changed

const textOf = (el) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();
const humanize = (s) => String(s ?? "").split(".").filter(p => !/^(system|value|items|\d+|[a-zA-Z0-9]{16})$/.test(p)).pop()
  ?.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, c => c.toUpperCase()) ?? "";
const tip = (el) => {
  const raw = el.dataset?.tooltip || el.getAttribute("title") || "";
  if (!raw || raw.trim().startsWith("<")) return "";
  return raw.startsWith("MTA20.") ? t(raw) : raw;
};

/** The name a dot row is read with: its own label, else the row's name, else its data path. */
function dotLabel(row) {
  if (row.dataset.label) return row.dataset.label;
  const own = row.getAttribute("aria-label");
  if (own && !row.dataset.mtaAuto) return own;
  let host = row.parentElement;
  for (let i = 0; host && i < 3; i++, host = host.parentElement) {
    const name = host.querySelector(".mta-trait-name, .mta-sphere-name, .mta-name-label, label > span, h4, h3, strong, .mta-label");
    if (name && !row.contains(name) && textOf(name)) return textOf(name);
    const direct = [...host.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent.trim()).join(" ").trim();
    if (direct) return direct;
  }
  return humanize(row.dataset.path);
}

function rowState(row) {
  const parts = [...row.querySelectorAll(".mta-dot, .mta-box:not(.off)")];
  return { parts, value: row.querySelectorAll(".mta-dot.on, .mta-box.on:not(.off)").length, max: parts.length, min: Number(row.dataset.min ?? 0) };
}

function labelSlider(row) {
  const { parts, value, max, min } = rowState(row);
  if (!max) return;
  const label = dotLabel(row);
  row.setAttribute("role", "slider");
  row.tabIndex = 0;
  row.dataset.mtaAuto = "1";
  row.setAttribute("aria-label", label);
  row.setAttribute("aria-valuemin", String(min));
  row.setAttribute("aria-valuemax", String(max));
  row.setAttribute("aria-valuenow", String(value));
  row.setAttribute("aria-valuetext", t("MTA20.A11y.DotValue", { label, value, max }));
  if (!parts[0]?.dataset.action) row.setAttribute("aria-readonly", "true");
  for (const p of parts) p.setAttribute("aria-hidden", "true");
}

/** Move a slider to a new rating by pressing the dot the mouse would. */
function setSlider(row, target, rootId) {
  const { parts, value, max, min } = rowState(row);
  target = Math.max(min, Math.min(max, target));
  if (target === value || !parts.length) return;
  pendingFocus = { rootId, path: row.dataset.path };
  if (target >= 1) return parts[target - 1].click();
  // Down to nothing: pressing the only lit dot clears it; otherwise the sheets clear a row on right-click.
  if (value === 1) return parts[0].click();
  row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
}

function onKey(ev, root) {
  const el = ev.target;
  if (!(el instanceof HTMLElement)) return;
  if (el.getAttribute("role") === "slider" && el.matches(".mta-dots, .mta-boxes")) {
    const { value, max, min } = rowState(el);
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[ev.key];
    let target = null;
    if (step) target = value + step;
    else if (ev.key === "Home") target = min;
    else if (ev.key === "End") target = max;
    else if (ev.key === "Enter" || ev.key === " ") target = Math.min(max, value + 1);   // stops at the top: lowering is the arrows and Home
    if (target === null) return;
    ev.preventDefault(); ev.stopPropagation();
    return setSlider(el, target, root.id);
  }
  if ((ev.key === "Enter" || ev.key === " ") && el.getAttribute("role") === "button" && !el.matches("button, input, textarea, select")) {
    ev.preventDefault();
    el.click();
  }
}

/** Apply everything above to one rendered element (a window or a chat message). */
export function enhance(root, { title } = {}) {
  if (!(root instanceof HTMLElement)) return;
  if (title && !root.getAttribute("aria-label") && !root.getAttribute("aria-labelledby")) root.setAttribute("aria-label", title);

  for (const row of root.querySelectorAll(".mta-dots, .mta-boxes")) labelSlider(row);

  // Controls that are only an icon, and links used as buttons.
  for (const el of root.querySelectorAll("a[data-action], a[data-reference], span[data-action], i[data-action], a.rollable, a.mta-ref-inline, .mta-wbox")) {
    if (el.closest(".mta-dots, .mta-boxes")) continue;
    if (el.tagName === "A" && !el.hasAttribute("href")) {
      if (!el.hasAttribute("role")) el.setAttribute("role", "button");
      if (!el.hasAttribute("tabindex")) el.tabIndex = 0;
    } else if (el.tagName !== "A" && el.tagName !== "BUTTON" && !el.hasAttribute("tabindex")) {
      el.setAttribute("role", "button"); el.tabIndex = 0;
    }
    if (!el.getAttribute("aria-label") && !textOf(el)) {
      const name = el.classList.contains("mta-wbox") ? wheelBoxLabel(el) : (tip(el) || humanize(el.dataset.action || el.dataset.reference));
      if (name) el.setAttribute("aria-label", name);
    }
  }
  for (const b of root.querySelectorAll("button")) {
    if (!b.getAttribute("aria-label") && !textOf(b)) { const name = tip(b); if (name) b.setAttribute("aria-label", name); }
  }
  for (const i of root.querySelectorAll("i.fa-solid, i.fa-regular, i.fas, i.far")) if (!i.hasAttribute("aria-hidden")) i.setAttribute("aria-hidden", "true");

  // Images: decorative unless they have a title to say.
  for (const img of root.querySelectorAll("img:not([alt])")) img.setAttribute("alt", img.getAttribute("title") ?? "");

  // Dice: the number and what it means, not only the colour.
  for (const d of root.querySelectorAll(".mta-die:not([aria-label])")) {
    const kind = d.classList.contains("one") ? t("MTA20.A11y.DieOne")
      : d.classList.contains("ten") ? t("MTA20.A11y.DieTen")
      : d.classList.contains("hit") ? t("MTA20.A11y.DieHit")
      : d.classList.contains("auto") ? t("MTA20.A11y.DieAuto") : t("MTA20.A11y.DieMiss");
    d.setAttribute("aria-label", `${textOf(d)}, ${kind}`);
  }
  const dice = root.querySelector(".mta-dice");
  if (dice && !dice.hasAttribute("role")) { dice.setAttribute("role", "group"); dice.setAttribute("aria-label", t("MTA20.A11y.Dice")); }

  if (!wired.has(root)) {
    wired.add(root);
    root.addEventListener("keydown", ev => onKey(ev, root));
  }
  if (pendingFocus && pendingFocus.rootId === root.id) {
    const again = [...root.querySelectorAll(".mta-dots[data-path], .mta-boxes[data-path]")].find(r => r.dataset.path === pendingFocus.path);
    if (again) { again.focus({ preventScroll: true }); pendingFocus = null; }
  }
}

function wheelBoxLabel(el) {
  const n = Number(el.dataset.index ?? 0) + 1;
  const what = el.classList.contains("q") ? t("MTA20.A11y.WheelQuint")
    : (el.classList.contains("p") || el.classList.contains("pp")) ? t("MTA20.A11y.WheelParadox") : t("MTA20.A11y.WheelEmpty");
  return t("MTA20.A11y.WheelBox", { n, what });
}

export function registerA11y() {
  Hooks.on("renderApplicationV2", (app, element) => {
    const el = element instanceof HTMLElement ? element : app.element;
    if (!el?.classList?.contains("mta20")) return;
    try { enhance(el, { title: app.title }); } catch (err) { console.warn("mta20 | accessibility pass failed", err); }
  });
  Hooks.on("renderChatMessageHTML", (message, html) => {
    if (!html?.querySelector?.(".mta-card, .mta-die")) return;
    try { enhance(html); } catch (err) { console.warn("mta20 | accessibility pass failed", err); }
  });
}
