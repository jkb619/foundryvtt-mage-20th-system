/**
 * Mood panel: the scene's atmospheric picture (or short looping video) in a frame above the canvas.
 * The map underneath does the mechanics; this only sets the mood. Stored on the scene as flags.mta20.mood.src.
 *  - Every player can fold it away to a small tab (remembered on their computer) or turn it off in System Settings.
 *  - The Storyteller can show it full-screen to everyone (Spotlight), change it or remove it.
 */
import { fromGM, localSrc } from "../socket-guard.mjs";
import { t } from "../i18n.mjs";

const SOCKET = "system.mta20";
let panel = null, collapsed = false;

const isVideo = src => /\.(webm|mp4|m4v|ogv)(\?|$)/i.test(src ?? "");
const media = (src, cls = "") => isVideo(src)
  ? `<video class="${cls}" src="${src}" autoplay loop muted playsinline></video>`
  : `<img class="${cls}" src="${src}" alt=""/>`;
const moodOf = scene => scene?.getFlag("mta20", "mood")?.src || "";
const setting = k => { try { return game.settings.get("mta20", k); } catch { return null; } };

export function registerMoodPanel() {
  game.settings.register("mta20", "moodPanel", {
    name: "MTA20.Settings.moodPanel.Name",
    hint: "MTA20.Settings.moodPanel.Hint",
    scope: "client", config: true, type: Boolean, default: true, onChange: () => render()
  });
  game.settings.register("mta20", "moodCollapsed", { scope: "client", config: false, type: Boolean, default: false });
  Hooks.on("canvasReady", () => render());
  Hooks.on("updateScene", (scene, changes) => { if (scene.id === canvas.scene?.id && foundry.utils.hasProperty(changes, "flags.mta20")) render(); });
  Hooks.once("ready", () => {
    collapsed = !!setting("moodCollapsed");
    game.socket.on(SOCKET, (msg, sender) => { if (msg?.action === "mood-spotlight" && msg.sceneId === canvas.scene?.id && fromGM(sender) && localSrc(msg.src)) spotlight(msg.src); });
    render();
  });
}

/** Draw (or remove) the panel for the scene being viewed. */
export function render() {
  const src = moodOf(canvas?.scene);
  if (!src || !setting("moodPanel")) { panel?.remove(); panel = null; return; }
  if (!panel) { panel = document.createElement("section"); panel.id = "mta-mood"; panel.className = "mta20"; document.body.append(panel); }
  const gm = game.user.isGM;
  panel.classList.toggle("collapsed", collapsed);
  panel.innerHTML = collapsed
    ? `<a class="mta-mood-tab" data-mood="toggle" data-tooltip="${t("MTA20.Mood.ShowTip")}"><i class="fa-solid fa-image"></i> ${t("MTA20.Mood.Tab")}</a>`
    : `<div class="mta-mood-frame" data-mood="${gm ? "spotlight" : "zoom"}" data-tooltip="${gm ? t("MTA20.Mood.SpotlightTip") : t("MTA20.Mood.EnlargeTip")}">${media(src)}</div>
       <div class="mta-mood-bar">
         ${gm ? `<a data-mood="spotlight" data-tooltip="${t("MTA20.Mood.SpotlightTip")}"><i class="fa-solid fa-expand"></i></a>
         <a data-mood="change" data-tooltip="${t("MTA20.Mood.ChangeTip")}"><i class="fa-solid fa-image"></i></a>
         <a data-mood="remove" data-tooltip="${t("MTA20.Mood.RemoveTip")}"><i class="fa-solid fa-trash"></i></a>
         <a data-mood="ambience" data-tooltip="${t("MTA20.Mood.AmbienceTip")}"><i class="fa-solid fa-wind"></i></a>` : ""}
         <a data-mood="toggle" data-tooltip="${t("MTA20.Mood.HideTip")}"><i class="fa-solid fa-chevron-up"></i></a>
       </div>`;
  panel.querySelectorAll("[data-mood]").forEach(el => el.addEventListener("click", ev => { ev.stopPropagation(); act(el.dataset.mood); }));
}

async function act(what) {
  const scene = canvas.scene, src = moodOf(scene);
  switch (what) {
    case "toggle": collapsed = !collapsed; await game.settings.set("mta20", "moodCollapsed", collapsed); return render();
    case "zoom": return spotlight(src);
    case "spotlight":
      game.socket.emit(SOCKET, { action: "mood-spotlight", sceneId: scene.id, src });
      return spotlight(src);
    case "change": {
      const FP = foundry.applications.apps.FilePicker.implementation;
      return new FP({ type: "imagevideo", current: src, callback: path => scene.setFlag("mta20", "mood", { src: path }) }).render(true);
    }
    case "remove": return scene.unsetFlag("mta20", "mood");
    case "ambience": return import("./ambience.mjs").then(m => m.editAmbience(scene));
  }
}

/** The mood picture large, over everything; any click or key closes it. */
export function spotlight(src) {
  if (!src) return;
  document.getElementById("mta-mood-spot")?.remove();
  const el = document.createElement("div");
  el.id = "mta-mood-spot"; el.className = "mta20";
  el.innerHTML = media(src) + `<div class="mta-mood-hint">${t("MTA20.Mood.ClickToClose")}</div>`;
  const close = () => { el.remove(); document.removeEventListener("keydown", close, true); };
  el.addEventListener("click", close);
  document.addEventListener("keydown", close, true);
  document.body.append(el);
}

/** For macros and the Scene Builder: give a scene a mood picture or video. */
export function setMood(scene, src) { return src ? scene.setFlag("mta20", "mood", { src }) : scene.unsetFlag("mta20", "mood"); }
