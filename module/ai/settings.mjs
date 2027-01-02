import { PROVIDERS, aiConfig, testConnection, usageText, AiError, listModels, modelOptions, money } from "./providers.mjs";
import { IMAGE_PROVIDERS, imageConfig, imageModels } from "./images.mjs";
import { MUSIC_PROVIDERS, SFX_PROVIDERS, musicConfig, sfxConfig, registerAudioGenSettings } from "./audio-gen.mjs";
import { VOICE_PROVIDERS, voiceConfig, voiceOptions, voiceKey, loadVoices, speak, registerVoiceSettings } from "./voice.mjs";
import { VIDEO_PROVIDERS, VIDEO_RESOLUTION_OPTIONS, VIDEO_MODEL_HINTS, VIDEO_LENGTHS, videoConfig, videoCost, registerVideoSettings } from "./video.mjs";
import { showCostTracker } from "./session-usage.mjs";
import { STT_PROVIDERS, sttConfig, sttKeyNote, sttPerHour, registerSttSettings, transcribe, startRecording, micProblem } from "./stt.mjs";
import { registerDefaultSettings, applyDefaultProviders, markChosen, gapHints, picksText, keyedCompanies, SUPPORT, SECTION_KEYS, sectionKeyFor, keySources, sectionLabel, COMPANY_NAME } from "./defaults.mjs";
import { known as knownVoices, forgetVoices, loadModel, MODEL_SIZE, minLines } from "../apps/voice-learn.mjs";
import { advancedFold, groupKeys, saveAdvanced, resetField, bindAdvanced } from "../advanced.mjs";
import { tierAllows } from "../tiers.mjs";
import { libraryStatus, buildLibraryIndex, DEFAULT_LIBRARY, OLD_DEFAULT_LIBRARIES, ensureLibraryFolder, uploadPdfs } from "./retrieval.mjs";
import { t } from "../i18n.mjs";
import { AI_SECTIONS, sectionOn, setSectionOn } from "./sections.mjs";

const { HandlebarsApplicationMixin, ApplicationV2, DialogV2 } = foundry.applications.api;

export function registerAiSettings() {
  const reg = (k, o) => game.settings.register("mta20", k, { config: false, ...o });
  // Secrets and per-person choices live in this browser only (client scope), never in the world database.
  reg("aiProvider", { scope: "client", type: String, default: "" });
  // Each AI section's Use box (ai/sections.mjs): the sections turned off in this browser, keys kept.
  reg("aiSectionsOff", { scope: "client", type: Object, default: {} });
  reg("aiApiKey", { scope: "client", type: String, default: "" });
  reg("aiBaseUrl", { scope: "client", type: String, default: "" });
  reg("aiModel", { scope: "client", type: String, default: "" });
  reg("aiLightModel", { scope: "client", type: String, default: "" });
  reg("aiEffort", { scope: "client", type: String, default: "low" });
  reg("aiModelCache", { scope: "client", type: Object, default: {} });
  reg("aiUsageTotals", { scope: "client", type: Object, default: {} });
  // Absolute path of Foundry's Data folder, learned when the system creates a folder (the browser can't see it otherwise).
  reg("dataRoot", { scope: "world", type: String, default: "" });
  // The PDF library is shared by the whole table, so it is a world setting (it holds no secrets).
  reg("aiLibraryPath", { scope: "world", type: String, default: DEFAULT_LIBRARY });
  reg("aiLibraryChunks", { scope: "client", type: Number, default: 4 });
  reg("aiImageModel", { scope: "client", type: String, default: "" });
  // Pictures can use a different company from the text model, with its own key (kept in this browser only).
  reg("aiImageProvider", { scope: "client", type: String, default: "" });
  reg("aiImageKey", { scope: "client", type: String, default: "" });
  reg("aiImageBaseUrl", { scope: "client", type: String, default: "" });
  reg("aiImageModelCache", { scope: "client", type: Object, default: {} });
  reg("welcomeShown", { scope: "world", type: Boolean, default: false });
  // Player handouts made by the AI along with a built scene or a written adventure (off by default).
  reg("aiAutoHandouts", { scope: "world", type: Boolean, default: false });
  registerVideoSettings();
  registerVoiceSettings();
  registerAudioGenSettings();
  registerSttSettings();
  registerDefaultSettings();

  game.settings.registerMenu("mta20", "pdfLibraryMenu", {
    name: "MTA20.Settings.pdfLibraryMenu.Name", label: "MTA20.Settings.pdfLibraryMenu.Label", icon: "fa-solid fa-book",
    hint: "MTA20.Settings.pdfLibraryMenu.Hint",
    type: PdfLibraryApp, restricted: false
  });
  game.settings.registerMenu("mta20", "aiMenu", {
    name: "MTA20.Settings.aiMenu.Name", label: "MTA20.Settings.aiMenu.Label", icon: "fa-solid fa-wand-magic-sparkles",
    hint: "MTA20.Settings.aiMenu.Hint",
    type: AiSettingsApp, restricted: false
  });
  game.settings.registerMenu("mta20", "welcomeMenu", {
    name: "MTA20.Settings.welcomeMenu.Name", label: "MTA20.Settings.welcomeMenu.Label", icon: "fa-solid fa-circle-info",
    hint: "MTA20.Settings.welcomeMenu.Hint", type: WelcomeApp, restricted: false
  });
}

/** Each section's header: its Use box, and ready / no key / not chosen / off. (The key counts without the Use box.) */
function sectionStates() {
  const keyed = {
    text: () => { const c = aiConfig(); return [c.provider, c.def && c.apiKey]; },
    images: () => { const c = imageConfig(); return [c.provider, c.def && c.apiKey]; },
    voice: () => { const c = voiceConfig(); return [c.provider, Object.keys(VOICE_PROVIDERS).some(p => voiceKey(p))]; },
    music: () => { const c = musicConfig(); return [c.provider, c.def && c.apiKey]; },
    sfx: () => { const c = sfxConfig(); return [c.provider, c.def && c.apiKey]; },
    stt: () => { const c = sttConfig(); return [c.provider, c.def && c.apiKey]; },
    video: () => { const c = videoConfig(); return [c.provider, c.def && c.apiKey]; }
  };
  return Object.fromEntries(AI_SECTIONS.map(k => {
    let provider = "", ready = false;
    try { [provider, ready] = keyed[k](); } catch { /* not set up */ }
    const on = sectionOn(k);
    const status = !on ? "off" : ready ? "ready" : provider ? "nokey" : "none";
    return [k, { on, status, label: t(`MTA20.AI.Sections.Status.${status}`) }];
  }));
}

/** The sections' twisties (open or closed remembered in this browser) and Use boxes (saved at once, keys kept). */
const OPEN_KEY = "mta20.aiSectionsOpen";
function bindSections(root) {
  let open = {};
  try { open = JSON.parse(localStorage.getItem(OPEN_KEY) || "{}"); } catch { /* none */ }
  for (const d of root.querySelectorAll("details[data-section]")) {
    d.open = !!open[d.dataset.section];
    d.addEventListener("toggle", () => {
      try { const o = JSON.parse(localStorage.getItem(OPEN_KEY) || "{}"); o[d.dataset.section] = d.open; localStorage.setItem(OPEN_KEY, JSON.stringify(o)); } catch { /* private mode */ }
    });
  }
  for (const cb of root.querySelectorAll("input[data-section-use]")) {
    cb.addEventListener("click", ev => ev.stopPropagation());
    cb.addEventListener("change", async () => {
      const k = cb.dataset.sectionUse;
      await setSectionOn(k, cb.checked);
      const st = sectionStates()[k], out = root.querySelector(`[data-section-status="${k}"]`);
      if (out) { out.textContent = st.label; out.dataset.state = st.status; }
      cb.closest("details")?.classList.toggle("mta-section-off", !cb.checked);
      // The AI buttons follow at once (as after Save).
      for (const a of [ui.scenes, ui.journal, ui.items, ui.actors, ui.chat]) a?.render?.();
    });
  }
}

/** "Copy the X key from …" choices for a section with no key of its own (never automatic). */
function copies(section, provider, to) {
  if (!provider || sectionKeyFor(section, provider)) return [];
  const company = COMPANY_NAME[provider] ?? VOICE_PROVIDERS[provider]?.short ?? provider;
  return keySources(provider, section).map(from => ({ to, from, provider, label: t("MTA20.AI.Settings.CopyKey", { company, section: sectionLabel(from) }) }));
}
/** The key box of Music, Sound effects or Speech to text: that section's own key, for the company it uses. */
function keyRow(section, provider) {
  const d = VOICE_PROVIDERS[provider];
  if (!d) return null;
  const name = SECTION_KEYS[section][1], key = game.settings.get("mta20", name);
  return { name, provider, company: d.short ?? d.label, key, ok: !!key, hint: d.keyHint ?? "", copies: copies(section, provider, name) };
}

export class AiSettingsApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "mta20-ai-settings", tag: "form", classes: ["mta20", "mta-ai-settings"],
    window: { title: "MTA20.AI.Settings.WindowTitle", icon: "fa-solid fa-wand-magic-sparkles", resizable: true },
    position: { width: 620, height: "auto" },
    form: { handler: AiSettingsApp.#onSubmit, closeOnSubmit: false, submitOnChange: false },
    actions: { micTest: AiSettingsApp.#onMicTest, voiceLearn: AiSettingsApp.#onVoiceLearn, forgetVoices: AiSettingsApp.#onForgetVoices, voices: AiSettingsApp.#onVoices, voicePreview: AiSettingsApp.#onVoicePreview, resetUsage: AiSettingsApp.#onResetUsage, costWindow: () => showCostTracker(), models: AiSettingsApp.#onModels, imageModels: AiSettingsApp.#onImageModels, test: AiSettingsApp.#onTest, library: () => new PdfLibraryApp().render(true), reveal: AiSettingsApp.#onReveal, copyKey: AiSettingsApp.#onCopyKey, guide: () => new WelcomeApp().render(true),
      advReset: function (event, el) { return resetField(this.element, el.dataset.key); } }
  };
  static PARTS = { body: { template: "systems/mta20/templates/apps/ai-settings.hbs" } };

  async _prepareContext() {
    const g = k => game.settings.get("mta20", k);
    const provider = g("aiProvider");
    const def = PROVIDERS[provider];
    return {
      sections: sectionStates(),
      providers: Object.fromEntries([["", t("MTA20.AI.Settings.NoneText")], ...Object.entries(PROVIDERS).map(([k, v]) => [k, v.label])]),
      provider, apiKey: g("aiApiKey"), hasKey: !!g("aiApiKey"), textCopies: copies("text", provider, "aiApiKey"),
      baseUrl: g("aiBaseUrl"), urlPlaceholder: def?.url ?? "", model: g("aiModel") || def?.model || "",
      ...(() => {
        const mo = modelOptions(provider);
        const model = g("aiModel") || def?.model || "";
        const known = mo.options.some(o => o.id === model);
        return { modelList: mo.options, lightModel: g("aiLightModel"), modelsLoaded: mo.loaded, modelLoadedAt: (g("aiModelCache")?.[provider]?.loaded ?? "").slice(0, 16).replace("T", " "),
          customModel: known ? "" : model, modelIsCustom: !known && !!model };
      })(),
      keyHint: { anthropic: "sk-ant-…", grok: "xai-…", openai: "sk-…", gemini: "AIza…" }[provider] ?? "",
      providerHint: ["anthropic", "grok", "openai", "gemini"].includes(provider) ? t(`MTA20.AI.Settings.ProviderHint.${provider}`) : "",
      ...(() => {
        const ic = imageConfig();
        const cache = g("aiImageModelCache")?.[ic.provider];
        const list = cache?.models?.length ? cache.models : (ic.def ? [{ id: ic.def.model, label: t("MTA20.AI.Settings.DefaultModel", { model: ic.def.model }) }] : []);
        const known = list.some(m => m.id === ic.model);
        return {
          imageProviders: Object.fromEntries([["", t("MTA20.AI.Settings.NoneImages")], ...Object.entries(IMAGE_PROVIDERS).map(([k, v]) => [k, v.label])]),
          imageProvider: ic.provider, imageKey: g("aiImageKey"), imageCopies: copies("images", ic.provider, "aiImageKey"),
          imageKeyHint: { grok: "xai-…", openai: "sk-…", gemini: "AIza…" }[ic.provider] ?? "",
          imageModel: ic.model, imageModelList: list, imageModelsLoaded: !!cache?.models?.length,
          imageModelLoadedAt: String(cache?.loaded ?? "").slice(0, 16).replace("T", " "),
          imageModelIsCustom: !known && !!ic.model, imageCustomModel: known ? "" : ic.model,
          imageBaseUrl: g("aiImageBaseUrl"), imageUrlPlaceholder: ic.def?.url ?? "", imageModelsMsg: this._imageMsg ?? ""
        };
      })(),
      ...(() => {
        const vc = videoConfig();
        return {
          videoProviders: Object.fromEntries([["", t("MTA20.AI.Settings.NoneVideo")], ...Object.entries(VIDEO_PROVIDERS).map(([k, v]) => [k, v.label])]),
          videoProvider: vc.provider, videoKey: g("aiVideoKey"), videoCopies: copies("video", vc.provider, "aiVideoKey"),
          videoKeyHint: { grok: "xai-…", gemini: "AIza…" }[vc.provider] ?? "", videoModelHint: VIDEO_MODEL_HINTS[vc.provider] ?? "",
          videoModel: g("aiVideoModel"), videoModelPlaceholder: vc.def?.model ?? "",
          videoResolutions: VIDEO_RESOLUTION_OPTIONS[vc.provider] ?? {}, videoResolution: vc.resolution,
          videoLengths: VIDEO_LENGTHS, videoSeconds: String(vc.seconds),
          videoEstimate: vc.def ? t("MTA20.AI.Settings.VideoEstimate", { cost: videoCost(vc).toFixed(2) }) : ""
        };
      })(),
      ...(() => {
        const vc = voiceConfig();
        const list = voiceOptions(vc.provider);
        return {
          voiceProviders: Object.fromEntries([["", t("MTA20.AI.Settings.NoneVoice")], ...Object.entries(VOICE_PROVIDERS).map(([k, v]) => [k, v.label])]),
          voiceProvider: vc.provider,
          voiceKeys: Object.entries(VOICE_PROVIDERS).map(([id, d]) => ({ id, label: d.label, key: g(`aiVoiceKey_${id}`) || (id === vc.provider ? g("aiVoiceKey") : ""),
            copies: copies("voice", id, `aiVoiceKey_${id}`), hint: d.keyHint, model: g("aiVoiceModels")?.[id] ?? "", modelPlaceholder: d.model, hasModel: !!d.model, ready: !!voiceKey(id) })),
          voiceList: list.some(v => v.id === vc.voice) || !vc.voice ? list : [{ id: vc.voice, label: vc.voice }, ...list], voiceNarrator: vc.voice,
          voiceSpeed: vc.speed, voiceNotes: g("aiVoiceNotes"), voiceTakesNotes: !!vc.def?.instructions,
          voiceAuto: game.settings.get("mta20", "aiVoiceAuto"), autoHandouts: game.settings.get("mta20", "aiAutoHandouts"), voiceForNew: game.settings.get("mta20", "aiVoiceForNew")
        };
      })(),
      ...(() => {
        const mc = musicConfig(), sc = sfxConfig();
        return {
          musicProviders: Object.fromEntries([["", t("MTA20.Common.None")], ...Object.entries(MUSIC_PROVIDERS).map(([k, v]) => [k, v.label])]), musicProvider: mc.provider,
          musicModels: MUSIC_PROVIDERS[mc.provider]?.models ?? {}, musicModel: mc.model, musicKey: keyRow("music", mc.provider),
          sfxProviders: Object.fromEntries([["", t("MTA20.Common.None")], ...Object.entries(SFX_PROVIDERS).map(([k, v]) => [k, v.label])]), sfxProvider: sc.provider,
          sfxKey: keyRow("sfx", sc.provider)
        };
      })(),
      ...(() => {
        const c = sttConfig();
        return {
          sttProviders: Object.fromEntries([["", t("MTA20.AI.Settings.NoneStt")], ...Object.entries(STT_PROVIDERS).map(([k, v]) => [k, v.label])]),
          sttProvider: c.provider, sttModel: g("aiSttModel"), sttModelPlaceholder: c.def?.model ?? "", sttLanguage: g("aiSttLanguage"),
          sttKey: keyRow("stt", c.provider), sttKeyOk: !!c.apiKey, sttPrice: sttPerHour(c) ? t("MTA20.AI.Settings.SttPrice", { cost: sttPerHour(c).toFixed(2) }) : "", micProblem: micProblem(),
          voiceLearn: !!g("voiceLearn"), voiceModelSize: MODEL_SIZE, voiceMinLines: minLines(),
          sttAdvanced: advancedFold(["stt", "voice"], { name: "stt", editable: g => g !== "stt" || game.user.isGM }),
          voicesKnown: knownVoices().map(v => t(v.lines === 1 ? "MTA20.AI.Settings.VoiceLines.One" : "MTA20.AI.Settings.VoiceLines.Other", { name: v.name, n: v.lines })).join(", ")
        };
      })(),
      effort: g("aiEffort"),
      efforts: { low: t("MTA20.AI.Settings.Effort.low"), medium: t("MTA20.AI.Settings.Effort.medium"), high: t("MTA20.AI.Settings.Effort.high") },
      isAnthropic: provider === "anthropic",
      totals: (() => {
        const u = g("aiUsageTotals") ?? {};
        if (!u.requests) return null;
        const f = v => Number(v ?? 0).toLocaleString();
        return { requests: u.requests, input: f((u.input ?? 0) + (u.cached ?? 0) + (u.cacheWrite ?? 0)), cached: f(u.cached), output: f(u.output),
          reasoning: f(u.reasoning), cost: money(u.cost ?? 0), unpriced: u.unpriced ?? 0, since: String(u.since ?? "").slice(0, 16).replace("T", " ") };
      })(),
      // Provider-side gaps: a line in each section where a company with a key here can't do that feature.
      gaps: {
        text: gapHints("text", provider), images: gapHints("images", imageConfig().provider), video: gapHints("video", videoConfig().provider),
        voice: [...gapHints("voice", voiceConfig().provider), ...(keyedCompanies().includes("openai") ? [t("MTA20.AI.Gap.openaiSpeechEnds")] : [])],
        design: game.settings.get("mta20", "aiVoiceForNew") === "design" && !keyedCompanies().some(p => SUPPORT.design.includes(p)) ? [t("MTA20.AI.Gap.designNone")] : [],
        stt: gapHints("stt", sttConfig().provider), music: gapHints("music", musicConfig().provider), sfx: gapHints("sfx", sfxConfig().provider)
      },
      isGM: game.user.isGM
    };
  }

  _onRender() {
    bindAdvanced(this.element);
    // First time the settings open with a key and no model list yet: fetch the list (with prices) automatically.
    const g = k => game.settings.get("mta20", k);
    // At the Basic tier the AI is off: no network calls from this window.
    if (!tierAllows("ai")) return;
    bindSections(this.element);
    if (!this._autoLoaded && sectionOn("text") && g("aiProvider") && g("aiApiKey") && !(g("aiModelCache")?.[g("aiProvider")]?.models?.length)) {
      this._autoLoaded = true;
      const out = this.element.querySelector("[data-models-result]");
      if (out) out.textContent = t("MTA20.AI.Settings.LoadingModels");
      listModels().then(() => this.render()).catch(err => { if (out) out.textContent = t("MTA20.AI.Settings.LoadModelsFailed", { message: err.message }); });
    }
    // Pictures: the same automatic first load of the model list, and the provider switch.
    const ic = imageConfig();
    if (!this._autoImages && sectionOn("images") && ic.def && ic.apiKey && !(g("aiImageModelCache")?.[ic.provider]?.models?.length)) {
      this._autoImages = true;
      const out = this.element.querySelector("[data-image-models-result]");
      if (out) out.textContent = t("MTA20.AI.Settings.LoadingImageModels");
      AiSettingsApp.#loadImageModels().then(() => this.render()).catch(err => { if (out) out.textContent = t("MTA20.AI.Settings.LoadImageModelsFailed", { message: err.message }); });
    }
    const isel = this.element.querySelector("select[name=aiImageModelSelect]");
    const icustom = this.element.querySelector("[data-custom-image-model]");
    isel?.addEventListener("change", () => { if (icustom) icustom.hidden = isel.value !== "__other"; });
    this.element.querySelector("select[name=aiImageProvider]")?.addEventListener("change", async ev => {
      await markChosen("images");
      await AiSettingsApp.#save(this.element);
      await game.settings.set("mta20", "aiImageProvider", ev.target.value);
      await game.settings.set("mta20", "aiImageModel", "");
      await game.settings.set("mta20", "aiImageKey", "");
      await game.settings.set("mta20", "aiImageBaseUrl", "");
      this._autoImages = false;
      this.render();
    });
    // Music, Sound effects and Speech to text: a key typed in the section's box is saved at once, so its status follows.
    for (const el of this.element.querySelectorAll("input[data-section-key]")) el.addEventListener("change", async () => {
      await AiSettingsApp.#save(this.element);
      this.render();
    });
    for (const n of ["aiMusicProvider", "aiSfxProvider", "aiSttProvider"]) this.element.querySelector(`select[name=${n}]`)?.addEventListener("change", async ev => {
      await markChosen({ aiMusicProvider: "music", aiSfxProvider: "sfx", aiSttProvider: "stt" }[n]);
      await AiSettingsApp.#save(this.element);
      await game.settings.set("mta20", n, ev.target.value);
      if (n === "aiMusicProvider") await game.settings.set("mta20", "aiMusicModel", "");
      if (n === "aiSttProvider") await game.settings.set("mta20", "aiSttModel", "");
      this.render();
    });
    this.element.querySelector("select[name=aiVoiceProvider]")?.addEventListener("change", async ev => {
      await markChosen("voice");
      await AiSettingsApp.#save(this.element);
      // The older single key belonged to the previous narrator provider: keep it as that provider's key.
      const prev = game.settings.get("mta20", "aiVoiceProvider"), old = game.settings.get("mta20", "aiVoiceKey");
      if (prev && old && !game.settings.get("mta20", `aiVoiceKey_${prev}`)) await game.settings.set("mta20", `aiVoiceKey_${prev}`, old);
      await game.settings.set("mta20", "aiVoiceKey", "");
      await game.settings.set("mta20", "aiVoiceProvider", ev.target.value);
      await game.settings.set("mta20", "aiVoiceNarrator", "");
      this.render();
    });
    this.element.querySelector("select[name=aiVideoProvider]")?.addEventListener("change", async ev => {
      await markChosen("video");
      await AiSettingsApp.#save(this.element);
      await game.settings.set("mta20", "aiVideoProvider", ev.target.value);
      await game.settings.set("mta20", "aiVideoModel", "");
      await game.settings.set("mta20", "aiVideoKey", "");
      this.render();
    });
    const sel = this.element.querySelector("select[name=aiModelSelect]");
    const custom = this.element.querySelector("[data-custom-model]");
    sel?.addEventListener("change", () => { if (custom) custom.hidden = sel.value !== "__other"; });
    this.element.querySelector("select[name=aiProvider]")?.addEventListener("change", async ev => {
      await markChosen("text");
      await game.settings.set("mta20", "aiProvider", ev.target.value);
      await game.settings.set("mta20", "aiModel", "");
      await game.settings.set("mta20", "aiLightModel", "");
      this._autoLoaded = false;
      this.render();
    });
  }

  static async #save(form) {
    const fd = new foundry.applications.ux.FormDataExtended(form).object;
    // The pull-down chooses a model; "other" uses the typed name instead.
    if (fd.aiModelSelect !== undefined) fd.aiModel = fd.aiModelSelect === "__other" ? (fd.aiModelCustom ?? "") : fd.aiModelSelect;
    if (fd.aiImageModelSelect !== undefined) fd.aiImageModel = fd.aiImageModelSelect === "__other" ? (fd.aiImageModelCustom ?? "") : fd.aiImageModelSelect;
    for (const k of ["aiProvider", "aiApiKey", "aiBaseUrl", "aiModel", "aiLightModel", "aiEffort", "aiLibraryChunks", "aiImageProvider", "aiImageKey", "aiImageBaseUrl", "aiImageModel",
      "aiVideoProvider", "aiVideoKey", "aiVideoModel", "aiVideoResolution", "aiVideoSeconds",
      "aiMusicProvider", "aiMusicModel", "aiMusicKey", "aiSfxProvider", "aiSfxKey", "aiSttProvider", "aiSttModel", "aiSttKey", "aiSttLanguage",
      "aiVoiceProvider", "aiVoiceNarrator", "aiVoiceForNew", "aiVoiceSpeed", "aiVoiceNotes", ...Object.keys(VOICE_PROVIDERS).map(p => `aiVoiceKey_${p}`)]) {
      const n = k === "aiLibraryChunks" || k === "aiVideoSeconds" || k === "aiVoiceSpeed";
      if (k in fd) await game.settings.set("mta20", k, n ? Number(fd[k]) || 0 : String(fd[k] ?? "").trim());
    }
    const vm = Object.fromEntries(Object.keys(VOICE_PROVIDERS).filter(p => `aiVoiceModel_${p}` in fd).map(p => [p, String(fd[`aiVoiceModel_${p}`] ?? "").trim()]));
    if (Object.keys(vm).length) await game.settings.set("mta20", "aiVoiceModels", { ...(game.settings.get("mta20", "aiVoiceModels") ?? {}), ...vm });
    if (game.user.isGM && "aiVoiceAuto" in fd) await game.settings.set("mta20", "aiVoiceAuto", !!fd.aiVoiceAuto);
    if (game.user.isGM && "aiAutoHandouts" in fd) await game.settings.set("mta20", "aiAutoHandouts", !!fd.aiAutoHandouts);
    // Speech to text → Advanced: the speech-to-chat limits (the Storyteller's) and voice learning (this browser's).
    await saveAdvanced(fd, [...groupKeys("stt"), ...groupKeys("voice")]);
  }
  static async #onSubmit(event, form) {
    await AiSettingsApp.#save(form);
    // Sections still empty (and never chosen) get the best provider for the keys entered.
    const picked = await applyDefaultProviders();
    if (picked.length) ui.notifications.info(t("MTA20.AI.Settings.DefaultsPicked", { list: picksText(Object.fromEntries(picked.map(p => [p.section, p.provider]))) }));
    ui.notifications.info(t("MTA20.AI.Settings.Saved"));
    foundry.applications.instances.get("mta20-setup-wizard")?.render(); for (const d of [ui.scenes, ui.journal, ui.items, ui.actors, ui.chat]) d?.render?.();   // AI buttons appear or go with the keys
    this.close();
  }
  /** Fetch the picture models for the chosen picture provider and remember them (with when). */
  static async #loadImageModels() {
    const ic = imageConfig();
    const models = await imageModels(ic);
    const cache = foundry.utils.deepClone(game.settings.get("mta20", "aiImageModelCache") ?? {});
    cache[ic.provider] = { loaded: new Date().toISOString(), models };
    await game.settings.set("mta20", "aiImageModelCache", cache);
    if (models.length && !models.some(m => m.id === ic.model)) await game.settings.set("mta20", "aiImageModel", models[0].id);
    return models;
  }
  static async #onImageModels() {
    const out = this.element.querySelector("[data-image-models-result]");
    if (out) { out.textContent = t("MTA20.AI.Settings.AskingProvider"); out.className = "mta-test-result"; }
    try {
      await AiSettingsApp.#save(this.element);
      const list = await AiSettingsApp.#loadImageModels();
      // Say what came back, so a reload that finds the same list still visibly did something.
      const when = new Date().toLocaleTimeString();
      this._imageMsg = list.length
        ? t(list.length === 1 ? "MTA20.AI.Settings.FoundImageModels.One" : "MTA20.AI.Settings.FoundImageModels.Other", { n: list.length, when, models: list.map(m => m.id).join(", ") })
        : t("MTA20.AI.Settings.NoImageModels", { when });
      ui.notifications.info(this._imageMsg);
      this.render();
    } catch (err) {
      if (out) { out.textContent = err instanceof AiError ? err.message : t("MTA20.AI.Settings.Failed", { message: err.message }); out.classList.add("bad"); }
    }
  }
  static async #onModels() {
    await AiSettingsApp.#save(this.element);
    const out = this.element.querySelector("[data-models-result]");
    out.textContent = t("MTA20.AI.Settings.AskingProvider"); out.className = "mta-test-result";
    try {
      const list = await listModels();
      ui.notifications.info(t("MTA20.AI.Settings.LoadedModels", { n: list.length }));
      this.render();
    } catch (err) {
      out.textContent = err instanceof AiError ? err.message : t("MTA20.AI.Settings.Failed", { message: err.message }); out.classList.add("bad");
    }
  }

  /** Voice learning on (after saying what it downloads and keeps) or off. */
  static async #onVoiceLearn(event, el) {
    const on = !game.settings.get("mta20", "voiceLearn");
    if (on) {
      const ok = await DialogV2.confirm({ window: { title: "MTA20.AI.Settings.VoiceLearn.Title" }, content: `
        <p>${t("MTA20.AI.Settings.VoiceLearn.Intro")}</p>
        <ul><li>${t("MTA20.AI.Settings.VoiceLearn.Download", { size: MODEL_SIZE })}</li>
        <li>${t("MTA20.AI.Settings.VoiceLearn.Prints")}</li>
        <li>${t("MTA20.AI.Settings.VoiceLearn.Consent")}</li></ul>` });
      if (!ok) return;
      const out = this.element.querySelector("[data-voice-learn-result]");
      el.disabled = true;
      try {
        await game.settings.set("mta20", "voiceLearn", true);
        if (out) out.textContent = t("MTA20.AI.Settings.VoiceLearn.Loading");
        await loadModel((pct, file) => { if (out) out.textContent = file ? t("MTA20.AI.Settings.VoiceLearn.DownloadingFile", { pct, file: String(file).split("/").pop() }) : t("MTA20.AI.Settings.VoiceLearn.Downloading", { pct }); });
        ui.notifications.info(t("MTA20.AI.Settings.VoiceLearn.On"));
      } catch (err) {
        await game.settings.set("mta20", "voiceLearn", false);
        ui.notifications.error(t("MTA20.AI.Settings.VoiceLearn.LoadFailed", { message: err.message }));
      }
    } else await game.settings.set("mta20", "voiceLearn", false);
    this.render();
  }
  static async #onForgetVoices() {
    if (!await DialogV2.confirm({ window: { title: "MTA20.AI.Settings.ForgetVoices.Title" }, content: `<p>${t("MTA20.AI.Settings.ForgetVoices.Content")}</p>` })) return;
    await forgetVoices(); this.render();
  }
  /** Record a few seconds and show what the speech-to-text provider heard. */
  static async #onMicTest(event, el) {
    await AiSettingsApp.#save(this.element);
    const out = this.element.querySelector("[data-stt-result]");
    const say = text => { if (out) out.textContent = text; };
    let rec;
    try {
      rec = await startRecording({ maxSeconds: 5 });
      el.disabled = true; say(t("MTA20.AI.Settings.Mic.Listening"));
      await new Promise(r => setTimeout(r, 5000));
      const { blob, seconds } = await rec.stop();
      say(t("MTA20.AI.Settings.Mic.Transcribing"));
      const text = await transcribe(blob, { seconds });
      say(text ? t("MTA20.AI.Settings.Mic.Heard", { text }) : t("MTA20.AI.Settings.Mic.HeardNothing"));
    } catch (err) {
      rec?.cancel();
      say(err.name === "NotAllowedError" ? t("MTA20.AI.Settings.Mic.Refused") : t("MTA20.AI.Settings.Mic.Failed", { message: err.message }));
    } finally { el.disabled = false; }
  }
  /** Ask the provider which voices this key can use. */
  static async #onVoices(event, target) {
    const out = this.element.querySelector("[data-voice-result]");
    try {
      await AiSettingsApp.#save(this.element);
      const p = target.dataset.provider || game.settings.get("mta20", "aiVoiceProvider");
      const list = await loadVoices(p);
      if (out) out.textContent = t("MTA20.AI.Settings.VoicesAvailable", { provider: VOICE_PROVIDERS[p]?.label, n: list.length });
      this.render();
    } catch (err) { if (out) out.textContent = err.message; }
  }
  /** Read a sample line with the current narrator settings (in this browser only). */
  static async #onVoicePreview() {
    const out = this.element.querySelector("[data-voice-result]");
    try {
      await AiSettingsApp.#save(this.element);
      if (out) out.textContent = t("MTA20.AI.Settings.Speaking");
      const { blob } = await speak(t("MTA20.AI.Settings.SampleLine"));
      const url = URL.createObjectURL(blob);
      const a = new Audio(url); a.onended = () => URL.revokeObjectURL(url);
      await a.play();
      if (out) out.textContent = "";
    } catch (err) { if (out) out.textContent = err.message; }
  }

  static async #onResetUsage() {
    await game.settings.set("mta20", "aiUsageTotals", {});
    this.render();
  }

  static async #onTest() {
    await AiSettingsApp.#save(this.element);
    const out = this.element.querySelector("[data-test-result]");
    out.textContent = t("MTA20.AI.Settings.Testing"); out.className = "mta-test-result";
    try {
      const r = await testConnection();
      out.textContent = t("MTA20.AI.Settings.Connected", { usage: usageText(r) }); out.classList.add("ok");
    } catch (err) {
      out.textContent = err instanceof AiError ? err.message : t("MTA20.AI.Settings.Failed", { message: err.message }); out.classList.add("bad");
    }
  }
  /** "Copy the X key from …": that section's key becomes this one's too (the user's explicit choice; each stays its own). */
  static async #onCopyKey(event, target) {
    const { to, from, provider } = target.dataset;
    const key = sectionKeyFor(from, provider);
    if (!to || !key) return;
    await AiSettingsApp.#save(this.element);
    await game.settings.set("mta20", to, key);
    this.render();
  }

  static #onReveal(event, target) {
    const input = target.closest(".mta-key-row")?.querySelector("input") ?? this.element.querySelector("input[name=aiApiKey]");
    input.type = input.type === "password" ? "text" : "password";
  }
}


/**
 * The PDF library: the Storyteller's Mage PDFs and their index. Its own window (not inside the AI Assistant) since
 * the index also drives /rule lookups and which supplements' optional rules appear.
 */
export class PdfLibraryApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "mta20-pdf-library", tag: "form", classes: ["mta20", "mta-ai-settings"],
    window: { title: "MTA20.PdfLibrary.WindowTitle", icon: "fa-solid fa-book", resizable: true },
    position: { width: 620, height: "auto" },
    form: { handler: PdfLibraryApp.#onSubmit, closeOnSubmit: false, submitOnChange: false },
    actions: { copyPath: PdfLibraryApp.#onCopyPath, index: PdfLibraryApp.#onIndex, browse: PdfLibraryApp.#onBrowse }
  };
  static PARTS = { body: { template: "systems/mta20/templates/apps/pdf-library.hbs" } };

  async _prepareContext() {
    const g = k => game.settings.get("mta20", k);
    return { libraryPath: g("aiLibraryPath"), chunks: g("aiLibraryChunks"), isGM: game.user.isGM, library: await libraryStatus() };
  }

  _onRender() {
    const zone = this.element.querySelector("[data-pdf-drop]");
    if (zone) {
      const filePicker = this.element.querySelector("input[data-pick=files]");
      const folderPicker = this.element.querySelector("input[data-pick=folder]");
      this.element.querySelector("[data-choose=files]")?.addEventListener("click", ev => { ev.stopPropagation(); filePicker.click(); });
      this.element.querySelector("[data-choose=folder]")?.addEventListener("click", ev => { ev.stopPropagation(); folderPicker.click(); });
      filePicker.addEventListener("change", () => this.#addPdfs([...filePicker.files]));
      folderPicker.addEventListener("change", () => this.#addPdfs([...folderPicker.files]));
      for (const type of ["dragenter", "dragover"]) zone.addEventListener(type, ev => {
        ev.preventDefault(); ev.stopPropagation();
        if (ev.dataTransfer) ev.dataTransfer.dropEffect = "copy";
        zone.classList.add("drag");
      });
      zone.addEventListener("dragleave", ev => { if (!zone.contains(ev.relatedTarget)) zone.classList.remove("drag"); });
      zone.addEventListener("drop", async ev => {
        ev.preventDefault(); ev.stopPropagation(); zone.classList.remove("drag");
        this.#addPdfs(await filesFromDrop(ev.dataTransfer));
      });
    }
  }

  static async #save(form) {
    const fd = new foundry.applications.ux.FormDataExtended(form).object;
    if ("aiLibraryChunks" in fd) await game.settings.set("mta20", "aiLibraryChunks", Number(fd.aiLibraryChunks) || 0);
    if (game.user.isGM && "aiLibraryPath" in fd) await game.settings.set("mta20", "aiLibraryPath", String(fd.aiLibraryPath).trim().replace(/^\/+|\/+$/g, ""));
    if (game.user.isGM) await ensureLibraryFolder();
  }
  static async #onSubmit(event, form) {
    await PdfLibraryApp.#save(form);
    ui.notifications.info(t("MTA20.PdfLibrary.Saved"));
    this.close();
  }

  /** Copy the library folder's Windows path; Win+R, Ctrl+V, Enter then opens it in File Explorer. */
  static async #onCopyPath() {
    const rel = String(this.element.querySelector("input[name=aiLibraryPath]")?.value || game.settings.get("mta20", "aiLibraryPath")).replace(/^\/+|\/+$/g, "");
    const root = game.settings.get("mta20", "dataRoot") || "%LOCALAPPDATA%\\FoundryVTT\\Data";
    const path = `${root.replace(/[\\/]+$/, "")}\\${rel.replace(/\//g, "\\")}`;
    let copied = false;
    try { await navigator.clipboard.writeText(path); copied = true; } catch { /* clipboard unavailable */ }
    const esc = foundry.utils.escapeHTML;
    await DialogV2.prompt({
      window: { title: "MTA20.PdfLibrary.CopyPath.Title", icon: "fa-solid fa-folder-open" },
      classes: ["mta20", "mta-dialog"],
      content: `<p>${t(copied ? "MTA20.PdfLibrary.CopyPath.Copied" : "MTA20.PdfLibrary.CopyPath.CopyThis")}</p>
        <p><input type="text" readonly value="${esc(path)}" style="width:100%;font-family:monospace"/></p>
        <ol><li>${t("MTA20.PdfLibrary.CopyPath.Step1")}</li><li>${t("MTA20.PdfLibrary.CopyPath.Step2")}</li><li>${t("MTA20.PdfLibrary.CopyPath.Step3")}</li></ol>
        <p class="mta-hint">${t("MTA20.PdfLibrary.CopyPath.Hint", { folder: `<code>${esc(rel)}</code>` })}</p>`,
      ok: { label: "MTA20.Common.Done", icon: "fa-solid fa-check" },
      rejectClose: false
    });
  }

  static async #onBrowse() {
    const FP = foundry.applications.apps.FilePicker.implementation;
    const input = this.element.querySelector("input[name=aiLibraryPath]");
    // "any" mode lists the files and accepts drag-and-drop uploads; choosing a file selects its folder.
    new FP({ type: "any", current: input.value, callback: path => { input.value = /\.[a-z0-9]+$/i.test(path) ? path.split("/").slice(0, -1).join("/") : path; } }).render(true);
  }
  /** Upload dropped PDFs with progress, then rebuild the index automatically. */
  async #addPdfs(fileList) {
    const files = [...(fileList ?? [])];
    const pdfs = uniqueNames(files.filter(f => /\.pdf$/i.test(f.name)));
    const out = this.element.querySelector("[data-index-result]");
    const bar = this.element.querySelector("[data-pdf-progress]");
    if (!pdfs.length) { out.textContent = t("MTA20.PdfLibrary.OnlyPdfs"); return; }
    if (pdfs.length < files.length) ui.notifications.info(t("MTA20.PdfLibrary.Skipped", { pdfs: pdfs.length, other: files.length - pdfs.length }));
    await PdfLibraryApp.#save(this.element);
    try {
      bar.hidden = false;
      const names = await uploadPdfs(pdfs, p => {
        bar.value = p.pct;
        out.textContent = t("MTA20.PdfLibrary.Uploading", { file: p.file, i: p.index + 1, count: p.count, pct: p.pct });
      });
      bar.hidden = true;
      out.textContent = t("MTA20.PdfLibrary.AddedBuilding", { n: names.length });
      const r = await buildLibraryIndex(msg => { out.textContent = msg; });
      ui.notifications.info(t("MTA20.PdfLibrary.Added", { n: names.length, chunks: r.chunks, files: r.files }));
      this.render();
    } catch (err) {
      bar.hidden = true;
      out.textContent = err.message;
    }
  }

  static async #onIndex() {
    await PdfLibraryApp.#save(this.element);
    const out = this.element.querySelector("[data-index-result]");
    try {
      const r = await buildLibraryIndex(msg => { out.textContent = msg; });
      out.textContent = t("MTA20.PdfLibrary.Indexed", { files: r.files, chunks: r.chunks });
      this.render();
    } catch (err) { out.textContent = err.message; }
  }
}

/** Shown once to the Storyteller the first time a world runs the system; reopen from Game Settings. */
export class WelcomeApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "mta20-welcome", classes: ["mta20", "mta-welcome"],
    window: { title: "MTA20.Welcome.WindowTitle", icon: "fa-solid fa-moon", resizable: true },
    position: { width: 720, height: 760 },
    actions: {
      ai: () => new AiSettingsApp().render(true),
      journal: WelcomeApp.#onJournal,
      close: WelcomeApp.#onDone
    }
  };
  static PARTS = { body: { template: "systems/mta20/templates/apps/welcome.hbs", scrollable: [".mta-welcome-body"] } };

  async _prepareContext() {
    const libraryPath = game.settings.get("mta20", "aiLibraryPath") || DEFAULT_LIBRARY;
    const { startHereHtml } = await import("../help/help.mjs");
    return { isGM: game.user.isGM, libraryPath, libraryCode: libraryCode(libraryPath), dataPath: "Data", startHere: startHereHtml() };
  }

  _onClose(options) {
    super._onClose(options);
    if (game.user.isGM && !game.settings.get("mta20", "welcomeShown")) game.settings.set("mta20", "welcomeShown", true);
  }

  static async #onDone() {
    if (game.user.isGM) await game.settings.set("mta20", "welcomeShown", true);
    this.close();
  }

  static async #onJournal() {
    const libraryPath = game.settings.get("mta20", "aiLibraryPath") || DEFAULT_LIBRARY;
    const html = await foundry.applications.handlebars.renderTemplate("systems/mta20/templates/apps/welcome-content.hbs", { libraryPath, libraryCode: libraryCode(libraryPath) });
    let j = game.journal.getName("Mage System Guide: Tools, AI and PDFs");
    if (j) await j.pages.contents[0]?.update({ "text.content": html });
    else j = await JournalEntry.implementation.create({ name: "Mage System Guide: Tools, AI and PDFs", pages: [{ name: t("MTA20.Welcome.JournalPage"), type: "text", text: { content: html } }] });
    j.sheet.render(true);
  }
}

/** The library folder as escaped <code> markup, for the guide's sentence that names it ({code}). */
const libraryCode = path => `<code>${foundry.utils.escapeHTML(String(path ?? ""))}</code>`;

export async function maybeShowWelcome() {
  await migrateLibraryPath();
  ensureLibraryFolder();
  if (!game.user.isGM) return;
  // A world that hasn't chosen a feature tier gets the setup wizard in place of the welcome guide (until "Not now").
  const W = await import("../apps/setup-wizard.mjs");
  if (W.shouldShowWizard()) return W.openSetupWizard();
  if (!game.settings.get("mta20", "welcomeShown")) new WelcomeApp().render(true);
}

/**
 * Worlds saved with an old default path move to the persistent storage folder.
 * PDFs already in systems/mta20/mta20-library are moved there too (server-side files can't be moved
 * from the browser, so the Storyteller is told to move them if any are found).
 */
async function migrateLibraryPath() {
  if (!game.user.isGM) return;
  const current = game.settings.get("mta20", "aiLibraryPath");
  if (!OLD_DEFAULT_LIBRARIES.includes(current)) return;
  await game.settings.set("mta20", "aiLibraryPath", DEFAULT_LIBRARY);
  try {
    const FP = foundry.applications.apps.FilePicker.implementation;
    const old = await FP.browse("data", current);
    const pdfs = old.files.filter(f => /\.pdf$/i.test(f));
    if (pdfs.length) ui.notifications.warn(t("MTA20.PdfLibrary.Moved", { folder: DEFAULT_LIBRARY, n: pdfs.length, old: current }), { permanent: true });
  } catch { /* old folder doesn't exist */ }
}

/**
 * Collect files from a drop, walking into dropped folders (and their subfolders).
 * Each file keeps the folder path it came from in `relPath`.
 */
async function filesFromDrop(dt) {
  const entries = [...(dt?.items ?? [])].map(i => i.webkitGetAsEntry?.()).filter(Boolean);
  if (!entries.length) return [...(dt?.files ?? [])];
  const out = [];
  const walk = async (entry, prefix) => {
    if (entry.isFile) {
      const file = await new Promise((res, rej) => entry.file(res, rej));
      file.relPath = prefix;
      out.push(file);
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      let batch;
      do {
        batch = await new Promise((res, rej) => reader.readEntries(res, rej));
        for (const e of batch) await walk(e, `${prefix}${entry.name}/`);
      } while (batch.length);
    }
  };
  for (const e of entries) await walk(e, "");
  return out;
}

/** The library is one flat folder: give PDFs with the same name from different folders distinct names. */
function uniqueNames(files) {
  const seen = new Map();
  return files.map(f => {
    const n = f.name.toLowerCase();
    if (!seen.has(n)) { seen.set(n, 1); return f; }
    const folder = (f.relPath || f.webkitRelativePath || "").split("/").filter(Boolean).slice(-2, -1)[0] ?? `copy${seen.get(n)}`;
    seen.set(n, seen.get(n) + 1);
    return new File([f], `${folder} - ${f.name}`, { type: f.type });
  });
}
