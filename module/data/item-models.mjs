import { MTA } from "../config.mjs";

const F = foundry.data.fields;
const int = (initial = 0, min = 0, max = 99) => new F.NumberField({ required: true, nullable: false, integer: true, initial, min, max });
const str = (initial = "") => new F.StringField({ required: true, blank: true, initial });
const html = () => new F.HTMLField({ required: true, blank: true });
const bool = (initial = false) => new F.BooleanField({ initial });
/** description: the general rules text; detail: what this item is for this particular character (who the Ally is, what the Resources are). */
const base = () => ({ description: html(), source: str(), detail: str() });
const sphereLevels = () => {
  const s = {};
  for (const k of MTA.spheres) s[k] = int(0, 0, 5);
  return new F.SchemaField(s);
};

/** Shared helper: "Forces 3, Prime 2" from a sphere-level object. */
function sphereText(spheres, technocratic = false) {
  return MTA.spheres.filter(k => spheres[k] > 0)
    .map(k => `${(technocratic && MTA.sphereTechLabels[k]) || MTA.sphereLabels[k]} ${spheres[k]}`).join(", ");
}

export class AbilityData extends foundry.abstract.TypeDataModel {
  static defineSchema() { return { ...base(), group: str("talent"), value: int(0, 0, 10), spec: str() }; }
}

export class BackgroundData extends foundry.abstract.TypeDataModel {
  static defineSchema() { return { ...base(), value: int(0, 0, 10), max: int(5, 1, 10) }; }
}

export class MeritData extends foundry.abstract.TypeDataModel {
  static defineSchema() { return { ...base(), value: int(1, 0, 10), cost: str(), category: str("other") }; }
}

export class RoteData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      ...base(),
      spheres: sphereLevels(),
      style: str("coincidental"),
      faction: str(), practice: str(), instruments: str(),
      successes: str(),
      /** Optional dice pool when a rote calls for a mundane roll as well (e.g. aiming). */
      roll: new F.SchemaField({ attribute: str(), ability: str() })
    };
  }
  prepareDerivedData() {
    this.highest = Math.max(0, ...MTA.spheres.map(k => this.spheres[k]));
    this.sphereText = sphereText(this.spheres);
  }
}

export class WeaponData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      ...base(),
      kind: str("melee"),
      attribute: str("dexterity"),
      ability: str("melee"),
      difficulty: int(6, 2, 10),
      damage: new F.SchemaField({ base: int(0, 0, 30), strength: bool(true), type: str("lethal") }),
      range: int(0, 0, 2000), rate: int(1, 0, 30), clip: int(0, 0, 500), ammo: int(0, 0, 500),
      conceal: str(), equipped: bool(true)
    };
  }
  prepareDerivedData() {
    const d = this.damage;
    this.damageText = `${d.strength ? "Str" + (d.base ? ` + ${d.base}` : "") : d.base} ${(MTA.damageTypes[d.type] ?? d.type).toLowerCase()}`;
  }
}

export class ArmorData extends foundry.abstract.TypeDataModel {
  static defineSchema() { return { ...base(), rating: int(1, 0, 10), penalty: int(0, 0, 10), equipped: bool(true),
      soaks: new F.StringField({ required: true, initial: "lethal", choices: ["bashing", "lethal", "aggravated"] }) }; }
}

export class WonderData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      ...base(),
      kind: str("talisman"),
      rating: int(1, 0, 10),
      arete: int(0, 0, 10),
      spheres: sphereLevels(),
      quintessence: new F.SchemaField({ value: int(0, 0, 200), max: int(0, 0, 200) }),
      backgroundCost: int(0, 0, 50),
      technocratic: bool(false),
      convention: str(),
      vulgar: bool(false)
    };
  }
  prepareDerivedData() {
    this.highest = Math.max(0, ...MTA.spheres.map(k => this.spheres[k]));
    this.sphereText = sphereText(this.spheres, this.technocratic);
  }
}

export class SphereData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      ...base(),
      key: str("correspondence"),
      techName: str(),
      specialties: str(),
      ranks: new F.ArrayField(new F.SchemaField({ rank: int(1, 1, 5), title: str(), html: html() }))
    };
  }
}

export class PowerData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return { ...base(), kind: str("charm"), value: int(0, 0, 10), cost: str(), pool: str(), difficulty: int(6, 0, 10) };
  }
}

export class GearData extends foundry.abstract.TypeDataModel {
  static defineSchema() { return { ...base(), quantity: int(1, 0, 9999) }; }
}

/** A Tradition, Convention, Disparate Craft or other faction. Dropping it on a character sets their affiliation. */
export class AffiliationData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      ...base(),
      category: str("Traditions"),
      technocratic: bool(false),
      affinity: new F.ArrayField(new F.StringField({ choices: MTA.spheres })),
      affinityNote: str(),
      altNames: str()
    };
  }
  prepareDerivedData() {
    this.affinityText = this.affinity.length ? this.affinity.map(k => (this.technocratic && MTA.sphereTechLabels[k]) || MTA.sphereLabels[k]).join(", ") : "Any Sphere";
  }
}

/** A sect, House or Methodology within an affiliation. */
export class SectData extends foundry.abstract.TypeDataModel {
  static defineSchema() { return { ...base(), affiliation: str() }; }
}

/** A personality Archetype, used for both Nature and Demeanor. */
export class ArchetypeData extends foundry.abstract.TypeDataModel {
  static defineSchema() { return { ...base(), willpower: str() }; }
}

/** A character concept (M20 p. 250): Activist, Artist, Criminal and so on. Dropping it on a character sets their concept. */
export class ConceptData extends foundry.abstract.TypeDataModel {
  static defineSchema() { return { ...base(), examples: str() }; }
}

/**
 * Focus (M20 pp. 565-601): a Paradigm, Practice or Instrument. related = associated practices, paradigms or
 * instruments; abilities = a practice's usual Abilities; resonance = common Resonance traits.
 */
export class FocusData extends foundry.abstract.TypeDataModel {
  static defineSchema() { return { ...base(), related: str(), abilities: str(), resonance: str() }; }
}

/** An Avatar Essence: Dynamic, Pattern, Primordial, Questing. */
export class EssenceData extends foundry.abstract.TypeDataModel {
  static defineSchema() { return { ...base(), seeks: str() }; }
}
