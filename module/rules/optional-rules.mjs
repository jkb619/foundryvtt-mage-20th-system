/**
 * Optional rules: every optional rule in the Mage 20th books, each a toggle that is off until the Storyteller turns it on
 * (Game Settings → Configure Settings → Optional rules, or "/optional" in chat).
 *
 * - "The system applies it": turning it on changes what the dice windows and cards do.
 * - "By hand": the system lists it as a rule in play (with its page and how it works) and the Storyteller applies it.
 * Players see the rules in play, read-only, with the same window ("/optional").
 *
 * A few rules were separate settings before this window existed; they keep their setting keys (so worlds keep their choices)
 * but are switched from here.
 */
import { OPTIONAL_RULES } from "./optional-rules-data.mjs";

/** Rules stored in their own (older) settings: on/off values. */
const BOUND = {
  "dividing-successes": { key: "dividingSuccesses" },
  "paradox-revised": { key: "paradoxRule", on: "revised", off: "m20" },
  "hedge-simplified-aspects": { key: "sorcSimplifiedAspects" },
  "va-resonance-instead-of-straits": { key: "victorianResonance" },
  "raising-backgrounds-xp": { key: "xpBackgrounds" },
  "initiative-each-turn": { key: "initiativeEachTurn" },
  "do-masters-level": { key: "doMasters" }
};
/** Rules the system carries out itself when they are on. */
export const AUTOMATED = new Set([...Object.keys(BOUND), "cinematic-damage", "weapon-length"]);
/** Where each automated rule shows up, for the window. */
const WHERE = {
  "dividing-successes": "Cast Magick planner; Divide successes and Apply damage on the roll card",
  "paradox-revised": "Paradox gained by successful vulgar magick",
  "hedge-simplified-aspects": "Sorcerer casting",
  "va-resonance-instead-of-straits": "Victorian casting cards",
  "raising-backgrounds-xp": "Experience spending on Backgrounds",
  "initiative-each-turn": "Combat tracker",
  "do-masters-level": "The Do warning on the sheet",
  "cinematic-damage": "Soak: humans roll Stamina against lethal damage at difficulty 8",
  "weapon-length": "Attack window: 'Opponent's weapon is longer' (−1 die)"
};

/**
 * How each supplement is recognised in the AI library. A PDF that's in the index is judged by its text: the book's
 * running header (page number + title) on many pages, or for the Victorian Age (no text header) the title phrase
 * throughout. Passing mentions in other books stay well under the thresholds. A PDF not indexed yet falls back to
 * its file name.
 */
const BOOK_PDF = {
  "M20 Sorcerer": { name: /sorcerer/i, text: /\b\d{1,3} (?:M20 )?Sorcerer\b/g, min: 10 },
  "M20 Victorian Age": { name: /victorian/i, text: /Victorian Age/gi, min: 15 },
  "Book of Secrets": { name: /book.?of.?secrets/i, text: /\b\d{1,3} (?:The )?Book of Secrets\b/g, min: 10 },
  "How Do You DO That?": { name: /how.?do.?you.?do.?that/i, text: /\b\d{1,3} How Do You DO That\?/g, min: 10 },
  "Gods & Monsters": { name: /gods.?(and|&|_).?monsters/i, text: /\b\d{1,3} Gods (?:&|and) Monsters\b/g, min: 10 }
};
/** Books found in an index, cached per index build. */
let _fromIndex = null;
function booksInIndex(data) {
  if (_fromIndex?.built === data.built) return _fromIndex.books;
  const text = new Map();
  for (const c of data.chunks) text.set(c.book, (text.get(c.book) ?? "") + " " + c.text);
  const books = new Set();
  for (const t of text.values())
    for (const [b, sig] of Object.entries(BOOK_PDF)) if ((t.match(sig.text) ?? []).length >= sig.min) books.add(b);
  _fromIndex = { built: data.built, books };
  return books;
}

/**
 * The supplements in the AI Assistant's library (Storyteller only; null if the library can't be read), and how many
 * PDFs were judged by file name because they aren't indexed yet.
 */
export async function ownedBooks() {
  try {
    const { libraryStatus, libraryData } = await import("../ai/retrieval.mjs");
    const st = await libraryStatus();
    if (!st?.folder || st.missing) return { books: new Set(), byName: 0 };
    const data = await libraryData();
    const indexed = new Set((data?.files ?? []).map(f => f.toLowerCase()));
    const books = data ? new Set(booksInIndex(data)) : new Set();
    const loose = st.pdfs.map(f => decodeURIComponent(f.split("/").pop())).filter(n => !indexed.has(n.toLowerCase()));
    const names = loose.map(n => n.replace(/_/g, " "));
    for (const [b, sig] of Object.entries(BOOK_PDF)) if (names.some(n => sig.name.test(n))) books.add(b);
    return { books, byName: loose.length };
  } catch { return null; }
}

const BOOK_ORDER = ["M20 core", "M20 Sorcerer", "M20 Victorian Age", "Book of Secrets", "How Do You DO That?", "Gods & Monsters"];

/** Is this optional rule in play? */
export function ruleOn(id) {
  try {
    const b = BOUND[id];
    if (b) { const v = game.settings.get("mta20", b.key); return b.on ? v === b.on : !!v; }
    return !!game.settings.get("mta20", "optionalRules")?.[id];
  } catch { return false; }
}

async function setRule(id, on) {
  const b = BOUND[id];
  if (b) return game.settings.set("mta20", b.key, b.on ? (on ? b.on : b.off) : !!on);
}

const { ApplicationV2 } = foundry.applications.api;
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));

/** The window: all rules with toggles for the Storyteller; the rules in play for players. */
export class OptionalRulesApp extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "mta-optional-rules", tag: "form", classes: ["mta20", "mta-optional-rules"],
    window: { title: "Optional rules", icon: "fa-solid fa-scale-balanced", resizable: true },
    position: { width: 720, height: 680 },
    form: { handler: OptionalRulesApp.#onSubmit, closeOnSubmit: true },
    actions: { all: OptionalRulesApp.#onAll }
  };

  get editable() { return game.user.isGM; }

  async _renderHTML() {
    const gm = this.editable;
    const filter = this._filter ?? "";
    const showAll = gm || this._showAll;
    // A supplement's optional rules appear once its PDF is in the AI library (core always; rules already on stay).
    const lib = gm ? await ownedBooks() : null, owned = lib?.books ?? null;
    // Victorian Age's rules are for Victorian-era worlds only.
    const victorian = game.settings.get("mta20", "era") === "victorian";
    const eraOk = r => r.book !== "M20 Victorian Age" || victorian;
    const hasBook = r => ruleOn(r.id) || (eraOk(r) && (r.book === "M20 core" || !owned || owned.has(r.book)));
    const missing = owned ? Object.keys(BOOK_PDF).filter(b => !owned.has(b) && (b !== "M20 Victorian Age" || victorian)) : [];
    const rules = OPTIONAL_RULES.filter(r => (showAll || ruleOn(r.id)) && hasBook(r));
    const byBook = BOOK_ORDER.map(book => ({ book, rules: rules.filter(r => r.book === book) })).filter(g => g.rules.length);
    const row = r => {
      const on = ruleOn(r.id), auto = AUTOMATED.has(r.id);
      const badge = auto ? `<span class="mta-or-badge auto" data-tooltip="${esc(WHERE[r.id] ?? "")}">system applies it</span>` : `<span class="mta-or-badge hand">by hand</span>`;
      const text = `${r.name} ${r.summary} ${r.mechanics} ${r.kind}`.toLowerCase();
      return `<details class="mta-or-rule${on ? " on" : ""}" data-text="${esc(text)}"><summary>
        ${gm ? `<input type="checkbox" name="${esc(r.id)}" ${on ? "checked" : ""}>` : `<i class="fa-solid fa-check"></i>`}
        <b>${esc(r.name)}</b> <small>${esc(r.page)} · ${esc(r.kind)}</small> ${badge}</summary>
        <p>${esc(r.summary)}</p><p class="mta-hint"><b>How it works:</b> ${esc(r.mechanics)}</p>${auto ? `<p class="mta-hint"><b>In this system:</b> ${esc(WHERE[r.id] ?? "")}</p>` : ""}</details>`;
    };
    const count = OPTIONAL_RULES.filter(r => ruleOn(r.id)).length;
    const div = document.createElement("div");
    div.className = "mta-or-body";
    div.innerHTML = `
      <p class="mta-hint">${gm
        ? `Every optional rule in the Mage 20th books, off until you turn it on. <b>System applies it</b>: the dice windows and cards change. <b>By hand</b>: it is listed as a rule in play (players see the list with <b>/optional</b>) and you apply it. ${count} in play.`
        : `The optional rules this chronicle uses (${count}). Open a rule to see how it works.`}</p>
      ${gm && !victorian ? `<p class="mta-hint mta-or-missing"><i class="fa-solid fa-hourglass"></i> The Victorian Age's optional rules appear in worlds set to the Victorian era (System Settings → Era).</p>` : ""}
      ${missing.length ? `<p class="mta-hint mta-or-missing"><i class="fa-solid fa-book"></i> Not shown: the optional rules of ${missing.map(esc).join(", ")}. Each book's rules appear here once its PDF is in your library (Game Settings → System Settings → PDF library).</p>` : ""}
      ${lib?.byName ? `<p class="mta-hint mta-or-missing"><i class="fa-solid fa-magnifying-glass"></i> ${lib.byName} PDF${lib.byName > 1 ? "s aren't" : " isn't"} in the library index yet, so ${lib.byName > 1 ? "they were" : "it was"} recognised by file name. Rebuild the index (Game Settings → System Settings → PDF library) to check the books themselves.</p>` : ""}
      <div class="mta-or-tools"><input type="search" name="_filter" placeholder="Find a rule…" value="${esc(filter)}">
        ${gm ? `<button type="button" data-action="all" data-value="off" class="mta-btn small">All off</button>` : `<label class="mta-check"><input type="checkbox" name="_showAll" ${this._showAll ? "checked" : ""}><span>Show every optional rule</span></label>`}</div>
      <div class="mta-or-list">${byBook.map(g => `<section class="mta-or-book"><h3>${esc(g.book)} <small>(<span data-count>${g.rules.length}</span>)</small></h3>${g.rules.map(row).join("")}</section>`).join("") || `<p class="mta-hint">No optional rules are in play.</p>`}</div>
      ${gm ? `<footer class="form-footer"><button type="submit" class="mta-btn"><i class="fa-solid fa-floppy-disk"></i> Save</button></footer>` : ""}`;
    return div;
  }

  _replaceHTML(result, content) { content.replaceChildren(result); }

  _onRender(ctx, opts) {
    super._onRender?.(ctx, opts);
    const el = this.element;
    const search = el.querySelector("[name=_filter]");
    const apply = () => {
      const q = (search.value || "").toLowerCase().trim();
      this._filter = search.value;
      for (const d of el.querySelectorAll(".mta-or-rule")) d.hidden = !!q && !d.dataset.text.includes(q);
      // A book with nothing left to show is hidden; the others count what's shown.
      for (const sec of el.querySelectorAll(".mta-or-book")) {
        const shown = sec.querySelectorAll(".mta-or-rule:not([hidden])").length;
        sec.hidden = !shown; const c = sec.querySelector("[data-count]"); if (c) c.textContent = shown;
      }
    };
    search?.addEventListener("input", apply);
    apply();
    el.querySelector("[name=_showAll]")?.addEventListener("change", ev => { this._showAll = ev.target.checked; this.render(); });
    // A click on the checkbox toggles the rule, not the details.
    el.querySelectorAll(".mta-or-rule summary input").forEach(i => i.addEventListener("click", ev => ev.stopPropagation()));
  }

  static #onAll() { this.element.querySelectorAll(".mta-or-rule summary input").forEach(i => { i.checked = false; }); }

  static async #onSubmit(event, form) {
    if (!game.user.isGM) return;
    const store = {};
    for (const r of OPTIONAL_RULES) {
      const on = !!form.elements[r.id]?.checked;
      if (BOUND[r.id]) { if (on !== ruleOn(r.id)) await setRule(r.id, on); }
      else if (on) store[r.id] = true;
    }
    await game.settings.set("mta20", "optionalRules", store);
    ui.notifications.info(`Optional rules saved: ${OPTIONAL_RULES.filter(r => ruleOn(r.id)).length} in play.`);
  }
}

/** End of a scene: remind the Storyteller of staved-off backlashes (M20 p. 549). */
async function stavedReminder() {
  if (!game.user.isGM) return;
  for (const a of game.actors.filter(x => x.getFlag("mta20", "staved"))) {
    const s = a.getFlag("mta20", "staved");
    if (s.scene && s.scene === canvas.scene?.id) continue;
    await a.unsetFlag("mta20", "staved");
    await ChatMessage.implementation.create({ whisper: game.users.filter(u => u.isGM).map(u => u.id),
      content: `<div class="mta-card"><p><b>${foundry.utils.escapeHTML(a.name)}</b> staved off a backlash last scene: it strikes now, with all non-permanent Paradox (M20 p. 549).</p>
        <div class="mta-card-buttons"><button type="button" class="mta-chat-btn" data-mta-action="backlash" data-actor="${a.uuid}"><i class="fa-solid fa-burst"></i> Roll Backlash</button></div></div>` });
  }
}

/** A week passes (M20 p. 549): Paradox under 5 fades by a point for mages who did no overt magick. */
async function paradoxWeek() {
  if (!game.user.isGM) return ui.notifications.warn("Only the Storyteller can do that.");
  const out = [];
  for (const a of game.actors.filter(x => x.type === "mage")) {
    const w = a.system.wheel;
    if (w.paradox > 0 && w.paradox < 5 && w.paradox > (w.permanent ?? 0)) { await a.update({ "system.wheel.paradox": w.paradox - 1 }); out.push(`${a.name} ${w.paradox} → ${w.paradox - 1}`); }
  }
  ChatMessage.implementation.create({ whisper: game.users.filter(u => u.isGM).map(u => u.id), content: `<div class="mta-card"><p><b>A week passes</b> (M20 p. 549): Paradox under 5 fades by 1 for mages who stayed quiet.</p><p>${out.length ? foundry.utils.escapeHTML(out.join(" · ")) : "Nobody's Paradox changed."} Undo any mage who worked overt magick this week.</p></div>` });
}

export function openOptionalRules() { return new OptionalRulesApp().render({ force: true }); }

export function registerOptionalRules() {
  game.settings.register("mta20", "optionalRules", { scope: "world", config: false, type: Object, default: {} });
  game.settings.registerMenu("mta20", "optionalRulesMenu", {
    name: "Optional rules", label: "Optional rules", icon: "fa-solid fa-scale-balanced", type: OptionalRulesApp, restricted: true,
    hint: "Every optional rule in the Mage 20th books (core, Sorcerer, Victorian Age, Book of Secrets, How Do You DO That?, Gods & Monsters), all off until you turn them on. Players see the rules in play with /optional."
  });
  Hooks.on("canvasReady", () => stavedReminder());
  Hooks.on("chatMessage", (log, message) => {
    const text = String(message).replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").trim();
    if (/^\/paradox[- ]?week\b/i.test(text)) { paradoxWeek(); return false; }
    if (!/^\/(optional|optional-rules|rules-in-play)\b/i.test(text)) return true;
    openOptionalRules();
    return false;
  });
}
