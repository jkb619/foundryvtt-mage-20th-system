/**
 * AI prose for the chat: a "Narrate" button, for the Storyteller only, turns a roll (or a whole combat exchange)
 * into a short passage of story, in italics, third person and past tense.
 *
 * - The button shows on roll cards (skills, magick, attacks, Willpower...) whenever this browser has an AI set up.
 * - One switch at the foot of the chat sidebar, for the Storyteller only: who sees the prose (GM only, or the table).
 *   Rolls that were whispered or blind, and rolls by hidden tokens, are always narrated to the GM only.
 * - Combat cards belong to an exchange (flags.mta20.exchange = the attack or casting card's id): attack, defence,
 *   damage, soak and damage taken. Narrating any of them narrates the whole exchange as one passage, so it is best
 *   clicked once the damage is resolved.
 */
import { generateStructured, aiReady } from "../ai/providers.mjs";
import { tokenZone } from "../zones/zones.mjs";

const S = k => game.settings.get("mta20", k);

const INSTRUCTIONS = `# Task: narrate a roll for a Mage: The Ascension game
You turn the mechanical record of one dice roll, or one exchange of blows or spells, into a short passage of story for the players.
- Write original prose in the World of Darkness tone: concrete, sensory, a little dark. Third person, past tense. Use the characters' names.
- Tell what happened, faithfully: a failure fails, a botch goes wrong in a vivid but plausible way, a marginal success barely works, many successes look impressive. Who hit whom, how badly, whether a defence or armour turned a blow aside, and how hurt someone is afterwards must match the record.
- Never mention dice, successes, difficulty, pools, health levels or other game terms. Paradox and magick may show as their effects: coincidental magick looks like luck or skill; vulgar magick is plainly impossible and reality pushes back.
- When the record names a target, say by name who was attacked, hit or missed (never "something", "whatever it caught" or "its prey" for a known target). If no target is given, keep the target vague rather than inventing one.
- Use the scene and the characters' concepts for colour, but invent nothing that changes the outcome or the situation.
- One roll: two or three sentences. A combat exchange: one paragraph of four to seven sentences, like a passage from a novel.
Return JSON: { "prose": "..." } with plain text only (no markdown).`;

const SCHEMA = { type: "object", additionalProperties: false, required: ["prose"], properties: { prose: { type: "string" } } };

export function registerNarrate() {
  game.settings.register("mta20", "proseAudience", { scope: "world", config: false, type: String, default: "gm" });
  Hooks.on("renderChatLog", (app, html) => addSwitches(html instanceof HTMLElement ? html : html[0]));
  Hooks.on("renderChatMessageHTML", (message, html) => addButton(message, html));
}

/* -------------------------------------------- */
/*  Storyteller switches                         */
/* -------------------------------------------- */

function addSwitches(root) {
  if (!game.user.isGM || !root || !aiReady()) return;
  root.querySelector(".mta-prose-bar")?.remove();
  const anchor = root.querySelector(".chat-form, #chat-form, form.chat-form") ?? root.querySelector("textarea")?.closest("form, div");
  if (!anchor) return;
  const bar = document.createElement("div");
  bar.className = "mta-prose-bar";
  // The switch redraws only itself: Recap and Previously (session-recap.mjs) share the bar.
  const sw = document.createElement("button");
  sw.type = "button"; sw.className = "mta-prose-audience";
  sw.dataset.tooltip = "Who sees the prose from Narrate (click to switch). Whispered and blind rolls, and hidden tokens, are always GM only";
  const render = () => {
    const table = S("proseAudience") === "table";
    sw.innerHTML = `<i class="fa-solid fa-feather-pointed"></i> Narration shown to: <i class="fa-solid ${table ? "fa-users" : "fa-user-secret"}"></i> <b>${table ? "the table" : "GM only"}</b>`;
  };
  sw.onclick = async () => { await game.settings.set("mta20", "proseAudience", S("proseAudience") === "table" ? "gm" : "table"); render(); };
  render();
  bar.append(sw);
  anchor.before(bar);
}

/* -------------------------------------------- */
/*  Narrate button                               */
/* -------------------------------------------- */

const NARRATABLE = new Set(["standard", "magick", "attack", "defence", "damage", "soak", "health", "backlash"]);

function addButton(message, html) {
  if (!game.user.isGM || !NARRATABLE.has(message.getFlag("mta20", "kind")) || !aiReady()) return;
  const card = html.querySelector(".mta-card");
  if (!card) return;
  const combat = !!exchangeOf(message);
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "mta-narrate mta-ai";
  btn.dataset.tooltip = combat ? "Tell this whole exchange as a passage of story (best once the damage is resolved)" : "Tell this roll as a few lines of story";
  btn.innerHTML = `<i class="fa-solid fa-feather-pointed"></i> Narrate${combat ? " exchange" : ""}`;
  btn.addEventListener("click", ev => {
    ev.preventDefault(); ev.stopPropagation();
    narrate(message).catch(err => ui.notifications.error(`Narration failed: ${err.message}`));
  });
  card.append(btn);
}

/** The exchange a card belongs to: an attack or casting card starts one; the others carry its id. */
export function exchangeOf(message) {
  const f = message.flags?.mta20 ?? {};
  if (f.exchange) return f.exchange;
  if (f.kind === "attack" || (f.kind === "magick" && game.messages.some(m => m.flags?.mta20?.exchange === message.id))) return message.id;
  return null;
}

/* -------------------------------------------- */
/*  Narration                                   */
/* -------------------------------------------- */

/** What a card says, as plain lines (title, pool, outcome and notes; no buttons or dice faces). */
export function cardText(message) {
  const el = document.createElement("div");
  el.innerHTML = message.content;
  el.querySelectorAll("button, .mta-card-buttons, .mta-dice, .mta-narrate").forEach(n => n.remove());
  const pick = sel => [...el.querySelectorAll(sel)].map(n => n.textContent.replace(/\s+/g, " ").trim()).filter(Boolean);
  const lines = [...pick("h3"), ...pick(".mta-card-sub"), ...pick(".mta-card-pool").map(t => `Pool: ${t}`), ...pick(".mta-card-params"),
    ...pick(".mta-outcome").map(t => `Result: ${t}`), ...pick(".mta-card-lines li"), ...pick(".mta-note"), ...pick(".mta-card > p")];
  const who = message.speaker?.alias || game.actors.get(message.speaker?.actor)?.name || "";
  // The card's own "Target:" note is replaced by the names recorded with the roll, when there are any.
  const targets = targetsOf(message).map(a => a.name);
  const kept = targets.length ? lines.filter(l => !/^Targets?:/.test(l)) : lines;
  if (targets.length) kept.push(`Target: ${targets.join(", ")}`);
  return `${who ? `[${who}] ` : ""}${[...new Set(kept)].join(" | ")}`;
}

/** The actors an attack or spell card was aimed at (the tokens targeted when it was rolled). */
export function targetsOf(message) {
  const list = message.flags?.mta20?.targets ?? [];
  return (Array.isArray(list) ? list : String(list).split(",")).map(u => {
    try { const d = fromUuidSync(u); return d?.actor ?? d; } catch { return null; }
  }).filter(Boolean);
}

export function actorsIn(messages) {
  const seen = new Map();
  for (const m of messages) {
    for (const a of [ChatMessage.implementation.getSpeakerActor(m.speaker), ...targetsOf(m)]) if (a && !seen.has(a.id)) seen.set(a.id, a);
  }
  return [...seen.values()];
}

function sceneText(actors) {
  const sc = canvas?.scene;
  if (!sc) return "";
  const b = sc.getFlag("mta20", "builder") ?? {};
  const lines = [`Scene: ${sc.navName || sc.name}`];
  if (b.prompt) lines.push(`Place: ${b.prompt}`);
  const dark = sc.environment?.darknessLevel ?? 0;
  lines.push(dark > 0.6 ? "Light: dark" : dark > 0.25 ? "Light: dim" : "Light: lit");
  for (const a of actors) {
    const tok = a.getActiveTokens?.()[0]?.document;
    const z = tok ? tokenZone(tok) : null;
    if (z?.name) lines.push(`${a.name} is in: ${z.name}`);
  }
  return lines.join("\n");
}

function characterText(actors) {
  return actors.map(a => {
    const id = a.system?.identity ?? {};
    const bits = [a.type, id.concept, id.affiliation].filter(Boolean).join(", ");
    return `- ${a.name}${bits ? ` (${bits})` : ""}`;
  }).join("\n");
}

/** Whether the prose must stay with the Storyteller: whispered or blind rolls, or a hidden token. */
function secret(messages, actors) {
  if (messages.some(m => m.blind || m.whisper?.length)) return true;
  return actors.some(a => a.getActiveTokens?.().some(t => t.document.hidden));
}

/** Narrate a roll card, or the whole exchange it belongs to (Storyteller only). */
export async function narrate(message) {
  if (!aiReady()) throw new Error("No AI is set up in this browser: Game Settings → Mage: The Ascension → AI Assistant.");
  const ex = exchangeOf(message);
  const messages = ex
    ? game.messages.contents.filter(m => m.id === ex || m.flags?.mta20?.exchange === ex).sort((a, b) => a.timestamp - b.timestamp)
    : [message];
  const actors = actorsIn(messages);
  const gmOnly = S("proseAudience") !== "table" || secret(messages, actors);
  const record = messages.map(cardText).join("\n");
  const placeholder = await ChatMessage.implementation.create({
    speaker: { alias: "Narrator" },
    content: `<div class="mta-card mta-prose pending"><p><em>…</em></p></div>`,
    whisper: gmOnly ? ChatMessage.implementation.getWhisperRecipients("GM").map(u => u.id) : [],
    flags: { mta20: { kind: "prose", proseFor: ex ?? message.id } }
  });
  try {
    const res = await generateStructured({
      system: [INSTRUCTIONS], name: "narration", schema: SCHEMA, maxTokens: 1500, light: true,
      context: `Characters:\n${characterText(actors) || "- unknown"}\n\n${sceneText(actors)}`,
      prompt: `${ex ? "Narrate this combat exchange as one passage." : "Narrate this roll."}\n\nRecord, in order:\n${record}`
    });
    const prose = String(res.data?.prose ?? "").trim();
    if (!prose) throw new Error("The AI returned no text.");
    const paras = prose.split(/\n{2,}/).map(p => `<p><em>${foundry.utils.escapeHTML(p.trim())}</em></p>`).join("");
    await placeholder.update({ content: `<div class="mta-card mta-prose">${paras}</div>` });
    return placeholder;
  } catch (err) {
    await placeholder.delete();
    throw err;
  }
}
