/**
 * Quick Tarot draws, for a one-off omen or random answer in play (the "Tarot Draw" macro):
 * choose what it is about, draw a single card or deal a spread, and get it interpreted. Nothing is created.
 *  - The cards are revealed to the table (turned over on everyone's screen, as with the Tarot reader's reveal) or to
 *    you only, and the reading is posted to chat (whispered to you, if only you are to see it).
 *  - With the AI Assistant the interpretation is written for the question asked; without it, the card meanings are used.
 *  - With Voice, it can be read aloud as it is revealed; the chat card is a narration card, so it can be played for
 *    the table again later.
 * game.mta20.tarotDraw() opens it; { lay: "celtic" } picks the spread it starts on.
 */
import { LAYS, READINGS, SUITS, RANK_PERSON, loadDeck, shuffleArray, coin, cardText, synthesis } from "./tarot.mjs";
import { revealToTable, show } from "./tarot-reveal.mjs";
import { zoomAttrs } from "./card-zoom.mjs";
import { generateStructured, aiReady, AiError } from "../ai/providers.mjs";
import { voiceReady, speak } from "../ai/voice.mjs";
import { storeImage, canUpload } from "../ai/images.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const OMEN = { label: "An omen or quick answer", aspects: ["What the cards say"] };

const QUICK_READING = `You are the reader at a Mage: The Ascension table, interpreting a Mage Tarot draw made in play for a quick omen or a random answer.
If a question or situation is given, answer it through the cards; otherwise read them as an omen for what comes next.
Write "words" to be read aloud to the players: 50 to 120 words (fewer for one card), present tense, evocative and a little ominous, naming each card once in its position, ending on a clear sense of the answer (yes, no, beware, wait, a person, a place) or an omen.
Never use game terms (dots, Spheres by rating, Arete, dice), page numbers, book titles or citations.
Write "notes" for the Storyteller only: two to four short, concrete ideas for using the answer at the table right now.
Return JSON: { "title": "a short evocative title", "words": "...", "notes": ["...", "..."] }`;
const QUICK_SCHEMA = {
  type: "object", additionalProperties: false, required: ["title", "words", "notes"],
  properties: { title: { type: "string" }, words: { type: "string" }, notes: { type: "array", items: { type: "string" } } }
};

/** Ask what the draw is for, deal it, interpret it, reveal it and post it. */
export async function tarotDraw({ lay: startLay = "single" } = {}) {
  const deck = await loadDeck();
  if (!deck) return ui.notifications.warn("The Mage Tarot deck comes with the Mage compendium module (mta-compendium). Install and enable it to draw cards.");
  const canAi = aiReady(), canVoice = voiceReady() && canUpload();
  const readings = [["omen", OMEN.label], ...Object.entries(READINGS).map(([k, v]) => [k, v.label])];
  const opt = (pairs, sel) => pairs.map(([k, v]) => `<option value="${k}" ${k === sel ? "selected" : ""}>${esc(v)}</option>`).join("");
  const { DialogV2 } = foundry.applications.api;
  const form = await DialogV2.wait({
    window: { title: "Tarot Draw", icon: "fa-solid fa-star-and-crescent" },
    classes: ["mta20", "mta-dialog", "mta-tarot-draw"], position: { width: 460 }, rejectClose: false,
    content: `<div class="mta-roll-form">
      <label>What is it about? <span class="mta-hint">(optional)</span>
        <input type="text" name="question" placeholder="e.g. Is the warehouse watched? What does the stranger want?" autofocus/></label>
      <label>Reading <select name="reading">${opt(readings, "omen")}</select></label>
      <label>Spread <select name="lay">${opt(Object.entries(LAYS).map(([k, v]) => [k, v.label]), LAYS[startLay] ? startLay : "single")}</select></label>
      <label class="mta-check"><input type="checkbox" name="reversals" checked/> Reversed cards</label>
      <fieldset class="mta-fieldset"><legend>Reveal to</legend>
        <label class="mta-check"><input type="radio" name="to" value="table" ${game.user.isGM ? "checked" : ""}/> The table: the cards turn over on everyone's screen</label>
        <label class="mta-check"><input type="radio" name="to" value="me" ${game.user.isGM ? "" : "checked"}/> Just me (the chat card is whispered to me)</label>
      </fieldset>
      ${canAi ? `<label class="mta-check mta-ai"><input type="checkbox" name="ai" checked/> Interpret with the AI</label>` : `<p class="mta-hint">Without the AI Assistant, the reading uses the cards' meanings.</p>`}
      ${canVoice ? `<label class="mta-check mta-ai"><input type="checkbox" name="voice" ${game.user.isGM ? "checked" : ""}/> Read it aloud (narrator voice)</label>` : ""}
    </div>`,
    buttons: [{ action: "draw", label: "Draw", icon: "fa-solid fa-hand-sparkles", default: true,
      callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object },
      { action: "cancel", label: "Cancel", icon: "fa-solid fa-xmark" }]
  });
  if (!form || typeof form !== "object") return null;
  return drawAndRead(deck, {
    question: String(form.question ?? "").trim(), readingKey: form.reading || "omen", layKey: LAYS[form.lay] ? form.lay : "single",
    reversals: !!form.reversals, table: form.to !== "me", ai: canAi && !!form.ai, voice: canVoice && !!form.voice
  });
}

async function drawAndRead(deck, { question, readingKey, layKey, reversals, table, ai, voice }) {
  const lay = LAYS[layKey];
  const r = READINGS[readingKey] ?? OMEN;
  let pool = shuffleArray(deck.cards);
  let querent = null;
  if (lay.querent) {
    const court = deck.cards.filter(c => c.rank && RANK_PERSON[c.rank]);
    querent = court[Math.floor(Math.random() * court.length)];
    pool = pool.filter(c => c.id !== querent.id);
  }
  const dealt = lay.positions.map((p, i) => ({ card: pool[i], reversed: reversals && coin(1 / 3), revealed: true }));
  const lines = dealt.map((d, i) => {
    const pos = lay.positions[i];
    const aspect = lay.positions.length === 1 ? r.aspects[0] : pos.label;
    return { d, pos, ...cardText(d.card, d.reversed, aspect, readingKey, pos) };
  });
  const notes = synthesis(dealt, readingKey);
  const named = l => `${l.d.card.name}${l.d.reversed ? " (reversed)" : ""}`;

  // Without the AI (or if it fails): the card meanings, which the reveal shows and the voice reads.
  let reading = { title: question || r.label, words: lines.map(l => `${l.aspect}: ${named(l)}. ${l.base} ${l.idea ?? ""}`.trim()).join("\n\n"), notes: [] };
  const progress = ui.notifications.info(ai || voice ? "Reading the cards…" : "Dealing…", { permanent: ai || voice });
  try {
    if (ai) {
      const prompt = [`Reading type: ${r.label}. Spread: ${lay.label}.`, question ? `Question or situation: ${question}` : "No question given: read it as an omen.",
        querent ? `Querent card: ${querent.name}.` : "",
        ...lines.map(l => { const c = l.d.card, s = SUITS[c.suit];
          return `- ${l.aspect}: ${named(l)}. Meaning ${c.meaning}; keywords ${(l.d.reversed ? c.reversed : c.upright).join(", ")}; suit ${s.label}${s.faction ? ` (${s.faction}, ${s.element})` : ""}${c.association ? `; association ${c.association}` : ""}.`; }),
        notes.length ? `Overall: ${notes.join(" ")}` : ""].filter(Boolean).join("\n");
      try {
        const res = await generateStructured({ system: [QUICK_READING], prompt, schema: QUICK_SCHEMA, name: "tarot_quick", maxTokens: 900, light: true });
        if (res.data?.words) reading = { title: res.data.title || reading.title, words: res.data.words, notes: res.data.notes ?? [] };
      } catch (err) {
        console.warn("mta20 | tarot draw reading", err);
        ui.notifications.warn(`The AI reading failed, so the card meanings are used: ${err instanceof AiError ? err.message : err.message}`);
      }
    }
    let audio = null;
    if (voice) {
      try {
        const { blob, ext } = await speak(reading.words);
        audio = await storeImage(blob, "mta20-audio", `tarot-${Date.now().toString(36)}.${ext}`);
      } catch (err) { console.warn("mta20 | tarot draw voice", err); ui.notifications.warn(`The reading won't be read aloud: ${err.message}`); }
    }
    // The reveal: everyone's screen, or this one only.
    const data = { title: question || `${r.label}: ${lay.label}`, back: deck.backSrc, size: lay.size, reading: { title: reading.title, text: reading.words }, audio,
      cards: dealt.map((d, i) => ({ src: d.card.src, name: d.card.name, reversed: d.reversed, label: lay.positions[i].label, x: lay.positions[i].x, y: lay.positions[i].y })) };
    if (table) revealToTable(data); else show(data);
    await postCard({ question, r, lay, dealt, querent, lines, notes, reading, audio, table });
  } finally { progress?.remove?.(); }
}

/** The chat card: a narration card (so it can be read aloud and played for the table), with the cards and the reading. */
async function postCard({ question, r, lay, dealt, querent, lines, notes, reading, audio, table }) {
  const chips = dealt.map((d, i) => `<div class="mta-tarot-chip ${d.reversed ? "rev" : ""}" ${zoomAttrs(d.card.src, `${lay.positions[i].label}: ${d.card.name}${d.reversed ? " (reversed)" : ""}`, d.reversed)}><img src="${d.card.src}" alt=""/><span>${esc(lay.positions[i].label)}</span></div>`).join("");
  const paras = reading.words.split(/\n{2,}/).map(p => `<p>${esc(p.trim())}</p>`).join("");
  const cards = `<ul class="mta-tarot-quick-cards">${lines.map(l => `<li><b>${esc(l.aspect)}</b>: ${esc(l.d.card.name)}${l.d.reversed ? " (reversed)" : ""}. <span class="mta-hint">${esc(l.base)}</span></li>`).join("")}</ul>`;
  const gm = reading.notes.length || notes.length
    ? `<details class="mta-tarot-quick-notes"><summary>Storyteller notes</summary><ul>${[...reading.notes, ...notes].map(n => `<li>${esc(n)}</li>`).join("")}</ul></details>` : "";
  // Storyteller notes stay out of a card the players see: on a private draw they go in the card, otherwise in a whisper.
  const notesHere = !table && game.user.isGM ? gm : "";
  const content = `<div class="mta-card mta-prose mta-tarot-chat mta-tarot-quick">
    <h3><i class="fa-solid fa-star-and-crescent"></i> ${esc(reading.title)}</h3>
    ${question ? `<p class="mta-tarot-quick-q"><em>${esc(question)}</em></p>` : ""}
    <div class="mta-tarot-chips">${chips}</div>${querent ? `<p class="mta-hint">Querent: ${esc(querent.name)}</p>` : ""}
    <div class="mta-speak">${paras}</div>${cards}${notesHere}</div>`;
  await ChatMessage.create({
    content, speaker: ChatMessage.getSpeaker({ alias: "Mage Tarot" }), whisper: table ? [] : [game.user.id],
    flags: { mta20: { kind: "prose", tarot: { reading: r.label, lay: lay.label }, ...(audio ? { audio: { src: audio } } : {}) } }
  });
  if (table && game.user.isGM && gm) {
    await ChatMessage.create({ content: `<div class="mta20 mta-chat mta-tarot-quick">${gm.replace("<details", "<details open")}</div>`,
      speaker: ChatMessage.getSpeaker({ alias: "Mage Tarot" }), whisper: [game.user.id] });
  }
}
