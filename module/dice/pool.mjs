/**
 * The Storyteller dice engine: d10 pools against a difficulty (M20 Chapter Eight).
 *  - each die at or above the difficulty is a success; a 10 on a specialty counts twice
 *  - each 1 cancels one success ("rule of one"), except on damage and soak rolls
 *  - no successes and at least one 1 is a botch
 *  - a Willpower point adds one automatic success that 1s cannot cancel, so it prevents a botch
 *  - difficulties above 10 are rolled at 10, and each point over 10 asks for one extra success (M20, Difficulties Above 10)
 *    by the success any roll needs: +3 over 10 needs at least three successes (M20 p. 503)
 */
import { t } from "../i18n.mjs";

export const TEMPLATE_ROOT = "systems/mta20/templates";

export function messageOptions() {
  try { return { messageMode: game.settings.get("core", "messageMode") }; }
  catch { return {}; }
}

export function render(path, data) {
  return foundry.applications.handlebars.renderTemplate(`${TEMPLATE_ROOT}/${path}`, data);
}

/**
 * Extra successes a difficulty over 10 asks for, on top of what the roll needs anyway: one per point over 10, so 11
 * needs 2 in all, 12 needs 3, 13 needs 4; an Effect needing N needs N + (difficulty − 10). This follows the worked
 * example in "Difficulties Above 10" and the Thresholds option; the note under the p. 503 chart reads one fewer.
 */
export function overTenExtra(difficulty) { return Math.max(0, Math.floor(Number(difficulty) || 0) - 10); }

/**
 * Roll a pool and evaluate it. Returns the evaluated result without posting it.
 * @param {object} o
 * @param {number} o.pool             number of dice
 * @param {number} o.difficulty       target number (may exceed 10)
 * @param {boolean} [o.specialty]     10s count double
 * @param {boolean} [o.willpower]     spend Willpower for an automatic success
 * @param {boolean} [o.ignoreOnes]    damage and soak rolls: 1s neither cancel nor botch
 * @param {number} [o.autoSuccesses]  other automatic successes (e.g. Forces adds 1 to damage)
 */
export async function evaluatePool({ pool, difficulty = 6, specialty = false, willpower = false, ignoreOnes = false, autoSuccesses = 0, needed = 1 }) {
  needed = Math.max(1, Math.floor(needed) || 1);
  pool = Math.max(0, Math.floor(pool));
  let diff = Math.max(2, Math.floor(difficulty));
  // Over 10: each point over costs one extra success, so 11 needs two, 13 needs four (see overTenExtra).
  const extraNeeded = overTenExtra(diff);
  diff = Math.min(diff, 10);
  const roll = new Roll(pool > 0 ? `${pool}d10` : "0");
  await roll.evaluate();
  const results = pool > 0 ? roll.dice[0].results.map(r => r.result) : [];
  let raw = 0, ones = 0;
  const dice = results.map(v => {
    let cls = "fail";
    if (v === 1) { ones++; cls = ignoreOnes ? "fail" : "one"; }
    else if (v >= diff) {
      const dbl = specialty && v === 10;
      raw += dbl ? 2 : 1;
      cls = v === 10 ? (dbl ? "ten double" : "ten") : "hit";
    }
    return { value: v, cls };
  }).sort((a, b) => b.value - a.value);
  const wp = willpower ? 1 : 0;
  const net = ignoreOnes ? raw : Math.max(0, raw - ones);
  const total = net + wp + autoSuccesses;
  const botch = !ignoreOnes && raw === 0 && ones > 0 && wp === 0 && autoSuccesses === 0;
  const successes = Math.max(0, total - extraNeeded);
  let outcome = "failure", outcomeLabel = t("MTA20.Dice.Outcome.Failure"), degree = "";
  if (botch) {
    outcome = "botch";
    outcomeLabel = ones >= 3 ? t("MTA20.Dice.Outcome.BotchTimes", { n: ones }) : ones === 2 ? t("MTA20.Dice.Outcome.DoubleBotch") : t("MTA20.Dice.Outcome.Botch");
  } else if (successes > 0) {
    outcome = "success";
    outcomeLabel = t(successes === 1 ? "MTA20.Dice.Outcome.SuccessOne" : "MTA20.Dice.Outcome.SuccessOther", { n: successes });
    // Degrees of success (M20 p. 387)
    degree = t(`MTA20.Dice.Degree.${["", "Marginal", "Moderate", "Complete", "Exceptional"][successes] ?? "Phenomenal"}`);
  } else if (extraNeeded && total > 0) outcomeLabel = t("MTA20.Dice.Outcome.NotEnough", { total, need: extraNeeded + 1 });
  // A stated number of successes needed (M20 p. 387): reaching it succeeds, falling short fails, a botch is still a botch.
  if (needed > 1 && !botch) {
    if (successes >= needed) { outcome = "success"; outcomeLabel = t("MTA20.Dice.Outcome.NeededSuccess", { n: successes, needed }); }
    else { outcome = "failure"; outcomeLabel = t("MTA20.Dice.Outcome.NeededFailure", { n: successes, needed }); degree = ""; }
  }
  return { roll, dice, pool, difficulty: diff, requestedDifficulty: difficulty, extraNeeded, minSuccesses: extraNeeded + 1, specialty, willpower: !!wp,
    ignoreOnes, raw, ones, autoSuccesses, successes, botch, outcome, outcomeLabel, degree, needed: needed > 1 ? needed : 0 };
}

/**
 * Roll a pool and post the styled card to chat.
 * @param {object} o  evaluatePool options plus:
 * @param {Actor}  [o.actor]
 * @param {string} o.title         card heading, e.g. "Dexterity + Firearms"
 * @param {string} [o.subtitle]
 * @param {string} [o.kind]        standard | magick | attack | damage | soak | backlash | extended
 * @param {object} [o.flags]       extra data stored on the message for follow-up buttons
 * @param {string} [o.extraHtml]   additional HTML under the result
 * @param {Array}  [o.buttons]     [{action, label, icon, data}]
 */
/**
 * "Stamina 2 + Armour 4 (Riot vest) = 6": how a pool was made, from parts [{label, value}]. Zero parts are left out
 * unless marked keep (a trait at 0) or note (shown as words only); a pool smaller than the parts' total says why.
 */
export function poolBreakdown(parts, pool) {
  const list = (parts ?? []).filter(p => p && p.label && (p.value || p.keep || parts.length === 1));
  if (!list.length) return "";
  const sum = list.reduce((t, p) => t + (Number(p.value) || 0), 0);
  const text = list.map((p, i) => {
    const v = Number(p.value) || 0;
    const term = p.note && !v ? p.label : `${p.label} ${Math.abs(v)}`;
    return i === 0 ? (v < 0 ? `−${term}` : term) : `${v < 0 ? "−" : "+"} ${term}`;
  }).join(" ");
  if (list.length === 1 && pool === sum) return text;
  const tail = pool < sum ? ` ${t(pool === 0 && sum < 0 ? "MTA20.Dice.Breakdown.Rolled" : "MTA20.Dice.Breakdown.RolledShared", { sum, pool })}` : ` = ${pool}`;
  return `${text}${sum < 0 && pool === 0 ? ` ${t("MTA20.Dice.Breakdown.NoDice", { sum })}` : tail}`;
}

export async function rollPool(o) {
  const actor = o.actor ?? null;
  if (o.willpower && actor) {
    const wp = actor.system.willpower;
    if (wp.value <= 0) {
      ui.notifications.warn(t("MTA20.Dice.Warn.NoWillpowerToSpend", { name: actor.name }));
      o.willpower = false;
    } else await actor.update({ "system.willpower.value": wp.value - 1 });
  }
  const r = await evaluatePool(o);
  const content = await render("chat/roll-card.hbs", {
    ...r, title: o.title, subtitle: o.subtitle ?? "", kind: o.kind ?? "standard",
    actorName: actor?.name ?? "", img: actor?.img ?? "", extraHtml: o.extraHtml ?? "",
    breakdown: o.breakdown ?? poolBreakdown(o.parts, Math.max(0, Number(o.pool) || 0)),
    buttons: o.buttons ?? [], penalty: o.penalty ?? 0
  });
  const msg = await ChatMessage.implementation.create({
    speaker: ChatMessage.implementation.getSpeaker({ actor }),
    content,
    rolls: [r.roll],
    flags: { mta20: { kind: o.kind ?? "standard", successes: r.successes, botch: r.botch, outcome: r.outcome, ...(o.flags ?? {}) } },
    // A secret roll (asked for privately): only the roller and the Storyteller see it.
    ...(o.whisper?.length ? { whisper: o.whisper } : {})
  }, o.whisper?.length ? { messageMode: "gm" } : messageOptions());
  return { ...r, message: msg };
}
