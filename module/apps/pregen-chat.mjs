/**
 * The players' own choice in an AI-run game, asked in chat: "Play a pregen, or make your own?" A card is whispered to
 * each player who still needs a character (and the Storyteller), with a button per pregen and Make your own.
 *  - A pregen: the click goes to the Storyteller's client (a query, as the Chantry's), which checks it (the card is the
 *    sender's, they have no character yet, nobody else holds that pregen), imports it if needed, gives the player
 *    ownership, makes it their character and says so in chat. With no Storyteller connected, the button says so.
 *  - A pregen someone else has shows as taken; a player who has a character sees it done. Clicking twice, or an old
 *    card, is safe.
 *  - Make your own: the Character Builder opens on that player's screen; what they make becomes theirs.
 * Which characters count as pregens stays the Storyteller's (apps/pregens.mjs confirms them).
 */
import { t } from "../i18n.mjs";
import { tierAllows } from "../tiers.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const KIND = "pregenChoice";
const idOf = uuid => String(uuid ?? "").split(".").pop();
/** The world actor for a pregen entry, if it's in the world (compendium ones are imported keeping their ids). */
const actorOf = e => game.actors.get(idOf(e.uuid)) ?? game.actors.find(a => a.name === e.name) ?? null;
const holder = e => { const a = actorOf(e); return a ? game.users.find(u => u.character?.id === a.id) ?? null : null; };

/** Post the choice to these players (default: every player without a character). pregens: [{ uuid, name, img }]. */
export async function askPlayersInChat(pregens, users = null) {
  users ??= game.users.filter(u => !u.isGM && !u.character);
  const gms = game.users.filter(u => u.isGM).map(u => u.id), list = pregens.map(p => ({ uuid: p.uuid, name: p.name, img: p.img ?? "" }));
  const out = [];
  // One card per player: a new card replaces their earlier one (the new list is the one that counts).
  const old = game.messages.filter(m => m.getFlag("mta20", "kind") === KIND && users.some(u => u.id === m.getFlag("mta20", "for"))).map(m => m.id);
  if (old.length) await ChatMessage.implementation.deleteDocuments(old).catch(() => {});
  for (const u of users) out.push(await ChatMessage.implementation.create({
    speaker: { alias: t("MTA20.AiSession.Speaker") }, whisper: [u.id, ...gms], flags: { mta20: { kind: KIND, for: u.id, pregens: list } },
    content: `<div class="mta20 mta-card mta-ai-session-card mta-pregen-choice"><p>${esc(t(list.length ? "MTA20.PregenChat.Ask" : "MTA20.PregenChat.AskOwn", { name: u.name }))}</p><div data-pregen-buttons></div></div>`
  }));
  return out;
}

/** The Storyteller's side of a player's pick: checked, imported if needed, owned, assigned, announced. */
export async function pickPregen({ messageId, index }, user) {
  const m = game.messages.get(messageId), f = m?.getFlag("mta20", "pregens");
  if (!m || m.getFlag("mta20", "kind") !== KIND) return { error: t("MTA20.PregenChat.Error.Gone") };
  if (m.getFlag("mta20", "for") !== user?.id && !user?.isGM) return { error: t("MTA20.PregenChat.Error.NotYours") };
  const target = game.users.get(m.getFlag("mta20", "for"));
  if (target?.character) return { error: t("MTA20.PregenChat.Error.HasOne", { name: target.character.name }) };
  const e = (f ?? [])[Number(index)];
  if (!e) return { error: t("MTA20.PregenChat.Error.Gone") };
  const h = holder(e); if (h && h.id !== target.id) return { error: t("MTA20.PregenChat.Error.Taken", { name: e.name, player: h.name }) };
  const P = await import("./pregens.mjs");
  const [actor] = await P.importPregens([{ ...e, inWorld: actorOf(e) }]);
  if (!actor) return { error: t("MTA20.PregenChat.Error.Gone") };
  await P.assignPregen(actor, target);
  await ChatMessage.implementation.create({ speaker: { alias: t("MTA20.AiSession.Speaker") }, whisper: [target.id, ...game.users.filter(u => u.isGM).map(u => u.id)],
    content: `<div class="mta20 mta-card mta-ai-session-card"><p><i class="fa-solid fa-circle-check"></i> ${esc(t("MTA20.PregenChat.Yours", { name: actor.name, player: target.name }))}</p></div>`,
    flags: { mta20: { kind: "aiSessionCharacter" } } });
  return { ok: true, actor: actor.id };
}

/** Draw a card's buttons for this client: the pregens (taken / done), and Make your own. */
function drawButtons(message, html) {
  const box = html.querySelector("[data-pregen-buttons]"); if (!box) return;
  const target = game.users.get(message.getFlag("mta20", "for")), list = message.getFlag("mta20", "pregens") ?? [];
  const mine = game.user.id === target?.id || game.user.isGM;
  if (target?.character) { box.innerHTML = `<p class="mta-good"><i class="fa-solid fa-circle-check"></i> ${esc(t("MTA20.PregenChat.Done", { name: target.character.name, player: target.name }))}</p>`; return; }
  if (!mine) { box.innerHTML = ""; return; }
  box.innerHTML = list.map((e, i) => { const h = holder(e), taken = h && h.id !== target?.id;
    return `<button type="button" class="mta-btn mta-pregen-pick" data-pregen-pick="${i}" ${taken ? "disabled" : ""}><span>${esc(e.name)}</span>${taken ? ` <em>${esc(t("MTA20.PregenChat.Taken", { player: h.name }))}</em>` : ""}</button>`; }).join("")
    + `<button type="button" class="mta-btn mta-pregen-own" data-pregen-own><i class="fa-solid fa-user-pen"></i> <span>${esc(t("MTA20.PregenChat.Own"))}</span></button>`;
  for (const b of box.querySelectorAll("[data-pregen-pick]")) b.addEventListener("click", async () => {
    if (b.disabled) return;
    b.disabled = true;
    let r;
    try {
      if (game.user.isGM) r = await pickPregen({ messageId: message.id, index: b.dataset.pregenPick }, game.user);
      else {
        const gm = game.users.activeGM;
        if (!gm) r = { error: t("MTA20.PregenChat.Error.NoGm") };
        else if (!game.user.hasPermission("QUERY_USER")) r = { error: t("MTA20.PregenChat.Error.NoQuery") };
        else r = await gm.query("mta20.pregenChoice", { messageId: message.id, index: b.dataset.pregenPick }, { timeout: 20000 });
      }
    } catch (err) { r = { error: err.message }; }
    if (r?.error) { ui.notifications.warn(r.error); b.disabled = false; }
  });
  box.querySelector("[data-pregen-own]")?.addEventListener("click", async () => {
    if (!game.user.isGM && !game.user.can("ACTOR_CREATE")) return ui.notifications.warn(t("MTA20.AiSession.Chars.NoCreate"));
    const { CharacterBuilder } = await import("./builder.mjs");
    new CharacterBuilder({ spec: { kind: "mage" } }).render(true);
  });
}

/* ---------------- players who arrive later ---------------- */

const S = (k, d) => { try { return game.settings.get("mta20", k); } catch { return d; } };
/** The latest AI game's waiting card (Start game posts it), or null. */
const waitingCard = () => game.messages.contents.findLast(m => m.getFlag("mta20", "kind") === "aiSessionWaiting") ?? null;

/** Is an AI game on, run from this browser? (the active Storyteller's; the AI Game Master level; not solo; Start game pressed) */
export function aiGameOn() {
  if (!game.users.activeGM?.isSelf) return false;
  const level = Math.min(3, Math.max(1, Number(S("cogmLevel", 1)) || 1));
  return level >= 3 && !S("cogmSolo", "") && !!waitingCard() && tierAllows("cogm");
}

const offered = new Set();
/**
 * A player in an AI game with no character and no card of their own: post them the card (the pregens offered at Start
 * game, or the ones found now). One card per player: a card already in chat serves again (it shows the choice while they
 * have no character), so reconnecting or reloading posts nothing new. Returns the new card, or null.
 */
export async function offerOnArrival(user) {
  if (!user || user.isGM || user.character || !aiGameOn()) return null;
  if (offered.has(user.id) || game.messages.some(m => m.getFlag("mta20", "kind") === KIND && m.getFlag("mta20", "for") === user.id)) return null;
  offered.add(user.id);
  try {
    const last = game.messages.contents.findLast(m => m.getFlag("mta20", "kind") === KIND);
    const list = last?.getFlag("mta20", "pregens") ?? await (await import("./pregens.mjs")).adventurePregens().catch(() => []);
    // Checked again after the wait: a card posted meanwhile (Start game, Ask the players in chat) serves instead.
    if (user.character || game.messages.some(m => m.getFlag("mta20", "kind") === KIND && m.getFlag("mta20", "for") === user.id)) return null;
    const [card] = await askPlayersInChat(list, [user]);
    const { tellStoryteller } = await import("./unattended.mjs");
    await tellStoryteller(esc(t("MTA20.PregenChat.Arrived", { player: user.name })), "aiSessionNote");
    return card ?? null;
  } catch (err) { offered.delete(user.id); throw err; }
}

/** A player's character chosen (a pregen, or made in the Builder) once the game has begun: the AI Game Master brings them in. */
const welcomed = new Set();
async function welcomeIn(user) {
  if (!user || user.isGM || !user.character || !aiGameOn() || !waitingCard()?.getFlag("mta20", "begun") || welcomed.has(user.id)) return;
  welcomed.add(user.id);
  try {
    const { aiReady } = await import("../ai/providers.mjs");
    if (!aiReady()) return;
    const C = await import("./cogm.mjs");
    await C.askCogm(`A player has just joined the game: ${user.name} plays ${user.character.name}. Bring ${user.character.name} into the scene in a way that fits the story, then carry on.`, { kind: "ask" });
  } catch (err) { console.warn("mta20 | welcome a new player", err); }
}

export function registerPregenChat() {
  // Whoever connects (or loses their character) during an AI game gets the choice; a reload checks who's here.
  Hooks.on("userConnected", (user, connected) => { if (connected) setTimeout(() => offerOnArrival(user).catch(err => console.warn("mta20 | pregen card", err)), 1500); });
  Hooks.on("updateUser", (user, changes) => {
    if (!("character" in changes) || !game.users.activeGM?.isSelf) return;
    if (!user.character && user.active) offerOnArrival(user).catch(err => console.warn("mta20 | pregen card", err));
    else if (user.character) welcomeIn(user);
  });
  Hooks.once("ready", () => setTimeout(() => { for (const u of game.users.filter(x => x.active && !x.isGM)) offerOnArrival(u).catch(() => {}); }, 3000));
  CONFIG.queries["mta20.pregenChoice"] = async (data, { user } = {}) => {
    if (!game.users.activeGM?.isSelf) return { error: t("MTA20.PregenChat.Error.NoGm") };
    try { return await pickPregen(data ?? {}, user); } catch (err) { console.error("mta20 | pregen choice", err); return { error: err.message }; }
  };
  Hooks.on("renderChatMessageHTML", (message, html) => { if (message.getFlag("mta20", "kind") === KIND) drawButtons(message, html); });
  // A character given out (or taken back): every open card shows who has what.
  Hooks.on("updateUser", (u, changes) => {
    if (!("character" in changes)) return;
    for (const m of game.messages.filter(x => x.getFlag("mta20", "kind") === KIND)) ui.chat?.updateMessage?.(m);
  });
}
