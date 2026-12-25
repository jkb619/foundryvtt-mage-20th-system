/**
 * Combat sounds: a short sound when an attack is made, and another for how it turned out (a wound, a miss, a
 * dodge, armour taking it, a botch).
 *  - Built in: every sound is synthesised live with Web Audio (no files), so a fight sounds like one with nothing
 *    set up.
 *  - The Storyteller can give any kind of attack or result a sound file of their own, or have the AI make one with
 *    a Sound effects key (Hub → Combat sounds). A weapon can have a sound of its own (its sheet's Sound field), which
 *    plays instead of its kind's.
 *  - The AI Game Master (AI Storyteller, level 3) makes the missing weapon sounds itself when a game or a fight starts.
 *  - Everyone hears them; each player can turn them off ("Combat sounds"); they play at Foundry's interface volume.
 * Fed by the attack, defence and soak code (dice/combat.mjs), shared over the system socket. Each client looks the
 * file up itself (the message carries only the slot and the weapon's UUID), so no one can make others play a URL.
 */
import { t } from "../i18n.mjs";
import { kit, output } from "./sphere-sound.mjs";
import { localSrc } from "../socket-guard.mjs";

const SOCKET = "system.mta20";
export const ATTACK_SLOTS = ["gunfire", "heavy", "blade", "blunt", "unarmed", "thrown"];
export const RESULT_SLOTS = ["hit", "miss", "dodge", "armour", "botch"];
const SLOTS = [...ATTACK_SLOTS, ...RESULT_SLOTS];
/** The statuses a weapon's hit can leave (each one the roll conditions already read). */
export const ON_HIT = ["stun", "sedated", "prone", "blind", "fear", "sleep"];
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
const SHAPE = { gunfire: [0.8, 0.5], heavy: [0.9, 0.9], blade: [0.6, 0.5], blunt: [0.7, 0.5], unarmed: [0.6, 0.45], thrown: [0.5, 0.5],
  hit: [0.75, 0.5], miss: [0.45, 0.5], dodge: [0.5, 0.45], armour: [0.6, 0.5], botch: [0.6, 0.9] };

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
  Hooks.once("ready", () => game.socket.on(SOCKET, msg => { if (msg?.action === "combat-sound") playCombatSound(msg); }));
}

/** Send a sound to everyone and play it here. slot: an attack or result slot; weapon: the weapon's UUID, if any. */
export function combatSound(slot, { weapon = "", delay = 0 } = {}) {
  if (!SLOTS.includes(slot)) return null;
  const msg = { action: "combat-sound", slot, weapon: typeof weapon === "string" ? weapon : weapon?.uuid ?? "", delay: Math.max(0, Math.min(2000, Number(delay) || 0)) };
  try { game.socket.emit(SOCKET, msg); } catch { /* offline */ }
  playCombatSound(msg);
  return msg;
}

/** The file for a slot (and weapon), or "" for the built-in sound. */
export function soundFileFor(slot, weapon = "") {
  const w = weapon ? fromUuidSync(weapon) : null;
  const own = ATTACK_SLOTS.includes(slot) && w?.type === "weapon" ? w.system.sound : "";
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
    case "hit": thud(0, 80, 1); env(filter(noise(0.2, 0.02), "bandpass", 500, 1.5), 0.01, 0.4, 0.22, 0.02); break;
    case "miss": swish(0, 2500, 500, 0.4, 0.5); break;
    case "dodge": swish(0, 700, 2600, 0.2, 0.6); env(filter(noise(0.08, 0.22), "bandpass", 3000, 3), 0.003, 0.35, 0.3, 0.22); break;
    case "armour": [1250, 1720, 2480].forEach((f, i) => env(osc("triangle", f), 0.002, 0.45 / (i + 1), T)); thud(0, 160, 0.5); break;
    case "botch": for (let i = 0; i < 5; i++) env(filter(noise(0.05, i * 0.1), "bandpass", 1800 - i * 200, 4), 0.002, 0.5, i * 0.1 + 0.06, i * 0.1); thud(0.5, 90, 0.6); break;
  }
}

/* ---------------- making sounds with the AI ---------------- */
const PROMPT = { gunfire: "a single pistol or rifle shot indoors", heavy: "a short burst from a heavy automatic weapon", blade: "a blade slashing through the air and striking",
  blunt: "a heavy blunt weapon swung and landing with a thud", unarmed: "a fast martial-arts strike: a whoosh and a solid impact", thrown: "a thrown object whistling through the air",
  hit: "a body hit hard: a heavy muffled impact", miss: "an attack missing: a whoosh past the ear", dodge: "someone dodging fast: a swish of clothing and a scuff of shoes",
  armour: "a blow glancing off body armour: a dull metallic clank", botch: "a weapon fumbled: clattering to the floor" };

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
  return storeImage(blob, "mta20-audio", `combat-${String(name).toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40)}-${Date.now().toString(36)}.mp3`);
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

/**
 * The AI Game Master's sounds: every equipped weapon of these actors that has no sound of its own gets one (at most
 * `max`, to keep the cost small). Returns the names of the weapons it made sounds for.
 */
export async function makeMissingWeaponSounds(actors, { max = 8, feature = "AI Storyteller" } = {}) {
  if (!(await canMakeSounds())) return [];
  const seen = new Set(), made = [];
  for (const a of actors) for (const w of a?.items?.filter(i => i.type === "weapon" && i.system.equipped !== false && !i.system.sound) ?? []) {
    if (made.length >= max || seen.has(w.uuid)) continue;
    seen.add(w.uuid);
    try { await makeWeaponSound(w, { feature }); made.push(w.name); } catch (err) { console.warn("mta20 | weapon sound", err); break; }
  }
  return made;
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
    const wrow = ({ w, who }) => `<tr><td><b>${esc(w.name)}</b> <small>${esc(who)}</small></td><td><small>${w.system.sound ? esc(w.system.sound.split("/").pop()) : esc(t(`MTA20.CombatSound.Slot.${attackSlot({ kind: w.system.kind, damageType: w.system.damage?.type, base: w.system.damage?.base, clip: w.system.clip })}`))}</small></td><td class="ctl">
        <a class="mta-btn small" data-action="wplay" data-u="${w.uuid}" data-tooltip="${t("MTA20.SphereSound.Preview")}"><i class="fa-solid fa-play"></i></a>
        <a class="mta-btn small" data-action="wpick" data-u="${w.uuid}" data-tooltip="${t("MTA20.SphereSound.Pick")}"><i class="fa-solid fa-folder-open"></i></a>
        ${ai ? `<a class="mta-btn small mta-ai" data-action="wgen" data-u="${w.uuid}" data-tooltip="${t("MTA20.CombatSound.WeaponGenerate")}"><i class="fa-solid fa-wand-magic-sparkles"></i></a>` : ""}
        ${w.system.sound ? `<a class="mta-btn small" data-action="wclear" data-u="${w.uuid}" data-tooltip="${t("MTA20.CombatSound.WeaponClear")}"><i class="fa-solid fa-rotate-left"></i></a>` : ""}</td></tr>`;
    const div = document.createElement("div");
    div.innerHTML = `<p class="mta-hint">${t("MTA20.CombatSound.Hint")}</p>
      <h3>${t("MTA20.CombatSound.GroupAttacks")}</h3><table class="mta-sound-table">${ATTACK_SLOTS.map(row).join("")}</table>
      <h3>${t("MTA20.CombatSound.GroupResults")}</h3><table class="mta-sound-table">${RESULT_SLOTS.map(row).join("")}</table>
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
