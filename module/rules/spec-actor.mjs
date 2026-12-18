/** Turn a creation spec into an Actor, matching named items to compendium entries where possible. */
import { MTA } from "../config.mjs";

const norm = s => String(s ?? "").toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z0-9]+/g, " ").trim();
let _index = null;

/** Index Item compendia for this system: name -> {uuid, type}. Built lazily and cached for the session. */
export async function itemIndex() {
  if (_index) return _index;
  _index = new Map();
  for (const pack of game.packs.filter(p => p.documentName === "Item" && (!p.metadata.system || p.metadata.system === game.system.id))) {
    const idx = await pack.getIndex({ fields: ["type", "system.spheres", "system.value", "system.cost"] });
    for (const e of idx) {
      const key = `${e.type}|${norm(e.name)}`;
      if (!_index.has(key)) _index.set(key, { uuid: e.uuid ?? `Compendium.${pack.collection}.Item.${e._id}`, name: e.name, type: e.type, spheres: e.system?.spheres });
      const bare = `*|${norm(e.name)}`;
      if (!_index.has(bare)) _index.set(bare, _index.get(key));
    }
  }
  return _index;
}

/** List compendium entries of one type (for AI prompts and drop-down choices). */
export async function listItems(type) {
  const idx = await itemIndex();
  return [...idx.entries()].filter(([k, v]) => k.startsWith(`${type}|`)).map(([, v]) => v);
}

async function findItem(type, name) {
  const idx = await itemIndex();
  const n = norm(name);
  const exact = idx.get(`${type}|${n}`) ?? (type === "gear" ? idx.get(`weapon|${n}`) ?? idx.get(`armor|${n}`) ?? idx.get(`wonder|${n}`) : null);
  if (exact || !n) return exact;
  // Prefix match for names like "Avatar" -> "Avatar / Genius".
  for (const [k, v] of idx) if (k.startsWith(`${type}|${n} `)) return v;
  return null;
}

async function itemData(entry, fallback) {
  const uuid = entry.uuid ?? (await findItem(fallback.type, entry.name))?.uuid;
  if (uuid) {
    const doc = await fromUuid(uuid);
    if (doc) {
      const data = doc.toObject();
      delete data._id; delete data.folder; delete data.sort;
      data._stats = { compendiumSource: uuid };
      return data;
    }
  }
  return { name: entry.name, type: fallback.type, system: fallback.system ?? {} };
}

export async function specToActorData(spec) {
  if (spec.kind === "spirit") {
    const s = spec.spirit;
    return {
      name: spec.name || "New Spirit", type: "spirit",
      system: {
        identity: { concept: spec.concept, affiliation: spec.affiliation, sect: spec.sect },
        willpower: { value: s.willpower, max: s.willpower }, rage: { value: s.rage, max: s.rage }, gnosis: { value: s.gnosis, max: s.gnosis },
        essence: { value: s.essence, max: s.essence }, biography: spec.biography, notes: spec.notes
      },
      items: (s.charms ?? []).map(c => ({ name: c.name, type: "power", system: { kind: "charm", description: c.description ? `<p>${foundry.utils.escapeHTML(c.description)}</p>` : "" } }))
    };
  }
  const isMage = spec.kind === "mage";
  const system = {
    identity: { concept: spec.concept, nature: spec.nature, demeanor: spec.demeanor, essence: spec.essence, affiliation: spec.affiliation, sect: spec.sect },
    attributes: Object.fromEntries(Object.entries(spec.attributes).map(([k, v]) => [k, { value: v, spec: spec.specs?.[k] ?? "" }])),
    abilities: Object.fromEntries(Object.entries(spec.abilities).map(([k, v]) => [k, { value: v, spec: spec.specs?.[k] ?? "" }])),
    willpower: { value: spec.willpower, max: spec.willpower },
    biography: spec.biography, notes: spec.notes
  };
  if (isMage) Object.assign(system, {
    arete: spec.arete, technocratic: !!spec.technocratic,
    spheres: Object.fromEntries(MTA.spheres.map(k => [k, { value: spec.spheres[k] ?? 0, spec: spec.specs?.[`sphere.${k}`] ?? "" }])),
    wheel: { quintessence: spec.quintessence, paradox: 0, permanent: 0 }, focus: spec.focus
  });
  const items = [];
  for (const s of spec.secondary) items.push({ name: s.name, type: "ability", system: { group: s.group, value: s.value, spec: s.spec ?? "" } });
  for (const b of spec.backgrounds) { const d = await itemData(b, { type: "background", system: { max: 5 } }); d.system.value = b.value; items.push(d); }
  for (const m of spec.merits) { const d = await itemData(m, { type: "merit" }); d.system.value = m.value; items.push(d); }
  for (const f of spec.flaws) { const d = await itemData(f, { type: "flaw" }); d.system.value = f.value; items.push(d); }
  for (const p of spec.paths ?? []) items.push({ name: p.name, type: "power", system: { kind: "path", value: p.value, pool: "Path rating" } });
  for (const r of spec.rotes ?? []) {
    const d = await itemData(r, { type: "rote", system: { spheres: { ...Object.fromEntries(MTA.spheres.map(k => [k, 0])), ...(r.spheres ?? {}) }, style: r.style ?? "coincidental" } });
    if (!d._stats) {
      // A rote that isn't in any compendium (for example invented by the Character Generator): fill it out and say where it came from.
      const esc = foundry.utils.escapeHTML;
      d.system.description = (r.description ? `<p>${esc(r.description)}</p>` : "") +
        `<p class="mta-ref"><em>${r.invented ? `Created by the Character Generator for ${esc(spec.name || "this character")}` : "Custom rote"}; not from a compendium. Check it with your Storyteller.</em></p>`;
      d.system.successes = r.successes ?? "";
      d.system.instruments = r.instruments || spec.focus?.instruments || "";
      d.system.practice = spec.focus?.practice ?? "";
      d.system.faction = spec.affiliation ?? "";
    }
    items.push(d);
  }
  for (const g of spec.gear ?? []) items.push(await itemData(g, { type: "gear", system: { quantity: 1 } }));
  return { name: spec.name || "New Character", type: isMage ? "mage" : "mortal", system, items };
}

export async function createActorFromSpec(spec, { render = true } = {}) {
  const data = await specToActorData(spec);
  const actor = await Actor.implementation.create(data);
  if (render) actor?.sheet.render(true);
  return actor;
}
