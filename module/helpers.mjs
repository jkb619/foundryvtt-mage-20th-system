import { MTA } from "./config.mjs";
import { t } from "./i18n.mjs";
import { tierAllows } from "./tiers.mjs";

const SafeString = (s) => new Handlebars.SafeString(s);

export function registerHelpers() {
  /**
   * Clickable dot row: {{mtaDots value 5 "system.attributes.strength.value"}}
   * A five-dot row grows to ten when the trait is above 5 (creatures and horrors go to 10), so Strength 10
   * no longer looks the same as Strength 5.
   */
  Handlebars.registerHelper("mtaDots", (value, max, path, options) => {
    const cls = options?.hash?.cls ?? "";
    const min = options?.hash?.min ?? 0;
    const grown = max === 5 && value > 5;
    if (grown) max = 10;
    let out = `<span class="mta-dots ${cls}${grown ? " wide" : ""}" data-path="${path}" data-min="${min}">`;
    for (let i = 1; i <= max; i++) {
      out += `<span class="mta-dot${i <= value ? " on" : ""}${i > 5 ? " high" : ""}" data-action="setDots" data-value="${i}" data-tooltip="${i}"></span>`;
      if (max > 5 && i === 5) out += `<span class="mta-dot-gap"></span>`;
    }
    return SafeString(out + "</span>");
  });

  /** Square boxes for temporary pools: {{mtaBoxes value max path}} */
  Handlebars.registerHelper("mtaBoxes", (value, max, path, options) => {
    const of = options?.hash?.of ?? max;
    let out = `<span class="mta-boxes" data-path="${path}">`;
    for (let i = 1; i <= of; i++) {
      const disabled = i > max;
      out += `<span class="mta-box${i <= value ? " on" : ""}${disabled ? " off" : ""}" ${disabled ? "" : `data-action="setDots" data-value="${i}"`}></span>`;
    }
    return SafeString(out + "</span>");
  });

  /** Dots for the Character Builder (spec paths, "dot" action). */
  Handlebars.registerHelper("mtaBDots", (value, max, path, options) => {
    const min = options?.hash?.min ?? 0;
    let out = `<span class="mta-dots" data-path="${path}" data-min="${min}">`;
    for (let i = 1; i <= max; i++) out += `<span class="mta-dot${i <= value ? " on" : ""}" data-action="dot" data-value="${i}"></span>`;
    return SafeString(out + "</span>");
  });
  Handlebars.registerHelper("mtaSphereGlyph", (key) => SafeString(`<img class="mta-glyph" src="systems/mta20/assets/glyphs/${key}.svg" alt=""/>`));
  Handlebars.registerHelper("mtaEq", (a, b) => a === b);
  // The tier lets the AI show at all (Basic hides it): for "set up the AI" hints, which mean nothing at Basic.
  Handlebars.registerHelper("mtaAiTier", () => tierAllows("ai"));
  Handlebars.registerHelper("mtaBaseName", p => decodeURIComponent(String(p ?? "").split("/").pop()));
  Handlebars.registerHelper("mtaOr", (...args) => args.slice(0, -1).some(Boolean));
  Handlebars.registerHelper("mtaGt", (a, b) => a > b);
  // The casting styles with their labels and base difficulty (the era renames them: Elegant / Uncanny / Catastrophic).
  Handlebars.registerHelper("mtaCastStyles", () => Object.values(MTA.castingStyles));
  Handlebars.registerHelper("mtaInc", (n) => Number(n) + 1);
  // A speciality's marker: ★ when it counts (4+ dots: a 10 is two successes when it fits), ◇ while it is only flavour.
  Handlebars.registerHelper("mtaSpecFlag", (spec, value) => {
    if (!String(spec ?? "").trim()) return "";
    const on = Number(value) >= 4;
    const tip = on ? t("MTA20.Core.SpecFlag.Applies") : t("MTA20.Core.SpecFlag.Flavour");
    return new Handlebars.SafeString(`<span class="mta-spec-flag${on ? " on" : ""}" data-tooltip="${tip}">${on ? "★" : "◇"}</span>`);
  });
  Handlebars.registerHelper("mtaSigned", (n) => (n > 0 ? `+${n}` : `${n}`));
  Handlebars.registerHelper("mtaLabel", (group, key) => MTA.label(group, key));
  Handlebars.registerHelper("mtaRange", (n) => Array.from({ length: n }, (_, i) => i));
  Handlebars.registerHelper("mtaJoin", (arr, sep) => (Array.isArray(arr) ? arr.join(typeof sep === "string" ? sep : ", ") : ""));
}

export async function preloadTemplates() {
  const root = "systems/mta20/templates";
  const parts = [
    "actor/parts/header.hbs", "actor/parts/tabs.hbs", "actor/parts/traits.hbs", "actor/parts/magick.hbs",
    "actor/parts/combat.hbs", "actor/parts/advantages.hbs", "actor/parts/bio.hbs", "actor/parts/spirit.hbs", "actor/parts/numina.hbs",
    "actor/parts/item-list.hbs", "actor/parts/turn.hbs", "actor/parts/health.hbs", "apps/welcome-content.hbs"
  ];
  return foundry.applications.handlebars.loadTemplates(parts.map(p => `${root}/${p}`));
}
