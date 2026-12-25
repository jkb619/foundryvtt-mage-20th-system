/**
 * Sphere effects: when magick lands, every player sees it on the canvas, in the lead Sphere's colour and manner
 * (up to two more Spheres join in, smaller):
 *   Forces: lightning from the caster   Life: green tendrils      Time: rippling rings and a sweeping hand
 *   Entropy: decay drifting away        Correspondence: a portal at both ends, joined
 *   Matter: shards converging           Mind: thought waves travelling to the target
 *   Prime: a golden burst of rays        Spirit: wisps circling the target
 * Coincidental magick is a faint touch; vulgar magick is larger and glitchy (colour-split ghosts), and witnessed
 * vulgar magick more so. A botch turns the effect back on the caster, in red, collapsing inward. A failed casting
 * fizzles: a few faint motes rise from the caster and fade. A caster with no token on the scene shows at the target.
 * No strobing (smooth fades, at most two changes a second), still frames for anyone whose system asks for reduced
 * motion, and a per-player off switch ("Sphere effects" in System Settings).
 * Fed by the "mta20Cast" hook (dice/cast.mjs); shared over the system socket. game.mta20.sphereFx(...) plays one.
 */
const SOCKET = "system.mta20";
export const COLORS = {
  forces: [0xffe066, 0x9fd8ff], life: [0x5fe08a, 0xc8ffb0], time: [0x9ec9ff, 0xe6f2ff], entropy: [0x9a8aae, 0x3c2f4f],
  correspondence: [0xc49bff, 0x7fe0ff], matter: [0xffb35a, 0xffe0b0], mind: [0xe07bff, 0xffc8ff], prime: [0xffe9a8, 0xffffff], spirit: [0x6ff0e0, 0xd0fff8]
};
const RED = [0xff4a4a, 0xffb0a0];
const S = k => { try { return game.settings.get("mta20", k); } catch { return true; } };

export function registerSphereFx() {
  game.settings.register("mta20", "sphereEffects", {
    name: "MTA20.Settings.sphereEffects.Name", hint: "MTA20.Settings.sphereEffects.Hint",
    scope: "client", config: true, type: Boolean, default: true
  });
  Hooks.on("mta20Cast", onCast);
  Hooks.once("ready", () => game.socket.on(SOCKET, msg => {
    if (msg?.action === "sphere-fx") play(msg);
    if (msg?.action === "sphere-sound") import("./sphere-sound.mjs").then(m => m.playSphereSound(msg));
  }));
}

function onCast({ actor, style, outcome, spheres = {}, lead, targets = [], successes = 0, sorcery = null, item = "" }) {
  // Hedge magic and psychic powers have their own look and sound (apps/sorcery-fx.mjs).
  if (sorcery) return;
  // The sound first: everyone hears it, even with the visual effects off or the caster off the map.
  {
    const keys = Object.entries(spheres).sort((a, b) => b[1] - a[1]).map(([k]) => k);
    if (lead && keys.includes(lead)) keys.splice(keys.indexOf(lead), 1), keys.unshift(lead);
    const sound = { action: "sphere-sound", spheres: keys.length ? keys.slice(0, 3) : ["prime"], level: spheres[keys[0]] ?? 1, style, botch: outcome === "botch", fizzle: outcome !== "success" && outcome !== "botch" };
    // A rote or Wonder with a sound of its own plays that instead (a botch or a fizzle still sounds like one).
    const own = item && !sound.botch && !sound.fizzle ? fromUuidSync(item) : null;
    import("./combat-sound.mjs").then(CS => {
      if (own && CS.itemSound(own)) return;
      game.socket.emit(SOCKET, sound);
      import("./sphere-sound.mjs").then(m => m.playSphereSound(sound));
    });
  }
  if (!canvas?.ready) return;
  // Where the magick starts: the caster's token on this scene; failing that, one the caster's player controls,
  // or the first target (a caster off the map still shows their magick landing).
  const onScene = d => d && d.parent?.id === canvas.scene?.id;
  const targetDocs = targets.map(u => fromUuidSync(u)).filter(onScene);
  const caster = actor?.getActiveTokens?.(false, true).find(onScene)
    ?? canvas.tokens.controlled.find(t => t.actor === actor)?.document ?? targetDocs[0];
  if (!caster) return console.debug("mta20 | Sphere effect skipped: no token for the caster or a target on this scene");
  const keys = Object.entries(spheres).sort((a, b) => b[1] - a[1]).map(([k]) => k);
  if (lead && keys.includes(lead)) keys.splice(keys.indexOf(lead), 1), keys.unshift(lead);
  if (!keys.length) keys.push("prime");
  const msg = { action: "sphere-fx", sceneId: caster.parent.id, caster: caster.id, targets: targetDocs.map(d => d.id).filter(id => id !== caster.id),
    spheres: keys.slice(0, 3), level: spheres[keys[0]] ?? 1, style, botch: outcome === "botch", fizzle: outcome !== "success" && outcome !== "botch", successes };
  game.socket.emit(SOCKET, msg);
  play(msg);
}

/** Play an effect: { sceneId, caster (token id), targets (token ids), spheres, level, style, botch }. */
export function play({ sceneId, caster, targets = [], spheres = [], level = 1, style = "coincidental", botch = false, fizzle = false } = {}) {
  if (!S("sphereEffects") || !canvas?.ready || (sceneId && sceneId !== canvas.scene?.id) || !spheres.length) return;
  const cTok = canvas.tokens.get(caster);
  if (!cTok) return;
  const tToks = targets.map(id => canvas.tokens.get(id)).filter(t => t?.visible);
  // A caster this player can't see (hidden, or in the dark): show only where it lands, if they can see that.
  if (!cTok.visible && !tToks.length) return;
  if (fizzle) return playFizzle(cTok.visible ? cTok : tToks[0], spheres[0]);
  const C = { x: cTok.center.x, y: cTok.center.y };
  const Ts = botch || !tToks.length ? [C] : tToks.map(t => ({ x: t.center.x, y: t.center.y }));
  const g = canvas.grid.size;
  const vulgar = style !== "coincidental";
  const power = Math.max(0.6, Math.min(1.6, 0.7 + 0.12 * level)) * (vulgar ? (style === "witnessed" ? 1.5 : 1.3) : 0.9);
  const still = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  const dur = (vulgar ? 2200 : 1900) * (still ? 0.8 : 1);
  const root = new PIXI.Container();
  root.eventMode = "none";
  (canvas.interface ?? canvas.stage).addChild(root);
  const layers = spheres.map((k, i) => {
    const gfx = new PIXI.Graphics();
    gfx.blendMode = PIXI.BLEND_MODES.ADD;
    root.addChild(gfx);
    return { k, gfx, weight: i === 0 ? 1 : 0.55, seed: Math.random() * 1000 };
  });
  // Vulgar magick: colour-split ghosts of the lead layer, offset a little, for a glitchy look.
  const ghosts = vulgar && !botch ? [0xff2050, 0x20c8ff].map(tint => { const gh = new PIXI.Graphics(); gh.blendMode = PIXI.BLEND_MODES.ADD; gh.tint = tint; gh.alpha = 0.35; root.addChild(gh); return gh; }) : [];
  const bg = new PIXI.Graphics(); bg.blendMode = PIXI.BLEND_MODES.NORMAL; root.addChild(bg);
  const t0 = performance.now();
  const tick = () => {
    const raw = (performance.now() - t0) / dur;
    if (raw >= 1) { canvas.app.ticker.remove(tick); root.destroy({ children: true }); return; }
    const t = still ? 0.45 : raw;
    const fade = raw < 0.15 ? raw / 0.15 : raw > 0.7 ? (1 - raw) / 0.3 : 1;
    for (const L of layers) {
      L.gfx.clear();
      const col = botch ? RED : COLORS[L.k] ?? COLORS.prime;
      const ctx = { g: L.gfx, C, Ts, t, a: fade * L.weight * (vulgar ? 1 : 0.85), s: g * power * (L.weight < 1 ? 0.7 : 1), col, seed: L.seed, botch, vulgar };
      (DRAW[L.k] ?? DRAW.prime)(ctx);
    }
    if (botch) {
      // Reality snaps back: a red ring collapsing onto the caster, and a dull red core.
      bg.clear();
      bg.lineStyle(g * 0.08, 0xff3b3b, fade * 0.9); bg.drawCircle(C.x, C.y, g * (0.4 + 1.6 * (1 - ease(t))));
      bg.lineStyle(g * 0.03, 0xffb0a0, fade * 0.7); bg.drawCircle(C.x, C.y, g * (0.3 + 1.1 * (1 - ease(t))));
      bg.lineStyle(0); bg.beginFill(0xff2a2a, fade * 0.25); bg.drawCircle(C.x, C.y, g * 0.45); bg.endFill();
    }
    if (ghosts.length) {
      // The ghosts copy the lead layer's shape (redrawn with a small offset) and shift twice over the effect.
      const jump = Math.floor(raw * 3);
      ghosts.forEach((gh, i) => {
        gh.clear();
        const off = (i ? -1 : 1) * g * 0.06 * (1 + (jump % 2));
        const lead = layers[0];
        (DRAW[lead.k] ?? DRAW.prime)({ g: gh, C: { x: C.x + off, y: C.y }, Ts: Ts.map(p => ({ x: p.x + off, y: p.y - off / 2 })), t, a: fade * 0.5, s: g * power, col: [0xffffff, 0xffffff], seed: lead.seed, botch, vulgar });
      });
    }
  };
  canvas.app.ticker.add(tick);
}

/** Magick that didn't take: a few motes in the lead Sphere's colour rise from the caster and fade (smooth, no flashing). */
function playFizzle(tok, k) {
  const col = COLORS[k] ?? COLORS.prime, g = canvas.grid.size, C = tok.center, r = rnd(Math.random() * 1000);
  const motes = Array.from({ length: 10 }, () => ({ ang: r() * Math.PI * 2, d: 0.2 + r() * 0.35, rise: 0.4 + r() * 0.6, sz: 0.03 + r() * 0.03 }));
  const still = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  const gfx = new PIXI.Graphics(); gfx.eventMode = "none"; gfx.blendMode = PIXI.BLEND_MODES.ADD;
  (canvas.interface ?? canvas.stage).addChild(gfx);
  const dur = 1200, t0 = performance.now();
  const tick = () => {
    const raw = (performance.now() - t0) / dur;
    if (raw >= 1) { canvas.app.ticker.remove(tick); gfx.destroy(); return; }
    const t = still ? 0.4 : raw, a = (raw < 0.2 ? raw / 0.2 : (1 - raw) / 0.8) * 0.6;
    gfx.clear();
    gfx.lineStyle(g * 0.03, col[0], a * 0.6); gfx.drawCircle(C.x, C.y, g * (0.45 - 0.15 * t));
    gfx.lineStyle(0);
    for (const m of motes) { gfx.beginFill(col[1], a); gfx.drawCircle(C.x + Math.cos(m.ang) * g * m.d, C.y + Math.sin(m.ang) * g * m.d - t * g * m.rise, g * m.sz); gfx.endFill(); }
  };
  canvas.app.ticker.add(tick);
}

/* -------------------------------------------- */
/*  The nine effects                            */
/* -------------------------------------------- */

const rnd = seed => { let x = Math.sin(seed) * 10000; return () => { x = Math.sin(x + 1) * 10000; return x - Math.floor(x); }; };
const ease = t => 1 - (1 - t) ** 3;

const DRAW = {
  /** Lightning from the caster to each target (reshaped twice, never flickering), and a glow where it strikes. */
  forces({ g, C, Ts, t, a, s, col, seed, botch }) {
    const r = rnd(seed + Math.floor(t * 2));
    for (const T of Ts) {
      const from = botch ? { x: C.x, y: C.y - s * 2.5 } : C;
      const n = 9, pts = [];
      for (let i = 0; i <= n; i++) {
        const f = i / n, jx = (i && i < n) ? (r() - 0.5) * s * 0.9 : 0, jy = (i && i < n) ? (r() - 0.5) * s * 0.9 : 0;
        pts.push({ x: from.x + (T.x - from.x) * f + jx, y: from.y + (T.y - from.y) * f + jy });
      }
      const reach = Math.min(1, t * 3);
      const k = Math.max(1, Math.round(n * reach));
      for (const [w, c, al] of [[s * 0.22, col[0], 0.35], [s * 0.07, col[1], 0.95]]) {
        g.lineStyle(w, c, a * al); g.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i <= k; i++) g.lineTo(pts[i].x, pts[i].y);
      }
      if (reach >= 1) { g.lineStyle(0); g.beginFill(col[0], a * 0.16); g.drawCircle(T.x, T.y, s * (0.35 + 0.3 * ease(t))); g.endFill(); g.lineStyle(s * 0.04, col[1], a * 0.6); g.drawCircle(T.x, T.y, s * (0.35 + 0.3 * ease(t))); }
    }
  },
  /** Green tendrils curling out from the target, with buds along them. */
  life({ g, Ts, t, a, s, col, seed, botch }) {
    for (const T of Ts) {
      const n = 7, grow = botch ? Math.max(0.25, 1 - t * 0.8) : ease(t);
      for (let i = 0; i < n; i++) {
        const base = seed + (i / n) * Math.PI * 2;
        g.lineStyle(s * 0.06, col[0], a * 0.9); g.moveTo(T.x, T.y);
        const steps = 16;
        for (let j = 1; j <= steps * grow; j++) {
          const f = j / steps, ang = base + f * 2.2, rad = f * s * 1.4;
          g.lineTo(T.x + Math.cos(ang) * rad, T.y + Math.sin(ang) * rad);
          if (j % 5 === 0) { g.beginFill(col[1], a * 0.8); g.drawCircle(T.x + Math.cos(ang) * rad, T.y + Math.sin(ang) * rad, s * 0.05); g.endFill(); g.moveTo(T.x + Math.cos(ang) * rad, T.y + Math.sin(ang) * rad); }
        }
      }
    }
  },
  /** Rings rippling out (or in, on a botch) and a clock hand sweeping round. */
  time({ g, Ts, t, a, s, col, botch }) {
    for (const T of Ts) {
      for (let i = 0; i < 3; i++) {
        let p = (t * 1.2 + i / 3) % 1; if (botch) p = 1 - p;
        g.lineStyle(s * 0.05, col[0], a * (1 - p)); g.drawCircle(T.x, T.y, s * (0.3 + p * 1.3));
      }
      const ang = -Math.PI / 2 + t * Math.PI * 2 * (botch ? -1 : 1);
      g.lineStyle(s * 0.05, col[1], a); g.moveTo(T.x, T.y); g.lineTo(T.x + Math.cos(ang) * s * 0.8, T.y + Math.sin(ang) * s * 0.8);
      g.beginFill(col[1], a); g.drawCircle(T.x, T.y, s * 0.06); g.endFill();
    }
  },
  /** Motes of decay drifting outward and down, with hairline cracks. */
  entropy({ g, Ts, t, a, s, col, seed }) {
    for (const T of Ts) {
      const r = rnd(seed);
      for (let i = 0; i < 26; i++) {
        const ang = r() * Math.PI * 2, sp = 0.4 + r(), d = ease(t) * s * 1.3 * sp;
        g.beginFill(i % 3 ? col[0] : col[1], a * (1 - t) * 0.9);
        g.drawCircle(T.x + Math.cos(ang) * d, T.y + Math.sin(ang) * d + t * s * 0.5 * sp, s * (0.04 + 0.04 * r()));
        g.endFill();
      }
      g.lineStyle(s * 0.025, col[0], a * 0.8);
      for (let i = 0; i < 5; i++) {
        let x = T.x, y = T.y, ang = seed + i * 1.25;
        g.moveTo(x, y);
        for (let j = 0; j < 4 * Math.min(1, t * 2); j++) { ang += (r() - 0.5) * 1.2; x += Math.cos(ang) * s * 0.25; y += Math.sin(ang) * s * 0.25; g.lineTo(x, y); }
      }
    }
  },
  /** A portal ring at the caster and one at the target, joined by a dashed thread. */
  correspondence({ g, C, Ts, t, a, s, col }) {
    const open = Math.sin(Math.min(1, t * 1.4) * Math.PI);
    for (const T of Ts) {
      for (const [P, c] of [[C, col[0]], [T, col[1]]]) {
        g.lineStyle(s * 0.08, c, a); g.drawEllipse(P.x, P.y, s * 0.7 * open, s * 0.3 * open);
        g.lineStyle(s * 0.03, c, a * 0.6); g.drawEllipse(P.x, P.y, s * 0.5 * open, s * 0.2 * open);
      }
      if (T !== C) {
        const dx = T.x - C.x, dy = T.y - C.y, len = Math.hypot(dx, dy), seg = s * 0.25;
        g.lineStyle(s * 0.03, col[0], a * 0.7);
        for (let d = (t * s) % (seg * 2); d < len; d += seg * 2) {
          const e = Math.min(len, d + seg);
          g.moveTo(C.x + dx * d / len, C.y + dy * d / len); g.lineTo(C.x + dx * e / len, C.y + dy * e / len);
        }
      }
    }
  },
  /** Faceted shards flying in to the target and settling into a ring. */
  matter({ g, Ts, t, a, s, col, seed, botch }) {
    const hex = (x, y, r, rot) => { const pts = []; for (let i = 0; i < 6; i++) { const ang = rot + i * Math.PI / 3; pts.push(x + Math.cos(ang) * r, y + Math.sin(ang) * r); } g.drawPolygon(pts); };
    for (const T of Ts) {
      const r = rnd(seed), k = botch ? Math.max(0.2, 1 - t) : ease(t);
      for (let i = 0; i < 9; i++) {
        const ang = (i / 9) * Math.PI * 2 + seed, far = s * (2.2 + r()), near = s * 0.65;
        const d = far + (near - far) * k;
        g.lineStyle(s * 0.03, col[1], a); g.beginFill(col[0], a * 0.5);
        hex(T.x + Math.cos(ang) * d, T.y + Math.sin(ang) * d, s * 0.14, t * 3 + i); g.endFill();
      }
    }
  },
  /** Thought waves travelling from the caster to the target, and an opening eye there. */
  mind({ g, C, Ts, t, a, s, col }) {
    for (const T of Ts) {
      for (let i = 0; i < 4; i++) {
        const p = (t * 1.3 + i / 4) % 1;
        const x = C.x + (T.x - C.x) * p, y = C.y + (T.y - C.y) * p;
        g.lineStyle(s * 0.04, col[0], a * Math.sin(p * Math.PI)); g.drawCircle(x, y, s * (0.15 + 0.25 * Math.sin(p * Math.PI)));
      }
      const o = Math.sin(Math.min(1, t * 1.5) * Math.PI / 2);
      g.lineStyle(s * 0.05, col[1], a); g.drawEllipse(T.x, T.y - s * 0.9, s * 0.35, s * 0.15 * o);
      g.beginFill(col[0], a); g.drawCircle(T.x, T.y - s * 0.9, s * 0.07 * o); g.endFill();
    }
  },
  /** A golden burst of rays, and motes rising. */
  prime({ g, Ts, t, a, s, col, seed }) {
    for (const T of Ts) {
      const r = rnd(seed), k = ease(t);
      for (let i = 0; i < 18; i++) {
        const ang = (i / 18) * Math.PI * 2 + seed, len = s * (0.6 + 0.9 * k) * (0.7 + 0.3 * r());
        g.lineStyle(s * 0.04, col[i % 2], a * (1 - t * 0.6));
        g.moveTo(T.x + Math.cos(ang) * s * 0.3, T.y + Math.sin(ang) * s * 0.3); g.lineTo(T.x + Math.cos(ang) * len, T.y + Math.sin(ang) * len);
      }
      for (let i = 0; i < 14; i++) {
        g.beginFill(col[1], a * (1 - t)); g.drawCircle(T.x + (r() - 0.5) * s * 1.4, T.y + s * 0.4 - t * s * (1 + r()), s * 0.04); g.endFill();
      }
      g.beginFill(col[0], a * 0.3 * (1 - t)); g.drawCircle(T.x, T.y, s * 0.5 * (1 + k)); g.endFill();
    }
  },
  /** Wisps circling the target, trailing light. */
  spirit({ g, Ts, t, a, s, col, seed }) {
    for (const T of Ts) {
      for (let i = 0; i < 4; i++) {
        const base = seed + i * Math.PI / 2;
        for (let j = 0; j < 10; j++) {
          const tt = t - j * 0.02, ang = base + tt * Math.PI * 3, rad = s * (0.6 + 0.25 * Math.sin(tt * 6 + i));
          g.beginFill(j ? col[0] : col[1], a * (1 - j / 10) * 0.9);
          g.drawCircle(T.x + Math.cos(ang) * rad, T.y + Math.sin(ang) * rad * 0.7 - tt * s * 0.3, s * (0.09 - j * 0.007));
          g.endFill();
        }
      }
    }
  }
};
