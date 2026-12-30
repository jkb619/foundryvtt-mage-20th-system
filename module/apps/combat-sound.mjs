/**
 * Combat sounds: a short sound when an attack is made: the weapon's own, or its kind's. Nothing else in a fight makes a
 *   sound of its own (an item with its own sound aside, such as armour taking a blow).
 *  - Built in: every sound is synthesised live with Web Audio (no files), so a fight sounds like one with nothing
 *    set up.
 *  - The Storyteller can give any kind of attack or result a sound file of their own, or have the AI make one with
 *    a Sound effects key (Hub → Combat sounds). A weapon can have a sound of its own (its sheet's Sound field), which
 *    plays instead of its kind's.
 *  - Any item that makes sense (Wonders, rotes, armour, gear, sorcery…) can have its own sound too, played when it's used
 *    or cast; the Items sidebar has a button for it. The AI Game Master gives the items it puts in its own adventures sounds.
 *  - Everyone hears them; each player can turn them off ("Combat sounds"); they play at Foundry's interface volume.
 * Fed by the attack, defence and soak code (dice/combat.mjs), shared over the system socket. Each client looks the
 * file up itself (the message carries only the slot and the weapon's UUID), so no one can make others play a URL.
 */
import { t } from "../i18n.mjs";
import { kit, output } from "./sphere-sound.mjs";
import { localSrc } from "../socket-guard.mjs";

const SOCKET = "system.mta20";
export const ATTACK_SLOTS = ["gunfire", "heavy", "blade", "blunt", "unarmed", "thrown"];
// Only the attack makes a sound (no wound, miss, dodge, armour or botch sounds: too many sounds at the table).
const SLOTS = [...ATTACK_SLOTS];
/** The statuses a weapon's hit can leave (each one the roll conditions already read). */
export const ON_HIT = ["stun", "sedated", "prone", "blind", "fear", "sleep", "poison", "burning", "shock"];
const S = k => { try { return game.settings.get("mta20", k); } catch { return null; } };

/**
 * Which kind of attack sound a weapon makes. Pure, for the rules tests. Do and bare hands are "unarmed"; a ranged
 * weapon with 6+ damage dice or a 30+ round clip is "heavy"; melee doing bashing damage is "blunt", otherwise "blade".
 */
export function attackSlot({ kind = "melee", damageType = "lethal", base = 0, clip = 0, doStrike = false } = {}) {
  if (doStrike || kind === "brawl") return "unarmed";
  if (kind === "thrown") return "thrown";
  if (kind === "ranged") return base >= 6 || clip >= 30 ? "heavy" : "gunfire";
  return damageType === "bashing" ? "blunt" : "blade";
}

/** How loud and long each sound is. */
const SHAPE = { gunfire: [0.8, 0.5], heavy: [0.9, 0.9], blade: [0.6, 0.5], blunt: [0.7, 0.5], unarmed: [0.6, 0.45], thrown: [0.5, 0.5] };

export function registerCombatSounds() {
  game.settings.register("mta20", "combatSounds", {
    name: "MTA20.Settings.combatSounds.Name", hint: "MTA20.Settings.combatSounds.Hint",
    scope: "client", config: true, type: Boolean, default: true
  });
  game.settings.register("mta20", "combatSoundFiles", { scope: "world", config: false, type: Object, default: {} });
  game.settings.registerMenu("mta20", "combatSoundMenu", {
    name: "MTA20.Settings.combatSoundMenu.Name", label: "MTA20.Settings.combatSoundMenu.Label", icon: "fa-solid fa-gun",
    hint: "MTA20.Settings.combatSoundMenu.Hint", type: CombatSoundApp, restricted: true
  });
  game.settings.register("mta20", "itemSoundLibrary", { scope: "world", config: false, type: Object, default: {} });
  Hooks.once("ready", () => game.socket.on(SOCKET, (msg, senderId) => {
    if (msg?.action !== "combat-sound" && msg?.action !== "item-sound") return;
    const ok = allowSound(msg, game.users.get(senderId));
    if (!ok) return;
    if (msg.action === "combat-sound") playCombatSound(ok);
    else playItemSound(ok);
  }));
  registerItemDirectorySounds();
}

const recent = new Map();   // sender id -> times of their last sounds (a simple rate limit)
/**
 * Check a sound sent over the socket (Foundry's server fills in the sender, so it can be trusted where the message
 * can't): the sender must be a user; an item's sound needs a sender who is a Storyteller or owns the item (or, for an
 * item on an actor, the actor); a weapon's attack sound the same for the weapon. At most 5 sounds a second from one
 * sender. Returns a cleaned copy of the message (delay clamped to 0-2 s), or null to ignore it. Pure apart from the
 * permission checks and the rate-limit memory; `now` and `find` are for the tests.
 */
export function allowSound(msg, sender, { now = Date.now(), find = u => (u ? fromUuidSync(u) : null) } = {}) {
  if (!sender || !msg || typeof msg !== "object") return null;
  const owns = doc => !!doc && (sender.isGM || !!doc.testUserPermission?.(sender, "OWNER") || !!doc.parent?.testUserPermission?.(sender, "OWNER"));
  const clean = { action: msg.action, delay: Math.max(0, Math.min(2000, Number(msg.delay) || 0)) };
  if (msg.action === "item-sound") {
    if (typeof msg.item !== "string") return null;
    if (!owns(find(msg.item))) return null;
    clean.item = msg.item;
  } else if (msg.action === "combat-sound") {
    if (!SLOTS.includes(msg.slot)) return null;
    clean.slot = msg.slot; clean.weapon = "";
    if (msg.weapon) { if (typeof msg.weapon !== "string" || !owns(find(msg.weapon))) return null; clean.weapon = msg.weapon; }
  } else return null;
  const times = (recent.get(sender.id) ?? []).filter(x => now - x < 1000);
  if (times.length >= 5) { recent.set(sender.id, times); return null; }
  times.push(now); recent.set(sender.id, times);
  return clean;
}

/** Send a sound to everyone and play it here. slot: an attack or result slot; weapon: the weapon's UUID, if any. */
export function combatSound(slot, { weapon = "", delay = 0 } = {}) {
  if (!SLOTS.includes(slot)) return null;
  // A weapon with a Syrinscape sound of its own, at a table that uses Syrinscape: that plays instead (through the Storyteller).
  if (ATTACK_SLOTS.includes(slot) && weapon) { const w = typeof weapon === "string" ? fromUuidSync(weapon) : weapon; if (usesSyrinscape(w)) { itemSound(w, { delay }); return { slot, syrinscape: true }; } }
  const msg = { action: "combat-sound", slot, weapon: typeof weapon === "string" ? weapon : weapon?.uuid ?? "", delay: Math.max(0, Math.min(2000, Number(delay) || 0)) };
  try { game.socket.emit(SOCKET, msg); } catch { /* offline */ }
  playCombatSound(msg);
  return msg;
}

/** The file for a slot (and weapon), or "" for the built-in sound. */
export function soundFileFor(slot, weapon = "") {
  const w = weapon ? fromUuidSync(weapon) : null;
  const own = ATTACK_SLOTS.includes(slot) && w?.system?.sound ? w.system.sound : "";
  const f = own || S("combatSoundFiles")?.[slot] || "";
  return f && localSrc(f) ? f : "";
}

/** Play a sound on this computer. */
export function playCombatSound(msg) {
  const slot = SLOTS.includes(msg?.slot) ? msg.slot : null;
  if (!slot) return null;
  const file = soundFileFor(slot, msg.weapon);
  globalThis.__mtaLastCombatSound = { slot, file };          // for the smoke test
  if (!S("combatSounds")) return slot;
  const vol = (() => { try { return game.settings.get("core", "globalInterfaceVolume"); } catch { return 0.5; } })();
  if (vol <= 0) return slot;
  const go = () => {
    const [gain, T] = SHAPE[slot];
    if (file) return foundry.audio.AudioHelper.play({ src: file, volume: vol * gain, loop: false }, false);
    try { const { ac, out } = output(vol, gain); voice(ac, out, slot, T); } catch (err) { console.debug("mta20 | combat sound", err); }
  };
  if (msg.delay) setTimeout(go, msg.delay); else go();
  return slot;
}

/* ---------------- the built-in sounds (Web Audio) ---------------- */
function voice(ac, out, slot, T) {
  const { t0, env, osc, noise, filter } = kit(ac, out, T);
  const shot = (at, f = 1800, body = 70) => { env(filter(noise(0.12, at), "highpass", f), 0.002, 1, at + 0.12, at); const o = osc("sine", body, at); o.frequency.exponentialRampToValueAtTime(35, t0 + at + 0.2); env(o, 0.003, 0.9, at + 0.25, at); };
  const swish = (at, from = 600, to = 3000, len = 0.22, peak = 0.7) => { const n = filter(noise(len, at), "bandpass", from, 2); n.frequency.exponentialRampToValueAtTime(to, t0 + at + len); env(n, len * 0.4, peak, at + len, at); };
  const thud = (at, f = 110, peak = 1) => { const o = osc("sine", f, at); o.frequency.exponentialRampToValueAtTime(45, t0 + at + 0.18); env(o, 0.003, peak, at + 0.25, at); env(filter(noise(0.1, at), "lowpass", 700), 0.003, peak * 0.6, at + 0.1, at); };
  switch (slot) {
    case "gunfire": shot(0); env(filter(noise(T, 0.05), "lowpass", 900), 0.02, 0.25, T, 0.05); break;
    case "heavy": [0, 0.11, 0.22].forEach(at => shot(at, 1200, 55)); env(filter(noise(T, 0.3), "lowpass", 600), 0.05, 0.3, T, 0.3); break;
    case "blade": swish(0, 900, 4000, 0.18); [2100, 3150].forEach(f => env(osc("triangle", f, 0.17), 0.002, 0.25, T, 0.17)); break;
    case "blunt": swish(0, 300, 1200, 0.2, 0.5); thud(0.18, 95, 1); break;
    case "unarmed": swish(0, 500, 2200, 0.16, 0.5); thud(0.15, 140, 0.8); break;
    case "thrown": swish(0, 400, 1600, 0.35, 0.6); break;
  }
}

/* ---------------- making sounds with the AI ---------------- */
const PROMPT = { gunfire: "a single pistol or rifle shot indoors", heavy: "a short burst from a heavy automatic weapon", blade: "a blade slashing through the air and striking",
  blunt: "a heavy blunt weapon swung and landing with a thud", unarmed: "a fast martial-arts strike: a whoosh and a solid impact", thrown: "a thrown object whistling through the air" };

/** What to ask for, for a weapon: its name, kind and a line of its description, never more than that. */
export function weaponPrompt(weapon) {
  const w = weapon.system ?? {};
  const desc = String(w.description ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 160);
  const slot = attackSlot({ kind: w.kind, damageType: w.damage?.type, base: w.damage?.base, clip: w.clip });
  return `Short sound effect for an attack with ${weapon.name} (${PROMPT[slot]})${desc ? `: ${desc}` : ""}. One attack only. No music, no voice.`;
}

/** Make a sound with the AI and store it in the world. Returns the file path. */
async function makeSound(prompt, name, feature = "Combat sounds") {
  const { generateSfx } = await import("../ai/audio-gen.mjs");
  const { storeImage } = await import("../ai/images.mjs");
  const blob = await generateSfx({ prompt, seconds: 1.5, feature });
  // AI sound effects come back at very different levels (some nearly silent): level each one out before it's kept.
  const even = await levelOut(blob).catch(err => { console.warn("mta20 | sound level", err); return null; });
  const base = `combat-${String(name).toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40)}-${Date.now().toString(36)}`;
  return storeImage(even ?? blob, "mta20-audio", `${base}.${even ? "wav" : "mp3"}`);
}

/** The peak gain that brings a sound's loudest point to about -3 dB (never more than 30x). Pure, for the tests. */
export function levelGain(peak) { return peak > 0 ? Math.min(30, 0.7 / peak) : 1; }

/** Decode a sound, bring its peak to about -3 dB, and give it back as a 16-bit WAV blob (null when it's already fine). */
async function levelOut(blob) {
  const ac = new OfflineAudioContext(1, 1, 44100);
  const buf = await ac.decodeAudioData(await blob.arrayBuffer());
  let peak = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) for (const v of buf.getChannelData(c)) { const a = Math.abs(v); if (a > peak) peak = a; }
  const g = levelGain(peak);
  if (g > 0.85 && g < 1.25) return null;
  const ch = buf.numberOfChannels, n = buf.length, rate = buf.sampleRate;
  const data = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const str = (o, x) => { for (let i = 0; i < x.length; i++) data.setUint8(o + i, x.charCodeAt(i)); };
  str(0, "RIFF"); data.setUint32(4, 36 + n * ch * 2, true); str(8, "WAVE"); str(12, "fmt "); data.setUint32(16, 16, true); data.setUint16(20, 1, true);
  data.setUint16(22, ch, true); data.setUint32(24, rate, true); data.setUint32(28, rate * ch * 2, true); data.setUint16(32, ch * 2, true); data.setUint16(34, 16, true);
  str(36, "data"); data.setUint32(40, n * ch * 2, true);
  const chans = [...Array(ch)].map((_, c) => buf.getChannelData(c));
  let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { const v = Math.max(-1, Math.min(1, chans[c][i] * g)); data.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true); o += 2; }
  return new Blob([data.buffer], { type: "audio/wav" });
}

/** Make a sound for one weapon (from its name and description) and put it on the weapon. */
export async function makeWeaponSound(weapon, { prompt = "", feature = "Combat sounds" } = {}) {
  const path = await makeSound(prompt || weaponPrompt(weapon), weapon.name, feature);
  await weapon.update({ "system.sound": path });
  return path;
}

/** Can the AI make sounds here (a Sound effects key, and the right to upload)? */
export async function canMakeSounds() {
  const { sfxReady } = await import("../ai/audio-gen.mjs");
  const { canUpload } = await import("../ai/images.mjs");
  return sfxReady() && canUpload();
}

/* ---------------- any item's own sound ---------------- */
/** The item types that can have a sound of their own (on the item sheet and in the Items sidebar). */
export const SOUND_TYPES = ["weapon", "armor", "wonder", "rote", "gear", "power", "ritual", "path", "phenomenon", "tool", "vehicle"];
export const canHaveSound = item => SOUND_TYPES.includes(item?.type);

/** An item's own sound file (a file in the Data folder), or "". */
export function itemSoundFile(item) {
  const it = typeof item === "string" ? fromUuidSync(item) : item;
  const f = it?.system?.sound ?? "";
  return f && localSrc(f) ? f : "";
}

/** Is Syrinscape in use at this table (built in, or the Syrinscape Controller module)? */
const syrTable = () => !!(game.modules.get("syrinscape-control")?.active || S("syrinscapeEnabled"));
/** This item plays a Syrinscape sound effect: it has one, and the table uses Syrinscape. */
export const usesSyrinscape = item => !!(item?.system?.syrinscape && syrTable());
/** Does the item have a sound of its own (a file, or a Syrinscape sound the table can play)? */
export const hasOwnSound = item => !!(itemSoundFile(item) || usesSyrinscape(item));

/**
 * Play an item's own sound for everyone (and here). A Syrinscape sound is started by the Storyteller's browser (the one
 * that controls Syrinscape), and every browser hears it through Syrinscape; a file plays in each browser. Returns false
 * when the item has neither, so the caller plays the usual one.
 */
export function itemSound(item, { delay = 0 } = {}) {
  if (!item?.uuid || !hasOwnSound(item)) return false;
  const msg = { action: "item-sound", item: item.uuid, delay: Math.max(0, Math.min(2000, Number(delay) || 0)) };
  try { game.socket.emit(SOCKET, msg); } catch { /* offline */ }
  playItemSound(msg);
  return true;
}

/** Play an item's sound on this computer (each client looks the file up itself). */
export function playItemSound(msg) {
  const it = msg?.item ? fromUuidSync(msg.item) : null;
  if (usesSyrinscape(it)) {
    globalThis.__mtaLastItemSound = { item: msg.item, syrinscape: it.system.syrinscape };   // for the smoke test
    // Only the active Storyteller's browser starts it; Syrinscape plays it in every browser.
    if (game.user.isGM && (!game.users.activeGM || game.users.activeGM.isSelf)) {
      const go = () => import("./syrinscape.mjs").then(Syr => Syr.playElement(it.system.syrinscape)).catch(err => console.warn("mta20 | Syrinscape sound", err));
      if (msg.delay) setTimeout(go, msg.delay); else go();
    }
    return it.system.syrinscape;
  }
  const file = itemSoundFile(it ?? msg?.item);
  globalThis.__mtaLastItemSound = { item: msg?.item ?? "", file };   // for the smoke test
  if (!file || S("combatSounds") === false) return file;
  const vol = (() => { try { return game.settings.get("core", "globalInterfaceVolume"); } catch { return 0.5; } })();
  if (vol <= 0) return file;
  const go = () => foundry.audio.AudioHelper.play({ src: file, volume: vol * 0.7, loop: false }, false);
  if (msg.delay) setTimeout(go, msg.delay); else go();
  return file;
}

const TYPE_PROMPT = { weapon: null, armor: "armour taking a blow", wonder: "a magical or technological device activating", rote: "a spell being cast",
  gear: "the object being used", power: "a supernatural power being used", ritual: "a hedge-magic ritual being worked", path: "hedge magic being worked",
  phenomenon: "a psychic power being used", tool: "a magical tool being used", vehicle: "the vehicle starting and moving off" };

/** What to ask for, for any item: its name, what kind of thing it is and a line of its description. */
export function itemPrompt(item) {
  if (item.type === "weapon") return weaponPrompt(item);
  const desc = String(item.system?.description ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 160);
  const tech = item.system?.technocratic ? " (Technocratic technology, not mystical)" : "";
  return `Short sound effect for ${item.name}${tech}: ${TYPE_PROMPT[item.type] ?? "the object being used"}${desc ? `. ${desc}` : ""}. No music, no voice.`;
}

/** The shared library's key for an item: the same type and name share one sound. */
const libKey = item => `${item.type}:${String(item.name).trim().toLowerCase()}`;

/** A sound that already exists for an item of the same type and name: the library, the world's items, the compendium's. */
export async function existingSoundFor(item) {
  const lib = S("itemSoundLibrary")?.[libKey(item)];
  if (lib && localSrc(lib)) return lib;
  const same = i => i !== item && i.type === item.type && i.name.trim().toLowerCase() === item.name.trim().toLowerCase() && itemSoundFile(i);
  const w = game.items?.find(same) ?? game.actors?.find(a => a.items.find(same))?.items.find(same);
  if (w) return itemSoundFile(w);
  for (const pack of game.packs?.filter(p => p.documentName === "Item") ?? []) {
    const idx = await pack.getIndex({ fields: ["system.sound"] }).catch(() => null);
    const hit = idx?.find(e => e.type === item.type && e.name?.trim().toLowerCase() === item.name.trim().toLowerCase() && e.system?.sound && localSrc(e.system.sound));
    if (hit) return hit.system.sound;
  }
  return "";
}

/** Make a sound for any item with the AI and put it on the item (and in the shared library). Returns the file path. */
export async function makeItemSound(item, { prompt = "", feature = "Item sounds" } = {}) {
  const path = await makeSound(prompt || itemPrompt(item), item.name, feature);
  await item.update({ "system.sound": path });
  if (game.user.isGM) await game.settings.set("mta20", "itemSoundLibrary", { ...(S("itemSoundLibrary") ?? {}), [libKey(item)]: path });
  return path;
}

/**
 * Sounds for items that have none: reuse one that already exists for the same type and name; make the rest with the
 * AI, at most `max` this time (what's left over is made next time). Returns { made: [names], reused: [names], left, cost }.
 */
export async function makeMissingItemSounds(items, { max = 25, feature = "AI Storyteller" } = {}) {
  const out = { made: [], reused: [], syrinscape: [], left: 0, cost: 0 };
  const todo = [...new Set(items.filter(i => canHaveSound(i) && !i.system.sound && !i.system.syrinscape))];
  if (!todo.length) return out;
  const ai = await canMakeSounds();
  const { sfxCost } = await import("../ai/audio-gen.mjs");
  const syr = await syrinscapeEffects();
  for (const it of todo) {
    const have = await existingSoundFor(it);
    if (have) { await it.update({ "system.sound": have }); out.reused.push(it.name); continue; }
    // A sound effect from the Storyteller's Syrinscape library whose name matches the item: free, so before the AI.
    const pick = syr.length ? matchSyrinscape(it, syr) : null;
    if (pick) { await it.update({ "system.syrinscape": pick.id, "system.syrinscapeName": pick.name }); out.syrinscape.push(it.name); continue; }
    if (!ai || out.made.length >= max) { out.left++; continue; }
    try { await makeItemSound(it, { feature }); out.made.push(it.name); out.cost += sfxCost(1.5); }
    catch (err) { console.warn("mta20 | item sound", err); out.left++; break; }
  }
  out.cost = Math.round(out.cost * 1000) / 1000;
  return out;
}

/** The Storyteller's Syrinscape sound effects (elements), when this browser controls Syrinscape; [] otherwise. */
export async function syrinscapeEffects() {
  try {
    const Syr = await import("./syrinscape.mjs");
    if (!Syr.syrinscapeAvailable()) return [];
    // Never wait on Syrinscape for long (offline, blocked, or its player still starting): no library means the AI or a file.
    const lib = await Promise.race([Syr.library(), new Promise((_, rej) => setTimeout(() => rej(new Error("Syrinscape didn't answer in time")), 15000))]);
    return lib.filter(e => e.kind === "element");
  } catch (err) { console.warn("mta20 | Syrinscape library", err); return []; }
}

const STOP = new Set(["with", "from", "that", "this", "your", "their", "the", "and", "for", "unit", "item", "small", "large", "heavy", "light", "old", "new"]);
/**
 * The library sound effect that best matches an item's name: the most of the name's words (4+ letters) in the effect's
 * name, at least one. Pure, for the tests. null when nothing matches.
 */
export function matchSyrinscape(item, effects) {
  const words = String(item.name).toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 4 && !STOP.has(w));
  if (!words.length) return null;
  let best = null, score = 0;
  for (const e of effects) {
    const n = String(e.name).toLowerCase();
    const s = words.filter(w => n.includes(w) || n.includes(w.replace(/s$/, ""))).length;
    if (s > score) { best = e; score = s; }
  }
  return score ? best : null;
}

/**
 * Choose a sound effect from the Storyteller's Syrinscape library for an item (a search box and a list, the best name
 * match chosen). With `allowAi`, a "Make one with AI instead" button too. Returns the chosen id, "ai", or null.
 */
export async function pickSyrinscape(item, { list = null, allowAi = false } = {}) {
  list ??= await syrinscapeEffects();
  if (!list.length) { ui.notifications.warn(t("MTA20.ItemSound.SyrNone")); return null; }
  const rows = list.map(e => `<option value="${esc(e.id)}">${esc(e.name)}${e.set ? ` (${esc(e.set)})` : ""}</option>`).join("");
  const first = matchSyrinscape(item, list);
  let form = null;
  const choice = await foundry.applications.api.DialogV2.wait({
    window: { title: t("MTA20.ItemSound.SyrTitle", { name: item.name }) }, classes: ["mta20", "mta-dialog", "mta-syr-pick"], position: { width: 520 },
    content: `<p class="mta-hint">${t(allowAi ? "MTA20.ItemSound.SyrHintAi" : "MTA20.ItemSound.SyrHint")}</p><input type="search" name="q" placeholder="${esc(t("MTA20.ItemSound.SyrSearch"))}" style="width:100%" autocomplete="off">
      <select name="id" size="14" style="width:100%;height:20em;margin-top:6px">${rows}</select>`,
    render: (ev, dialog) => {
      const el = dialog.element, q = el.querySelector("[name=q]"), sel = el.querySelector("[name=id]");
      form = el;
      if (first) sel.value = first.id;
      q.addEventListener("input", () => { const v = q.value.trim().toLowerCase(); for (const o of sel.options) o.hidden = !!v && !o.textContent.toLowerCase().includes(v); });
      sel.addEventListener("dblclick", () => el.querySelector("button[data-action=use]")?.click());
    },
    buttons: [
      { action: "use", label: "MTA20.ItemSound.SyrUse", icon: "fa-solid fa-music", default: true, callback: (e, b) => b.form.elements.id.value || null },
      ...(allowAi ? [{ action: "ai", label: "MTA20.ItemSound.SyrAi", icon: "fa-solid fa-wand-magic-sparkles", callback: () => "ai" }] : []),
      { action: "cancel", label: "MTA20.Common.Cancel", icon: "fa-solid fa-xmark", callback: () => null }
    ],
    rejectClose: false
  }).catch(() => null);
  if (!choice || choice === "ai") return choice ?? null;
  const e = list.find(x => x.id === choice);
  await item.update({ "system.syrinscape": choice, "system.syrinscapeName": e?.name ?? choice });
  return choice;
}

/** Ask what an item should sound like, filled in from the item; null when cancelled. */
export async function itemSoundPrompt(item) {
  const filled = itemPrompt(item).replace(/( One attack only\.)? No music, no voice\.$/, "");
  const what = await foundry.applications.api.DialogV2.prompt({
    window: { title: t("MTA20.CombatSound.DescribeTitle", { name: item.name }) }, classes: ["mta20", "mta-dialog"],
    content: `<p class="mta-hint">${t("MTA20.CombatSound.DescribeHint")}</p><textarea name="what" rows="3" style="width:100%">${esc(filled)}</textarea>`,
    ok: { label: "MTA20.CombatSound.Make", icon: "fa-solid fa-wand-magic-sparkles", callback: (e, b) => b.form.elements.what.value },
    rejectClose: false
  }).catch(() => null);
  if (what == null) return null;
  return `${String(what).trim().slice(0, 400)}${item.type === "weapon" ? ". One attack only" : ""}. No music, no voice.`;
}

/** Make a sound for an item by hand (sheet or sidebar): asks before replacing one, then what it should sound like. */
export async function makeItemSoundByHand(item) {
  if (item.system.sound || item.system.syrinscape) {
    const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: t("MTA20.ItemSound.ReplaceTitle", { name: item.name }) }, classes: ["mta20", "mta-dialog"],
      content: `<p>${t("MTA20.ItemSound.ReplaceText", { name: esc(item.name) })}</p>`, rejectClose: false }).catch(() => false);
    if (!ok) return null;
  }
  // Syrinscape first when it's there: it costs nothing. The AI only if nothing in the library fits.
  const ai = await canMakeSounds();
  const syr = await syrinscapeEffects();
  if (syr.length) {
    const r = await pickSyrinscape(item, { list: syr, allowAi: ai });
    if (r !== "ai") { if (r) ui.notifications.info(t("MTA20.ItemSound.SyrChosen", { name: item.name })); return r; }
  }
  if (!ai) return null;
  const prompt = await itemSoundPrompt(item);
  if (prompt == null) return null;
  try { const path = await makeItemSound(item, { prompt }); ui.notifications.info(t("MTA20.SphereSound.Made", { name: item.name })); return path; }
  catch (err) { ui.notifications.error(t("MTA20.SphereSound.Failed", { error: err.message })); return null; }
}

/** The usual sound an item plays when it has none of its own (for the sheet's label). */
export function usualSoundLabel(item) {
  const s = item.system ?? {};
  if (item.type === "weapon") return t(`MTA20.CombatSound.Slot.${attackSlot({ kind: s.kind, damageType: s.damage?.type, base: s.damage?.base, clip: s.clip })}`);
  if (["rote", "wonder"].includes(item.type)) return t("MTA20.ItemSound.SphereSound");
  if (["ritual", "path", "phenomenon"].includes(item.type)) return t("MTA20.ItemSound.SorcerySound");
  return t("MTA20.ItemSound.None");
}

/* ---------------- the Items sidebar: a button on each item, and the right-click menu ---------------- */
const sidebarCan = (item, user = game.user) => !!item && canHaveSound(item) && (!!user?.isGM || !!item.testUserPermission?.(user, "OWNER"));

/**
 * The Items sidebar's sound button for an item and a user: null (none: can't edit it, or no AI and no sound yet), or
 * { has, make } (has a sound; can make one with the AI). Pure apart from the permission check, for the tests.
 */
export function sidebarButton(item, { user = game.user, ai = false, syr = false } = {}) {
  if (!sidebarCan(item, user)) return null;
  const has = !!(item.system?.sound || item.system?.syrinscape);
  const pick = !!syr && !!user?.isGM;   // Syrinscape (not AI, any tier): the Storyteller who controls it
  if (!ai && !pick && !has) return null;
  return { has, make: !!ai, ...(pick ? { syr: true } : {}) };
}

function registerItemDirectorySounds() {
  Hooks.on("renderItemDirectory", async (app, html) => {
    const root = html?.nodeType === 1 ? html : html?.[0];
    if (!root) return;
    const ai = await canMakeSounds();
    const syr = game.user.isGM && await import("./syrinscape.mjs").then(Syr => Syr.syrinscapeAvailable()).catch(() => false);
    for (const li of root.querySelectorAll("li.directory-item.entry, li.directory-item[data-entry-id]")) {
      const item = game.items.get(li.dataset.entryId ?? li.dataset.documentId);
      li.querySelector(".mta-item-sound-btn")?.remove();
      const state = sidebarButton(item, { ai, syr });
      if (!state) continue;
      const has = state.has;
      const b = document.createElement("a");
      b.className = `mta-item-sound-btn${has ? " has" : ""}${ai || state.syr ? "" : " disabled"}${ai ? " mta-ai mta-ai-icon" : ""}`;
      b.setAttribute("role", "button"); b.tabIndex = 0;
      const tip = ai ? (has ? t("MTA20.ItemSound.SidebarHas") : t("MTA20.ItemSound.SidebarMake"))
        : state.syr ? (has ? t("MTA20.ItemSound.SidebarHasSyr") : t("MTA20.ItemSound.SidebarSyr")) : t("MTA20.ItemSound.SidebarHasNoAi");
      b.dataset.tooltip = tip; b.setAttribute("aria-label", tip);
      b.innerHTML = `<i class="fa-solid ${has ? "fa-volume-high" : "fa-volume-off"}"></i>`;
      const run = async ev => {
        ev.preventDefault(); ev.stopPropagation();
        if (ev.altKey || (!ai && !state.syr)) { if (has) itemSound(item); return; }
        b.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i>`;
        await makeItemSoundByHand(item);
        app.render?.();
      };
      b.addEventListener("click", run);
      b.addEventListener("keydown", ev => { if (ev.key === "Enter" || ev.key === " ") run(ev); });
      li.append(b);
    }
  });
  Hooks.on("getItemContextOptions", (app, options) => {
    const itemOf = li => game.items.get(li?.dataset?.entryId ?? li?.dataset?.documentId);
    options.push({ label: "MTA20.ItemSound.MenuMake", icon: "fa-solid fa-wand-magic-sparkles", visible: li => sidebarCan(itemOf(li)) && sfxOk(),
      onClick: async (ev, li) => { await makeItemSoundByHand(itemOf(li)); ui.items?.render?.(); } });
    options.push({ label: "MTA20.ItemSound.MenuSyr", icon: "fa-solid fa-music", visible: li => sidebarCan(itemOf(li)) && game.user.isGM && syrOk(),
      onClick: async (ev, li) => { await pickSyrinscape(itemOf(li)); ui.items?.render?.(); } });
    options.push({ label: "MTA20.ItemSound.MenuPlay", icon: "fa-solid fa-play", visible: li => hasOwnSound(itemOf(li)),
      onClick: (ev, li) => itemSound(itemOf(li)) });
  });
  Hooks.on("getFolderContextOptions", (app, options) => {
    const folderOf = h => fromUuidSync(h.closest?.(".directory-item")?.dataset.uuid);
    options.push({ label: "MTA20.ItemSound.MenuFolder", icon: "fa-solid fa-volume-high",
      visible: h => { const f = folderOf(h); return f?.type === "Item" && !f.pack && game.user.isGM && sfxOk(); },
      onClick: (ev, h) => folderSounds(folderOf(h)) });
  });
}

let _syrOk = false;
const syrOk = () => { import("./syrinscape.mjs").then(Syr => { _syrOk = Syr.syrinscapeAvailable(); }).catch(() => {}); return _syrOk; };
Hooks.once("ready", () => syrOk());
/** Synchronous check for menus (the AI tier and a Sound effects key); the button checks upload rights too. */
let _sfxOk = false;
const sfxOk = () => { canMakeSounds().then(v => { _sfxOk = v; }); return _sfxOk; };
Hooks.once("ready", () => sfxOk());

/** "Make missing sounds" on an Items folder: counts first, says the rough cost, makes them on a yes. */
export async function folderSounds(folder) {
  if (!folder) return;
  const ids = new Set([folder.id, ...folder.getSubfolders(true).map(f => f.id)]);
  const items = game.items.filter(i => ids.has(i.folder?.id) && canHaveSound(i) && !i.system.sound && !i.system.syrinscape);
  if (!items.length) return ui.notifications.info(t("MTA20.ItemSound.FolderNone", { name: folder.name }));
  const { sfxCost } = await import("../ai/audio-gen.mjs");
  const n = Math.min(25, items.length);
  const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: t("MTA20.ItemSound.FolderTitle", { name: folder.name }) }, classes: ["mta20", "mta-dialog"],
    content: `<p>${t("MTA20.ItemSound.FolderText", { n: items.length, make: n, cost: (n * sfxCost(1.5)).toFixed(2) })}</p>`, rejectClose: false }).catch(() => false);
  if (!ok) return;
  ui.notifications.info(t("MTA20.ItemSound.FolderWorking", { n }));
  const r = await makeMissingItemSounds(items, { max: 25, feature: "Item sounds" });
  ui.notifications.info(t("MTA20.ItemSound.FolderDone", { made: r.made.length, reused: r.reused.length + r.syrinscape.length, left: r.left, cost: r.cost.toFixed(2) }));
  ui.items?.render?.();
}

/* ---------------- the Storyteller's window ---------------- */
const { ApplicationV2 } = foundry.applications.api;
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));

export class CombatSoundApp extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "mta20-combat-sounds", classes: ["mta20", "mta-sphere-sounds", "mta-combat-sounds"],
    window: { title: "MTA20.CombatSound.Title", icon: "fa-solid fa-gun", resizable: true },
    position: { width: 640, height: 720 },
    actions: { preview: CombatSoundApp.#onPreview, pick: CombatSoundApp.#onPick, clear: CombatSoundApp.#onClear, generate: CombatSoundApp.#onGenerate,
      wpick: CombatSoundApp.#onWeaponPick, wgen: CombatSoundApp.#onWeaponGen, wclear: CombatSoundApp.#onWeaponClear, wplay: CombatSoundApp.#onWeaponPlay }
  };
  /** The weapons on this scene's tokens, for their own sounds. */
  static weaponsHere() {
    const out = [], seen = new Set();
    for (const tk of canvas?.scene?.tokens ?? []) for (const w of tk.actor?.items?.filter(i => i.type === "weapon") ?? []) {
      if (seen.has(w.uuid)) continue; seen.add(w.uuid); out.push({ w, who: tk.name });
    }
    return out;
  }
  async _renderHTML() {
    const files = S("combatSoundFiles") ?? {};
    const ai = await canMakeSounds();
    const row = k => `<tr><td><b>${esc(t(`MTA20.CombatSound.Slot.${k}`))}</b></td><td><small>${files[k] ? esc(files[k].split("/").pop()) : t("MTA20.SphereSound.BuiltIn")}</small></td><td class="ctl">
        <a class="mta-btn small" data-action="preview" data-k="${k}" data-tooltip="${t("MTA20.SphereSound.Preview")}"><i class="fa-solid fa-play"></i></a>
        <a class="mta-btn small" data-action="pick" data-k="${k}" data-tooltip="${t("MTA20.SphereSound.Pick")}"><i class="fa-solid fa-folder-open"></i></a>
        ${ai ? `<a class="mta-btn small mta-ai" data-action="generate" data-k="${k}" data-tooltip="${t("MTA20.SphereSound.Generate")}"><i class="fa-solid fa-wand-magic-sparkles"></i></a>` : ""}
        ${files[k] ? `<a class="mta-btn small" data-action="clear" data-k="${k}" data-tooltip="${t("MTA20.SphereSound.Clear")}"><i class="fa-solid fa-rotate-left"></i></a>` : ""}</td></tr>`;
    const weapons = CombatSoundApp.weaponsHere();
    const wrow = ({ w, who }) => `<tr><td><b>${esc(w.name)}</b> <small>${esc(who)}</small></td><td><small>${w.system.syrinscape ? esc(t("MTA20.CombatSound.SyrLabel", { name: w.system.syrinscapeName || w.system.syrinscape })) : w.system.sound ? esc(w.system.sound.split("/").pop()) : esc(t(`MTA20.CombatSound.Slot.${attackSlot({ kind: w.system.kind, damageType: w.system.damage?.type, base: w.system.damage?.base, clip: w.system.clip })}`))}</small></td><td class="ctl">
        <a class="mta-btn small" data-action="wplay" data-u="${w.uuid}" data-tooltip="${t("MTA20.SphereSound.Preview")}"><i class="fa-solid fa-play"></i></a>
        <a class="mta-btn small" data-action="wpick" data-u="${w.uuid}" data-tooltip="${t("MTA20.SphereSound.Pick")}"><i class="fa-solid fa-folder-open"></i></a>
        ${ai ? `<a class="mta-btn small mta-ai" data-action="wgen" data-u="${w.uuid}" data-tooltip="${t("MTA20.CombatSound.WeaponGenerate")}"><i class="fa-solid fa-wand-magic-sparkles"></i></a>` : ""}
        ${w.system.sound ? `<a class="mta-btn small" data-action="wclear" data-u="${w.uuid}" data-tooltip="${t("MTA20.CombatSound.WeaponClear")}"><i class="fa-solid fa-rotate-left"></i></a>` : ""}</td></tr>`;
    const div = document.createElement("div");
    div.innerHTML = `<p class="mta-hint">${t("MTA20.CombatSound.Hint")}</p>
      <h3>${t("MTA20.CombatSound.GroupAttacks")}</h3><table class="mta-sound-table">${ATTACK_SLOTS.map(row).join("")}</table>
      <h3>${t("MTA20.CombatSound.GroupWeapons")}</h3>${weapons.length ? `<table class="mta-sound-table mta-weapon-sounds">${weapons.map(wrow).join("")}</table>` : `<p class="mta-hint">${t("MTA20.CombatSound.NoWeapons")}</p>`}
      ${ai ? "" : `<p class="mta-hint">${t("MTA20.CombatSound.NoAi")}</p>`}`;
    return div;
  }
  _replaceHTML(result, content) { content.replaceChildren(result); }
  static #onPreview(e, el) { playCombatSound({ slot: el.dataset.k }); }
  static async #set(k, path) { const f = { ...(S("combatSoundFiles") ?? {}) }; if (path) f[k] = path; else delete f[k]; await game.settings.set("mta20", "combatSoundFiles", f); }
  static #onPick(e, el) {
    const k = el.dataset.k, FP = foundry.applications.apps.FilePicker.implementation;
    new FP({ type: "audio", current: S("combatSoundFiles")?.[k] ?? "", callback: async path => { await CombatSoundApp.#set(k, path); this.render(); } }).render(true);
  }
  static async #onClear(e, el) { await CombatSoundApp.#set(el.dataset.k, null); this.render(); }
  static async #onGenerate(e, el) {
    const k = el.dataset.k;
    el.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i>`;
    try {
      await CombatSoundApp.#set(k, await makeSound(`Short sound effect for a fight: ${PROMPT[k]}. No music, no voice.`, k));
      ui.notifications.info(t("MTA20.SphereSound.Made", { name: t(`MTA20.CombatSound.Slot.${k}`) }));
    } catch (err) { ui.notifications.error(t("MTA20.SphereSound.Failed", { error: err.message })); }
    this.render();
  }
  static #onWeaponPlay(e, el) { const w = fromUuidSync(el.dataset.u); if (w) playCombatSound({ slot: attackSlot({ kind: w.system.kind, damageType: w.system.damage?.type, base: w.system.damage?.base, clip: w.system.clip }), weapon: w.uuid }); }
  static #onWeaponPick(e, el) {
    const w = fromUuidSync(el.dataset.u), FP = foundry.applications.apps.FilePicker.implementation;
    if (w) new FP({ type: "audio", current: w.system.sound ?? "", callback: async path => { await w.update({ "system.sound": path }); this.render(); } }).render(true);
  }
  static async #onWeaponClear(e, el) { const w = fromUuidSync(el.dataset.u); if (w) await w.update({ "system.sound": "" }); this.render(); }
  static async #onWeaponGen(e, el) {
    const w = fromUuidSync(el.dataset.u);
    if (!w) return;
    const prompt = await weaponSoundPrompt(w);
    if (prompt == null) return;
    el.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i>`;
    try { await makeWeaponSound(w, { prompt }); ui.notifications.info(t("MTA20.SphereSound.Made", { name: w.name })); }
    catch (err) { ui.notifications.error(t("MTA20.SphereSound.Failed", { error: err.message })); }
    this.render();
  }
}

/** Ask what the weapon should sound like, with a description filled in from the weapon; null when cancelled. */
export async function weaponSoundPrompt(weapon) {
  const what = await foundry.applications.api.DialogV2.prompt({
    window: { title: t("MTA20.CombatSound.DescribeTitle", { name: weapon.name }) }, classes: ["mta20", "mta-dialog"],
    content: `<p class="mta-hint">${t("MTA20.CombatSound.DescribeHint")}</p><textarea name="what" rows="3" style="width:100%">${esc(weaponPrompt(weapon).replace(/ One attack only\. No music, no voice\.$/, ""))}</textarea>`,
    ok: { label: "MTA20.CombatSound.Make", icon: "fa-solid fa-wand-magic-sparkles", callback: (e, b) => b.form.elements.what.value },
    rejectClose: false
  }).catch(() => null);
  if (what == null) return null;
  return `${String(what).trim().slice(0, 400)}. One attack only. No music, no voice.`;
}
