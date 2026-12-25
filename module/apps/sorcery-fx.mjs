/**
 * Sorcery effects: hedge magic and psychic powers have their own look and sound, distinct from mages' Sphere effects.
 *  - Hedge magic (a Path spell): a sigil ring is laid down around the sorcerer, builds, then the working leaves it for
 *    the target. A ritual builds slower, with a second, counter-turning ring.
 *  - Psychic powers: no drawing at all; ripples spread from the psychic's head to the target.
 *  - Colours come from the Spheres the Path or power looks like (config: MTA.sorcerer.looks); a botch is red and
 *    turns back on the caster; a failure is a faint ring that never closes.
 * Same switches as the Sphere effects ("Sphere effects" for the look, "Sphere sounds" for the sound), still frames for
 * reduced motion. Fed by the "mta20Sorcery" hook (dice/sorcery.mjs), shared over the system socket.
 */
import { COLORS } from "./sphere-fx.mjs";

const SOCKET = "system.mta20";
const RED = [0xff4a4a, 0xffb0a0];
const S = k => { try { return game.settings.get("mta20", k); } catch { return true; } };

export function registerSorceryFx() {
  Hooks.on("mta20Sorcery", onSorcery);
  Hooks.once("ready", () => game.socket.on(SOCKET, msg => { if (msg?.action === "sorcery-fx") play(msg); }));
}

async function onSorcery({ actor, kind, name, level = 1, outcome, looks = [], targets = [], item = "" }) {
  const msg = { action: "sorcery-fx", kind, name, level, looks, botch: outcome === "botch", fizzle: outcome !== "success" && outcome !== "botch",
    sceneId: canvas?.scene?.id ?? null, caster: null, targets: [] };
  // A Path, ritual or power with a sound of its own plays that instead of the built-in one (not on a botch or a fizzle).
  const own = item && !msg.botch && !msg.fizzle ? fromUuidSync(item) : null;
  if (own) { const CS = await import("./combat-sound.mjs"); if (CS.itemSound(own)) msg.silent = true; }
  if (canvas?.ready) {
    const onScene = d => d && d.parent?.id === canvas.scene?.id;
    const targetDocs = targets.map(u => fromUuidSync(u)).filter(onScene);
    const caster = actor?.getActiveTokens?.(false, true).find(onScene) ?? canvas.tokens.controlled.find(t => t.actor === actor)?.document ?? targetDocs[0];
    msg.caster = caster?.id ?? null; msg.targets = targetDocs.map(d => d.id).filter(id => id !== msg.caster);
  }
  game.socket.emit(SOCKET, msg);
  play(msg);
}

/** Play it here: the sound always (if this player wants sounds), the look if the caster is on the scene being viewed. */
export function play(msg) {
  if (!msg.silent) import("./sphere-sound.mjs").then(m => m.playSorcerySound(msg));
  globalThis.__mtaLastSorceryFx = { kind: msg.kind, name: msg.name, drawn: false };   // for the smoke test
  if (!S("sphereEffects") || !canvas?.ready || (msg.sceneId && msg.sceneId !== canvas.scene?.id)) return;
  const cTok = canvas.tokens.get(msg.caster);
  if (!cTok) return;
  const tToks = (msg.targets ?? []).map(id => canvas.tokens.get(id)).filter(t => t?.visible);
  if (!cTok.visible && !tToks.length) return;
  const col = msg.botch ? RED : COLORS[msg.looks?.[0]] ?? COLORS.prime;
  const col2 = msg.botch ? RED : COLORS[msg.looks?.[1]] ?? col;
  const C = { x: cTok.center.x, y: cTok.center.y };
  const Ts = msg.botch || !tToks.length ? [C] : tToks.map(t => ({ x: t.center.x, y: t.center.y }));
  globalThis.__mtaLastSorceryFx.drawn = true;
  if (msg.kind === "psychic") return ripples({ C, Ts, col, col2, botch: msg.botch, fizzle: msg.fizzle, level: msg.level });
  return sigils({ C, Ts, col, col2, botch: msg.botch, fizzle: msg.fizzle, level: msg.level, ritual: msg.kind === "ritual" });
}

const ease = t => 1 - (1 - t) ** 3;

/** Run a drawing function over a duration on its own graphics layer. */
function animate(dur, draw) {
  const still = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  const gfx = new PIXI.Graphics(); gfx.eventMode = "none"; gfx.blendMode = PIXI.BLEND_MODES.ADD;
  (canvas.interface ?? canvas.stage).addChild(gfx);
  const t0 = performance.now();
  const tick = () => {
    const raw = (performance.now() - t0) / dur;
    if (raw >= 1) { canvas.app.ticker.remove(tick); gfx.destroy(); return; }
    const fade = raw < 0.12 ? raw / 0.12 : raw > 0.75 ? (1 - raw) / 0.25 : 1;
    gfx.clear(); draw(gfx, still ? 0.5 : raw, fade);
  };
  canvas.app.ticker.add(tick);
}

/** Hedge magic: a ring of sigils is drawn around the sorcerer, then the working travels to the target. */
function sigils({ C, Ts, col, col2, botch, fizzle, level, ritual }) {
  const g = canvas.grid.size, R = g * (0.7 + 0.08 * level) * (ritual ? 1.25 : 1);
  const marks = ritual ? 12 : 8;
  animate(ritual ? 3000 : 2200, (G, t, fade) => {
    // The ring draws itself (a failure never closes it), then holds.
    const draw = Math.min(1, t / 0.45) * (fizzle ? 0.6 : 1);
    const spin = (botch ? -1 : 1) * t * 0.6;
    G.lineStyle(g * 0.035, col[0], fade * 0.8);
    G.arc(C.x, C.y, R, spin, spin + Math.PI * 2 * draw);
    // Sigils: small marks around the ring, each a stroke and a dot.
    for (let i = 0; i < marks; i++) {
      if (i / marks > draw) break;
      const a = spin + (i / marks) * Math.PI * 2, x = C.x + Math.cos(a) * R, y = C.y + Math.sin(a) * R;
      G.lineStyle(g * 0.02, col[1], fade * 0.85);
      G.moveTo(x - Math.cos(a + 1.2) * g * 0.08, y - Math.sin(a + 1.2) * g * 0.08); G.lineTo(x + Math.cos(a + 1.2) * g * 0.08, y + Math.sin(a + 1.2) * g * 0.08);
      G.lineStyle(0); G.beginFill(col[1], fade * 0.7); G.drawCircle(x + Math.cos(a) * g * 0.1, y + Math.sin(a) * g * 0.1, g * 0.025); G.endFill();
    }
    // A ritual: a second ring turning the other way.
    if (ritual) { G.lineStyle(g * 0.02, col2[0], fade * 0.6); G.arc(C.x, C.y, R * 0.72, -spin * 1.5, -spin * 1.5 + Math.PI * 2 * draw); }
    if (fizzle) return;
    // The working: from the ring to each target (or, on a botch, collapsing onto the caster).
    const go = Math.max(0, (t - 0.5) / 0.5);
    if (go <= 0) return;
    if (botch) { G.lineStyle(g * 0.06, RED[0], fade * 0.8); G.drawCircle(C.x, C.y, R * (1 - ease(go)) + g * 0.2); return; }
    for (const T of Ts) {
      const same = Math.hypot(T.x - C.x, T.y - C.y) < 1;
      if (same) { G.lineStyle(0); G.beginFill(col[1], fade * 0.35 * (1 - go)); G.drawCircle(C.x, C.y, R * (0.6 + 0.6 * ease(go))); G.endFill(); continue; }
      const p = ease(go), x = C.x + (T.x - C.x) * p, y = C.y + (T.y - C.y) * p;
      G.lineStyle(g * 0.03, col[0], fade * 0.5); G.moveTo(C.x, C.y); G.lineTo(x, y);
      G.lineStyle(0); G.beginFill(col[1], fade * 0.8); G.drawCircle(x, y, g * 0.12); G.endFill();
      if (p > 0.95) { G.lineStyle(g * 0.03, col2[0], fade * 0.7); G.drawCircle(T.x, T.y, g * 0.45 * (1 + (go - 0.95) * 4)); }
    }
  });
}

/** Psychic powers: ripples spread from the psychic's head; at the target they close in. */
function ripples({ C, Ts, col, col2, botch, fizzle, level }) {
  const g = canvas.grid.size, head = { x: C.x, y: C.y - g * 0.3 };
  animate(fizzle ? 1200 : 1900, (G, t, fade) => {
    const n = fizzle ? 2 : 3 + Math.min(2, Math.floor(level / 2));
    for (let i = 0; i < n; i++) {
      const p = ((t * 1.6) + i / n) % 1;
      G.lineStyle(g * 0.025, (botch ? RED : col)[i % 2], fade * (1 - p) * 0.8);
      G.drawCircle(head.x, head.y, g * (botch ? 1.1 - p * 0.9 : 0.15 + p * (fizzle ? 0.4 : 0.9)));
    }
    if (fizzle || botch) return;
    for (const T of Ts) {
      if (Math.hypot(T.x - C.x, T.y - C.y) < 1) continue;
      // Waves travel along the line between minds and gather at the target.
      for (let k = 0; k < 4; k++) {
        const p = ((t * 1.3) + k / 4) % 1, x = head.x + (T.x - head.x) * p, y = head.y + (T.y - head.y) * p;
        G.lineStyle(g * 0.02, col2[0], fade * 0.6 * Math.sin(Math.PI * p)); G.drawCircle(x, y, g * 0.18);
      }
      G.lineStyle(g * 0.03, col[1], fade * 0.7 * ease(t)); G.drawCircle(T.x, T.y, g * (0.6 - 0.25 * ease(t)));
    }
  });
}
