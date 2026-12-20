/**
 * Turn assistant: a small floating panel, while combat runs on the viewed scene, with the turn order and what
 * matters for each fighter at a glance.
 *  - Everyone: the round, who is acting now (gold) and who is next, each fighter's initiative.
 *  - The Storyteller and each character's owner also see: health and wound penalty, Willpower, Paradox (mages),
 *    defences held in reserve (dodge, block, parry, countermagick, or a desperate dodge), and the zone.
 *  - The acting character's owner sees their planned actions this turn (multiple actions: each action's dice out of
 *    the shared pool, what is rolled and what is held for defence) and can open the sheet or end the turn.
 * Hidden combatants and hidden tokens are left out for players. Collapsible; each player can turn it off
 * (System Settings → "Turn assistant"). Drag it by its header; each browser remembers where it was put, and a
 * double-click on the header puts it back.
 */
import * as Turn from "../dice/turn.mjs";
import { tokenZone } from "../zones/zones.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
let panel = null, collapsed = false, queued = false;
const S = (k, d) => { try { return game.settings.get("mta20", k); } catch { return d; } };

export function registerTurnPanel() {
  game.settings.register("mta20", "turnPanel", {
    name: "Turn assistant", hint: "A small panel during combat: turn order, who acts now and next, health, defences held in reserve and your planned actions.",
    scope: "client", config: true, type: Boolean, default: true, onChange: () => schedule()
  });
  game.settings.register("mta20", "turnPanelCollapsed", { scope: "client", config: false, type: Boolean, default: false });
  game.settings.register("mta20", "turnPanelPos", { scope: "client", config: false, type: Object, default: {} });
  window.addEventListener("resize", () => { if (panel) place(S("turnPanelPos", {})); });
  for (const h of ["createCombat", "updateCombat", "deleteCombat", "combatStart", "createCombatant", "updateCombatant", "deleteCombatant", "canvasReady", "updateToken", "mta20TurnPlan"]) Hooks.on(h, schedule);
  Hooks.on("updateActor", (actor, changes) => { if (activeCombat()?.combatants.some(c => c.actorId === actor.id)) schedule(); });
  Hooks.once("ready", () => { collapsed = !!S("turnPanelCollapsed", false); schedule(); });
}

/** Redraw at most once per frame. */
function schedule() { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; draw(); }); }

const activeCombat = () => game.combats?.find(c => c.started && (!c.scene || c.scene.id === canvas?.scene?.id)) ?? null;

function draw() {
  const combat = activeCombat();
  if (!combat || !S("turnPanel", true)) { panel?.remove(); panel = null; return; }
  if (!panel) {
    panel = document.createElement("section");
    panel.id = "mta-turn-panel"; panel.className = "mta20";
    document.body.append(panel);
    makeDraggable(panel);
    place(S("turnPanelPos", {}));
  }
  const gm = game.user.isGM;
  const turns = combat.turns.filter(c => gm || (!c.hidden && !c.token?.hidden));
  const cur = combat.combatant, idx = turns.findIndex(c => c.id === cur?.id);
  const next = turns.length > 1 ? turns[(idx + 1) % turns.length] : null;
  panel.classList.toggle("collapsed", collapsed);
  const head = `<header><a data-tp="toggle" data-tooltip="${collapsed ? "Show" : "Hide"} the turn assistant"><i class="fa-solid fa-chevron-${collapsed ? "down" : "up"}"></i></a>
    <b>Round ${combat.round}</b>${cur ? `<span class="now">${esc(cur.name)}</span>` : ""}</header>`;
  if (collapsed) { panel.innerHTML = head; return wire(combat); }
  const rows = turns.map(c => row(c, c.id === cur?.id, c.id === next?.id)).join("");
  panel.innerHTML = `${head}<ol>${rows}</ol>${mine(combat, cur)}`;
  wire(combat);
}

function row(c, now, isNext) {
  const a = c.actor, see = game.user.isGM || a?.isOwner;
  const s = a?.system ?? {};
  const bits = [];
  if (see && a) {
    const h = s.health;
    if (h) bits.push(`<span class="hp ${h.penalty < 0 ? "hurt" : ""}" data-tooltip="Health">${esc(h.status ?? "")}${h.penalty < 0 && h.penalty > -99 ? ` <b>${h.penalty}</b>` : ""}</span>`);
    if (s.willpower) bits.push(`<span data-tooltip="Willpower"><i class="fa-solid fa-fire-flame-curved"></i> ${s.willpower.value}</span>`);
    if (a.type === "mage" && s.wheel) bits.push(`<span class="${s.wheel.paradox >= 10 ? "px high" : s.wheel.paradox >= 5 ? "px" : ""}" data-tooltip="Paradox"><i class="fa-solid fa-burst"></i> ${s.wheel.paradox}</span>`);
    const def = a.flags?.mta20?.defence ?? {};
    const held = (def.reserved ?? []).map(r => `${Turn.DEFENCES[r.type]?.label ?? r.type} ${r.dice}`);
    if (def.desperate) held.push(`desperate dodge ${def.desperate}`);
    if (held.length) bits.push(`<span class="def" data-tooltip="Defences held in reserve"><i class="fa-solid fa-shield-halved"></i> ${esc(held.join(", "))}</span>`);
    const z = c.token ? tokenZone(c.token) : null;
    if (z?.name) bits.push(`<span data-tooltip="Zone"><i class="fa-solid fa-location-dot"></i> ${esc(z.name)}</span>`);
  }
  return `<li class="${now ? "now" : ""} ${isNext ? "next" : ""} ${c.defeated ? "down" : ""}" data-cid="${c.id}">
    <img src="${esc(c.img ?? a?.img ?? "icons/svg/mystery-man.svg")}" alt=""/>
    <div class="who"><div class="nm">${now ? `<i class="fa-solid fa-play"></i> ` : isNext ? `<small>next</small> ` : ""}${esc(c.name)}<span class="ini">${c.initiative ?? "–"}</span></div>
    ${bits.length ? `<div class="bits">${bits.join("")}</div>` : ""}</div></li>`;
}

/** The acting character's plan, for its owner: actions, dice, what is held for defence; open the sheet, end the turn. */
function mine(combat, cur) {
  const a = cur?.actor;
  if (!a?.isOwner || (!game.user.isGM && !a.hasPlayerOwner)) return "";
  const v = Turn.view(a);
  const acts = v.active ? `<div class="plan"><div class="ph">Planned this turn${v.desperate ? " (desperate defence)" : ""}: <b>${v.used}</b> of <b>${v.pool}</b> dice${v.poolModText ? ` (${v.poolModText})` : ""}</div>
      <ul>${v.actions.map(x => `<li class="${x.rolled ? "done" : ""}">${x.n}. ${esc(x.label)} <b>${x.extra ? "free" : `${x.dice}d`}</b>${x.defence ? " <i>held</i>" : ""}${x.rolled ? ` <i class="fa-solid fa-check"></i>${x.result != null && typeof x.result !== "object" ? ` ${esc(x.result)}` : ""}` : ""}</li>`).join("") || "<li><i>Nothing planned yet.</i></li>"}</ul></div>`
    : `<p class="hint">One action, or switch the sheet to <b>Multiple actions</b> to split the pool.</p>`;
  return `<div class="mine">${acts}<div class="btns"><a data-tp="sheet"><i class="fa-solid fa-user"></i> Sheet</a>${combat.combatant?.isOwner || game.user.isGM ? `<a data-tp="end"><i class="fa-solid fa-forward-step"></i> End turn</a>` : ""}</div></div>`;
}

function wire(combat) {
  panel.querySelectorAll("[data-tp]").forEach(el => el.addEventListener("click", async ev => {
    ev.preventDefault();
    const what = el.dataset.tp;
    if (what === "toggle") { collapsed = !collapsed; await game.settings.set("mta20", "turnPanelCollapsed", collapsed); return draw(); }
    if (what === "sheet") return combat.combatant?.actor?.sheet.render(true);
    if (what === "end") return combat.nextTurn();
  }));
  panel.querySelectorAll("li[data-cid]").forEach(li => li.addEventListener("click", () => {
    const t = combat.combatants.get(li.dataset.cid)?.token?.object;
    if (t?.visible) canvas.animatePan({ x: t.center.x, y: t.center.y, duration: 250 });
  }));
}

/** Put the panel at a saved spot (kept inside the window), or back in its default corner. */
function place(pos) {
  if (!panel) return;
  if (!Number.isFinite(pos?.left) || !Number.isFinite(pos?.top)) { panel.style.left = panel.style.top = ""; return; }
  const w = panel.offsetWidth || 300, h = panel.querySelector("header")?.offsetHeight || 30;
  panel.style.left = `${Math.round(Math.min(Math.max(0, pos.left), innerWidth - w))}px`;
  panel.style.top = `${Math.round(Math.min(Math.max(0, pos.top), innerHeight - h))}px`;
}

/** Drag by the header (not its buttons); double-click the header to reset. The panel's content is redrawn often, so
 * the listeners sit on the panel itself. */
function makeDraggable(el) {
  el.addEventListener("pointerdown", ev => {
    if (ev.button !== 0 || !ev.target.closest("header") || ev.target.closest("a, button")) return;
    ev.preventDefault();
    const r = el.getBoundingClientRect(), dx = ev.clientX - r.left, dy = ev.clientY - r.top;
    el.classList.add("dragging");
    el.setPointerCapture(ev.pointerId);
    const move = e => place({ left: e.clientX - dx, top: e.clientY - dy });
    const up = () => {
      el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up);
      el.classList.remove("dragging");
      const b = el.getBoundingClientRect();
      game.settings.set("mta20", "turnPanelPos", { left: Math.round(b.left), top: Math.round(b.top) });
    };
    el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
  });
  el.addEventListener("dblclick", ev => {
    if (!ev.target.closest("header") || ev.target.closest("a, button")) return;
    game.settings.set("mta20", "turnPanelPos", {}); place({});
  });
}
