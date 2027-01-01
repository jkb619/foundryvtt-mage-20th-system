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

export function registerPregenChat() {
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
