/**
 * Sorcerers' Numina (M20 Sorcerer): casting hedge-magic spells and rituals, using psychic phenomena, hanging spells.
 * No Arete, Spheres or Paradox. Path magic: 1 Willpower; roll casting Attribute + the Path's Ability at the spell's
 * level + 4; buy Aspects with successes (1 per dot); Sleeper witnesses take successes away; a botch brings the Path's
 * Price of Failure. Psychic phenomena: 1 Willpower; roll Willpower at level + 3.
 */
import { MTA } from "../config.mjs";
import { rollPool } from "./pool.mjs";
import { aiReady, generateStructured, usageText } from "../ai/providers.mjs";
import { isVictorian } from "../era.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const num = (v, d = 0) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
const S = () => MTA.sorcerer;
const simplified = () => { try { return game.settings.get("mta20", "sorcSimplifiedAspects"); } catch { return false; } };

/** The Path's Ability for this sorcerer: a primary Ability key, or a secondary Ability item by name. */
export function pathAbility(actor, path) {
  const want = String(path.system.ability ?? "").trim();
  const k = want.toLowerCase().replace(/\s+/g, "");
  if (actor.system.abilities?.[k]) return { key: `ability.${k}`, label: MTA.abilityLabels[k] ?? want, value: actor.system.abilities[k].value };
  const sec = actor.items.find(i => i.type === "ability" && i.name.toLowerCase().replace(/\s+/g, "") === k);
  if (sec) return { key: `item.${sec.id}`, label: sec.name, value: sec.system.value };
  return { key: null, label: want || "no Ability", value: 0 };
}

/** The Path rating that can actually be used: capped by its Ability. */
export const usableRating = (actor, path) => Math.min(path.system.value, pathAbility(actor, path).value);

const witnessOptions = () => S().witnesses.map((w, i) => `<option value="${i}">${esc(w.label)}${w.loss ? ` (−${w.loss} success${w.loss > 1 ? "es" : ""})` : ""}</option>`).join("");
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
  return `<div class="mta-sphere-tip"><b>${esc(path.name)}</b><ol>${levels.map((t, i) => `<li class="${i < rating ? "known" : ""}"><b>${"\u25CF".repeat(i + 1)}</b> ${esc(t)}</li>`).join("")}</ol>${path.system.failure ? `<p><b>Price of Failure:</b> ${esc(path.system.failure)}</p>` : ""}</div>`;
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
  const lines = aspects.map(a => `- ${a.key} (${a.label}): ${a.scale.map((t, i) => `${i + 1}=${t}`).join("; ")}${a.note ? ` [${a.note}]` : ""}`);
  const prompt = [`Path: ${path.name} (usable rating ${rating}; Aspects can go up to ${cap})`,
    path.system.levels?.length ? `What each level of ${path.name} can do: ${path.system.levels.map((t, i) => `${i + 1}: ${t}`).join(" | ")}` : "",
    ritual ? `Ritual: ${ritual.name} (level ${ritual.system.level}): ${ritual.system.effect ?? ""}` : "",
    simple ? "Simplified Aspects are on: every Aspect used is at the Path rating, so just mark which Aspects are needed (dots = the rating)." : "",
    `Caster: ${actor.name}, ${pool} dice.`, `Aspects:\n${lines.join("\n")}`, `The player wants: ${intent}`].filter(Boolean).join("\n\n");
  const res = await generateStructured({ system: [SUGGEST_TASK], name: "sorcery_aspects", schema: SUGGEST_SCHEMA, maxTokens: 800, light: true, prompt });
  const d = res.data ?? {};
  const known = new Map(aspects.map(a => [a.key, a]));
  const picks = (d.aspects ?? []).filter(x => known.has(x.key) && x.dots > 0).map(x => ({ ...x, dots: Math.min(5, Math.max(1, Math.round(x.dots))), label: known.get(x.key).label }));
  const wanted = Math.max(num(d.level_needed), 0, ...picks.map(p => p.dots));
  return { name: String(d.name ?? "").slice(0, 60), fits: d.fits !== false, picks, dots: Object.fromEntries(picks.map(p => [p.key, p.dots])), wanted, note: d.note ?? "", other: d.other_path ?? "", usage: usageText(res) };
}

function suggestionHtml(s, path, cap) {
  const rows = s.picks.map(p => `<li><b>${esc(p.label)} ${Math.min(cap, p.dots)}</b>${p.dots > cap ? ` <em>(wanted ${p.dots})</em>` : ""}: ${esc(p.why)}</li>`).join("");
  const over = s.wanted > cap ? `<p class="mta-warn"><b>Too strong:</b> this needs level ${s.wanted}; ${esc(path.name)} goes to ${cap} here, so it's set to ${cap}. A ritual or more dots in ${esc(path.name)} would reach it.</p>` : "";
  const wrong = !s.fits ? `<p class="mta-warn"><b>Not this Path:</b> ${esc(path.name)} can't really do this.${s.other ? ` Try ${esc(s.other)}.` : ""}</p>` : "";
  return `${wrong}${over}${rows ? `<ul class="mta-sorc-why">${rows}</ul>` : ""}${s.note ? `<p class="mta-hint">${esc(s.note)}</p>` : ""}<p class="mta-hint">Change any of it before casting.${s.usage ? ` <small>${esc(s.usage)}</small>` : ""}</p>`;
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
  const simple = simplified() && !ritual;
  const aspects = boost === "unique" ? [] : aspectsOf(path);
  const hung = actor.system.hung?.length ?? 0;
  const quint = actor.system.quintessence ?? 0;
  const title = ritual ? `${ritual.name} (${path.name} ritual, level ${ritual.system.level})` : store ? `${path.name}: a spell to store in ${store.object}` : `${path.name}: cast a spell`;
  const content = `<form class="mta-roll-form mta-sorc-cast">
    <p class="mta-dialog-lead"><span class="mta-sorc-badge">Sorcerer</span> <b>${esc(attr.label)} (${attr.value}) + ${esc(ab.label)} (${ab.value})</b> · <span data-tooltip-html="${esc(pathTip(path, rating))}" data-tooltip-direction="UP" class="mta-sorc-tip">${esc(path.name)} ${rating}</span>${rating < path.system.value ? ` <em>(capped by ${esc(ab.label)})</em>` : ""}</p>
    ${ritual ? `<p class="mta-hint">${esc(ritual.system.effect || "")}${ritual.system.time ? ` · ${esc(ritual.system.time)}` : ""} · ${esc(S().ritualBoosts[boost] ?? "")}</p>` : ""}
    ${aspects.length ? `<fieldset class="mta-fieldset mta-sorc-describe"><legend>Describe the spell</legend>
      <textarea name="intent" rows="2" placeholder="What should it do? e.g. set the thug's jacket on fire from across the alley">${esc(preset?.intent ?? "")}</textarea>
      ${aiReady() ? `<button type="button" data-suggest><i class="fa-solid fa-wand-magic-sparkles"></i> Suggest Aspects</button>`
        : `<p class="mta-hint">Set up the AI Assistant to have the Aspects suggested from this. The description goes on the chat card either way.</p>`}
      ${ritual ? "" : `<button type="button" data-save-spell data-tooltip="Keep these Aspects and this description under the Path, to cast again with one click"><i class="fa-solid fa-bookmark"></i> ${preset ? "Update this known spell" : "Save as a known spell"}</button>`}
      <div data-suggestion></div></fieldset>` : ""}
    ${aspects.length ? `<fieldset class="mta-fieldset"><legend>Aspects${simple ? " (Simplified: 1 success each, at your Path rating)" : ": 1 success per dot"}</legend><div class="mta-aspect-grid">${aspectRows(aspects, cap, simple)}</div></fieldset>` : ""}
    <div class="mta-form-row">
      ${ritual ? "" : `<label data-tooltip="+1 difficulty per turn saved (M20 Sorcerer p. 15)">Turns saved <input type="number" name="fast" value="0" min="0" max="4"/></label>`}
      <label data-tooltip="Sleeper witnesses take successes away (p. 15)">Sleeper witnesses <select name="witnesses">${witnessOptions()}</select></label>
      <label data-tooltip="Other difficulty changes (tools, Merits, circumstances)">Difficulty ± <input type="number" name="mod" value="0" min="-5" max="5"/></label>
      <label data-tooltip="Bonus or penalty dice">Dice ± <input type="number" name="dice" value="0" min="-10" max="10"/></label>
    </div>
    <div class="mta-form-row checks">
      <label class="mta-check" data-tooltip="${hasQuintPath(actor) ? "With Quintessence Manipulation" : "Only resonant Tass, unless you have Quintessence Manipulation"}"><span>Quintessence or Tass</span><input type="number" name="quint" value="0" min="0" max="${quint || 20}" style="width:4em"/><em>(2 per −1)</em></label>
      <label class="mta-check"><input type="checkbox" name="wounds" ${actor.system.woundPenalty ? "checked" : ""}/><span>Wound penalty (${actor.system.woundPenalty ?? 0})</span></label>
      <label class="mta-check"><input type="checkbox" name="extraWp"/><span>Spend another Willpower: 1 automatic success</span></label>
      ${ritual || store ? "" : `<label class="mta-check" data-tooltip="Prepare it now, release it later in one turn: 1 more Willpower and 1 Quintessence or Tass (p. 15)"><input type="checkbox" name="hang"/><span>Hang it for later</span></label>`}
    </div>
    <div class="mta-sorc-summary" data-summary></div>
    <p class="mta-ref-links"><i class="fa-solid fa-book-open"></i> <a data-reference="sorcerer aspects">Aspect scales</a> · <a data-reference="sorcerer complications">witnesses, hanging, fast casting</a></p>
  </form>`;
  const compute = f => {
    const chosen = aspects.map(a => ({ ...a, v: simple ? (f[`aspect.${a.key}`] ? rating : 0) : num(f[`aspect.${a.key}`]) })).filter(a => a.v > 0);
    const level = ritual ? ritual.system.level : Math.max(0, ...chosen.map(a => a.v));
    let cost = boost === "unique" ? Math.max(1, ritual?.system.successes ?? 1) : simple ? chosen.length : chosen.reduce((t, a) => t + a.v, 0);
    if (boost === "successes") cost = Math.max(1, cost - ab.value);   // bonus successes equal to the Ability, given one success
    cost = Math.max(1, cost);
    const witnessLoss = S().witnesses[num(f.witnesses)]?.loss ?? 0;
    const q = Math.min(num(f.quint), quint);
    const base = ritual?.system.difficulty || (level + S().pathDifficulty);
    const raw = base + num(f.fast) + Math.floor(hung / 2) + num(f.mod) - Math.floor(q / 2);
    const diff = Math.max(S().floor, raw);
    const pool = Math.max(0, attr.value + ab.value + num(f.dice) + (f.wounds ? (actor.system.woundPenalty ?? 0) : 0));
    const wp = (path.system.wpPerLevel ? Math.max(1, level) : 1) + (f.hang ? 1 : 0) + (f.extraWp ? 1 : 0);
    const turns = ritual ? null : Math.max(1, level - num(f.fast));
    // Odds: each die succeeds on diff..10 and 1s cancel successes, so a die is worth about (10 - diff) / 10 successes.
    const expected = Math.max(0, pool * (10 - Math.min(10, diff)) / 10) + (f.extraWp ? 1 : 0);
    const intent = String(f.intent ?? "").trim().slice(0, 500);
    return { chosen, level, cost, witnessLoss, needed: cost + witnessLoss, q, base, diff, pool, wp, turns, expected, intent, hang: !!f.hang, extraWp: !!f.extraWp, mod: num(f.mod), fast: num(f.fast) };
  };
  /** Power check: a spell that can't succeed, or is unlikely to, with ways to make it fit. */
  const fitWarning = c => {
    if (!c.level || ritual) return "";
    const maxRoll = c.pool + (c.extraWp ? 1 : 0);
    const fixes = `Drop an Aspect a dot, cut the witnesses, add Quintessence or Tass, or perform a ritual of ${esc(path.name)} instead.`;
    if (c.needed > maxRoll) return `<p class="mta-warn"><b>Out of reach:</b> ${c.needed} successes from ${maxRoll} dice can't happen. ${fixes}</p>`;
    if (c.needed > c.expected + 0.5) return `<p class="mta-warn"><b>Long shot:</b> about ${c.expected.toFixed(1)} successes expected for ${c.needed} needed. ${fixes}</p>`;
    return "";
  };
  const { DialogV2 } = foundry.applications.api;
  const r = await DialogV2.wait({
    window: { title, icon: "fa-solid fa-hand-sparkles" }, classes: ["mta20", "mta-dialog", "mta-sorc-dialog"], position: { width: 640 }, content, rejectClose: false,
    render: (event, dialog) => {
      const el = dialog.element, form = el.querySelector("form");
      const update = () => {
        const c = compute(new foundry.applications.ux.FormDataExtended(form).object);
        el.querySelector("[data-summary]").innerHTML = `<p><b>Level ${c.level || "—"}</b> · <b>${c.needed}</b> success${c.needed === 1 ? "" : "es"} needed${c.witnessLoss ? ` (${c.cost} + ${c.witnessLoss} for witnesses)` : ""}
          · difficulty <b>${c.diff}</b>${c.diff !== c.base ? ` <em>(${c.base} base)</em>` : ""} · <b>${c.pool}</b> dice · <b>${c.wp}</b> Willpower
          · ${ritual ? esc(ritual.system.time || `${ritual.system.level * 10} minutes`) : `${c.turns} turn${c.turns === 1 ? "" : "s"}`}</p>
          ${c.diff > 10 ? `<p class="mta-warn">Above difficulty 10: each step beyond costs one more success.</p>` : ""}
          ${!ritual && c.level === 0 ? `<p class="mta-warn">Choose at least one Aspect.</p>` : ""}${fitWarning(c)}`;
      };
      let suggestedName = preset?.name ?? "";
      if (preset?.dots) for (const a of aspects) {
        const field = form.elements[`aspect.${a.key}`]; const want = preset.dots[a.key] ?? 0;
        if (field) { if (simple) field.checked = want > 0; else field.value = String(Math.min(cap, want)); }
      }
      el.addEventListener("change", update); el.addEventListener("input", update); update();
      el.querySelector("[data-save-spell]")?.addEventListener("click", async () => {
        const f = new foundry.applications.ux.FormDataExtended(form).object;
        const dots = Object.fromEntries(aspects.map(a => [a.key, simple ? (f[`aspect.${a.key}`] ? rating : 0) : num(f[`aspect.${a.key}`])]).filter(([, v]) => v > 0));
        if (!Object.keys(dots).length) return ui.notifications.warn("Choose at least one Aspect to save.");
        const intent = String(f.intent ?? "").trim();
        const name = await foundry.applications.api.DialogV2.prompt({ window: { title: "Name this spell" }, classes: ["mta20", "mta-dialog"],
          content: `<label>Name <input type="text" name="name" value="${esc(suggestedName || intent.split(/[.,;]/)[0].slice(0, 40) || `${path.name} spell`)}" autofocus/></label>`,
          ok: { label: "Save", callback: (e, b) => b.form.elements.name.value.trim() }, rejectClose: false });
        if (!name) return;
        await saveKnownSpell(path, { id: preset?.id, name, intent, dots });
        suggestedName = name;
        ui.notifications.info(`${name} saved under ${path.name}.`);
      });
      el.querySelector("[data-suggest]")?.addEventListener("click", async ev => {
        const btn = ev.currentTarget, out = el.querySelector("[data-suggestion]");
        const intent = form.elements.intent.value.trim();
        if (!intent) { out.innerHTML = `<p class="mta-warn">Describe what the spell should do first.</p>`; return; }
        btn.disabled = true; out.innerHTML = `<p class="mta-hint"><i class="fa-solid fa-spinner fa-spin"></i> Working out the Aspects…</p>`;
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
          out.innerHTML = `<p class="mta-warn">The AI couldn't suggest Aspects: ${esc(err.message ?? err)}</p>`;
        } finally { btn.disabled = false; }
      });
    },
    buttons: [{ action: "cast", label: ritual ? "Perform" : "Cast", icon: "fa-solid fa-hand-sparkles", default: true,
      callback: (event, button) => compute(new foundry.applications.ux.FormDataExtended(button.form).object) },
    { action: "cancel", label: "Cancel", icon: "fa-solid fa-xmark", callback: () => false }]
  });
  return r && typeof r === "object" ? { ...r, attr, ab, rating } : null;
}

async function payWillpower(actor, n) {
  const wp = actor.system.willpower;
  if (wp.value < n) { ui.notifications.warn(`${actor.name} needs ${n} Willpower for this and has ${wp.value}.`); return false; }
  await actor.update({ "system.willpower.value": wp.value - n });
  return true;
}

/** Cast a spell of a Path (or hang it). */
export async function castPath(actor, path, opts = {}) {
  if (!path.system.spells) return ui.notifications.info(`${path.name} works through rituals: perform one of its rituals.`);
  if (usableRating(actor, path) < 1) return ui.notifications.warn(`${actor.name} can't use ${path.name}: it needs at least one dot, and its Ability (${pathAbility(actor, path).label}) at least as high.`);
  const c = await castDialog(actor, path, opts);
  if (!c) return null;
  if (c.level === 0) return ui.notifications.warn("Choose at least one Aspect.");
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
  const path = actor.items.find(i => i.type === "path" && i.name.toLowerCase() === ritual.system.path.toLowerCase());
  if (!path) return ui.notifications.warn(`${actor.name} doesn't have the ${ritual.system.path || "matching"} Path for this ritual.`);
  const rating = usableRating(actor, path);
  if (ritual.system.level > rating && ritual.system.boost !== "rank") return ui.notifications.warn(`${ritual.name} is level ${ritual.system.level}; ${actor.name}'s ${path.name} is ${rating}.`);
  const c = await castDialog(actor, path, { ritual });
  if (!c) return null;
  return resolveCast(actor, path, c, ritual);
}

async function resolveCast(actor, path, c, ritual) {
  if (c.q > 0 && !hasQuintPath(actor) && !c.hang) ui.notifications.info("Quintessence spent as resonant Tass (without Quintessence Manipulation, raw Quintessence can't be used).");
  if (c.hang && (actor.system.quintessence ?? 0) < Math.max(1, c.q) + 1 && c.q === 0) ui.notifications.info("Hanging a spell also needs 1 Quintessence or a dram of suitable Tass: noted on the card.");
  // Willpower first (the extra point for an automatic success is spent by the roll).
  if (!(await payWillpower(actor, c.wp - (c.extraWp ? 1 : 0)))) return null;
  if (c.q) await actor.update({ "system.quintessence": Math.max(0, (actor.system.quintessence ?? 0) - c.q) });
  const name = ritual?.name ?? (c.spellName ? `${c.spellName} (${path.name})` : path.name);
  const aspectText = c.chosen.map(a => `${a.label} ${a.v}`).join(", ");
  const notes = [aspectText, c.fast ? `fast cast (−${c.fast} turn${c.fast > 1 ? "s" : ""})` : "", c.witnessLoss ? `witnesses −${c.witnessLoss}` : "",
    c.q ? `${c.q} Quintessence` : "", c.mod ? `difficulty ${c.mod > 0 ? "+" : ""}${c.mod}` : ""].filter(Boolean);
  const r = await rollPool({
    actor, title: c.hang ? `${name} (hung)` : c.store ? `${name} (stored in ${c.store.object})` : name, kind: "sorcery",
    subtitle: `${ritual ? `Ritual, level ${ritual.system.level}` : `Spell, level ${c.level}`} · ${notes.join(" · ")}`,
    pool: c.pool, difficulty: c.diff, needed: c.needed, willpower: c.extraWp,
    parts: [{ label: c.attr.label, value: c.attr.value }, { label: c.ab.label, value: c.ab.value }],
    flags: { sorcery: { path: path.name, ritual: ritual?.name ?? null, level: c.level, aspects: Object.fromEntries(c.chosen.map(a => [a.label, a.v])) } }
  });
  const extra = [];
  if (c.intent) extra.push(`<p class="mta-hint"><i>${esc(c.intent)}</i></p>`);
  if (r.outcome === "botch" && path.system.failure) extra.push(`<p class="mta-paradox"><b>Price of Failure:</b> ${esc(path.system.failure)}</p>`);
  if (r.outcome === "success" && c.chosen.length) extra.push(`<p class="mta-note"><b>Takes effect:</b> ${esc(aspectText)}</p>`);
  if (r.outcome === "success" && c.hang) {
    const hung = [...(actor.system.hung ?? []), { id: foundry.utils.randomID(), name, path: path.name, level: c.level, successes: r.successes, note: [aspectText, c.intent].filter(Boolean).join(" · ") }];
    await actor.update({ "system.hung": hung });
    extra.push(`<p class="mta-note">Hung, ready to release in one turn from the Numina tab. Every two hung spells add +1 difficulty to all rolls.</p>`);
  }
  if (r.outcome === "success" && c.store) {
    const item = await storeInObject(actor, path, c, r, name, aspectText);
    extra.push(`<p class="mta-note">Stored in <b>${esc(item.name)}</b>. Trigger: ${esc(c.store.trigger || "—")}. Anyone who performs it releases the spell; it doesn't count as a hung spell.</p>`);
  }
  if (extra.length) await appendHtml(r.message, extra.join(""));
  if (!c.hang && !c.store) playLook(actor, path.name, Math.max(1, c.level), r.outcome, r.successes, ritual ? "ritual" : "path");
  // What a successful ritual leads to: Store Spell takes a spell; Alchemy and Enchantment make something.
  if (ritual && r.outcome === "success") {
    if (/^store spell/i.test(ritual.name)) await storeSpellFollowUp(actor, path);
    else if (productKind(path)) await makeProduct(actor, path, ritual, r);
  }
  return r;
}

/**
 * Show it on the map and play its sound with the sorcery effects (apps/sorcery-fx.mjs, Hooks "mta20Sorcery"): a
 * sigil ring for hedge magic (slower, double for rituals), ripples from the head for psychic powers, in the colours
 * of the Spheres the Path looks like. "mta20Cast" still fires (marked sorcery) for listeners such as the Paradox package,
 * but the Sphere effects leave it to the sorcery effects.
 */
function playLook(actor, name, level, outcome, successes, kind = "path") {
  const key = String(name ?? "").toLowerCase();
  const looks = S().looks[key] ?? Object.entries(S().looks).find(([k]) => key.startsWith(k.split(",")[0]))?.[1] ?? ["prime"];
  const spheres = Object.fromEntries(looks.map((k, i) => [k, Math.max(1, level - i)]));
  const targets = [...game.user.targets].map(t => t.document.uuid);
  Hooks.callAll("mta20Cast", { actor, style: "coincidental", outcome, spheres, lead: looks[0], targets, successes, sorcery: kind });
  Hooks.callAll("mta20Sorcery", { actor, kind, name: String(name ?? ""), level, outcome, successes, looks, targets });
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
  playLook(actor, h.path, Math.max(1, h.level), "success", h.successes);
  return ChatMessage.implementation.create({ speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<div class="mta-card"><h3><span class="mta-sorc-badge">Sorcerer</span> ${esc(h.name)} is released</h3><p>${esc(h.path)}, level ${h.level}: ${esc(h.note)} (${h.successes} success${h.successes === 1 ? "" : "es"}). It takes effect this turn.</p></div>`,
    flags: { mta20: { kind: "sorcery-release" } } });
}

/** Use a psychic phenomenon: 1 Willpower; roll Willpower (the rating) at the level used + 3. */
export async function usePhenomenon(actor, phen) {
  const wpMax = actor.system.willpower?.max ?? 0;
  const cap = Math.min(phen.system.value, Math.floor(wpMax / 2));
  if (cap < 1) return ui.notifications.warn(`${actor.name} can't use ${phen.name}: phenomena are capped at half Willpower (${Math.floor(wpMax / 2)}).`);
  const levels = (phen.system.levels ?? []);
  const content = `<form class="mta-roll-form mta-sorc-cast">
    <p class="mta-dialog-lead"><span class="mta-sorc-badge">Sorcerer</span> <b>Willpower (${wpMax})</b> · ${esc(phen.name)} ${phen.system.value}${cap < phen.system.value ? ` <em>(usable at ${cap})</em>` : ""}</p>
    <div class="mta-form-row">
      <label>Level <select name="level">${Array.from({ length: cap }, (_, i) => `<option value="${i + 1}" ${i + 1 === cap ? "selected" : ""}>${i + 1}${levels[i] ? `: ${esc(levels[i]).slice(0, 80)}` : ""}</option>`).join("")}</select></label>
      <label>Successes needed <input type="number" name="needed" value="1" min="1" max="20"/></label>
      <label>Difficulty ± <input type="number" name="mod" value="0" min="-5" max="5"/></label>
    </div>
    <p class="mta-hint">Costs 1 Willpower (${actor.system.willpower.value} left); difficulty = level + 3, never below 3.</p>
  </form>`;
  const { DialogV2 } = foundry.applications.api;
  const f = await DialogV2.wait({ window: { title: `${actor.name}: ${phen.name}`, icon: "fa-solid fa-eye" }, classes: ["mta20", "mta-dialog"], position: { width: 520 }, content, rejectClose: false,
    buttons: [{ action: "use", label: "Use", icon: "fa-solid fa-eye", default: true, callback: (e, b) => new foundry.applications.ux.FormDataExtended(b.form).object },
      { action: "cancel", label: "Cancel", callback: () => false }] });
  if (!f || typeof f !== "object") return null;
  if (!(await payWillpower(actor, 1))) return null;
  const level = num(f.level, 1);
  const diff = Math.max(S().floor, level + S().psychicDifficulty + num(f.mod));
  const r = await rollPool({ actor, title: phen.name, kind: "sorcery", subtitle: `Psychic phenomenon, level ${level}`, pool: wpMax, difficulty: diff, needed: num(f.needed, 1),
    parts: [{ label: "Willpower", value: wpMax }], flags: { sorcery: { phenomenon: phen.name, level } } });
  const extra = [];
  if (r.outcome === "success" && levels[level - 1]) extra.push(`<p class="mta-note"><b>Level ${level}:</b> ${esc(levels[level - 1])}</p>`);
  if (r.outcome === "botch") extra.push(`<p class="mta-paradox"><b>Botch:</b> ${esc(phen.system.botch || "Something goes wrong")}. And a headache that lasts for days.</p>`);
  if (extra.length) await appendHtml(r.message, extra.join(""));
  playLook(actor, phen.name, level, r.outcome, r.successes, "psychic");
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
  const out = actor.items.filter(i => i.type === "ritual" && i.system.path.toLowerCase() === path.name.toLowerCase()).map(r => r.toObject());
  const pack = game.packs.get("mta-compendium.sorc-paths");
  if (pack) {
    try {
      const docs = await pack.getDocuments({ type: "ritual" });
      out.push(...docs.filter(r => r.system.path.toLowerCase() === path.name.toLowerCase() && !/^Store Spell/.test(r.name)).map(r => r.toObject()));
    } catch (err) { console.warn("mta20 | sample rituals", err); }
  }
  const seen = new Set();
  return out.filter(r => !seen.has(r.name) && seen.add(r.name)).slice(0, 8);
}

/** Ask for a ritual, show it, and add it to the sorcerer (and optionally the world's Items). */
export async function createRitual(actor, path) {
  const { DialogV2 } = foundry.applications.api;
  if (!aiReady()) return ui.notifications.warn("Set up the AI Assistant first (Game Settings → Mage: The Ascension → AI Assistant).");
  const rating = usableRating(actor, path);
  const levels = [`<option value="0">Let the AI choose (up to ${Math.max(1, rating)})</option>`, ...[1, 2, 3, 4, 5].map(l => `<option value="${l}">${l}${l > rating ? " (above your rating)" : ""}</option>`)].join("");
  const boosts = `<option value="">Let the AI choose</option>${Object.entries(S().ritualBoosts).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("")}`;
  const ask = await DialogV2.wait({
    window: { title: `${path.name}: create a ritual`, icon: "fa-solid fa-scroll" }, classes: ["mta20", "mta-dialog", "mta-sorc-dialog", "mta-sorc-ai"], position: { width: 560 }, rejectClose: false,
    content: `<form class="mta-roll-form"><p class="mta-dialog-lead"><span class="mta-sorc-badge">Sorcerer</span> <b>${esc(path.name)} ${rating}</b> · a new ritual from a description</p>
      <label>What should the ritual do?<textarea name="desc" rows="4" placeholder="e.g. ${isVictorian() ? "a slow-burning curse on a rival's carriage that makes it fail at the worst moment" : "a slow-burning curse on a rival's car that makes it fail at the worst moment"}"></textarea></label>
      <div class="mta-form-row"><label>Level <select name="level">${levels}</select></label><label>Stronger than a spell by <select name="boost">${boosts}</select></label></div>
      <p class="mta-hint">The AI writes it to the M20 Sorcerer ritual rules, using this Path's levels and sample rituals. You can edit it before adding it.</p></form>`,
    buttons: [{ action: "make", label: "Create", icon: "fa-solid fa-wand-magic-sparkles", default: true, callback: (e, b) => new foundry.applications.ux.FormDataExtended(b.form).object },
      { action: "cancel", label: "Cancel", icon: "fa-solid fa-xmark", callback: () => false }]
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
  const note = ui.notifications.info(`Writing a ${path.name} ritual…`, { permanent: true });
  let d, usage = "";
  try {
    const res = await generateStructured({ system: [RITUAL_TASK], name: "sorcerer_ritual", schema: RITUAL_SCHEMA, maxTokens: 2000, prompt });
    d = res.data ?? {}; usage = usageText(res);
  } catch (err) {
    console.warn("mta20 | create ritual", err);
    return ui.notifications.error(`The AI couldn't write the ritual: ${err.message ?? err}`);
  } finally { note?.remove?.(); }
  const level = Math.max(1, Math.min(5, num(d.level, 1)));
  const data = { name: String(d.name || `${path.name} ritual`).slice(0, 80), type: "ritual", img: "systems/mta20/assets/icons/ritual.svg",
    system: { path: path.name, level, time: d.time || `${level * 10} minutes`, boost: ["rank", "successes", "unique"].includes(d.boost) ? d.boost : "unique",
      successes: Math.max(1, Math.min(10, num(d.successes, 1))), difficulty: Math.max(0, Math.min(10, num(d.difficulty, 0))), effect: d.effect ?? "",
      description: `${d.html ?? ""}<p class="mta-hint"><em>Created with the AI from: ${esc(String(ask.desc).trim())}</em></p>` } };
  const fb = S().freebies;
  const preview = `<div class="mta-sorc-ritual-preview"><h3>${esc(data.name)} <small>(${esc(path.name)} ritual, level ${level})</small></h3>
    <p><b>${esc(data.system.effect)}</b></p>${d.html ?? ""}
    <p class="mta-hint">${esc(data.system.time)} · ${esc(S().ritualBoosts[data.system.boost] ?? "")}${data.system.boost === "unique" ? ` · ${data.system.successes} success${data.system.successes === 1 ? "" : "es"}` : ""}${data.system.difficulty ? ` · difficulty ${data.system.difficulty}` : ""}</p>
    ${level > rating ? `<p class="mta-warn">Level ${level} is above ${esc(actor.name)}'s ${esc(path.name)} (${rating}): it can't be performed yet.</p>` : ""}
    ${d.note ? `<p class="mta-hint">${esc(d.note)}</p>` : ""}
    <p class="mta-hint"><b>Learning it</b> from a teacher or a text: ${fb.ritual} freebie points at creation, or ${level} XP in play (p. 105). <b>Inventing it</b> in the story (p. 17): ${esc(path.name)} above ${level}${rating > level ? "" : ` <em>(${esc(actor.name)} has ${rating})</em>`}, a month of research per level, then one ${esc(MTA.attributeLabels[actor.system.casting?.attribute] ?? "casting Attribute")} + ${esc(pathAbility(actor, path).label)} roll at difficulty 9 needing 3 successes. ${usage ? `<small>${esc(usage)}</small>` : ""}</p></div>`;
  const choice = await DialogV2.wait({
    window: { title: `New ritual: ${data.name}`, icon: "fa-solid fa-scroll" }, classes: ["mta20", "mta-dialog", "mta-sorc-dialog"], position: { width: 600 }, rejectClose: false, content: preview,
    buttons: [{ action: "actor", label: `Add to ${actor.name}`, icon: "fa-solid fa-user-plus", default: true },
      ...(game.user.isGM || game.user.can("ITEM_CREATE") ? [{ action: "both", label: "Add, and save to Items", icon: "fa-solid fa-box-archive" }] : []),
      { action: "cancel", label: "Discard", icon: "fa-solid fa-xmark", callback: () => false }]
  });
  if (!choice || choice === "cancel") return null;
  const [made] = await actor.createEmbeddedDocuments("Item", [data]);
  if (choice === "both") {
    let folder = game.folders.find(f => f.type === "Item" && f.name === "Sorcerer Rituals");
    folder ??= await Folder.implementation.create({ name: "Sorcerer Rituals", type: "Item", color: "#2f7f78" });
    await Item.implementation.create({ ...data, folder: folder.id });
  }
  ui.notifications.info(`${data.name} added to ${actor.name}${choice === "both" ? " and to the Items sidebar (Sorcerer Rituals)" : ""}.`);
  return made;
}

/* -------------------------------------------- */
/*  Store Spell, potions and enchanted objects   */
/* -------------------------------------------- */

const PRODUCT = { alchemy: "potion", enchantment: "creation" };
const productKind = path => PRODUCT[Object.keys(PRODUCT).find(k => path.name.toLowerCase().includes(k))] ?? null;

/** After a successful Store Spell: choose the object, the trigger and the spell, then cast the spell into it. */
async function storeSpellFollowUp(actor, path) {
  const { DialogV2 } = foundry.applications.api;
  if (!path.system.spells) return ui.notifications.info(`${path.name} has no spells to store.`);
  const known = path.system.known ?? [];
  const objects = actor.items.filter(i => i.type === "tool" && i.system.kind === "stored");
  const r = await DialogV2.wait({
    window: { title: `Store a ${path.name} spell`, icon: "fa-solid fa-gem" }, classes: ["mta20", "mta-dialog", "mta-sorc-dialog"], position: { width: 520 }, rejectClose: false,
    content: `<form class="mta-roll-form"><p class="mta-dialog-lead"><span class="mta-sorc-badge">Sorcerer</span> The Store Spell ritual worked. Now cast the spell into the object (M20 Sorcerer p. 14).</p>
      <label>Object <input type="text" name="object" list="mta-store-objects" placeholder="e.g. a silver ring" value="${esc(objects[0]?.name ?? "")}"/></label>
      <datalist id="mta-store-objects">${objects.map(o => `<option value="${esc(o.name)}">`).join("")}</datalist>
      <label>Trigger <input type="text" name="trigger" placeholder="a word, a gesture, three taps on the stone"/></label>
      <label>Spell <select name="spell"><option value="">Choose the Aspects now</option>${known.map(k => `<option value="${esc(k.id)}">${esc(k.name)}</option>`).join("")}</select></label>
      <p class="mta-hint">An object holds one spell: storing another in it loses the old one. The spell is rolled now as usual; it takes effect when released.</p></form>`,
    buttons: [{ action: "ok", label: "Choose the spell", icon: "fa-solid fa-wand-sparkles", default: true, callback: (e, b) => new foundry.applications.ux.FormDataExtended(b.form).object },
      { action: "cancel", label: "Not now", icon: "fa-solid fa-xmark", callback: () => false }]
  });
  if (!r || !String(r.object ?? "").trim()) return null;
  const preset = known.find(k => k.id === r.spell) ?? null;
  return castPath(actor, path, { preset, store: { object: String(r.object).trim().slice(0, 80), trigger: String(r.trigger ?? "").trim().slice(0, 200) } });
}

async function storeInObject(actor, path, c, roll, name, aspectText) {
  const stored = { path: path.name, name: c.spellName || path.name, level: c.level, successes: roll.successes,
    note: [aspectText, c.intent].filter(Boolean).join(" · "), trigger: c.store.trigger, by: actor.name };
  const effect = `Holds ${stored.name} (${path.name} level ${c.level}, ${roll.successes} successes): ${aspectText}`;
  const have = actor.items.find(i => i.type === "tool" && i.system.kind === "stored" && i.name.toLowerCase() === c.store.object.toLowerCase());
  if (have) {
    if (have.system.stored?.path) ui.notifications.info(`The spell already in ${have.name} (${have.system.stored.name}) is lost.`);
    await have.update({ "system.stored": stored, "system.effect": effect, "system.rating": c.level });
    return have;
  }
  const [made] = await actor.createEmbeddedDocuments("Item", [{ name: c.store.object, type: "tool", img: "systems/mta20/assets/icons/tool.svg",
    system: { kind: "stored", rating: c.level, effect, stored, description: `<p>An object holding a stored spell (Store Spell, M20 Sorcerer p. 14). Whoever performs the trigger releases it.</p>` } }]);
  return made;
}

/** Release the spell stored in an object: it takes effect now. Anyone holding the object can do it. */
export async function releaseStored(actor, item) {
  const st = item?.system.stored;
  if (!st?.path) return ui.notifications.info(`${item?.name ?? "That object"} holds no spell.`);
  await item.update({ "system.stored": { path: "", name: "", level: 0, successes: 0, note: "", trigger: st.trigger, by: "" }, "system.effect": "Empty: Store Spell can fill it again." });
  playLook(actor, st.path, Math.max(1, st.level), "success", st.successes);
  return ChatMessage.implementation.create({ speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<div class="mta-card"><h3><span class="mta-sorc-badge">Sorcerer</span> ${esc(st.name)} bursts from ${esc(item.name)}</h3><p>${esc(st.path)}, level ${st.level}: ${esc(st.note)} (${st.successes} success${st.successes === 1 ? "" : "es"}).${st.trigger ? ` Trigger: ${esc(st.trigger)}.` : ""}${st.by && st.by !== actor.name ? ` Stored by ${esc(st.by)}.` : ""}</p></div>`,
    flags: { mta20: { kind: "sorcery-release" } } });
}

/** After a successful Alchemy recipe or Enchantment creation: make the potion or the object. */
async function makeProduct(actor, path, ritual, roll) {
  const { DialogV2 } = foundry.applications.api;
  const kind = productKind(path);
  const potion = kind === "potion";
  const r = await DialogV2.wait({
    window: { title: potion ? "Bottle the preparation" : "Finish the creation", icon: potion ? "fa-solid fa-flask" : "fa-solid fa-ring" }, classes: ["mta20", "mta-dialog", "mta-sorc-dialog"], position: { width: 480 }, rejectClose: false,
    content: `<form class="mta-roll-form"><p class="mta-dialog-lead"><span class="mta-sorc-badge">Sorcerer</span> ${esc(ritual.name)} worked (${roll.successes} success${roll.successes === 1 ? "" : "es"}).</p>
      <p class="mta-hint">${esc(ritual.system.effect)}</p>
      <label>Name <input type="text" name="name" value="${esc(ritual.name)}"/></label>
      ${potion ? `<label>Doses <input type="number" name="uses" value="1" min="1" max="99"/></label>` : ""}
      <p class="mta-hint">It goes on ${esc(actor.name)}'s sheet${potion ? " and can be dragged to whoever will drink or use it" : ", ready to give to its owner"}.</p></form>`,
    buttons: [{ action: "ok", label: "Create the item", icon: "fa-solid fa-plus", default: true, callback: (e, b) => new foundry.applications.ux.FormDataExtended(b.form).object },
      { action: "cancel", label: "Not now", icon: "fa-solid fa-xmark", callback: () => false }]
  });
  if (!r) return null;
  const [made] = await actor.createEmbeddedDocuments("Item", [{ name: String(r.name || ritual.name).slice(0, 80), type: "tool", img: "systems/mta20/assets/icons/tool.svg",
    system: { kind, rating: ritual.system.level, effect: ritual.system.effect, uses: potion ? Math.max(1, num(r.uses, 1)) : 0,
      description: `${ritual.system.description ?? ""}<p class="mta-hint"><em>Made by ${esc(actor.name)} with ${esc(ritual.name)} (${esc(path.name)} ${ritual.system.level}), ${roll.successes} success${roll.successes === 1 ? "" : "es"}.</em></p>` } }]);
  ui.notifications.info(`${made.name} is on ${actor.name}'s sheet.`);
  return made;
}

/** Use one dose of a potion or powder; the bottle stays at 0 until it's thrown away. */
export async function useDose(actor, item) {
  if (!item || item.system.uses < 1) return ui.notifications.info(`${item?.name ?? "It"} is used up.`);
  const left = item.system.uses - 1;
  await item.update({ "system.uses": left });
  return ChatMessage.implementation.create({ speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content: `<div class="mta-card"><h3><span class="mta-sorc-badge">Sorcerer</span> ${esc(item.name)} is used</h3><p>${esc(item.system.effect)}</p><p class="mta-hint">${left} dose${left === 1 ? "" : "s"} left.</p></div>`,
    flags: { mta20: { kind: "sorcery-dose" } } });
}
