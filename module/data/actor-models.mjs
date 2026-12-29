import { MTA } from "../config.mjs";
import { t } from "../i18n.mjs";

const F = foundry.data.fields;
const int = (initial = 0, min = 0, max = 99) => new F.NumberField({ required: true, nullable: false, integer: true, initial, min, max });
const str = (initial = "") => new F.StringField({ required: true, blank: true, initial });
const trait = (initial = 0, max = 10) => new F.SchemaField({ value: int(initial, 0, max), spec: str() });
const track = (value = 0, max = 0, cap = 100) => new F.SchemaField({ value: int(value, 0, cap), max: int(max, 0, cap) });

/** Fields shared by every actor that has a full set of Attributes and Abilities. */
function characterSchema() {
  const attributes = {};
  for (const keys of Object.values(MTA.attributes)) for (const k of keys) attributes[k] = trait(1, 10);
  const abilities = {};
  for (const keys of Object.values(MTA.abilities)) for (const k of keys) abilities[k] = trait(0, 10);
  return {
    identity: new F.SchemaField({
      player: str(), chronicle: str(), concept: str(), nature: str(), demeanor: str(),
      essence: str(), affiliation: str(), sect: str(), rank: str(),
      // Ages on the story's clock (clock.mjs): a birth date "YYYY-MM-DD"; someone who doesn't age keeps ageFixed.
      born: str(), ageless: new F.BooleanField({ initial: false }), ageFixed: int(0, 0, 9999)
    }),
    attributes: new F.SchemaField(attributes),
    abilities: new F.SchemaField(abilities),
    health: new F.SchemaField({
      bashing: int(0, 0, 50), lethal: int(0, 0, 50), aggravated: int(0, 0, 50),
      extra: int(0, 0, 20), value: int(7, 0, 50), max: int(7, 0, 50)
    }),
    willpower: track(5, 5, 10),
    experience: new F.SchemaField({ total: int(0, 0, 9999), spent: int(0, 0, 9999), log: str() }),
    soak: new F.SchemaField({ lethal: new F.BooleanField({ initial: false }), aggravated: new F.BooleanField({ initial: false }), bonus: int(0, 0, 20) }),
    biography: new F.HTMLField({ required: true, blank: true }),
    notes: new F.HTMLField({ required: true, blank: true })
  };
}

class CharacterData extends foundry.abstract.TypeDataModel {
  static defineSchema() { return characterSchema(); }

  prepareDerivedData() {
    this._prepareHealth();
    const a = this.attributes;
    this.initiative = { rating: a.dexterity.value + a.wits.value };
  }

  /** Build the seven-box health track, sorted aggravated > lethal > bashing, and derive the wound penalty. */
  _prepareHealth() {
    const h = this.health;
    // Mooks (M20 p. 414): nameless extras have four health levels.
    const mook = !!this.parent?.flags?.mta20?.mook && this.parent?.type !== "mage";
    const levels = (mook ? MOOK_LEVELS.map(l => ({ ...l, label: t(`MTA20.Actor.Health.Mook.${l.key}`) })) : MTA.healthLevels.map(l => ({ ...l })));
    for (let i = 0; i < h.extra; i++) levels.splice(levels.length - 1, 0, { key: `extra${i}`, label: MTA.healthLevels[0].label, penalty: 0 });
    const n = levels.length;
    const agg = Math.min(h.aggravated, n), leth = Math.min(h.lethal, n - agg), bash = Math.min(h.bashing, n - agg - leth);
    levels.forEach((l, i) => {
      l.state = i < agg ? "aggravated" : i < agg + leth ? "lethal" : i < agg + leth + bash ? "bashing" : "";
      l.mark = { aggravated: "✱", lethal: "✕", bashing: "╱" }[l.state] ?? "";
    });
    const filled = agg + leth + bash;
    h.levels = levels;
    h.max = n;
    h.value = Math.max(n - filled, 0);
    h.filled = filled;
    const current = filled > 0 ? levels[filled - 1] : null;
    h.status = current ? current.label : t("MTA20.Actor.Health.Healthy");
    h.penalty = current ? (current.penalty ?? -99) : 0;
    h.incapacitated = filled >= n;
    h.dead = h.bashing + h.lethal + h.aggravated > n;
    if (h.dead) h.status = t("MTA20.Actor.Health.Dead");
    if (mook && filled >= n && !h.dead) h.status = t("MTA20.Actor.Health.OutOfFight");
    h.mook = mook;
    // Recovery time (M20 pp. 406, 446): each level by its row, bashing in hours, lethal and aggravated in days.
    let hours = 0, days = 0;
    levels.forEach((l, i) => { const row = Math.min(i, 6); if (l.state === "bashing") hours += HEAL_HOURS[row]; else if (l.state) days += HEAL_DAYS[row]; });
    h.healText = !filled ? "" : healText(days, hours, !!days && filled >= 3);
    h.move = mook ? "" : moveText(Math.min(filled, MOVE.length - 1));
  }

  get woundPenalty() { return this.health.penalty <= -99 ? 0 : this.health.penalty; }
}

const MOOK_LEVELS = [{ key: "healthy", label: "Healthy", penalty: 0 }, { key: "hurt", label: "Hurt", penalty: -1 }, { key: "wounded", label: "Wounded", penalty: -2 }, { key: "crippled", label: "Crippled", penalty: -5 }];
const HEAL_HOURS = [1, 1, 1, 1, 3, 6, 12];
const HEAL_DAYS = [1, 3, 7, 30, 60, 90, 150];
/** Movement by levels filled (M20 p. 406): "" or the key of what's left. */
const MOVE = ["", "", "", "Half", "NoRunning", "Hobble", "Crawl", "None"];
const moveText = i => MOVE[i] ? t(`MTA20.Actor.Health.Move.${MOVE[i]}`) : "";
const fmtDays = d => d >= 60 ? t("MTA20.Actor.Health.Months", { n: Math.round(d / 30) }) : d >= 14 ? t("MTA20.Actor.Health.Weeks", { n: Math.round(d / 7) })
  : t(d > 1 ? "MTA20.Actor.Health.Days" : "MTA20.Actor.Health.Day", { n: d });
const fmtHours = h => t(h > 1 ? "MTA20.Actor.Health.Hours" : "MTA20.Actor.Health.Hour", { n: h });
/** "Heals in about 11 days and 4 hours of rest." (with the warning about untreated lethal wounds when it applies). */
function healText(days, hours, worse) {
  const time = days && hours ? t("MTA20.Actor.Health.DaysAndHours", { days: fmtDays(days), hours: fmtHours(hours) }) : days ? fmtDays(days) : fmtHours(hours);
  return t(worse ? "MTA20.Actor.Health.HealsWorse" : "MTA20.Actor.Health.Heals", { time });
}

export class MageData extends CharacterData {
  static defineSchema() {
    const spheres = {};
    for (const k of MTA.spheres) spheres[k] = trait(0, 10);
    return {
      ...characterSchema(),
      arete: int(1, 0, 10),
      spheres: new F.SchemaField(spheres),
      wheel: new F.SchemaField({ quintessence: int(0, 0, 20), paradox: int(0, 0, 20), permanent: int(0, 0, 20) }),
      focus: new F.SchemaField({ paradigm: str(), practice: str(), instruments: str() }),
      resonance: new F.ArrayField(new F.SchemaField({ name: str(), kind: str("temperamental"), value: int(1, 0, 5) })),
      technocratic: new F.BooleanField({ initial: false })
    };
  }

  prepareDerivedData() {
    super.prepareDerivedData();
    const w = this.wheel;
    // Paradox cancels Quintessence on the shared 20-box wheel (M20 p. 331).
    w.overlap = Math.max(0, w.quintessence + w.paradox - 20);
    w.boxes = Array.from({ length: 20 }, (_, i) => {
      if (i < w.quintessence) return "q";
      if (i >= 20 - w.paradox) return i >= 20 - w.permanent ? "pp" : "p";
      return "";
    });
    // Arete is capped by permanent Willpower for casting (M20 p. 329).
    this.effectiveArete = Math.min(this.arete, Math.max(this.willpower.max, 0));
    this.highestSphere = Math.max(0, ...MTA.spheres.map(k => this.spheres[k].value));
  }
}

export class MortalData extends CharacterData {
  static defineSchema() {
    return {
      ...characterSchema(),
      faith: int(0, 0, 10),
      quintessence: int(0, 0, 20),
      // A Device or Talisman's Paradox lands on whoever uses it (M20 pp. 651-652): a wheel for that.
      wheel: new F.SchemaField({ quintessence: int(0, 0, 20), paradox: int(0, 0, 20), permanent: int(0, 0, 20) })
    };
  }
}

/**
 * A sorcerer (M20 Sorcerer): an unAwakened hedge magician or psychic. Attributes and Abilities like any character,
 * Numina as Path / Ritual / Phenomenon items; no Arete, Spheres or Paradox. The casting Attribute is used for every
 * spell and ritual; the Affinity Path is cheaper to raise. Hung spells wait to be released in one turn.
 */
export class SorcererData extends CharacterData {
  static defineSchema() {
    return {
      ...characterSchema(),
      casting: new F.SchemaField({ attribute: str("intelligence"), affinity: str() }),
      style: str("hedge"),
      quintessence: int(0, 0, 20),
      hung: new F.ArrayField(new F.SchemaField({ id: str(), name: str(), path: str(), ritual: str(), level: int(0, 0, 10), successes: int(0, 0, 60), note: str() })),
      // A Device or Talisman's Paradox lands on whoever uses it (M20 pp. 651-652).
      wheel: new F.SchemaField({ quintessence: int(0, 0, 20), paradox: int(0, 0, 20), permanent: int(0, 0, 20) })
    };
  }
}

/**
 * A creature or monster: a zombie, a ghoul, a beast, a Nephandic horror. Full Attributes and Abilities like a mortal,
 * plus a threat scale and its weaknesses; powers are Power items, natural attacks are weapons. Never a Sleeper witness.
 */
export class CreatureData extends CharacterData {
  static defineSchema() {
    return {
      ...characterSchema(),
      scale: str("threat"),
      weaknesses: str()
    };
  }
}

export class SpiritData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      identity: new F.SchemaField({ concept: str(), affiliation: str(), sect: str() }),
      willpower: track(5, 5, 10),
      rage: track(3, 3, 10),
      gnosis: track(3, 3, 10),
      essence: track(20, 20, 200),
      soak: new F.SchemaField({ bonus: int(0, 0, 20) }),
      initiativeBonus: int(0, 0, 30),
      biography: new F.HTMLField({ required: true, blank: true }),
      notes: new F.HTMLField({ required: true, blank: true })
    };
  }

  prepareDerivedData() {
    // Spirits roll Willpower for initiative, attack with Willpower, damage with Rage, soak with Willpower (M20 p. 417).
    this.initiative = { rating: this.willpower.max + this.initiativeBonus };
    // Essence doubles as the spirit's health.
    this.health = { value: this.essence.value, max: this.essence.max, penalty: 0 };
  }

  get woundPenalty() { return 0; }
}
