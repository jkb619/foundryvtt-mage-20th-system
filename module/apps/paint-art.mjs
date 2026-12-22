/**
 * Paint art on demand: a character, creature or item that still has placeholder art (a compendium badge or a system
 * icon) can have a picture painted by the Pictures provider, one at a time, whenever you need it.
 *  - Characters and creatures: a portrait from their concept, affiliation and description; it becomes the sheet
 *    picture and the framed round token (and can then be brought to life).
 *  - Items: a picture of the object (or a symbol, for a trait or power) from its name and description.
 * Buttons: a brush on the sheet picture (always there for the owner, to repaint later; shown outright while the
 * picture is still a placeholder, on hover after),
 * and "Paint picture (AI)" in the Actors and Items sidebars' right-click menus. Compendium entries are locked: bring
 * one into the world first, then paint it.
 */
import { imagesReady, generateImages, shrinkImage, imageFileName, canUpload, storeImage } from "../ai/images.mjs";
import { paintPortrait, applyPortrait } from "../ai/portrait.mjs";

const IMAGE_DIR = "mta20-items";
const plain = html => { const d = document.createElement("div"); d.innerHTML = html ?? ""; return d.textContent.replace(/\s+/g, " ").trim(); };
const busy = new Set();

/** Placeholder art: the compendium's badges and icons, the system's type icons, Foundry's default icons. */
export const isPlaceholder = img => !img || /icons\/svg\/|systems\/mta20\/assets\/icons\/|modules\/mta-compendium\/assets\/(tokens|icons)\/|mystery-man/i.test(img);
const canPaint = doc => doc?.isOwner && imagesReady() && canUpload() && (doc.documentName === "Item" || ["mage", "mortal", "sorcerer", "creature", "spirit"].includes(doc.type));

export function registerPaintArt() {
  const option = (docOf) => ({
    label: "Paint picture (AI)", icon: "fa-solid fa-paintbrush",
    visible: li => { const d = docOf(li); return !!d && canPaint(d); },
    onClick: (event, li) => paint(docOf(li))
  });
  Hooks.on("getActorContextOptions", (app, options) => options.push(option(li => game.actors.get(li.dataset.entryId))));
  Hooks.on("getItemContextOptions", (app, options) => options.push(option(li => game.items.get(li.dataset.entryId))));
  // Item sheets: a brush on the picture.
  Hooks.on("renderDocumentSheetV2", (app, html) => {
    if (!(app.document instanceof Item)) return;
    const img = (html instanceof HTMLElement ? html : html[0])?.querySelector("img.mta-item-portrait");
    if (img) mountPaintButton(app.document, img);
  });
}

/** A brush button over a sheet picture (shown on hover), for owners who can paint. */
export function mountPaintButton(doc, img) {
  if (!img || !canPaint(doc)) return;
  const ph = isPlaceholder(doc.img);
  const holder = img.parentElement;
  holder.querySelector(".mta-paint-btn")?.remove();
  holder.classList.add("mta-paint-holder");
  const b = document.createElement("a");
  const working = busy.has(doc.uuid);
  b.className = `mta-paint-btn mta-ai mta-ai-icon ${ph ? "placeholder" : ""}`;
  b.innerHTML = `<i class="fa-solid ${working ? "fa-spinner fa-spin" : "fa-paintbrush"}"></i>`;
  b.dataset.tooltip = working ? "Painting…" : ph ? "Paint a picture for this (AI): it still has placeholder art" : "Paint a new picture (AI)";
  b.addEventListener("click", ev => { ev.preventDefault(); ev.stopPropagation(); if (!working) paint(doc); });
  holder.append(b);
}

/** Confirm, then paint a character's portrait or an item's picture. */
export async function paint(doc) {
  if (!doc) return;
  if (!canPaint(doc)) return ui.notifications.warn("Painting needs a Pictures provider (Configure AI Assistant) and permission to upload files.");
  if (doc.pack) return ui.notifications.warn("Compendium entries are locked: bring this into the world first, then paint it.");
  const actor = doc.documentName === "Actor";
  const ok = await foundry.applications.api.DialogV2.confirm({
    window: { title: `Paint: ${doc.name}`, icon: "fa-solid fa-paintbrush" }, classes: ["mta20", "mta-dialog"],
    content: `<p>Paint ${actor ? "a portrait" : "a picture"} for <b>${foundry.utils.escapeHTML(doc.name)}</b> from its ${actor ? "concept and description" : "name and description"}${actor ? ", and make its framed token" : ""}.</p>
      <p class="mta-hint">One picture from your Pictures provider (usually a few cents). The old picture is replaced.</p>`
  });
  if (!ok) return;
  busy.add(doc.uuid); doc.sheet?.rendered && doc.sheet.render();
  ui.notifications.info(`Painting ${doc.name}…`);
  try {
    if (actor) await paintActorNow(doc); else await paintItemNow(doc);
    ui.notifications.info(`${doc.name} has a new picture.`);
  } catch (err) { ui.notifications.error(`Painting ${doc.name} failed: ${err.message}`); }
  finally { busy.delete(doc.uuid); doc.sheet?.rendered && doc.sheet.render(); }
}

async function paintActorNow(actor) {
  const s = actor.system ?? {}, id = s.identity ?? {};
  const kind = actor.type === "creature" ? "creature" : actor.type === "spirit" ? "spirit" : actor.type === "mortal" || actor.type === "sorcerer" ? "sleeper" : "mage";
  const bio = plain(s.biography);
  const spec = { kind, concept: id.concept || actor.name, affiliation: id.affiliation || "", appearance: lookIn(bio), biography: bio.slice(0, 700) };
  const { src } = await paintPortrait(spec);
  if (!await applyPortrait(actor, src)) ui.notifications.info("Portrait sent to the Storyteller to save.");
}
/** The sentences of a description that say what someone looks like, if any. */
function lookIn(text) {
  const look = String(text).split(/(?<=[.!?])\s+/).filter(x => /\b(wears?|wearing|hair|eyes|face|tall|short|skin|dressed|looks?|appears?|scar|tattoo|coat|suit|skull|teeth|claws?|fur|scales)\b/i.test(x));
  return look.slice(0, 3).join(" ").slice(0, 500);
}

async function paintItemNow(item) {
  const what = plain(item.system?.description).slice(0, 500);
  const symbolic = ["merit", "flaw", "background", "power", "ability", "rote", "sphere"].includes(item.type);
  const prompt = `Painted ${symbolic ? "symbolic emblem" : "item illustration"} for a modern urban gothic tabletop RPG (World of Darkness), ${symbolic ? "an evocative symbol" : "the object alone"}, centred on a plain dark background, no text, no letters. `
    + `${item.name} (${item.type}${item.system?.kind ? `, ${item.system.kind}` : ""}).${what ? ` ${what}` : ""}`;
  const { images } = await generateImages({ prompt: prompt.slice(0, 1800), n: 1, aspect: "1:1" });
  if (!images[0]) throw new Error("No picture came back.");
  const path = await storeImage(await shrinkImage(images[0].src, { square: 400 }), IMAGE_DIR, imageFileName(item.name));
  await item.update({ img: path });
}
