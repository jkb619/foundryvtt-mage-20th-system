/**
 * Mage Tarot: shuffle, lay out a spread and read it for one of the Storyteller uses described in the
 * Mage Tarot booklet (character creation, NPCs, plots, unexpected developments, spirits, unpredictable
 * elements, coincidental effects, rites of passage). The deck (card art and meanings) ships with the
 * Mage compendium module; this file holds only the table logic and original reading text.
 */
import { generateStructured, aiReady, usageText, aiConfig, AiError } from "../ai/providers.mjs";
import { voiceOffer } from "../ai/voice-choice.mjs";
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
import { t, tEn } from "../i18n.mjs";

/* ------------------------------------------------------------------ */
/*  Suits                                                              */
/* ------------------------------------------------------------------ */

/**
 * The tables below hold lang keys (MTA20.Tarot.*). Read them with t (the interface's language) for what people see,
 * or with tEn (English) for the AI's prompts and library searches, which stay English.
 */
const tx = (tr, key, data) => (key ? tr(key, data) : "");

/** The booklet pairs each suit with an Essence, a faction and an element. Flavour lines are original. */
export const SUITS = {
  Major: { label: "MTA20.Tarot.Suit.Major.Label", faction: "", element: "", essence: "",
    flavor: { general: "MTA20.Tarot.Suit.Major.General", person: "MTA20.Tarot.Suit.Major.Person", place: "MTA20.Tarot.Suit.Major.Place" } },
  Questing: { label: "MTA20.Tarot.Suit.Questing.Label", essence: "MTA20.Tarot.Suit.Questing.Essence", faction: "MTA20.Tarot.Suit.Questing.Faction", element: "MTA20.Tarot.Suit.Questing.Element", tarot: "Wands",
    flavor: { general: "MTA20.Tarot.Suit.Questing.General", person: "MTA20.Tarot.Suit.Questing.Person", place: "MTA20.Tarot.Suit.Questing.Place" } },
  Primordialism: { label: "MTA20.Tarot.Suit.Primordialism.Label", essence: "MTA20.Tarot.Suit.Primordialism.Essence", faction: "MTA20.Tarot.Suit.Primordialism.Faction", element: "MTA20.Tarot.Suit.Primordialism.Element", tarot: "Cups",
    flavor: { general: "MTA20.Tarot.Suit.Primordialism.General", person: "MTA20.Tarot.Suit.Primordialism.Person", place: "MTA20.Tarot.Suit.Primordialism.Place" } },
  Dynamism: { label: "MTA20.Tarot.Suit.Dynamism.Label", essence: "MTA20.Tarot.Suit.Dynamism.Essence", faction: "MTA20.Tarot.Suit.Dynamism.Faction", element: "MTA20.Tarot.Suit.Dynamism.Element", tarot: "Swords",
    flavor: { general: "MTA20.Tarot.Suit.Dynamism.General", person: "MTA20.Tarot.Suit.Dynamism.Person", place: "MTA20.Tarot.Suit.Dynamism.Place" } },
  Pattern: { label: "MTA20.Tarot.Suit.Pattern.Label", essence: "MTA20.Tarot.Suit.Pattern.Essence", faction: "MTA20.Tarot.Suit.Pattern.Faction", element: "MTA20.Tarot.Suit.Pattern.Element", tarot: "Pentacles",
    flavor: { general: "MTA20.Tarot.Suit.Pattern.General", person: "MTA20.Tarot.Suit.Pattern.Person", place: "MTA20.Tarot.Suit.Pattern.Place" } }
};
export const RANK_PERSON = {
  Page: "MTA20.Tarot.Rank.Page", Knight: "MTA20.Tarot.Rank.Knight",
  Queen: "MTA20.Tarot.Rank.Queen", King: "MTA20.Tarot.Rank.King"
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
  single: { label: "MTA20.Tarot.Lay.Single.Label", querent: false, size: [1.4, 1.2], hint: "MTA20.Tarot.Lay.Single.Hint",
    positions: [{ label: "MTA20.Tarot.Lay.Single.Card", role: "focus", x: 0.2, y: 0.1 }] },
  linear3: { label: "MTA20.Tarot.Lay.Linear3.Label", querent: false, size: [3.8, 1.2],
    hint: "MTA20.Tarot.Lay.Linear3.Hint",
    positions: [
      { label: "MTA20.Tarot.Lay.Linear3.Body", role: "body", x: 0.2, y: 0.1 },
      { label: "MTA20.Tarot.Lay.Linear3.Mind", role: "mind", x: 1.4, y: 0.1 },
      { label: "MTA20.Tarot.Lay.Linear3.Spirit", role: "spirit", x: 2.6, y: 0.1 }] },
  linear4: { label: "MTA20.Tarot.Lay.Linear4.Label", querent: false, size: [5.0, 1.2],
    hint: "MTA20.Tarot.Lay.Linear4.Hint",
    positions: [
      { label: "MTA20.Tarot.Lay.Linear4.Start", role: "start", x: 3.8, y: 0.1 },
      { label: "MTA20.Tarot.Lay.Linear4.Development", role: "develop", x: 2.6, y: 0.1 },
      { label: "MTA20.Tarot.Lay.Linear4.Complication", role: "complicate", x: 1.4, y: 0.1 },
      { label: "MTA20.Tarot.Lay.Linear4.Outcome", role: "outcome", x: 0.2, y: 0.1 }] },
  celtic: { label: "MTA20.Tarot.Lay.Celtic.Label", querent: true, size: [5.4, 4.5],
    hint: "MTA20.Tarot.Lay.Celtic.Hint",
    querentPos: { x: 1.12, y: 1.68 },
    positions: [
      { label: "MTA20.Tarot.Lay.Celtic.Pos1", role: "present", x: 1.25, y: 1.75 },
      { label: "MTA20.Tarot.Lay.Celtic.Pos2", role: "obstacle", x: 1.25, y: 1.75, rot: 90 },
      { label: "MTA20.Tarot.Lay.Celtic.Pos3", role: "basis", x: 1.25, y: 3.05 },
      { label: "MTA20.Tarot.Lay.Celtic.Pos4", role: "crown", x: 1.25, y: 0.45 },
      { label: "MTA20.Tarot.Lay.Celtic.Pos5", role: "recent", x: 2.45, y: 1.75 },
      { label: "MTA20.Tarot.Lay.Celtic.Pos6", role: "future", x: 0.05, y: 1.75 },
      { label: "MTA20.Tarot.Lay.Celtic.Pos7", role: "fears", x: 4.0, y: 3.35 },
      { label: "MTA20.Tarot.Lay.Celtic.Pos8", role: "influences", x: 4.0, y: 2.25 },
      { label: "MTA20.Tarot.Lay.Celtic.Pos9", role: "hopes", x: 4.0, y: 1.15 },
      { label: "MTA20.Tarot.Lay.Celtic.Pos10", role: "result", x: 4.0, y: 0.05 }] },
  circle7: { label: "MTA20.Tarot.Lay.Circle7.Label", querent: true, size: [5.8, 4.5],
    hint: "MTA20.Tarot.Lay.Circle7.Hint",
    querentPos: { x: 2.45, y: 1.95 },
    positions: ring(7, ["MTA20.Tarot.Day.Sunday", "MTA20.Tarot.Day.Monday", "MTA20.Tarot.Day.Tuesday", "MTA20.Tarot.Day.Wednesday",
      "MTA20.Tarot.Day.Thursday", "MTA20.Tarot.Day.Friday", "MTA20.Tarot.Day.Saturday"]).map(p => ({ ...p, role: "step" })) },
  circle12: { label: "MTA20.Tarot.Lay.Circle12.Label", querent: true, size: [5.8, 4.5],
    hint: "MTA20.Tarot.Lay.Circle12.Hint",
    querentPos: { x: 2.45, y: 1.95 },
    positions: ring(12, ["MTA20.Tarot.Month.January", "MTA20.Tarot.Month.February", "MTA20.Tarot.Month.March", "MTA20.Tarot.Month.April",
      "MTA20.Tarot.Month.May", "MTA20.Tarot.Month.June", "MTA20.Tarot.Month.July", "MTA20.Tarot.Month.August", "MTA20.Tarot.Month.September",
      "MTA20.Tarot.Month.October", "MTA20.Tarot.Month.November", "MTA20.Tarot.Month.December"]).map(p => ({ ...p, role: "step" })) }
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
  character: { create: "actor", actorType: "mage", label: "MTA20.Tarot.Reading.Character.Label", lay: "linear3",
    intro: "MTA20.Tarot.Reading.Character.Intro",
    lens: "for the character",
    aspects: ["MTA20.Tarot.Reading.Character.Aspect1", "MTA20.Tarot.Reading.Character.Aspect2", "MTA20.Tarot.Reading.Character.Aspect3",
      "MTA20.Tarot.Reading.Character.Aspect4", "MTA20.Tarot.Reading.Character.Aspect5", "MTA20.Tarot.Reading.Character.Aspect6", "MTA20.Tarot.Reading.Character.Aspect7"] },
  npc: { create: "actor", actorType: "auto", label: "MTA20.Tarot.Reading.Npc.Label", lay: "single",
    intro: "MTA20.Tarot.Reading.Npc.Intro",
    lens: "for the NPC",
    aspects: ["MTA20.Tarot.Reading.Npc.Aspect1", "MTA20.Tarot.Reading.Npc.Aspect2", "MTA20.Tarot.Reading.Npc.Aspect3", "MTA20.Tarot.Reading.Npc.Aspect4"] },
  plot: { create: "journal", actorType: "mage", label: "MTA20.Tarot.Reading.Plot.Label", lay: "linear4",
    intro: "MTA20.Tarot.Reading.Plot.Intro",
    lens: "for the story",
    aspects: ["MTA20.Tarot.Reading.Plot.Aspect1", "MTA20.Tarot.Reading.Plot.Aspect2", "MTA20.Tarot.Reading.Plot.Aspect3", "MTA20.Tarot.Reading.Plot.Aspect4",
      "MTA20.Tarot.Reading.Plot.Aspect5", "MTA20.Tarot.Reading.Plot.Aspect6", "MTA20.Tarot.Reading.Plot.Aspect7"] },
  unexpected: { create: "journal", actorType: "mage", label: "MTA20.Tarot.Reading.Unexpected.Label", lay: "single",
    intro: "MTA20.Tarot.Reading.Unexpected.Intro",
    lens: "for this scene",
    aspects: ["MTA20.Tarot.Reading.Unexpected.Aspect1", "MTA20.Tarot.Reading.Unexpected.Aspect2", "MTA20.Tarot.Reading.Unexpected.Aspect3"] },
  spirits: { create: "actor", actorType: "spirit", label: "MTA20.Tarot.Reading.Spirits.Label", lay: "single",
    intro: "MTA20.Tarot.Reading.Spirits.Intro",
    lens: "for the spirit or Realm",
    aspects: ["MTA20.Tarot.Reading.Spirits.Aspect1", "MTA20.Tarot.Reading.Spirits.Aspect2", "MTA20.Tarot.Reading.Spirits.Aspect3",
      "MTA20.Tarot.Reading.Spirits.Aspect4", "MTA20.Tarot.Reading.Spirits.Aspect5"] },
  unpredictable: { create: "journal", actorType: "spirit", label: "MTA20.Tarot.Reading.Unpredictable.Label", lay: "single",
    intro: "MTA20.Tarot.Reading.Unpredictable.Intro",
    lens: "for the Paradox or Quiet",
    aspects: ["MTA20.Tarot.Reading.Unpredictable.Aspect1", "MTA20.Tarot.Reading.Unpredictable.Aspect2", "MTA20.Tarot.Reading.Unpredictable.Aspect3",
      "MTA20.Tarot.Reading.Unpredictable.Aspect4"] },
  coincidental: { create: "rote", actorType: "mage", label: "MTA20.Tarot.Reading.Coincidental.Label", lay: "single",
    intro: "MTA20.Tarot.Reading.Coincidental.Intro",
    lens: "as cover for magick",
    aspects: ["MTA20.Tarot.Reading.Coincidental.Aspect1", "MTA20.Tarot.Reading.Coincidental.Aspect2", "MTA20.Tarot.Reading.Coincidental.Aspect3"] },
  rites: { create: "journal", actorType: "mage", label: "MTA20.Tarot.Reading.Rites.Label", lay: "celtic",
    intro: "MTA20.Tarot.Reading.Rites.Intro",
    lens: "for the Seeking",
    aspects: ["MTA20.Tarot.Reading.Rites.Aspect1", "MTA20.Tarot.Reading.Rites.Aspect2", "MTA20.Tarot.Reading.Rites.Aspect3", "MTA20.Tarot.Reading.Rites.Aspect4",
      "MTA20.Tarot.Reading.Rites.Aspect5", "MTA20.Tarot.Reading.Rites.Aspect6", "MTA20.Tarot.Reading.Rites.Aspect7", "MTA20.Tarot.Reading.Rites.Aspect8",
      "MTA20.Tarot.Reading.Rites.Aspect9", "MTA20.Tarot.Reading.Rites.Aspect10"] }
};

/** Position roles with a meaning of their own, phrased per reading. */
const ROLE_TEXT = {
  body: "MTA20.Tarot.Role.Body", mind: "MTA20.Tarot.Role.Mind", spirit: "MTA20.Tarot.Role.Spirit",
  present: "MTA20.Tarot.Role.Present", obstacle: "MTA20.Tarot.Role.Obstacle", basis: "MTA20.Tarot.Role.Basis", crown: "MTA20.Tarot.Role.Crown",
  recent: "MTA20.Tarot.Role.Recent", future: "MTA20.Tarot.Role.Future", fears: "MTA20.Tarot.Role.Fears",
  influences: "MTA20.Tarot.Role.Influences", hopes: "MTA20.Tarot.Role.Hopes", result: "MTA20.Tarot.Role.Result"
};

// Matched against the cards' English associations (from the deck), so these stay English.
const FACTIONS = ["Akashic Brotherhood", "Akashayana", "Celestial Chorus", "Cult of Ecstasy", "Dreamspeakers", "Euthanatos", "Order of Hermes",
  "Sons of Ether", "Society of Ether", "Verbena", "Virtual Adepts", "Hollow Ones", "Ahl-i-Batin", "Technocracy", "Iteration X", "New World Order",
  "Progenitors", "Syndicate", "Void Engineers", "Nephandi", "Marauders", "Traditions"];
const SPHERES = ["Correspondence", "Entropy", "Forces", "Life", "Matter", "Mind", "Prime", "Spirit", "Time"];
/** A Sphere named by a card, as shown (the system's Sphere label) or for the AI (English). */
const sphereName = (s, tr) => (tr === tEn ? s : (MTA.sphereLabels?.[s.toLowerCase()] ?? s));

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
const list = (a, tr = t) => a.length <= 1 ? (a[0] ?? "") : tr("MTA20.Tarot.ListAnd", { items: a.slice(0, -1).join(", "), last: a.at(-1) });
function keywords(card, reversed, n = 3) { return (reversed ? card.reversed : card.upright).slice(0, n).map(lower); }
function hintsFrom(card) {
  const a = card.association ?? "";
  return { factions: FACTIONS.filter(f => a.includes(f)), spheres: SPHERES.filter(s => a.includes(`Sphere of ${s}`) || a === s) };
}
/** A card's name, with "(reversed)" when it is. */
export const cardName = (name, reversed, tr = t) => (reversed ? tr("MTA20.Tarot.Reversed", { name }) : name);

/**
 * One card's reading line for this reading type and aspect. `tr` is t (shown to people, the default) or tEn (for an
 * AI prompt). The cards' own names, meanings and keywords come from the deck as they are.
 */
export function cardText(card, reversed, aspect, readingKey, pos, tr = t) {
  const suit = SUITS[card.suit];
  const flavor = k => tx(tr, suit.flavor[k]);
  const kw = list(keywords(card, reversed), tr);
  const meaning = reversed ? tr("MTA20.Tarot.Card.MeaningReversed", { meaning: card.meaning }) : card.meaning;
  const person = card.rank && RANK_PERSON[card.rank] ? tr(RANK_PERSON[card.rank]) : "";
  const h = hintsFrom(card);
  const m = lower(card.meaning);
  const essence = tx(tr, suit.essence), faction = tx(tr, suit.faction), element = tx(tr, suit.element).toLowerCase();
  const thing = keywords(card, reversed, 1)[0] ?? m;
  const extra = [ROLE_TEXT[pos.role] ? tr("MTA20.Tarot.Card.RoleNote", { role: tr(ROLE_TEXT[pos.role]) }) : "",
    reversed ? tr("MTA20.Tarot.Card.ReversedNote") : "",
    card.association ? tr("MTA20.Tarot.Card.Association", { association: card.association }) : ""].filter(Boolean).join(" ");
  const base = tr("MTA20.Tarot.Card.Base", { meaning, keywords: kw });
  const s = [];
  switch (readingKey) {
    case "character":
      s.push(person ? tr("MTA20.Tarot.Idea.CharacterPerson", { person, flavor: flavor("general") })
        : card.suit === "Major" ? tr("MTA20.Tarot.Idea.CharacterFated", { meaning: m })
        : essence ? tr("MTA20.Tarot.Idea.CharacterEssence", { flavor: flavor("general"), essence })
        : tr("MTA20.Tarot.Idea.CharacterStreak", { flavor: flavor("general") }));
      if (h.factions.length) s.push(tr("MTA20.Tarot.Idea.CharacterFaction", { factions: list(h.factions, tr) }));
      if (h.spheres.length) s.push(tr("MTA20.Tarot.Idea.CharacterSphere", { spheres: list(h.spheres.map(x => sphereName(x, tr)), tr) }));
      break;
    case "npc":
      s.push(person ? tr("MTA20.Tarot.Idea.NpcPerson", { person, flavor: flavor("person") }) : tr("MTA20.Tarot.Idea.NpcPlain", { flavor: flavor("person"), meaning: m }));
      if (h.factions.length) s.push(tr("MTA20.Tarot.Idea.NpcFaction", { factions: list(h.factions, tr) }));
      break;
    case "plot":
      s.push(faction && element ? tr("MTA20.Tarot.Idea.PlotFactionElement", { meaning: m, flavor: flavor("general"), faction, element })
        : faction ? tr("MTA20.Tarot.Idea.PlotFaction", { meaning: m, flavor: flavor("general"), faction })
        : element ? tr("MTA20.Tarot.Idea.PlotElement", { meaning: m, flavor: flavor("general"), element })
        : tr("MTA20.Tarot.Idea.Plot", { meaning: m, flavor: flavor("general") }));
      if (person) s.push(tr("MTA20.Tarot.Idea.PlotPerson", { person }));
      break;
    case "unexpected":
      s.push(person ? tr("MTA20.Tarot.Idea.UnexpectedPerson", { person: person.charAt(0).toUpperCase() + person.slice(1), thing })
        : tr("MTA20.Tarot.Idea.UnexpectedScene", { meaning: m, place: flavor("place") }));
      break;
    case "spirits":
      s.push(element ? tr("MTA20.Tarot.Idea.SpiritElement", { meaning: m, element, keywords: kw, place: flavor("place") })
        : tr("MTA20.Tarot.Idea.Spirit", { meaning: m, keywords: kw, place: flavor("place") }));
      if (person) s.push(tr("MTA20.Tarot.Idea.SpiritPerson", { person }));
      break;
    case "unpredictable":
      s.push(tr("MTA20.Tarot.Idea.Unpredictable", { meaning: m, keywords: kw }),
        reversed ? tr("MTA20.Tarot.Idea.UnpredictableEscapeReversed") : tr("MTA20.Tarot.Idea.UnpredictableEscape"));
      break;
    case "coincidental":
      s.push(tr("MTA20.Tarot.Idea.Coincidental", { meaning: m, flavor: flavor("general") }));
      break;
    case "omen":
      s.push(person ? tr("MTA20.Tarot.Idea.OmenPerson", { person, thing }) : tr("MTA20.Tarot.Idea.Omen", { meaning: m, flavor: flavor("general") }));
      break;
    case "rites":
      s.push(tr("MTA20.Tarot.Idea.Rites", { meaning: m, keywords: kw }));
      if (person) s.push(tr("MTA20.Tarot.Idea.RitesPerson", { person }));
      break;
  }
  return { aspect, base, idea: s.join(" "), extra };
}

/** Overall notes: suit balance, Major Arcana, reversals and court cards. `tr`: t (shown) or tEn (for the AI). */
export function synthesis(drawn, readingKey, tr = t) {
  const counts = {};
  for (const d of drawn) counts[d.card.suit] = (counts[d.card.suit] ?? 0) + 1;
  const total = drawn.length;
  const notes = [];
  const minor = Object.entries(counts).filter(([s]) => s !== "Major").sort((a, b) => b[1] - a[1]);
  if (minor.length && total > 1 && minor[0][1] >= 2 && (minor.length === 1 || minor[0][1] > minor[1][1])) {
    const s = SUITS[minor[0][0]];
    const data = { suit: tr(s.label), flavor: tx(tr, s.flavor.general), faction: tx(tr, s.faction) };
    notes.push(s.faction ? tr("MTA20.Tarot.Note.DominatesFaction", data) : tr("MTA20.Tarot.Note.Dominates", data));
    if (readingKey === "character" && s.essence) notes.push(tr("MTA20.Tarot.Note.Essence", { essence: tr(s.essence) }));
    if (readingKey === "npc" && s.faction) notes.push(tr("MTA20.Tarot.Note.NpcFaction", { faction: tr(s.faction) }));
  }
  const majors = counts.Major ?? 0;
  if (total >= 3 && majors / total >= 0.4) notes.push(tr("MTA20.Tarot.Note.Majors", { majors, total }));
  const rev = drawn.filter(d => d.reversed).length;
  if (total >= 3 && rev / total >= 0.5) notes.push(tr("MTA20.Tarot.Note.Reversed", { n: rev }));
  const court = drawn.filter(d => d.card.rank && RANK_PERSON[d.card.rank]);
  if (court.length >= 2) notes.push(tr("MTA20.Tarot.Note.Court", { n: court.length, names: court.map(d => d.card.name).join(", ") }));
  const h = drawn.flatMap(d => hintsFrom(d.card).factions);
  if (h.length && ["character", "npc", "plot"].includes(readingKey)) notes.push(tr("MTA20.Tarot.Note.Factions", { list: list([...new Set(h)], tr) }));
  const sp = [...new Set(drawn.flatMap(d => hintsFrom(d.card).spheres))];
  if (sp.length && ["character", "rites", "spirits"].includes(readingKey)) notes.push(tr("MTA20.Tarot.Note.Spheres", { list: list(sp.map(x => sphereName(x, tr)), tr) }));
  return notes;
}

/* ------------------------------------------------------------------ */
/*  The window                                                         */
export class TarotReader extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    classes: ["mta20", "mta-tarot"],
    window: { title: "MTA20.Tarot.Title", icon: "fa-solid fa-star-and-crescent", resizable: true },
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
  opts = { reading: "character", lay: "linear3", querent: "random", subset: "full", reversals: true, create: "actor", actorType: "mage", portrait: true, voice: false };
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
      i, ...d, label: t(lay.positions[i].label), caption: t("MTA20.Tarot.PosCard", { label: t(lay.positions[i].label), card: cardName(d.card.name, d.reversed) }), left: Math.round(lay.positions[i].x * W), top: Math.round(lay.positions[i].y * H),
      rot: lay.positions[i].rot ?? 0, z: (lay.positions[i].rot ? 5 : 2), src: d.card.src, selected: this.selected === i
    }));
    const q = this.querent && lay.querent && lay.querentPos ? { ...this.querent, caption: t("MTA20.Tarot.QuerentCaption", { name: this.querent.card.name }), left: Math.round(lay.querentPos.x * W), top: Math.round(lay.querentPos.y * H) } : null;
    const court = this.deck ? this.deck.cards.filter(c => c.rank && RANK_PERSON[c.rank]) : [];
    return {
      hasDeck: !!this.deck, deckDir: DECK_DIR, backSrc: this.deck?.backSrc,
      lays: Object.fromEntries(Object.entries(LAYS).map(([k, v]) => [k, t(v.label)])),
      readings: Object.fromEntries(Object.entries(READINGS).map(([k, v]) => [k, t(v.label)])),
      subsets: { full: t("MTA20.Tarot.Subset.Full"), major: t("MTA20.Tarot.Subset.Major"), Questing: t("MTA20.Tarot.Subset.Questing"), Primordialism: t("MTA20.Tarot.Subset.Primordialism"), Dynamism: t("MTA20.Tarot.Subset.Dynamism"), Pattern: t("MTA20.Tarot.Subset.Pattern") },
      querents: Object.fromEntries([["random", t("MTA20.Tarot.Querent.Random")], ["none", t("MTA20.Tarot.Querent.None")], ...court.map(c => [c.id, c.name])]),
      opts: this.opts, lay, layHint: t(lay.hint), readingLabel: t(reading.label), readingIntro: t(reading.intro), slots, querent: q, remaining: this.order.length, stackDepth: Math.min(6, Math.ceil(this.order.length / 12)),
      tableW: Math.round(lay.size[0] * W), tableH: Math.round(lay.size[1] * H), dealtAny: this.dealt.length > 0,
      allRevealed: this.dealt.length > 0 && this.dealt.every(d => d.revealed), readingHtml: this.#readingHtml(),
      aiReady: aiReady(), busy: this.busy, step: this.progress.step, error: this.error, shuffles: this.shuffles,
      createKinds: { actor: t("MTA20.Tarot.CreateKind.Actor"), journal: t("MTA20.Tarot.CreateKind.Journal"), rote: t("MTA20.Tarot.CreateKind.Rote"), wonder: t("MTA20.Tarot.CreateKind.Wonder") },
      actorTypes: await withoutSorcerer({ auto: t("MTA20.Tarot.ActorType.Auto"), mage: t("MTA20.Tarot.ActorType.Mage"), technocrat: t("MTA20.Tarot.ActorType.Technocrat"), sleeper: t("MTA20.Tarot.ActorType.Sleeper"), sorcerer: t("MTA20.Tarot.ActorType.Sorcerer"), spirit: t("MTA20.Tarot.ActorType.Spirit"), creature: t("MTA20.Tarot.ActorType.Creature") }),
      isActor: this.opts.create === "actor", canPaint: portraitsReady(), voiceOffer: voiceOffer(), revealAi: aiReady() || voiceReady(), created: this.created,
      createdHtml: this.created ? t("MTA20.Tarot.Created", { kind: esc(t(this.created.kind)), link: `<a data-action="openCreated">${esc(this.created.name)}</a>` }) : ""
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
    if (pool.length < lay.positions.length) { ui.notifications.warn(t("MTA20.Tarot.Warn.TooFewCards", { n: pool.length })); return; }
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

  /** The reading for the cards turned up so far. `tr`: t (shown, the default) or tEn (for the AI). */
  #lines(tr = t) {
    const lay = LAYS[this.opts.lay];
    const r = READINGS[this.opts.reading];
    return this.dealt.map((d, i) => {
      const pos = lay.positions[i];
      const useRole = ROLE_TEXT[pos.role] && this.opts.reading !== "rites";
      const aspect = useRole ? tr(pos.label) : lay.positions.length === 1 ? tr(r.aspects[0])
        : tr("MTA20.Tarot.PosAspect", { position: tr(pos.label), aspect: tr(r.aspects[i % r.aspects.length]) });
      return { i, d, pos, ...(d.revealed ? cardText(d.card, d.reversed, aspect, this.opts.reading, pos, tr) : { aspect: tr(pos.label) }) };
    });
  }

  #readingHtml() {
    if (!this.dealt.length) return "";
    const r = READINGS[this.opts.reading];
    const lines = this.#lines();
    const q = this.querent ? `<p class="mta-tarot-q">${t("MTA20.Tarot.QuerentSubject", { name: esc(this.querent.card.name) })}</p>` : "";
    const items = lines.map(l => l.d.revealed
      ? `<li class="${this.selected === l.i ? "sel" : ""}" data-action="select" data-index="${l.i}"><div class="hd"><b>${esc(l.aspect)}</b> <span class="card">${esc(cardName(l.d.card.name, l.d.reversed))}</span></div>
         <div>${esc(l.base)} ${esc(l.idea)}</div>${l.extra ? `<div class="ex">${esc(l.extra)}</div>` : ""}</li>`
      : `<li class="hidden" data-index="${l.i}"><b>${esc(l.aspect)}</b> <span class="mta-hint">${t("MTA20.Tarot.FaceDown")}</span></li>`).join("");
    const revealed = this.dealt.filter(d => d.revealed);
    const notes = revealed.length === this.dealt.length ? synthesis(this.dealt, this.opts.reading) : [];
    const ai = this.ai ? `<div class="mta-tarot-ai"><h4>${esc(this.ai.title)}</h4>${this.ai.reading.split(/\n{2,}/).map(p => `<p>${esc(p)}</p>`).join("")}
      ${this.ai.hooks?.length ? `<p><b>${t("MTA20.Tarot.Hooks")}</b></p><ul>${this.ai.hooks.map(h => `<li>${esc(h)}</li>`).join("")}</ul>` : ""}
      ${this.ai.usage ? `<p class="mta-hint">${esc(this.ai.usage)}</p>` : ""}</div>` : "";
    return `<p class="mta-hint">${esc(t(r.intro))}</p>${q}<ol class="mta-tarot-lines">${items}</ol>${notes.length ? `<div class="mta-tarot-notes"><b>${t("MTA20.Tarot.Overall")}</b><ul>${notes.map(n => `<li>${esc(n)}</li>`).join("")}</ul></div>` : ""}${ai}`;
  }

  static async #onChat() {
    if (!this.dealt.length) return;
    const lay = LAYS[this.opts.lay];
    const r = READINGS[this.opts.reading];
    const cards = this.dealt.map((d, i) => `<div class="mta-tarot-chip ${d.reversed ? "rev" : ""}" ${d.revealed ? zoomAttrs(d.card.src, t("MTA20.Tarot.PosCard", { label: t(lay.positions[i].label), card: cardName(d.card.name, d.reversed) }), d.reversed) : ""}><img src="${d.revealed ? d.card.src : this.deck.backSrc}" alt=""/><span>${esc(t(lay.positions[i].label))}</span></div>`).join("");
    const content = `<div class="mta20 mta-chat mta-tarot-chat"><h3>${t("MTA20.Tarot.ReadingLay", { reading: esc(t(r.label)), lay: esc(t(lay.label)) })}</h3>
      ${this.querent ? `<p>${t("MTA20.Tarot.QuerentLine", { name: esc(this.querent.card.name) })}</p>` : ""}<div class="mta-tarot-chips">${cards}</div>${this.#readingHtml()}</div>`;
    await ChatMessage.create({ content, speaker: ChatMessage.getSpeaker({ alias: t("MTA20.Tarot.Title") }) });
  }

/** The reading as plain text for an AI prompt: spread, querent, each card with its position and the overall notes. */
  readingText() {
    const lay = LAYS[this.opts.lay];
    const r = READINGS[this.opts.reading];
    const lines = this.#lines(tEn);
    const out = [`Mage Tarot reading. Reading type: ${tEn(r.label)}. Spread: ${tEn(lay.label)}.`];
    if (this.querent) out.push(`Querent card: ${this.querent.card.name}.`);
    for (const l of lines) {
      const c = l.d.card, s = SUITS[c.suit];
      out.push(`- ${l.aspect}: ${c.name}${l.d.reversed ? " (reversed)" : ""}. Meaning ${c.meaning}; keywords ${(l.d.reversed ? c.reversed : c.upright).join(", ")}; suit ${tEn(s.label)}${s.faction ? ` (${tEn(s.faction)}, ${tEn(s.element)}, ${tEn(s.essence)} Essence)` : ""}${c.association ? `; association ${c.association}` : ""}. ${l.idea ?? ""}`);
    }
    const notes = synthesis(this.dealt, this.opts.reading, tEn);
    if (notes.length) out.push(`Overall: ${notes.join(" ")}`);
    if (this.ai) out.push(`Narrative reading already written:\n${this.ai.reading}\nHooks: ${(this.ai.hooks ?? []).join(" | ")}`);
    return out.join("\n");
  }

  static #onCancel() { this.progress.cancel(); }

  /** Build an Actor, JournalEntry or Item from the reading with the AI. */
  static async #onCreate() {
    if (!this.dealt.length) return;
    if (!aiReady()) { this.error = t("MTA20.Tarot.Error.NoAi"); return this.render(); }
    this.dealt.forEach(d => { d.revealed = true; });
    const what = this.opts.create;
    const r = READINGS[this.opts.reading];
    const reading = this.readingText();
    this.busy = true; this.error = ""; this.created = null;
    const P = this.progress;
    P.start(t("MTA20.Tarot.Step.Preparing"));
    await this.render();
    try {
      let doc = null, usage = "";
      if (what === "actor") {
        let type = this.opts.actorType === "auto" ? actorTypeFromCards(this.dealt, this.opts.reading) : this.opts.actorType;
        // The cards can call for a sorcerer; without M20 Sorcerer in the library, a mage instead.
        if (type === "sorcerer" && !(await hasSorcerer())) type = "mage";
        const description = `Build this character from the Mage Tarot reading below (${tEn(r.label)}). Let the cards shape their concept, look, temperament, faction, Essence, Backgrounds, Merits, Flaws, magick and destiny, and mention in the biography which cards inspired what.\n\n${reading}`;
        const { spec, fixes, res } = await aiCharacter({ type, description, signal: P.signal, onStep: t => P.set(t) });
        const cards = this.dealt.map((d, i) => t("MTA20.Tarot.PosCard", { label: t(LAYS[this.opts.lay].positions[i].label), card: cardName(d.card.name, d.reversed) }));
        spec.notes = `${spec.notes ?? ""}<p>${t("MTA20.Tarot.NotesLine", { reading: esc(t(r.label)), cards: esc(cards.join("; ")) })}</p>${fixes.length ? `<p class="mta-hint">${esc(fixes.join(" "))}</p>` : ""}`;
        const actor = await createActorFromSpec(spec, { render: false, voice: !!this.opts.voice && !!voiceOffer() });
        if (actor) await actor.update({ folder: (await tarotFolder("Actor")).id });
        doc = actor; usage = usageText(res);
        if (actor && this.opts.portrait && portraitsReady()) {
          P.set(t("MTA20.Tarot.Step.Portrait"));
          try { const { src } = await paintPortrait(spec, { signal: P.signal }); if (!await applyPortrait(actor, src)) ui.notifications.info(t("MTA20.Tarot.Notify.PortraitSent")); }
          catch (err) { if (err?.kind === "cancelled") throw err; console.error("mta20 | tarot portrait", err); ui.notifications.warn(t("MTA20.Tarot.Warn.PortraitFailed", { name: actor.name, error: err.message })); }
        }
      } else {
        const schema = { journal: JOURNAL_SCHEMA, rote: ROTE_SCHEMA, wonder: WONDER_SCHEMA }[what];
        P.set(t("MTA20.Tarot.Step.Library"));
        const context = await this.#libraryFor(what === "journal" ? "story" : what);
        P.set(t("MTA20.Tarot.Step.Waiting", { model: aiConfig().model }));
        const res = await generateStructured({ system: [SHARED_RULES, BUILD_TASK[what]], context, prompt: reading, schema, name: `tarot_${what}`, maxTokens: what === "journal" ? 6000 : 3000, signal: P.signal });
        const d = res.data; usage = usageText(res);
        const p = t => String(t ?? "").split(/\n{2,}/).filter(Boolean).map(x => `<p>${esc(x.trim())}</p>`).join("");
        const spread = this.#spreadHtml();
        if (what === "journal") {
          const story = `<p><em>${esc(d.summary)}</em></p>${(d.sections ?? []).map(x => `<h2>${esc(x.heading)}</h2>${p(x.text)}`).join("")}` +
            (d.npcs?.length ? `<h2>${t("MTA20.Tarot.WhoInvolved")}</h2><ul>${d.npcs.map(n => `<li><b>${esc(n.name)}</b>: ${esc(n.role)}</li>`).join("")}</ul>` : "") +
            (d.hooks?.length ? `<h2>${t("MTA20.Tarot.Hooks")}</h2><ul>${d.hooks.map(h => `<li>${esc(h)}</li>`).join("")}</ul>` : "");
          doc = await JournalEntry.implementation.create({ name: d.title || t(r.label), folder: (await tarotFolder("JournalEntry")).id,
            flags: { mta20: { aiJournal: { kind: "story", description: t(r.label), title: d.title ?? "", summary: d.summary ?? "", mapPlace: "", sceneUuid: null,
              npcs: (d.npcs ?? []).filter(n => n.name).map(n => ({ name: n.name, role: n.role ?? "", type: "sleeper", brief: n.role ?? "", where: "", uuid: null })) } } },
            pages: [
            { name: t("MTA20.Tarot.Page.Story"), type: "text", text: { content: story } },
            { name: t("MTA20.Tarot.Page.Reading"), type: "text", text: { content: spread } }] });
        } else if (what === "rote") {
          doc = await Item.implementation.create({ name: d.name, type: "rote", img: "systems/mta20/assets/icons/tarot.svg", folder: (await tarotFolder("Item")).id, system: {
            spheres: Object.fromEntries(MTA.spheres.map(k => [k, Math.max(0, Math.min(5, d.spheres?.[k] | 0))])), style: d.style,
            description: `${p(d.description)}${d.cover ? `<p>${t("MTA20.Tarot.Cover", { cover: esc(d.cover) })}</p>` : ""}${spread}`, successes: d.successes, instruments: d.instruments, practice: d.practice,
            source: t("MTA20.Tarot.Source", { reading: t(r.label) }) } });
        } else {
          const rating = Math.max(1, Math.min(5, d.rating | 0));
          doc = await Item.implementation.create({ name: d.name, type: "wonder", img: "systems/mta20/assets/icons/tarot.svg", folder: (await tarotFolder("Item")).id, system: {
            kind: d.kind, rating, arete: Math.max(0, Math.min(10, d.arete | 0)), technocratic: !!d.technocratic,
            spheres: Object.fromEntries(MTA.spheres.map(k => [k, Math.max(0, Math.min(rating, d.spheres?.[k] | 0))])),
            quintessence: { value: Math.max(0, d.quintessence | 0), max: Math.max(0, d.quintessence | 0) }, backgroundCost: rating,
            description: `${p(d.description)}${spread}`, source: t("MTA20.Tarot.Source", { reading: t(r.label) }) } });
        }
      }
      if (doc) {
        this.created = { uuid: doc.uuid, name: doc.name, kind: { actor: "MTA20.Tarot.Kind.Actor", journal: "MTA20.Tarot.Kind.Journal", rote: "MTA20.Tarot.Kind.Rote", wonder: "MTA20.Tarot.Kind.Wonder" }[what], usage };
        doc.sheet?.render(true);
        ui.notifications.info(t("MTA20.Tarot.Notify.Created", { name: doc.name }));
      }
    } catch (err) {
      console.error("mta20 | tarot create", err);
      this.error = err instanceof AiError ? err.message : t("MTA20.Tarot.Error.CreateFailed", { error: err.message });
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
    return libraryContext(`${cards.join(" ")} ${factions.join(" ")} ${tEn(READINGS[this.opts.reading].label)} ${extra}`).catch(() => "");
  }

  /** The spread as HTML (card images and the per-position reading), kept on created documents. */
  #spreadHtml() {
    const lay = LAYS[this.opts.lay];
    const cards = this.dealt.map((d, i) => `<div class="mta-tarot-chip ${d.reversed ? "rev" : ""}" ${zoomAttrs(d.card.src, t("MTA20.Tarot.PosCard", { label: t(lay.positions[i].label), card: cardName(d.card.name, d.reversed) }), d.reversed)}><img src="${d.card.src}" alt=""/><span>${esc(t(lay.positions[i].label))}</span></div>`).join("");
    return `<div class="mta20 mta-tarot-chat"><h3>${t("MTA20.Tarot.ReadingLay", { reading: esc(t(READINGS[this.opts.reading].label)), lay: esc(t(lay.label)) })}</h3>${this.querent ? `<p>${t("MTA20.Tarot.QuerentLine", { name: esc(this.querent.card.name) })}</p>` : ""}<div class="mta-tarot-chips">${cards}</div>${this.#readingHtml()}</div>`;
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
    let reading = { title: t(r.label), text: lines.map(l => t("MTA20.Tarot.PlainLine", { aspect: l.aspect, card: cardName(l.d.card.name, l.d.reversed), base: l.base ?? "" })).join("\n\n") };
    let audio = null;
    this.busy = true; this.progress.start(t("MTA20.Tarot.Step.Reveal")); await this.render();
    // For the players: a short oracle's interpretation (no game terms or page references), not the Storyteller's notes.
    if (aiReady()) {
      try {
        const res = await generateStructured({ system: [TABLE_READING], prompt: this.readingText(), schema: TABLE_SCHEMA, name: "tarot_table", maxTokens: 900, light: true });
        if (res.data?.words) reading = { title: res.data.title || t(r.label), text: res.data.words };
      } catch (err) { console.warn("mta20 | tarot table reading", err); }
    }
    if (voiceReady() && canUpload()) {
      this.progress.set(t("MTA20.Tarot.Step.Voice"));
      try {
        const { blob, ext } = await speak(reading.text);
        audio = await storeImage(blob, "mta20-audio", `tarot-${Date.now().toString(36)}.${ext}`);
      } catch (err) { console.warn("mta20 | tarot voice", err); ui.notifications.warn(t("MTA20.Tarot.Warn.NoVoice", { error: err.message })); }
    }
    this.progress.stop(); this.busy = false; this.render();
    revealToTable({ title: t("MTA20.Tarot.ReadingLay", { reading: t(r.label), lay: t(lay.label) }), back: this.deck.backSrc, size: lay.size, reading, audio,
      cards: this.dealt.map((d, i) => ({ src: d.card.src, name: d.card.name, reversed: d.reversed, label: t(lay.positions[i].label), x: lay.positions[i].x, y: lay.positions[i].y })) });
  }

  /** Optional: a narrative reading from the AI, using the cards, positions and keywords (no rulebook text). */
  static async #onAi() {
    if (!this.dealt.length) return;
    if (!aiReady()) { this.error = t("MTA20.Tarot.Error.NoAi"); return this.render(); }
    this.dealt.forEach(d => { d.revealed = true; });
    const lay = LAYS[this.opts.lay];
    const r = READINGS[this.opts.reading];
    const lines = this.#lines(tEn);
    const prompt = `Reading type: ${tEn(r.label)}. ${tEn(r.intro)}\nSpread: ${tEn(lay.label)}. ${tEn(lay.hint)}\n` +
      (this.querent ? `Querent card: ${this.querent.card.name}.\n` : "") +
      lines.map(l => `- ${l.aspect}: ${l.d.card.name}${l.d.reversed ? " (reversed)" : ""}; meaning ${l.d.card.meaning}; keywords ${(l.d.reversed ? l.d.card.reversed : l.d.card.upright).join(", ")}; suit ${tEn(SUITS[l.d.card.suit].label)}${SUITS[l.d.card.suit].faction ? ` (${tEn(SUITS[l.d.card.suit].faction)}, ${tEn(SUITS[l.d.card.suit].element)})` : ""}${l.d.card.association ? `; association ${l.d.card.association}` : ""}`).join("\n");
    this.busy = true; this.error = "";
    const P = this.progress;
    P.start(t("MTA20.Tarot.Step.Asking", { model: aiConfig().model }));
    await this.render();
    try {
      const context = await this.#libraryFor("");
      const res = await generateStructured({ system: [TAROT_INSTRUCTIONS], context, prompt, schema: TAROT_SCHEMA, name: "tarot_reading", maxTokens: 3000, signal: P.signal });
      this.ai = { ...res.data, usage: usageText(res) };
    } catch (err) {
      console.error("mta20 | tarot", err);
      this.error = err instanceof AiError ? err.message : t("MTA20.Tarot.Error.ReadingFailed", { error: err.message });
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
