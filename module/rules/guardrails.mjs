/**
 * Rules guardrails: the system checks what an AI proposes against the rules it knows, so improvised Effects and the
 * co-GM's rulings can't drift from the book unnoticed.
 *  - Difficulties are worked out again by the system: magick from the highest Sphere, the style, the modifiers and
 *    Quintessence (magickDifficulty, M20 pp. 501-503), plus the over-10 extras (overTenExtra); a trait roll from the
 *    standard difficulty (6, or what the rules fix for the trait) and the circumstances named. The system's number is
 *    the one used; when the AI said another, a short note says so.
 *  - Sphere fit: a small, conservative table of what an Effect's words need (healing needs Life, teleporting
 *    Correspondence 3...). Mismatches are flagged for the Storyteller, never changed.
 *  - Citations: a ruling shows its source (a Mage Reference section, or a book and page), or is labelled a Judgement
 *    call; questions the book leaves to the Storyteller (coincidental or vulgar, witnesses, what's plausible) are
 *    flagged as the Storyteller's call.
 * Pure functions (no Foundry documents), so dev/rules-test.mjs checks them in plain Node.
 */
import { MTA } from "../config.mjs";
import { magickDifficulty } from "../dice/rolls.mjs";
import { overTenExtra } from "../dice/pool.mjs";
import { isVictorian } from "../era.mjs";
import { t } from "../i18n.mjs";

const esc = s => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const signed = n => `${n >= 0 ? "+" : "−"}${Math.abs(n)}`;
const sphereName = k => MTA.sphereLabels?.[k] ?? k;
/** A number the AI gave, or null when it gave none. */
const claimedNumber = v => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Math.round(Number(v)));

/* -------------------------------------------- */
/*  Difficulties                                */
/* -------------------------------------------- */

/**
 * Sphere levels with every Sphere: from the AI's list [{ sphere, rank }] (a listed Sphere counts at least 1, as the
 * translator reads it) or an object { forces: 3 }.
 */
export function sphereLevels(spheres) {
  const lv = Object.fromEntries(MTA.spheres.map(k => [k, 0]));
  if (Array.isArray(spheres)) {
    for (const x of spheres) if (x?.sphere in lv) lv[x.sphere] = Math.max(lv[x.sphere], Math.max(1, Math.min(5, Math.floor(Number(x.rank) || 0))));
  } else for (const [k, v] of Object.entries(spheres ?? {})) if (k in lv) lv[k] = Math.max(0, Math.min(5, Math.floor(Number(v) || 0)));
  return lv;
}

/** A casting style in words, in this world's era ("vulgar"; Victorian "Uncanny"). */
export function styleWord(style) {
  const s = ["coincidental", "vulgar", "witnessed"].includes(style) ? style : "coincidental";
  return t(`MTA20.Guard.Style.${isVictorian() ? `Victorian.${s}` : s}`);
}

/**
 * The difficulty of a casting by the rules, checked against the one the AI said.
 * @param {object} o
 * @param {Array|object} o.spheres  the Effect's Spheres ([{ sphere, rank }] or { forces: 3 })
 * @param {string} o.style          coincidental | vulgar | witnessed
 * @param {number} [o.mods]         the difficulty modifiers (capped at ±3)
 * @param {number} [o.quintessence] Quintessence spent
 * @param {number} [o.boost]        a focusing act of violence
 * @param {number|null} [o.claimed] the difficulty the AI said, if it said one
 * @returns {{diff, base, capped, highest, lead, levels, extra, claimed, differs, why, note}}
 */
export function checkMagickDifficulty({ spheres, style = "coincidental", mods = 0, quintessence = 0, boost = 0, claimed = null } = {}) {
  const levels = sphereLevels(spheres);
  const highest = Math.max(0, ...Object.values(levels));
  const lead = highest > 0 ? MTA.spheres.find(k => levels[k] === highest) : null;
  const q = Math.max(0, Math.floor(Number(quintessence) || 0));
  const md = magickDifficulty({ highest, style, mods: Number(mods) || 0, quintessence: q, boost: Number(boost) || 0 });
  // What the Quintessence actually took off (no more than 3 below the base, never below 3).
  const qOff = Math.max(0, (md.base + md.capped) - Math.max(md.base + md.capped - q, md.base - 3, 3));
  const extra = overTenExtra(md.diff);
  const parts = [lead ? `${sphereName(lead)} ${highest}` : t("MTA20.Guard.Why.NoSphere"), styleWord(style)];
  if (md.capped) parts.push(t("MTA20.Guard.Why.Mods", { mods: signed(md.capped) }));
  if (qOff) parts.push(t(qOff < q ? "MTA20.Guard.Why.QuintessencePart" : "MTA20.Guard.Why.Quintessence", { n: qOff, spent: q }));
  if (extra) parts.push(t(extra > 1 ? "MTA20.Guard.Why.OverTenOther" : "MTA20.Guard.Why.OverTenOne", { n: extra }));
  const ai = claimedNumber(claimed);
  const differs = ai !== null && ai !== md.diff;
  const why = parts.join(", ");
  return { ...md, highest, lead, levels, extra, claimed: ai, differs, why, note: differs ? t("MTA20.Guard.DiffNote", { ai, diff: md.diff, why }) : "" };
}

/**
 * The difficulty the rules set for a trait roll before circumstances: 8 for Destiny and Past Lives (M20 pp. 312, 320),
 * 7 for Requisitions (requisitioning, M20 p. 302), otherwise the standard 6 (M20 p. 386). names: the traits' names or keys.
 */
export function standardTraitDifficulty(names = []) {
  const list = (Array.isArray(names) ? names : [names]).map(n => String(n ?? ""));
  if (list.some(n => /destiny|past\s*lives/i.test(n))) return { diff: 8, why: t("MTA20.Guard.Why.Destiny") };
  if (list.some(n => /requisition/i.test(n))) return { diff: 7, why: t("MTA20.Guard.Why.Requisitions") };
  return { diff: 6, why: t("MTA20.Guard.Why.Standard") };
}

/**
 * A trait roll's difficulty by the rules: the standard difficulty plus the circumstances named (each −3 to +3,
 * M20 p. 386), never below 2; over 10 each point asks for one more success. Checked against the AI's number.
 * @param {object} o  { traits: names, modifiers: [{ label, value }], claimed }
 */
export function checkTraitDifficulty({ traits = [], modifiers = [], claimed = null } = {}) {
  const base = standardTraitDifficulty(traits);
  const mods = (Array.isArray(modifiers) ? modifiers : []).map(m => ({ label: String(m?.label ?? "").trim() || t("MTA20.Guard.Why.Circumstance"),
    value: Math.max(-3, Math.min(3, Math.round(Number(m?.value) || 0))) })).filter(m => m.value);
  const diff = Math.max(2, base.diff + mods.reduce((n, m) => n + m.value, 0));
  const extra = overTenExtra(diff);
  const ai = claimedNumber(claimed);
  const differs = ai !== null && ai !== diff;
  const parts = [base.why, ...mods.map(m => `${m.label} ${signed(m.value)}`)];
  if (differs && !mods.length) parts.push(t("MTA20.Guard.Why.NoneNamed"));
  if (extra) parts.push(t(extra > 1 ? "MTA20.Guard.Why.OverTenOther" : "MTA20.Guard.Why.OverTenOne", { n: extra }));
  const why = parts.join(", ");
  return { diff, base: base.diff, mods, extra, claimed: ai, differs, why, note: differs ? t("MTA20.Guard.DiffNote", { ai, diff, why }) : "" };
}

/* -------------------------------------------- */
/*  Sphere and Effect fit                       */
/* -------------------------------------------- */

/**
 * What an Effect's words need, from the Sphere ladders (MTA.sphereRanks, ai/knowledge-data.mjs). Small and
 * conservative on purpose: each pattern names a plain case, and a rule only asks for the lowest rank that could do it,
 * so a flag means something is clearly missing. A false alarm is worse than a miss. unless: words that make it
 * something else.
 *   what: the feat's name; how: what would do it; sphere/rank: the least that does.
 */
export const FIT_RULES = [
  // Life 2 heals the mage's own body, Life 3 other people (M20 Life ●● / ●●●).
  // (Not "healing" the Gauntlet, a ward or a machine: those aren't living bodies.)
  { id: "Heal", sphere: "life", rank: 2, re: /\b(heal|heals|healed|healing)\b/i,
    unless: /\bheal\w*\s+(?:[\w'’-]+\s+){0,2}(?:gauntlet|rift|tapestry|node|breach|wards?|machines?|engines?|cars?|computers?|network)\b/i },
  // Harming a living body directly: Life 3 (M20 Life ●●●).
  { id: "Harm", sphere: "life", rank: 3, re: /\b(?:stop(?:s|ping)?\s+(?:[\w'’-]+\s+){0,2}hearts?|boil(?:s|ing)?\s+(?:[\w'’-]+\s+){0,2}blood|rot(?:s|ting)?\s+(?:[\w'’-]+\s+){0,2}flesh|break(?:s|ing)?\s+(?:[\w'’-]+\s+){0,2}bones?)\b/i },
  // Moving yourself through space: Correspondence 3 (M20 Correspondence ●●●).
  { id: "Teleport", sphere: "correspondence", rank: 3, re: /\b(?:teleport\w*|translocat\w*|step(?:s|ping)?\s+through\s+space)\b/i },
  // Compelling or binding a spirit: Spirit 4 (M20 Spirit ●●●●).
  { id: "SpiritBind", sphere: "spirit", rank: 4, re: /\b(?:bind\w*|compel\w*)\s+(?:[\w'’-]+\s+){0,3}(?:spirits?|umbrood)\b/i },
  // Calling, contacting or speaking with spirits: Spirit 2 (M20 Spirit ●●).
  { id: "Spirit", sphere: "spirit", rank: 2, re: /\b(?:summon\w*|contact\w*|commun(?:e|es|ing)\s+with|speak(?:s|ing)?\s+(?:to|with)|talk(?:s|ing)?\s+(?:to|with)|call(?:s|ing)?\s+(?:up|forth|on|upon))\s+(?:[\w'’-]+\s+){0,3}(?:spirits?|umbrood|naturae)\b/i },
  // Reading thoughts: Mind 2 (M20 Mind ●●).
  { id: "MindRead", sphere: "mind", rank: 2, re: /\b(?:read(?:s|ing)?\s+(?:[\w'’-]+\s+){0,2}(?:minds?|thoughts)|telepath\w*)\b/i },
  // Commanding another's mind: Mind 4 (M20 Mind ●●●●).
  { id: "MindControl", sphere: "mind", rank: 4, re: /\b(?:mind[- ]control\w*|control(?:s|ling)?\s+(?:[\w'’-]+\s+){0,2}minds?|dominat\w+\s+(?:[\w'’-]+\s+){0,2}(?:minds?|will))\b/i },
  // Changing one material into another: Matter 2 at least (M20 p. 518, Matter ●● Basic Transmutation; MTA.sphereRanks agrees).
  { id: "Matter", sphere: "matter", rank: 2, re: /\b(?:transmut\w*|turn(?:s|ing)?\s+(?:[\w'’-]+\s+){0,4}into\s+(?:[\w'’-]+\s+)?(?:stone|gold|lead|glass|iron|steel|sand|dust|silver|copper|chalk))\b/i },
  // Fire, lightning, electricity, kinetic force: Forces 2 to control what's there (M20 Forces ●●).
  { id: "Forces", sphere: "forces", rank: 2, re: /\b(?:fireballs?|electrocut\w*|kinetic\s+(?:force|energy|blow|shield)|(?:hurl\w*|throw\w*|shoot\w*|conjur\w*|summon\w*|call\w*|creat(?:e|es|ed|ing)|ignit\w*|unleash\w*|launch\w*|blast\w*|cast(?:s|ing)?)\s+(?:[\w'’-]+\s+){0,3}(?:fire|flames?|lightning|electricity)(?![\w-]|\s+(?:spirits?|elementals?|umbrood))|set(?:s|ting)?\s+(?:[\w'’-]+\s+){0,3}(?:ablaze|alight|on\s+fire))\b/i },
  // Seeing the past or the future: Time 2 (M20 Time ●●).
  { id: "Time", sphere: "time", rank: 2, re: /\b(?:(?:see|sees|seeing|glimps\w*|look(?:s|ing)?|peer(?:s|ing)?|view\w*)\s+(?:into\s+)?(?:the|its|his|her|their|my|our)\s+(?:[\w'’-]+\s+)?(?:past|future)|postcogni\w*|precogni\w*|foresee\w*|foretell\w*)\b/i },
  // Making something from nothing: Prime 2 with the Sphere of what is made (M20 p. 520, Prime ●● Fuel Pattern; MTA.sphereRanks agrees).
  { id: "Prime", sphere: "prime", rank: 2, re: /\b(?:from|out\s+of)\s+(?:thin\s+air|nothing(?:ness)?|nowhere)\b/i }
];

/**
 * Flags for an Effect whose Spheres don't fit its words: [{ id, sphere, rank, have, text }], one per Sphere (the
 * highest need). Only flags; the Spheres are the Storyteller's to change.
 * @param {string} text            what the Effect does (the player's words and the AI's summary)
 * @param {Array|object} spheres   its Spheres ([{ sphere, rank }] or { life: 2 })
 */
export function effectFitFlags(text, spheres) {
  const lv = sphereLevels(spheres);
  const s = String(text ?? "");
  const need = new Map();
  for (const r of FIT_RULES) {
    if (!r.re.test(s) || r.unless?.test(s) || lv[r.sphere] >= r.rank) continue;
    const prev = need.get(r.sphere);
    if (!prev || r.rank > prev.rank) need.set(r.sphere, r);
  }
  return [...need.values()].map(r => {
    const have = lv[r.sphere], data = { what: t(`MTA20.Guard.Fit.${r.id}.What`), how: t(`MTA20.Guard.Fit.${r.id}.How`), sphere: sphereName(r.sphere), rank: r.rank, have };
    return { id: r.id, sphere: r.sphere, rank: r.rank, have, text: t(have ? "MTA20.Guard.Fit.Low" : "MTA20.Guard.Fit.None", data) };
  });
}

/* -------------------------------------------- */
/*  Rulings and their sources                   */
/* -------------------------------------------- */

/** A question the book leaves to the Storyteller: is it coincidental or vulgar, do witnesses count, is it plausible. */
const STORYTELLER_QUESTION = /\b(?:is\s+(?:it|this|that)\b[^?]{0,60}\b(?:coincidental|vulgar|plausible|believable)|(?:coincidental|vulgar)\s+or\s+(?:coincidental|vulgar)|witness(?:es)?\s+count|count\s+as\s+(?:a\s+)?witness\w*|plausib\w+|believab\w+)/i;
/** Topics the book leaves to the Storyteller; a ruling on one with no source is theirs to make. */
const STORYTELLER_TOPIC = /\b(?:coincidental|vulgar|witness\w*|plausib\w+|believab\w+)\b/i;

/**
 * How a ruling shows: its source when it has one; "Judgement call" when it has none (the AI's opinion); the
 * Storyteller's call when the book leaves it to them (flagged by the AI, or a question of that kind).
 * @param {{question?, ruling?, source?, storyteller_call?}} r
 * @returns {{kind: "cited"|"judgement"|"storyteller", label: string, source: string}}
 */
export function rulingLabel(r = {}) {
  const source = String(r.source ?? "").trim();
  const asked = `${r.question ?? ""} ${r.ruling ?? ""}`;
  if (r.storyteller_call || STORYTELLER_QUESTION.test(asked) || (!source && STORYTELLER_TOPIC.test(asked)))
    return { kind: "storyteller", label: t("MTA20.Guard.Ruling.StorytellerCall"), source };
  return source ? { kind: "cited", label: t("MTA20.Guard.Ruling.Source", { source }), source } : { kind: "judgement", label: t("MTA20.Guard.Ruling.JudgementCall"), source: "" };
}

/** A ruling as a card (the Co-GM window, a whisper to the Storyteller). */
export function rulingHtml(r = {}) {
  const l = rulingLabel(r);
  const icon = { cited: "fa-book", judgement: "fa-scale-unbalanced", storyteller: "fa-user-tie" }[l.kind];
  const tail = l.kind === "judgement" ? ` <small>${esc(t("MTA20.Guard.Ruling.JudgementHint"))}</small>`
    : l.kind === "storyteller" ? ` <small>${esc(t("MTA20.Guard.Ruling.StorytellerHint"))}</small>${l.source ? ` <small>${esc(t("MTA20.Guard.Ruling.Source", { source: l.source }))}</small>` : ""}` : "";
  return `<div class="mta-ruling ${l.kind}">${r.question ? `<div class="mta-ruling-q"><i class="fa-solid fa-scale-balanced"></i> ${esc(r.question)}</div>` : ""}`
    + `<p>${l.kind === "storyteller" ? `<b>${esc(t("MTA20.Guard.Ruling.View"))}</b> ` : ""}${esc(r.ruling ?? "")}</p>`
    + `<p class="mta-ruling-src"><i class="fa-solid ${icon}"></i> <b>${esc(l.label)}</b>${tail}</p></div>`;
}

/** The source line for a difficulty the co-GM set: its source, or "Judgement call". */
export function difficultySource(source) {
  const s = String(source ?? "").trim();
  return s ? { cited: true, label: t("MTA20.Guard.Ruling.Source", { source: s }) } : { cited: false, label: t("MTA20.Guard.Ruling.JudgementCall") };
}
