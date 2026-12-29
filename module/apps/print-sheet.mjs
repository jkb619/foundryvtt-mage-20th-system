/**
 * Export to PDF: a print-ready page for a character (laid out like the M20 character sheet: identity, Attributes,
 * Abilities, Spheres, Advantages, then the other traits on page two) or an item (a one-page card). The page is built
 * in a hidden frame and the browser's print dialog opens on it; choose "Save as PDF" there. Black on white, in the
 * system's book typefaces; original layout, no art from the books.
 */
import { MTA } from "../config.mjs";
import { eraHtml } from "../era.mjs";
import { t } from "../i18n.mjs";
import { techSphereName } from "../rules/optional-rules.mjs";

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
/** Item type names on the card (localized when the card is built). */
const ITEM_TYPES = { ability: "MTA20.Print.ItemType.ability", background: "MTA20.Print.ItemType.background", merit: "MTA20.Print.ItemType.merit",
  flaw: "MTA20.Print.ItemType.flaw", rote: "MTA20.Print.ItemType.rote", weapon: "MTA20.Print.ItemType.weapon", armor: "MTA20.Print.ItemType.armor",
  wonder: "MTA20.Print.ItemType.wonder", power: "MTA20.Print.ItemType.power", gear: "MTA20.Print.ItemType.gear", sphere: "MTA20.Print.ItemType.sphere" };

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
  return `<svg class="wheel" viewBox="0 0 104 104">${cells.map((_, i) => seg(i)).join("")}<text x="52" y="49" text-anchor="middle">${t("MTA20.Print.WheelQ", { n: w.quintessence })}</text><text x="52" y="62" text-anchor="middle">${t("MTA20.Print.WheelP", { n: w.paradox })}</text></svg>`;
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
  const sphereLabel = k => (tech && techSphereName(k)) || MTA.sphereLabels[k];

  // ---- Page 1
  const identity = `<div class="identity">
    <div>${field(t("MTA20.Print.Name"), actor.name)}${field(t("MTA20.Print.Player"), id.player)}${field(t("MTA20.Print.Chronicle"), id.chronicle)}</div>
    <div>${field(t("MTA20.Print.Nature"), id.nature)}${field(t("MTA20.Print.Demeanor"), id.demeanor)}${field(mage ? t("MTA20.Print.Essence") : t("MTA20.Print.Type"), mage ? id.essence : (creature ? t("MTA20.Print.CreatureScale", { scale: s.scale ?? "" }) : t("MTA20.Print.Mortal")))}</div>
    <div>${field(t("MTA20.Print.Affiliation"), id.affiliation)}${field(t("MTA20.Print.Sect"), id.sect)}${field(t("MTA20.Print.Concept"), id.concept)}</div></div>`;
  const attrCols = Object.entries(MTA.attributes).map(([g, keys]) =>
    `<div class="col"><h3>${esc(t(`MTA20.Sheet.AttributeGroup.${g}`))}</h3>${keys.map(k => row(MTA.attributeLabels[k], s.attributes[k]?.value ?? 0, 5, s.attributes[k]?.spec)).join("")}</div>`).join("");
  const spheres = mage ? section(tech ? t("MTA20.Print.SpheresTech") : t("MTA20.Print.Spheres"),
    `<div class="cols3">${[0, 1, 2].map(c => `<div class="col">${MTA.spheres.slice(c * 3, c * 3 + 3).map(k => row(sphereLabel(k), s.spheres[k]?.value ?? 0, 5, s.spheres[k]?.spec)).join("")}</div>`).join("")}</div>`) : "";
  const bgs = list(items("background"), b => row(b.name, b.system.value, 5), `<div class="blank"></div><div class="blank"></div><div class="blank"></div>`);
  const middle = mage
    ? `<div class="adv-block"><h3>${tech ? t("MTA20.Print.Enlightenment") : t("MTA20.Print.Arete")}</h3><div class="center">${dots(s.arete, 10)}</div></div>
       <div class="adv-block"><h3>${t("MTA20.Print.Willpower")}</h3><div class="center">${dots(s.willpower.max, 10)}</div><div class="center">${boxes(s.willpower.value, 10)}</div></div>
       <div class="adv-block"><h3>${t("MTA20.Print.QuintessenceParadox")}</h3><div class="center">${wheelSvg(s.wheel)}</div>${s.wheel.permanent ? `<div class="small center">${t("MTA20.Print.PermanentParadox", { n: s.wheel.permanent })}</div>` : ""}</div>`
    : `<div class="adv-block"><h3>${t("MTA20.Print.Willpower")}</h3><div class="center">${dots(s.willpower.max, 10)}</div><div class="center">${boxes(s.willpower.value, 10)}</div></div>
       ${type === "mortal" ? `<div class="adv-block"><h3>${t("MTA20.Print.Faith")}</h3><div class="center">${dots(s.faith ?? 0, 10)}</div></div><div class="adv-block"><h3>${t("MTA20.Print.Quintessence")}</h3><div class="center">${boxes(s.quintessence ?? 0, 20, "small")}</div></div>` : ""}`;
  const right = `<div class="adv-block"><h3>${t("MTA20.Print.Health")}</h3>${healthBlock(s)}</div>
    <div class="adv-block"><h3>${t("MTA20.Print.Experience")}</h3>${field(t("MTA20.Print.Total"), s.experience?.total ?? 0)}${field(t("MTA20.Print.Spent"), s.experience?.spent ?? 0)}</div>`;
  const page1 = `<div class="page">
    <header class="banner"><div class="title">${tech ? t("MTA20.Print.TitleTech") : t("MTA20.Print.Title")}</div><div class="sub">${t("MTA20.Print.CharacterRecord")}</div></header>
    ${identity}
    ${section(t("MTA20.Print.Attributes"), `<div class="cols3">${attrCols}</div>`)}
    ${section(t("MTA20.Print.Abilities"), `<div class="cols3">${abilityColumns(actor)}</div><div class="key">${t("MTA20.Print.SpecialityKey")}</div>`)}
    ${spheres}
    ${section(t("MTA20.Print.Advantages"), `<div class="cols3"><div class="col"><h3>${t("MTA20.Print.Backgrounds")}</h3>${bgs}</div><div class="col">${middle}</div><div class="col">${right}</div></div>`)}
  </div>`;

  // ---- Page 2
  const merits = [...items("merit").map(m => ({ m, f: false })), ...items("flaw").map(m => ({ m, f: true }))];
  const meritsHtml = list(merits, ({ m, f }) => `<div class="line"><span>${esc(m.name)}${m.system.detail ? ` <em>— ${esc(m.system.detail)}</em>` : ""}</span><span>${f ? t("MTA20.Print.FlawValue", { n: m.system.value }) : t("MTA20.Print.MeritValue", { n: m.system.value })}</span></div>`, `<div class="blank"></div><div class="blank"></div>`);
  const focus = mage ? `${field(t("MTA20.Print.Paradigm"), s.focus?.paradigm)}${field(t("MTA20.Print.Practice"), s.focus?.practice)}${field(t("MTA20.Print.Instruments"), s.focus?.instruments)}
    ${(s.resonance ?? []).length ? field(t("MTA20.Print.Resonance"), s.resonance.map(r => `${r.name} (${MTA.resonanceKinds[r.kind] ?? r.kind} ${r.value})`).join(", ")) : ""}` : "";
  const rotes = list(items("rote"), r => {
    const style = { coincidental: t("MTA20.Print.RoteStyle.coincidental"), vulgar: t("MTA20.Print.RoteStyle.vulgar"), either: t("MTA20.Print.RoteStyle.either") }[r.system.style] ?? r.system.style;
    return `<div class="line"><span><b>${esc(r.name)}</b>${r.system.successes ? ` <em>— ${esc(String(r.system.successes).slice(0, 90))}</em>` : ""}</span><span>${esc(r.system.sphereText ?? "")} · ${esc(style)}</span></div>`;
  }, `<div class="blank"></div><div class="blank"></div>`);
  const wonders = list(items("wonder"), w => `<div class="line"><span><b>${esc(w.name)}</b> <em>${esc(MTA.wonderKinds[w.system.kind] ?? w.system.kind)}</em></span><span>${t("MTA20.Print.RatingN", { n: w.system.rating })}${w.system.arete ? ` · ${t("MTA20.Print.AreteN", { n: w.system.arete })}` : ""}</span></div>`);
  const powers = list(items("power"), p => `<div class="line"><span><b>${esc(p.name)}</b>${p.system.pool ? ` <em>${esc(p.system.pool)}</em>` : ""}</span><span>${p.system.value ? `${p.system.value}` : ""}${p.system.cost ? ` · ${esc(p.system.cost)}` : ""}</span></div>`);
  const weapons = items("weapon");
  const combat = weapons.length ? `<table class="combat"><tr><th>${t("MTA20.Print.Col.Weapon")}</th><th>${t("MTA20.Print.Col.Diff")}</th><th>${t("MTA20.Print.Col.Damage")}</th><th>${t("MTA20.Print.Col.Range")}</th><th>${t("MTA20.Print.Col.Rate")}</th><th>${t("MTA20.Print.Col.Clip")}</th><th>${t("MTA20.Print.Col.Conceal")}</th></tr>
    ${weapons.map(w => `<tr><td>${esc(w.name)}</td><td>${w.system.difficulty}</td><td>${esc(w.system.damageText)}</td><td>${w.system.range || "—"}</td><td>${w.system.rate || "—"}</td><td>${w.system.clip || "—"}</td><td>${esc(w.system.conceal || "—")}</td></tr>`).join("")}</table>` : `<div class="blank"></div>`;
  const armor = list(items("armor"), a => `<div class="line"><span>${esc(a.name)}${a.system.equipped ? "" : ` <em>${t("MTA20.Print.NotWorn")}</em>`}</span><span>${t("MTA20.Print.RatingN", { n: a.system.rating })}${a.system.penalty ? ` · ${t("MTA20.Print.DexPenalty", { n: a.system.penalty })}` : ""}</span></div>`);
  const gear = list(items("gear"), g => `<div class="line"><span>${esc(g.name)}${g.system.detail ? ` <em>— ${esc(g.system.detail)}</em>` : ""}</span><span>${g.system.quantity > 1 ? `×${g.system.quantity}` : ""}</span></div>`);
  const soak = [t("MTA20.Print.SoakBashing", { n: s.attributes.stamina.value + (s.soak?.bonus ?? 0) }), s.soak?.lethal ? t("MTA20.Print.SoakLethal") : "", s.soak?.aggravated ? t("MTA20.Print.SoakAggravated") : ""].filter(Boolean).join(" · ");
  const portrait = actor.img && !actor.img.endsWith(".svg") ? `<img class="portrait" src="${esc(abs(actor.img))}" alt=""/>` : "";
  const bio = await rich(s.biography, actor);
  const notes = game.user.isGM ? await rich(s.notes, actor) : "";
  const page2 = `<div class="page">
    <header class="banner small"><div class="title">${esc(actor.name)}</div></header>
    <div class="cols2">
      <div class="col">
        ${section(t("MTA20.Print.MeritsFlaws"), meritsHtml)}
        ${mage ? section(t("MTA20.Print.Focus"), focus) : ""}
        ${mage ? section(t("MTA20.Print.Rotes"), rotes) : ""}
        ${powers ? section(creature ? t("MTA20.Print.Powers") : t("MTA20.Print.OtherPowers"), powers) : ""}
        ${creature && s.weaknesses ? section(t("MTA20.Print.Weaknesses"), `<p>${esc(s.weaknesses)}</p>`) : ""}
        ${wonders ? section(t("MTA20.Print.Wonders"), wonders) : ""}
      </div>
      <div class="col">
        ${section(t("MTA20.Print.Combat"), `${combat}<div class="small">${esc(soak)} · ${esc(t("MTA20.Print.InitiativeN", { n: s.initiative?.rating ?? "" }))}</div>${armor ? `<h3>${t("MTA20.Print.Armour")}</h3>${armor}` : ""}`)}
        ${section(t("MTA20.Print.Gear"), gear || `<div class="blank"></div>`)}
        ${portrait ? section(t("MTA20.Print.Portrait"), `<div class="center">${portrait}</div>`) : ""}
      </div>
    </div>
    ${bio ? section(t("MTA20.Print.DescriptionHistory"), `<div class="prose">${bio}</div>`) : ""}
    ${notes ? section(t("MTA20.Print.StorytellerNotes"), `<div class="prose">${notes}</div>`) : ""}
  </div>`;
  return page1 + page2;
}

async function spiritHtml(actor) {
  const s = actor.system;
  const charms = actor.items.filter(i => i.type === "power").map(p => `<div class="line"><span><b>${esc(p.name)}</b>${p.system.cost ? ` <em>${esc(p.system.cost)}</em>` : ""}</span></div>`).join("");
  const portrait = actor.img && !actor.img.endsWith(".svg") ? `<img class="portrait" src="${esc(abs(actor.img))}" alt=""/>` : "";
  return `<div class="page">
    <header class="banner"><div class="title">${t("MTA20.Print.Title")}</div><div class="sub">${t("MTA20.Print.SpiritRecord")}</div></header>
    <div class="identity"><div>${field(t("MTA20.Print.Name"), actor.name)}</div><div>${field(t("MTA20.Print.Concept"), s.identity?.concept)}</div><div>${field(t("MTA20.Print.Affiliation"), s.identity?.affiliation)}</div></div>
    ${section(t("MTA20.Print.Traits"), `<div class="cols3">
      <div class="col"><h3>${t("MTA20.Print.Willpower")}</h3>${dots(s.willpower.max, 10)}<br>${boxes(s.willpower.value, 10)}</div>
      <div class="col"><h3>${t("MTA20.Print.Rage")}</h3>${dots(s.rage.max, 10)}<h3>${t("MTA20.Print.Gnosis")}</h3>${dots(s.gnosis.max, 10)}</div>
      <div class="col"><h3>${t("MTA20.Print.Essence")}</h3><div class="big">${s.essence.value} / ${s.essence.max}</div></div></div>`)}
    <div class="cols2"><div class="col">${section(t("MTA20.Print.Charms"), charms || `<div class="blank"></div>`)}</div><div class="col">${portrait ? section(t("MTA20.Print.Portrait"), `<div class="center">${portrait}</div>`) : ""}</div></div>
    ${s.biography ? section(t("MTA20.Print.Description"), `<div class="prose">${await rich(s.biography, actor)}</div>`) : ""}
  </div>`;
}

/* -------------------------------------------- */
/*  Items                                       */
/* -------------------------------------------- */

async function itemHtml(item) {
  const s = item.system, type = item.type;
  const L = {
    difficulty: t("MTA20.Print.Stat.Difficulty"), damage: t("MTA20.Print.Stat.Damage"), roll: t("MTA20.Print.Stat.Roll"), range: t("MTA20.Print.Stat.Range"),
    rate: t("MTA20.Print.Stat.Rate"), clip: t("MTA20.Print.Stat.Clip"), conceal: t("MTA20.Print.Stat.Conceal"), rating: t("MTA20.Print.Stat.Rating"),
    spheres: t("MTA20.Print.Stat.Spheres"), kind: t("MTA20.Print.Stat.Kind")
  };
  const stats = [];
  if (type === "weapon") stats.push([L.difficulty, s.difficulty], [L.damage, s.damageText], [L.roll, `${MTA.attributeLabels[s.attribute] ?? s.attribute} + ${MTA.abilityLabels[s.ability] ?? s.ability}`],
    ...(s.range ? [[L.range, s.range], [L.rate, s.rate], [L.clip, s.clip]] : []), [L.conceal, s.conceal || "—"]);
  if (type === "armor") stats.push([L.rating, s.rating], [t("MTA20.Print.Stat.DexPenalty"), s.penalty || t("MTA20.Print.Stat.PenaltyNone")],
    [t("MTA20.Print.Stat.Soaks"), { bashing: t("MTA20.Print.Stat.SoaksBashing"), lethal: t("MTA20.Print.Stat.SoaksLethal"), aggravated: t("MTA20.Print.Stat.SoaksAll") }[s.soaks] ?? t("MTA20.Print.Stat.SoaksLethal")]);
  if (type === "rote") {
    stats.push([L.spheres, s.sphereText || "—"], [t("MTA20.Print.Stat.Style"), s.style]);
    if (s.practice) stats.push([t("MTA20.Print.Stat.Practice"), s.practice]);
    if (s.instruments) stats.push([t("MTA20.Print.Stat.Instruments"), s.instruments]);
    if (s.successes) stats.push([t("MTA20.Print.Stat.Successes"), s.successes]);
    const px = item.roteParadox;
    if (px?.lines?.length) stats.push([t("MTA20.Print.Stat.Paradox"), px.lines.join("; ")]);
  }
  if (type === "wonder") stats.push([L.kind, MTA.wonderKinds[s.kind] ?? s.kind], [L.rating, s.rating], ...(s.arete ? [[t("MTA20.Print.Stat.Arete"), s.arete]] : []),
    ...(MTA.spheres.some(k => s.spheres?.[k]) ? [[L.spheres, MTA.spheres.filter(k => s.spheres[k]).map(k => `${MTA.sphereLabels[k]} ${s.spheres[k]}`).join(", ")]] : []),
    ...(s.quintessence?.max ? [[t("MTA20.Print.Stat.Quintessence"), `${s.quintessence.value} / ${s.quintessence.max}`]] : []));
  if (type === "power") stats.push([L.kind, MTA.powerKinds[s.kind] ?? s.kind], [L.rating, s.value], ...(s.pool ? [[t("MTA20.Print.Stat.Pool"), s.pool]] : []), ...(s.cost ? [[t("MTA20.Print.Stat.Cost"), s.cost]] : []), [L.difficulty, s.difficulty]);
  if (type === "background") stats.push([L.rating, `${s.value} / ${s.max}`]);
  if (type === "merit" || type === "flaw") stats.push([t("MTA20.Print.Stat.Value"), s.value], ...(s.category ? [[t("MTA20.Print.Stat.Category"), s.category]] : []));
  if (type === "ability") stats.push([t("MTA20.Print.Stat.Group"), s.group], [L.rating, s.value], ...(s.spec ? [[t("MTA20.Print.Stat.Specialty"), s.spec]] : []));
  if (type === "gear") stats.push([t("MTA20.Print.Stat.Quantity"), s.quantity]);
  if (s.detail) stats.push([t("MTA20.Print.Stat.Detail"), s.detail]);
  const img = item.img && !item.img.endsWith(".svg") ? `<img class="item-img" src="${esc(abs(item.img))}" alt=""/>` : "";
  return `<div class="page card">
    <header class="banner small"><div class="title">${esc(item.name)}</div><div class="sub">${esc(ITEM_TYPES[type] ? t(ITEM_TYPES[type]) : type)}${item.actor ? ` · ${esc(item.actor.name)}` : ""}</div></header>
    <div class="card-top">${img}<table class="stats">${stats.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join("")}</table></div>
    ${s.description ? section(t("MTA20.Print.Description"), `<div class="prose">${await rich(s.description, item)}</div>`) : ""}
    ${s.source ? `<p class="small">${esc(t("MTA20.Print.Source", { source: s.source }))}</p>` : ""}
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
