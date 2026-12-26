// Per-frame vector animation compiled to libass events: easing, entrances, loops, keyframes,
// camera moves and scene transitions. Positions are sub-pixel, so motion stays smooth.
import { assColor, assAlpha } from './svg.mjs';

export const EASE = {
  linear: (t) => t,
  outCubic: (t) => 1 - (1 - t) ** 3,
  inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  outBack: (t) => { const c1 = 1.5, c3 = c1 + 1; return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2; },
  inCubic: (t) => t * t * t,
};
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const prog = (t, at, dur) => clamp01(dur > 0 ? (t - at) / dur : t >= at ? 1 : 0);

// Element state at scene-local time t. Returns null when not visible.
export function evalElement(el, t) {
  const st = { x: el.x, y: el.y, w: el.w, rot: el.rot || 0, alpha: el.alpha ?? 1, clipFrac: 1 };
  for (const k of el.keys || []) {
    const p = (EASE[k.ease] || EASE.inOutCubic)(prog(t, k.at, k.dur ?? 0.5));
    for (const prop of ['x', 'y', 'w', 'rot', 'alpha']) if (k[prop] !== undefined) st[prop] = st[prop] + (k[prop] - st[prop]) * p;
  }
  const en = el.enter;
  if (en) {
    if (t < en.at) return null;
    const p = prog(t, en.at, en.dur ?? 0.45);
    if (en.type === 'pop') { st.w *= Math.max(0.001, EASE.outBack(p)); st.alpha *= clamp01(p * 3); }
    else if (en.type === 'fade') st.alpha *= EASE.outCubic(p);
    else if (en.type === 'slide-up') { st.y += (1 - EASE.outCubic(p)) * 90; st.alpha *= EASE.outCubic(p); }
    else if (en.type === 'slide-left') { st.x += (1 - EASE.outCubic(p)) * 140; st.alpha *= EASE.outCubic(p); }
    else if (en.type === 'drop') { st.y -= (1 - EASE.outBack(p)) * 260; st.alpha *= clamp01(p * 4); }
    else if (en.type === 'draw') st.clipFrac = EASE.inOutCubic(p);
  }
  const ex = el.exit;
  if (ex && t >= ex.at) {
    const p = prog(t, ex.at, ex.dur ?? 0.3);
    if (p >= 1) return null;
    st.alpha *= 1 - p;
    if (ex.type === 'shrink') st.w *= 1 - 0.6 * p;
  }
  const lp = el.loop;
  if (lp) {
    const lt = Math.max(0, t - (en?.at || 0));
    if (lp.type === 'spin') st.rot += (lp.speed ?? 90) * lt;
    if (lp.type === 'bob') st.y += (lp.amp ?? 8) * Math.sin(2 * Math.PI * lt / (lp.period ?? 2));
    if (lp.type === 'sway') st.rot += (lp.amp ?? 4) * Math.sin(2 * Math.PI * lt / (lp.period ?? 2.4));
    if (lp.type === 'shake') st.x += (lp.amp ?? 14) * Math.sin(2 * Math.PI * lt * (lp.freq ?? 9)) * Math.max(0, 1 - lt / (lp.decay ?? 0.9)); // startled jolt that settles
    if (lp.type === 'hop') st.y -= (lp.amp ?? 18) * Math.abs(Math.sin(Math.PI * lt / (lp.period ?? 0.5))) * Math.max(0, 1 - lt / (lp.decay ?? 1.5)); // happy bounce that settles
    if (lp.type === 'pulse') st.w *= 1 + (lp.amp ?? 0.04) * Math.sin(2 * Math.PI * lt / (lp.period ?? 1.2));
    // Background motion (studio): sideways drift, gentle float, star twinkle (alpha in coarse steps to keep subtitles small).
    if (lp.type === 'drift') st.x += (lp.amp ?? 40) * Math.sin(2 * Math.PI * lt / (lp.period ?? 8) + (lp.phase ?? 0));
    if (lp.type === 'float') { st.x += (lp.amp ?? 20) * Math.sin(2 * Math.PI * lt / (lp.period ?? 10) + (lp.phase ?? 0)); st.y += (lp.amp ?? 20) * 0.5 * Math.sin(2 * Math.PI * lt / ((lp.period ?? 10) * 0.7) + (lp.phase ?? 0)); }
    if (lp.type === 'twinkle') st.alpha *= Math.round((1 - (lp.depth ?? 0.6) * (0.5 + 0.5 * Math.sin(2 * Math.PI * lt / (lp.period ?? 3) + (lp.phase ?? 0)))) * 8) / 8;
  }
  if (st.alpha <= 0.004) return null;
  return st;
}

// Camera transform for a scene at local time t (u = t / duration).
export function camera(cam, t, dur) {
  if (!cam) return { k: 1, dx: 0, dy: 0 };
  const u = EASE.inOutCubic(clamp01(t / Math.max(dur, 0.01)));
  if (cam.type === 'push') return { k: (cam.from ?? 1) + ((cam.to ?? 1.06) - (cam.from ?? 1)) * u, dx: 0, dy: 0 };
  if (cam.type === 'pull') return { k: (cam.from ?? 1.08) + ((cam.to ?? 1) - (cam.from ?? 1.08)) * u, dx: 0, dy: 0 };
  if (cam.type === 'pan') return { k: cam.k ?? 1.04, dx: (cam.dx ?? -40) * (u - 0.5), dy: (cam.dy ?? 0) * (u - 0.5) };
  if (cam.type === 'drift') return { k: 1.02, dx: 10 * Math.sin(t * 0.7), dy: 6 * Math.sin(t * 0.5) };
  return { k: 1, dx: 0, dy: 0 };
}

// Transition envelope: incoming (p from 0..1 over the transition) and outgoing.
export function transitionFx(type, phase, p) {
  const e = EASE.inOutCubic(clamp01(p));
  if (type === 'slide') return phase === 'in' ? { k: 1, dx: (1 - e) * 1080, alpha: 1 } : { k: 1, dx: -e * 1080, alpha: 1 };
  if (type === 'zoom') return phase === 'in' ? { k: 1.15 - 0.15 * e, dx: 0, alpha: e } : { k: 1 - 0.08 * e, dx: 0, alpha: 1 - e };
  if (type === 'wipe') return phase === 'in' ? { k: 1, dx: 0, alpha: 1, clipX: e } : { k: 1, dx: 0, alpha: 1 };
  return phase === 'in' ? { k: 1, dx: 0, alpha: e } : { k: 1, dx: 0, alpha: 1 - e }; // fade
}

const r2 = (v) => Math.round(v * 100) / 100;
const cs = (t) => Math.floor(t * 100 + 1e-6); // centiseconds, floored so every frame is covered
const assTime = (c) => { const h = Math.floor(c / 360000), m = Math.floor(c / 6000) % 60, s = Math.floor(c / 100) % 60; return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(c % 100).padStart(2, '0')}`; };

// Builds merged per-frame events for all scenes' elements.
// scenes: [{ start, end, elements, camera, transIn:{type,dur}, transOut:{type,dur} }]
export function animateScenes(scenes, { fps = 30, center = [540, 860], fontName } = {}) {
  const open = new Map(); const events = [];
  const flush = (key) => { const o = open.get(key); if (o) { events.push({ layer: o.layer, a: o.a, b: o.b, style: o.style, text: o.text }); open.delete(key); } };
  const emit = (key, layer, style, text, a, b) => {
    const o = open.get(key);
    if (o && o.text === text && o.b === a) { o.b = b; return; }
    flush(key); open.set(key, { layer, style, text, a, b });
  };
  for (const [si, sc] of scenes.entries()) {
    const tin = sc.transIn?.dur || 0, tout = sc.transOut?.dur || 0;
    const g0 = Math.max(0, sc.start - tin / 2), g1 = sc.end + tout / 2;
    const f0 = Math.ceil(g0 * fps - 1e-9), f1 = Math.ceil(g1 * fps - 1e-9);
    for (let fr = f0; fr < f1; fr++) {
      const tg = fr / fps, t = tg - sc.start;
      const a = cs(tg), b = cs((fr + 1) / fps);
      if (b <= a) continue;
      let fx = { k: 1, dx: 0, alpha: 1 };
      if (tin && tg < sc.start + tin / 2) fx = transitionFx(sc.transIn.type, 'in', (tg - (sc.start - tin / 2)) / tin);
      else if (tout && tg >= sc.end - tout / 2) fx = transitionFx(sc.transOut.type, 'out', (tg - (sc.end - tout / 2)) / tout);
      const cam = camera(sc.camera, t, sc.end - sc.start);
      const k = cam.k * fx.k, dx = cam.dx + fx.dx, dy = cam.dy;
      const tr = (x, y) => [center[0] + k * (x - center[0]) + dx, center[1] + k * (y - center[1]) + dy];
      const sceneClip = fx.clipX !== undefined && fx.clipX < 1 ? `\\clip(0,0,${Math.round(1080 * fx.clipX)},1920)` : '';
      for (const el of sc.elements) {
        const st = evalElement(el, t);
        const base = `${si}:${el.id}`;
        if (!st) { for (const key of [...open.keys()]) if (key.startsWith(base + ':')) flush(key); continue; }
        const [X, Y] = tr(st.x, st.y);
        const alpha = st.alpha * fx.alpha;
        if (alpha <= 0.004) { for (const key of [...open.keys()]) if (key.startsWith(base + ':')) flush(key); continue; }
        const rot = r2(-st.rot);
        let clip = sceneClip;
        if (st.clipFrac < 1) {
          const halfW = (st.w * k) / 2;
          clip = `\\clip(${Math.floor(X - halfW - 20)},0,${Math.ceil(X - halfW - 20 + (st.w * k + 40) * st.clipFrac)},1920)`;
        }
        const layer = 10 + (el.layer || 0);
        if (el.kind === 'svg') {
          const vb = el.svg.viewBox, s = (st.w / vb.w) * k;
          el.svg.shapes.forEach((sh, i) => {
            const px = X + s * (sh.x0 - vb.x - vb.w / 2), py = Y + s * (sh.y0 - vb.y - vb.h / 2);
            const col = el.tint || sh.fill;
            const text = `{\\an7\\pos(${r2(px)},${r2(py)})\\org(${r2(X)},${r2(Y)})\\frz${rot}\\fscx${r2(s * 100)}\\fscy${r2(s * 100)}\\1c${assColor(col)}\\alpha${assAlpha(alpha * sh.opacity)}\\bord0\\shad0${clip}\\p4}${sh.drawing}{\\p0}`;
            emit(`${base}:s${i}`, layer, 'Draw', text, a, b);
          });
          el.svg.texts.forEach((tx, i) => {
            const px = X + s * (tx.x - vb.x - vb.w / 2), py = Y + s * (tx.y - vb.y - vb.h / 2) - tx.size * s * 0.36;
            const an = tx.anchor === 'middle' ? 5 : tx.anchor === 'end' ? 6 : 4;
            const text = `{\\an${an}\\pos(${r2(px)},${r2(py)})\\org(${r2(X)},${r2(Y)})\\frz${rot}\\fs${r2(tx.size * s * 1.18)}\\1c${assColor(el.tint || tx.fill)}\\alpha${assAlpha(alpha * tx.opacity)}\\bord0\\shad0${clip}}${tx.text}`;
            emit(`${base}:t${i}`, layer + 1, 'Art', text, a, b);
          });
        } else if (el.kind === 'text') {
          const s = (st.w / (el.baseW || st.w)) * k;
          const box = el.box ? `\\3c${assColor(el.box)}\\bord${r2(el.pad ?? 14)}\\shad0` : `\\3c&H000000&\\bord${r2(el.outline ?? 5)}\\shad2`;
          const text = `{\\an${el.align === 'left' ? 4 : 5}\\pos(${r2(X)},${r2(Y)})\\org(${r2(X)},${r2(Y)})\\frz${rot}\\fs${el.size}\\fscx${r2(s * 100)}\\fscy${r2(s * 100)}\\1c${assColor(el.color || '#ffffff')}\\alpha${assAlpha(alpha)}${box}${clip}}${el.text}`;
          emit(`${base}:x`, layer, el.box ? 'Chip' : 'Art', text, a, b);
        }
      }
    }
    for (const key of [...open.keys()]) if (key.startsWith(si + ':')) flush(key);
  }
  for (const key of [...open.keys()]) flush(key);
  return events.map((e) => ({ ...e, start: assTime(e.a), end: assTime(e.b) }));
}

export function assEvent(e) {
  return `Dialogue: ${e.layer},${e.start ?? assTime(cs(e.a))},${e.end ?? assTime(cs(e.b))},${e.style},,0,0,0,,${e.text}`;
}
export { assTime, cs };
