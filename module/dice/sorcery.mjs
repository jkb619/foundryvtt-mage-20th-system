/**
 * Sorcerers' Numina (M20 Sorcerer): casting hedge-magic spells and rituals, using psychic phenomena, hanging spells.
 * No Arete, Spheres or Paradox. Path magic: 1 Willpower; roll casting Attribute + the Path's Ability at the spell's
 * level + 4; buy Aspects with successes (1 per dot); Sleeper witnesses take successes away; a botch brings the Path's
 * Price of Failure. Psychic phenomena: 1 Willpower; roll Willpower at level + 3.
 */
import { MTA } from "../config.mjs";
import { rollPool, overTenExtra } from "./pool.mjs";
import { aiReady, generateStructured, usageText } from "../ai/providers.mjs";
import { isVictorian } from "../era.mjs";
import { hungSpellPenalty } from "./conditions.mjs";
import { t } from "../i18n.mjs";
import { ruleOn } from "../rules/optional-rules.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const S = () => MTA.sorcerer;
const simplified = () => { try { return game.settings.get("mta20", "sorcSimplifiedAspects"); } catch { return false; } };

/** The Path's Ability for this sorcerer: a primary Ability key, or a secondary Ability item by name. */
export function pathAbility(actor, path) {
  const want = String(path.system.ability ?? "").trim();
  const k = String(want ?? "").toLowerCase().replace(/\s+/g, "");
  if (actor.system.abilities?.[k]) return { key: `ability.${k}`, label: MTA.abilityLabels[k] ?? want, value: actor.system.abilities[k].value };
  const sec = actor.items.find(i => i.type === "ability" && String(i.name ?? "").toLowerCase().replace(/\s+/g, "") === k);
  if (sec) return { key: `item.${sec.id}`, label: sec.name, value: sec.system.value };
  return { key: null, label: want || t("MTA20.Sorcery.NoAbility"), value: 0 };
}

/** The Path rating that can actually be used: capped by its Ability. */
export const usableRating = (actor, path) => Math.min(path.system.value, pathAbility(actor, path).value);

/* The rules maths of the Cast and Use windows (M20 Sorcerer printed pages), kept apart so the rules tests can check it. */

/**
 * A spell's level and the successes it needs (pp. 13-14): the level is its highest Aspect and every Aspect dot costs a
 * success. `dots` are the Aspect values as cast (with Simplified Aspects, p. 14, each Aspect used is at the Path rating
 * and costs one success). A ritual (p. 14) keeps its own level; a "successes" ritual adds the Path Ability in bonus
 * successes once one success is rolled; a "unique" ritual needs the successes it names.
 */
export function spellCost({ dots = [], simple = false, ritual = null, ability = 0 } = {}) {
  const used = dots.map(Number).filter(v => v > 0);
  const level = ritual ? num(ritual.level) : Math.max(0, ...used);
  let cost = ritual?.boost === "unique" ? Math.max(1, num(ritual.successes, 1)) : simple ? used.length : used.reduce((t, v) => t + v, 0);
  if (ritual?.boost === "successes") cost = Math.max(1, cost - num(ability));
  return { level, cost: Math.max(1, cost) };
}

/** Successes Sleeper witnesses take away (p. 15). The chart skips 11-19; the system counts them like 6-10. */
export const witnessLoss = count => S().witnesses.find(w => num(count) <= w.max)?.loss ?? 0;

/**
 * Fast casting (p. 15): a spell takes a turn per level (p. 12) and each turn shaved off is +1 difficulty, down to a
 * single turn, so a level-3 spell can shave two turns at most. { fast: the turns actually shaved, turns: the casting time }.
 */
export function fastCasting(level, asked = 0) {
  const fast = Math.max(0, Math.min(num(asked), num(level) - 1));
  return { fast, turns: Math.max(1, num(level) - fast) };
}

/**
 * A Path roll's difficulty (pp. 8, 12, 15): level + 4 (or the ritual's own), +1 per turn saved, +1 per two hung spells,
 * other modifiers, -1 per two Quintessence, never below 3. The hung-spell penalty is the one every roll of the sorcerer
 * takes (dice/conditions.mjs, hungSpellPenalty), so trait rolls and attacks carry it too.
 */
export function pathDifficulty({ level = 0, base = 0, fast = 0, hung = 0, mod = 0, quint = 0 } = {}) {
  const b = num(base) || num(level) + S().pathDifficulty;
  return { base: b, diff: Math.max(S().floor, b + num(fast) + hungSpellPenalty(hung) + num(mod) - Math.floor(num(quint) / 2)) };
}

/**
 * Hanging a spell or ritual (p. 15) needs at least one point of Quintessence or a dram of Tass, and spends it, on top of
 * what is spent to lower the difficulty. held: what the sorcerer has; spent: the points put against the difficulty.
 * { ok, spend: everything the casting takes, forDifficulty: the points that can still go against the difficulty }.
 */
export function hangQuintessence({ held = 0, spent = 0, hang = false } = {}) {
  const have = Math.max(0, num(held)), need = hang ? 1 : 0;
  const forDifficulty = Math.max(0, Math.min(num(spent), have - need));
  return { ok: have >= need, spend: forDifficulty + (have >= need ? need : 0), forDifficulty };
}

/**
 * Can this ritual be performed with this Path rating (p. 14)? A ritual at or below the rating can; a "one rank higher"
 * ritual may be one level above it (its Aspects go to the rating + 1); nothing more than one level above can.
 * { ok, why: "" | "above" (above the rating, not a one-rank-higher ritual) | "farAbove" (more than one level above) }.
 */
export function ritualCastable({ level = 1, rating = 0, boost = "unique" } = {}) {
  const l = num(level), r = num(rating);
  if (l <= r) return { ok: true, why: "" };
  if (l > r + 1) return { ok: false, why: "farAbove" };
  return boost === "rank" ? { ok: true, why: "" } : { ok: false, why: "above" };
}

/** Willpower for a casting (pp. 12, 15, 38): 1, or 1 per level for Maelstroms; +1 to hang it; +1 spent for an automatic success. */
export const castingWillpower = ({ level = 0, wpPerLevel = false, hang = false, extraWp = false } = {}) =>
  (wpPerLevel ? Math.max(1, num(level)) : 1) + (hang ? 1 : 0) + (extraWp ? 1 : 0);

/** The highest level of a phenomenon that can be used (p. 54): its rating, capped at half permanent Willpower, rounded down. */
export const phenomenonCap = (rating, willpower) => Math.max(0, Math.min(num(rating), Math.floor(num(willpower) / 2)));

/** A phenomenon's difficulty (pp. 8, 54, 15): level + 3, +1 per two hung spells (they weigh on all rolls), never below 3. */
export const phenomenonDifficulty = ({ level = 1, hung = 0, mod = 0 } = {}) =>
  Math.max(S().floor, num(level) + S().psychicDifficulty + hungSpellPenalty(hung) + num(mod));

const witnessOptions = () => S().witnesses.map((w, i) => `<option value="${i}">${w.loss ? t(w.loss > 1 ? "MTA20.Sorcery.WitnessLossOther" : "MTA20.Sorcery.WitnessLossOne", { label: esc(w.label), n: w.loss }) : esc(w.label)}</option>`).join("");
/** The "Sorcerer" badge at the head of the sorcery windows and cards. */
const badge = () => `<span class="mta-sorc-badge">${t("MTA20.Sorcery.Badge")}</span>`;
/** "1 success" / "3 successes". */
const successesText = n => t(n === 1 ? "MTA20.Sorcery.Ritual.SuccessesOne" : "MTA20.Sorcery.Ritual.SuccessesOther", { n });
const hasQuintPath = actor => actor.items.some(i => i.type === "path" && /quintessence/i.test(i.name) && i.system.value > 0);

/** The Aspects a Path uses: its general Aspects (or all of them) and its own. */
function aspectsOf(path) {
  const general = (path.system.aspects?.length ? path.system.aspects : Object.keys(S().aspects)).filter(k => S().aspects[k]);
  return [
    ...general.map(k => ({ key: k, label: S().aspects[k].label, scale: S().aspects[k].scale, note: S().aspects[k].note ?? "" })),
    ...(path.system.special ?? []).filter(a => a.name).map((a, i) => ({ key: `special${i}`, label: a.name, scale: a.scale ?? [], note: "" }))
  ];
}

/** The Path's dots for the Cast window's hover, known ones marked. */
function pathTip(path, rating) {
  const levels = path.system.levels ?? [];
  return `<div class="mta-sphere-tip"><b>${esc(path.name)}</b><ol>${levels.map((t, i) => `<li class="${i < rating ? "known" : ""}"><b>${"\u25CF".repeat(i + 1)}</b> ${esc(t)}</li>`).join("")}</ol>${path.system.failure ? `<p>${t("MTA20.Sorcery.PriceOfFailure", { text: esc(path.system.failure) })}</p>` : ""}</div>`;
}

/** An Aspect's whole scale, for its hover. */
const aspectTip = a => `<div class="mta-sphere-tip"><b>${esc(a.label)}</b><ol>${a.scale.map((t, i) => `<li><b>${i + 1}</b> ${esc(t)}</li>`).join("")}</ol>${a.note ? `<small>${esc(a.note)}</small>` : ""}</div>`;

function aspectRows(aspects, cap, simple) {
  return aspects.map(a => simple
    ? `<label class="mta-check mta-aspect" data-tooltip="${esc(a.scale[cap - 1] ?? "")}"><input type="checkbox" name="aspect.${a.key}"/><span>${esc(a.label)}</span></label>`
    : `<label class="mta-aspect" data-tooltip-html="${esc(aspectTip(a))}" data-tooltip-direction="LEFT"><span>${esc(a.label)}</span><select name="aspect.${a.key}"><option value="0">—</option>${
        Array.from({ length: cap }, (_, i) => `<option value="${i + 1}">${i + 1}: ${esc(a.scale[i] ?? "")}</option>`).join("")}</select></label>`).join("");
}

/* The spell translator: a description in words → the cheapest Aspect dots that do it, checked against the Path rating. */
const SUGGEST_TASK = `You translate a Mage: The Ascension 20th (M20 Sorcerer) hedge-magic spell, described in plain words, into Aspect dots.
Rules: the spell's level is its highest Aspect; it can't be above the caster's usable Path rating. Each Aspect dot costs one success.
Choose the CHEAPEST set of Aspects that does what is described, using each Aspect's scale exactly. Leave an Aspect at 0 unless the description needs it.
If the effect needs more than the rating allows, set level_needed to the level it really needs and say what a weaker version within the rating would do.
If the Path can't do this kind of thing at all (wrong Path), set fits false and name a better Path in other_path.
Use only the Aspect keys you are given. Keep every "why" to one short phrase. Don't invent rules.
name: a short evocative name for this spell (2-4 words), as the caster might call it.`;
const SUGGEST_SCHEMA = { type: "object", additionalProperties: false, required: ["name", "fits", "aspects", "level_needed", "note", "other_path"], properties: {
  name: { type: "string" }, fits: { type: "boolean" }, level_needed: { type: "integer" }, note: { type: "string" }, other_path: { type: "string" },
  aspects: { type: "array", items: { type: "object", additionalProperties: false, required: ["key", "dots", "why"], properties: {
    key: { type: "string" }, dots: { type: "integer" }, why: { type: "string" } } } } } };

async function suggestAspects({ actor, path, ritual, aspects, rating, cap, simple, intent, pool }) {
  // The AI side stays English: the general Aspects' English labels, scales and notes where there are any.
  const lines = aspects.map(a => {
    const en = MTA.en?.sorcerer?.aspects?.[a.key];
    const label = en?.label ?? a.label, scale = en?.scale ?? a.scale, note = en ? (en.note ?? "") : a.note;
    return `- ${a.key} (${label}): ${scale.map((s, i) => `${i + 1}=${s}`).join("; ")}${note ? ` [${note}]` : ""}`;
  });
  const prompt = [`Path: ${path.name} (usable rating ${rating}; Aspects can go up to ${cap})`,
    path.system.levels?.length ? `What each level of ${path.name} can do: ${path.system.levels.map((t, i) => `${i + 1}: ${t}`).join(" | ")}` : "",
    ritual ? `Ritual: ${ritual.name} (level ${ritual.system.level}): ${ritual.system.effect ?? ""}` : "",
    simple ? `Simplified Aspects are on: every Aspect used is at ${cap}, so just mark which Aspects are needed (dots = ${cap}).` : "",
    `Caster: ${actor.name}, ${pool} dice.`, `Aspects:\n${lines.join("\n")}`, `The player wants: ${intent}`].filter(Boolean).join("\n\n");
  const res = await generateStructured({ system: [SUGGEST_TASK], name: "sorcery_aspects", schema: SUGGEST_SCHEMA, maxTokens: 800, light: true, prompt });
  const d = res.data ?? {};
  const known = new Map(aspects.map(a => [a.key, a]));
  const picks = (d.aspects ?? []).filter(x => known.has(x.key) && x.dots > 0).map(x => ({ ...x, dots: Math.min(5, Math.max(1, Math.round(x.dots))), label: known.get(x.key).label }));
  const wanted = Math.max(num(d.level_needed), 0, ...picks.map(p => p.dots));
  return { name: String(d.name ?? "").slice(0, 60), fits: d.fits !== false, picks, dots: Object.fromEntries(picks.map(p => [p.key, p.dots])), wanted, note: d.note ?? "", other: d.other_path ?? "", usage: usageText(res) };
}

function suggestionHtml(s, path, cap) {
  const rows = s.picks.map(p => `<li><b>${esc(p.label)} ${Math.min(cap, p.dots)}</b>${p.dots > cap ? ` <em>${t("MTA20.Sorcery.Suggest.Wanted", { n: p.dots })}</em>` : ""}: ${esc(p.why)}</li>`).join("");
  const over = s.wanted > cap ? `<p class="mta-warn">${t("MTA20.Sorcery.Suggest.TooStrong", { wanted: s.wanted, path: esc(path.name), cap })}</p>` : "";
  const wrong = !s.fits ? `<p class="mta-warn">${s.other ? t("MTA20.Sorcery.Suggest.WrongPathTry", { path: esc(path.name), other: esc(s.other) }) : t("MTA20.Sorcery.Suggest.WrongPath", { path: esc(path.name) })}</p>` : "";
  return `${wrong}${over}${rows ? `<ul class="mta-sorc-why">${rows}</ul>` : ""}${s.note ? `<p class="mta-hint">${esc(s.note)}</p>` : ""}<p class="mta-hint">${t("MTA20.Sorcery.Suggest.ChangeIt")}${s.usage ? ` <small>${esc(s.usage)}</small>` : ""}</p>`;
}

/**
 * The Cast window for a spell (or, with `ritual`, a ritual) of a Path. Resolves with the form, or null if cancelled.
 */
async function castDialog(actor, path, { ritual = null, preset = null, store = null } = {}) {
  const ab = pathAbility(actor, path);
  const attrKey = actor.system.casting?.attribute || "intelligence";
  const attr = { label: MTA.attributeLabels[attrKey] ?? attrKey, value: actor.system.attributes?.[attrKey]?.value ?? 0 };
  const rating = usableRating(actor, path);
  const boost = ritual?.system.boost ?? null;
  const cap = Math.min(5, boost === "rank" ? rating + 1 : rating);
  // Simplified Aspects (optional, p. 14): every Aspect used is at the full rating, rituals included (a "one rank higher"
  // ritual's at the rating + 1), and costs one success.
  const simple = simplified();
  const aspects = boost === "unique" ? [] : aspectsOf(path);
  const hung = actor.system.hung?.length ?? 0;
  const quint = actor.system.quintessence ?? 0;
  const title = ritual ? t("MTA20.Sorcery.Cast.TitleRitual", { ritual: ritual.name, path: path.name, level: ritual.system.level })
    : store ? t("MTA20.Sorcery.Cast.TitleStore", { path: path.name, object: store.object }) : t("MTA20.Sorcery.Cast.TitleSpell", { path: path.name });
  const content = `<form class="mta-roll-form mta-sorc-cast">
    <p class="mta-dialog-lead">${badge()} <b>${esc(attr.label)} (${attr.value}) + ${esc(ab.label)} (${ab.value})</b> · <span data-tooltip-html="${esc(pathTip(path, rating))}" data-tooltip-direction="UP" class="mta-sorc-tip">${esc(path.name)} ${rating}</span>${rating < path.system.value ? ` <em>${t("MTA20.Sorcery.Cast.CappedBy", { ability: esc(ab.label) })}</em>` : ""}</p>
    ${ritual ? `<p class="mta-hint">${esc(ritual.system.effect || "")}${ritual.system.time ? ` · ${esc(ritual.system.time)}` : ""} · ${esc(S().ritualBoosts[boost] ?? "")}</p>` : ""}
    ${aspects.length ? `<fieldset class="mta-fieldset mta-sorc-describe"><legend>${t("MTA20.Sorcery.Cast.Describe")}</legend>
      <textarea name="intent" rows="2" placeholder="${esc(t("MTA20.Sorcery.Cast.DescribePlaceholder"))}">${esc(preset?.intent ?? "")}</textarea>
      ${aiReady() ? `<button type="button" class="mta-ai" data-suggest><i class="fa-solid fa-wand-magic-sparkles"></i> ${t("MTA20.Sorcery.Cast.SuggestButton")}</button>`
        : (await import("../tiers.mjs")).tierAllows("ai") ? `<p class="mta-hint">${t("MTA20.Sorcery.Cast.NoAi")}</p>` : ""}
      ${ritual ? "" : `<button type="button" data-save-spell data-tooltip="${esc(t("MTA20.Sorcery.Cast.SaveSpellTip"))}"><i class="fa-solid fa-bookmark"></i> ${t(preset ? "MTA20.Sorcery.Cast.UpdateSpell" : "MTA20.Sorcery.Cast.SaveSpell")}</button>`}
      <div data-suggestion></div></fieldset>` : ""}
    ${aspects.length ? `<fieldset class="mta-fieldset"><legend>${t(simple ? "MTA20.Sorcery.Cast.AspectsSimple" : "MTA20.Sorcery.Cast.AspectsDots")}</legend><div class="mta-aspect-grid">${aspectRows(aspects, cap, simple)}</div></fieldset>` : ""}
    <div class="mta-form-row">
      ${ritual || !ruleOn("hedge-fast-casting") ? "" : `<label data-tooltip="${esc(t("MTA20.Sorcery.Cast.TurnsSavedTip"))}">${t("MTA20.Sorcery.Cast.TurnsSaved")} <input type="number" name="fast" value="0" min="0" max="4"/></label>`}
      ${ruleOn("hedge-witness-penalty") ? `<label data-tooltip="${esc(t("MTA20.Sorcery.Cast.WitnessesTip"))}">${t("MTA20.Sorcery.Cast.Witnesses")} <select name="witnesses">${witnessOptions()}</select></label>` : ""}
      <label data-tooltip="${esc(t("MTA20.Sorcery.Cast.DifficultyTip"))}">${t("MTA20.Sorcery.Cast.DifficultyMod")} <input type="number" name="mod" value="0" min="-5" max="5"/></label>
      <label data-tooltip="${esc(t("MTA20.Sorcery.Cast.DiceTip"))}">${t("MTA20.Sorcery.Cast.DiceMod")} <input type="number" name="dice" value="0" min="-10" max="10"/></label>
    </div>
    <div class="mta-form-row checks">
      ${ruleOn("hedge-quintessence") ? `<label class="mta-check" data-tooltip="${esc(t(hasQuintPath(actor) ? "MTA20.Sorcery.Cast.QuintTipPath" : "MTA20.Sorcery.Cast.QuintTipTass"))}"><span>${t("MTA20.Sorcery.Cast.Quint")}</span><input type="number" name="quint" value="0" min="0" max="${quint || 20}" style="width:4em"/><em>${t("MTA20.Sorcery.Cast.QuintRate")}</em></label>` : ""}
      <label class="mta-check"><input type="checkbox" name="wounds" ${actor.system.woundPenalty ? "checked" : ""}/><span>${t("MTA20.Sorcery.Cast.Wounds", { n: actor.system.woundPenalty ?? 0 })}</span></label>
      <label class="mta-check"><input type="checkbox" name="extraWp"/><span>${t("MTA20.Sorcery.Cast.ExtraWp")}</span></label>
      ${attr.value >= 4 || ab.value >= 4 || rating >= 4 ? `<label class="mta-check" data-tooltip="${esc(t("MTA20.Sorcery.Cast.SpecialtyTip"))}"><input type="checkbox" name="specialty"/><span>${t("MTA20.Sorcery.Cast.Specialty")}</span></label>` : ""}
      ${store || !ruleOn("hedge-hanging-spells") ? "" : `<label class="mta-check" data-tooltip="${esc(t("MTA20.Sorcery.Cast.HangTip"))}"><input type="checkbox" name="hang"/><span>${t("MTA20.Sorcery.Cast.Hang")}</span></label>`}
    </div>
    <div class="mta-sorc-summary" data-summary></div>
    <p class="mta-ref-links"><i class="fa-solid fa-book-open"></i> <a data-reference="sorcerer aspects">${t("MTA20.Sorcery.Cast.RefAspects")}</a> · <a data-reference="sorcerer complications">${t("MTA20.Sorcery.Cast.RefComplications")}</a></p>
  </form>`;
  const compute = f => {
    const chosen = aspects.map(a => ({ ...a, v: simple ? (f[`aspect.${a.key}`] ? cap : 0) : num(f[`aspect.${a.key}`]) })).filter(a => a.v > 0);
    const { level, cost } = spellCost({ dots: chosen.map(a => a.v), simple,
      ritual: ritual ? { level: ritual.system.level, boost, successes: ritual.system.successes } : null, ability: ab.value });
    const witnessLoss = S().witnesses[num(f.witnesses)]?.loss ?? 0;
    // Hanging takes one point of its own (p. 15): what is left can go against the difficulty.
    const hq = hangQuintessence({ held: quint, spent: f.quint, hang: !!f.hang });
    const q = hq.forDifficulty;
    // Only a spell can be fast cast, and never below one turn.
    const { fast, turns } = ritual ? { fast: 0, turns: null } : fastCasting(level, f.fast);
    const { base, diff } = pathDifficulty({ level, base: ritual?.system.difficulty, fast, hung, mod: f.mod, quint: q });
    const pool = Math.max(0, attr.value + ab.value + num(f.dice) + (f.wounds ? (actor.system.woundPenalty ?? 0) : 0));
    const wp = castingWillpower({ level, wpPerLevel: path.system.wpPerLevel, hang: f.hang, extraWp: f.extraWp });
    // Odds: each die succeeds on diff..10 and 1s cancel successes, so a die is worth about (10 - diff) / 10 successes.
    const expected = Math.max(0, pool * (10 - Math.min(10, diff)) / 10) + (f.extraWp ? 1 : 0);
    const intent = String(f.intent ?? "").trim().slice(0, 500);
    return { chosen, level, cost, witnessLoss, needed: cost + witnessLoss, q, hangOk: hq.ok, base, diff, pool, wp, turns, expected, intent, hang: !!f.hang, extraWp: !!f.extraWp, specialty: !!f.specialty, mod: num(f.mod), fast };
  };
  /** Power check: a spell that can't succeed, or is unlikely to, with ways to make it fit. */
  const fitWarning = c => {
    if (!c.level || ritual) return "";
    const maxRoll = c.pool + (c.extraWp ? 1 : 0);
    const fixes = t("MTA20.Sorcery.Cast.Fixes", { path: esc(path.name) });
    if (c.needed > maxRoll) return `<p class="mta-warn">${t("MTA20.Sorcery.Cast.OutOfReach", { n: c.needed, dice: maxRoll, fixes })}</p>`;
    if (c.needed > c.expected + 0.5) return `<p class="mta-warn">${t("MTA20.Sorcery.Cast.LongShot", { expected: c.expected.toFixed(1), n: c.needed, fixes })}</p>`;
    return "";
  };
  const { DialogV2 } = foundry.applications.api;
  const r = await DialogV2.wait({
    window: { title, icon: "fa-solid fa-hand-sparkles" }, classes: ["mta20", "mta-dialog", "mta-sorc-dialog"], position: { width: 640 }, content, rejectClose: false,
    render: (event, dialog) => {
      const el = dialog.element, form = el.querySelector("form");
      const update = () => {
        const c = compute(new foundry.applications.ux.FormDataExtended(form).object);
        const one = c.needed === 1;
        const needed = c.witnessLoss ? t(one ? "MTA20.Sorcery.Cast.NeededWitnessesOne" : "MTA20.Sorcery.Cast.NeededWitnessesOther", { n: c.needed, cost: c.cost, loss: c.witnessLoss })
          : t(one ? "MTA20.Sorcery.Cast.NeededOne" : "MTA20.Sorcery.Cast.NeededOther", { n: c.needed });
        const diffText = c.diff !== c.base ? t("MTA20.Sorcery.Cast.DifficultyBase", { diff: c.diff, base: c.base }) : t("MTA20.Sorcery.Cast.Difficulty", { diff: c.diff });
        el.querySelector("[data-summary]").innerHTML = `<p>${t("MTA20.Sorcery.Cast.Level", { level: c.level || "—" })} · ${needed}
          · ${diffText} · ${t("MTA20.Sorcery.Cast.Dice", { n: c.pool })} · ${t("MTA20.Sorcery.Cast.Willpower", { n: c.wp })}
          · ${ritual ? esc(ritual.system.time || t("MTA20.Sorcery.Cast.Minutes", { n: ritual.system.level * 10 })) : t(c.turns === 1 ? "MTA20.Sorcery.Cast.TurnOne" : "MTA20.Sorcery.Cast.TurnOther", { n: c.turns })}</p>
          ${c.diff > 10 ? `<p class="mta-warn">${t(c.diff - 10 > 1 ? "MTA20.Sorcery.Cast.Above10Other" : "MTA20.Sorcery.Cast.Above10One", { n: overTenExtra(c.diff) })}</p>` : ""}
          ${!ritual && c.level === 0 ? `<p class="mta-warn">${t("MTA20.Sorcery.Cast.ChooseAspect")}</p>` : ""}${fitWarning(c)}
          ${c.hang && !c.hangOk ? `<p class="mta-warn">${t("MTA20.Sorcery.Warn.HangNoQuint", { name: esc(actor.name) })}</p>` : ""}`;
      };
      let suggestedName = preset?.name ?? "";
      if (preset?.dots) for (const a of aspects) {
        const field = form.elements[`aspect.${a.key}`]; const want = preset.dots[a.key] ?? 0;
        if (field) { if (simple) field.checked = want > 0; else field.value = String(Math.min(cap, want)); }
      }
      el.addEventListener("change", update); el.addEventListener("input", update); update();
      el.querySelector("[data-save-spell]")?.addEventListener("click", async () => {
        const f = new foundry.applications.ux.FormDataExtended(form).object;
        const dots = Object.fromEntries(aspects.map(a => [a.key, simple ? (f[`aspect.${a.key}`] ? cap : 0) : num(f[`aspect.${a.key}`])]).filter(([, v]) => v > 0));
        if (!Object.keys(dots).length) return ui.notifications.warn(t("MTA20.Sorcery.Cast.ChooseAspectToSave"));
        const intent = String(f.intent ?? "").trim();
        const name = await foundry.applications.api.DialogV2.prompt({ window: { title: "MTA20.Sorcery.Cast.NameTitle" }, classes: ["mta20", "mta-dialog"],
          content: `<label>${t("MTA20.Common.Name")} <input type="text" name="name" value="${esc(suggestedName || intent.split(/[.,;]/)[0].slice(0, 40) || t("MTA20.Sorcery.Cast.DefaultSpellName", { path: path.name }))}" autofocus/></label>`,
          ok: { label: "MTA20.Common.Save", callback: (e, b) => b.form.elements.name.value.trim() }, rejectClose: false });
        if (!name) return;
        await saveKnownSpell(path, { id: preset?.id, name, intent, dots });
        suggestedName = name;
        ui.notifications.info(t("MTA20.Sorcery.Cast.Saved", { name, path: path.name }));
      });
      el.querySelector("[data-suggest]")?.addEventListener("click", async ev => {
        const btn = ev.currentTarget, out = el.querySelector("[data-suggestion]");
        const intent = form.elements.intent.value.trim();
        if (!intent) { out.innerHTML = `<p class="mta-warn">${t("MTA20.Sorcery.Suggest.DescribeFirst")}</p>`; return; }
        btn.disabled = true; out.innerHTML = `<p class="mta-hint"><i class="fa-solid fa-spinner fa-spin"></i> ${t("MTA20.Sorcery.Suggest.Working")}</p>`;
        try {
          const s = await suggestAspects({ actor, path, ritual, aspects, rating, cap, simple, intent, pool: attr.value + ab.value });
          for (const a of aspects) {
            const field = form.elements[`aspect.${a.key}`];
            const want = s.dots[a.key] ?? 0;
            if (simple) field.checked = want > 0; else field.value = String(Math.min(cap, want));
          }
          update();
          if (s.name) suggestedName = s.name;
          out.innerHTML = suggestionHtml(s, path, cap);
        } catch (err) {
          console.warn("mta20 | sorcery suggest", err);
          out.innerHTML = `<p class="mta-warn">${t("MTA20.Sorcery.Suggest.Failed", { error: esc(err.message ?? err) })}</p>`;
        } finally { btn.disabled = false; }
      });
    },
    buttons: [{ action: "cast", label: ritual ? "MTA20.Sorcery.Cast.Perform" : "MTA20.Sorcery.Cast.Cast", icon: "fa-solid fa-hand-sparkles", default: true,
      callback: (event, button) => compute(new foundry.applications.ux.FormDataExtended(button.form).object) },
    { action: "cancel", label: "MTA20.Common.Cancel", icon: "fa-solid fa-xmark", callback: () => false }]
  });
  return r && typeof r === "object" ? { ...r, attr, ab, rating } : null;
}

async function payWillpower(actor, n) {
  const wp = actor.system.willpower;
  if (wp.value < n) { ui.notifications.warn(t("MTA20.Sorcery.Warn.NeedWillpower", { name: actor.name, n, have: wp.value })); return false; }
  await actor.update({ "system.willpower.value": wp.value - n });
  return true;
}

/** Cast a spell of a Path (or hang it). */
export async function castPath(actor, path, opts = {}) {
  if (!path.system.spells) return ui.notifications.info(t("MTA20.Sorcery.Warn.RitualsOnly", { path: path.name }));
  if (usableRating(actor, path) < 1) return ui.notifications.warn(t("MTA20.Sorcery.Warn.CantUse", { name: actor.name, path: path.name, ability: pathAbility(actor, path).label }));
  const c = await castDialog(actor, path, opts);
  if (!c) return null;
  if (c.level === 0) return ui.notifications.warn(t("MTA20.Sorcery.Cast.ChooseAspect"));
  if (opts.preset?.name) c.spellName = opts.preset.name;
  if (opts.store) c.store = opts.store;
  return resolveCast(actor, path, c, null);
}

/** Keep a spell (its Aspects and description) on the Path, to cast again with one click. */
export async function saveKnownSpell(path, { id = null, name, intent = "", dots = {} }) {
  const known = [...(path.system.known ?? [])].map(k => ({ ...k }));
  const entry = { id: id || foundry.utils.randomID(), name, intent, dots };
  const i = known.findIndex(k => k.id === entry.id);
  if (i >= 0) known[i] = entry; else known.push(entry);
  return path.update({ "system.known": known });
}

/** Cast a known spell: the Cast window opens with its Aspects and description filled in. */
export function castKnown(actor, path, id) {
  const preset = (path.system.known ?? []).find(k => k.id === id);
  if (!preset) return null;
  return castPath(actor, path, { preset });
}

export function forgetKnown(path, id) {
  return path.update({ "system.known": (path.system.known ?? []).filter(k => k.id !== id) });
}

/** Perform a ritual. */
export async function castRitual(actor, ritual) {
  const path = actor.items.find(i => i.type === "path" && String(i.name ?? "").toLowerCase() === String(ritual.system?.path ?? "").toLowerCase());
  if (!path) return ui.notifications.warn(ritual.system.path ? t("MTA20.Sorcery.Warn.NoPath", { name: actor.name, path: ritual.system.path }) : t("MTA20.Sorcery.Warn.NoMatchingPath", { name: actor.name }));
  const rating = usableRating(actor, path);
  const can = ritualCastable({ level: ritual.system.level, rating, boost: ritual.system.boost });
  if (!can.ok) return ui.notifications.warn(t(can.why === "farAbove" ? "MTA20.Sorcery.Warn.RitualFarAbove" : "MTA20.Sorcery.Warn.RitualTooHigh", { ritual: ritual.name, level: ritual.system.level, name: actor.name, path: path.name, rating }));
  const c = await castDialog(actor, path, { ritual });
  if (!c) return null;
  return resolveCast(actor, path, c, ritual);
}

async function resolveCast(actor, path, c, ritual) {
  // Hanging needs at least 1 Quintessence or Tass, and spends it (p. 15): refused, before anything is paid, without it.
  const hq = hangQuintessence({ held: actor.system.quintessence ?? 0, spent: c.q, hang: c.hang });
  if (!hq.ok) { ui.notifications.warn(t("MTA20.Sorcery.Warn.HangNoQuint", { name: actor.name })); return null; }
  c.q = hq.forDifficulty;
  if ((c.q > 0 || c.hang) && !hasQuintPath(actor)) ui.notifications.info(t("MTA20.Sorcery.Warn.TassInstead"));
  // Willpower first (the extra point for an automatic success is spent by the roll).
  if (!(await payWillpower(actor, c.wp - (c.extraWp ? 1 : 0)))) return null;
  if (hq.spend) await actor.update({ "system.quintessence": Math.max(0, (actor.system.quintessence ?? 0) - hq.spend) });
  const name = ritual?.name ?? (c.spellName ? t("MTA20.Sorcery.Roll.SpellName", { spell: c.spellName, path: path.name }) : path.name);
  const aspectText = c.chosen.map(a => `${a.label} ${a.v}`).join(", ");
  const notes = [aspectText, c.fast ? t(c.fast > 1 ? "MTA20.Sorcery.Roll.FastCastOther" : "MTA20.Sorcery.Roll.FastCastOne", { n: c.fast }) : "", c.witnessLoss ? t("MTA20.Sorcery.Roll.WitnessLoss", { n: c.witnessLoss }) : "",
    c.q ? t("MTA20.Sorcery.Roll.Quintessence", { n: c.q }) : "", c.hang ? t("MTA20.Sorcery.Roll.HangQuintessence") : "", c.mod ? t("MTA20.Sorcery.Roll.DifficultyMod", { mod: `${c.mod > 0 ? "+" : ""}${c.mod}` }) : ""].filter(Boolean);
  const r = await rollPool({
    actor, title: c.hang ? t("MTA20.Sorcery.Roll.Hung", { name }) : c.store ? t("MTA20.Sorcery.Roll.Stored", { name, object: c.store.object }) : name, kind: "sorcery",
    subtitle: `${ritual ? t("MTA20.Sorcery.Roll.RitualLevel", { level: ritual.system.level }) : t("MTA20.Sorcery.Roll.SpellLevel", { level: c.level })} · ${notes.join(" · ")}`,
    pool: c.pool, difficulty: c.diff, needed: c.needed, willpower: c.extraWp, specialty: !!c.specialty,
    parts: [{ label: c.attr.label, value: c.attr.value }, { label: c.ab.label, value: c.ab.value }],
    flags: { sorcery: { path: path.name, ritual: ritual?.name ?? null, level: c.level, aspects: Object.fromEntries(c.chosen.map(a => [a.label, a.v])) } }
  });
  const extra = [];
  if (c.intent) extra.push(`<p class="mta-hint"><i>${esc(c.intent)}</i></p>`);
  if (r.outcome === "botch" && path.system.failure) extra.push(`<p class="mta-paradox">${t("MTA20.Sorcery.PriceOfFailure", { text: esc(path.system.failure) })}</p>`);
  if (r.outcome === "success" && c.chosen.length) extra.push(`<p class="mta-note">${t("MTA20.Sorcery.Roll.TakesEffect", { text: esc(aspectText) })}</p>`);
  if (r.outcome === "success" && c.hang) {
    const hung = [...(actor.system.hung ?? []), { id: foundry.utils.randomID(), name, path: path.name, ritual: ritual?.id ?? "", level: c.level, successes: r.successes, note: [aspectText, c.intent].filter(Boolean).join(" · ") }];
    await actor.update({ "system.hung": hung });
    extra.push(`<p class="mta-note">${t("MTA20.Sorcery.Roll.HungNote")}</p>`);
  }
  if (r.outcome === "success" && c.store) {
    const item = await storeInObject(actor, path, c, r, name, aspectText);
    extra.push(`<p class="mta-note">${t("MTA20.Sorcery.Roll.StoredNote", { name: esc(item.name), trigger: esc(c.store.trigger || "—") })}</p>`);
  }
  if (extra.length) await appendHtml(r.message, extra.join(""));
  if (!c.hang && !c.store) playLook(actor, path.name, Math.max(1, c.level), r.outcome, r.successes, ritual ? "ritual" : "path", (ritual ?? path)?.uuid ?? "");
  // What a successful ritual leads to: Store Spell takes a spell; Alchemy and Enchantment make something. A hung ritual
  // leads to it when it is released.
  if (ritual && r.outcome === "success" && !c.hang) await ritualFollowUp(actor, path, ritual, r);
  return r;
}

async function ritualFollowUp(actor, path, ritual, roll) {
  if (/^store spell/i.test(ritual.name)) return storeSpellFollowUp(actor, path);
  if (productKind(path)) return makeProduct(actor, path, ritual, roll);
}

/**
 * Show it on the map and play its sound with the sorcery effects (apps/sorcery-fx.mjs, Hooks "mta20Sorcery"): a
 * sigil ring for hedge magic (slower, double for rituals), ripples from the head for psychic powers, in the colours
 * of the Spheres the Path looks like. "mta20Cast" still fires (marked sorcery) for listeners such as the Paradox package,
 * but the Sphere effects leave it to the sorcery effects.
 */
function playLook(actor, name, level, outcome, successes, kind = "path", item = "") {
  const key = String(name ?? "").toLowerCase();
  const looks = S().looks[key] ?? Object.entries(S().looks).find(([k]) => key.startsWith(k.split(",")[0]))?.[1] ?? ["prime"];
  const spheres = Object.fromEntries(looks.map((k, i) => [k, Math.max(1, level - i)]));
  const targets = [...game.user.targets].map(t => t.document.uuid);
  Hooks.callAll("mta20Cast", { actor, style: "coincidental", outcome, spheres, lead: looks[0], targets, successes, sorcery: kind });
  Hooks.callAll("mta20Sorcery", { actor, kind, name: String(name ?? ""), level, outcome, successes, looks, targets, item });
}

async function appendHtml(message, html) {
  const tpl = document.createElement("template");
  tpl.innerHTML = message.content;
  const slot = tpl.content.querySelector(".mta-extra") ?? tpl.content.firstElementChild;
  slot?.insertAdjacentHTML("beforeend", html);
  await message.update({ content: tpl.innerHTML });
}

/** Release a hung spell: it takes effect now, in one turn, with the successes it was rolled with. */
export async function releaseHung(actor, id) {
  const h = (actor.system.hung ?? []).find(x => x.id === id);
  if (!h) return;
  await actor.update({ "system.hung": actor.system.hung.filter(x => x.id !== id) });
  const ritual = h.ritual ? actor.items.get(h.ritual) : null;
  playLook(actor, h.path, Math.max(1, h.level), "success", h.successes, ritual ? "ritual" : "path");
  const msg = await ChatMessage.implementation.create({ speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<div class="mta-card"><h3>${badge()} ${t("MTA20.Sorcery.Release.Released", { name: esc(h.name) })}</h3><p>${t(h.successes === 1 ? "MTA20.Sorcery.Release.TextOne" : "MTA20.Sorcery.Release.TextOther", { path: esc(h.path), level: h.level, note: esc(h.note), n: h.successes })}</p></div>`,
    flags: { mta20: { kind: "sorcery-release" } } });
  // A released ritual does what it would have done when it was performed.
  const path = ritual && actor.items.find(i => i.type === "path" && String(i.name ?? "").toLowerCase() === String(h.path ?? "").toLowerCase());
  if (ritual && path) await ritualFollowUp(actor, path, ritual, { successes: h.successes });
  return msg;
}

/** Use a psychic phenomenon: 1 Willpower; roll Willpower (the rating) at the level used + 3. */
export async function usePhenomenon(actor, phen) {
  const wpMax = actor.system.willpower?.max ?? 0;
  const cap = phenomenonCap(phen.system.value, wpMax);
  if (cap < 1) return ui.notifications.warn(t("MTA20.Sorcery.Warn.PhenomenonCap", { name: actor.name, phen: phen.name, n: Math.floor(wpMax / 2) }));
  const levels = (phen.system.levels ?? []);
  const content = `<form class="mta-roll-form mta-sorc-cast">
    <p class="mta-dialog-lead">${badge()} <b>${t("MTA20.Sorcery.Phenomenon.Willpower", { n: wpMax })}</b> · ${esc(phen.name)} ${phen.system.value}${cap < phen.system.value ? ` <em>${t("MTA20.Sorcery.Phenomenon.UsableAt", { n: cap })}</em>` : ""}</p>
    <div class="mta-form-row">
      <label>${t("MTA20.Sorcery.Phenomenon.Level")} <select name="level">${Array.from({ length: cap }, (_, i) => `<option value="${i + 1}" ${i + 1 === cap ? "selected" : ""}>${i + 1}${levels[i] ? `: ${esc(levels[i]).slice(0, 80)}` : ""}</option>`).join("")}</select></label>
      <label>${t("MTA20.Sorcery.Phenomenon.SuccessesNeeded")} <input type="number" name="needed" value="1" min="1" max="20"/></label>
      <label>${t("MTA20.Sorcery.Cast.DifficultyMod")} <input type="number" name="mod" value="0" min="-5" max="5"/></label>
    </div>
    <div class="mta-form-row checks">
      <label class="mta-check"><input type="checkbox" name="wounds" ${actor.system.woundPenalty ? "checked" : ""}/><span>${t("MTA20.Sorcery.Cast.Wounds", { n: actor.system.woundPenalty ?? 0 })}</span></label>
      ${phen.system.value >= 4 ? `<label class="mta-check" data-tooltip="${esc(t("MTA20.Sorcery.Cast.SpecialtyTip"))}"><input type="checkbox" name="specialty"/><span>${t("MTA20.Sorcery.Cast.Specialty")}</span></label>` : ""}
    </div>
    <p class="mta-hint">${t("MTA20.Sorcery.Phenomenon.Hint", { n: actor.system.willpower.value })}</p>
  </form>`;
  const { DialogV2 } = foundry.applications.api;
  const f = await DialogV2.wait({ window: { title: `${actor.name}: ${phen.name}`, icon: "fa-solid fa-eye" }, classes: ["mta20", "mta-dialog"], position: { width: 520 }, content, rejectClose: false,
    buttons: [{ action: "use", label: "MTA20.Sorcery.Phenomenon.Use", icon: "fa-solid fa-eye", default: true, callback: (e, b) => new foundry.applications.ux.FormDataExtended(b.form).object },
      { action: "cancel", label: "MTA20.Common.Cancel", callback: () => false }] });
  if (!f || typeof f !== "object") return null;
  if (!(await payWillpower(actor, 1))) return null;
  const level = num(f.level, 1);
  const diff = phenomenonDifficulty({ level, hung: actor.system.hung?.length ?? 0, mod: f.mod });
  // Wound penalties cut the Willpower pool as they do a Path roll (the Detached Merit, Sorcerer p. 107, assumes so).
  const wounds = f.wounds ? (actor.system.woundPenalty ?? 0) : 0;
  const pool = Math.max(0, wpMax + wounds);
  const r = await rollPool({ actor, title: phen.name, kind: "sorcery", subtitle: t("MTA20.Sorcery.Phenomenon.Subtitle", { level }), pool, difficulty: diff, needed: num(f.needed, 1),
    specialty: !!f.specialty,
    parts: [{ label: t("MTA20.Sorcery.Phenomenon.WillpowerPart"), value: wpMax }, ...(wounds ? [{ label: t("MTA20.Sorcery.Phenomenon.WoundsPart"), value: wounds }] : [])], flags: { sorcery: { phenomenon: phen.name, level } } });
  const extra = [];
  if (r.outcome === "success" && levels[level - 1]) extra.push(`<p class="mta-note">${t("MTA20.Sorcery.Phenomenon.LevelText", { level, text: esc(levels[level - 1]) })}</p>`);
  if (r.outcome === "botch") extra.push(`<p class="mta-paradox">${t("MTA20.Sorcery.Phenomenon.Botch", { text: esc(phen.system.botch || t("MTA20.Sorcery.Phenomenon.SomethingWrong")) })}</p>`);
  if (extra.length) await appendHtml(r.message, extra.join(""));
  playLook(actor, phen.name, level, r.outcome, r.successes, "psychic", phen.uuid ?? "");
  return r;
}

/* -------------------------------------------- */
/*  Create a ritual from a description (AI)      */
/* -------------------------------------------- */

const RITUAL_TASK = `You design one new ritual for a hedge-magic Path in Mage: The Ascension 20th's M20 Sorcerer rules (unAwakened sorcerers: no Arete, Spheres or Paradox).
Rules for rituals (M20 Sorcerer p. 14):
- A ritual belongs to one Path and has a level from 1 to 5. A sorcerer can learn it only if their Path rating is at least its level.
- It takes 10 minutes per level unless it says otherwise, costs 1 Willpower, and rolls the casting Attribute + the Path's Ability at difficulty level + 4.
- It is stronger than a spell of the same level in exactly one way (boost):
  "rank": it works as if the Path were one rank higher;
  "successes": bonus successes equal to the Path's Ability (once at least one success is rolled);
  "unique": an effect the Path's spells can't normally do; then successes is how many successes it needs (1-5).
- Its level should match what the Path can do at that level (you are given the Path's level list) and its sample rituals.
- difficulty is 0 (the usual level + 4) unless the ritual is unusually hard or easy.
- Effects stay subtle and coincidental: this is hedge magic, not Awakened magick.
Write original text in your own words. effect is one line; html is 1-3 short paragraphs of <p> describing how it's performed and what each success does.
If the description is beyond what the Path can do even at level 5, make the closest ritual the Path CAN do and say so in note.`;
const RITUAL_SCHEMA = { type: "object", additionalProperties: false, required: ["name", "level", "time", "boost", "successes", "difficulty", "effect", "html", "note"], properties: {
  name: { type: "string" }, level: { type: "integer" }, time: { type: "string" }, boost: { type: "string", enum: ["rank", "successes", "unique"] },
  successes: { type: "integer" }, difficulty: { type: "integer" }, effect: { type: "string" }, html: { type: "string" }, note: { type: "string" } } };

/** Sample rituals of a Path, from the sheet and the Sorcerer compendium, to calibrate the AI. */
async function sampleRituals(actor, path) {
  const out = actor.items.filter(i => i.type === "ritual" && String(i.system?.path ?? "").toLowerCase() === String(path.name ?? "").toLowerCase()).map(r => r.toObject());
  const pack = game.packs.get("mta-compendium.sorc-paths");
  if (pack) {
    try {
      const docs = await pack.getDocuments({ type: "ritual" });
      out.push(...docs.filter(r => String(r.system?.path ?? "").toLowerCase() === String(path.name ?? "").toLowerCase() && !/^Store Spell/.test(r.name)).map(r => r.toObject()));
    } catch (err) { console.warn("mta20 | sample rituals", err); }
  }
  const seen = new Set();
  return out.filter(r => !seen.has(r.name) && seen.add(r.name)).slice(0, 8);
}

/** Ask for a ritual, show it, and add it to the sorcerer (and optionally the world's Items). */
export async function createRitual(actor, path) {
  const { DialogV2 } = foundry.applications.api;
  if (!aiReady()) return ui.notifications.warn(t("MTA20.Sorcery.Ritual.NoAi"));
  const rating = usableRating(actor, path);
  const levels = [`<option value="0">${t("MTA20.Sorcery.Ritual.LetAiLevel", { n: Math.max(1, rating) })}</option>`, ...[1, 2, 3, 4, 5].map(l => `<option value="${l}">${l > rating ? t("MTA20.Sorcery.Ritual.AboveRating", { n: l }) : l}</option>`)].join("");
  const boosts = `<option value="">${t("MTA20.Sorcery.Ritual.LetAi")}</option>${Object.entries(S().ritualBoosts).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("")}`;
  const ask = await DialogV2.wait({
    window: { title: t("MTA20.Sorcery.Ritual.CreateTitle", { path: path.name }), icon: "fa-solid fa-scroll" }, classes: ["mta20", "mta-dialog", "mta-sorc-dialog", "mta-sorc-ai"], position: { width: 560 }, rejectClose: false,
    content: `<form class="mta-roll-form"><p class="mta-dialog-lead">${badge()} <b>${esc(path.name)} ${rating}</b> · ${t("MTA20.Sorcery.Ritual.FromDescription")}</p>
      <label>${t("MTA20.Sorcery.Ritual.WhatDo")}<textarea name="desc" rows="4" placeholder="${esc(t(isVictorian() ? "MTA20.Sorcery.Ritual.PlaceholderVictorian" : "MTA20.Sorcery.Ritual.Placeholder"))}"></textarea></label>
      <div class="mta-form-row"><label>${t("MTA20.Sorcery.Ritual.Level")} <select name="level">${levels}</select></label><label>${t("MTA20.Sorcery.Ritual.Boost")} <select name="boost">${boosts}</select></label></div>
      <p class="mta-hint">${t("MTA20.Sorcery.Ritual.CreateHint")}</p></form>`,
    buttons: [{ action: "make", label: "MTA20.Common.Create", icon: "fa-solid fa-wand-magic-sparkles", default: true, callback: (e, b) => new foundry.applications.ux.FormDataExtended(b.form).object },
      { action: "cancel", label: "MTA20.Common.Cancel", icon: "fa-solid fa-xmark", callback: () => false }]
  });
  if (!ask || !String(ask.desc ?? "").trim()) return null;
  const samples = await sampleRituals(actor, path);
  const prompt = [`Path: ${path.name}. The sorcerer's usable rating: ${rating}.`,
    path.system.levels?.length ? `What each level of ${path.name} can do: ${path.system.levels.map((t, i) => `${i + 1}: ${t}`).join(" | ")}` : "",
    path.system.failure ? `Price of Failure on a botch: ${path.system.failure}` : "",
    samples.length ? `Sample rituals of this Path:\n${samples.map(r => `- ${r.name} (level ${r.system.level}, ${r.system.boost}${r.system.boost === "unique" ? `, ${r.system.successes} successes` : ""}): ${r.system.effect}`).join("\n")}` : "",
    num(ask.level) ? `Make it level ${num(ask.level)}.` : `Choose the level; prefer one the sorcerer can learn (at most ${Math.max(1, rating)}).`,
    ask.boost ? `Its boost must be "${ask.boost}".` : "",
    `The player wants: ${String(ask.desc).trim().slice(0, 1500)}`].filter(Boolean).join("\n\n");
  const note = ui.notifications.info(t("MTA20.Sorcery.Ritual.Writing", { path: path.name }), { permanent: true });
  let d, usage = "";
  try {
    const res = await generateStructured({ system: [RITUAL_TASK], name: "sorcerer_ritual", schema: RITUAL_SCHEMA, maxTokens: 2000, prompt });
    d = res.data ?? {}; usage = usageText(res);
  } catch (err) {
    console.warn("mta20 | create ritual", err);
    return ui.notifications.error(t("MTA20.Sorcery.Ritual.Failed", { error: err.message ?? err }));
  } finally { note?.remove?.(); }
  const level = Math.max(1, Math.min(5, num(d.level, 1)));
  const data = { name: String(d.name || t("MTA20.Sorcery.Ritual.DefaultName", { path: path.name })).slice(0, 80), type: "ritual", img: "systems/mta20/assets/icons/ritual.svg",
    system: { path: path.name, level, time: d.time || t("MTA20.Sorcery.Cast.Minutes", { n: level * 10 }), boost: ["rank", "successes", "unique"].includes(d.boost) ? d.boost : "unique",
      successes: Math.max(1, Math.min(10, num(d.successes, 1))), difficulty: Math.max(0, Math.min(10, num(d.difficulty, 0))), effect: d.effect ?? "",
      description: `${d.html ?? ""}<p class="mta-hint"><em>${t("MTA20.Sorcery.Ritual.CreatedFrom", { text: esc(String(ask.desc).trim()) })}</em></p>` } };
  const fb = S().freebies;
  const learn = { freebies: fb.ritual, level, path: esc(path.name), name: esc(actor.name), rating,
    attr: esc(MTA.attributeLabels[actor.system.casting?.attribute] ?? t("MTA20.Sorcery.Ritual.CastingAttribute")), ability: esc(pathAbility(actor, path).label) };
  const preview = `<div class="mta-sorc-ritual-preview"><h3>${esc(data.name)} <small>${t("MTA20.Sorcery.Ritual.PreviewSub", { path: esc(path.name), level })}</small></h3>
    <p><b>${esc(data.system.effect)}</b></p>${d.html ?? ""}
    <p class="mta-hint">${esc(data.system.time)} · ${esc(S().ritualBoosts[data.system.boost] ?? "")}${data.system.boost === "unique" ? ` · ${successesText(data.system.successes)}` : ""}${data.system.difficulty ? ` · ${t("MTA20.Sorcery.Ritual.Difficulty", { n: data.system.difficulty })}` : ""}</p>
    ${level > rating ? `<p class="mta-warn">${t("MTA20.Sorcery.Ritual.TooHigh", { level, name: esc(actor.name), path: esc(path.name), rating })}</p>` : ""}
    ${d.note ? `<p class="mta-hint">${esc(d.note)}</p>` : ""}
    <p class="mta-hint">${t(rating > level ? "MTA20.Sorcery.Ritual.Learn" : "MTA20.Sorcery.Ritual.LearnHas", learn)} ${usage ? `<small>${esc(usage)}</small>` : ""}</p></div>`;
  const choice = await DialogV2.wait({
    window: { title: t("MTA20.Sorcery.Ritual.NewTitle", { name: data.name }), icon: "fa-solid fa-scroll" }, classes: ["mta20", "mta-dialog", "mta-sorc-dialog"], position: { width: 600 }, rejectClose: false, content: preview,
    buttons: [{ action: "actor", label: t("MTA20.Sorcery.Ritual.AddTo", { name: actor.name }), icon: "fa-solid fa-user-plus", default: true },
      ...(game.user.isGM || game.user.can("ITEM_CREATE") ? [{ action: "both", label: "MTA20.Sorcery.Ritual.AddAndSave", icon: "fa-solid fa-box-archive" }] : []),
      { action: "cancel", label: "MTA20.Sorcery.Ritual.Discard", icon: "fa-solid fa-xmark", callback: () => false }]
  });
  if (!choice || choice === "cancel") return null;
  const [made] = await actor.createEmbeddedDocuments("Item", [data]);
  if (choice === "both") {
    let folder = game.folders.find(f => f.type === "Item" && f.name === "Sorcerer Rituals");
    folder ??= await Folder.implementation.create({ name: "Sorcerer Rituals", type: "Item", color: "#2f7f78" });
    await Item.implementation.create({ ...data, folder: folder.id });
  }
  ui.notifications.info(t(choice === "both" ? "MTA20.Sorcery.Ritual.AddedAndSaved" : "MTA20.Sorcery.Ritual.Added", { ritual: data.name, name: actor.name }));
  return made;
}

/* -------------------------------------------- */
/*  Store Spell, potions and enchanted objects   */
/* -------------------------------------------- */

const PRODUCT = { alchemy: "potion", enchantment: "creation" };
const productKind = path => PRODUCT[Object.keys(PRODUCT).find(k => String(path?.name ?? "").toLowerCase().includes(k))] ?? null;

/** After a successful Store Spell: choose the object, the trigger and the spell, then cast the spell into it. */
async function storeSpellFollowUp(actor, path) {
  const { DialogV2 } = foundry.applications.api;
  if (!path.system.spells) return ui.notifications.info(t("MTA20.Sorcery.Store.NoSpells", { path: path.name }));
  const known = path.system.known ?? [];
  const objects = actor.items.filter(i => i.type === "tool" && i.system.kind === "stored");
  const r = await DialogV2.wait({
    window: { title: t("MTA20.Sorcery.Store.Title", { path: path.name }), icon: "fa-solid fa-gem" }, classes: ["mta20", "mta-dialog", "mta-sorc-dialog"], position: { width: 520 }, rejectClose: false,
    content: `<form class="mta-roll-form"><p class="mta-dialog-lead">${badge()} ${t("MTA20.Sorcery.Store.Lead")}</p>
      <label>${t("MTA20.Sorcery.Store.Object")} <input type="text" name="object" list="mta-store-objects" placeholder="${esc(t("MTA20.Sorcery.Store.ObjectPlaceholder"))}" value="${esc(objects[0]?.name ?? "")}"/></label>
      <datalist id="mta-store-objects">${objects.map(o => `<option value="${esc(o.name)}">`).join("")}</datalist>
      <label>${t("MTA20.Sorcery.Store.Trigger")} <input type="text" name="trigger" placeholder="${esc(t("MTA20.Sorcery.Store.TriggerPlaceholder"))}"/></label>
      <label>${t("MTA20.Sorcery.Store.Spell")} <select name="spell"><option value="">${t("MTA20.Sorcery.Store.ChooseNow")}</option>${known.map(k => `<option value="${esc(k.id)}">${esc(k.name)}</option>`).join("")}</select></label>
      <p class="mta-hint">${t("MTA20.Sorcery.Store.Hint")}</p></form>`,
    buttons: [{ action: "ok", label: "MTA20.Sorcery.Store.ChooseSpell", icon: "fa-solid fa-wand-sparkles", default: true, callback: (e, b) => new foundry.applications.ux.FormDataExtended(b.form).object },
      { action: "cancel", label: "MTA20.Sorcery.Store.NotNow", icon: "fa-solid fa-xmark", callback: () => false }]
  });
  if (!r || !String(r.object ?? "").trim()) return null;
  const preset = known.find(k => k.id === r.spell) ?? null;
  return castPath(actor, path, { preset, store: { object: String(r.object).trim().slice(0, 80), trigger: String(r.trigger ?? "").trim().slice(0, 200) } });
}

async function storeInObject(actor, path, c, roll, name, aspectText) {
  const stored = { path: path.name, name: c.spellName || path.name, level: c.level, successes: roll.successes,
    note: [aspectText, c.intent].filter(Boolean).join(" · "), trigger: c.store.trigger, by: actor.name };
  const effect = t("MTA20.Sorcery.Store.Holds", { name: stored.name, path: path.name, level: c.level, n: roll.successes, aspects: aspectText });
  const have = actor.items.find(i => i.type === "tool" && i.system.kind === "stored" && String(i.name ?? "").toLowerCase() === String(c.store?.object ?? "").toLowerCase());
  if (have) {
    if (have.system.stored?.path) ui.notifications.info(t("MTA20.Sorcery.Store.Lost", { item: have.name, spell: have.system.stored.name }));
    await have.update({ "system.stored": stored, "system.effect": effect, "system.rating": c.level });
    return have;
  }
  const [made] = await actor.createEmbeddedDocuments("Item", [{ name: c.store.object, type: "tool", img: "systems/mta20/assets/icons/tool.svg",
    system: { kind: "stored", rating: c.level, effect, stored, description: t("MTA20.Sorcery.Store.Description") } }]);
  return made;
}

/** Release the spell stored in an object: it takes effect now. Anyone holding the object can do it. */
export async function releaseStored(actor, item) {
  const st = item?.system.stored;
  if (!st?.path) return ui.notifications.info(item ? t("MTA20.Sorcery.Release.NoSpell", { name: item.name }) : t("MTA20.Sorcery.Release.ThatObjectNoSpell"));
  await item.update({ "system.stored": { path: "", name: "", level: 0, successes: 0, note: "", trigger: st.trigger, by: "" }, "system.effect": t("MTA20.Sorcery.Release.Empty") });
  playLook(actor, st.path, Math.max(1, st.level), "success", st.successes);
  const told = t(st.successes === 1 ? "MTA20.Sorcery.Release.StoredOne" : "MTA20.Sorcery.Release.StoredOther", { path: esc(st.path), level: st.level, note: esc(st.note), n: st.successes });
  return ChatMessage.implementation.create({ speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<div class="mta-card"><h3>${badge()} ${t("MTA20.Sorcery.Release.Bursts", { name: esc(st.name), item: esc(item.name) })}</h3><p>${told}${st.trigger ? ` ${t("MTA20.Sorcery.Release.Trigger", { trigger: esc(st.trigger) })}` : ""}${st.by && st.by !== actor.name ? ` ${t("MTA20.Sorcery.Release.StoredBy", { name: esc(st.by) })}` : ""}</p></div>`,
    flags: { mta20: { kind: "sorcery-release" } } });
}

/** After a successful Alchemy recipe or Enchantment creation: make the potion or the object. */
async function makeProduct(actor, path, ritual, roll) {
  const { DialogV2 } = foundry.applications.api;
  const kind = productKind(path);
  const potion = kind === "potion";
  const r = await DialogV2.wait({
    window: { title: potion ? "MTA20.Sorcery.Product.BottleTitle" : "MTA20.Sorcery.Product.FinishTitle", icon: potion ? "fa-solid fa-flask" : "fa-solid fa-ring" }, classes: ["mta20", "mta-dialog", "mta-sorc-dialog"], position: { width: 480 }, rejectClose: false,
    content: `<form class="mta-roll-form"><p class="mta-dialog-lead">${badge()} ${t(roll.successes === 1 ? "MTA20.Sorcery.Product.WorkedOne" : "MTA20.Sorcery.Product.WorkedOther", { ritual: esc(ritual.name), n: roll.successes })}</p>
      <p class="mta-hint">${esc(ritual.system.effect)}</p>
      <label>${t("MTA20.Common.Name")} <input type="text" name="name" value="${esc(ritual.name)}"/></label>
      ${potion ? `<label>${t("MTA20.Sorcery.Product.Doses")} <input type="number" name="uses" value="1" min="1" max="99"/></label>` : ""}
      <p class="mta-hint">${t(potion ? "MTA20.Sorcery.Product.HintPotion" : "MTA20.Sorcery.Product.HintCreation", { name: esc(actor.name) })}</p></form>`,
    buttons: [{ action: "ok", label: "MTA20.Sorcery.Product.CreateItem", icon: "fa-solid fa-plus", default: true, callback: (e, b) => new foundry.applications.ux.FormDataExtended(b.form).object },
      { action: "cancel", label: "MTA20.Sorcery.Store.NotNow", icon: "fa-solid fa-xmark", callback: () => false }]
  });
  if (!r) return null;
  const [made] = await actor.createEmbeddedDocuments("Item", [{ name: String(r.name || ritual.name).slice(0, 80), type: "tool", img: "systems/mta20/assets/icons/tool.svg",
    system: { kind, rating: ritual.system.level, effect: ritual.system.effect, uses: potion ? Math.max(1, num(r.uses, 1)) : 0,
      description: `${ritual.system.description ?? ""}<p class="mta-hint"><em>${t(roll.successes === 1 ? "MTA20.Sorcery.Product.MadeByOne" : "MTA20.Sorcery.Product.MadeByOther", { name: esc(actor.name), ritual: esc(ritual.name), path: esc(path.name), level: ritual.system.level, n: roll.successes })}</em></p>` } }]);
  ui.notifications.info(t("MTA20.Sorcery.Product.OnSheet", { item: made.name, name: actor.name }));
  return made;
}

/** Use one dose of a potion or powder; the bottle stays at 0 until it's thrown away. */
export async function useDose(actor, item) {
  if (!item || item.system.uses < 1) return ui.notifications.info(item ? t("MTA20.Sorcery.Dose.UsedUp", { name: item.name }) : t("MTA20.Sorcery.Dose.ItUsedUp"));
  const left = item.system.uses - 1;
  await item.update({ "system.uses": left });
  return ChatMessage.implementation.create({ speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<div class="mta-card"><h3>${badge()} ${t("MTA20.Sorcery.Dose.Used", { name: esc(item.name) })}</h3><p>${esc(item.system.effect)}</p><p class="mta-hint">${t(left === 1 ? "MTA20.Sorcery.Dose.LeftOne" : "MTA20.Sorcery.Dose.LeftOther", { n: left })}</p></div>`,
    flags: { mta20: { kind: "sorcery-dose" } } });
}
