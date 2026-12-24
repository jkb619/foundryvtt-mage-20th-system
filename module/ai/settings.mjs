import { PROVIDERS, aiConfig, testConnection, usageText, AiError, listModels, modelOptions, money } from "./providers.mjs";
import { IMAGE_PROVIDERS, imageConfig, imageModels } from "./images.mjs";
import { MUSIC_PROVIDERS, SFX_PROVIDERS, musicConfig, sfxConfig, registerAudioGenSettings } from "./audio-gen.mjs";
import { VOICE_PROVIDERS, voiceConfig, voiceOptions, voiceKey, loadVoices, speak, registerVoiceSettings } from "./voice.mjs";
import { VIDEO_PROVIDERS, VIDEO_RESOLUTION_OPTIONS, VIDEO_MODEL_HINTS, VIDEO_LENGTHS, videoConfig, videoCost, registerVideoSettings } from "./video.mjs";
import { showCostTracker } from "./session-usage.mjs";
import { STT_PROVIDERS, sttConfig, sttKeyNote, registerSttSettings, transcribe, startRecording, micProblem } from "./stt.mjs";
import { known as knownVoices, forgetVoices, loadModel, MODEL_SIZE, MIN_LINES } from "../apps/voice-learn.mjs";
import { libraryStatus, buildLibraryIndex, DEFAULT_LIBRARY, OLD_DEFAULT_LIBRARIES, ensureLibraryFolder, uploadPdfs } from "./retrieval.mjs";

const { HandlebarsApplicationMixin, ApplicationV2, DialogV2 } = foundry.applications.api;

export function registerAiSettings() {
  const reg = (k, o) => game.settings.register("mta20", k, { config: false, ...o });
  // Secrets and per-person choices live in this browser only (client scope), never in the world database.
  reg("aiProvider", { scope: "client", type: String, default: "" });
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

  game.settings.registerMenu("mta20", "pdfLibraryMenu", {
    name: "PDF library", label: "Your Mage PDFs", icon: "fa-solid fa-book",
    hint: "The folder of your Mage PDFs and its index: used by the AI tools, /rule lookups, and to decide which supplements' optional rules appear.",
    type: PdfLibraryApp, restricted: false
  });
  game.settings.registerMenu("mta20", "aiMenu", {
    name: "AI Assistant", label: "Configure AI Assistant", icon: "fa-solid fa-wand-magic-sparkles",
    hint: "Providers, keys and models for the AI tools: text, pictures, video, voice, music, sound effects and speech to text.",
    type: AiSettingsApp, restricted: false
  });
  game.settings.registerMenu("mta20", "welcomeMenu", {
    name: "Getting Started", label: "Show the welcome guide", icon: "fa-solid fa-circle-info",
    hint: "The tools, the AI features, costs, and where to put your PDFs.", type: WelcomeApp, restricted: false
  });
}

export class AiSettingsApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "mta20-ai-settings", tag: "form", classes: ["mta20", "mta-ai-settings"],
    window: { title: "AI Assistant", icon: "fa-solid fa-wand-magic-sparkles", resizable: true },
    position: { width: 620, height: "auto" },
    form: { handler: AiSettingsApp.#onSubmit, closeOnSubmit: false, submitOnChange: false },
    actions: { micTest: AiSettingsApp.#onMicTest, voiceLearn: AiSettingsApp.#onVoiceLearn, forgetVoices: AiSettingsApp.#onForgetVoices, syrinscapeTest: AiSettingsApp.#onSyrinscapeTest, voices: AiSettingsApp.#onVoices, voicePreview: AiSettingsApp.#onVoicePreview, resetUsage: AiSettingsApp.#onResetUsage, costWindow: () => showCostTracker(), models: AiSettingsApp.#onModels, imageModels: AiSettingsApp.#onImageModels, test: AiSettingsApp.#onTest, library: () => new PdfLibraryApp().render(true), reveal: AiSettingsApp.#onReveal, guide: () => new WelcomeApp().render(true) }
  };
  static PARTS = { body: { template: "systems/mta20/templates/apps/ai-settings.hbs" } };

  async _prepareContext() {
    const g = k => game.settings.get("mta20", k);
    const provider = g("aiProvider");
    const def = PROVIDERS[provider];
    return {
      providers: Object.fromEntries([["", "None (AI features off)"], ...Object.entries(PROVIDERS).map(([k, v]) => [k, v.label])]),
      provider, apiKey: g("aiApiKey"), hasKey: !!g("aiApiKey"),
      baseUrl: g("aiBaseUrl"), urlPlaceholder: def?.url ?? "", model: g("aiModel") || def?.model || "",
      ...(() => {
        const mo = modelOptions(provider);
        const model = g("aiModel") || def?.model || "";
        const known = mo.options.some(o => o.id === model);
        return { modelList: mo.options, lightModel: g("aiLightModel"), modelsLoaded: mo.loaded, modelLoadedAt: (g("aiModelCache")?.[provider]?.loaded ?? "").slice(0, 16).replace("T", " "),
          customModel: known ? "" : model, modelIsCustom: !known && !!model };
      })(),
      keyHint: { anthropic: "sk-ant-…", grok: "xai-…", openai: "sk-…", gemini: "AIza…" }[provider] ?? "",
      providerHint: {
        anthropic: "Claude Opus gives the best rules judgement; Claude Haiku is much cheaper. Requests use structured output and prompt caching.",
        grok: "Uses the Grok Responses API with structured output; xAI caches repeated prompts and reports exact costs.",
        openai: "Uses the OpenAI Responses API with structured output. OpenAI doesn't publish prices to the system, so costs show as unknown.",
        gemini: "Uses the Gemini API with a JSON response schema. Google doesn't publish prices to the system, so costs show as unknown."
      }[provider] ?? "",
      ...(() => {
        const ic = imageConfig();
        const cache = g("aiImageModelCache")?.[ic.provider];
        const list = cache?.models?.length ? cache.models : (ic.def ? [{ id: ic.def.model, label: `${ic.def.model} (default)` }] : []);
        const known = list.some(m => m.id === ic.model);
        return {
          imageProviders: Object.fromEntries([["", "None (no AI pictures)"], ...Object.entries(IMAGE_PROVIDERS).map(([k, v]) => [k, v.label])]),
          imageProvider: ic.provider, imageKey: g("aiImageKey"), imageSameAsText: !!ic.provider && ic.provider === provider,
          imageKeyHint: { grok: "xai-…", openai: "sk-…", gemini: "AIza…" }[ic.provider] ?? "",
          imageModel: ic.model, imageModelList: list, imageModelsLoaded: !!cache?.models?.length,
          imageModelLoadedAt: String(cache?.loaded ?? "").slice(0, 16).replace("T", " "),
          imageModelIsCustom: !known && !!ic.model, imageCustomModel: known ? "" : ic.model,
          imageBaseUrl: g("aiImageBaseUrl"), imageUrlPlaceholder: ic.def?.url ?? "", imageModelsMsg: this._imageMsg ?? ""
        };
      })(),
      ...(() => {
        const vc = videoConfig();
        const sharedKey = !!vc.provider && ((provider === vc.provider && g("aiApiKey")) || (imageConfig().provider === vc.provider && imageConfig().apiKey));
        return {
          videoProviders: Object.fromEntries([["", "None (no AI videos)"], ...Object.entries(VIDEO_PROVIDERS).map(([k, v]) => [k, v.label])]),
          videoProvider: vc.provider, videoKey: g("aiVideoKey"), videoKeyShared: !!sharedKey,
          videoKeyHint: { grok: "xai-…", gemini: "AIza…" }[vc.provider] ?? "", videoModelHint: VIDEO_MODEL_HINTS[vc.provider] ?? "",
          videoModel: g("aiVideoModel"), videoModelPlaceholder: vc.def?.model ?? "",
          videoResolutions: VIDEO_RESOLUTION_OPTIONS[vc.provider] ?? {}, videoResolution: vc.resolution,
          videoLengths: VIDEO_LENGTHS, videoSeconds: String(vc.seconds),
          videoEstimate: vc.def ? `about $${videoCost(vc).toFixed(2)} per video` : ""
        };
      })(),
      ...(() => {
        const vc = voiceConfig();
        const list = voiceOptions(vc.provider);
        const shared = p => [aiConfig(), imageConfig(), videoConfig()].some(c => c.provider === p && c.apiKey);
        return {
          voiceProviders: Object.fromEntries([["", "None (no reading aloud)"], ...Object.entries(VOICE_PROVIDERS).map(([k, v]) => [k, v.label])]),
          voiceProvider: vc.provider,
          voiceKeys: Object.entries(VOICE_PROVIDERS).map(([id, d]) => ({ id, label: d.label, key: g(`aiVoiceKey_${id}`) || (id === vc.provider ? g("aiVoiceKey") : ""),
            shared: shared(id), hint: d.keyHint, model: g("aiVoiceModels")?.[id] ?? "", modelPlaceholder: d.model, hasModel: !!d.model, ready: !!voiceKey(id) })),
          voiceList: list.some(v => v.id === vc.voice) || !vc.voice ? list : [{ id: vc.voice, label: vc.voice }, ...list], voiceNarrator: vc.voice,
          voiceSpeed: vc.speed, voiceNotes: g("aiVoiceNotes"), voiceTakesNotes: !!vc.def?.instructions,
          voiceAuto: game.settings.get("mta20", "aiVoiceAuto"), autoHandouts: game.settings.get("mta20", "aiAutoHandouts"), voiceForNew: game.settings.get("mta20", "aiVoiceForNew")
        };
      })(),
      ...(() => {
        const mc = musicConfig(), sc = sfxConfig();
        const keyNote = p => p === "elevenlabs" ? "the ElevenLabs key in Voice" : p === "gemini" ? "your Gemini key (Text, Pictures, Video or Voice)" : "";
        return {
          musicProviders: Object.fromEntries([["", "None"], ...Object.entries(MUSIC_PROVIDERS).map(([k, v]) => [k, v.label])]), musicProvider: mc.provider,
          musicModels: MUSIC_PROVIDERS[mc.provider]?.models ?? {}, musicModel: mc.model, musicKeyNote: keyNote(mc.provider), musicKeyOk: !!mc.apiKey,
          sfxProviders: Object.fromEntries([["", "None"], ...Object.entries(SFX_PROVIDERS).map(([k, v]) => [k, v.label])]), sfxProvider: sc.provider,
          sfxKeyNote: keyNote(sc.provider), sfxKeyOk: !!sc.apiKey,
          syrinscape: !!game.modules.get("syrinscape-control")?.active, syrinscapeToken: game.settings.get("mta20", "syrinscapeGmToken")
        };
      })(),
      ...(() => {
        const c = sttConfig();
        return {
          sttProviders: Object.fromEntries([["", "None (no speech to text)"], ...Object.entries(STT_PROVIDERS).map(([k, v]) => [k, v.label])]),
          sttProvider: c.provider, sttModel: g("aiSttModel"), sttModelPlaceholder: c.def?.model ?? "", sttLanguage: g("aiSttLanguage"),
          sttKeyNote: sttKeyNote(c.provider), sttKeyOk: !!c.apiKey, sttPrice: c.def?.perHour ? `about $${c.def.perHour.toFixed(2)} an hour of speech` : "", micProblem: micProblem(),
          voiceLearn: !!g("voiceLearn"), voiceModelSize: MODEL_SIZE, voiceMinLines: MIN_LINES,
          voicesKnown: knownVoices().map(v => `${v.name} (${v.lines} line${v.lines === 1 ? "" : "s"})`).join(", ")
        };
      })(),
      effort: g("aiEffort"),
      efforts: { low: "Low (cheapest, recommended)", medium: "Medium", high: "High (slower, costlier)" },
      isAnthropic: provider === "anthropic",
      totals: (() => {
        const t = g("aiUsageTotals") ?? {};
        if (!t.requests) return null;
        const f = v => Number(v ?? 0).toLocaleString();
        return { requests: t.requests, input: f((t.input ?? 0) + (t.cached ?? 0) + (t.cacheWrite ?? 0)), cached: f(t.cached), output: f(t.output),
          reasoning: f(t.reasoning), cost: money(t.cost ?? 0), unpriced: t.unpriced ?? 0, since: String(t.since ?? "").slice(0, 16).replace("T", " ") };
      })(),
      isGM: game.user.isGM
    };
  }

  _onRender() {
    // First time the settings open with a key and no model list yet: fetch the list (with prices) automatically.
    const g = k => game.settings.get("mta20", k);
    if (!this._autoLoaded && g("aiProvider") && g("aiApiKey") && !(g("aiModelCache")?.[g("aiProvider")]?.models?.length)) {
      this._autoLoaded = true;
      const out = this.element.querySelector("[data-models-result]");
      if (out) out.textContent = "Loading the models your key can use…";
      listModels().then(() => this.render()).catch(err => { if (out) out.textContent = `Could not load models: ${err.message}`; });
    }
    // Pictures: the same automatic first load of the model list, and the provider switch.
    const ic = imageConfig();
    if (!this._autoImages && ic.def && ic.apiKey && !(g("aiImageModelCache")?.[ic.provider]?.models?.length)) {
      this._autoImages = true;
      const out = this.element.querySelector("[data-image-models-result]");
      if (out) out.textContent = "Loading the picture models your key can use…";
      AiSettingsApp.#loadImageModels().then(() => this.render()).catch(err => { if (out) out.textContent = `Could not load picture models: ${err.message}`; });
    }
    const isel = this.element.querySelector("select[name=aiImageModelSelect]");
    const icustom = this.element.querySelector("[data-custom-image-model]");
    isel?.addEventListener("change", () => { if (icustom) icustom.hidden = isel.value !== "__other"; });
    this.element.querySelector("select[name=aiImageProvider]")?.addEventListener("change", async ev => {
      await AiSettingsApp.#save(this.element);
      await game.settings.set("mta20", "aiImageProvider", ev.target.value);
      await game.settings.set("mta20", "aiImageModel", "");
      await game.settings.set("mta20", "aiImageKey", "");
      await game.settings.set("mta20", "aiImageBaseUrl", "");
      this._autoImages = false;
      this.render();
    });
    for (const n of ["aiMusicProvider", "aiSfxProvider", "aiSttProvider"]) this.element.querySelector(`select[name=${n}]`)?.addEventListener("change", async ev => {
      await AiSettingsApp.#save(this.element);
      await game.settings.set("mta20", n, ev.target.value);
      if (n === "aiMusicProvider") await game.settings.set("mta20", "aiMusicModel", "");
      if (n === "aiSttProvider") await game.settings.set("mta20", "aiSttModel", "");
      this.render();
    });
    this.element.querySelector("select[name=aiVoiceProvider]")?.addEventListener("change", async ev => {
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
      "aiMusicProvider", "aiMusicModel", "aiSfxProvider", "aiSttProvider", "aiSttModel", "aiSttLanguage",
      "aiVoiceProvider", "aiVoiceNarrator", "aiVoiceForNew", "aiVoiceSpeed", "aiVoiceNotes", ...Object.keys(VOICE_PROVIDERS).map(p => `aiVoiceKey_${p}`)]) {
      const n = k === "aiLibraryChunks" || k === "aiVideoSeconds" || k === "aiVoiceSpeed";
      if (k in fd) await game.settings.set("mta20", k, n ? Number(fd[k]) || 0 : String(fd[k] ?? "").trim());
    }
    const vm = Object.fromEntries(Object.keys(VOICE_PROVIDERS).filter(p => `aiVoiceModel_${p}` in fd).map(p => [p, String(fd[`aiVoiceModel_${p}`] ?? "").trim()]));
    if (Object.keys(vm).length) await game.settings.set("mta20", "aiVoiceModels", { ...(game.settings.get("mta20", "aiVoiceModels") ?? {}), ...vm });
    if (game.user.isGM && "syrinscapeToken" in fd && String(fd.syrinscapeToken ?? "").trim() !== game.settings.get("mta20", "syrinscapeGmToken")) {
      const token = String(fd.syrinscapeToken ?? "").trim();
      await game.settings.set("mta20", "syrinscapeEnabled", !!token);   // players' browsers join (or stop) as listeners
      await game.settings.set("mta20", "syrinscapeGmToken", token);     // this browser only; reloads it
    }
    if (game.user.isGM && "aiVoiceAuto" in fd) await game.settings.set("mta20", "aiVoiceAuto", !!fd.aiVoiceAuto);
    if (game.user.isGM && "aiAutoHandouts" in fd) await game.settings.set("mta20", "aiAutoHandouts", !!fd.aiAutoHandouts);
  }
  static async #onSubmit(event, form) {
    await AiSettingsApp.#save(form);
    ui.notifications.info("AI Assistant settings saved in this browser."); for (const d of [ui.scenes, ui.journal, ui.items, ui.actors, ui.chat]) d?.render?.();   // AI buttons appear or go with the keys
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
    if (out) { out.textContent = "Asking the provider…"; out.className = "mta-test-result"; }
    try {
      await AiSettingsApp.#save(this.element);
      const list = await AiSettingsApp.#loadImageModels();
      // Say what came back, so a reload that finds the same list still visibly did something.
      const when = new Date().toLocaleTimeString();
      this._imageMsg = list.length
        ? `Found ${list.length} picture model${list.length === 1 ? "" : "s"} at ${when}: ${list.map(m => m.id).join(", ")}.`
        : `The provider listed no picture models for this key (${when}).`;
      ui.notifications.info(this._imageMsg);
      this.render();
    } catch (err) {
      if (out) { out.textContent = err instanceof AiError ? err.message : `Failed: ${err.message}`; out.classList.add("bad"); }
    }
  }
  static async #onModels() {
    await AiSettingsApp.#save(this.element);
    const out = this.element.querySelector("[data-models-result]");
    out.textContent = "Asking the provider…"; out.className = "mta-test-result";
    try {
      const list = await listModels();
      ui.notifications.info(`Loaded ${list.length} model(s).`);
      this.render();
    } catch (err) {
      out.textContent = err instanceof AiError ? err.message : `Failed: ${err.message}`; out.classList.add("bad");
    }
  }

  /** Check the Syrinscape token by downloading the library list. */
  /** Voice learning on (after saying what it downloads and keeps) or off. */
  static async #onVoiceLearn(event, el) {
    const on = !game.settings.get("mta20", "voiceLearn");
    if (on) {
      const ok = await DialogV2.confirm({ window: { title: "Learn who's speaking by voice?" }, content: `
        <p>For one computer shared by several players. Speech to chat learns each player character's voice from the lines whose speaker is known (the name said first, or a selected token), then recognises an unnamed "I…".</p>
        <ul><li>This browser downloads a speech model once (${MODEL_SIZE}, from Hugging Face, with the Transformers.js library from jsDelivr, its code checked against pinned checksums) and runs it on this computer.</li>
        <li>Voiceprints (numbers describing how each voice sounds, not recordings) are kept only in this browser. Nothing about voices is sent anywhere or saved in the world.</li>
        <li>Tell your players, and get their OK: a voiceprint is biometric personal data. "Forget all voices" clears them.</li></ul>` });
      if (!ok) return;
      const out = this.element.querySelector("[data-voice-learn-result]");
      el.disabled = true;
      try {
        await game.settings.set("mta20", "voiceLearn", true);
        if (out) out.textContent = "Loading the speech model…";
        await loadModel((pct, file) => { if (out) out.textContent = `Downloading the speech model: ${pct}%${file ? ` (${String(file).split("/").pop()})` : ""}`; });
        ui.notifications.info("Voice learning is on: name yourselves (or select your token) for the first few lines.");
      } catch (err) {
        await game.settings.set("mta20", "voiceLearn", false);
        ui.notifications.error(`The speech model couldn't load: ${err.message}`);
      }
    } else await game.settings.set("mta20", "voiceLearn", false);
    this.render();
  }
  static async #onForgetVoices() {
    if (!await DialogV2.confirm({ window: { title: "Forget all voices?" }, content: "<p>Every voiceprint kept in this browser is deleted. Voice learning starts again from nothing.</p>" })) return;
    await forgetVoices(); this.render();
  }
  /** Record a few seconds and show what the speech-to-text provider heard. */
  static async #onMicTest(event, el) {
    await AiSettingsApp.#save(this.element);
    const out = this.element.querySelector("[data-stt-result]");
    const say = t => { if (out) out.textContent = t; };
    let rec;
    try {
      rec = await startRecording({ maxSeconds: 5 });
      el.disabled = true; say("Listening for 5 seconds: say something…");
      await new Promise(r => setTimeout(r, 5000));
      const { blob, seconds } = await rec.stop();
      say("Transcribing…");
      const text = await transcribe(blob, { seconds });
      say(text ? `Heard: "${text}"` : "Heard nothing. Is the right microphone chosen in the browser?");
    } catch (err) {
      rec?.cancel();
      say(err.name === "NotAllowedError" ? "The browser was refused the microphone. Allow it for this site and try again." : `Didn't work: ${err.message}`);
    } finally { el.disabled = false; }
  }
  static async #onSyrinscapeTest() {
    const out = this.element.querySelector("[data-syr-result]");
    try {
      await AiSettingsApp.#save(this.element);
      if (out) out.textContent = "Asking Syrinscape…";
      const { testSyrinscape } = await import("../apps/syrinscape.mjs");
      const r = await testSyrinscape();
      if (out) out.textContent = `Connected: ${r.moods} moods and ${r.elements} elements in your library.`;
    } catch (err) { if (out) out.textContent = err.message; }
  }

  /** Ask the provider which voices this key can use. */
  static async #onVoices(event, target) {
    const out = this.element.querySelector("[data-voice-result]");
    try {
      await AiSettingsApp.#save(this.element);
      const p = target.dataset.provider || game.settings.get("mta20", "aiVoiceProvider");
      const list = await loadVoices(p);
      if (out) out.textContent = `${VOICE_PROVIDERS[p]?.label}: ${list.length} voices available.`;
      this.render();
    } catch (err) { if (out) out.textContent = err.message; }
  }
  /** Read a sample line with the current narrator settings (in this browser only). */
  static async #onVoicePreview() {
    const out = this.element.querySelector("[data-voice-result]");
    try {
      await AiSettingsApp.#save(this.element);
      if (out) out.textContent = "Speaking…";
      const { blob } = await speak("The rain had not stopped for three days, and the chantry's wards hummed like a struck bell. Somewhere below, something was listening.");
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
    out.textContent = "Testing…"; out.className = "mta-test-result";
    try {
      const r = await testConnection();
      out.textContent = `Connected. ${usageText(r)}`; out.classList.add("ok");
    } catch (err) {
      out.textContent = err instanceof AiError ? err.message : `Failed: ${err.message}`; out.classList.add("bad");
    }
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
    window: { title: "PDF library", icon: "fa-solid fa-book", resizable: true },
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
    ui.notifications.info("PDF library settings saved.");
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
      window: { title: "Open the PDF folder in File Explorer", icon: "fa-solid fa-folder-open" },
      classes: ["mta20", "mta-dialog"],
      content: `<p>${copied ? "The folder path is copied." : "Copy this folder path:"}</p>
        <p><input type="text" readonly value="${esc(path)}" style="width:100%;font-family:monospace"/></p>
        <ol><li>Press <b>Windows key + R</b>.</li><li>Press <b>Ctrl + V</b> to paste the path.</li><li>Press <b>Enter</b>. File Explorer opens the folder.</li></ol>
        <p class="mta-hint">Foundry's app only opens web links, so it can't open File Explorer itself. You can also right-click Foundry's taskbar icon and choose <b>Browse User Data</b>, then go to <code>${esc(rel)}</code>.</p>`,
      ok: { label: "Done", icon: "fa-solid fa-check" },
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
    if (!pdfs.length) { out.textContent = "Only PDF files can be added."; return; }
    if (pdfs.length < files.length) ui.notifications.info(`Found ${pdfs.length} PDF(s); skipped ${files.length - pdfs.length} other file(s).`);
    await PdfLibraryApp.#save(this.element);
    try {
      bar.hidden = false;
      const names = await uploadPdfs(pdfs, p => {
        bar.value = p.pct;
        out.textContent = `Uploading ${p.file} (${p.index + 1} of ${p.count}): ${p.pct}%`;
      });
      bar.hidden = true;
      out.textContent = `Added ${names.length} PDF(s). Building the index…`;
      const r = await buildLibraryIndex(msg => { out.textContent = msg; });
      ui.notifications.info(`Added ${names.length} PDF(s); the library now has ${r.chunks} passages from ${r.files} book(s).`);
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
      out.textContent = `Indexed ${r.files} PDF(s) into ${r.chunks} passages.`;
      this.render();
    } catch (err) { out.textContent = err.message; }
  }
}

/** Shown once to the Storyteller the first time a world runs the system; reopen from Game Settings. */
export class WelcomeApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: "mta20-welcome", classes: ["mta20", "mta-welcome"],
    window: { title: "Welcome to Mage: The Ascension (M20)", icon: "fa-solid fa-moon", resizable: true },
    position: { width: 720, height: 760 },
    actions: {
      ai: () => new AiSettingsApp().render(true),
      journal: WelcomeApp.#onJournal,
      close: WelcomeApp.#onDone
    }
  };
  static PARTS = { body: { template: "systems/mta20/templates/apps/welcome.hbs", scrollable: [".mta-welcome-body"] } };

  async _prepareContext() {
    return { isGM: game.user.isGM, libraryPath: game.settings.get("mta20", "aiLibraryPath") || DEFAULT_LIBRARY, dataPath: "Data" };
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
    const html = await foundry.applications.handlebars.renderTemplate("systems/mta20/templates/apps/welcome-content.hbs",
      { libraryPath: game.settings.get("mta20", "aiLibraryPath") || DEFAULT_LIBRARY });
    let j = game.journal.getName("Mage System Guide: Tools, AI and PDFs");
    if (j) await j.pages.contents[0]?.update({ "text.content": html });
    else j = await JournalEntry.implementation.create({ name: "Mage System Guide: Tools, AI and PDFs", pages: [{ name: "Guide", type: "text", text: { content: html } }] });
    j.sheet.render(true);
  }
}

export async function maybeShowWelcome() {
  await migrateLibraryPath();
  ensureLibraryFolder();
  if (game.user.isGM && !game.settings.get("mta20", "welcomeShown")) new WelcomeApp().render(true);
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
    if (pdfs.length) ui.notifications.warn(`The PDF library moved to ${DEFAULT_LIBRARY} so system updates keep it. Move your ${pdfs.length} PDF(s) from ${current} into it, then rebuild the index.`, { permanent: true });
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
