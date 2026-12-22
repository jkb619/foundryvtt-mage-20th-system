/**
 * The Victorian Age pages of the Mage Reference (M20 Victorian Age), in the system's own words with page references.
 * Built into packs/mta20-reference by dev/build-reference.mjs. Page names start with "Victorian" so links like
 * data-reference="victorian magick" find them.
 */
export function victorianPages() {
  const table = (head, rows) => `<table><thead><tr>${head.map(h => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`;

  const magick = `<p>Turn this on with <b>System Settings → Era: Victorian Age</b>. Characters, Spheres and Arete work as in M20; what changes is how the world judges magick. In the 1800s the question isn't whether anyone saw it, but whether the <b>Territory</b> accepts it (M20 Victorian Age pp. 130-132).</p>
${table(["Kind", "What it looks like", "Difficulty", "Straits on a success", "Straits on a botch"], [
    ["<b>Elegant</b>", "Quiet and subtle; fits what the locals believe (mental nudges, luck, small healings, a wind whistled up)", "highest Sphere + 3", "none", "1"],
    ["<b>Uncanny</b>", "Noticeable and eerie but not world-shaking (a visible ghost, an animal shape, fire in the palm)", "highest Sphere + 4", "1", "1 + highest Sphere"],
    ["<b>Catastrophic</b>", "Large, plainly unnatural, destructive (a storm from clear skies, raising the dead, stepping from England to France)", "highest Sphere + 5", "2", "2 + 2 × highest Sphere"]])}
<p>In the Cast window the three choices are named Elegant, Uncanny and Catastrophic; the Storyteller decides which a given Effect is, by the Territory and the caster's practice.</p>
<p><small>The book's summary (p. 130) and the Occult Underworld rule (p. 138) give Uncanny as highest Sphere + 4; one sentence on p. 131 says + 3. The system uses + 4.</small></p>
<h2>The Straits (pp. 132-134)</h2>
<p>The era's name for Paradox: the tension in Creation that snaps back on those who pull too hard. Points, the wheel and backlashes work as Paradox does in M20 (pp. 547-553), but backlashes lean toward <b>environmental punishments</b> (scalding steam, exploding guns, sudden storms, swarms) that last several turns, <b>madness</b> (Quiet), <b>mysterious disappearances</b> into Paradox Realms, and slow <b>physical decline</b>. Unbelief is weaker than in the modern age: the world still half-believes in wonders.</p>
<h2>Quiet (p. 135)</h2>
<p>A Straits backlash of <b>7 or more</b> can bring on Quiet (10 in the modern age). Storytellers are encouraged to prefer creeping unease over explosions.</p>
<h2>Optional: Resonance instead of the Straits (p. 133)</h2>
<p>Off by default (System Settings). When on, a successful Uncanny or Catastrophic casting gives a dot of Resonance that fades within a day instead of Straits points; botches still give the Straits. Resonance in this era is always at least clearly noticeable.</p>`;

  const territories = `<p>Territories are the era's reality zones. Set one for each scene in its <b>Scene configuration</b> (Basics): the Cast window then reminds the caster what it favours (M20 Victorian Age pp. 137-140).</p>
${table(["Territory", "What it favours"], [
    ["<b>Heartland of Empire</b>", "Industrial cities. Subtle magick and plausible technology are elegant; showy magick is uncanny at best and usually catastrophic. Overt \"superstitious\" workings in daylight are harder (highest Sphere + 5)."],
    ["<b>The Occult Underworld</b>", "Séance parlours, catacombs, temples, hidden labs. Uncanny magick that suits the place comes easier."],
    ["<b>The Edges of Dominion</b>", "Rural lands of the old ways. Native practitioners: subtle elegant, obvious uncanny, extreme catastrophic. Foreign Arts and Enlightened technology: uncanny at best."],
    ["<b>The Wild Lands</b>", "Untamed wilderness. Technology and elaborate rituals are catastrophic unless very subtle; the Straits strike as storms and quakes."],
    ["<b>Flux State</b>", "Contested ground: all Straits are <b>doubled</b>, and the rules change each scene (d10: 1-3 Edges of Dominion, 4-6 Heartland, 7-10 Wild Lands)."]])}
<h2>Converting a Territory (pp. 139-140)</h2>
<p>A Territory changes when its people change their minds: by persuasion, conversion and new institutions, or by the brutal means history records. Once converted it stays that way until someone converts it back. This is the heart of a Victorian chronicle: the industrial future isn't settled yet.</p>`;

  const characters = `<p>Characters are built as in M20 (pp. 250-257): the same priorities, 15 freebie points and costs (M20 Victorian Age pp. 118-122).</p>
<ul><li><b>Finance</b> replaces <b>Computer</b> as a Knowledge (the sheet shows Finance in that slot).</li>
<li><b>Academics</b>: a literate character has at least one dot.</li>
<li><b>Energy Weapons</b> and <b>Jetpack</b> don't exist; Biotech and Hypertech belong to the Order of Reason's laboratories.</li>
<li><b>Blatancy</b>: what counts as plausible changes from place to place (±2 difficulty).</li>
<li><b>High Ritual</b>: inside a secret society's rite, any Effect that suits the gathering can be elegant.</li>
<li><b>Medicine</b>: early in the era, treating wounds may need a roll at difficulty 8 (infection).</li>
<li><b>Resources</b>: Poor, Working Class, Established, Professional, Wealthy, Opulence.</li>
<li><b>Enhancements</b>, <b>Secret Weapons</b> and <b>Requisitions</b> are unreliable and risky; Enhancements carry extra Straits.</li>
<li>New Merit: <b>Well-Rounded</b> (1, Mental). <b>Stormwarden</b> doesn't exist yet; <b>Language</b> is especially valuable.</li></ul>
<p>The Technocracy is the <b>Order of Reason</b>, its Conventions are Guilds, and the Spheres keep their classic names. Sorcerers and psychics fit the era well: hedge magic has no Paradox, so the Straits don't apply to them.</p>`;

  return [["Victorian magick", magick], ["Victorian Territories", territories], ["Victorian characters", characters]];
}
