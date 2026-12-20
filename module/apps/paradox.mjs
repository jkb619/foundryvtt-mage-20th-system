/**
 * Paradox that remembers and dramatises itself.
 *
 *  - Nudges: when a mage's Paradox reaches the world threshold (Paradox nudge at, default 10; 0 turns it off), or a
 *    vulgar casting botches, the Storyteller gets a whispered card with Roll Backlash.
 *  - Backlash cards (Storyteller): "Describe backlash" asks the AI for a backlash that echoes the magick that caused
 *    it, at the tier rolled (M20 pp. 548-551); it is posted as a narration card (Read aloud and Generate video work on
 *    it). "Paradox spirit" picks a fitting Paradox spirit from the compendiums (or the world), imports it and places
 *    its token, hidden, beside the mage, then opens its Talk window.
 *  - The Reality Ledger keeps a "Consensus watch": every witnessed vulgar casting (Sleepers present) is recorded as
 *    something the Technocracy may notice.
 *  - Glitch: a botched vulgar casting, or a backlash, makes every player's screen glitch for a moment (colour split,
 *    static, a burst of noise). Each player can turn it off (System Settings), and it stays still for anyone whose
 *    system asks for reduced motion.
 * Fed by the hooks "mta20Cast" and "mta20Backlash" from dice/rolls.mjs.
 */
import { generateStructured, aiReady, AiError } from "../ai/providers.mjs";

const SOCKET = "system.mta20";
const S = k => { try { return game.settings.get("mta20", k); } catch { return null; } };
const plain = html => { const d = document.createElement("div"); d.innerHTML = html ?? ""; return d.textContent.replace(/\s+/g, " ").trim(); };
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));

export function registerParadox() {
  game.settings.register("mta20", "paradoxNudgeAt", {
    name: "Paradox nudge at", hint: "When a mage's Paradox reaches this many points, the Storyteller gets a whispered reminder to call for a backlash. 0 turns it off.",
    scope: "world", config: true, type: Number, default: 10, range: { min: 0, max: 20, step: 1 }
  });
  game.settings.register("mta20", "paradoxGlitch", {
    name: "Paradox glitch effect", hint: "A botched vulgar casting or a Paradox backlash makes the screen glitch for a moment. Turn it off if flashing effects bother you (this computer only).",
    scope: "client", config: true, type: Boolean, default: true
  });
  game.settings.register("mta20", "realityNotices", { scope: "world", config: false, type: Array, default: [] });

  Hooks.on("mta20Cast", onCast);
  Hooks.on("mta20Backlash", onBacklash);
  Hooks.on("renderChatMessageHTML", decorateBacklash);
  Hooks.once("ready", () => game.socket.on(SOCKET, msg => {
    if (msg?.action === "paradox-glitch") glitch(msg.strength);
    if (msg?.action === "paradox-notice" && game.user === game.users.activeGM) addNotice(msg.entry);
  }));
}

/* -------------------------------------------- */
/*  After a casting                             */
/* -------------------------------------------- */

async function onCast({ actor, message, style, outcome, gained, title, sphereText, witnesses }) {
  const vulgar = style === "vulgar" || style === "witnessed";
  if (outcome === "botch" && vulgar) shareGlitch(style === "witnessed" ? 2 : 1);
  if (style === "witnessed" && outcome !== "failure") {
    const entry = { t: Date.now(), actor: actor.name, effect: title, spheres: sphereText, witnesses: witnesses || "Sleepers",
      scene: canvas?.scene?.navName || canvas?.scene?.name || "", botch: outcome === "botch", msg: message?.id ?? null };
    if (game.user.isGM) await addNotice(entry); else game.socket.emit(SOCKET, { action: "paradox-notice", entry });
  }
  await maybeNudge(actor, { botch: outcome === "botch" && vulgar, gained });
}

/** Whisper the Storyteller a reminder when Paradox crosses the threshold (once per crossing) or after a vulgar botch. */
async function maybeNudge(actor, { botch = false, gained = 0 } = {}) {
  const at = Number(S("paradoxNudgeAt")) || 0;
  const pool = actor.system?.wheel?.paradox ?? 0;
  const crossed = at > 0 && pool >= at && pool - gained < at;
  if (!crossed && !botch) return;
  if (gained >= 5 && !botch) return;   // the casting card already offers Roll Backlash (five or more in one stroke)
  const why = botch ? `${esc(actor.name)}'s vulgar magick botched` : `${esc(actor.name)}'s Paradox has reached ${pool}`;
  await ChatMessage.implementation.create({
    speaker: { alias: "Paradox" },
    whisper: ChatMessage.implementation.getWhisperRecipients("GM").map(u => u.id),
    content: `<div class="mta-card mta-paradox-nudge"><h3><i class="fa-solid fa-burst"></i> Reality pushes back</h3>
      <p>${why} (Paradox ${pool}${actor.system.wheel?.permanent ? `, ${actor.system.wheel.permanent} permanent` : ""}).
      ${pool >= 10 ? "At 10 or more, a Quiet becomes a risk (M20 p. 551)." : "The Storyteller may call for a backlash now or let it build (M20 p. 548)."}</p>
      <div class="mta-card-buttons"><button type="button" class="mta-chat-btn" data-mta-action="backlash" data-actor="${actor.uuid}"><i class="fa-solid fa-burst"></i> Roll Backlash</button></div></div>`,
    flags: { mta20: { kind: "paradox-nudge" } }
  });
}

/* -------------------------------------------- */
/*  Consensus watch (Reality Ledger)            */
/* -------------------------------------------- */

export async function addNotice(entry) {
  const list = [...(S("realityNotices") ?? []), entry].slice(-50);
  await game.settings.set("mta20", "realityNotices", list);
}
export async function removeNotice(t) {
  await game.settings.set("mta20", "realityNotices", (S("realityNotices") ?? []).filter(e => e.t !== Number(t)));
}
export function notices() {
  return [...(S("realityNotices") ?? [])].reverse().map(e => ({ ...e, when: new Date(e.t).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) }));
}

/* -------------------------------------------- */
/*  Backlash: glitch, AI description, spirits   */
/* -------------------------------------------- */

function onBacklash({ successes, botch }) {
  if (!botch && successes > 0) shareGlitch(successes >= 11 ? 2 : 1);
}

function decorateBacklash(message, html) {
  if (!game.user.isGM || message.getFlag("mta20", "kind") !== "backlash") return;
  const card = html.querySelector(".mta-card"); if (!card || card.querySelector(".mta-paradox-ai")) return;
  const res = message.getFlag("mta20", "successes") ?? successesOf(message);
  if (!(res > 0)) return;
  const row = document.createElement("div");
  row.className = "mta-card-buttons mta-paradox-ai";
  const add = (icon, label, tip, fn) => {
    const b = document.createElement("button"); b.type = "button"; b.className = "mta-chat-btn"; b.dataset.tooltip = tip;
    b.innerHTML = `<i class="fa-solid ${icon}"></i> ${label}`;
    b.addEventListener("click", async ev => {
      ev.preventDefault(); ev.stopPropagation(); b.disabled = true; const old = b.innerHTML; b.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> ${label}`;
      try { await fn(); } catch (err) { ui.notifications.error(err.message); }
      b.disabled = false; b.innerHTML = old;
    });
    row.append(b);
  };
  if (aiReady()) add("fa-wand-magic-sparkles", "Describe backlash", "The AI writes a backlash that echoes the magick that caused it, at this tier", () => describeBacklash(message, res));
  if (res >= 11) add("fa-ghost", "Paradox spirit", "Pick a Paradox spirit that fits the magick and place it, hidden, beside the mage", () => summonSpirit(message));
  card.append(row);
}

/** Successes shown on a roll card (fallback when the flag is missing). */
function successesOf(message) {
  const t = plain(message.content).match(/(\d+)\s+success/i);
  return t ? Number(t[1]) : 0;
}

const backlashActor = message => ChatMessage.implementation.getSpeakerActor(message.speaker) ?? game.actors.get(message.speaker?.actor);

/** The magick that caused it: the mage's most recent casting cards before the backlash. */
function causingMagick(actor, before) {
  return game.messages.contents.filter(m => m.getFlag("mta20", "kind") === "magick" && m.speaker?.actor === actor?.id && m.timestamp <= before)
    .slice(-3).map(m => plain(m.content).slice(0, 500));
}

const TIERS = [[5, "trivial: a harmless but eerie sign, bashing Burn of a die per success, or a trivial Paradox Flaw"],
  [10, "minor: a bashing Burn or a minor Paradox Flaw that inconveniences the mage for a scene or so"],
  [15, "significant: a lethal Burn, a significant Flaw, a Paradox spirit, or a mild Quiet"],
  [20, "severe: a lethal Burn and lasting Paradox, or two of a severe Flaw, a spirit, a moderate Quiet, a Paradox Realm"],
  [99, "drastic: an aggravated Burn and lasting Paradox, or a drastic Flaw, a spirit, a severe Quiet or a Paradox Realm"]];
const tierOf = n => TIERS.find(([max]) => n <= max)[1];

const DESCRIBE = `# Task: describe a Paradox backlash in a Mage: The Ascension game
Reality punishes the mage for the magick they worked. Write the backlash so that it echoes that magick: its Spheres, what was done and how it looked (Forces gone wrong means light and power turn on the mage; Life means the body rebels; Correspondence means space folds wrong; Time means moments stutter; Mind means thoughts leak or echo, and so on).
- Match the tier exactly; never exceed it. Keep it plausible within the scene.
- "story": two to four sentences of vivid, third-person past-tense prose for the table, naming the mage.
- "rules": one short line for the Storyteller: the mechanical outcome at this tier (for example "Burn: 4 bashing, soakable" or "Paradox Flaw: every light within 10 yards flickers with her heartbeat until the next sunrise; −1 to Stealth").
Return JSON: { "title": "...", "story": "...", "rules": "..." }`;
const DESCRIBE_SCHEMA = { type: "object", additionalProperties: false, required: ["title", "story", "rules"],
  properties: { title: { type: "string" }, story: { type: "string" }, rules: { type: "string" } } };

export async function describeBacklash(message, successes) {
  const actor = backlashActor(message);
  const res = await generateStructured({ system: [DESCRIBE], name: "paradox_backlash", schema: DESCRIBE_SCHEMA, maxTokens: 1200, light: true,
    context: [`Mage: ${actor?.name ?? "the mage"}${actor?.system?.identity?.affiliation ? ` (${actor.system.identity.affiliation})` : ""}`,
      `Scene: ${canvas?.scene?.navName || canvas?.scene?.name || "unknown"}`,
      `The magick that caused it (most recent last):\n${causingMagick(actor, message.timestamp).join("\n") || "unknown"}`].join("\n\n"),
    prompt: `Backlash roll: ${successes} successes. Tier: ${tierOf(successes)}.` });
  const d = res.data ?? {};
  if (!d.story) throw new AiError("The AI wrote no backlash.", { kind: "request" });
  const gmOnly = S("proseAudience") !== "table";
  // A narration card, so Read aloud and Generate video work on it; the rules line is whispered to the Storyteller.
  await ChatMessage.implementation.create({
    speaker: { alias: d.title || "Paradox" },
    whisper: gmOnly ? ChatMessage.implementation.getWhisperRecipients("GM").map(u => u.id) : [],
    content: `<div class="mta-card mta-prose mta-paradox-prose"><p><em>${esc(d.story)}</em></p></div>`,
    flags: { mta20: { kind: "prose", proseFor: message.id } }
  });
  await ChatMessage.implementation.create({
    speaker: { alias: "Paradox" }, whisper: ChatMessage.implementation.getWhisperRecipients("GM").map(u => u.id),
    content: `<div class="mta-card"><p><b>${esc(d.title || "Backlash")}:</b> ${esc(d.rules)}</p><p class="mta-note">${esc(tierOf(successes))}</p></div>`,
    flags: { mta20: { kind: "paradox-rules" } }
  });
}

/** Paradox spirits available: world actors and compendium entries whose name or folder says Paradox. */
async function spiritCandidates() {
  const out = game.actors.filter(a => /paradox/i.test(a.name) && !/template/i.test(a.name)).map(a => ({ key: `world:${a.id}`, name: a.name, text: plain(a.system?.biography).slice(0, 300) }));
  for (const pack of game.packs.filter(p => p.documentName === "Actor" && (!p.metadata.system || p.metadata.system === game.system.id))) {
    const idx = await pack.getIndex({ fields: ["type", "folder", "system.biography"] });
    const folders = new Map((pack.folders ?? []).map(f => [f.id, f.name]));
    for (const e of idx) {
      const where = `${e.name} ${folders.get(e.folder) ?? ""}`;
      if (!/paradox/i.test(where) || /template/i.test(e.name)) continue;
      if (out.some(o => o.name === e.name)) continue;
      out.push({ key: `${pack.collection}:${e._id}`, name: e.name, text: plain(e.system?.biography).slice(0, 300) });
    }
  }
  return out;
}

const PICK = `# Task: choose the Paradox spirit that answers a mage's magick
From the numbered list, choose the spirit whose nature best fits the magick that caused the backlash (its Spheres and what was done). Return its number and exact name. Return JSON: { "number": 1, "name": "...", "why": "one sentence" }`;
const PICK_SCHEMA = { type: "object", additionalProperties: false, required: ["number", "name", "why"], properties: { number: { type: "integer" }, name: { type: "string" }, why: { type: "string" } } };

export async function summonSpirit(message) {
  const actor = backlashActor(message);
  const list = await spiritCandidates();
  if (!list.length) throw new AiError("No Paradox spirits found in your compendiums or world.", { kind: "config" });
  let pick = list[0], why = "";
  if (aiReady() && list.length > 1) {
    const res = await generateStructured({ system: [PICK], name: "paradox_spirit", schema: PICK_SCHEMA, maxTokens: 400, light: true,
      context: `Spirits:\n${list.map((s, i) => `${i + 1}. ${s.name}. ${s.text}`).join("\n")}`,
      prompt: `The magick that caused it:\n${causingMagick(actor, message.timestamp).join("\n") || "unknown"}` });
    // Match by name first (the number is a cross-check), so a slip in one can't place the wrong spirit.
    const d = res.data ?? {};
    const byName = list.find(s => s.name.toLowerCase() === String(d.name ?? "").trim().toLowerCase());
    pick = byName ?? list[Number(d.number) - 1] ?? pick; why = d.why ?? "";
  }
  const { DialogV2 } = foundry.applications.api;
  const chosen = await DialogV2.wait({
    window: { title: "Paradox spirit", icon: "fa-solid fa-ghost" }, classes: ["mta20", "mta-dialog"], rejectClose: false,
    content: `${why ? `<p class="mta-hint">${esc(why)}</p>` : ""}<label>Spirit <select name="key">${list.map(s => `<option value="${esc(s.key)}" ${s.key === pick.key ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></label>
      <p class="mta-hint">Its token is placed hidden beside ${esc(actor?.name ?? "the mage")}; reveal it when it arrives.</p>`,
    buttons: [{ action: "ok", label: "Bring it", icon: "fa-solid fa-ghost", default: true, callback: (ev, btn) => btn.form.elements.key.value },
      { action: "cancel", label: "Cancel", icon: "fa-solid fa-xmark", callback: () => null }]
  });
  if (!chosen) return;
  const [src, id] = [chosen.slice(0, chosen.lastIndexOf(":")), chosen.slice(chosen.lastIndexOf(":") + 1)];
  let spirit = src === "world" ? game.actors.get(id) : game.actors.find(a => a.getFlag("core", "sourceId")?.endsWith(id) || a._stats?.compendiumSource?.endsWith(id));
  if (!spirit) spirit = await game.actors.importFromCompendium(game.packs.get(src), id);
  const near = actor?.getActiveTokens?.()[0]?.document;
  if (canvas?.scene && spirit) {
    const g = canvas.scene.grid.size;
    const pos = near ? { x: near.x + g * (near.width + 0.5), y: near.y } : { x: canvas.scene.width / 2, y: canvas.scene.height / 2 };
    const td = await spirit.getTokenDocument({ ...pos, hidden: true });
    await canvas.scene.createEmbeddedDocuments("Token", [td.toObject()]);
  }
  ui.notifications.info(`${spirit.name} is placed, hidden, beside ${actor?.name ?? "the mage"}.`);
  game.mta20.npcTalk?.(spirit);
}

/* -------------------------------------------- */
/*  Glitch                                      */
/* -------------------------------------------- */

export function shareGlitch(strength = 1) {
  game.socket.emit(SOCKET, { action: "paradox-glitch", strength });
  glitch(strength);
}

/** A short colour-split, scanline and static flicker over the whole window, with a burst of noise. */
export function glitch(strength = 1) {
  if (!S("paradoxGlitch")) return;
  const still = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  document.getElementById("mta-glitch")?.remove();
  const el = document.createElement("div");
  el.id = "mta-glitch"; el.className = `${still ? "still" : ""} s${strength}`;
  el.innerHTML = `<div class="r"></div><div class="b"></div><div class="lines"></div>`;
  document.body.append(el);
  document.body.classList.add("mta-glitching");
  const ms = strength >= 2 ? 1400 : 900;
  setTimeout(() => { el.remove(); document.body.classList.remove("mta-glitching"); }, ms);
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const len = ctx.sampleRate * ms / 1000, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (Math.sin(i / 900) > 0.2 ? 1 : 0.15) * (1 - i / len);
    const src = ctx.createBufferSource(); src.buffer = buf;
    const f = ctx.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = 1800; f.Q.value = 0.7;
    const gain = ctx.createGain();
    let vol = 0.25; try { vol *= game.settings.get("core", "globalInterfaceVolume") ?? 1; } catch { /* default */ }
    gain.gain.value = vol * (strength >= 2 ? 1.3 : 1);
    src.connect(f).connect(gain).connect(ctx.destination); src.start();
    src.onended = () => ctx.close();
  } catch { /* no audio */ }
}
