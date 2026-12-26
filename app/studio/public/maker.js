// SVG maker: build original drawings from shapes, recolour library drawings, or ask a local AI (Ollama) to draw.
// Output is plain filled paths in absolute coordinates, which the renderer reads exactly as drawn here.
import { compileSvg } from '/mod/svg.mjs';
import { modelOptions } from '/public/research.js';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const K = 0.5522847;
const uid = () => 'm' + Math.random().toString(36).slice(2, 8);

// Each primitive returns segments in a w x h box at 0,0: ['M',x,y] ['L',x,y] ['C',x1,y1,x2,y2,x,y] ['Z'].
function ell(cx, cy, rx, ry) { return [['M', cx + rx, cy], ['C', cx + rx, cy + ry * K, cx + rx * K, cy + ry, cx, cy + ry], ['C', cx - rx * K, cy + ry, cx - rx, cy + ry * K, cx - rx, cy], ['C', cx - rx, cy - ry * K, cx - rx * K, cy - ry, cx, cy - ry], ['C', cx + rx * K, cy - ry, cx + rx, cy - ry * K, cx + rx, cy], ['Z']]; }
function rrect(w, h, r) { r = Math.min(r, w / 2, h / 2); const k = r * (1 - K); return [['M', r, 0], ['L', w - r, 0], ['C', w - k, 0, w, k, w, r], ['L', w, h - r], ['C', w, h - k, w - k, h, w - r, h], ['L', r, h], ['C', k, h, 0, h - k, 0, h - r], ['L', 0, r], ['C', 0, k, k, 0, r, 0], ['Z']]; }
const poly = (pts) => [['M', ...pts[0]], ...pts.slice(1).map((p) => ['L', ...p]), ['Z']];
function smooth(pts) { const n = pts.length, s = [['M', ...pts[0]]]; for (let i = 0; i < n; i++) { const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n]; s.push(['C', p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6, p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6, p2[0], p2[1]]); } s.push(['Z']); return s; }
export const PRIMS = {
  rectangle: (w, h) => poly([[0, 0], [w, 0], [w, h], [0, h]]),
  rounded: (w, h) => rrect(w, h, Math.min(w, h) * 0.2),
  pill: (w, h) => rrect(w, h, Math.min(w, h) / 2),
  circle: (w, h) => ell(w / 2, h / 2, w / 2, h / 2),
  semicircle: (w, h) => [['M', 0, h], ['C', 0, h - h * K * 1, w / 2 - w / 2 * K, 0, w / 2, 0], ['C', w / 2 + w / 2 * K, 0, w, h - h * K, w, h], ['Z']],
  triangle: (w, h) => poly([[w / 2, 0], [w, h], [0, h]]),
  diamond: (w, h) => poly([[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]]),
  star: (w, h) => poly(Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 0.42 : 1; return [w / 2 + Math.cos(a) * w / 2 * r, h * 0.53 + Math.sin(a) * h * 0.53 * r]; })),
  heart: (w, h) => [['M', w / 2, h * 0.28], ['C', w / 2, h * 0.1, w * 0.35, 0, w * 0.22, 0], ['C', w * 0.08, 0, 0, h * 0.14, 0, h * 0.3], ['C', 0, h * 0.55, w * 0.3, h * 0.75, w / 2, h], ['C', w * 0.7, h * 0.75, w, h * 0.55, w, h * 0.3], ['C', w, h * 0.14, w * 0.92, 0, w * 0.78, 0], ['C', w * 0.65, 0, w / 2, h * 0.1, w / 2, h * 0.28], ['Z']],
  'arrow right': (w, h) => poly([[0, h * 0.3], [w * 0.6, h * 0.3], [w * 0.6, 0], [w, h / 2], [w * 0.6, h], [w * 0.6, h * 0.7], [0, h * 0.7]]),
  'arrow up': (w, h) => poly([[w / 2, 0], [w, h * 0.4], [w * 0.7, h * 0.4], [w * 0.7, h], [w * 0.3, h], [w * 0.3, h * 0.4], [0, h * 0.4]]),
  drop: (w, h) => [['M', w / 2, 0], ['C', w * 0.62, h * 0.22, w, h * 0.45, w, h * 0.66], ['C', w, h * 0.86, w * 0.78, h, w / 2, h], ['C', w * 0.22, h, 0, h * 0.86, 0, h * 0.66], ['C', 0, h * 0.45, w * 0.38, h * 0.22, w / 2, 0], ['Z']],
  cloud: (w, h) => [['M', w * 0.18, h], ['C', w * 0.04, h, 0, h * 0.8, 0, h * 0.68], ['C', 0, h * 0.5, w * 0.12, h * 0.4, w * 0.24, h * 0.42], ['C', w * 0.24, h * 0.16, w * 0.42, 0, w * 0.56, 0], ['C', w * 0.72, 0, w * 0.82, h * 0.16, w * 0.82, h * 0.34], ['C', w * 0.94, h * 0.36, w, h * 0.5, w, h * 0.66], ['C', w, h * 0.84, w * 0.92, h, w * 0.8, h], ['Z']],
  bubble: (w, h) => { const r = Math.min(w, h) * 0.18, k = r * (1 - K), bh = h * 0.78; return [['M', r, 0], ['L', w - r, 0], ['C', w - k, 0, w, k, w, r], ['L', w, bh - r], ['C', w, bh - k, w - k, bh, w - r, bh], ['L', w * 0.42, bh], ['L', w * 0.2, h], ['L', w * 0.24, bh], ['L', r, bh], ['C', k, bh, 0, bh - k, 0, bh - r], ['L', 0, r], ['C', 0, k, k, 0, r, 0], ['Z']]; },
  blob: (w, h) => smooth([[0.5, 0.02], [0.82, 0.12], [0.98, 0.45], [0.86, 0.82], [0.52, 0.98], [0.18, 0.86], [0.03, 0.52], [0.16, 0.16]].map(([x, y]) => [x * w, y * h])),
  crescent: (w, h) => [['M', w * 0.6, 0], ['C', w * 0.2, h * 0.05, 0, h * 0.3, 0, h / 2], ['C', 0, h * 0.78, w * 0.25, h, w * 0.62, h], ['C', w * 0.8, h, w * 0.92, h * 0.95, w, h * 0.88], ['C', w * 0.55, h * 0.85, w * 0.32, h * 0.66, w * 0.32, h * 0.44], ['C', w * 0.32, h * 0.22, w * 0.48, h * 0.06, w * 0.6, 0], ['Z']],
  plus: (w, h) => poly([[w * 0.35, 0], [w * 0.65, 0], [w * 0.65, h * 0.35], [w, h * 0.35], [w, h * 0.65], [w * 0.65, h * 0.65], [w * 0.65, h], [w * 0.35, h], [w * 0.35, h * 0.65], [0, h * 0.65], [0, h * 0.35], [w * 0.35, h * 0.35]]),
  tick: (w, h) => poly([[0, h * 0.55], [w * 0.14, h * 0.4], [w * 0.38, h * 0.64], [w * 0.86, 0], [w, h * 0.14], [w * 0.38, h * 0.95]]),
  cross: (w, h) => poly([[w * 0.15, 0], [w / 2, h * 0.35], [w * 0.85, 0], [w, h * 0.15], [w * 0.65, h / 2], [w, h * 0.85], [w * 0.85, h], [w / 2, h * 0.65], [w * 0.15, h], [0, h * 0.85], [w * 0.35, h / 2], [0, h * 0.15]]),
  hexagon: (w, h) => poly([[w * 0.25, 0], [w * 0.75, 0], [w, h / 2], [w * 0.75, h], [w * 0.25, h], [0, h / 2]]),
};
const COLORS = ['#ffce00', '#d8402f', '#2f6fd6', '#2f9e6b', '#5b3fa0', '#e07a1f', '#ffffff', '#101012', '#7fc4f0', '#f4b8c8', '#8e94a0', '#a8774f'];

// Affine transform of segments: translate to x,y, rotate rot degrees around the item centre.
function xform(segs, it) {
  const cx = it.x + it.w / 2, cy = it.y + it.h / 2, a = (it.rot || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  const P = (px, py) => { const x = it.x + px - cx, y = it.y + py - cy; return [+(cx + x * c - y * s).toFixed(2), +(cy + x * s + y * c).toFixed(2)]; };
  return segs.map((g) => (g[0] === 'Z' ? g : [g[0], ...Array.from({ length: (g.length - 1) / 2 }, (_, i) => P(g[1 + 2 * i], g[2 + 2 * i])).flat()]));
}
const toD = (segs) => segs.map((g) => g.join(' ')).join(' ');
// Compiled library drawing -> segment lists (one per shape) in its own viewBox units.
function compiledSegs(c) {
  return c.shapes.map((sh) => { const t = sh.drawing.trim().split(/\s+/); const out = []; let i = 0; const pt = (k) => [+t[k] / 8 + sh.x0 - c.viewBox.x, +t[k + 1] / 8 + sh.y0 - c.viewBox.y];
    while (i < t.length) { const cmd = t[i++]; if (cmd === 'm' || cmd === 'l') { if (cmd === 'm' && out.length) out.push(['Z']); out.push([cmd.toUpperCase(), ...pt(i)]); i += 2; } else if (cmd === 'b') { out.push(['C', ...pt(i), ...pt(i + 2), ...pt(i + 4)]); i += 6; } else i++; }
    out.push(['Z']); return { segs: out, fill: sh.fill, opacity: sh.opacity }; });
}
function itemPaths(it) {
  if (it.type === 'prim') return [{ d: toD(xform(PRIMS[it.prim](it.w, it.h), it)), fill: it.fill, opacity: it.opacity ?? 1 }];
  const sx = it.w / it.vb.w, sy = it.h / it.vb.h;
  return it.shapes.map((sh) => ({ d: toD(xform(sh.segs.map((g) => (g[0] === 'Z' ? g : [g[0], ...g.slice(1).map((v, i) => v * (i % 2 ? sy : sx))])), it)), fill: (it.colors || {})[sh.fill] || sh.fill, opacity: (sh.opacity ?? 1) * (it.opacity ?? 1) }));
}

export function openMaker(ctx) {
  let items = [], sel = null, drag = null;
  const b = ctx.modal.open(`<h2>Make a new SVG</h2><div class="maker">
    <div><h3>Shapes</h3><div class="prims">${Object.keys(PRIMS).map((p) => `<button data-prim="${p}">${p}</button>`).join('')}</div>
      <h3 style="margin-top:12px">Start from</h3><button id="mkLib" class="wide">A library drawing</button>
      <h3 style="margin-top:12px">Ask AI to draw</h3><textarea id="mkPrompt" rows="3" placeholder="${ctx.aiState().ok ? 'e.g. a glass of water with ice cubes' : 'Needs an AI model (see AI button)'}" ${ctx.aiState().ok ? '' : 'disabled'}></textarea>
      <select id="mkModel">${modelOptions(ctx.aiState().models, 'svg')}</select><button id="mkAI" class="wide" ${ctx.aiState().ok ? '' : 'disabled'}>Draw it</button><div id="mkAIst" class="muted small"></div></div>
    <div class="canvas"><svg id="mk" viewBox="0 0 400 400"></svg></div>
    <div id="mkInsp"></div></div>
    <div class="row gap" style="margin-top:12px"><input id="mkName" placeholder="st-my-drawing" value="st-"><label class="small" style="flex:0 0 auto"><input type="checkbox" id="mkOver"> replace if it exists</label><button id="mkCancel">Cancel</button><button id="mkSave">Save to library</button><button id="mkSaveAdd" class="primary">Save and add to scene</button></div>`, true);
  const svg = $('#mk', b);
  const draw = () => {
    svg.innerHTML = items.map((it) => `<g data-id="${it.id}" style="cursor:move">${itemPaths(it).map((p) => `<path d="${p.d}" fill="${p.fill}" fill-opacity="${p.opacity}"/>`).join('')}</g>`).join('');
    const it = items.find((x) => x.id === sel);
    if (it) { const g = svg.querySelector(`g[data-id="${it.id}"]`).getBBox(); svg.insertAdjacentHTML('beforeend', `<rect x="${g.x}" y="${g.y}" width="${g.width}" height="${g.height}" fill="none" stroke="#2f9bff" stroke-width="1.5" stroke-dasharray="5 3" pointer-events="none"/><rect class="mk-h" x="${g.x + g.width - 7}" y="${g.y + g.height - 7}" width="14" height="14" fill="#2f9bff" stroke="#fff" style="cursor:nwse-resize"/>`); }
    insp();
  };
  const insp = () => {
    const it = items.find((x) => x.id === sel); const box = $('#mkInsp', b);
    if (!it) { box.innerHTML = `<h3>Drawing</h3><p class="muted small">${items.length} part${items.length === 1 ? '' : 's'}. Click a shape on the left to add it, then drag to move and use the blue corner to resize. Hold Shift to keep proportions.</p>`; return; }
    const cols = it.type === 'prim' ? [] : [...new Set(it.shapes.map((s) => s.fill))];
    box.innerHTML = `<h3>${it.type === 'prim' ? it.prim : 'drawing'}</h3>
      ${it.type === 'prim' ? `<div class="field"><label>Colour</label><div class="row gap"><input type="color" data-k="fill" value="${it.fill}"></div><div class="swatches" style="margin-top:6px">${COLORS.map((c) => `<span data-c="${c}" style="width:20px;height:20px;border-radius:4px;background:${c};cursor:pointer;border:1px solid #444"></span>`).join('')}</div></div>` : `<div class="field"><label>Colours</label><div class="swatches">${cols.map((c) => `<input type="color" data-col="${c}" value="${(it.colors || {})[c] || c}">`).join('')}</div></div>`}
      <div class="grid2"><div class="field"><label>X</label><input type="number" data-k="x" value="${Math.round(it.x)}"></div><div class="field"><label>Y</label><input type="number" data-k="y" value="${Math.round(it.y)}"></div><div class="field"><label>Width</label><input type="number" data-k="w" value="${Math.round(it.w)}"></div><div class="field"><label>Height</label><input type="number" data-k="h" value="${Math.round(it.h)}"></div><div class="field"><label>Rotation°</label><input type="number" data-k="rot" value="${it.rot || 0}"></div><div class="field"><label>Opacity</label><input type="number" step="0.05" min="0" max="1" data-k="opacity" value="${it.opacity ?? 1}"></div></div>
      <div class="row gap"><button id="mkDup">Duplicate</button><button id="mkDel" class="danger">Delete</button></div><div class="row gap"><button id="mkUp">Forward</button><button id="mkDown">Back</button><button id="mkFlip">Flip ↔</button></div>`;
    $$('[data-k]', box).forEach((el) => el.oninput = () => { it[el.dataset.k] = el.type === 'color' ? el.value : +el.value; drawKeep(); });
    $$('[data-c]', box).forEach((el) => el.onclick = () => { it.fill = el.dataset.c; draw(); });
    $$('[data-col]', box).forEach((el) => el.oninput = () => { it.colors = { ...(it.colors || {}), [el.dataset.col]: el.value }; drawKeep(); });
    const i = items.indexOf(it);
    $('#mkDel', box).onclick = () => { items.splice(i, 1); sel = null; draw(); };
    $('#mkDup', box).onclick = () => { const c = JSON.parse(JSON.stringify(it)); c.id = uid(); c.x += 14; c.y += 14; items.splice(i + 1, 0, c); sel = c.id; draw(); };
    $('#mkUp', box).onclick = () => { if (i < items.length - 1) { [items[i], items[i + 1]] = [items[i + 1], items[i]]; draw(); } };
    $('#mkDown', box).onclick = () => { if (i > 0) { [items[i], items[i - 1]] = [items[i - 1], items[i]]; draw(); } };
    $('#mkFlip', box).onclick = () => { flip(it); draw(); };
  };
  const drawKeep = () => { const f = document.activeElement; const k = f?.dataset?.k || f?.dataset?.col; draw(); if (k) { const n = $(`#mkInsp [data-k="${k}"], #mkInsp [data-col="${k}"]`, b); if (n) { n.focus(); } } };
  function flip(it) {
    const mirror = (segs, w) => segs.map((g) => (g[0] === 'Z' ? g : [g[0], ...g.slice(1).map((v, i) => (i % 2 ? v : w - v))]));
    if (it.type === 'prim') { const base = PRIMS[it.prim]; const w = it.w; it.type = 'svg'; it.vb = { x: 0, y: 0, w: it.w, h: it.h }; it.shapes = [{ segs: mirror(base(it.w, it.h), w), fill: it.fill, opacity: 1 }]; delete it.prim; }
    else it.shapes = it.shapes.map((s) => ({ ...s, segs: mirror(s.segs, it.vb.w) }));
  }
  const addCompiled = (c) => { const r = Math.min(260 / c.viewBox.w, 260 / c.viewBox.h); const it = { id: uid(), type: 'svg', vb: { x: 0, y: 0, w: c.viewBox.w, h: c.viewBox.h }, shapes: compiledSegs(c), x: 200 - c.viewBox.w * r / 2, y: 200 - c.viewBox.h * r / 2, w: c.viewBox.w * r, h: c.viewBox.h * r, colors: {} }; items.push(it); sel = it.id; draw(); };
  $$('[data-prim]', b).forEach((x) => x.onclick = () => { const it = { id: uid(), type: 'prim', prim: x.dataset.prim, x: 140, y: 140, w: 120, h: 120, rot: 0, fill: COLORS[items.length % COLORS.length], opacity: 1 }; if (['arrow right', 'pill', 'rectangle'].includes(it.prim)) it.h = 70; items.push(it); sel = it.id; draw(); });
  $('#mkLib', b).onclick = () => {
    const pick = document.createElement('div'); pick.innerHTML = `<input id="mkq" placeholder="Search the library"><div id="mkl" style="display:grid;grid-template-columns:repeat(6,1fr);gap:5px;max-height:200px;overflow:auto;margin-top:6px"></div>`;
    $('#mkInsp', b).innerHTML = ''; $('#mkInsp', b).append(pick);
    const list = async () => { const q = $('#mkq', b).value.toLowerCase(); const names = (await ctx.api('/api/svgs')).filter((n) => n.includes(q)).slice(0, 90); $('#mkl', b).innerHTML = names.map((n) => `<div class="asset" data-n="${n}" title="${n}"><img loading="lazy" src="/svg/${n}.svg" style="height:44px"></div>`).join(''); $$('#mkl .asset', b).forEach((a) => a.onclick = async () => { const src = await ctx.svgSource(a.dataset.n); try { addCompiled(compileSvg(src)); } catch (e) { ctx.toast(e.message, true); } }); };
    $('#mkq', b).oninput = list; list();
  };
  $('#mkAI', b).onclick = async () => { const st = $('#mkAIst', b); localStorage.setItem('studio-model-svg', $('#mkModel', b).value); st.textContent = 'Drawing… (can take a minute on a small model)'; try { const r = await ctx.api('/api/ai/svg', { method: 'POST', body: { model: $('#mkModel', b).value, prompt: $('#mkPrompt', b).value } }); addCompiled(compileSvg(r.svg)); st.textContent = `Done: ${r.shapes} shapes. Move, resize and recolour them like any drawing.`; } catch (e) { st.textContent = e.message; } };
  const pt = (e) => { const p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; return p.matrixTransform(svg.getScreenCTM().inverse()); };
  svg.addEventListener('pointerdown', (e) => { const p = pt(e); if (e.target.classList.contains('mk-h')) { const it = items.find((x) => x.id === sel); drag = { mode: 'size', it, p0: p, w: it.w, h: it.h }; } else { const g = e.target.closest('g[data-id]'); sel = g ? g.dataset.id : null; const it = items.find((x) => x.id === sel); drag = it ? { mode: 'move', it, p0: p, x: it.x, y: it.y } : null; draw(); } svg.setPointerCapture(e.pointerId); });
  svg.addEventListener('pointermove', (e) => { if (!drag) return; const p = pt(e), it = drag.it; if (drag.mode === 'move') { it.x = drag.x + p.x - drag.p0.x; it.y = drag.y + p.y - drag.p0.y; } else { it.w = Math.max(4, drag.w + p.x - drag.p0.x); it.h = Math.max(4, drag.h + p.y - drag.p0.y); if (e.shiftKey) it.h = it.w * drag.h / drag.w; } draw(); });
  svg.addEventListener('pointerup', () => { drag = null; });
  const keyh = (e) => { if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return; const it = items.find((x) => x.id === sel); if (!it) return; if (e.key === 'Delete' || e.key === 'Backspace') { items = items.filter((x) => x !== it); sel = null; draw(); e.preventDefault(); } if (e.key.startsWith('Arrow')) { const d = e.shiftKey ? 10 : 1; it.x += { ArrowLeft: -d, ArrowRight: d }[e.key] || 0; it.y += { ArrowUp: -d, ArrowDown: d }[e.key] || 0; draw(); e.preventDefault(); } };
  document.addEventListener('keydown', keyh);
  const close = () => { document.removeEventListener('keydown', keyh); ctx.modal.close(); };
  $('#mkCancel', b).onclick = close;
  const output = () => {
    const paths = items.flatMap(itemPaths); if (!paths.length) throw new Error('Add at least one shape first.');
    sel = null; draw(); const bb = svg.getBBox(); const pad = 4; const vb = [bb.x - pad, bb.y - pad, bb.width + pad * 2, bb.height + pad * 2].map((v) => +v.toFixed(1));
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb.join(' ')}">\n` + paths.map((p) => `<path d="${p.d}" fill="${p.fill}"${p.opacity < 1 ? ` opacity="${+p.opacity.toFixed(3)}"` : ''}/>`).join('\n') + '\n</svg>';
  };
  const saveIt = async (add) => { try { const name = $('#mkName', b).value.trim(); const src = output(); compileSvg(src); await ctx.api('/api/svgs', { method: 'POST', body: { name, svg: src, overwrite: $('#mkOver', b).checked } }); ctx.toast('Saved ' + name + ' to the library'); close(); ctx.onSaved(name, add); } catch (e) { ctx.toast(e.message, true); } };
  $('#mkSave', b).onclick = () => saveIt(false); $('#mkSaveAdd', b).onclick = () => saveIt(true);
  draw();
}
