/**
 * Paradox that remembers and dramatises itself.
 *
 *  - Nudges: when a mage's Paradox reaches the world threshold (Paradox nudge at, default 10; 0 turns it off), or a
 *    vulgar casting botches, the Storyteller gets a whispered card with Roll Backlash.
 *  - Backlash cards (Storyteller): "Describe backlash" asks the AI for a backlash that echoes the magick that caused
 *    it, at the tier rolled (M20 pp. 548-551); it is posted as a narration card (Read aloud and Generate video work on
 *    it). Its whispered rules card lists what the backlash does in game terms, each with a button that applies it to
 *    the mage: roll the Burn, add a Paradox Flaw, Quiet or Paradox Realm to the sheet (as a Flaw item), add
 *    permanent Paradox, or bring a Paradox spirit. "Paradox spirit" picks a fitting Paradox spirit from the compendiums (or the world), imports it and places
 *    its token, hidden, beside the mage, then opens its Talk window.
 *  - The Reality Ledger keeps a "Consensus watch": every witnessed vulgar casting (Sleepers present) is recorded as
 *    something the Technocracy may notice.
 *  - Glitch: a botched vulgar casting, or a backlash, makes every player's screen glitch for a moment (colour split,
 *    static, a burst of noise). Each player can turn it off (System Settings), and it stays still for anyone whose
 *    system asks for reduced motion.
 * Fed by the hooks "mta20Cast" and "mta20Backlash" from dice/rolls.mjs.
 */
import { generateStructured, aiReady, AiError } from "../ai/providers.mjs";
import { isVictorian } from "../era.mjs";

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
      ${pool >= (isVictorian() ? 7 : 10) ? (isVictorian() ? "At 7 or more, a Quiet becomes a risk (M20 Victorian Age p. 135)." : "At 10 or more, a Quiet becomes a risk (M20 p. 551).") : "The Storyteller may call for a backlash now or let it build (M20 p. 548)."}</p>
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
  if (game.user.isGM && message.getFlag("mta20", "kind") === "paradox-rules") return decorateRules(message, html);
  if (!game.user.isGM || message.getFlag("mta20", "kind") !== "backlash") return;
  const card = html.querySelector(".mta-card"); if (!card || card.querySelector(".mta-paradox-ai")) return;
  const res = message.getFlag("mta20", "successes") ?? successesOf(message);
  if (!(res > 0)) return;
  const row = document.createElement("div");
  row.className = "mta-card-buttons mta-paradox-ai";
  const add = (icon, label, tip, fn, ai = false) => {
    const b = document.createElement("button"); b.type = "button"; b.className = `mta-chat-btn${ai ? " mta-ai" : ""}`; b.dataset.tooltip = tip;
    b.innerHTML = `<i class="fa-solid ${icon}"></i> ${label}`;
    b.addEventListener("click", async ev => {
      ev.preventDefault(); ev.stopPropagation(); b.disabled = true; const old = b.innerHTML; b.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> ${label}`;
      try { await fn(); } catch (err) { ui.notifications.error(err.message); }
      b.disabled = false; b.innerHTML = old;
    });
    row.append(b);
  };
  if (aiReady()) add("fa-wand-magic-sparkles", "Describe backlash", "The AI writes a backlash that echoes the magick that caused it, at this tier, with buttons to apply it to the mage", () => describeBacklash(message, res), true);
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
- "effects": the same outcome, one entry per mechanical part, so it can be applied to the character sheet:
  - kind "burn": amount = dice of damage (one per success at the trivial and minor tiers), damage = "bashing", "lethal" or "aggravated".
  - kind "flaw", "quiet" or "realm": name = a short name, detail = what it does in play and how long it lasts.
  - kind "permanent_paradox": amount = permanent Paradox points.
  - kind "spirit": a Paradox spirit comes for the mage; name = what it is like.
  - kind "sign": an eerie sign with no game effect.
  Unused fields: amount 0, damage "", name "", detail "".
Return JSON: { "title": "...", "story": "...", "rules": "...", "effects": [{ "kind": "...", "amount": 0, "damage": "", "name": "", "detail": "" }] }`;
const DESCRIBE_SCHEMA = { type: "object", additionalProperties: false, required: ["title", "story", "rules", "effects"],
  properties: { title: { type: "string" }, story: { type: "string" }, rules: { type: "string" },
    effects: { type: "array", items: { type: "object", additionalProperties: false, required: ["kind", "amount", "damage", "name", "detail"],
      properties: { kind: { type: "string", enum: ["burn", "flaw", "quiet", "realm", "permanent_paradox", "spirit", "sign"] }, amount: { type: "integer" },
        damage: { type: "string" }, name: { type: "string" }, detail: { type: "string" } } } } } };

/** The effects the AI named, kept within the tier rolled (a trivial or minor Burn is at most one die per success). */
function cleanEffects(list, successes) {
  return (Array.isArray(list) ? list : []).map(e => {
    const kind = String(e?.kind ?? "sign");
    const out = { kind, amount: Math.max(0, Number(e?.amount) || 0), damage: ["bashing", "lethal", "aggravated"].includes(e?.damage) ? e.damage : "bashing",
      name: String(e?.name ?? "").trim().slice(0, 80), detail: String(e?.detail ?? "").trim().slice(0, 400) };
    if (kind === "burn") { out.amount = Math.max(1, Math.min(out.amount || successes, successes)); if (successes <= 10) out.damage = "bashing"; }
    if (kind === "permanent_paradox") out.amount = Math.max(1, Math.min(out.amount || 1, 3));
    return out;
  }).filter(e => e.kind !== "sign" && (e.kind !== "permanent_paradox" || successes >= 16));
}

const EFFECT_ICON = { burn: "fa-fire", flaw: "fa-hand-sparkles", quiet: "fa-brain", realm: "fa-door-open", permanent_paradox: "fa-circle-radiation", spirit: "fa-ghost" };
const effectLabel = e => ({
  burn: `Roll Burn: ${e.amount} ${e.damage}`,
  flaw: `Add Paradox Flaw${e.name ? `: ${e.name}` : ""}`,
  quiet: `Add Quiet${e.name ? `: ${e.name}` : ""}`,
  realm: `Add Paradox Realm${e.name ? `: ${e.name}` : ""}`,
  permanent_paradox: `Add ${e.amount} permanent Paradox`,
  spirit: "Bring a Paradox spirit"
})[e.kind] ?? e.kind;

/** Buttons on the whispered rules card: apply each effect to the mage (each once; a done one shows a check). */
function decorateRules(message, html) {
  const card = html.querySelector(".mta-card"); if (!card || card.querySelector(".mta-paradox-apply")) return;
  const effects = message.getFlag("mta20", "effects") ?? [];
  if (!effects.length) return;
  const applied = message.getFlag("mta20", "applied") ?? [];
  const row = document.createElement("div");
  row.className = "mta-card-buttons mta-paradox-apply";
  effects.forEach((e, i) => {
    const b = document.createElement("button"); b.type = "button"; b.className = "mta-chat-btn";
    const done = applied.includes(i);
    b.innerHTML = `<i class="fa-solid ${done ? "fa-check" : EFFECT_ICON[e.kind] ?? "fa-bolt"}"></i> ${esc(effectLabel(e))}`;
    if (e.detail) b.dataset.tooltip = esc(e.detail);
    b.disabled = done && e.kind !== "burn";
    b.addEventListener("click", async ev => {
      ev.preventDefault(); ev.stopPropagation(); b.disabled = true;
      try {
        if (await applyEffect(message, e)) await message.setFlag("mta20", "applied", [...new Set([...(message.getFlag("mta20", "applied") ?? []), i])]);
      } catch (err) { ui.notifications.error(err.message); b.disabled = false; }
    });
    row.append(b);
  });
  card.append(row);
}

/** Apply one effect to the mage. Returns true when it was done. */
async function applyEffect(message, e) {
  const actor = await fromUuid(message.getFlag("mta20", "actor") ?? "");
  if (!actor) throw new Error("The mage this backlash belongs to is gone.");
  if (e.kind === "burn") {
    const { rollDamage } = await import("../dice/rolls.mjs");
    await rollDamage({ actor, pool: e.amount, type: e.damage, label: "Paradox Burn", targets: [actor.uuid] });
    return true;
  }
  if (e.kind === "flaw" || e.kind === "quiet" || e.kind === "realm") {
    const what = { flaw: "Paradox Flaw", quiet: "Quiet", realm: "Paradox Realm" }[e.kind];
    const title = message.getFlag("mta20", "title") || "Paradox backlash";
    await actor.createEmbeddedDocuments("Item", [{ name: `${what}: ${e.name || title}`, type: "flaw", img: "systems/mta20/assets/icons/flaw.svg",
      system: { value: 0, category: "paradox", detail: e.detail.slice(0, 120), source: title,
        description: `<p>${esc(e.detail)}</p><p class="mta-ref"><em>From the Paradox backlash “${esc(title)}”. Remove it when it ends.</em></p>` } }]);
    ui.notifications.info(`Added the ${what} to ${actor.name}'s sheet (Flaws).`);
    return true;
  }
  if (e.kind === "permanent_paradox") {
    const w = actor.system.wheel;
    const paradox = Math.min(20, w.paradox + e.amount);
    await actor.update({ "system.wheel.paradox": paradox, "system.wheel.permanent": Math.min(paradox, w.permanent + e.amount),
      "system.wheel.quintessence": Math.min(w.quintessence, 20 - paradox) });
    ui.notifications.info(`${actor.name} gains ${e.amount} permanent Paradox.`);
    return true;
  }
  if (e.kind === "spirit") {
    const backlash = game.messages.get(message.getFlag("mta20", "backlash"));
    if (!backlash) throw new Error("The backlash roll is no longer in chat.");
    await summonSpirit(backlash);
    return true;
  }
  return false;
}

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
    flags: { mta20: { kind: "paradox-rules", effects: cleanEffects(d.effects, successes), actor: actor?.uuid ?? null, backlash: message.id, title: d.title || "Paradox backlash", applied: [] } }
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
      { action: "cancel", label: "Cancel", icon: "fa-solid fa-xmark", callback: () => false }]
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
