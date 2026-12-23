/**
 * Mage Tarot: shuffle, lay out a spread and read it for one of the Storyteller uses described in the
 * Mage Tarot booklet (character creation, NPCs, plots, unexpected developments, spirits, unpredictable
 * elements, coincidental effects, rites of passage). The deck (card art and meanings) ships with the
 * Mage compendium module; this file holds only the table logic and original reading text.
 */
import { generateStructured, aiReady, usageText, aiConfig, AiError } from "../ai/providers.mjs";
import { AiProgress } from "./progress.mjs";
import { AiSettingsApp } from "../ai/settings.mjs";
import { SHARED_RULES } from "../ai/knowledge.mjs";
import { aiCharacter } from "./generator.mjs";
import { portraitsReady, paintPortrait, applyPortrait } from "../ai/portrait.mjs";
import { libraryContext } from "../ai/retrieval.mjs";
import { createActorFromSpec } from "../rules/spec-actor.mjs";
import { MTA } from "../config.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;
export const DECK_DIR = "modules/mta-compendium/assets/tarot";
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
import { zoomAttrs, hideZoom } from "./card-zoom.mjs";
import { revealToTable } from "./tarot-reveal.mjs";
import { voiceReady, speak } from "../ai/voice.mjs";
import { storeImage, canUpload } from "../ai/images.mjs";
import { withoutSorcerer, hasSorcerer } from "../rules/books.mjs";

/* ------------------------------------------------------------------ */
/*  Suits                                                              */
/* ------------------------------------------------------------------ */

/** The booklet pairs each suit with an Essence, a faction and an element. Flavour lines are original. */
export const SUITS = {
  Major: { label: "Major Arcana", faction: "", element: "", essence: "",
    flavor: { general: "a force of fate rather than circumstance", person: "someone who embodies a great archetype", place: "a place where fate gathers" } },
  Questing: { label: "Questing", essence: "Questing", faction: "the Traditions", element: "Fire", tarot: "Wands",
    flavor: { general: "drive, purpose and the search for perfection", person: "a seeker, often a Tradition mage", place: "somewhere bright, hot or full of purpose" } },
  Primordialism: { label: "Primordialism", essence: "Primordial", faction: "the Nephandi", element: "Water", tarot: "Cups",
    flavor: { general: "emotion, instinct and the pull of the depths", person: "someone ruled by feeling or appetite, perhaps touched by the Nephandi", place: "somewhere wet, dark, sensual or hidden" } },
  Dynamism: { label: "Dynamism", essence: "Dynamic", faction: "the Marauders", element: "Air", tarot: "Swords",
    flavor: { general: "change, thought and upheaval", person: "someone restless, sharp or unstable, perhaps a Marauder", place: "somewhere open, windy, chaotic or in flux" } },
  Pattern: { label: "Pattern", essence: "Pattern", faction: "the Technocracy", element: "Earth", tarot: "Pentacles",
    flavor: { general: "order, wealth and the material world", person: "someone practical, monied or methodical, perhaps a Technocrat", place: "somewhere solid, built, owned or engineered" } }
};
export const RANK_PERSON = {
  Page: "a young person, apprentice or messenger", Knight: "a driven younger adult who acts first",
  Queen: "a woman, or anyone, who rules by presence", King: "a man, or anyone, who holds authority"
};

/* ------------------------------------------------------------------ */
/*  Spreads (lays)                                                     */
/* ------------------------------------------------------------------ */

/**
 * Card positions in table units: x in card-widths, y in card-heights, plus optional rotation.
 * Celtic Cross follows the booklet: 1 covers the querent, 2 crosses, 3 below, 4 above, 5 right (recent past),
 * 6 left (long-term future), 7-10 rise in a staff on the right.
 */
const ring = (n, labels) => labels.map((label, i) => {
  const a = (-90 + (360 / n) * (i + 0.5)) * Math.PI / 180;   // first card just right of twelve o'clock, then clockwise
  return { label, x: 2.45 + Math.cos(a) * 2.2, y: 1.95 + Math.sin(a) * 1.55 };
});
export const LAYS = {
  single: { label: "Single card", querent: false, size: [1.4, 1.2], hint: "One card for quick inspiration.",
    positions: [{ label: "The card", role: "focus", x: 0.2, y: 0.1 }] },
  linear3: { label: "Linear: three cards (body, mind, spirit)", querent: false, size: [3.8, 1.2],
    hint: "Laid left to right: body or past, mind or present, spirit or future ambitions.",
    positions: [
      { label: "Body / past", role: "body", x: 0.2, y: 0.1 },
      { label: "Mind / present", role: "mind", x: 1.4, y: 0.1 },
      { label: "Spirit / future", role: "spirit", x: 2.6, y: 0.1 }] },
  linear4: { label: "Linear: four cards (a progression)", querent: false, size: [5.0, 1.2],
    hint: "Laid right to left toward the future; each card comments on the one before it.",
    positions: [
      { label: "Starting point", role: "start", x: 3.8, y: 0.1 },
      { label: "Development", role: "develop", x: 2.6, y: 0.1 },
      { label: "Complication", role: "complicate", x: 1.4, y: 0.1 },
      { label: "Where it leads", role: "outcome", x: 0.2, y: 0.1 }] },
  celtic: { label: "Celtic Cross (ten cards)", querent: true, size: [5.4, 4.5],
    hint: "The full spread: the querent's present, past, future, fears, influences, hopes and the end result.",
    querentPos: { x: 1.12, y: 1.68 },
    positions: [
      { label: "1. Covers: the forces at work now", role: "present", x: 1.25, y: 1.75 },
      { label: "2. Crosses: the conflict or obstacle", role: "obstacle", x: 1.25, y: 1.75, rot: 90 },
      { label: "3. Beneath: the basis, the short-term past", role: "basis", x: 1.25, y: 3.05 },
      { label: "4. Crowns: the immediate future", role: "crown", x: 1.25, y: 0.45 },
      { label: "5. Behind: the recent past", role: "recent", x: 2.45, y: 1.75 },
      { label: "6. Before: the long-term future", role: "future", x: 0.05, y: 1.75 },
      { label: "7. Inner concerns and fears", role: "fears", x: 4.0, y: 3.35 },
      { label: "8. Outside influences: friends and society", role: "influences", x: 4.0, y: 2.25 },
      { label: "9. Hopes and ideals", role: "hopes", x: 4.0, y: 1.15 },
      { label: "10. The end result", role: "result", x: 4.0, y: 0.05 }] },
  circle7: { label: "Circular: seven cards (a week)", querent: true, size: [5.8, 4.5],
    hint: "Seven cards around the querent, one per day, starting at the upper right for Sunday.",
    querentPos: { x: 2.45, y: 1.95 },
    positions: ring(7, ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]).map(p => ({ ...p, role: "step" })) },
  circle12: { label: "Circular: twelve cards (a year)", querent: true, size: [5.8, 4.5],
    hint: "Twelve cards around the querent, one per month, starting at the upper right.",
    querentPos: { x: 2.45, y: 1.95 },
    positions: ring(12, ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]).map(p => ({ ...p, role: "step" })) }
};

/* ------------------------------------------------------------------ */
/*  Readings (the booklet's Storyteller uses), all text original       */
/* ------------------------------------------------------------------ */

/**
 * aspects: what each card is asked about, in order; they repeat if the spread has more cards.
 * Spreads whose positions carry their own meaning (Celtic Cross, the three-card line) use those instead,
 * read through the lens below.
 */
export const READINGS = {
  character: { create: "actor", actorType: "mage", label: "Character creation", lay: "linear3",
    intro: "Build a player character from the cards: look, concept, temperament, Backgrounds, magick and destiny.",
    lens: "for the character",
    aspects: ["Looks, background and concept", "Temperament, Nature and Demeanor", "Ambitions, destiny and the Path to Ascension",
      "Backgrounds and connections", "Magick: Essence, Spheres and style", "A Merit or Flaw", "A secret from their past"] },
  npc: { create: "actor", actorType: "auto", label: "Non-player character", lay: "single",
    intro: "A quick personality for a Storyteller character. Limit the deck to one suit to fix their faction (Pattern for a Technocrat).",
    lens: "for the NPC",
    aspects: ["Who they are", "What they want", "How they treat the characters", "What they hide"] },
  plot: { create: "journal", actorType: "mage", label: "Plots and subplots", lay: "linear4",
    intro: "Story seeds: the picture, meaning, number and suit of each card can all suggest a thread.",
    lens: "for the story",
    aspects: ["The situation", "The complication", "Who is involved", "What is at stake", "The turning point", "A twist", "How it might end"] },
  unexpected: { create: "journal", actorType: "mage", label: "Unexpected developments", lay: "single",
    intro: "When the players go off-script: somewhere to go, someone to meet, or something they find.",
    lens: "for this scene",
    aspects: ["What suddenly happens", "Who turns up", "Where it leads"] },
  spirits: { create: "actor", actorType: "spirit", label: "Spirits and effects", lay: "single",
    intro: "Spirits, familiars, Umbral denizens and Realms, and how they react to the characters.",
    lens: "for the spirit or Realm",
    aspects: ["Its form and look", "Its nature and attitude", "Its Realm or haunt", "What it wants", "What it can give"] },
  unpredictable: { create: "journal", actorType: "spirit", label: "Unpredictable elements", lay: "single",
    intro: "How a Paradox backlash shows itself, what a Paradox spirit looks like or wants, a Paradox Realm, or an episode of Quiet and the way out of it.",
    lens: "for the Paradox or Quiet",
    aspects: ["How the backlash or Quiet shows itself", "The Paradox spirit or presence", "The Realm or delusion", "The way out"] },
  coincidental: { create: "rote", actorType: "mage", label: "Coincidental effects", lay: "single",
    intro: "Advanced option: the card suggests something nearby that could make a mage's Effect look coincidental. The Storyteller decides whether it fits, and can rule it vulgar if pushed too far.",
    lens: "as cover for magick",
    aspects: ["What is happening nearby", "How the magick could hide in it", "What could give it away"] },
  rites: { create: "journal", actorType: "mage", label: "Rites of passage", lay: "celtic",
    intro: "An ordeal, Seeking or journey of self-discovery, such as raising Arete. Full spreads work best.",
    lens: "for the Seeking",
    aspects: ["The nature of the ordeal", "The obstacle", "Why the mage seeks", "What comes next", "What set it in motion",
      "What they will face", "Their fear", "Who judges or helps them", "What they hope to gain", "What is won and what is lost"] }
};

/** Position roles with a meaning of their own, phrased per reading. */
const ROLE_TEXT = {
  body: "the body and the past", mind: "the mind and the present", spirit: "the spirit and future ambitions",
  present: "what is at work now", obstacle: "what stands in the way", basis: "what this rests on", crown: "what comes next",
  recent: "what has just happened", future: "the long-term future", fears: "inner concerns and fears",
  influences: "outside influences", hopes: "hopes and ideals", result: "the end result"
};

const FACTIONS = ["Akashic Brotherhood", "Akashayana", "Celestial Chorus", "Cult of Ecstasy", "Dreamspeakers", "Euthanatos", "Order of Hermes",
  "Sons of Ether", "Society of Ether", "Verbena", "Virtual Adepts", "Hollow Ones", "Ahl-i-Batin", "Technocracy", "Iteration X", "New World Order",
  "Progenitors", "Syndicate", "Void Engineers", "Nephandi", "Marauders", "Traditions"];
const SPHERES = ["Correspondence", "Entropy", "Forces", "Life", "Matter", "Mind", "Prime", "Spirit", "Time"];

/* ------------------------------------------------------------------ */
/*  Deck loading and shuffling                                         */
/* ------------------------------------------------------------------ */

let _deck = null;
export async function loadDeck() {
  // The deck's art comes with the compendium module; only while it's active in this world (a disabled module's files are
  // still served, but the world is meant to run without it).
  if (!game.modules.get("mta-compendium")?.active) return null;
  if (_deck) return _deck;
  const res = await fetch(foundry.utils.getRoute(`${DECK_DIR}/deck.json`)).catch(() => null);
  if (!res?.ok) return null;
  const data = await res.json();
  data.cards.forEach(c => { c.src = `${DECK_DIR}/${c.img}`; });
  data.backSrc = `${DECK_DIR}/${data.back}`;
  _deck = data;
  return data;
}

/** Fisher-Yates with crypto-strength random numbers. */
export function shuffleArray(a) {
  const out = [...a];
  const r = new Uint32Array(out.length);
  crypto.getRandomValues(r);
  for (let i = out.length - 1; i > 0; i--) { const j = r[i] % (i + 1); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}
export const coin = (p) => { const r = new Uint32Array(1); crypto.getRandomValues(r); return r[0] / 2 ** 32 < p; };

/* ------------------------------------------------------------------ */
/*  Interpretation                                                     */
/* ------------------------------------------------------------------ */

const lower = s => String(s ?? "").charAt(0).toLowerCase() + String(s ?? "").slice(1);
const list = (a) => a.length <= 1 ? (a[0] ?? "") : `${a.slice(0, -1).join(", ")} and ${a.at(-1)}`;
function keywords(card, reversed, n = 3) { return (reversed ? card.reversed : card.upright).slice(0, n).map(lower); }
function hintsFrom(card) {
  const a = card.association ?? "";
  return { factions: FACTIONS.filter(f => a.includes(f)), spheres: SPHERES.filter(s => a.includes(`Sphere of ${s}`) || a === s) };
}

/** One card's reading line for this reading type and aspect. */
export function cardText(card, reversed, aspect, readingKey, pos) {
  const suit = SUITS[card.suit];
  const kw = list(keywords(card, reversed));
  const meaning = reversed ? `${card.meaning}, reversed` : card.meaning;
  const person = card.rank ? RANK_PERSON[card.rank] : "";
  const h = hintsFrom(card);
  const assoc = card.association ? ` The card is associated with ${card.association}.` : "";
  const roleNote = ROLE_TEXT[pos.role] ? ` In this position it speaks to ${ROLE_TEXT[pos.role]}.` : "";
  const rev = reversed ? " Reversed, its energy is blocked, twisted or turned inward." : "";
  const base = `${meaning}: ${kw}.`;
  let idea;
  switch (readingKey) {
    case "character":
      idea = person ? `Consider making them ${person}, marked by ${suit.flavor.general}.`
        : card.suit === "Major" ? `Something fated shapes them: build on ${lower(card.meaning)}.`
        : `Give them a streak of ${suit.flavor.general}${suit.essence ? `; a ${suit.essence} Essence would fit` : ""}.`;
      if (h.factions.length) idea += ` A link to the ${list(h.factions)} could fit.`;
      if (h.spheres.length) idea += ` ${list(h.spheres)} could be a favoured Sphere.`;
      break;
    case "npc":
      idea = person ? `Picture ${person}: ${suit.flavor.person}.` : `They are ${suit.flavor.person}, driven by ${lower(card.meaning)}.`;
      if (h.factions.length) idea += ` They might belong to or deal with the ${list(h.factions)}.`;
      break;
    case "plot":
      idea = `A thread about ${lower(card.meaning)}, coloured by ${suit.flavor.general}${suit.faction ? `; it could tie in ${suit.faction}` : ""}${suit.element ? ` or the element of ${suit.element.toLowerCase()}` : ""}.`;
      if (person) idea += ` Someone involved: ${person}.`;
      break;
    case "unexpected":
      idea = person ? `${person.charAt(0).toUpperCase() + person.slice(1)} steps in, bringing ${keywords(card, reversed, 1)[0] ?? lower(card.meaning)}.`
        : `The scene lurches toward ${lower(card.meaning)}: ${suit.flavor.place}, or news that changes the plan.`;
      break;
    case "spirits":
      idea = `A spirit of ${lower(card.meaning)}${suit.element ? `, elementally tied to ${suit.element.toLowerCase()}` : ""}, showing ${kw}. Its Realm could be ${suit.flavor.place}.`;
      if (person) idea += ` It may take the shape of ${person}.`;
      break;
    case "unpredictable":
      idea = `Paradox takes the shape of ${lower(card.meaning)}: the mage is trapped by ${kw}. ${reversed ? "Escape lies in accepting the lesson rather than fighting it." : "Escape lies in recognising the pattern and answering it with its opposite."}`;
      break;
    case "coincidental":
      idea = `Nearby: something that fits ${lower(card.meaning)} and ${suit.flavor.general}. A mage who works with it rather than against it has cover for an Effect.`;
      break;
    case "omen":
      idea = person ? `Watch for ${person}, bringing ${keywords(card, reversed, 1)[0] ?? lower(card.meaning)}.`
        : `Expect ${lower(card.meaning)}, coloured by ${suit.flavor.general}.`;
      break;
    case "rites":
      idea = `The ordeal turns on ${lower(card.meaning)}; the mage must face ${kw}.${person ? ` A figure in it: ${person}.` : ""}`;
      break;
    default:
      idea = "";
  }
  return { aspect, base, idea, extra: `${roleNote}${rev}${assoc}`.trim() };
}

/** Overall notes: suit balance, Major Arcana, reversals and court cards. */
export function synthesis(drawn, readingKey) {
  const counts = {};
  for (const d of drawn) counts[d.card.suit] = (counts[d.card.suit] ?? 0) + 1;
  const total = drawn.length;
  const notes = [];
  const minor = Object.entries(counts).filter(([s]) => s !== "Major").sort((a, b) => b[1] - a[1]);
  if (minor.length && total > 1 && minor[0][1] >= 2 && (minor.length === 1 || minor[0][1] > minor[1][1])) {
    const s = SUITS[minor[0][0]];
    notes.push(`${s.label} dominates: ${s.flavor.general}${s.faction ? `, with the shadow of ${s.faction}` : ""}.`);
    if (readingKey === "character" && s.essence) notes.push(`A ${s.essence} Avatar Essence would suit this character.`);
    if (readingKey === "npc" && s.faction) notes.push(`This NPC most likely belongs to, or works for, ${s.faction}.`);
  }
  const majors = counts.Major ?? 0;
  if (total >= 3 && majors / total >= 0.4) notes.push(`${majors} of ${total} cards are Major Arcana: fate and larger forces are at work, not just circumstance.`);
  const rev = drawn.filter(d => d.reversed).length;
  if (total >= 3 && rev / total >= 0.5) notes.push(`${rev} reversed cards: expect delays, resistance and things turned inward.`);
  const court = drawn.filter(d => d.card.rank && RANK_PERSON[d.card.rank]);
  if (court.length >= 2) notes.push(`${court.length} court cards: several people will matter here (${court.map(d => d.card.name).join(", ")}).`);
  const h = drawn.flatMap(d => hintsFrom(d.card).factions);
  if (h.length && ["character", "npc", "plot"].includes(readingKey)) notes.push(`Factions named by the cards: ${list([...new Set(h)])}.`);
  const sp = [...new Set(drawn.flatMap(d => hintsFrom(d.card).spheres))];
  if (sp.length && ["character", "rites", "spirits"].includes(readingKey)) notes.push(`Spheres named by the cards: ${list(sp)}.`);
  return notes;
}

/* ------------------------------------------------------------------ */
/*  The window                                                         */
export class TarotReader extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ["mta20", "mta-tarot"],
    window: { title: "Mage Tarot", icon: "fa-solid fa-star-and-crescent", resizable: true },
    position: { width: 1080, height: 820 },
    actions: {
      shuffle: TarotReader.#onShuffle, deal: TarotReader.#onDeal, flip: TarotReader.#onFlip, revealAll: TarotReader.#onRevealAll,
      select: TarotReader.#onSelect, chat: TarotReader.#onChat, ai: TarotReader.#onAi, cancel: TarotReader.#onCancel, table: TarotReader.#onTable,
      create: TarotReader.#onCreate, openCreated: TarotReader.#onOpenCreated,
      settings: () => new AiSettingsApp().render(true)
    }
  };
  static PARTS = { body: { template: "systems/mta20/templates/apps/tarot.hbs" } };

  deck = null; order = []; dealt = []; querent = null;
  opts = { reading: "character", lay: "linear3", querent: "random", subset: "full", reversals: true, create: "actor", actorType: "mage", portrait: true };
  created = null;
  selected = null; ai = null; busy = false; error = ""; shuffles = 0;
  progress = new AiProgress(this);

  async _prepareContext() {
    this.deck ??= await loadDeck();
    if (this.deck && !this.order.length && !this.dealt.length) this.#freshDeck();
    const lay = LAYS[this.opts.lay];
    const W = 92, H = 152;   // card cell size in px (the card itself is a bit smaller)
    const reading = READINGS[this.opts.reading];
    const slots = this.dealt.map((d, i) => ({
      i, ...d, label: lay.positions[i].label, left: Math.round(lay.positions[i].x * W), top: Math.round(lay.positions[i].y * H),
      rot: lay.positions[i].rot ?? 0, z: (lay.positions[i].rot ? 5 : 2), src: d.card.src, selected: this.selected === i
    }));
    const q = this.querent && lay.querent && lay.querentPos ? { ...this.querent, left: Math.round(lay.querentPos.x * W), top: Math.round(lay.querentPos.y * H) } : null;
    const court = this.deck ? this.deck.cards.filter(c => c.rank && RANK_PERSON[c.rank]) : [];
    return {
      hasDeck: !!this.deck, deckDir: DECK_DIR, backSrc: this.deck?.backSrc,
      lays: Object.fromEntries(Object.entries(LAYS).map(([k, v]) => [k, v.label])),
      readings: Object.fromEntries(Object.entries(READINGS).map(([k, v]) => [k, v.label])),
      subsets: { full: "Full deck (78 cards)", major: "Major Arcana only", Questing: "Questing only (Traditions)", Primordialism: "Primordialism only (Nephandi)", Dynamism: "Dynamism only (Marauders)", Pattern: "Pattern only (Technocracy)" },
      querents: Object.fromEntries([["random", "A random court card"], ["none", "No querent card"], ...court.map(c => [c.id, c.name])]),
      opts: this.opts, lay, reading, slots, querent: q, remaining: this.order.length, stackDepth: Math.min(6, Math.ceil(this.order.length / 12)),
      tableW: Math.round(lay.size[0] * W), tableH: Math.round(lay.size[1] * H), dealtAny: this.dealt.length > 0,
      allRevealed: this.dealt.length > 0 && this.dealt.every(d => d.revealed), readingHtml: this.#readingHtml(),
      aiReady: aiReady(), busy: this.busy, step: this.progress.step, error: this.error, shuffles: this.shuffles,
      createKinds: { actor: "Character (Actor)", journal: "Journal entry (story)", rote: "Rote (Item)", wonder: "Wonder (Item)" },
      actorTypes: await withoutSorcerer({ auto: "Let the cards decide", mage: "Mage", technocrat: "Technocrat", sleeper: "Sleeper", sorcerer: "Sorcerer or psychic", spirit: "Spirit", creature: "Creature or monster" }),
      isActor: this.opts.create === "actor", canPaint: portraitsReady(), created: this.created
    };
  }

  _onRender() {
    hideZoom();
    this.#fitTable();
    this.element.querySelectorAll("[data-opt]").forEach(el => el.addEventListener("change", () => {
      const k = el.dataset.opt;
      this.opts[k] = el.type === "checkbox" ? el.checked : el.value;
      if (k === "reading") {
        // The booklet's recommended spread and the usual thing to build from it; both can be changed after.
        this.opts.lay = READINGS[el.value].lay;
        this.opts.create = READINGS[el.value].create;
        this.opts.actorType = READINGS[el.value].actorType;
      }
      if (["reading", "lay", "subset", "querent"].includes(k)) this.#gather();
      this.render();
    }));
  }

  /** Shrink the spread to fit the table area when the window is small. */
  #fitTable() {
    const t = this.element.querySelector(".mta-tarot-table"), f = this.element.querySelector(".mta-tarot-felt");
    if (!t || !f) return;
    f.style.zoom = 1;
    const k = Math.min(1, (t.clientWidth - 24) / f.offsetWidth, (t.clientHeight - 24) / f.offsetHeight);
    f.style.zoom = k > 0.3 ? k : 0.3;
  }

  _onPosition(position) { super._onPosition?.(position); this.#fitTable(); }
  _onClose(options) { hideZoom(); super._onClose?.(options); }

  /** Cards for the current subset, minus the querent card if one is chosen. */
  #pool() {
    const s = this.opts.subset;
    return this.deck.cards.filter(c => s === "full" || (s === "major" ? c.suit === "Major" : c.suit === s));
  }
  #freshDeck() { this.order = shuffleArray(this.#pool()); this.dealt = []; this.querent = null; this.ai = null; this.selected = null; this.created = null; }
  /** Put the dealt cards back without shuffling (used when the options change). */
  #gather() { this.#freshDeck(); }

  static async #onShuffle() {
    if (!this.deck) return;
    this.#freshDeck();
    this.shuffles++;
    const stack = this.element.querySelector(".mta-tarot-deck");
    if (stack) { stack.classList.remove("shuffling"); void stack.offsetWidth; stack.classList.add("shuffling"); }
    setTimeout(() => this.render(), 900);
  }

  static async #onDeal() {
    if (!this.deck) return;
    if (this.dealt.length) this.#freshDeck();
    const lay = LAYS[this.opts.lay];
    let pool = this.order;
    // The querent (significator) is chosen before dealing and taken out of the deck.
    this.querent = null;
    if (lay.querent && this.opts.querent !== "none") {
      const court = this.deck.cards.filter(c => c.rank && RANK_PERSON[c.rank]);
      const card = this.opts.querent === "random" ? court[Math.floor(Math.random() * court.length)] : this.deck.cards.find(c => c.id === this.opts.querent);
      if (card) { this.querent = { card, src: card.src }; pool = pool.filter(c => c.id !== card.id); }
    }
    if (pool.length < lay.positions.length) { ui.notifications.warn(`Only ${pool.length} cards left in this deck; choose a smaller spread or the full deck.`); return; }
    this.dealt = lay.positions.map((p, i) => ({ card: pool[i], reversed: this.opts.reversals && coin(1 / 3), revealed: false }));
    this.order = pool.slice(lay.positions.length);
    this.ai = null; this.selected = null;
    await this.render();
    this.element.querySelectorAll(".mta-tarot-slot").forEach((el, i) => { el.style.animationDelay = `${i * 90}ms`; el.classList.add("dealt"); });
  }

  static #onFlip(event, target) {
    const i = Number(target.closest("[data-index]").dataset.index);
    const d = this.dealt[i];
    if (!d) return;
    if (d.revealed) { this.selected = i; return this.render(); }
    d.revealed = true;
    this.selected = i;
    target.closest(".mta-tarot-slot")?.classList.add("flipped");
    setTimeout(() => this.render(), 650);
  }

  static #onRevealAll() {
    this.dealt.forEach(d => { d.revealed = true; });
    this.element.querySelectorAll(".mta-tarot-slot").forEach(el => el.classList.add("flipped"));
    setTimeout(() => this.render(), 650);
  }

  static #onSelect(event, target) { this.selected = Number(target.dataset.index); this.render(); }

  /** The reading for the cards turned up so far. */
  #lines() {
    const lay = LAYS[this.opts.lay];
    const r = READINGS[this.opts.reading];
    return this.dealt.map((d, i) => {
      const pos = lay.positions[i];
      const useRole = ROLE_TEXT[pos.role] && this.opts.reading !== "rites";
      const aspect = useRole ? pos.label : lay.positions.length === 1 ? r.aspects[0] : `${pos.label} · ${r.aspects[i % r.aspects.length]}`;
      return { i, d, pos, ...(d.revealed ? cardText(d.card, d.reversed, aspect, this.opts.reading, pos) : { aspect: pos.label }) };
    });
  }

  #readingHtml() {
    if (!this.dealt.length) return "";
    const r = READINGS[this.opts.reading];
    const lines = this.#lines();
    const q = this.querent ? `<p class="mta-tarot-q"><b>Querent:</b> ${esc(this.querent.card.name)} represents the subject of the reading.</p>` : "";
    const items = lines.map(l => l.d.revealed
      ? `<li class="${this.selected === l.i ? "sel" : ""}" data-action="select" data-index="${l.i}"><div class="hd"><b>${esc(l.aspect)}</b> <span class="card">${esc(l.d.card.name)}${l.d.reversed ? " (reversed)" : ""}</span></div>
         <div>${esc(l.base)} ${esc(l.idea)}</div>${l.extra ? `<div class="ex">${esc(l.extra)}</div>` : ""}</li>`
      : `<li class="hidden" data-index="${l.i}"><b>${esc(l.aspect)}</b> <span class="mta-hint">face down: click the card to turn it</span></li>`).join("");
    const revealed = this.dealt.filter(d => d.revealed);
    const notes = revealed.length === this.dealt.length ? synthesis(this.dealt, this.opts.reading) : [];
    const ai = this.ai ? `<div class="mta-tarot-ai"><h4>${esc(this.ai.title)}</h4>${this.ai.reading.split(/\n{2,}/).map(p => `<p>${esc(p)}</p>`).join("")}
      ${this.ai.hooks?.length ? `<p><b>Hooks</b></p><ul>${this.ai.hooks.map(h => `<li>${esc(h)}</li>`).join("")}</ul>` : ""}
      ${this.ai.usage ? `<p class="mta-hint">${esc(this.ai.usage)}</p>` : ""}</div>` : "";
    return `<p class="mta-hint">${esc(r.intro)}</p>${q}<ol class="mta-tarot-lines">${items}</ol>${notes.length ? `<div class="mta-tarot-notes"><b>Overall</b><ul>${notes.map(n => `<li>${esc(n)}</li>`).join("")}</ul></div>` : ""}${ai}`;
  }

  static async #onChat() {
    if (!this.dealt.length) return;
    const lay = LAYS[this.opts.lay];
    const r = READINGS[this.opts.reading];
    const cards = this.dealt.map((d, i) => `<div class="mta-tarot-chip ${d.reversed ? "rev" : ""}" ${d.revealed ? zoomAttrs(d.card.src, `${lay.positions[i].label}: ${d.card.name}${d.reversed ? " (reversed)" : ""}`, d.reversed) : ""}><img src="${d.revealed ? d.card.src : this.deck.backSrc}" alt=""/><span>${esc(lay.positions[i].label)}</span></div>`).join("");
    const content = `<div class="mta20 mta-chat mta-tarot-chat"><h3>${esc(r.label)}: ${esc(lay.label)}</h3>
      ${this.querent ? `<p><b>Querent:</b> ${esc(this.querent.card.name)}</p>` : ""}<div class="mta-tarot-chips">${cards}</div>${this.#readingHtml()}</div>`;
    await ChatMessage.create({ content, speaker: ChatMessage.getSpeaker({ alias: "Mage Tarot" }) });
  }

/** The reading as plain text for an AI prompt: spread, querent, each card with its position and the overall notes. */
  readingText() {
    const lay = LAYS[this.opts.lay];
    const r = READINGS[this.opts.reading];
    const lines = this.#lines();
    const out = [`Mage Tarot reading. Reading type: ${r.label}. Spread: ${lay.label}.`];
    if (this.querent) out.push(`Querent card: ${this.querent.card.name}.`);
    for (const l of lines) {
      const c = l.d.card, s = SUITS[c.suit];
      out.push(`- ${l.aspect}: ${c.name}${l.d.reversed ? " (reversed)" : ""}. Meaning ${c.meaning}; keywords ${(l.d.reversed ? c.reversed : c.upright).join(", ")}; suit ${s.label}${s.faction ? ` (${s.faction}, ${s.element}, ${s.essence} Essence)` : ""}${c.association ? `; association ${c.association}` : ""}. ${l.idea ?? ""}`);
    }
    const notes = synthesis(this.dealt, this.opts.reading);
    if (notes.length) out.push(`Overall: ${notes.join(" ")}`);
    if (this.ai) out.push(`Narrative reading already written:\n${this.ai.reading}\nHooks: ${(this.ai.hooks ?? []).join(" | ")}`);
    return out.join("\n");
  }

  static #onCancel() { this.progress.cancel(); }

  /** Build an Actor, JournalEntry or Item from the reading with the AI. */
  static async #onCreate() {
    if (!this.dealt.length) return;
    if (!aiReady()) { this.error = "Set up the AI Assistant first (Game Settings → System Settings → Configure AI Assistant)."; return this.render(); }
    this.dealt.forEach(d => { d.revealed = true; });
    const what = this.opts.create;
    const r = READINGS[this.opts.reading];
    const reading = this.readingText();
    this.busy = true; this.error = ""; this.created = null;
    const P = this.progress;
    P.start("Preparing…");
    await this.render();
    try {
      let doc = null, usage = "";
      if (what === "actor") {
        let type = this.opts.actorType === "auto" ? actorTypeFromCards(this.dealt, this.opts.reading) : this.opts.actorType;
        // The cards can call for a sorcerer; without M20 Sorcerer in the library, a mage instead.
        if (type === "sorcerer" && !(await hasSorcerer())) type = "mage";
        const description = `Build this character from the Mage Tarot reading below (${r.label}). Let the cards shape their concept, look, temperament, faction, Essence, Backgrounds, Merits, Flaws, magick and destiny, and mention in the biography which cards inspired what.\n\n${reading}`;
        const { spec, fixes, res } = await aiCharacter({ type, description, signal: P.signal, onStep: t => P.set(t) });
        const cards = this.dealt.map((d, i) => `${LAYS[this.opts.lay].positions[i].label}: ${d.card.name}${d.reversed ? " (reversed)" : ""}`);
        spec.notes = `${spec.notes ?? ""}<p><b>Mage Tarot (${esc(r.label)}):</b> ${esc(cards.join("; "))}.</p>${fixes.length ? `<p class="mta-hint">${esc(fixes.join(" "))}</p>` : ""}`;
        const actor = await createActorFromSpec(spec, { render: false });
        if (actor) await actor.update({ folder: (await tarotFolder("Actor")).id });
        doc = actor; usage = usageText(res);
        if (actor && this.opts.portrait && portraitsReady()) {
          P.set("Painting a portrait…");
          try { const { src } = await paintPortrait(spec, { signal: P.signal }); if (!await applyPortrait(actor, src)) ui.notifications.info("Portrait sent to the Storyteller to save."); }
          catch (err) { if (err?.kind === "cancelled") throw err; console.error("mta20 | tarot portrait", err); ui.notifications.warn(`${actor.name} was created, but the portrait failed: ${err.message}`); }
        }
      } else {
        const schema = { journal: JOURNAL_SCHEMA, rote: ROTE_SCHEMA, wonder: WONDER_SCHEMA }[what];
        P.set("Searching your PDF library…");
        const context = await this.#libraryFor(what === "journal" ? "story" : what);
        P.set(`Waiting for ${aiConfig().model}…`);
        const res = await generateStructured({ system: [SHARED_RULES, BUILD_TASK[what]], context, prompt: reading, schema, name: `tarot_${what}`, maxTokens: what === "journal" ? 6000 : 3000, signal: P.signal });
        const d = res.data; usage = usageText(res);
        const p = t => String(t ?? "").split(/\n{2,}/).filter(Boolean).map(x => `<p>${esc(x.trim())}</p>`).join("");
        const spread = this.#spreadHtml();
        if (what === "journal") {
          const story = `<p><em>${esc(d.summary)}</em></p>${(d.sections ?? []).map(x => `<h2>${esc(x.heading)}</h2>${p(x.text)}`).join("")}` +
            (d.npcs?.length ? `<h2>Who's involved</h2><ul>${d.npcs.map(n => `<li><b>${esc(n.name)}</b>: ${esc(n.role)}</li>`).join("")}</ul>` : "") +
            (d.hooks?.length ? `<h2>Hooks</h2><ul>${d.hooks.map(h => `<li>${esc(h)}</li>`).join("")}</ul>` : "");
          doc = await JournalEntry.implementation.create({ name: d.title || r.label, folder: (await tarotFolder("JournalEntry")).id,
            flags: { mta20: { aiJournal: { kind: "story", description: r.label, title: d.title ?? "", summary: d.summary ?? "", mapPlace: "", sceneUuid: null,
              npcs: (d.npcs ?? []).filter(n => n.name).map(n => ({ name: n.name, role: n.role ?? "", type: "sleeper", brief: n.role ?? "", where: "", uuid: null })) } } },
            pages: [
            { name: "Story", type: "text", text: { content: story } },
            { name: "The reading", type: "text", text: { content: spread } }] });
        } else if (what === "rote") {
          doc = await Item.implementation.create({ name: d.name, type: "rote", img: "systems/mta20/assets/icons/tarot.svg", folder: (await tarotFolder("Item")).id, system: {
            spheres: Object.fromEntries(MTA.spheres.map(k => [k, Math.max(0, Math.min(5, d.spheres?.[k] | 0))])), style: d.style,
            description: `${p(d.description)}${d.cover ? `<p><b>Cover:</b> ${esc(d.cover)}</p>` : ""}${spread}`, successes: d.successes, instruments: d.instruments, practice: d.practice,
            source: `Mage Tarot (${r.label})` } });
        } else {
          const rating = Math.max(1, Math.min(5, d.rating | 0));
          doc = await Item.implementation.create({ name: d.name, type: "wonder", img: "systems/mta20/assets/icons/tarot.svg", folder: (await tarotFolder("Item")).id, system: {
            kind: d.kind, rating, arete: Math.max(0, Math.min(10, d.arete | 0)), technocratic: !!d.technocratic,
            spheres: Object.fromEntries(MTA.spheres.map(k => [k, Math.max(0, Math.min(rating, d.spheres?.[k] | 0))])),
            quintessence: { value: Math.max(0, d.quintessence | 0), max: Math.max(0, d.quintessence | 0) }, backgroundCost: rating,
            description: `${p(d.description)}${spread}`, source: `Mage Tarot (${r.label})` } });
        }
      }
      if (doc) {
        this.created = { uuid: doc.uuid, name: doc.name, kind: { actor: "Actor", journal: "Journal entry", rote: "Rote", wonder: "Wonder" }[what], usage };
        doc.sheet?.render(true);
        ui.notifications.info(`${doc.name} created in the Mage Tarot folder.`);
      }
    } catch (err) {
      console.error("mta20 | tarot create", err);
      this.error = err instanceof AiError ? err.message : `Creating it failed: ${err.message}`;
    }
    P.stop(); this.busy = false;
    this.render();
  }

  static async #onOpenCreated() { (await fromUuid(this.created?.uuid))?.sheet?.render(true); }

  /** Library passages for the dealt cards (the Tarot booklet, the suits' factions), for the AI requests. */
  async #libraryFor(extra) {
    const cards = this.dealt.map(d => d.card.name);
    if (this.querent) cards.push(this.querent.card.name);
    const factions = [...new Set(this.dealt.map(d => SUITS[d.card.suit]?.faction).filter(Boolean))];
    return libraryContext(`${cards.join(" ")} ${factions.join(" ")} ${READINGS[this.opts.reading].label} ${extra}`).catch(() => "");
  }

  /** The spread as HTML (card images and the per-position reading), kept on created documents. */
  #spreadHtml() {
    const lay = LAYS[this.opts.lay];
    const cards = this.dealt.map((d, i) => `<div class="mta-tarot-chip ${d.reversed ? "rev" : ""}" ${zoomAttrs(d.card.src, `${lay.positions[i].label}: ${d.card.name}${d.reversed ? " (reversed)" : ""}`, d.reversed)}><img src="${d.card.src}" alt=""/><span>${esc(lay.positions[i].label)}</span></div>`).join("");
    return `<div class="mta20 mta-tarot-chat"><h3>${esc(READINGS[this.opts.reading].label)}: ${esc(lay.label)}</h3>${this.querent ? `<p><b>Querent:</b> ${esc(this.querent.card.name)}</p>` : ""}<div class="mta-tarot-chips">${cards}</div>${this.#readingHtml()}</div>`;
  }


  /**
   * Reveal to the table: the spread face down over everyone's screen, turned card by card with a sound, then the
   * interpretation (the AI's, written first if needed, else the card meanings), read aloud when Voice is set up.
   */
  static async #onTable() {
    if (!this.dealt.length) return;
    this.dealt.forEach(d => { d.revealed = true; });
    const lay = LAYS[this.opts.lay];
    const r = READINGS[this.opts.reading];
    const lines = this.#lines();
    let reading = { title: r.label, text: lines.map(l => `${l.aspect}: ${l.d.card.name}${l.d.reversed ? " (reversed)" : ""}. ${l.base ?? ""}`).join("\n\n") };
    let audio = null;
    this.busy = true; this.progress.start("Preparing the reveal…"); await this.render();
    // For the players: a short oracle's interpretation (no game terms or page references), not the Storyteller's notes.
    if (aiReady()) {
      try {
        const res = await generateStructured({ system: [TABLE_READING], prompt: this.readingText(), schema: TABLE_SCHEMA, name: "tarot_table", maxTokens: 900, light: true });
        if (res.data?.words) reading = { title: res.data.title || r.label, text: res.data.words };
      } catch (err) { console.warn("mta20 | tarot table reading", err); }
    }
    if (voiceReady() && canUpload()) {
      this.progress.set("Preparing the reading aloud…");
      try {
        const { blob, ext } = await speak(reading.text);
        audio = await storeImage(blob, "mta20-audio", `tarot-${Date.now().toString(36)}.${ext}`);
      } catch (err) { console.warn("mta20 | tarot voice", err); ui.notifications.warn(`The reading won't be read aloud: ${err.message}`); }
    }
    this.progress.stop(); this.busy = false; this.render();
    revealToTable({ title: `${r.label}: ${lay.label}`, back: this.deck.backSrc, size: lay.size, reading, audio,
      cards: this.dealt.map((d, i) => ({ src: d.card.src, name: d.card.name, reversed: d.reversed, label: lay.positions[i].label, x: lay.positions[i].x, y: lay.positions[i].y })) });
  }

  /** Optional: a narrative reading from the AI, using the cards, positions and keywords (no rulebook text). */
  static async #onAi() {
    if (!this.dealt.length) return;
    if (!aiReady()) { this.error = "Set up the AI Assistant first (Game Settings → System Settings → Configure AI Assistant)."; return this.render(); }
    this.dealt.forEach(d => { d.revealed = true; });
    const lay = LAYS[this.opts.lay];
    const r = READINGS[this.opts.reading];
    const lines = this.#lines();
    const prompt = `Reading type: ${r.label}. ${r.intro}\nSpread: ${lay.label}. ${lay.hint}\n` +
      (this.querent ? `Querent card: ${this.querent.card.name}.\n` : "") +
      lines.map(l => `- ${l.aspect}: ${l.d.card.name}${l.d.reversed ? " (reversed)" : ""}; meaning ${l.d.card.meaning}; keywords ${(l.d.reversed ? l.d.card.reversed : l.d.card.upright).join(", ")}; suit ${SUITS[l.d.card.suit].label}${SUITS[l.d.card.suit].faction ? ` (${SUITS[l.d.card.suit].faction}, ${SUITS[l.d.card.suit].element})` : ""}${l.d.card.association ? `; association ${l.d.card.association}` : ""}`).join("\n");
    this.busy = true; this.error = "";
    const P = this.progress;
    P.start(`Asking ${aiConfig().model}…`);
    await this.render();
    try {
      const context = await this.#libraryFor("");
      const res = await generateStructured({ system: [TAROT_INSTRUCTIONS], context, prompt, schema: TAROT_SCHEMA, name: "tarot_reading", maxTokens: 3000, signal: P.signal });
      this.ai = { ...res.data, usage: usageText(res) };
    } catch (err) {
      console.error("mta20 | tarot", err);
      this.error = err instanceof AiError ? err.message : `The reading failed: ${err.message}`;
    }
    P.stop(); this.busy = false;
    this.render();
  }
}

/* ------------------------------------------------------------------ */
/*  Building documents from a reading                                  */
/* ------------------------------------------------------------------ */

/** "Let the cards decide": Pattern-heavy spreads give a Technocrat, a spirit reading a spirit, otherwise a mage. */
function actorTypeFromCards(drawn, readingKey) {
  if (readingKey === "spirits") return "spirit";
  const counts = {};
  for (const d of drawn) counts[d.card.suit] = (counts[d.card.suit] ?? 0) + 1;
  const top = Object.entries(counts).filter(([s]) => s !== "Major").sort((a, b) => b[1] - a[1])[0]?.[0];
  if (top === "Pattern") return "technocrat";
  const courts = drawn.filter(d => d.card.rank).length;
  // A hedge-magic or psychic omen with no court cards: the Magician, the Hermit, the High Priestess or the Moon.
  if (!courts && drawn.some(d => d.card.suit === "Major" && /magician|hermit|priestess|moon/i.test(d.card.name ?? ""))) return "sorcerer";
  return courts || readingKey === "character" ? "mage" : "sleeper";
}

/** Find or make a "Mage Tarot" folder for a document type. */
async function tarotFolder(type) {
  return game.folders.find(f => f.type === type && f.name === "Mage Tarot") ?? Folder.implementation.create({ name: "Mage Tarot", type, color: "#3a1d5e" });
}

const sphereObj = { type: "object", additionalProperties: false, required: MTA.spheres, properties: Object.fromEntries(MTA.spheres.map(k => [k, { type: "integer" }])) };
const JOURNAL_SCHEMA = {
  type: "object", additionalProperties: false, required: ["title", "summary", "sections", "npcs", "hooks"],
  properties: {
    title: { type: "string" }, summary: { type: "string" },
    sections: { type: "array", items: { type: "object", additionalProperties: false, required: ["heading", "text"], properties: { heading: { type: "string" }, text: { type: "string" } } } },
    npcs: { type: "array", items: { type: "object", additionalProperties: false, required: ["name", "role"], properties: { name: { type: "string" }, role: { type: "string" } } } },
    hooks: { type: "array", items: { type: "string" } }
  }
};
const ROTE_SCHEMA = {
  type: "object", additionalProperties: false, required: ["name", "spheres", "style", "description", "successes", "instruments", "practice", "cover"],
  properties: { name: { type: "string" }, spheres: sphereObj, style: { type: "string", enum: ["coincidental", "vulgar"] }, description: { type: "string" },
    successes: { type: "string" }, instruments: { type: "string" }, practice: { type: "string" }, cover: { type: "string" } }
};
const WONDER_SCHEMA = {
  type: "object", additionalProperties: false, required: ["name", "kind", "rating", "arete", "spheres", "quintessence", "description", "technocratic"],
  properties: { name: { type: "string" }, kind: { type: "string", enum: Object.keys(MTA.wonderKinds) }, rating: { type: "integer" }, arete: { type: "integer" },
    spheres: sphereObj, quintessence: { type: "integer" }, description: { type: "string" }, technocratic: { type: "boolean" } }
};
const BUILD_TASK = {
  journal: `# Task: a story document from a Tarot reading
Turn the reading into a playable Storyteller document for the stated reading type: a short title, a one-paragraph summary, three to six sections with headings (for a plot: the situation, scenes and how it might end; for an unexpected development: what happens, who and where; for unpredictable elements: how the Paradox or Quiet shows itself, the spirit or Realm and the way out; for a rite of passage: the Seeking's stages, its trials and what is won and lost), the NPCs involved with one-line roles, and three to five hooks. Tie each part to the cards that suggested it. Original prose; World of Darkness tone.`,
  rote: `# Task: a rote from a Tarot reading
Design one M20 rote suggested by the reading. For a coincidental-effects reading, the rote must use the scene the cards describe as its cover, so it can be cast coincidentally. Use the fewest Spheres at the lowest ranks that achieve the effect (each 0-5). Give its name, what it does and how it looks (description), what one, two, three or more successes achieve, the instruments and practice, and the cover that keeps it coincidental (or why it is vulgar). Original prose.`,
  wonder: `# Task: a Wonder from a Tarot reading
Design one M20 Wonder (Talisman, Artifact, Charm, Fetish, Periapt, Matrix, Grimoire or Technocratic Device) suggested by the cards. Rating 1-5 in dots of the Wonder Background; Arete roughly equal to the rating for items that cast Effects (0 for Artifacts); Spheres no higher than the rating; Quintessence capacity for Periapts and Talismans. Describe its look, history, Effects and drawbacks. Original prose.`
};

const TAROT_INSTRUCTIONS = `You are a Storyteller's assistant for Mage: The Ascension (20th Anniversary Edition) using the Mage Tarot.
Interpret the spread for the stated reading type. Weave the cards together rather than listing them: each card's position, meaning, keywords, suit (Questing = the Traditions and fire, Primordialism = the Nephandi and water, Dynamism = the Marauders and air, Pattern = the Technocracy and earth) and association all count, and court cards often suggest people.
Give concrete, playable ideas in the World of Darkness: names, places, motives, Spheres, Backgrounds, Merits and Flaws where they fit. Reversed cards are blocked, twisted or turned inward.
Write original prose: a title, a reading of three to five short paragraphs, and three to five hooks the Storyteller can use at the table.`;
/** The reveal's words for the players: short, spoken, no rules. */
const TABLE_READING = `You are the reader at a Mage: The Ascension table, turning over a Mage Tarot spread in front of the players.
Speak an interpretation of the spread to them: 60 to 110 words, second person or impersonal, present tense, evocative and a little ominous, naming each card once in its position. Draw on the cards' meanings and keywords, and on any narrative reading given.
Never use game terms (dots, Spheres by rating, Flaws, Arete, dice), page numbers, book titles or citations, and never reveal Storyteller notes. End on a question or an omen.
Return JSON: { "title": "a short evocative title", "words": "..." }`;
const TABLE_SCHEMA = { type: "object", additionalProperties: false, required: ["title", "words"], properties: { title: { type: "string" }, words: { type: "string" } } };

const TAROT_SCHEMA = {
  type: "object", additionalProperties: false, required: ["title", "reading", "hooks"],
  properties: { title: { type: "string" }, reading: { type: "string" }, hooks: { type: "array", items: { type: "string" } } }
};
