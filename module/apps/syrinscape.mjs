/**
 * Syrinscape, built in (no extra module needed): plays moods and elements from the Storyteller's Syrinscape library in
 * every connected browser, through Foundry's own audio.
 *
 * Ported from the "Syrinscape Controller" Foundry module by MetaMorphic Digital (MIT licence,
 * https://github.com/MetaMorphic-Digital/syrinscape-control), commit 7d3150d3f95458bf155a53a9785a8066f95381e8:
 * the player start-up, the control calls and the library listing. Copyright (c) 2025 MetaMorphic Digital; the MIT
 * notice is in licenses/syrinscape-control-LICENSE.txt.
 *
 * Syrinscape's own player (lib/player.js, lib/integration.js in that repository) is not copied into this system: it is
 * loaded at run time from jsDelivr, pinned to that commit and checked with Subresource Integrity, so a changed file is
 * refused by the browser.
 *
 * The Storyteller's auth token (from https://syrinscape.com/account/auth-token/) stays in the Storyteller's own browser
 * (a client setting, never stored in the world or sent to players): Syrinscape says not to share it. That browser
 * controls the sound and publishes its Syrinscape session ID to the world. Each player's browser joins that session
 * as an anonymous Syrinscape listener with its own token, which Syrinscape's player creates by itself
 * (docs.syrinscape.com: "Use the GM's session ID for all users"). Listeners hear; only the Storyteller controls.
 * (The Syrinscape Controller module instead shares the Storyteller's token with every browser.)
 * If the "Syrinscape Controller" module is installed and active, this code stays out of its way and uses it instead.
 *
 * Syrinscape isn't AI: its window (Storyteller tools → Syrinscape, or Game Settings) is there at every feature tier.
 */
import { t } from "../i18n.mjs";

const COMMIT = "7d3150d3f95458bf155a53a9785a8066f95381e8";
const CDN = `https://cdn.jsdelivr.net/gh/MetaMorphic-Digital/syrinscape-control@${COMMIT}/lib`;
const SRI = {
  "player.js": "sha384-dlYsWWy68zXItgy2ATuqipMmf37rEs6etGeCVM3GjeYsmUsQ1+Gxugk/C+9AOKZ7",
  "integration.js": "sha384-lNMKdYONqyeGozWYDyscS6imqXVnY5kOa60Kpf3pK5hg1UHUb+cREHYFtOFvbnFX"
};
const API = "https://syrinscape.com/online/frontend-api";
const S = (k, d = "") => { try { return game.settings.get("mta20", k); } catch { return d; } };

let loading = null, starting = null, started = false;
export const moduleActive = () => !!game.modules.get("syrinscape-control")?.active;
/** This browser controls Syrinscape: a Storyteller with their token here. */
const controller = () => game.user.isGM && !!S("syrinscapeGmToken");

export function registerSyrinscape() {
  // The Storyteller's token: this browser only.
  game.settings.register("mta20", "syrinscapeGmToken", { scope: "client", config: false, type: String, default: "", onChange: () => foundry.utils.debouncedReload?.() });
  // Whether the table uses Syrinscape (players' browsers then join as listeners). No secret in it.
  game.settings.register("mta20", "syrinscapeEnabled", { scope: "world", config: false, type: Boolean, default: false,
    onChange: v => { if (v && !game.user.isGM && !started && !moduleActive()) start().catch(err => console.warn("mta20 | Syrinscape", err)); } });
  // v1.8.38-v1.8.40 kept the token in the world; it is moved into the Storyteller's browser and cleared there.
  game.settings.register("mta20", "syrinscapeToken", { scope: "world", config: false, type: String, default: "" });
  game.settings.register("mta20", "syrinscapeSession", { scope: "world", config: false, type: String, default: "",
    onChange: v => { if (globalThis.syrinscape?.config && !game.user.isGM) syrinscape.config.sessionId = v; } });
  game.settings.register("mta20", "syrinscapeLibrary", { scope: "world", config: false, type: Object, default: {} });
  game.settings.registerMenu("mta20", "syrinscapeMenu", { name: "MTA20.Settings.syrinscapeMenu.Name", label: "MTA20.Settings.syrinscapeMenu.Label",
    hint: "MTA20.Settings.syrinscapeMenu.Hint", icon: "fa-solid fa-music", type: SyrinscapeApp, restricted: true });
  Hooks.once("ready", async () => {
    if (game.user.isGM && S("syrinscapeToken")) {
      const old = S("syrinscapeToken");
      await game.settings.set("mta20", "syrinscapeEnabled", true);
      await game.settings.set("mta20", "syrinscapeToken", "");
      if (!S("syrinscapeGmToken")) return game.settings.set("mta20", "syrinscapeGmToken", old);   // reloads this browser
    }
    if (moduleActive()) return;
    if (controller() || (!game.user.isGM && S("syrinscapeEnabled", false))) start().catch(err => console.warn("mta20 | Syrinscape", err));
  });
  Hooks.on("globalAmbientVolumeChanged", v => { if (started) syrinscape.player.audioSystem.setLocalVolume(v); });
}

/** Load Syrinscape's player scripts (pinned, integrity-checked). */
function loadScripts() {
  loading ??= Promise.all(Object.entries(SRI).map(([file, hash]) => new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = `${CDN}/${file}`; s.integrity = hash; s.crossOrigin = "anonymous"; s.async = false;
    s.onload = resolve; s.onerror = () => reject(new Error(t("MTA20.Syrinscape.Error.Load", { file })));
    document.head.append(s);
  })));
  return loading;
}

/** Start the player in this browser (as the Syrinscape Controller module does); once, however often it is asked. */
function start() {
  starting ??= startPlayer().catch(err => { starting = null; throw err; });
  return starting;
}
async function startPlayer() {
  await loadScripts();
  if (!globalThis.syrinscape?.player) throw new Error(t("MTA20.Syrinscape.Error.NoPlayer"));
  // Foundry's audio waits for a first click or key; don't hang on it (the player starts silent and plays once it unlocks).
  await Promise.race([game.audio.unlock, new Promise(r => setTimeout(r, 3000))]);
  await new Promise((resolve, reject) => { setTimeout(() => reject(new Error(t("MTA20.Syrinscape.Error.NoAnswer"))), 20000); syrinscape.player.init({
    async configure() {
      syrinscape.config.audioContext = game.audio.environment;
      // The Storyteller signs in with their token; a listener keeps the anonymous token Syrinscape's player made.
      if (controller()) syrinscape.config.token = S("syrinscapeGmToken");
      await syrinscape.config.sync();
      if (controller()) await game.settings.set("mta20", "syrinscapeSession", syrinscape.config.sessionId);
      else syrinscape.config.sessionId = S("syrinscapeSession");
      resolve();
    },
    onActive() { try { syrinscape.player.audioSystem.setLocalVolume(game.settings.get("core", "globalAmbientVolume")); } catch { /* default */ } },
    onInactive() {}
  }); });
  started = true;
  console.log("mta20 | Syrinscape player started");
}

/** True when Syrinscape can be used: built in (token set) or through the Syrinscape Controller module. */
export const syrinscapeAvailable = () => moduleActive() ? !!globalThis.syrinscapeControl?.utils : controller();

async function ready() {
  if (moduleActive()) return;
  if (!controller()) throw new Error(game.user.isGM ? t("MTA20.Syrinscape.Error.NoToken") : t("MTA20.Syrinscape.Error.NotGm"));
  if (!started) await start();
}
const bare = (id, p) => String(id).replace(new RegExp(`^${p}:`), "").trim();

export async function playMood(id) { if (moduleActive()) return syrinscapeControl.utils.playMood(id); await ready(); return syrinscape.player.controlSystem.startMood(bare(id, "m")); }
export async function stopMood(id) { if (moduleActive()) return syrinscapeControl.utils.stopMood(id); await ready(); return syrinscape.player.controlSystem.stopMood(bare(id, "m")); }
export async function playElement(id) { if (moduleActive()) return syrinscapeControl.utils.playElement(id); await ready(); return syrinscape.player.controlSystem.startElements([bare(id, "e")]); }
export async function stopElement(id) { if (moduleActive()) return syrinscapeControl.utils.stopElement(id); await ready(); return syrinscape.player.controlSystem.stopElements([bare(id, "e")]); }
export async function stopAll() { if (moduleActive()) return syrinscapeControl.utils.stopAll(); await ready(); return syrinscape.player.controlSystem.stopAll(); }

/**
 * The Storyteller's Syrinscape library: [{ id ("m:…" / "e:…"), name, kind ("mood"|"element"), set }]. Downloaded once
 * (remote-control-links) and kept in the world; `refresh` downloads it again.
 */
export async function library({ refresh = false } = {}) {
  if (moduleActive()) {
    const data = globalThis.syrinscapeControl?.storage?.soundData;
    return data ? [...data.values()].map(norm).filter(e => e.id) : [];
  }
  let data = S("syrinscapeLibrary", {});
  if (refresh || foundry.utils.isEmpty(data)) {
    if (!game.user.isGM) return [];
    await ready();
    await syrinscape.config.init?.();
    const res = await fetch("https://syrinscape.com/account/remote-control-links/", { mode: "cors", signal: AbortSignal.timeout(20000),
      headers: { Accept: "application/json", authorization: `token ${S("syrinscapeGmToken")}` } });
    if (!res.ok) throw new Error(t("MTA20.Syrinscape.Error.Library", { status: res.status }));
    const list = await res.json();
    data = Object.fromEntries((list ?? []).map(e => [e.id, e]));
    await game.settings.set("mta20", "syrinscapeLibrary", data);
  }
  return Object.values(data).map(norm).filter(e => e.id);
}
function norm(e) {
  const id = String(e.id ?? e.pk ?? "");
  return { id, name: e.name ?? e.title ?? id, kind: (e.type ?? (id.startsWith("m:") ? "mood" : "element")) === "mood" ? "mood" : "element", set: e.soundset ?? e.soundset_name ?? "" };
}

/** Check the token and report the library size (for the settings window). */
export async function testSyrinscape() {
  const lib = await library({ refresh: true });
  return { moods: lib.filter(e => e.kind === "mood").length, elements: lib.filter(e => e.kind === "element").length };
}
export { API as SYRINSCAPE_API };

/* ---------------- the Storyteller's window ---------------- */
const { ApplicationV2 } = foundry.applications.api;
const esc = v => foundry.utils.escapeHTML(String(v ?? ""));

/** Connect Syrinscape: the token (this browser only), a test that lists the library, and what's in it. */
export class SyrinscapeApp extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "mta20-syrinscape", classes: ["mta20", "mta-syrinscape"], tag: "form",
    window: { title: "MTA20.Syrinscape.Title", icon: "fa-solid fa-music", resizable: true }, position: { width: 560 },
    form: { handler: SyrinscapeApp.#onSave, closeOnSubmit: false },
    actions: { test: SyrinscapeApp.#onTest, reveal: SyrinscapeApp.#onReveal }
  };
  async _renderHTML() {
    const div = document.createElement("div");
    if (moduleActive()) { div.innerHTML = `<p class="mta-hint"><i class="fa-solid fa-check mta-good"></i> ${t("MTA20.Syrinscape.Module")}</p>`; return div; }
    if (!game.user.isGM) { div.innerHTML = `<p class="mta-hint">${t("MTA20.Syrinscape.GmOnly")}</p>`; return div; }
    const lib = S("syrinscapeLibrary", {}); const n = Object.keys(lib ?? {}).length;
    div.innerHTML = `<p class="mta-hint">${t("MTA20.Syrinscape.Hint")}</p>
      <div class="mta-form-row"><label class="grow">${t("MTA20.Syrinscape.Token")}
        <span class="mta-key-row"><input type="password" name="token" value="${esc(S("syrinscapeGmToken"))}" autocomplete="off" placeholder="${esc(t("MTA20.Syrinscape.TokenPlaceholder"))}"/><a data-action="reveal" data-tooltip="${esc(t("MTA20.Syrinscape.ShowHide"))}" aria-label="${esc(t("MTA20.Syrinscape.ShowHide"))}" role="button" tabindex="0"><i class="fa-solid fa-eye"></i></a></span></label></div>
      <p class="mta-hint" data-syr-result>${n ? esc(t("MTA20.Syrinscape.LibrarySize", { n })) : ""}</p>
      <p class="mta-hint">${t("MTA20.Syrinscape.Uses")}</p>
      <footer class="mta-dialog-buttons"><button type="button" class="mta-btn" data-action="test"><i class="fa-solid fa-plug"></i> ${t("MTA20.Syrinscape.Test")}</button>
        <button type="submit" class="mta-btn active"><i class="fa-solid fa-floppy-disk"></i> ${t("MTA20.Common.Save")}</button></footer>`;
    return div;
  }
  _replaceHTML(result, content) { content.replaceChildren(result); }
  static async #save(form) {
    const token = String(new foundry.applications.ux.FormDataExtended(form).object.token ?? "").trim();
    if (token === S("syrinscapeGmToken")) return false;
    await game.settings.set("mta20", "syrinscapeEnabled", !!token);   // players' browsers join (or stop) as listeners
    await game.settings.set("mta20", "syrinscapeGmToken", token);     // this browser only; reloads it
    return true;
  }
  static async #onSave(event, form) { await SyrinscapeApp.#save(form); }
  static #onReveal(event, el) { const i = el.closest(".mta-key-row")?.querySelector("input"); if (i) i.type = i.type === "password" ? "text" : "password"; }
  static async #onTest() {
    const out = this.element.querySelector("[data-syr-result]");
    try {
      if (await SyrinscapeApp.#save(this.element)) return;   // a new token reloads this browser; test after it
      if (out) out.textContent = t("MTA20.Syrinscape.Asking");
      const r = await testSyrinscape();
      if (out) out.textContent = t("MTA20.Syrinscape.Connected", { moods: r.moods, elements: r.elements });
    } catch (err) { if (out) out.textContent = err.message; }
  }
}
