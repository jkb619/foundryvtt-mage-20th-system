/**
 * The AI Storyteller: one window to run a game with the AI as the Game master (the co-GM at level 3), for a group or
 * for one player alone.
 *
 *  Start game (Storyteller only)
 *    - checks the setup and says what's missing, each with a button to fix it: the Full tier (the co-GM), an AI text
 *      key, and a player with an assigned character (or, playing alone, a character to play);
 *    - sets the co-GM to level 3 (Game master) and turns "Drafts first" off: from here nobody is assumed to watch the
 *      Storyteller's browser (apps/unattended.mjs), so nothing in play waits on it;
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
 *  Item sounds for the AI's own adventures
 *    - When the AI Game Master builds an adventure (create_adventure), the NPCs and items it made are marked as its own
 *      (flags.mta20.aiMade) and get sounds: each item with none reuses a sound that already exists for the same type and
 *      name (the shared library, the world, the compendium), then a matching sound effect from the Storyteller's Syrinscape
 *      library if the table uses it, and only the rest are made with the AI (apps/combat-sound.mjs),
 *      at most 25 a run. When a fight starts at level 3, the AI's own NPCs in it get the same catch-up. Players' and the
 *      Storyteller's items are never touched. Needs a Sound effects key; a note to the Storyteller gives the count and cost.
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
      : { id: "players", ok: players.length > 0 || game.users.some(u => !u.isGM), label: t("MTA20.AiSession.Check.Players"), fix: "users" }
  ];
}

/** The adventure to play: the one in progress, else the last played (to follow up), else none. */
async function adventureState() {
  const A = await import("./adventures.mjs");
  const St = await import("./cogm-tools/story.mjs");
  const played = A.playedAdventures();
  return { current: St.currentAdventure(), last: played.at(-1) ?? null, empty: St.worldIsEmpty(), making: St.adventureRunning() };
}

export class AiSessionApp extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "mta20-ai-session", classes: ["mta20", "mta-ai-session"],
    window: { title: "MTA20.AiSession.Title", icon: "fa-solid fa-hat-wizard", resizable: true },
    position: { width: 620, height: "auto" },
    actions: {
      fix: AiSessionApp.#onFix, startGame: AiSessionApp.#onStartGame, startPlaying: AiSessionApp.#onStartPlaying,
      makeAdventure: AiSessionApp.#onMakeAdventure, followUp: AiSessionApp.#onFollowUp, openCogm: () => game.mta20.cogm(),
      playPregens: AiSessionApp.#onPlayPregens, makeOwn: AiSessionApp.#onMakeOwn, askChat: AiSessionApp.#onAskChat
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
    // Who's here: any connected player, with a character or still to choose one (the chat card asks them at Start game).
    const connected = game.users.filter(u => !u.isGM && u.active);
    if (this.phase === "setup") {
      // A player here: the game is theirs (the solo box isn't offered). Nobody here and nobody with a character: solo is
      // suggested, unless the Storyteller has ticked or unticked the box themself.
      if (connected.length) this.solo = false;
      else if (!this._soloByUser && !playersWithCharacters().length) this.solo = true;
    }
    const checks = readiness({ solo: this.solo });
    const ready = checks.every(c => c.ok);
    const adv = await adventureState();
    const { voiceReady } = await import("../ai/voice.mjs");
    const voiceOk = voiceReady();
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
        <p class="mta-ai-session-advbtns">${adv.last && ready ? `<button type="button" class="mta-btn mta-ai" data-action="followUp" ${!this.busy ? "" : "disabled"}><i class="fa-solid fa-forward"></i> ${esc(t("MTA20.AiSession.Adventure.FollowUp", { name: adv.last.name }))}</button>` : ""}
        ${ready ? `<button type="button" class="mta-btn mta-ai" data-action="makeAdventure" ${!this.busy ? "" : "disabled"}><i class="fa-solid fa-wand-magic-sparkles"></i> ${esc(t("MTA20.AiSession.Adventure.Make"))}</button>` : ""}</p>`;
    // Characters: when someone still needs one, the AI Game Master asks: the adventure's pregens, or make your own.
    const needChars = this.phase === "setup" && adv.current && (this.solo ? !game.actors.get(S("cogmSolo", "")) : game.users.some(u => !u.isGM && !u.character));
    let charsBlock = "";
    if (needChars) {
      if (!this._pregens || Date.now() - this._pregensAt > 30000) { this._pregens = await (await import("./pregens.mjs")).adventurePregens().catch(() => []); this._pregensAt = Date.now(); }
      const list = this._pregens;
      charsBlock = `<h3>${esc(t("MTA20.AiSession.Chars.Title"))}</h3><p>${esc(list.length ? t("MTA20.AiSession.Chars.Ask", { list: list.map(p => p.name).join(", ") }) : t("MTA20.AiSession.Chars.None"))}</p>
        <p class="mta-ai-session-advbtns" data-chars>${list.length ? (this.solo ? `<button type="button" class="mta-btn" data-action="playPregens"><i class="fa-solid fa-users"></i> ${esc(t("MTA20.AiSession.Chars.Pregens"))}</button>`
          : `<button type="button" class="mta-btn" data-action="askChat"><i class="fa-solid fa-comments"></i> ${esc(t("MTA20.AiSession.Chars.AskChat"))}</button>`) : ""}
        <button type="button" class="mta-btn" data-action="makeOwn"><i class="fa-solid fa-user-pen"></i> ${esc(t("MTA20.AiSession.Chars.Own"))}</button></p>`;
    }
    const everyone = game.users.filter(u => !u.isGM);
    const who = `<ul class="mta-ai-session-who" data-who>${everyone.length ? everyone.map(u => `<li class="${u.active ? "here" : "away"}"><i class="fa-solid ${u.active ? "fa-circle" : "fa-circle-dot"}" aria-hidden="true"></i>
        <b>${esc(u.name)}</b> ${u.character ? `— ${esc(u.character.name)}` : `<em>${esc(t("MTA20.AiSession.NoCharacter"))}</em>`} <small>${esc(t(u.active ? "MTA20.AiSession.Joined" : "MTA20.AiSession.NotYet"))}</small></li>`).join("")
        : `<li class="away">${esc(t("MTA20.AiSession.NoPlayers"))}</li>`}</ul>`;
    const cost = this.phase === "setup" && ready ? await costEstimate() : "";
    const phaseNote = this.phase === "waiting" ? `<p class="mta-hint">${esc(t(this.solo ? "MTA20.AiSession.WaitingSolo" : "MTA20.AiSession.Waiting"))}</p>`
      : this.phase === "playing" ? `<p class="mta-good">${esc(t("MTA20.AiSession.Playing"))}</p>` : "";
    return `<div class="mta-ai-session-body">
      <p class="mta-hint">${esc(t("MTA20.AiSession.Intro"))}</p>
      <h3>${esc(t("MTA20.AiSession.Ready"))}</h3><ul class="mta-ai-session-checks">${checks.map(check).join("")}</ul>
      <p class="mta-hint"><i class="fa-solid fa-coins"></i> ${esc(t("MTA20.AiSession.Unattended"))}</p>
      ${voiceOk ? `<label class="mta-check" data-tooltip="${esc(t("MTA20.AiSession.ReadAloudHint"))}"><input type="checkbox" data-read-aloud ${S("aiVoiceAuto", false) ? "checked" : ""}/> <span>${esc(t("MTA20.AiSession.ReadAloud"))}</span></label>
        ${S("aiVoiceAuto", false) ? `<p class="mta-warn"><i class="fa-solid fa-coins"></i> ${esc(t("MTA20.AiSession.ReadAloudOn"))}</p>` : ""}` : ""}
      <h3>${esc(t("MTA20.AiSession.Adventure.Title"))}</h3>${advLine}${charsBlock}
      <h3>${esc(t("MTA20.AiSession.Who"))}</h3>${who}${soloBlock}
      ${phaseNote}${this.busy ? `<p class="mta-hint"><i class="fa-solid fa-spinner fa-spin"></i> ${esc(this.busy)}</p>` : ""}${this.error ? `<p class="mta-warn">${esc(this.error)}</p>` : ""}
      ${cost ? `<p class="mta-hint mta-ai mta-ai-session-cost" data-cost-estimate><i class="fa-solid fa-coins"></i> ${esc(cost)}</p>` : ""}
      <footer class="mta-ai-session-footer">
        ${ready ? `<button type="button" class="mta-btn mta-ai" data-action="startGame" ${this.phase === "setup" && !this.busy ? "" : "disabled"}><i class="fa-solid fa-door-open"></i> ${esc(t("MTA20.AiSession.StartGame"))}</button>
        <button type="button" class="mta-btn active mta-ai" data-action="startPlaying" ${this.phase === "waiting" && !this.busy && !adv.making ? "" : "disabled"}><i class="fa-solid fa-play"></i> ${esc(t("MTA20.AiSession.StartPlaying"))}</button>` : ""}
        <button type="button" class="mta-btn" data-action="openCogm"><i class="fa-solid fa-comments"></i> ${esc(t("MTA20.AiSession.OpenCogm"))}</button>
      </footer></div>`;
  }
  _replaceHTML(result, content) { content.innerHTML = result; }

  _onRender() {
    const el = this.element;
    el.querySelector("[data-solo]")?.addEventListener("change", async ev => {
      this.solo = ev.currentTarget.checked; this._soloByUser = true;
      if (!this.solo) await game.settings.set("mta20", "cogmSolo", "");
      this.render();
    });
    el.querySelector("[data-read-aloud]")?.addEventListener("change", async ev => { await game.settings.set("mta20", "aiVoiceAuto", ev.currentTarget.checked); this.render(); });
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
    // Unattended from here: the AI acts at once (no drafts to approve), and its spending was agreed by pressing Start game.
    await game.settings.set("mta20", "cogmDrafts", false);
    if (!this.solo) await game.settings.set("mta20", "cogmSolo", "");
    // Read-aloud stays as the Storyteller left it: off unless they ticked the box in this window (it costs voice credits).
    await ChatMessage.implementation.create({
      speaker: { alias: t("MTA20.AiSession.Speaker") },
      content: `<div class="mta-card mta-ai-session-card"><h3><i class="fa-solid fa-hat-wizard"></i> ${esc(t("MTA20.AiSession.Card.Title"))}</h3><p>${esc(t(this.solo ? "MTA20.AiSession.Card.Solo" : "MTA20.AiSession.Card.Text"))}</p>${this.solo ? "" : "<div data-begin></div>"}</div>`,
      flags: { mta20: { kind: "aiSessionWaiting", cogm: true } }
    });
    if (!this.solo) {
      const need = game.users.filter(u => !u.isGM && !u.character);
      if (need.length) {
        const P = await import("./pregens.mjs"), C = await import("./pregen-chat.mjs");
        const list = this._pregens ?? await P.adventurePregens().catch(() => []);
        await C.askPlayersInChat(list, need);
        await ChatMessage.implementation.create({ speaker: { alias: t("MTA20.AiSession.Speaker") }, whisper: game.users.filter(u => u.isGM).map(u => u.id),
          content: `<div class="mta-card mta-ai-session-card"><p>${esc(t(list.length ? "MTA20.PregenChat.GmNote" : "MTA20.PregenChat.GmNoteNone", { n: need.length, list: list.map(p => p.name).join(", ") }))}</p></div>`,
          flags: { mta20: { kind: "aiSessionNote" } } });
      }
    }
    this.phase = "waiting";
    this.render();
  }

  /** Start playing: the co-GM opens the session for whoever is here (or the one character played alone). */
  static async #onStartPlaying() {
    this.error = ""; this.busy = t("MTA20.AiSession.Opening"); this.render();
    try {
      await startPlaying({ solo: this.solo });
      this.phase = "playing";
    } catch (err) { this.error = err.message ?? String(err); }
    finally { this.busy = ""; this.render(); }
  }

  /** Play the pregens: the Storyteller confirms the list, then each player without a character gets one (or the solo game). */
  static async #onPlayPregens() {
    const P = await import("./pregens.mjs");
    const chosen = await P.confirmPregens({ found: this._pregens ?? undefined });
    if (!chosen?.length) return;
    const D = foundry.applications.api.DialogV2;
    try {
      if (this.solo) {
        const pick = chosen.length > 1 ? await D.prompt({ window: { title: t("MTA20.AiSession.Chars.PickTitle") }, rejectClose: false,
          content: `<label>${esc(t("MTA20.AiSession.SoloCharacter"))} <select name="pick">${chosen.map((c, i) => `<option value="${i}">${esc(c.name)}</option>`).join("")}</select></label>`,
          ok: { callback: (ev, btn) => chosen[Number(btn.form.elements.pick.value)] } }) : chosen[0];
        if (!pick) return;
        const [actor] = await P.importPregens([pick]);
        if (actor) await game.settings.set("mta20", "cogmSolo", actor.id);
      } else {
        const players = game.users.filter(u => !u.isGM && !u.character).sort((a, b) => Number(b.active) - Number(a.active));
        const rows = players.map((u, i) => `<label class="mta-form-row">${esc(u.name)}${u.active ? "" : ` <em class="mta-hint">(${esc(t("MTA20.AiSession.NotYet"))})</em>`}
          <select name="u-${u.id}"><option value="">—</option>${chosen.map((c, j) => `<option value="${j}" ${j === i ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></label>`).join("");
        const picks = await D.prompt({ window: { title: t("MTA20.AiSession.Chars.AssignTitle") }, rejectClose: false, content: `<p>${esc(t("MTA20.AiSession.Chars.AssignIntro"))}</p>${rows}`,
          ok: { callback: (ev, btn) => players.map(u => [u, btn.form.elements[`u-${u.id}`].value]).filter(([, v]) => v !== "") } });
        if (!picks?.length) return;
        for (const [u, v] of picks) {
          const [actor] = await P.importPregens([chosen[Number(v)]]);
          if (!actor) continue;
          await P.assignPregen(actor, u);
          await ChatMessage.implementation.create({ speaker: { alias: t("MTA20.AiSession.Speaker") }, whisper: [u.id, ...game.users.filter(x => x.isGM).map(x => x.id)],
            content: `<div class="mta-card mta-ai-session-card"><p>${esc(t("MTA20.AiSession.Chars.YouPlay", { name: actor.name }))}</p></div>`, flags: { mta20: { kind: "aiSessionCharacter" } } });
        }
      }
    } catch (err) { console.error("mta20 | pregens", err); ui.notifications.error(err.message); }
    this._pregens = null; this.render();
  }

  /** Ask the players in chat: the Storyteller confirms which characters are pregens, then each player chooses there. */
  static async #onAskChat() {
    const P = await import("./pregens.mjs"), C = await import("./pregen-chat.mjs");
    const chosen = await P.confirmPregens({ found: this._pregens ?? undefined });
    if (!chosen) return;
    const posted = await C.askPlayersInChat(chosen);
    ui.notifications.info(t("MTA20.PregenChat.Asked", { n: posted.length }));
    this.render();
  }

  /** Make your own: each player without a character gets a button to open the Character Builder (solo: it opens here). */
  static async #onMakeOwn() {
    const { CharacterBuilder } = await import("./builder.mjs");
    if (this.solo) return new CharacterBuilder({ spec: { kind: "mage" }, onCreated: a => game.settings.set("mta20", "cogmSolo", a.id).then(() => this.render()) }).render(true);
    const players = game.users.filter(u => !u.isGM && !u.character);
    for (const u of players) await ChatMessage.implementation.create({ speaker: { alias: t("MTA20.AiSession.Speaker") }, whisper: [u.id, ...game.users.filter(x => x.isGM).map(x => x.id)],
      content: `<div class="mta-card mta-ai-session-card"><p>${esc(t("MTA20.AiSession.Chars.MakeCard"))}</p><button type="button" class="mta-btn" data-open-builder="${u.id}"><i class="fa-solid fa-user-pen"></i> ${esc(t("MTA20.AiSession.Chars.OpenBuilder"))}</button></div>`,
      flags: { mta20: { kind: "makeCharacter" } } });
    ui.notifications.info(t("MTA20.AiSession.Chars.Sent", { n: players.length }));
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

/** May the AI Game Master make sounds now: the active Storyteller's computer, the co-GM tier, level 3. */
async function aiGmSounds() {
  if (!game.user.isGM || (game.users.activeGM && !game.users.activeGM.isSelf)) return false;
  if (!tierAllows("cogm")) return false;
  const { cogmLevel } = await import("./cogm-bridge.mjs");
  return cogmLevel() >= 3;
}

/**
 * Sounds for these items (the AI's own): reuse what exists, make the rest (capped), and tell the Storyteller the count
 * and the cost in a whisper. Returns the result of makeMissingItemSounds.
 */
export async function soundsForAiItems(items, why = "") {
  const CS = await import("./combat-sound.mjs");
  const r = await CS.makeMissingItemSounds(items, { max: 25, feature: "AI Storyteller" });
  if (r.made.length || r.reused.length || r.syrinscape.length) await ChatMessage.implementation.create({
    speaker: { alias: t("MTA20.AiSession.Speaker") }, whisper: game.users.filter(u => u.isGM).map(u => u.id),
    content: `<div class="mta-card mta-ai-session-card"><p><i class="fa-solid fa-volume-high"></i> ${esc(t("MTA20.ItemSound.AutoCard", { why, made: r.made.length, reused: r.reused.length, syr: r.syrinscape.length, cost: r.cost.toFixed(2), left: r.left }))}</p>${r.made.length ? `<p class="mta-hint">${esc(r.made.join(", "))}</p>` : ""}</div>`,
    flags: { mta20: { kind: "aiItemSounds" } }
  });
  return r;
}

/** The actors and world items an adventure's build made: its Actors and Items folders, named after the adventure. */
function builtFor(journal) {
  let f = journal?.folder ?? null;
  while (f && !f.getFlag?.("mta20", "adventure")) f = f.folder;
  if (!f) return { actors: [], items: [] };
  const under = (type) => { const top = game.folders.find(x => x.type === type && x.name === f.name); if (!top) return null; return new Set([top.id, ...top.getSubfolders(true).map(x => x.id)]); };
  const a = under("Actor"), i = under("Item");
  return { actors: a ? game.actors.filter(x => a.has(x.folder?.id) && !x.hasPlayerOwner) : [], items: i ? game.items.filter(x => i.has(x.folder?.id)) : [] };
}

/** After the AI built an adventure: mark what it made as its own, and give its items sounds. */
export async function afterAiAdventure({ ok, uuid } = {}) {
  if (!ok || !(await aiGmSounds())) return null;
  const journal = uuid ? await fromUuid(uuid).catch(() => null) : null;
  const { actors, items } = builtFor(journal);
  for (const d of [...actors, ...items]) if (!d.getFlag("mta20", "aiMade")) await d.setFlag("mta20", "aiMade", true).catch(() => {});
  const all = [...items, ...actors.flatMap(a => [...a.items])];
  if (!all.length) return null;
  return soundsForAiItems(all, journal?.name ?? "");
}

/** A fight starting at level 3: a catch-up for the AI's own NPCs in it whose items still have no sound. */
export async function fightCatchUp(combat) {
  if (!(await aiGmSounds())) return null;
  const mine = combat.combatants.map(c => c.actor).filter(a => a?.getFlag?.("mta20", "aiMade") && !a.hasPlayerOwner);
  const items = mine.flatMap(a => [...a.items]);
  if (!items.length) return null;
  return soundsForAiItems(items, combat.scene?.name ?? "");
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
/** Start playing: the co-GM opens the session for whoever is here (or the one character played alone). The waiting
 *  card's Begin button is marked done, so a player's click (or the Storyteller's) starts it once. */
export async function startPlaying({ solo: alone = false } = {}) {
  const C = await import("./cogm.mjs");
  const soloId = alone ? S("cogmSolo", "") : "";
  const solo = soloId ? game.actors.get(soloId) : null;
  // Alone: the Storyteller's character's token is selected, so what they type is in character.
  if (solo) { const tok = canvas.tokens?.placeables.find(tk => tk.actor?.id === solo.id); tok?.control({ releaseOthers: true }); }
  const who = solo ? `Playing alone: the Storyteller plays ${solo.name} (their in-character lines reach you as ${solo.name}'s).`
    : `At the table: ${playersWithCharacters({ active: true }).map(p => `${p.name} as ${p.character}`).join(", ") || "the players"}.`;
  const card = game.messages.contents.findLast(m => m.getFlag("mta20", "kind") === "aiSessionWaiting");
  if (card && !card.getFlag("mta20", "begun")) await card.setFlag("mta20", "begun", true);
  await C.askCogm(`${C.PROMPTS.startSession}\n${who}`, { kind: "ask" });
  const app = AiSessionApp.instance; if (app) { app.phase = "playing"; if (app.rendered) app.render(); }
}

/** The waiting card's Begin button, for the players: nobody needs to be at the Storyteller's browser to start. */
function drawBegin(message, html) {
  const box = html.querySelector("[data-begin]"); if (!box) return;
  if (message.getFlag("mta20", "begun")) { box.innerHTML = `<p class="mta-good"><i class="fa-solid fa-circle-check"></i> ${esc(t("MTA20.AiSession.Begin.Begun"))}</p>`; return; }
  if (!game.user.isGM && !game.user.character) { box.innerHTML = `<p class="mta-hint">${esc(t("MTA20.AiSession.Begin.NeedCharacter"))}</p>`; return; }
  box.innerHTML = `<button type="button" class="mta-btn mta-ai" data-begin-go><i class="fa-solid fa-play"></i> ${esc(t("MTA20.AiSession.Begin.Button"))}</button>`;
  box.querySelector("[data-begin-go]").addEventListener("click", async ev => {
    const b = ev.currentTarget; b.disabled = true;
    let r;
    try {
      if (game.user.isGM) r = await beginFor(message.id, game.user);
      else if (!game.users.activeGM) r = { error: t("MTA20.PregenChat.Error.NoGm") };
      else if (!game.user.hasPermission("QUERY_USER")) r = { error: t("MTA20.PregenChat.Error.NoQuery") };
      else r = await game.users.activeGM.query("mta20.beginPlaying", { messageId: message.id }, { timeout: 30000 });
    } catch (err) { r = { error: err.message }; }
    if (r?.error) { ui.notifications.warn(r.error); b.disabled = false; }
  });
}

/** The Storyteller's side of Begin: once, at the AI Game Master level, for a player with a character. */
async function beginFor(messageId, user) {
  const m = game.messages.get(messageId);
  if (!m || m.getFlag("mta20", "kind") !== "aiSessionWaiting") return { error: t("MTA20.PregenChat.Error.Gone") };
  if (m.getFlag("mta20", "begun")) return { ok: true, already: true };
  if (!user?.isGM && !user?.character) return { error: t("MTA20.AiSession.Begin.NeedCharacter") };
  const { cogmLevel } = await import("./cogm-bridge.mjs");
  if (cogmLevel() < 3) return { error: t("MTA20.AiSession.Begin.NotRunning") };
  await startPlaying({ solo: false });
  return { ok: true };
}

/**
 * What Start game agrees to spend, stated first (one line by the button). Text: this table's own average per AI turn
 * once the co-GM has taken five or more, otherwise about 15,000 tokens in and 800 out at the model's list price;
 * about 30 turns an hour. Read-aloud (only when ticked): about 12,000 characters an hour. Item sounds (with a Sound
 * effects key): 1.5 s each, up to 25 when a fight starts. Pictures (with a Pictures key): only if the AI builds an
 * adventure, a picture per map. A price the system doesn't know says so instead of guessing.
 */
export const COST_ASSUME = { turnsPerHour: 30, turn: { input: 15000, output: 800 }, readAloudChars: 12000, soundSeconds: 1.5, soundsPerFight: 25 };
export async function costEstimate() {
  const P = await import("../ai/providers.mjs");
  const unknown = t("MTA20.AiSession.Cost.Unknown");
  const $ = c => (c == null ? unknown : `$${c < 0.1 ? c.toFixed(3) : c.toFixed(2)}`);
  const cfg = P.aiConfig();
  const saved = game.user.getFlag("mta20", "cogmSession");
  const turns = (saved?.history ?? []).filter(h => h.role === "assistant").length;
  const perTurn = turns >= 5 && saved?.cost > 0 ? saved.cost / turns : P.costOf(cfg.model, COST_ASSUME.turn);
  const parts = [t("MTA20.AiSession.Cost.Text", { cost: perTurn == null ? unknown : $(perTurn * COST_ASSUME.turnsPerHour), n: COST_ASSUME.turnsPerHour, model: cfg.model || "?" })];
  const V = await import("../ai/voice.mjs");
  if (V.voiceReady() && S("aiVoiceAuto", false)) { const v = V.voiceConfig(); parts.push(t("MTA20.AiSession.Cost.ReadAloud", { cost: $(V.speechCost(v.provider, v.model, COST_ASSUME.readAloudChars)) })); }
  const A = await import("../ai/audio-gen.mjs");
  if (A.sfxReady()) parts.push(t("MTA20.AiSession.Cost.Sounds", { cost: $(A.sfxCost(COST_ASSUME.soundSeconds)), n: COST_ASSUME.soundsPerFight }));
  const I = await import("../ai/images.mjs");
  if (I.imagesReady()) { const c = I.imageConfig(); parts.push(t("MTA20.AiSession.Cost.Pictures", { cost: $(c.provider === "gemini" ? I.geminiImageCost(c.model, 1) : null) })); }
  return t("MTA20.AiSession.Cost.Line", { list: parts.join("; ") });
}

export function registerAiSession() {
  CONFIG.queries["mta20.beginPlaying"] = async (data, { user } = {}) => {
    if (!game.users.activeGM?.isSelf) return { error: t("MTA20.PregenChat.Error.NoGm") };
    try { return await beginFor(data?.messageId, user); } catch (err) { console.error("mta20 | begin playing", err); return { error: err.message }; }
  };
  Hooks.on("renderChatMessageHTML", (message, html) => { if (message.getFlag("mta20", "kind") === "aiSessionWaiting") drawBegin(message, html); });
  Hooks.on("updateUser", (u, ch) => { if ("character" in ch) for (const m of game.messages.filter(x => x.getFlag("mta20", "kind") === "aiSessionWaiting")) ui.chat?.updateMessage?.(m); });
  // Solo never outlives its game: a player connecting, or the world loading again, turns it off.
  Hooks.on("userConnected", (user, connected) => { if (connected && !user.isGM && game.user.isGM && S("cogmSolo", "")) { stopSolo(); ui.notifications.info(t("MTA20.AiSession.SoloOffJoined", { name: user.name })); } });
  Hooks.once("ready", () => { if (game.user.isGM && S("cogmSolo", "")) stopSolo(); });
  Hooks.on("mta20SoloChanged", () => soloReminder());
  Hooks.on("combatStart", combat => { fightCatchUp(combat).catch(err => console.warn("mta20 | item sounds", err)); });
  Hooks.on("mta20CogmAdventure", r => { afterAiAdventure(r).catch(err => console.warn("mta20 | item sounds", err)); });
  for (const h of ["renderChatLog", "renderChatInput", "renderSidebar", "collapseSidebar"]) Hooks.on(h, () => setTimeout(soloReminder, 50));
  Hooks.on("chatMessage", (log, message) => { try { return soloChat(message); } catch (err) { console.warn("mta20 | solo chat", err); return true; } });
  const refresh = () => { const a = AiSessionApp.instance; if (a?.rendered) a.render(); };
  Hooks.on("userConnected", refresh);
  Hooks.on("updateUser", refresh);
  Hooks.on("mta20CogmAdventure", refresh);
  Hooks.on("createFolder", refresh);
  // "Make your own": the player's button opens the Character Builder; what they make becomes their character.
  Hooks.on("renderChatMessageHTML", (message, html) => {
    if (message.getFlag("mta20", "kind") !== "makeCharacter") return;
    html.querySelectorAll("[data-open-builder]").forEach(b => {
      if (b.dataset.openBuilder !== game.user.id && !game.user.isGM) { b.hidden = true; return; }
      b.addEventListener("click", async () => {
        if (!game.user.isGM && !game.user.can("ACTOR_CREATE")) return ui.notifications.warn(t("MTA20.AiSession.Chars.NoCreate"));
        const { CharacterBuilder } = await import("./builder.mjs");
        new CharacterBuilder({ spec: { kind: "mage" } }).render(true);
      });
    });
  });
}
