import { MTA } from "../config.mjs";
import { t } from "../i18n.mjs";
import { techSphereName } from "../rules/optional-rules.mjs";

const F = foundry.data.fields;
const int = (initial = 0, min = 0, max = 99) => new F.NumberField({ required: true, nullable: false, integer: true, initial, min, max });
const str = (initial = "") => new F.StringField({ required: true, blank: true, initial });
const html = () => new F.HTMLField({ required: true, blank: true });
const bool = (initial = false) => new F.BooleanField({ initial });
/** description: the general rules text; detail: what this item is for this particular character (who the Ally is, what the Resources are). */
/** sound: the item's own sound (a file in the Data folder), played when it's used, cast, fired or soaks a blow; empty = the usual one. */
/** syrinscape / syrinscapeName: a Syrinscape sound effect ("e:<id>") from the Storyteller's library, played instead when the table uses Syrinscape. */
/** Bonuses an item gives one kind of roll (dice/bonuses.mjs): what to, how much (dice or difficulty), and when. */
const bonuses = () => new F.ArrayField(new F.SchemaField({ applies: str("all"), kind: str("dice"), value: int(1, -10, 10), when: str("always") }));
const base = () => ({ description: html(), source: str(), detail: str(), sound: str(), syrinscape: str(), syrinscapeName: str() });
const sphereLevels = () => {
  const s = {};
  for (const k of MTA.spheres) s[k] = int(0, 0, 5);
  return new F.SchemaField(s);
};

/** Shared helper: "Forces 3, Prime 2" from a sphere-level object. */
function sphereText(spheres, technocratic = false) {
  return MTA.spheres.filter(k => spheres[k] > 0)
    .map(k => `${(technocratic && techSphereName(k)) || MTA.sphereLabels[k]} ${spheres[k]}`).join(", ");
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
      bonuses: bonuses(),
      kind: str("melee"),
      attribute: str("dexterity"),
      ability: str("melee"),
      difficulty: int(6, 2, 10),
      damage: new F.SchemaField({ base: int(0, 0, 30), strength: bool(true), type: str("lethal") }),
      range: int(0, 0, 2000), rate: int(1, 0, 30), clip: int(0, 0, 500), ammo: int(0, 0, 500),
      conceal: str(), equipped: bool(true),
      // A status a hit that gets through soak leaves, and what the victim resists it with (its own sound is base()'s).
      onHit: str(), onHitResist: str("attribute.stamina"), onHitDiff: int(7, 2, 10), onHitOn: str("target"), onHitDelivery: str()
    };
  }
  prepareDerivedData() {
    const d = this.damage;
    const amount = d.strength ? (d.base ? t("MTA20.Item.Damage.StrPlus", { n: d.base }) : t("MTA20.Item.Damage.Str")) : d.base;
    this.damageText = t("MTA20.Item.Damage.Text", { amount, type: (MTA.damageTypes[d.type] ?? d.type).toLowerCase() });
  }
}

/**
 * A vehicle (M20 pp. 458-462). Speeds are text, since some are multiples of the rider's Strength ("3x") or not
 * numbers at all ("wind", "Mach 2"). structure.value is what's left of its Structure.
 */
export class VehicleData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      ...base(),
      cls: str("car"), skill: str("drive"),
      safe: str("70"), max: str("120"), maneuver: int(5, 0, 10),
      crew: int(1, 0, 50), passengers: int(0, 0, 500),
      durability: int(3, 0, 40), sides: int(0, 0, 40),
      structure: new F.SchemaField({ value: int(4, 0, 99), max: int(4, 0, 99) }),
      exposed: bool(false), weapons: str(), speed: int(0, 0, 5000)
    };
  }
  prepareDerivedData() {
    this.classLabel = MTA.vehicleClasses[this.cls]?.label ?? this.cls;
    this.wrecked = this.structure.max > 0 && this.structure.value <= 0;
  }
}

/**
 * A cue: a voice, sound, music track, video or picture the Storyteller plays or shows at any moment. From a file,
 * or made by AI from a description ahead of the game. madeFrom is the signature of the inputs it was made from.
 */
export class CueData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      ...base(),
      kind: new F.StringField({ required: true, initial: "voice", choices: ["voice", "sound", "music", "video", "image"] }),
      origin: new F.StringField({ required: true, initial: "file", choices: ["file", "ai"] }),
      src: str(), prompt: str(), text: str(), speaker: str(),
      seconds: int(8, 1, 300), loop: bool(false),
      volume: new F.NumberField({ required: true, nullable: false, initial: 0.8, min: 0, max: 1 }),
      audience: new F.StringField({ required: true, initial: "all", choices: ["all", "gm"] }),
      madeFrom: str(), scene: str()
    };
  }
}

export class ArmorData extends foundry.abstract.TypeDataModel {
  static defineSchema() { return { ...base(), primium: int(0, 0, 10),
      bonuses: bonuses(), rating: int(1, 0, 10), penalty: int(0, 0, 10), equipped: bool(true),
      soaks: new F.StringField({ required: true, initial: "lethal", choices: ["bashing", "lethal", "aggravated"] }),
      // A status the armour causes, on its wearer when struck or on whoever strikes it in melee (status-resist.mjs),
      // and what it protects against: a way in (breathed in, touch...) and how much easier that's resisted.
      status: str(), statusOn: str("striker"), statusResist: str("attribute.stamina"), statusDiff: int(7, 2, 10),
      protects: str(), protectBy: int(2, 0, 5) }; }
}

export class WonderData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      ...base(),
      bonuses: bonuses(),
      kind: str("talisman"),
      rating: int(1, 0, 10),
      arete: int(0, 0, 10),
      spheres: sphereLevels(),
      quintessence: new F.SchemaField({ value: int(0, 0, 200), max: int(0, 0, 200) }),
      backgroundCost: int(0, 0, 50),
      technocratic: bool(false),
      convention: str(),
      vulgar: bool(false),
      /** With its own Arete and Prime 2+, it counters magick for whoever carries it (a null-field, a ward) unless
       *  this is off (a Quintessence store, a Prime battery). */
      counters: bool(true),
      /** It works only by contact (an injector, a charm pressed to the skin): an NPC moves next to its target first. */
      touch: bool(false),
      /** A Silent Wonder makes no Paradox unless a Sleeper sees the impossible (M20 p. 652). */
      silent: bool(false),
      /** Primium: innate countermagick dice, rolled by themselves against any Effect on the bearer (M20 pp. 545, 659). */
      primium: int(0, 0, 10)
    };
  }
  prepareDerivedData() {
    this.highest = Math.max(0, ...MTA.spheres.map(k => this.spheres[k]));
    this.sphereText = sphereText(this.spheres, this.technocratic);
    this.canCounter = (this.arete ?? 0) > 0 && (this.spheres?.prime ?? 0) >= 2;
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
  /**
   * Equipment. A drug, poison, gas or flash-bang can cause a status when used on someone: what it causes, what resists it
   * and how hard (status-resist.mjs), and how it gets in (a note for the Storyteller).
   */
  static defineSchema() {
    return { ...base(),
      bonuses: bonuses(), quantity: int(1, 0, 9999), touch: bool(false), primium: int(0, 0, 10),
      status: str(), statusResist: str("attribute.stamina"), statusDiff: int(7, 2, 10), delivery: str(),
      // Protective equipment (a gas mask, a hazmat suit): a way in it guards against, and by how much.
      protects: str(), protectBy: int(2, 0, 5) };
  }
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
    this.affinityText = this.affinity.length ? this.affinity.map(k => (this.technocratic && techSphereName(k)) || MTA.sphereLabels[k]).join(", ") : t("MTA20.Item.AnySphere");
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
 * Focus (M20 pp. 565-600): a Paradigm, Practice or Instrument. related = associated practices, paradigms or
 * instruments; abilities = a practice's usual Abilities; resonance = common Resonance traits.
 */
export class FocusData extends foundry.abstract.TypeDataModel {
  static defineSchema() { return { ...base(), related: str(), abilities: str(), resonance: str() }; }
}

/** An Avatar Essence: Dynamic, Pattern, Primordial, Questing. */
export class EssenceData extends foundry.abstract.TypeDataModel {
  static defineSchema() { return { ...base(), seeks: str() }; }
}

/* -------------------------------------------- */
/*  Sorcerers (M20 Sorcerer)                     */
/* -------------------------------------------- */

const list = () => new F.ArrayField(new F.StringField({ required: true, blank: true }));

/**
 * A hedge-magic Path (M20 Sorcerer ch. 1). Rolled as the sorcerer's casting Attribute + this Path's Ability at the
 * spell's level + 4; the Ability caps the rating. `aspects`: the general Aspects it uses (MTA.sorcerer.aspects keys);
 * `special`: its own Aspects, each with a five-step scale; `levels`: what each dot allows; `failure`: its botch result.
 */
export class PathData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      ...base(),
      value: int(0, 0, 10), spec: str(),
      ability: str("occult"), practice: str(), affinity: bool(false),
      aspects: list(),
      special: new F.ArrayField(new F.SchemaField({ name: str(), scale: list() })),
      levels: list(),
      failure: str(),
      spells: bool(true),        // false: ritual-only (Alchemy recipes, Enchantment, Summoning)
      wpPerLevel: bool(false),   // Maelstroms: 1 Willpower per level
      // Known spells: a saved set of Aspects and a description, cast again with one click.
      known: new F.ArrayField(new F.SchemaField({ id: str(), name: str(), intent: str(), dots: new F.ObjectField() }))
    };
  }
}

/** A ritual of a Path: 10 minutes per level, stronger than a spell of its level in one of three ways (M20 Sorcerer p. 14). */
export class RitualData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return {
      ...base(),
      path: str(), level: int(1, 1, 5), time: str(),
      boost: str("unique"),      // rank | successes | unique (MTA.sorcerer.ritualBoosts)
      difficulty: int(0, 0, 10), // 0: the usual level + 4
      successes: int(1, 0, 30),
      effect: str()
    };
  }
}

/** A psychic phenomenon (M20 Sorcerer ch. 2): 1 Willpower, roll Willpower at level + 3; capped at half Willpower. */
export class PhenomenonData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return { ...base(), value: int(0, 0, 10), spec: str(), levels: list(), botch: str(), mental: bool(false) };
  }
}

/** A sorcerous society (M20 Sorcerer ch. 3). Dropping it on a sorcerer sets the affiliation and the Affinity Path choices. */
export class SocietyData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return { ...base(), category: str("Society"), paths: list(), phenomena: list(), attributes: list(), special: str(), antagonist: bool(false), altNames: str() };
  }
}

/** A sorcerer's Tool of the Trade or Artifact (M20 Sorcerer pp. 106, 108-110). */
export class ToolData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    return { ...base(), kind: str("tool"), rating: int(0, 0, 10), effect: str(), dice: int(0, -10, 10), difficulty: int(0, -5, 5), cost: str(),
      // Potions and powders (Alchemy): doses left; 0 for a lasting creation (Enchantment).
      uses: int(0, 0, 99),
      // Store Spell: the spell held in this object until someone performs the trigger (M20 Sorcerer p. 14).
      stored: new F.SchemaField({ path: str(), name: str(), level: int(0, 0, 10), successes: int(0, 0, 60), note: str(), trigger: str(), by: str() }) };
  }
}

/* -------------------------------------------- */
/*  Chantry construction (M20 pp. 301-302, 308-309) */
/* -------------------------------------------- */

/**
 * A Chantry a group builds together: a world Item (never on a character) with its members, what it looks like and
 * where it is, and the log of every point put in and spent. The pool, the structure, the place's size and the
 * Background ratings are all read from the log (module/rules/chantry.mjs), so the Storyteller's undo is one change.
 * members: actor ids. leader: an actor id. art: a wide picture of the place (painted by the AI or picked).
 */
export class ChantryData extends foundry.abstract.TypeDataModel {
  static defineSchema() {
    const signed = () => new F.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: -9999, max: 9999 });
    return {
      ...base(),
      members: new F.ArrayField(new F.StringField({ required: true, blank: false })),
      leader: str(), form: str(), location: str(), art: str(),
      log: new F.ArrayField(new F.SchemaField({
        id: str(), kind: str("give"), status: str("pending"), actor: str(), actorName: str(), user: str(),
        points: signed(), xp: int(0, 0, 99999), rate: int(0, 0, 10), what: str(),
        at: new F.NumberField({ required: true, nullable: false, integer: true, initial: 0, min: 0 }), by: str(), note: str()
      }))
    };
  }
}
