// Scene builder: turns a storyboard entry into animated elements, sound-effect cues,
// a visual signature (for repetition checks) and the list of texts to measure.
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { compileSvg } from './svg.mjs';
import { careSymbol, symbolMeaning } from './symbols.mjs';
import { wrap } from '../schema.mjs';

const norm = (w) => w.toLowerCase().replace(/[^a-z0-9]/g, '');
export const LAYOUT = { chipY: 330, headY: 395, artY: 870, headSize: 74, chipSize: 44 };

export function makeAssetLoader(root) {
  const cache = new Map();
  return {
    svg(name) {
      const f = path.join(root, 'assets', 'v3', 'svg', name.endsWith('.svg') ? name : name + '.svg');
      if (!existsSync(f)) { const e = new Error(`Missing asset ${path.relative(root, f)}`); e.noRetry = true; throw e; }
      if (!cache.has(f)) cache.set(f, compileSvg(readFileSync(f, 'utf8')));
      return { compiled: cache.get(f), asset: path.relative(root, f) };
    },
    symbol(spec) {
      const key = JSON.stringify(spec);
      if (!cache.has(key)) cache.set(key, compileSvg(careSymbol(spec.kind, spec.opts || {}, spec.color || '#ffffff')));
      return { compiled: cache.get(key), asset: `symbol:${spec.kind}:${JSON.stringify(spec.opts || {})}`, meaning: symbolMeaning(spec.kind, spec.opts || {}) };
    },
  };
}

// Resolves a time spec to scene-local seconds: number, or {word, nth, offset} synced to narration.
export function resolveAt(at, ctx, fallback = 0) {
  if (at == null) return fallback;
  if (typeof at === 'number') return at;
  if (at.word) {
    const hits = ctx.words.filter((w) => norm(w.w) === norm(at.word));
    const w = hits[at.nth ?? 0];
    if (!w) { ctx.warnings.push(`Scene ${ctx.index + 1}: sync word "${at.word}" not spoken; used ${fallback}s`); return fallback + (at.offset ?? 0); }
    return w.start - ctx.start + (at.offset ?? -0.05);
  }
  throw new Error('Bad time spec ' + JSON.stringify(at));
}

function layerElement(L, ctx, idx, offset = { x: 0, y: 0 }) {
  const id = L.id || `l${idx}`;
  const enter = L.enter ? { ...L.enter, at: resolveAt(L.enter.at, ctx, 0) } : null;
  const exit = L.exit ? { ...L.exit, at: resolveAt(L.exit.at, ctx, 99) } : null;
  const keys = (L.keys || []).map((k) => ({ ...k, at: resolveAt(k.at, ctx, 0) }));
  const base = { id, layer: L.layer ?? idx, x: (L.x ?? 540) + offset.x, y: (L.y ?? LAYOUT.artY) + offset.y, rot: L.rot || 0, alpha: L.alpha ?? 1, enter, exit, keys, loop: L.loop || null, tint: L.tint || null };
  if (L.sfx && enter) ctx.sfx.push({ type: L.sfx, at: ctx.start + enter.at, gain: L.sfxGain });
  if (L.svg) { const a = ctx.assets.svg(L.svg); ctx.used.add(a.asset); return { ...base, kind: 'svg', svg: a.compiled, w: L.w ?? 300 }; }
  if (L.symbol) { const a = ctx.assets.symbol(L.symbol); ctx.used.add(a.asset); return { ...base, kind: 'svg', svg: a.compiled, w: L.w ?? 160 }; }
  if (L.text != null) {
    ctx.texts.push({ where: `scene ${ctx.index + 1} text "${L.text}"`, text: L.text, size: L.size ?? 56, max: L.maxWidth ?? 880 });
    return { ...base, kind: 'text', text: L.text, size: L.size ?? 56, color: L.color || '#ffffff', box: L.box || null, pad: L.pad, w: 100, baseW: 100, align: L.align };
  }
  throw new Error(`Scene ${ctx.index + 1}: layer needs svg, symbol or text`);
}

function diagram(V, ctx) {
  const els = []; const n = V.items.length, cols = V.cols ?? 3, size = V.size ?? 170;
  const rowsTop = V.top ?? 700, rowGap = V.rowGap ?? 270, colGap = V.colGap ?? 300;
  V.items.forEach((it, i) => {
    const r = Math.floor(i / cols), c = i % cols, inRow = Math.min(cols, n - r * cols);
    const x = 540 + (c - (inRow - 1) / 2) * colGap, y = rowsTop + r * rowGap;
    const at = resolveAt(it.at, ctx, 0.3 + i * 0.35);
    els.push(layerElement({ id: `d${i}`, symbol: it.symbol, svg: it.svg, x, y, w: size, enter: { type: 'pop', at, dur: 0.4 }, layer: 2, sfx: 'tick' }, ctx, i));
    els.push(layerElement({ id: `dl${i}`, text: it.label, x, y: y + size * 0.62 + 34, size: 42, color: it.color || '#ffce00', enter: { type: 'fade', at: at + 0.12, dur: 0.3 }, layer: 3, maxWidth: colGap - 20 }, ctx, 100 + i));
  });
  return els;
}

function compare(V, ctx) {
  const els = []; const reveal = resolveAt(V.revealAt, ctx, 1.2);
  const panelSvg = '<svg viewBox="0 0 430 600"><rect x="0" y="0" width="430" height="600" rx="30" fill="#ffffff" opacity="0.07"/></svg>';
  const panel = compileSvg(panelSvg);
  const sides = [['left', 285, 0.15], ['right', 795, reveal]];
  for (const [k, cx, at] of sides) {
    const S = V[k];
    els.push({ id: `p${k}`, kind: 'svg', svg: panel, x: cx, y: LAYOUT.artY + 20, w: 470, layer: 0, enter: { type: k === 'left' ? 'fade' : 'draw', at, dur: 0.5 } });
    els.push(layerElement({ id: `t${k}`, text: S.title, x: cx, y: LAYOUT.artY - 255, size: 44, color: k === 'left' ? '#c9c9cf' : '#ffce00', enter: { type: 'fade', at, dur: 0.3 }, layer: 4, maxWidth: 440 }, ctx, 900));
    S.layers.forEach((L, i) => els.push(layerElement({ ...L, id: `${k}${i}`, enter: L.enter || { type: 'pop', at: at + 0.15 + i * 0.12, dur: 0.4 }, layer: 2 + (L.layer ?? i) }, ctx, i, { x: cx - 540, y: 0 })));
  }
  els.push({ id: 'divider', kind: 'svg', svg: compileSvg('<svg viewBox="0 0 10 600"><rect x="0" y="0" width="10" height="600" rx="5" fill="#ffce00"/></svg>'), x: 540, y: LAYOUT.artY + 20, w: 8, layer: 6, enter: { type: 'fade', at: reveal, dur: 0.3 } });
  ctx.sfx.push({ type: 'whoosh', at: ctx.start + reveal, gain: 0.6 });
  return els;
}

// ctx: { index, start, end, words, assets, label, headline, hookText }
export function buildScene(sb, ctx) {
  ctx.sfx = []; ctx.used = new Set(); ctx.texts = []; ctx.warnings = [];
  const V = sb.visual || { type: 'layers', layers: [] };
  let els = [];
  if (V.type === 'layers' || V.type === 'footage') els = (V.layers || []).map((L, i) => layerElement(L, ctx, i));
  else if (V.type === 'diagram') els = diagram(V, ctx).concat((V.layers || []).map((L, i) => layerElement(L, ctx, 50 + i)));
  else if (V.type === 'compare') els = compare(V, ctx);
  else throw new Error('Unknown visual type ' + V.type);
  for (const o of sb.overlays || []) els.push(layerElement({ ...o, layer: 20 }, ctx, 200 + els.length));
  if (ctx.style === 'v4') {
    // v4: nothing between the viewer and the hook. Scene 1 shows the hook text big from frame 0; no label chips
    // and no repeated headlines afterwards, so the art and captions carry the story.
    if (ctx.index === 0 && sb.hookText) {
      const lines = wrap(sb.hookText, 14, 3);
      ctx.texts.push({ where: 'scene 1 hook', text: lines, size: 96, max: 960 });
      els.push({ id: 'head', kind: 'text', text: lines.join('\\N'), size: 96, color: '#ffffff', x: 540, y: 330 + lines.length * 56, w: 100, baseW: 100, layer: 31, outline: 8, enter: null });
    }
    const signature = `${V.type}:${[...ctx.used].sort().join(',')}`;
    return { elements: els, camera: sb.camera || null, sfx: ctx.sfx, used: [...ctx.used], texts: ctx.texts, warnings: ctx.warnings, signature, footage: V.type === 'footage' ? V : null };
  }
  // Label chip and headline (screen-space art, moves with the scene camera).
  const head = sb.hookText || ctx.headline;
  const lines = wrap(head, 16, 3);
  ctx.texts.push({ where: `scene ${ctx.index + 1} headline`, text: lines, size: LAYOUT.headSize, max: 900 });
  ctx.texts.push({ where: `scene ${ctx.index + 1} label`, text: [ctx.label], size: LAYOUT.chipSize, max: 700 });
  const first = ctx.index === 0;
  els.push({ id: 'chip', kind: 'text', text: ctx.label, size: LAYOUT.chipSize, color: '#101012', box: '#ffce00', pad: 12, x: 540, y: LAYOUT.chipY, w: 100, baseW: 100, layer: 30, enter: first ? null : { type: 'fade', at: 0.05, dur: 0.3 } });
  els.push({ id: 'head', kind: 'text', text: lines.join('\\N'), size: LAYOUT.headSize, color: '#ffffff', x: 540, y: LAYOUT.headY + lines.length * 44, w: 100, baseW: 100, layer: 31, outline: 6, enter: first ? null : { type: 'slide-up', at: 0.1, dur: 0.45 } });
  const signature = `${V.type}:${[...ctx.used].sort().join(',')}`;
  return { elements: els, camera: sb.camera || null, sfx: ctx.sfx, used: [...ctx.used], texts: ctx.texts, warnings: ctx.warnings, signature, footage: V.type === 'footage' ? V : null };
}
