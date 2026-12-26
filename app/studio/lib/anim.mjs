// Frame-by-frame libass animation at any video size. Same element model, easing, entrances, loops and
// cameras as lib/v3/motion.mjs (imported unchanged); only the frame size and transitions are generalised.
import { evalElement, camera, EASE, assEvent, assTime, cs } from '../../lib/v3/motion.mjs';
import { assColor, assAlpha } from '../../lib/v3/svg.mjs';
export { evalElement, camera, assEvent, assTime };

const clamp01 = (v) => Math.max(0, Math.min(1, v));
export function transitionFx(type, phase, p, W) {
  const e = EASE.inOutCubic(clamp01(p));
  if (type === 'slide') return phase === 'in' ? { k: 1, dx: (1 - e) * W, alpha: 1 } : { k: 1, dx: -e * W, alpha: 1 };
  if (type === 'zoom') return phase === 'in' ? { k: 1.15 - 0.15 * e, dx: 0, alpha: e } : { k: 1 - 0.08 * e, dx: 0, alpha: 1 - e };
  if (type === 'wipe') return phase === 'in' ? { k: 1, dx: 0, alpha: 1, clipX: e } : { k: 1, dx: 0, alpha: 1 };
  if (type === 'cut') return { k: 1, dx: 0, alpha: 1 };
  return phase === 'in' ? { k: 1, dx: 0, alpha: e } : { k: 1, dx: 0, alpha: 1 - e };
}
const r2 = (v) => Math.round(v * 100) / 100;

export function animateScenes(scenes, { fps = 30, W = 1080, H = 1920, center = [W / 2, H * 0.45] } = {}) {
  const open = new Map(); const events = [];
  const flush = (key) => { const o = open.get(key); if (o) { events.push({ layer: o.layer, a: o.a, b: o.b, style: o.style, text: o.text }); open.delete(key); } };
  const emit = (key, layer, style, text, a, b) => { const o = open.get(key); if (o && o.text === text && o.b === a) { o.b = b; return; } flush(key); open.set(key, { layer, style, text, a, b }); };
  for (const [si, sc] of scenes.entries()) {
    const tin = sc.transIn?.dur || 0, tout = sc.transOut?.dur || 0;
    const g0 = Math.max(0, sc.start - tin / 2), g1 = sc.end + tout / 2;
    const f0 = Math.ceil(g0 * fps - 1e-9), f1 = Math.ceil(g1 * fps - 1e-9);
    for (let fr = f0; fr < f1; fr++) {
      const tg = fr / fps, t = tg - sc.start, a = cs(tg), b = cs((fr + 1) / fps);
      if (b <= a) continue;
      let fx = { k: 1, dx: 0, alpha: 1 };
      if (tin && tg < sc.start + tin / 2) fx = transitionFx(sc.transIn.type, 'in', (tg - (sc.start - tin / 2)) / tin, W);
      else if (tout && tg >= sc.end - tout / 2) fx = transitionFx(sc.transOut.type, 'out', (tg - (sc.end - tout / 2)) / tout, W);
      const cam = camera(sc.camera, t, sc.end - sc.start);
      const k = cam.k * fx.k, dx = cam.dx + fx.dx, dy = cam.dy;
      const tr = (x, y) => [center[0] + k * (x - center[0]) + dx, center[1] + k * (y - center[1]) + dy];
      const sceneClip = fx.clipX !== undefined && fx.clipX < 1 ? `\\clip(0,0,${Math.round(W * fx.clipX)},${H})` : '';
      for (const el of sc.elements) {
        // Animated background layers: drawn only inside their own scene, on the video clock (no jump at cuts), without transition effects.
        if (el.bg && (tg < sc.start || tg >= sc.end)) continue;
        const st = evalElement(el, el.bg ? tg : t), base = `${el.bg ? 'bg' : si}:${el.id}`;
        const drop = () => { for (const key of [...open.keys()]) if (key.startsWith(base + ':')) flush(key); };
        if (!st) { drop(); continue; }
        const [X, Y] = el.fixed || el.bg ? [st.x, st.y] : tr(st.x, st.y);
        const kk = el.fixed || el.bg ? 1 : k;
        const alpha = st.alpha * (el.bg ? 1 : fx.alpha);
        if (alpha <= 0.004) { drop(); continue; }
        const rot = r2(-st.rot);
        let clip = el.bg ? '' : sceneClip;
        if (st.clipFrac < 1) { const halfW = (st.w * kk) / 2; clip = `\\clip(${Math.floor(X - halfW - 20)},0,${Math.ceil(X - halfW - 20 + (st.w * kk + 40) * st.clipFrac)},${H})`; }
        const layer = 10 + (el.layer || 0);
        if (el.kind === 'svg') {
          const vb = el.svg.viewBox, s = (st.w / vb.w) * kk;
          el.svg.shapes.forEach((sh, i) => {
            const px = X + s * (sh.x0 - vb.x - vb.w / 2), py = Y + s * (sh.y0 - vb.y - vb.h / 2);
            emit(`${base}:s${i}`, layer, 'Draw', `{\\an7\\pos(${r2(px)},${r2(py)})\\org(${r2(X)},${r2(Y)})\\frz${rot}\\fscx${r2(s * 100)}\\fscy${r2(s * 100)}\\1c${assColor(el.tint || sh.fill)}\\alpha${assAlpha(alpha * sh.opacity)}\\bord0\\shad0${clip}\\p4}${sh.drawing}{\\p0}`, a, b);
          });
          el.svg.texts.forEach((tx, i) => {
            const px = X + s * (tx.x - vb.x - vb.w / 2), py = Y + s * (tx.y - vb.y - vb.h / 2) - tx.size * s * 0.36;
            const an = tx.anchor === 'middle' ? 5 : tx.anchor === 'end' ? 6 : 4;
            emit(`${base}:t${i}`, layer + 1, 'Art', `{\\an${an}\\pos(${r2(px)},${r2(py)})\\org(${r2(X)},${r2(Y)})\\frz${rot}\\fs${r2(tx.size * s * 1.18)}\\1c${assColor(el.tint || tx.fill)}\\alpha${assAlpha(alpha * tx.opacity)}\\bord0\\shad0${clip}}${tx.text}`, a, b);
          });
        } else if (el.kind === 'text') {
          const s = (st.w / (el.baseW || st.w)) * kk;
          const box = el.box ? `\\3c${assColor(el.box)}\\bord${r2(el.pad ?? 14)}\\shad0` : `\\3c${assColor(el.outlineColor || '#000000')}\\bord${r2(el.outline ?? 5)}\\shad2`;
          emit(`${base}:x`, layer, el.box ? 'Chip' : 'Art', `{\\an${el.align === 'left' ? 4 : 5}\\pos(${r2(X)},${r2(Y)})\\org(${r2(X)},${r2(Y)})\\frz${rot}\\fs${el.size}\\fscx${r2(s * 100)}\\fscy${r2(s * 100)}\\1c${assColor(el.color || '#ffffff')}\\alpha${assAlpha(alpha)}${box}${clip}}${el.text}`, a, b);
        }
      }
    }
    for (const key of [...open.keys()]) if (key.startsWith(si + ':')) flush(key);
  }
  for (const key of [...open.keys()]) flush(key);
  return events.map((e) => ({ ...e, start: assTime(e.a), end: assTime(e.b) }));
}
