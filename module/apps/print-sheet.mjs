/**
 * Export to PDF: a print-ready page for a character (laid out like the M20 character sheet: identity, Attributes,
 * Abilities, Spheres, Advantages, then the other traits on page two) or an item (a one-page card). The page is built
 * in a hidden frame and the browser's print dialog opens on it; choose "Save as PDF" there. Black on white, in the
 * system's book typefaces; original layout, no art from the books.
 */
import { MTA } from "../config.mjs";
import { eraHtml } from "../era.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const abs = src => { try { return new URL(src, window.location.href).href; } catch { return ""; } };
const FONT = n => abs(`systems/mta20/fonts/${n}.woff2`);

/** Dots: filled for the rating, open for the rest, five or ten wide. */
function dots(value, max = 5) {
  const n = Math.max(max, value > 5 ? 10 : 5);
  return `<span class="dots">${Array.from({ length: n }, (_, i) => `<i class="${i < value ? "on" : ""}"></i>`).join("")}</span>`;
}
function boxes(filled, n, cls = "") {
  return `<span class="boxes ${cls}">${Array.from({ length: n }, (_, i) => `<b class="${i < filled ? "on" : ""}"></b>`).join("")}</span>`;
}
// A speciality shows ★ when it counts (4+ dots) and ◇ while it is only flavour; the key is printed under Abilities.
const row = (label, value, max, spec) => `<div class="trait"><span class="tl">${esc(label)}${String(spec ?? "").trim()
  ? ` <em>(${esc(spec)})</em><span class="sf${value >= 4 ? " on" : ""}">${value >= 4 ? "★" : "◇"}</span>` : ""}</span>${dots(value, max)}</div>`;
const field = (label, value) => `<div class="field"><span class="fl">${esc(label)}:</span><span class="fv">${esc(value)}</span></div>`;
const section = (title, body, cls = "") => `<section class="${cls}"><h2><span>${esc(title)}</span></h2>${body}</section>`;
const ITEM_TYPES = { ability: "Ability", background: "Background", merit: "Merit", flaw: "Flaw", rote: "Rote", weapon: "Weapon", armor: "Armour",
  wonder: "Wonder", power: "Power", gear: "Gear", sphere: "Sphere" };

async function rich(html, relativeTo) {
  if (!html) return "";
  try { return await foundry.applications.ux.TextEditor.implementation.enrichHTML(html, { relativeTo, secrets: game.user.isGM }); }
  catch { return html; }
}

/* -------------------------------------------- */
/*  Characters                                  */
/* -------------------------------------------- */

function wheelSvg(w) {
  // The Quintessence/Paradox wheel: 20 cells round a ring; Quintessence fills from one side, Paradox from the other.
  const cells = w.boxes ?? Array.from({ length: 20 }, () => "");
  const r1 = 46, r2 = 30, c = 52;
  const seg = (i) => {
    const a0 = (i / 20) * 2 * Math.PI - Math.PI / 2, a1 = ((i + 1) / 20) * 2 * Math.PI - Math.PI / 2;
    const p = (r, a) => `${(c + r * Math.cos(a)).toFixed(2)},${(c + r * Math.sin(a)).toFixed(2)}`;
    const fill = cells[i] === "q" ? "#555" : cells[i] === "pp" ? "#000" : cells[i] === "p" ? "#999" : "#fff";
    return `<path d="M${p(r1, a0)} A${r1},${r1} 0 0 1 ${p(r1, a1)} L${p(r2, a1)} A${r2},${r2} 0 0 0 ${p(r2, a0)} Z" fill="${fill}" stroke="#000" stroke-width="0.8"/>`;
  };
  return `<svg class="wheel" viewBox="0 0 104 104">${cells.map((_, i) => seg(i)).join("")}<text x="52" y="49" text-anchor="middle">Q ${w.quintessence}</text><text x="52" y="62" text-anchor="middle">P ${w.paradox}</text></svg>`;
}

function abilityColumns(actor) {
  const s = actor.system;
  const extra = { talent: [], skill: [], knowledge: [] };
  for (const i of actor.items.filter(i => i.type === "ability")) (extra[i.system.group] ?? extra.skill).push(i);
  return Object.entries(MTA.abilities).map(([group, keys]) => {
    const rows = keys.map(k => row(MTA.abilityLabels[k], s.abilities[k]?.value ?? 0, 5, s.abilities[k]?.spec));
    for (const i of extra[group]) rows.push(row(i.name, i.system.value, 5, i.system.spec));
    return `<div class="col"><h3>${MTA.abilityGroupLabels[group]}</h3>${rows.join("")}</div>`;
  }).join("");
}

function healthBlock(s) {
  const levels = s.health?.levels ?? [];
  return `<div class="health">${levels.map(l => `<div class="hl"><span>${esc(l.label)}</span><span class="pen">${l.penalty == null ? "" : l.penalty === 0 ? "" : l.penalty}</span><b class="hbox">${esc(l.mark ?? "")}</b></div>`).join("")}</div>`;
}

function list(items, fmt, empty = "") {
  return items.length ? items.map(fmt).join("") : empty;
}

async function characterHtml(actor) {
  const s = actor.system, type = actor.type;
  const mage = type === "mage", creature = type === "creature";
  const id = s.identity ?? {};
  const items = t => actor.items.filter(i => i.type === t).sort((a, b) => a.name.localeCompare(b.name));
  const tech = mage && s.technocratic;
  const sphereLabel = k => (tech && MTA.sphereTechLabels[k]) || MTA.sphereLabels[k];

  // ---- Page 1
  const identity = `<div class="identity">
    <div>${field("Name", actor.name)}${field("Player", id.player)}${field("Chronicle", id.chronicle)}</div>
    <div>${field("Nature", id.nature)}${field("Demeanor", id.demeanor)}${field(mage ? "Essence" : "Type", mage ? id.essence : (creature ? `Creature (${s.scale ?? ""})` : "Mortal"))}</div>
    <div>${field("Affiliation", id.affiliation)}${field("Sect", id.sect)}${field("Concept", id.concept)}</div></div>`;
  const attrCols = Object.entries(MTA.attributes).map(([g, keys]) =>
    `<div class="col"><h3>${g[0].toUpperCase() + g.slice(1)}</h3>${keys.map(k => row(MTA.attributeLabels[k], s.attributes[k]?.value ?? 0, 5, s.attributes[k]?.spec)).join("")}</div>`).join("");
  const spheres = mage ? section(tech ? "Spheres (Enlightened Science)" : "Spheres",
    `<div class="cols3">${[0, 1, 2].map(c => `<div class="col">${MTA.spheres.slice(c * 3, c * 3 + 3).map(k => row(sphereLabel(k), s.spheres[k]?.value ?? 0, 5, s.spheres[k]?.spec)).join("")}</div>`).join("")}</div>`) : "";
  const bgs = list(items("background"), b => row(b.name, b.system.value, 5), `<div class="blank"></div><div class="blank"></div><div class="blank"></div>`);
  const middle = mage
    ? `<div class="adv-block"><h3>${tech ? "Enlightenment" : "Arete"}</h3><div class="center">${dots(s.arete, 10)}</div></div>
       <div class="adv-block"><h3>Willpower</h3><div class="center">${dots(s.willpower.max, 10)}</div><div class="center">${boxes(s.willpower.value, 10)}</div></div>
       <div class="adv-block"><h3>Quintessence / Paradox</h3><div class="center">${wheelSvg(s.wheel)}</div>${s.wheel.permanent ? `<div class="small center">Permanent Paradox ${s.wheel.permanent}</div>` : ""}</div>`
    : `<div class="adv-block"><h3>Willpower</h3><div class="center">${dots(s.willpower.max, 10)}</div><div class="center">${boxes(s.willpower.value, 10)}</div></div>
       ${type === "mortal" ? `<div class="adv-block"><h3>Faith</h3><div class="center">${dots(s.faith ?? 0, 10)}</div></div><div class="adv-block"><h3>Quintessence</h3><div class="center">${boxes(s.quintessence ?? 0, 20, "small")}</div></div>` : ""}`;
  const right = `<div class="adv-block"><h3>Health</h3>${healthBlock(s)}</div>
    <div class="adv-block"><h3>Experience</h3>${field("Total", s.experience?.total ?? 0)}${field("Spent", s.experience?.spent ?? 0)}</div>`;
  const page1 = `<div class="page">
    <header class="banner"><div class="title">${tech ? "Mage: The Ascension · Technocracy" : "Mage: The Ascension"}</div><div class="sub">20th Anniversary Edition · Character Record</div></header>
    ${identity}
    ${section("Attributes", `<div class="cols3">${attrCols}</div>`)}
    ${section("Abilities", `<div class="cols3">${abilityColumns(actor)}</div><div class="key">Specialities: ★ applies (4+ dots: each 10 counts twice when it fits) · ◇ flavour until 4 dots</div>`)}
    ${spheres}
    ${section("Advantages", `<div class="cols3"><div class="col"><h3>Backgrounds</h3>${bgs}</div><div class="col">${middle}</div><div class="col">${right}</div></div>`)}
  </div>`;

  // ---- Page 2
  const merits = [...items("merit").map(m => ({ m, f: false })), ...items("flaw").map(m => ({ m, f: true }))];
  const meritsHtml = list(merits, ({ m, f }) => `<div class="line"><span>${esc(m.name)}${m.system.detail ? ` <em>— ${esc(m.system.detail)}</em>` : ""}</span><span>${f ? "Flaw" : "Merit"} ${m.system.value}</span></div>`, `<div class="blank"></div><div class="blank"></div>`);
  const focus = mage ? `${field("Paradigm", s.focus?.paradigm)}${field("Practice", s.focus?.practice)}${field("Instruments", s.focus?.instruments)}
    ${(s.resonance ?? []).length ? field("Resonance", s.resonance.map(r => `${r.name} (${MTA.resonanceKinds[r.kind] ?? r.kind} ${r.value})`).join(", ")) : ""}` : "";
  const rotes = list(items("rote"), r => {
    const style = { coincidental: "coincidental", vulgar: "vulgar", either: "either" }[r.system.style] ?? r.system.style;
    return `<div class="line"><span><b>${esc(r.name)}</b>${r.system.successes ? ` <em>— ${esc(String(r.system.successes).slice(0, 90))}</em>` : ""}</span><span>${esc(r.system.sphereText ?? "")} · ${esc(style)}</span></div>`;
  }, `<div class="blank"></div><div class="blank"></div>`);
  const wonders = list(items("wonder"), w => `<div class="line"><span><b>${esc(w.name)}</b> <em>${esc(MTA.wonderKinds[w.system.kind] ?? w.system.kind)}</em></span><span>Rating ${w.system.rating}${w.system.arete ? ` · Arete ${w.system.arete}` : ""}</span></div>`);
  const powers = list(items("power"), p => `<div class="line"><span><b>${esc(p.name)}</b>${p.system.pool ? ` <em>${esc(p.system.pool)}</em>` : ""}</span><span>${p.system.value ? `${p.system.value}` : ""}${p.system.cost ? ` · ${esc(p.system.cost)}` : ""}</span></div>`);
  const weapons = items("weapon");
  const combat = weapons.length ? `<table class="combat"><tr><th>Weapon</th><th>Diff.</th><th>Damage</th><th>Range</th><th>Rate</th><th>Clip</th><th>Conceal</th></tr>
    ${weapons.map(w => `<tr><td>${esc(w.name)}</td><td>${w.system.difficulty}</td><td>${esc(w.system.damageText)}</td><td>${w.system.range || "—"}</td><td>${w.system.rate || "—"}</td><td>${w.system.clip || "—"}</td><td>${esc(w.system.conceal || "—")}</td></tr>`).join("")}</table>` : `<div class="blank"></div>`;
  const armor = list(items("armor"), a => `<div class="line"><span>${esc(a.name)}${a.system.equipped ? "" : " <em>(not worn)</em>"}</span><span>Rating ${a.system.rating}${a.system.penalty ? ` · Dex −${a.system.penalty}` : ""}</span></div>`);
  const gear = list(items("gear"), g => `<div class="line"><span>${esc(g.name)}${g.system.detail ? ` <em>— ${esc(g.system.detail)}</em>` : ""}</span><span>${g.system.quantity > 1 ? `×${g.system.quantity}` : ""}</span></div>`);
  const soak = `Soak: bashing ${s.attributes.stamina.value + (s.soak?.bonus ?? 0)}${s.soak?.lethal ? " · lethal with Stamina" : ""}${s.soak?.aggravated ? " · aggravated" : ""}`;
  const portrait = actor.img && !actor.img.endsWith(".svg") ? `<img class="portrait" src="${esc(abs(actor.img))}" alt=""/>` : "";
  const bio = await rich(s.biography, actor);
  const notes = game.user.isGM ? await rich(s.notes, actor) : "";
  const page2 = `<div class="page">
    <header class="banner small"><div class="title">${esc(actor.name)}</div></header>
    <div class="cols2">
      <div class="col">
        ${section("Merits & Flaws", meritsHtml)}
        ${mage ? section("Focus", focus) : ""}
        ${mage ? section("Rotes", rotes) : ""}
        ${powers ? section(creature ? "Powers" : "Other Powers", powers) : ""}
        ${creature && s.weaknesses ? section("Weaknesses", `<p>${esc(s.weaknesses)}</p>`) : ""}
        ${wonders ? section("Wonders", wonders) : ""}
      </div>
      <div class="col">
        ${section("Combat", `${combat}<div class="small">${esc(soak)} · Initiative ${s.initiative?.rating ?? ""}</div>${armor ? `<h3>Armour</h3>${armor}` : ""}`)}
        ${section("Gear", gear || `<div class="blank"></div>`)}
        ${portrait ? section("Portrait", `<div class="center">${portrait}</div>`) : ""}
      </div>
    </div>
    ${bio ? section("Description & History", `<div class="prose">${bio}</div>`) : ""}
    ${notes ? section("Storyteller Notes", `<div class="prose">${notes}</div>`) : ""}
  </div>`;
  return page1 + page2;
}

async function spiritHtml(actor) {
  const s = actor.system;
  const charms = actor.items.filter(i => i.type === "power").map(p => `<div class="line"><span><b>${esc(p.name)}</b>${p.system.cost ? ` <em>${esc(p.system.cost)}</em>` : ""}</span></div>`).join("");
  const portrait = actor.img && !actor.img.endsWith(".svg") ? `<img class="portrait" src="${esc(abs(actor.img))}" alt=""/>` : "";
  return `<div class="page">
    <header class="banner"><div class="title">Mage: The Ascension</div><div class="sub">Spirit Record</div></header>
    <div class="identity"><div>${field("Name", actor.name)}</div><div>${field("Concept", s.identity?.concept)}</div><div>${field("Affiliation", s.identity?.affiliation)}</div></div>
    ${section("Traits", `<div class="cols3">
      <div class="col"><h3>Willpower</h3>${dots(s.willpower.max, 10)}<br>${boxes(s.willpower.value, 10)}</div>
      <div class="col"><h3>Rage</h3>${dots(s.rage.max, 10)}<h3>Gnosis</h3>${dots(s.gnosis.max, 10)}</div>
      <div class="col"><h3>Essence</h3><div class="big">${s.essence.value} / ${s.essence.max}</div></div></div>`)}
    <div class="cols2"><div class="col">${section("Charms", charms || `<div class="blank"></div>`)}</div><div class="col">${portrait ? section("Portrait", `<div class="center">${portrait}</div>`) : ""}</div></div>
    ${s.biography ? section("Description", `<div class="prose">${await rich(s.biography, actor)}</div>`) : ""}
  </div>`;
}

/* -------------------------------------------- */
/*  Items                                       */
/* -------------------------------------------- */

async function itemHtml(item) {
  const s = item.system, t = item.type;
  const stats = [];
  if (t === "weapon") stats.push(["Difficulty", s.difficulty], ["Damage", s.damageText], ["Roll", `${MTA.attributeLabels[s.attribute] ?? s.attribute} + ${MTA.abilityLabels[s.ability] ?? s.ability}`],
    ...(s.range ? [["Range", s.range], ["Rate", s.rate], ["Clip", s.clip]] : []), ["Conceal", s.conceal || "—"]);
  if (t === "armor") stats.push(["Rating", s.rating], ["Dexterity penalty", s.penalty || "none"], ["Soaks", { bashing: "Bashing only", lethal: "Bashing and lethal", aggravated: "All damage" }[s.soaks] ?? "Bashing and lethal"]);
  if (t === "rote") {
    stats.push(["Spheres", s.sphereText || "—"], ["Style", s.style]);
    if (s.practice) stats.push(["Practice", s.practice]);
    if (s.instruments) stats.push(["Instruments", s.instruments]);
    if (s.successes) stats.push(["Successes", s.successes]);
    const px = item.roteParadox;
    if (px?.lines?.length) stats.push(["Paradox", px.lines.join("; ")]);
  }
  if (t === "wonder") stats.push(["Kind", MTA.wonderKinds[s.kind] ?? s.kind], ["Rating", s.rating], ...(s.arete ? [["Arete", s.arete]] : []),
    ...(MTA.spheres.some(k => s.spheres?.[k]) ? [["Spheres", MTA.spheres.filter(k => s.spheres[k]).map(k => `${MTA.sphereLabels[k]} ${s.spheres[k]}`).join(", ")]] : []),
    ...(s.quintessence?.max ? [["Quintessence", `${s.quintessence.value} / ${s.quintessence.max}`]] : []));
  if (t === "power") stats.push(["Kind", MTA.powerKinds[s.kind] ?? s.kind], ["Rating", s.value], ...(s.pool ? [["Pool", s.pool]] : []), ...(s.cost ? [["Cost", s.cost]] : []), ["Difficulty", s.difficulty]);
  if (t === "background") stats.push(["Rating", `${s.value} / ${s.max}`]);
  if (t === "merit" || t === "flaw") stats.push(["Value", s.value], ...(s.category ? [["Category", s.category]] : []));
  if (t === "ability") stats.push(["Group", s.group], ["Rating", s.value], ...(s.spec ? [["Specialty", s.spec]] : []));
  if (t === "gear") stats.push(["Quantity", s.quantity]);
  if (s.detail) stats.push(["Detail", s.detail]);
  const img = item.img && !item.img.endsWith(".svg") ? `<img class="item-img" src="${esc(abs(item.img))}" alt=""/>` : "";
  return `<div class="page card">
    <header class="banner small"><div class="title">${esc(item.name)}</div><div class="sub">${esc(ITEM_TYPES[t] ?? t)}${item.actor ? ` · ${esc(item.actor.name)}` : ""}</div></header>
    <div class="card-top">${img}<table class="stats">${stats.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join("")}</table></div>
    ${s.description ? section("Description", `<div class="prose">${await rich(s.description, item)}</div>`) : ""}
    ${s.source ? `<p class="small">Source: ${esc(s.source)}</p>` : ""}
  </div>`;
}

/* -------------------------------------------- */
/*  Page and printing                           */
/* -------------------------------------------- */

const CSS = () => `
@font-face { font-family: "Cinzel"; src: url("${FONT("cinzel-latin-700-normal")}") format("woff2"); font-weight: 700; }
@font-face { font-family: "Cinzel"; src: url("${FONT("cinzel-latin-400-normal")}") format("woff2"); font-weight: 400; }
@font-face { font-family: "Cinzel Decorative"; src: url("${FONT("cinzel-decorative-latin-700-normal")}") format("woff2"); font-weight: 700; }
@font-face { font-family: "EB Garamond"; src: url("${FONT("eb-garamond-latin-400-normal")}") format("woff2"); font-weight: 400; }
@font-face { font-family: "EB Garamond"; src: url("${FONT("eb-garamond-latin-400-italic")}") format("woff2"); font-style: italic; }
@font-face { font-family: "EB Garamond"; src: url("${FONT("eb-garamond-latin-600-normal")}") format("woff2"); font-weight: 600; }
@page { size: letter; margin: 12mm; }
* { box-sizing: border-box; }
html, body { margin: 0; background: #fff; color: #000; font-family: "EB Garamond", Georgia, serif; font-size: 10.5pt; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.page { page-break-after: always; break-after: page; }
.page:last-child { page-break-after: auto; break-after: auto; }
.banner { text-align: center; border-top: 2.5pt double #000; border-bottom: 2.5pt double #000; padding: 4pt 0 3pt; margin-bottom: 6pt; }
.banner .title { font-family: "Cinzel Decorative", "Cinzel", serif; font-weight: 700; font-size: 22pt; letter-spacing: 1pt; }
.banner.small .title { font-size: 16pt; }
.banner .sub { font-family: "Cinzel", serif; font-size: 8.5pt; letter-spacing: 2pt; text-transform: uppercase; }
.identity { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 0 14pt; margin-bottom: 4pt; }
.field { display: flex; gap: 4pt; border-bottom: 0.6pt solid #000; margin: 2pt 0; min-height: 14pt; align-items: baseline; }
.fl { font-family: "Cinzel", serif; font-size: 8pt; white-space: nowrap; }
.fv { flex: 1; font-size: 10.5pt; }
section { margin: 5pt 0 2pt; }
h2 { text-align: center; margin: 4pt 0 3pt; font-family: "Cinzel", serif; font-weight: 700; font-size: 12pt; letter-spacing: 2pt; text-transform: uppercase;
  display: flex; align-items: center; gap: 8pt; }
h2::before, h2::after { content: ""; flex: 1; border-top: 1.2pt solid #000; }
h3 { text-align: center; font-family: "Cinzel", serif; font-size: 9.5pt; letter-spacing: 1pt; margin: 3pt 0 2pt; text-transform: uppercase; }
.cols3 { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 0 14pt; }
.cols2 { display: grid; grid-template-columns: 1fr 1fr; gap: 0 16pt; }
.trait { display: flex; justify-content: space-between; align-items: center; gap: 4pt; border-bottom: 0.4pt dotted #888; line-height: 13pt; }
.tl { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tl em { font-size: 8.5pt; }
.sf { font-size: 7.5pt; margin-left: 2pt; color: #777; }
.sf.on { color: #000; }
.key { text-align: center; font-size: 8pt; font-style: italic; margin-top: 2pt; }
.dots { display: inline-flex; gap: 1.6pt; flex: 0 0 auto; }
.dots i { width: 7pt; height: 7pt; border: 0.8pt solid #000; border-radius: 50%; display: inline-block; }
.dots i.on { background: #000; }
.boxes { display: inline-flex; gap: 1.6pt; flex-wrap: wrap; }
.boxes b { width: 8pt; height: 8pt; border: 0.8pt solid #000; display: inline-block; }
.boxes b.on { background: #000; }
.boxes.small b { width: 6pt; height: 6pt; }
.center { text-align: center; margin: 2pt 0; }
.adv-block { margin-bottom: 5pt; }
.wheel { width: 92pt; height: 92pt; }
.wheel text { font-family: "Cinzel", serif; font-size: 9px; }
.health .hl { display: grid; grid-template-columns: 1fr 22pt 12pt; align-items: center; line-height: 13pt; border-bottom: 0.4pt dotted #888; }
.health .pen { text-align: right; padding-right: 4pt; font-size: 9pt; }
.hbox { width: 10pt; height: 10pt; border: 0.8pt solid #000; display: inline-flex; align-items: center; justify-content: center; font-size: 8pt; line-height: 1; }
.line { display: flex; justify-content: space-between; gap: 8pt; border-bottom: 0.4pt dotted #888; line-height: 13pt; padding: 1pt 0; }
.line span:last-child { white-space: nowrap; font-size: 9.5pt; }
.line em { font-size: 9pt; }
.blank { border-bottom: 0.6pt solid #000; height: 14pt; }
table.combat { width: 100%; border-collapse: collapse; font-size: 9.5pt; }
table.combat th { font-family: "Cinzel", serif; font-size: 7.5pt; text-align: left; border-bottom: 0.8pt solid #000; }
table.combat td { border-bottom: 0.4pt dotted #888; padding: 1pt 2pt; }
.small { font-size: 9pt; }
.big { font-family: "Cinzel", serif; font-size: 16pt; text-align: center; }
.portrait { max-width: 100%; max-height: 220pt; border: 1pt solid #000; border-radius: 4pt; }
.prose { font-size: 10pt; line-height: 1.35; }
.prose p { margin: 0 0 5pt; }
.prose a { color: #000; text-decoration: none; }
.card-top { display: flex; gap: 12pt; align-items: flex-start; margin: 6pt 0; }
.item-img { width: 120pt; max-height: 160pt; object-fit: contain; border: 1pt solid #000; border-radius: 4pt; }
table.stats { flex: 1; border-collapse: collapse; }
table.stats th { font-family: "Cinzel", serif; font-size: 8.5pt; text-align: left; padding: 2pt 8pt 2pt 0; white-space: nowrap; vertical-align: top; }
table.stats td { border-bottom: 0.4pt dotted #888; padding: 2pt 0; }
`;

/** Build the page in a hidden frame and open the print dialog ("Save as PDF" makes the file). */
async function printHtml(title, body) {
  body = eraHtml(body);
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  document.body.append(frame);
  const doc = frame.contentDocument;
  doc.open();
  doc.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS()}</style></head><body>${body}</body></html>`);
  doc.close();
  await Promise.race([Promise.all([
    doc.fonts?.ready,
    ...[...doc.images].map(img => img.complete ? null : new Promise(r => { img.onload = img.onerror = r; }))
  ]), new Promise(r => setTimeout(r, 4000))]);
  const win = frame.contentWindow;
  const cleanup = () => setTimeout(() => frame.remove(), 1000);
  win.addEventListener("afterprint", cleanup, { once: true });
  // The print dialog's default file name comes from the page title; set the parent's too, as some browsers use it.
  const oldTitle = document.title;
  document.title = title;
  win.focus();
  win.print();
  document.title = oldTitle;
  setTimeout(() => frame.isConnected && frame.remove(), 120000);
}

export async function exportActorPdf(actor) {
  const body = actor.type === "spirit" ? await spiritHtml(actor) : await characterHtml(actor);
  return printHtml(actor.name, body);
}

export async function exportItemPdf(item) {
  return printHtml(item.name, await itemHtml(item));
}

/** Testing aid: the page's HTML without printing. */
export async function previewHtml(doc) {
  return doc.documentName === "Actor" ? (doc.type === "spirit" ? spiritHtml(doc) : characterHtml(doc)) : itemHtml(doc);
}
export { CSS as printCss };
