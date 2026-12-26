/**
 * Card lint (QA): reads chat cards for output that contradicts itself, breaks a rule the card itself states, or shows
 * broken text. Used by the smoke test (every card a run makes) and the video shoots. Not loaded in play.
 *
 * lintCard({ text, html, flags }) → [problem strings]; lintMessages(messages) → [{ id, title, problems }].
 * Checks, each from what the card says (English cards):
 *  - broken text: a raw MTA20.* key, NaN, undefined, [object Object];
 *  - a defence that avoided or unravelled everything, yet says it still hit or that the Effect holds;
 *  - defence arithmetic: "a successes − Defence b = c successes" with c ≠ max(0, a − b);
 *  - damage offered after every success was cancelled (a damage button on a card whose flags say 0 left);
 *  - a damage button for 0 dice;
 *  - a stun note whose damage is below the Stamina it names;
 *  - Paradox gained by a successful coincidental casting (M20 p. 501: only a botch costs Paradox then).
 */
const N = s => Number(String(s).replace(/[^\d-]/g, ""));

export function lintCard({ text = "", html = "", flags = {} } = {}) {
  const out = [];
  const t = String(text).replace(/\s+/g, " ");
  if (/\bMTA20\.[A-Za-z]/.test(t)) out.push("raw text key shown");
  if (/\bNaN\b|\bundefined\b|\[object Object\]/.test(t)) out.push("broken value shown (NaN / undefined / object)");
  const avoided = /\bavoids the attack\b|\bcountermagick unravels\b/i.test(t);
  if (avoided && /\bstill a hit\b|\bEffect holds\b/i.test(t)) out.push("says the attack was avoided and that it still hit");
  for (const m of t.matchAll(/(\d+) success(?:es)? − [^=\d]*?(\d+) = (\d+) success/g)) {
    const [a, b, c] = [N(m[1]), N(m[2]), N(m[3])];
    if (c !== Math.max(0, a - b)) out.push(`defence arithmetic: ${a} − ${b} shown as ${c}`);
  }
  const d = flags?.defence;
  const dmgBtn = /data-mta-action="(damage|magickDamage)"/.test(html);
  if (d && (d.left ?? 1) <= 0 && dmgBtn) out.push("offers damage after every success was cancelled");
  if (/Roll damage[^(]*\(0 /i.test(t)) out.push("offers a damage roll of 0 dice");
  for (const m of t.matchAll(/(\d+) damage ≥ Stamina (\d+)/g)) if (N(m[1]) < N(m[2])) out.push(`stun with ${m[1]} damage below Stamina ${m[2]}`);
  if (/\bCoincidental\b/.test(t) && !/\bbotch/i.test(t) && /Paradox gained: [1-9]/.test(t) && flags?.outcome === "success") out.push("Paradox gained by a successful coincidental casting");
  return out;
}

/** Lint chat messages (Foundry ChatMessage documents). */
export function lintMessages(messages) {
  const res = [];
  for (const m of messages) {
    const el = document.createElement("div"); el.innerHTML = m.content ?? "";
    const problems = lintCard({ text: el.textContent, html: m.content ?? "", flags: m.flags?.mta20 ?? {} });
    if (problems.length) res.push({ id: m.id, title: (el.querySelector("h3")?.textContent ?? "").trim().slice(0, 80), problems });
  }
  return res;
}
