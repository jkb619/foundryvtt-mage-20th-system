/**
 * Tarot reveal for the table: the Storyteller's spread appears face down over every player's screen, laid out as in
 * the reader, and the cards turn over one at a time with a soft card sound, each showing its position and name
 * (reversed cards land upside down). When the last card is up, the AI's interpretation appears and, with Voice set up,
 * is read aloud in the narrator's voice for everyone.
 * Sent over the system socket so everyone sees the same timeline. Click or Escape closes it (only for that player).
 * No strobing; with reduced motion the cards fade instead of flipping.
 */
import { fromGM, localSrc } from "../socket-guard.mjs";
import { t } from "../i18n.mjs";

const SOCKET = "system.mta20";
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));

export function registerTarotReveal() {
  Hooks.once("ready", () => game.socket.on(SOCKET, (msg, sender) => onReveal(msg, sender)));
}

/** A reveal from the socket: only the Storyteller's is shown (a player's is ignored, with a warning), and only local art. */
export function onReveal(msg, sender) {
  if (msg?.action !== "tarot-reveal") return false;
  if (!fromGM(sender)) { console.warn(`mta20 | tarot reveal ignored: sent by ${game.users.get(sender)?.name ?? "an unknown user"}, not the Storyteller`); return false; }
  if (![msg.back, msg.audio, ...(msg.cards ?? []).map(c => c?.src)].every(s => s == null || s === "" || localSrc(s))) return false;
  show(msg);
  return true;
}

/** Send a reveal to everyone (and show it here). */
export function revealToTable(data) {
  game.socket.emit(SOCKET, { action: "tarot-reveal", ...data });
  show(data);
}

/**
 * Show a reveal: { title, back, cards: [{src, name, label, reversed, x, y}], size: [w, h] (in card cells),
 * reading: {title, text} or null, audio: src or null, interval (ms) }.
 */
export function show({ title = t("MTA20.Tarot.Title"), back, cards = [], size = [3.8, 1.2], reading = null, audio = null, interval = 1500 } = {}) {
  document.getElementById("mta-tarot-reveal")?.remove();
  const still = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  // Card cells sized to fit about 80% of the window.
  const cw = Math.min((window.innerWidth * 0.8) / Math.max(1, size[0]), (window.innerHeight * 0.58) / Math.max(1, size[1] * 1.6), 190);
  const ch = cw * 1.6;
  const el = document.createElement("div");
  el.id = "mta-tarot-reveal"; el.className = `mta20 ${still ? "still" : ""}`;
  el.innerHTML = `<h2>${esc(title)}</h2>
    <div class="spread" style="width:${Math.round(size[0] * cw)}px;height:${Math.round(size[1] * ch)}px">
      ${cards.map((c, i) => `<div class="card ${c.reversed ? "rev" : ""}" data-i="${i}" style="left:${Math.round(c.x * cw)}px;top:${Math.round(c.y * ch)}px;width:${Math.round(cw * 0.86)}px;height:${Math.round(cw * 0.86 * 1.6)}px">
        <div class="inner"><img class="back" src="${esc(back)}" alt=""/><img class="front" src="${esc(c.src)}" alt="${esc(c.name)}"/></div>
        <div class="cap"><b>${esc(c.label)}</b><span>${esc(c.reversed ? t("MTA20.Tarot.Reversed", { name: c.name }) : c.name)}</span></div></div>`).join("")}
    </div>
    <div class="reading"></div>
    <div class="mta-mood-hint">${t("MTA20.Tarot.ClickToClose")}</div>`;
  let audioEl = null;
  const close = () => { el.remove(); audioEl?.pause(); document.removeEventListener("keydown", onKey, true); };
  // Escape closes the reveal only (not also Foundry's main menu).
  const onKey = ev => { if (ev.key === "Escape") { ev.preventDefault(); ev.stopImmediatePropagation(); close(); } };
  el.addEventListener("click", close);
  document.addEventListener("keydown", onKey, true);
  document.body.append(el);
  const timers = [];
  cards.forEach((c, i) => timers.push(setTimeout(() => {
    if (!el.isConnected) return;
    el.querySelector(`.card[data-i="${i}"]`)?.classList.add("up");
    flipSound();
  }, 1200 + i * interval)));
  const end = 1200 + cards.length * interval + 500;
  timers.push(setTimeout(() => {
    if (!el.isConnected || !reading?.text) return;
    const box = el.querySelector(".reading");
    box.innerHTML = `${reading.title ? `<h3>${esc(reading.title)}</h3>` : ""}${String(reading.text).split(/\n{2,}/).map(p => `<p>${esc(p.trim())}</p>`).join("")}`;
    box.classList.add("shown");
    if (audio) {
      audioEl = new Audio(audio);
      try { audioEl.volume = Math.max(0.2, game.settings.get("core", "globalInterfaceVolume") ?? 0.9); } catch { /* default */ }
      audioEl.play().catch(() => {});
    }
  }, end));
}

/** A soft card turn: a short filtered whoosh and a light tap. */
function flipSound() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const len = Math.floor(ctx.sampleRate * 0.22), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) { const t = i / len; d[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * t) ** 2 * 0.8 + (i < 400 ? Math.sin(i / 6) * (1 - i / 400) * 0.6 : 0); }
    const src = ctx.createBufferSource(); src.buffer = buf;
    const f = ctx.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = 2400; f.Q.value = 0.8;
    const g = ctx.createGain();
    let vol = 0.35; try { vol *= game.settings.get("core", "globalInterfaceVolume") ?? 1; } catch { /* default */ }
    g.gain.value = vol;
    src.connect(f).connect(g).connect(ctx.destination); src.start();
    src.onended = () => ctx.close();
  } catch { /* no audio */ }
}
