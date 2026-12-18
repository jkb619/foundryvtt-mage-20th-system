/**
 * AI character portraits (xAI / Grok): painted from a character spec, saved to Data/mta20-portraits, and used as the
 * actor's sheet picture and token (with Foundry's round token ring, so the square portrait sits in a circle).
 * Players without upload permission hand the picture to the Storyteller's client over the system socket.
 */
import { generateImages, imagesReady, shrinkImage, imageFileName, canUpload, storeImage } from "./images.mjs";

const SOCKET = "system.mta20";
export const PORTRAIT_DIR = "mta20-portraits";
const SIZE = 512;

export { imagesReady as portraitsReady };

const clean = t => String(t ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

/** The image prompt: the character's look, framed for a sheet picture and a round token. */
export function portraitPrompt(spec) {
  const look = clean(spec.appearance) || clean(spec.biography).split(/(?<=\.)\s/).slice(0, 2).join(" ");
  const who = spec.kind === "creature"
    ? `${spec.concept || "a monstrous creature"}, a creature of horror; show its head and upper body, or all of it if it is small or shapeless`
    : spec.kind === "spirit"
    ? `a spirit of the Umbra${spec.concept ? `, ${spec.concept}` : ""}, an otherworldly, non-human being`
    : [spec.concept || "a person", spec.affiliation && `of the ${spec.affiliation}`, spec.kind === "sleeper" ? "(an ordinary mortal)" : ""].filter(Boolean).join(" ");
  return `Character portrait for a modern urban gothic tabletop RPG (World of Darkness, present day). `
    + `Head and shoulders, face centred in the frame and looking toward the viewer, the whole head inside the picture with a little space around it, `
    + `plain dark softly lit background. Painterly, realistic, moody lighting. No text, no letters, no border, no frame, one figure only. `
    + `Subject: ${who}.${look ? ` Appearance: ${look}` : ""}`.slice(0, 1800);
}

/** Paint one portrait; returns its data URL and cost. */
export async function paintPortrait(spec, { signal = null } = {}) {
  const { images, cost } = await generateImages({ prompt: portraitPrompt(spec), n: 1, aspect: "1:1", signal });
  if (!images.length) throw new Error("xAI returned no picture.");
  return { src: images[0].src, cost };
}

/** The update that makes a picture the actor's portrait and token. */
const portraitUpdate = path => ({ img: path, "prototypeToken.texture.src": path, "prototypeToken.ring.enabled": true });

/**
 * Save a painted picture and set it as the actor's portrait and token. A player who may not upload files sends it to
 * the Storyteller's client, which saves it and updates the actor.
 */
export async function applyPortrait(actor, src) {
  const blob = await shrinkImage(src, { square: SIZE });
  const name = imageFileName(actor.name);
  if (canUpload()) {
    const path = await storeImage(blob, PORTRAIT_DIR, name);
    await actor.update(portraitUpdate(path));
    for (const t of actor.getActiveTokens(false, true)) await t.update({ "texture.src": path, "ring.enabled": true }).catch(() => {});
    return path;
  }
  if (!game.users.activeGM) throw new Error("Saving the portrait needs the Storyteller online (or permission to upload files).");
  const data = await new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(blob); });
  game.socket.emit(SOCKET, { action: "portrait-save", uuid: actor.uuid, name, data });
  return null;
}

/** The Storyteller's client saves portraits sent by players. */
export function registerPortraitSocket() {
  game.socket.on(SOCKET, async (msg, senderId) => {
    if (msg?.action !== "portrait-save" || !game.users.activeGM?.isSelf) return;
    try {
      const actor = await fromUuid(msg.uuid);
      const sender = game.users.get(senderId);
      if (!actor || (sender && !actor.testUserPermission(sender, "OWNER")) || !String(msg.data).startsWith("data:image/")) return;
      const blob = await (await fetch(msg.data)).blob();
      await actor.update(portraitUpdate(await storeImage(blob, PORTRAIT_DIR, msg.name)));
    } catch (err) { console.error("mta20 | portrait save", err); }
  });
}
