/**
 * The AI Storyteller: one window to run a game with the AI as the Game master (the co-GM at level 3), for a group or
 * for one player alone.
 *
 *  Start game (Storyteller only)
 *    - checks the setup and says what's missing, each with a button to fix it: the Full tier (the co-GM), an AI text
 *      key, and a player with an assigned character (or, playing alone, a character to play);
 *    - sets the co-GM to level 3 (Game master); "Drafts first" stays as the Storyteller has it;
 *    - the adventure: carries on the one in progress, or makes one (a new one, or a follow-up of the last played);
 *    - posts "waiting for players" to chat and shows who has joined, with their characters, as they join.
 *  Start playing
 *    - the co-GM's "Start the session": it reads the story notes and the last recap, opens the scene and asks what the
 *      players do. The same for a group and for one player.
 *  Solo in one window
 *    - with no player connected, the Storyteller can play a character themself: what they type in chat is spoken in
 *      character as that character (soloChat) and reaches the AI (setting cogmSolo; soloLine in cogm.mjs: never out of
 *      character (/ooc), whispers, commands or the AI's own posts). A bar by the chat box says so, with Stop. Solo turns
 *      off by itself when a player connects, when the world loads again, or when the character is gone.
 *
 *  Fight sounds
 *    - At level 3 the AI Game Master makes the sounds a fight needs: when the game starts (the scene's characters) and
 *      when a combat starts (its combatants), each equipped weapon without a sound of its own gets one made from its
 *      name and description (apps/combat-sound.mjs), if there is a Sound effects key. A note to the Storyteller says which.
 *
 * At a tier without the co-GM the window says so and nothing calls the AI; without a key it calls nothing either.
 */
import { t } from "../i18n.mjs";
import { tierAllows } from "../tiers.mjs";
import { aiReady } from "../ai/providers.mjs";

const { ApplicationV2 } = foundry.applications.api;
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const S = (k, d) => { try { return game.settings.get("mta20", k); } catch { return d; } };
const PCS = ["mage", "mortal", "sorcerer"];

/** Players (not the Storyteller) with an assigned character; `active` only those connected now. */
export function playersWithCharacters({ active = false } = {}) {
  return game.users.filter(u => !u.isGM && u.character && (!active || u.active)).map(u => ({ id: u.id, name: u.name, active: u.active, character: u.character.name, actor: u.character.id }));
}
/** Characters the Storyteller could play alone: the players' characters first, then any player-character type. */
export function soloChoices() {
  const seen = new Set(), out = [];
  for (const u of game.users) if (!u.isGM && u.character && !seen.has(u.character.id)) { seen.add(u.character.id); out.push(u.character); }
  for (const a of game.actors) if (!seen.has(a.id) && PCS.includes(a.type) && (a.hasPlayerOwner || a.type === "mage")) { seen.add(a.id); out.push(a); }
  return out;
}

/** What Start game needs, each { id, ok, label, fix? }. `solo`: the Storyteller plays alone (a character, no players). */
export function readiness({ solo = false } = {}) {
  const players = playersWithCharacters();
  return [
    { id: "tier", ok: tierAllows("cogm"), label: t("MTA20.AiSession.Check.Tier"), fix: "tier" },
    { id: "key", ok: aiReady(), label: t("MTA20.AiSession.Check.Key"), fix: "ai" },
    solo ? { id: "solo", ok: !!game.actors.get(S("cogmSolo", "")), label: t("MTA20.AiSession.Check.Solo"), fix: null }
      : { id: "players", ok: players.length > 0, label: t("MTA20.AiSession.Check.Players"), fix: "users" }
  ];
}

/** The adventure to play: the one in progress, else the last played (to follow up), else none. */
async function adventureState() {
  const A = await import("./adventures.mjs");
  const St = await import("./cogm-tools/story.mjs");
  const all = A.adventures();
  const open = all.filter(f => A.advFlag(f)?.status !== "played");
  const played = A.playedAdventures();
  return { current: open.at(-1) ?? null, last: played.at(-1) ?? null, empty: St.worldIsEmpty(), making: St.adventureRunning() };
}

export class AiSessionApp extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "mta20-ai-session", classes: ["mta20", "mta-ai-session"],
    window: { title: "MTA20.AiSession.Title", icon: "fa-solid fa-hat-wizard", resizable: true },
    position: { width: 620, height: "auto" },
    actions: {
      fix: AiSessionApp.#onFix, startGame: AiSessionApp.#onStartGame, startPlaying: AiSessionApp.#onStartPlaying,
      makeAdventure: AiSessionApp.#onMakeAdventure, followUp: AiSessionApp.#onFollowUp, openCogm: () => game.mta20.cogm()
    }
  };
  /** "setup" → "waiting" (Start game pressed) → "playing" (Start playing pressed). Kept while the window is open. */
  phase = "setup";
  solo = false;
  busy = "";
  error = "";

  static get instance() { return foundry.applications.instances.get("mta20-ai-session"); }

  async _renderHTML() {
    if (!game.user.isGM) return `<p class="mta-warn">${esc(t("MTA20.AiSession.GmOnly"))}</p>`;
    if (!tierAllows("cogm")) return `<div class="mta-ai-session-body"><p class="mta-warn">${esc(t("MTA20.AiSession.NeedsFull"))}</p>
      <p><button type="button" class="mta-btn" data-action="fix" data-fix="tier"><i class="fa-solid fa-layer-group"></i> ${esc(t("MTA20.AiSession.Fix.tier"))}</button></p></div>`;
    const connected = playersWithCharacters({ active: true });
    if (this.phase === "setup" && !connected.length && this.solo === false && !playersWithCharacters().length) this.solo = true;
    const checks = readiness({ solo: this.solo });
    const ready = checks.every(c => c.ok);
    const adv = await adventureState();
    const drafts = S("cogmDrafts", true);
    const check = c => `<li class="${c.ok ? "ok" : "missing"}"><i class="fa-solid ${c.ok ? "fa-circle-check" : "fa-circle-xmark"}" aria-hidden="true"></i>
      <span>${esc(c.label)}${c.ok ? "" : ` <em>${esc(t("MTA20.AiSession.Missing"))}</em>`}</span>
      ${!c.ok && c.fix ? `<button type="button" class="mta-btn small" data-action="fix" data-fix="${c.fix}">${esc(t(`MTA20.AiSession.Fix.${c.fix}`))}</button>` : ""}</li>`;
    const soloPick = soloChoices();
    const current = S("cogmSolo", "");
    const soloBlock = !connected.length ? `<label class="mta-check"><input type="checkbox" data-solo ${this.solo ? "checked" : ""} ${this.phase === "playing" ? "disabled" : ""}/>
        <span>${esc(t("MTA20.AiSession.SoloToggle"))}</span></label>
      ${this.solo ? `<p class="mta-form-row"><label>${esc(t("MTA20.AiSession.SoloCharacter"))}
        <select data-solo-actor ${this.phase === "playing" ? "disabled" : ""}><option value="">—</option>${soloPick.map(a => `<option value="${a.id}" ${a.id === current ? "selected" : ""}>${esc(a.name)}</option>`).join("")}</select></label></p>
        <p class="mta-hint">${esc(t("MTA20.AiSession.SoloHint"))}</p>` : ""}` : "";
    const advLine = adv.making ? `<p class="mta-hint"><i class="fa-solid fa-spinner fa-spin"></i> ${esc(t("MTA20.AiSession.Adventure.Making"))}</p>`
      : adv.current ? `<p>${t("MTA20.AiSession.Adventure.Continue", { name: `<b>${esc(adv.current.name)}</b>` })}</p>`
      : `<p>${esc(t(adv.last ? "MTA20.AiSession.Adventure.NoneOpen" : "MTA20.AiSession.Adventure.None"))}</p>
        <p class="mta-ai-session-advbtns">${adv.last ? `<button type="button" class="mta-btn" data-action="followUp" ${ready && !this.busy ? "" : "disabled"}><i class="fa-solid fa-forward"></i> ${esc(t("MTA20.AiSession.Adventure.FollowUp", { name: adv.last.name }))}</button>` : ""}
        <button type="button" class="mta-btn" data-action="makeAdventure" ${ready && !this.busy ? "" : "disabled"}><i class="fa-solid fa-wand-magic-sparkles"></i> ${esc(t("MTA20.AiSession.Adventure.Make"))}</button></p>`;
    const everyone = game.users.filter(u => !u.isGM);
    const who = `<ul class="mta-ai-session-who" data-who>${everyone.length ? everyone.map(u => `<li class="${u.active ? "here" : "away"}"><i class="fa-solid ${u.active ? "fa-circle" : "fa-circle-dot"}" aria-hidden="true"></i>
        <b>${esc(u.name)}</b> ${u.character ? `— ${esc(u.character.name)}` : `<em>${esc(t("MTA20.AiSession.NoCharacter"))}</em>`} <small>${esc(t(u.active ? "MTA20.AiSession.Joined" : "MTA20.AiSession.NotYet"))}</small></li>`).join("")
        : `<li class="away">${esc(t("MTA20.AiSession.NoPlayers"))}</li>`}</ul>`;
    const phaseNote = this.phase === "waiting" ? `<p class="mta-hint">${esc(t(this.solo ? "MTA20.AiSession.WaitingSolo" : "MTA20.AiSession.Waiting"))}</p>`
      : this.phase === "playing" ? `<p class="mta-good">${esc(t("MTA20.AiSession.Playing"))}</p>` : "";
    return `<div class="mta-ai-session-body">
      <p class="mta-hint">${esc(t("MTA20.AiSession.Intro"))}</p>
      <h3>${esc(t("MTA20.AiSession.Ready"))}</h3><ul class="mta-ai-session-checks">${checks.map(check).join("")}</ul>
      <p class="mta-hint">${esc(t(drafts ? "MTA20.AiSession.DraftsOn" : "MTA20.AiSession.DraftsOff"))}</p>
      <h3>${esc(t("MTA20.AiSession.Adventure.Title"))}</h3>${advLine}
      <h3>${esc(t("MTA20.AiSession.Who"))}</h3>${who}${soloBlock}
      ${phaseNote}${this.busy ? `<p class="mta-hint"><i class="fa-solid fa-spinner fa-spin"></i> ${esc(this.busy)}</p>` : ""}${this.error ? `<p class="mta-warn">${esc(this.error)}</p>` : ""}
      <footer class="mta-ai-session-footer">
        <button type="button" class="mta-btn" data-action="startGame" ${ready && this.phase === "setup" && !this.busy ? "" : "disabled"}><i class="fa-solid fa-door-open"></i> ${esc(t("MTA20.AiSession.StartGame"))}</button>
        <button type="button" class="mta-btn active" data-action="startPlaying" ${ready && this.phase === "waiting" && !this.busy && !adv.making ? "" : "disabled"}><i class="fa-solid fa-play"></i> ${esc(t("MTA20.AiSession.StartPlaying"))}</button>
        <button type="button" class="mta-btn" data-action="openCogm"><i class="fa-solid fa-comments"></i> ${esc(t("MTA20.AiSession.OpenCogm"))}</button>
      </footer></div>`;
  }
  _replaceHTML(result, content) { content.innerHTML = result; }

  _onRender() {
    const el = this.element;
    el.querySelector("[data-solo]")?.addEventListener("change", async ev => {
      this.solo = ev.currentTarget.checked;
      if (!this.solo) await game.settings.set("mta20", "cogmSolo", "");
      this.render();
    });
    el.querySelector("[data-solo-actor]")?.addEventListener("change", async ev => { await game.settings.set("mta20", "cogmSolo", ev.currentTarget.value); this.render(); });
  }

  static async #onFix(event, target) {
    switch (target.dataset.fix) {
      case "tier": return import("./setup-wizard.mjs").then(m => new m.FeatureTierApp().render({ force: true }));
      case "ai": return game.mta20.aiSettings();
      case "users": {
        const u = game.users.find(x => !x.isGM && !x.character) ?? game.users.find(x => !x.isGM);
        if (u) return u.sheet.render({ force: true });
        return ui.notifications.info(t("MTA20.AiSession.MakePlayer"));
      }
    }
  }

  /** Start game: level 3, the waiting message, and the list of who has joined. */
  static async #onStartGame() {
    if (!readiness({ solo: this.solo }).every(c => c.ok)) return this.render();
    this.error = "";
    await game.settings.set("mta20", "cogmLevel", 3);
    if (!this.solo) await game.settings.set("mta20", "cogmSolo", "");
    await ChatMessage.implementation.create({
      speaker: { alias: t("MTA20.AiSession.Speaker") },
      content: `<div class="mta-card mta-ai-session-card"><h3><i class="fa-solid fa-hat-wizard"></i> ${esc(t("MTA20.AiSession.Card.Title"))}</h3><p>${esc(t(this.solo ? "MTA20.AiSession.Card.Solo" : "MTA20.AiSession.Card.Text"))}</p></div>`,
      flags: { mta20: { kind: "aiSessionWaiting", cogm: true } }
    });
    this.phase = "waiting";
    this.render();
    // The fight's sounds, made in the background (the scene's characters and the ones being played).
    const solo = S("cogmSolo", "") ? game.actors.get(S("cogmSolo", "")) : null;
    makeFightSounds([...(canvas?.scene?.tokens ?? []).map(tk => tk.actor), ...game.users.map(u => u.character), solo]).catch(err => console.warn("mta20 | fight sounds", err));
  }

  /** Start playing: the co-GM opens the session for whoever is here (or the one character played alone). */
  static async #onStartPlaying() {
    this.error = ""; this.busy = t("MTA20.AiSession.Opening"); this.render();
    try {
      const C = await import("./cogm.mjs");
      const soloId = this.solo ? S("cogmSolo", "") : "";
      const solo = soloId ? game.actors.get(soloId) : null;
      // Alone: the Storyteller's character's token is selected, so what they type is in character.
      if (solo) { const tok = canvas.tokens?.placeables.find(tk => tk.actor?.id === solo.id); tok?.control({ releaseOthers: true }); }
      const who = solo ? `Playing alone: the Storyteller plays ${solo.name} (their in-character lines reach you as ${solo.name}'s).`
        : `At the table: ${playersWithCharacters({ active: true }).map(p => `${p.name} as ${p.character}`).join(", ") || "the players"}.`;
      await C.askCogm(`${C.PROMPTS.startSession}\n${who}`, { kind: "ask" });
      this.phase = "playing";
    } catch (err) { this.error = err.message ?? String(err); }
    finally { this.busy = ""; this.render(); }
  }

  static async #onMakeAdventure() { return this.#adventure(); }
  static async #onFollowUp() {
    const A = await import("./adventures.mjs");
    const last = A.playedAdventures().at(-1);
    return this.#adventure(last ? `\nMake it a follow-up of the played adventure "${last.name}" (create_adventure with follow).` : "");
  }
  async #adventure(extra = "") {
    this.error = ""; this.busy = t("MTA20.AiSession.Adventure.Asking"); this.render();
    try {
      await game.settings.set("mta20", "cogmLevel", 3);
      const C = await import("./cogm.mjs");
      await C.askCogm(C.PROMPTS.createAdventure + extra, { kind: "ask" });
    } catch (err) { this.error = err.message ?? String(err); }
    finally { this.busy = ""; this.render(); }
  }
}

/**
 * The AI Game Master's sounds: at level 3, on the active Storyteller's computer, make a sound for every equipped weapon
 * of these characters that has none, and tell the Storyteller which. Returns the weapons' names.
 */
export async function makeFightSounds(actors) {
  if (!game.user.isGM || (game.users.activeGM && !game.users.activeGM.isSelf)) return [];
  if (!tierAllows("cogm")) return [];
  const { cogmLevel } = await import("./cogm-bridge.mjs");
  if (cogmLevel() < 3) return [];
  const CS = await import("./combat-sound.mjs");
  const list = [...new Set(actors.filter(Boolean))];
  const made = await CS.makeMissingWeaponSounds(list, { feature: "AI Storyteller" });
  if (made.length) await ChatMessage.implementation.create({
    speaker: { alias: t("MTA20.AiSession.Speaker") }, whisper: game.users.filter(u => u.isGM).map(u => u.id),
    content: `<div class="mta-card mta-ai-session-card"><p><i class="fa-solid fa-gun"></i> ${esc(t("MTA20.CombatSound.AutoMade", { names: made.join(", ") }))}</p></div>`,
    flags: { mta20: { kind: "aiFightSounds" } }
  });
  return made;
}

export function openAiSession() {
  const open = AiSessionApp.instance;
  if (open?.rendered) { open.bringToFront?.(); return open; }
  return new AiSessionApp().render({ force: true });
}

/**
 * Solo in one window: while the Storyteller plays a character (setting cogmSolo), what they type in chat is spoken in
 * character as that character, so the AI hears it. A line starting with "/" (/ooc, /w, /roll, any command) is left to
 * Foundry as usual: out of character stays out of character.
 */
export function soloChat(message) {
  if (!game.user.isGM || !tierAllows("cogm")) return true;
  const id = S("cogmSolo", "");
  const actor = id ? game.actors.get(id) : null;
  if (id && !actor) { stopSolo(); return true; }   // the character is gone: solo is over
  // Foundry's chat box sends HTML (its editor's paragraphs): read the words for "/", post the HTML as Foundry would.
  const raw = String(message ?? "");
  const text = raw.replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").trim();
  if (!actor || !text || text.startsWith("/")) return true;
  const token = canvas?.tokens?.placeables.find(tk => tk.actor?.id === actor.id)?.document ?? null;
  ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor, token }), style: CONST.CHAT_MESSAGE_STYLES.IC,
    content: /<[a-z][\s\S]*>/i.test(raw) ? raw : foundry.utils.escapeHTML(raw.trim()).replace(/\n/g, "<br>")
  });
  return false;
}

/** Solo off: the Storyteller's chat is their own again. */
export async function stopSolo() {
  if (S("cogmSolo", "")) await game.settings.set("mta20", "cogmSolo", "");
  const a = AiSessionApp.instance; if (a) { a.solo = false; if (a.rendered) a.render(); }
}

/** While solo is on, a reminder by the chat box: who the Storyteller is speaking as, and Stop. */
export function soloReminder() {
  const id = game.user?.isGM ? S("cogmSolo", "") : "";
  const actor = id ? game.actors.get(id) : null;
  for (const form of document.querySelectorAll(".chat-form, #chat-form")) {
    let bar = form.parentElement?.querySelector(":scope > .mta20-solo-bar");
    if (!actor) { bar?.remove(); continue; }
    if (!bar) {
      bar = document.createElement("div"); bar.className = "mta20 mta20-solo-bar"; bar.setAttribute("role", "status");
      form.parentElement.insertBefore(bar, form);
    }
    bar.innerHTML = `<i class="fa-solid fa-masks-theater" aria-hidden="true"></i> <span>${esc(t("MTA20.AiSession.SoloBar", { name: actor.name }))}</span>
      <button type="button" class="mta-btn small" data-solo-stop>${esc(t("MTA20.AiSession.SoloStop"))}</button>`;
    bar.querySelector("[data-solo-stop]").addEventListener("click", () => stopSolo());
  }
}

/** The live list: re-render when someone joins or leaves, when characters are assigned, or an adventure is made. */
export function registerAiSession() {
  // Solo never outlives its game: a player connecting, or the world loading again, turns it off.
  Hooks.on("userConnected", (user, connected) => { if (connected && !user.isGM && game.user.isGM && S("cogmSolo", "")) { stopSolo(); ui.notifications.info(t("MTA20.AiSession.SoloOffJoined", { name: user.name })); } });
  Hooks.once("ready", () => { if (game.user.isGM && S("cogmSolo", "")) stopSolo(); });
  Hooks.on("mta20SoloChanged", () => soloReminder());
  Hooks.on("combatStart", combat => { makeFightSounds(combat.combatants.map(c => c.actor)).catch(err => console.warn("mta20 | fight sounds", err)); });
  for (const h of ["renderChatLog", "renderChatInput", "renderSidebar", "collapseSidebar"]) Hooks.on(h, () => setTimeout(soloReminder, 50));
  Hooks.on("chatMessage", (log, message) => { try { return soloChat(message); } catch (err) { console.warn("mta20 | solo chat", err); return true; } });
  const refresh = () => { const a = AiSessionApp.instance; if (a?.rendered) a.render(); };
  Hooks.on("userConnected", refresh);
  Hooks.on("updateUser", refresh);
  Hooks.on("mta20CogmAdventure", refresh);
  Hooks.on("createFolder", refresh);
}
