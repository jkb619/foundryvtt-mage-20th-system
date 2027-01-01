/**
 * The Game master's memory and stories (level 3): the story bible, and a whole new adventure written and built.
 */
import { esc, strip } from "./common.mjs";
import { t } from "../../i18n.mjs";

/* -------------------------------------------- */
/*  The story bible: the GM's memory            */
/* -------------------------------------------- */

/**
 * Sections of the "Co-GM Story Bible" journal, one page each; the Storyteller can read and edit them too. The page names
 * stay English: the pages are found by them, and the AI names the sections.
 */
export const BIBLE = ["Premise", "Current situation", "Threads and clues", "NPCs and agendas", "Secrets", "Session log"];
/** Each page's opening hint (localized when the journal is made). */
const BIBLE_HINT = {
  "Premise": "MTA20.CoGM.Bible.Hint.Premise",
  "Current situation": "MTA20.CoGM.Bible.Hint.CurrentSituation",
  "Threads and clues": "MTA20.CoGM.Bible.Hint.ThreadsAndClues",
  "NPCs and agendas": "MTA20.CoGM.Bible.Hint.NpcsAndAgendas",
  "Secrets": "MTA20.CoGM.Bible.Hint.Secrets",
  "Session log": "MTA20.CoGM.Bible.Hint.SessionLog"
};
/** Each page's opening hint, localized (a drafted bible keeps it at the top of each page). */
export const bibleHint = name => t(BIBLE_HINT[name]);

/**
 * The adventures in progress (Journal folders flagged as adventures and not played), and the current one: the one
 * the Storyteller last ran (flags.mta20.adventure.activeAt, else when it started); with no times, the last one, as before.
 */
export const openAdventures = () => game.folders.filter(f => f.type === "JournalEntry" && !f.pack && f.getFlag("mta20", "adventure") && f.getFlag("mta20", "adventure").status !== "played");
export function currentAdventure() {
  const when = f => { const a = f.getFlag("mta20", "adventure") ?? {}; return Number(a.activeAt ?? a.startedAt ?? 0) || 0; };
  return [...openAdventures()].reverse().sort((a, b) => when(b) - when(a))[0] ?? null;
}
const inFolder = (j, folder) => { for (let f = j.folder; f; f = f.folder) if (f.id === folder.id) return true; return false; };
const bibles = () => game.journal.filter(j => j.getFlag("mta20", "storyBible"));
/** The bible of an adventure: the one flagged for its folder, else one kept inside the folder (as a module's own). */
export function bibleFor(folder) {
  if (!folder) return null;
  const all = bibles();
  return all.find(j => j.getFlag("mta20", "bibleFor") === folder.id) ?? all.find(j => !j.getFlag("mta20", "bibleFor") && inFolder(j, folder)) ?? null;
}
/** A bible that belongs to no adventure (one made before bibles had their own, or with no adventure running). */
const looseBible = () => {
  const advs = game.folders.filter(f => f.type === "JournalEntry" && f.getFlag("mta20", "adventure"));
  return bibles().find(j => !j.getFlag("mta20", "bibleFor") && !advs.some(f => inFolder(j, f))) ?? null;
};
/** The story bible the Game master uses now: the current adventure's, else a loose one; with no adventure, any. */
export function bibleJournal() {
  const cur = currentAdventure();
  return (cur && bibleFor(cur)) ?? looseBible() ?? (cur ? null : bibles()[0] ?? null);
}

async function ensureBible() {
  let j = bibleJournal();
  if (j) return j;
  const cur = currentAdventure();
  j = await JournalEntry.create({
    name: cur ? t("MTA20.RunAdventure.BibleName", { name: cur.name }) : t("MTA20.CoGM.Bible.JournalName"), folder: cur?.id ?? null,
    ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE }, flags: { mta20: { storyBible: true, bibleFor: cur?.id ?? null } },
    pages: BIBLE.map((name, i) => ({ name, type: "text", sort: (i + 1) * 100000, text: { content: `<p><em>${t(BIBLE_HINT[name])}</em></p>` } }))
  });
  return j;
}

/** The bible as text for the AI, shortest first: the log keeps only its newest entries. */
export function bibleText(max = 8000) {
  const j = bibleJournal();
  if (!j) return "";
  const parts = [];
  for (const name of BIBLE) {
    const p = j.pages.find(x => x.name === name);
    if (!p) continue;
    let html = String(p.text?.content ?? "").replace(/<p><em>[^<]*<\/em><\/p>/, "");
    if (name === "Session log") { const entries = html.split(/(?=<p>)/); html = entries.slice(-25).join(""); }
    const t = strip(html);
    if (t) parts.push(`## ${name}\n${t}`);
  }
  const text = parts.join("\n\n");
  return text.length > max ? text.slice(0, max) + "\n(…cut)" : text;
}

/* -------------------------------------------- */
/*  A whole adventure (level 3)                 */
/* -------------------------------------------- */

let adventureJob = null;
/** The major factions: the nine Traditions, the five Conventions, the Nephandi and the Marauders. */
const FAMOUS = /^(Akashayana|Akashic|Celestial Chorus|Cult of Ecstasy|Dreamspeakers|Euthanatos|Order of Hermes|Society of Ether|Verbena|Virtual Adepts|Iteration X|New World Order|Progenitors|Syndicate|Void Engineers|Nephandi|Marauders)$/i;
/** How often the suggested faction is a major one; the rest of the time it is a lesser-known group (all of them together). */
const MAJOR_SHARE = 0.55;

/**
 * A faction to suggest for an adventure: a major faction most of the time, otherwise a lesser-known group (a sect or Craft
 * from the compendium, or a splinter group, secret society or offshoot from a Book Guide passage), all lesser groups
 * together only slightly less likely than the major ones. Recent picks are skipped.
 */
export async function pickGroupSeed() {
  const used = game.settings.get("mta20", "cogmSeedsUsed") ?? [];
  const pool = [];
  const pack = game.packs.get("mta-compendium.m20-spheres");
  if (pack) {
    const idx = await pack.getIndex({ fields: ["type", "system.description"] });
    for (const e of idx) if (e.type === "sect" || e.type === "affiliation") pool.push({ key: `item:${e.type}:${e.name}`, major: e.type === "affiliation" && FAMOUS.test(e.name),
      text: `the ${e.name} (${e.type === "sect" ? "a sect" : FAMOUS.test(e.name) ? "a major faction" : "a Craft or lesser faction"}; see the compendium entry). ${String(e.system?.description ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 500)}` });
  }
  try {
    const { journalPassages } = await import("../rule-lookup.mjs");
    const hits = await journalPassages("splinter sect offshoot secret society cabal cult heretics extremists faction order brotherhood hidden group", 40);
    for (const h of hits.filter(h => /guide/i.test(h.journal) || /book/i.test(h.journal))) pool.push({ key: `guide:${h.uuid}`,
      text: `the group described in this passage (${h.journal} › ${h.page}): ${String(h.text).slice(0, 700)}` });
  } catch { /* no journals */ }
  const fresh = pool.filter(p => !used.includes(p.key));
  const from = fresh.length ? fresh : pool;
  const major = from.filter(p => p.major), minor = from.filter(p => !p.major);
  const side = (Math.random() < MAJOR_SHARE && major.length) || !minor.length ? major : minor;
  const pick = side[Math.floor(Math.random() * side.length)];
  if (!pick) return null;
  await game.settings.set("mta20", "cogmSeedsUsed", [...used, pick.key].slice(-30));
  return pick.text;
}

/** True while create_adventure is writing and building. */
export const adventureRunning = () => !!adventureJob;

/** Is there anything to play yet? No story journals and no maps means the Game master should create an adventure. */
export function worldIsEmpty() {
  const own = j => j.getFlag("mta20", "storyBible") || j.getFlag("mta20", "improvLog");
  const stories = game.journal.filter(j => !own(j) && j.pages.size > 0);
  const maps = game.scenes.filter(s => s.background?.src || s.levels?.contents?.some?.(l => l.background?.src));
  return !stories.length && !maps.length;
}

/** The player characters, for an adventure built around them. */
function partyLine() {
  return game.actors.filter(a => a.hasPlayerOwner && ["mage", "mortal", "sorcerer"].includes(a.type))
    .map(a => `${a.name}${[a.system.identity?.concept, a.system.identity?.affiliation].filter(Boolean).length ? ` (${[a.system.identity?.concept, a.system.identity?.affiliation].filter(Boolean).join(", ")})` : ""}`).join("; ");
}

export const tools = {
  /** Read the story bible. */
  async read_story_notes() { return { notes: bibleText(30000) || "(The story bible is empty. Fill it with update_story_notes.)", sections: BIBLE }; },

  /** Write in the story bible: add to a section, or replace it. The session log gets a timestamp. */
  async update_story_notes({ section, text, mode = "append" }) {
    const name = BIBLE.find(n => n.toLowerCase() === String(section ?? "").toLowerCase()) ?? BIBLE.find(n => n.toLowerCase().startsWith(String(section ?? "").toLowerCase().slice(0, 5)));
    if (!name) throw new Error(`Sections: ${BIBLE.join(", ")}.`);
    const body = String(text ?? "").trim();
    if (!body) throw new Error("Nothing to write.");
    const j = await ensureBible();
    const page = j.pages.find(x => x.name === name);
    const html = body.split(/\n{2,}/).map(p => `<p>${name === "Session log" ? `<b>${new Date().toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</b> ` : ""}${esc(p).replace(/\n/g, "<br>")}</p>`).join("");
    const old = String(page.text?.content ?? "").replace(/<p><em>[^<]*<\/em><\/p>/, "");
    await page.update({ "text.content": mode === "replace" && name !== "Session log" ? html : old + html });
    return { updated: name, mode: mode === "replace" && name !== "Session log" ? "replace" : "append" };
  },

  /**
   * Write a story with the Journal Generator, then Build everything (NPCs, items, maps with the NPCs on them).
   * Runs in the background (10–20 minutes) and announces itself when ready (hook mta20CogmAdventure).
   */
  async create_adventure({ idea = "", tone = "", follow = "" } = {}) {
    if (adventureJob) throw new Error("An adventure is already being created; wait for it to finish.");
    // Follow adventure seed: a played adventure, by name; its outcome, threads and returning NPCs carry on.
    const { playedAdventures } = await import("../adventures.mjs");
    const followed = String(follow ?? "").trim() ? playedAdventures().find(f => f.name.toLowerCase() === String(follow).trim().toLowerCase()) : null;
    if (String(follow ?? "").trim() && !followed) throw new Error(`"${follow}" isn't a played adventure. Played: ${playedAdventures().map(f => f.name).join(", ") || "none yet (close one from its folder's right-click menu)"}.`);
    const party = partyLine();
    // With no idea from the Storyteller, build it around a lesser-known group from the books.
    const seed = String(idea ?? "").trim() || followed ? null : await pickGroupSeed().catch(() => null);
    const description = [
      String(idea ?? "").trim() || (followed ? `What comes next after "${followed.name}": a new threat or mystery grown from its open threads and ripples.` : "Invent a fresh Mage: The Ascension adventure: an opening situation, a mystery or threat, and the places it leads to."),
      seed ? `A suggested faction to feature (bring in others too if they fit the story better): ${seed}` : "",
      tone ? `Tone: ${tone}.` : "",
      party ? `The player characters: ${party}. Give each of them a reason to be involved.` : "",
      "Include two to four named NPCs, one to three notable items, and one to three places that need battle maps."
    ].filter(Boolean).join("\n");
    const started = Date.now();
    adventureJob = (async () => {
      const { writeJournal } = await import("../journal-generator.mjs");
      const { JournalBuilder } = await import("../journal-build.mjs");
      ui.notifications.info(t("MTA20.CoGM.Notify.WritingAdventure"));
      const journal = await writeJournal({ kind: "story", description, follow: followed?.id ?? null });
      const builder = new JournalBuilder({ journal });
      // Unattended, no window opens on the Storyteller's browser: the build runs (and reports) without it.
      const { aiGmUnattended } = await import("../unattended.mjs");
      if (!aiGmUnattended()) await builder.render(true);
      const r = await builder.buildAll({ confirm: false });
      return { journal, r };
    })();
    adventureJob
      .then(({ journal, r }) => Hooks.callAll("mta20CogmAdventure", { ok: true, journal: journal.name, uuid: journal.uuid, maps: r?.maps ?? [], npcs: r?.npcs ?? 0, items: r?.items ?? 0,
        failed: r?.failed ?? [], minutes: Math.round((Date.now() - started) / 60000) }))
      .catch(err => { console.error("mta20 | create adventure", err); Hooks.callAll("mta20CogmAdventure", { ok: false, error: err.message }); })
      .finally(() => { adventureJob = null; });
    return { started: true, building: description,
      note: "Writing the story, then building its NPCs, items and maps (the builder window shows the progress). It takes about 10 to 20 minutes and roughly $0.50 to $2. A [Table update] arrives when it's ready: until then, tell the Storyteller and wait." };
  },
};

/** What each story tool would do, checked, for its draft. */
export const checks = {
  create_adventure: ({ idea = "", follow = "" } = {}) => {
    if (adventureJob) throw new Error("An adventure is already being created.");
    const i = String(idea ?? "").trim(), f = String(follow ?? "").trim();
    const shortIdea = i.length > 90 ? i.slice(0, 89) + "…" : i;
    return t(f ? (i ? "MTA20.CoGM.Title.AdventureFollowIdea" : "MTA20.CoGM.Title.AdventureFollow") : i ? "MTA20.CoGM.Title.AdventureIdea" : "MTA20.CoGM.Title.Adventure", { follow: f, idea: shortIdea });
  },
};
