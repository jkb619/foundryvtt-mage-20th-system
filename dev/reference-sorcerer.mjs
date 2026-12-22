/**
 * The Sorcerer pages of the Mage Reference (M20 Sorcerer), in the system's own words with page references. Built into
 * packs/mta20-reference by dev/build-reference.mjs. Tables come from MTA.sorcerer (module/config.mjs), the same data the
 * Cast window uses. Page names start with "Sorcerer" so links like data-reference="sorcerer aspects" find them.
 */
export function sorcererPages(MTA) {
  const S = MTA.sorcerer;
  const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const table = (head, rows) => `<table><thead><tr>${head.map(h => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`;

  const overview = `<p><b>Sorcerers are not mages.</b> They are unAwakened people who work magic through study and practice (<b>hedge magic</b>: Paths and their rituals) or through an inborn gift (<b>psychic phenomena</b>). Together these are called <b>Numina</b>. A sorcerer has no Arete, no Spheres, no Avatar and <b>no Paradox</b>. An Awakened mage can't learn hedge magic, and a hedge magician who Awakens loses their Paths (M20 Sorcerer pp. 6, 11-12).</p>
<h2>Casting a Path spell (p. 12)</h2>
<ul><li><b>Cost:</b> 1 Willpower every spell or ritual (Maelstroms: 1 per level).</li>
<li><b>Roll:</b> the sorcerer's <b>casting Attribute</b> (chosen once, used for everything) + the <b>Path's Ability</b> (chosen with the Path, from its practice).</li>
<li><b>Difficulty:</b> the spell's level + ${S.pathDifficulty} (so 5 to 9), never below ${S.floor}.</li>
<li><b>Level and successes:</b> pick a dot in each Aspect you need (no higher than your Path rating). The spell's level is its highest Aspect; it costs <b>1 success per Aspect dot</b>, all paid at once. Too few successes and it fails.</li>
<li><b>Limits:</b> a Path's rating can't exceed its Ability. Specialties apply to Paths at 4+.</li>
<li><b>Time:</b> a spell takes 1 turn per level; a ritual 10 minutes per level.</li>
<li><b>Botch:</b> the Path's own <em>Price of Failure</em>.</li></ul>
<h2>Rituals (p. 14)</h2>
<p>Rituals take longer and do more than a spell of their level, in one of three ways: as if the Path were one rank higher; with bonus successes equal to the Path's Ability (if the roll gets at least one success); or with a unique effect. Each Path with rituals also has <b>Store Spell</b> (level 5), bought for each Path separately: a spell kept in an object, released by a trigger. Alchemy, Enchantment and Summoning, Binding, and Warding work only through rituals.</p>
<h2>Psychic phenomena, in brief (pp. 53-54)</h2>
<p>1 Willpower; roll <b>Willpower</b> at the level used + ${S.psychicDifficulty}; one success usually does it. Each phenomenon is capped at half Willpower (rounded down). No rituals, no Aspects. See <em>Sorcerer psychic phenomena</em>.</p>
<p><em>In the system: a Sorcerer character has a Numina tab. Press a Path to cast, a ritual to perform it, a phenomenon to use it.</em></p>`;

  const aspects = `<p>Each dot in an Aspect costs one success; the spell's level is its highest Aspect (M20 Sorcerer pp. 13-14). A Path also has Aspects of its own, shown on the Path.</p>
${table(["Aspect", "1", "2", "3", "4", "5"], Object.values(S.aspects).map(a => [`<b>${esc(a.label)}</b>${a.note ? `<br><small>${esc(a.note)}</small>` : ""}`, ...a.scale.map(esc)]))}
<h2>Simplified Aspects (optional, p. 14)</h2>
<p>Each Aspect included costs a single success and works at the caster's Path rating, so the difficulty does most of the work. Turn it on in System Settings: <em>Sorcerers: Simplified Aspects</em>.</p>`;

  const complications = `<h2>Sleeper witnesses (p. 15)</h2>
<p>Hedge magic works poorly in front of the unAwakened: each crowd takes successes away.</p>
${table(["Witnesses", "Successes lost"], S.witnesses.filter(w => w.loss).map(w => [esc(w.label), w.loss]))}
<p><small>The book skips 11 to 19 witnesses; this system treats them like 6 to 10.</small></p>
<h2>Fast casting (p. 15)</h2><p>+1 difficulty for each turn shaved off the casting time.</p>
<h2>Hanging spells (p. 15)</h2><p>Prepare a spell or ritual almost to completion: 1 extra Willpower and 1 Quintessence or a dram of suitable Tass; roll now and note the result. Release it later in a single turn. Every two spells hung add +1 difficulty to all your rolls.</p>
<h2>Quintessence and Tass (p. 15)</h2><p>2 points lower the difficulty by 1. Raw Quintessence only with the Quintessence Manipulation Path; otherwise it must be Tass of a fitting Resonance.</p>
<h2>Countermagic and unweaving (pp. 14-15)</h2><p><b>Countermagic:</b> when targeted, roll your Affinity Path's pool at difficulty 8; each success cancels one of the caster's. <b>Unweaving</b> an existing spell needs the same Path (or a fitting one), difficulty 8, and more successes than the caster; it can be extended. Against other kinds of supernatural power (vampire blood magic, spirit Charms, fae magic, psychic phenomena) you need Lore 2 and 3 XP first.</p>
<h2>Extended rolls (pp. 15-16)</h2><p>The usual extended-action rules (M20 pp. 389-390); each roll after the first takes one turn.</p>
<h2>Teamwork and Greater Rituals (p. 16)</h2><p>A leader who can cast it alone; assistants who share the leader's practice or Path Ability roll first: each success −1 difficulty for the leader, each botch +2. Each extra participant adds a turn (or 10 minutes). <b>Greater Rituals</b> are the only way to combine Paths: one caster per Path, everyone must succeed.</p>
<h2>The difficulty floor (p. 8)</h2><p>Hedge magic and psychic phenomena never bring any difficulty below ${S.floor}.</p>`;

  const psychic = `<p>Psychic powers are innate, not studied (M20 Sorcerer pp. 53-54).</p>
<ul><li><b>Use:</b> spend 1 Willpower; roll your Willpower rating at the level used + ${S.psychicDifficulty}. One success usually does it.</li>
<li><b>Cap:</b> no phenomenon above half your Willpower, rounded down (Willpower 10 for level 5).</li>
<li><b>Botch:</b> the phenomenon's own mishap, and usually a headache for days.</li>
<li>No rituals or Aspects; no teamwork except Synergy. Anti-Psychic can't be combined with other phenomena.</li>
<li>Sometimes the Storyteller triggers a power (a vision, a flash from an object): no Willpower then.</li>
<li>Psychics can't incur Paradox.</li></ul>`;

  const creation = `<h2>Creating a sorcerer (pp. 103-106)</h2>
${table(["Step", "Sorcerer"], [["Concept", "Concept, Affiliation (a sorcerous society), Nature, Demeanor, Essence"],
    ["Attributes", S.creation.attributes.join(" / ")], ["Abilities", `${S.creation.abilities.join(" / ")}, none above ${S.creation.abilityCap}`],
    ["Backgrounds", `${S.creation.backgrounds} dots (no Avatar; the new Artifact Background)`],
    ["Numina", `${S.creation.numina} dots, all hedge magic or all psychic. One ritual per Path dot bought, with a ritual of every lower level first`],
    ["Willpower", S.creation.willpower], ["Freebie points", S.creation.freebies], ["Paradox", "none"]])}
<h2>Freebie costs (p. 105)</h2>
${table(["Trait", "Cost"], [["Attribute", `${S.freebies.attribute} per dot`], ["Ability", `${S.freebies.ability} per dot`], ["Path or phenomenon", `${S.freebies.numina} per dot`],
    ["Ritual", `${S.freebies.ritual} each`], ["Background", `${S.freebies.background} per dot`], ["Willpower", `${S.freebies.willpower} per dot`]])}
<h2>Experience costs (p. 105)</h2>
${table(["Trait", "Cost"], [["New Ability", S.xp.newAbility], ["New Path or phenomenon", S.xp.newNumina], ["Secondary Numina (the other style)", S.xp.secondaryNumina],
    ["Attribute", `current × ${S.xp.attribute}`], ["Ability", `current × ${S.xp.ability}`], ["Path or phenomenon", `current × ${S.xp.numina}`],
    ["Affinity Path", `current × ${S.xp.affinityPath}`], ["New ritual", "its level"], ["Background", `current × ${S.xp.background}`], ["Willpower", "current rating"]])}`;

  return [["Sorcerer: hedge magic and psychics", overview], ["Sorcerer aspects", aspects], ["Sorcerer complications", complications],
    ["Sorcerer psychic phenomena", psychic], ["Sorcerer creation and experience", creation]];
}
