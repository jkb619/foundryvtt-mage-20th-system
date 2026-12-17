/** Live progress for long AI requests: current step, elapsed seconds and a Cancel signal. */
export class AiProgress {
  constructor(app) { this.app = app; this.ctrl = null; this.timer = null; this.started = 0; this.step = ""; }
  get signal() { return this.ctrl?.signal ?? null; }
  start(step) {
    this.ctrl = new AbortController();
    this.started = Date.now();
    this.step = step;
    clearInterval(this.timer);
    this.timer = setInterval(() => this.paint(), 1000);
  }
  set(step) { this.step = step; this.paint(); }
  cancel() { this.ctrl?.abort(); }
  stop() { clearInterval(this.timer); this.timer = null; }
  get elapsed() { return Math.round((Date.now() - this.started) / 1000); }
  paint() {
    const el = this.app.element;
    if (!el) return;
    const s = el.querySelector("[data-ai-step]"); if (s) s.textContent = this.step;
    const t = el.querySelector("[data-ai-elapsed]");
    if (t) { const e = this.elapsed; t.textContent = e >= 60 ? `${Math.floor(e / 60)}m ${String(e % 60).padStart(2, "0")}s` : `${e}s`; }
  }
}
