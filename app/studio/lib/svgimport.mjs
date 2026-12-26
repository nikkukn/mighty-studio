// Cleans an SVG file from anywhere (Illustrator, Inkscape, Figma, icon sites) into the simple form the renderer draws:
// filled paths with solid colours, no transforms, no CSS, no scripts. Returns { svg, shapes, warnings }.
// Handles: <style> classes, style="", rgb()/named colours, gradients (their average colour), opacity, transforms
// (translate, scale, rotate, skew, matrix: baked into the points), arcs, rect/circle/ellipse/line/polygon/polyline, <use>.
import { compileSvg } from '../../lib/v3/svg.mjs';

const NAMED = { black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00', orange: '#ffa500', purple: '#800080', pink: '#ffc0cb', gray: '#808080', grey: '#808080', brown: '#a52a2a', cyan: '#00ffff', magenta: '#ff00ff', lime: '#00ff00', navy: '#000080', teal: '#008080', maroon: '#800000', olive: '#808000', silver: '#c0c0c0', gold: '#ffd700', beige: '#f5f5dc', tan: '#d2b48c', skyblue: '#87ceeb', darkgreen: '#006400', darkblue: '#00008b', darkred: '#8b0000', lightgray: '#d3d3d3', lightgrey: '#d3d3d3', darkgray: '#a9a9a9', darkgrey: '#a9a9a9', crimson: '#dc143c', coral: '#ff7f50', salmon: '#fa8072', khaki: '#f0e68c', indigo: '#4b0082', violet: '#ee82ee', turquoise: '#40e0d0', chocolate: '#d2691e', tomato: '#ff6347', wheat: '#f5deb3' };
const hex2 = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
const attrsOf = (s) => { const a = {}; for (const m of String(s).matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) a[m[1]] = m[2] ?? m[3]; return a; };
const styleOf = (s) => Object.fromEntries(String(s || '').split(';').map((x) => x.split(':')).filter((x) => x.length >= 2).map(([k, ...v]) => [k.trim().toLowerCase(), v.join(':').trim()]));
const num = (v, d = 0) => { const n = parseFloat(v); return Number.isFinite(n) ? n : d; };

// colour -> { hex, alpha } | null (none) | undefined (not set / inherit)
function colour(v, grads) {
  if (v == null || v === '' || v === 'inherit') return undefined;
  v = String(v).trim().toLowerCase().replace(/\s*!important$/, '');
  if (v === 'none' || v === 'transparent') return null;
  if (v === 'currentcolor') return { hex: '#000000', alpha: 1 };
  const u = /^url\(\s*['"]?#([^'")\s]+)['"]?\s*\)/.exec(v); if (u) return grads[u[1]] ? { hex: grads[u[1]], alpha: 1 } : { hex: '#808080', alpha: 1 };
  if (/^#[0-9a-f]{3}$/.test(v)) return { hex: '#' + [...v.slice(1)].map((h) => h + h).join(''), alpha: 1 };
  if (/^#[0-9a-f]{4}$/.test(v)) return { hex: '#' + [...v.slice(1, 4)].map((h) => h + h).join(''), alpha: parseInt(v[4] + v[4], 16) / 255 };
  if (/^#[0-9a-f]{6}$/.test(v)) return { hex: v, alpha: 1 };
  if (/^#[0-9a-f]{8}$/.test(v)) return { hex: v.slice(0, 7), alpha: parseInt(v.slice(7), 16) / 255 };
  const r = /^rgba?\(([^)]*)\)/.exec(v);
  if (r) { const p = r[1].split(/[\s,/]+/).filter(Boolean).map((x) => (x.endsWith('%') ? parseFloat(x) * 2.55 : parseFloat(x))); return { hex: '#' + p.slice(0, 3).map(hex2).join(''), alpha: p[3] != null ? (r[1].includes('%') && p[3] > 1 ? p[3] / 255 : p[3]) : 1 }; }
  const h = /^hsla?\(([^)]*)\)/.exec(v);
  if (h) { const [hh, s, l, a] = h[1].split(/[\s,/]+/).filter(Boolean).map(parseFloat); const S = s / 100, L = l / 100, k = (n) => (n + hh / 30) % 12, f = (n) => L - S * Math.min(L, 1 - L) * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)); return { hex: '#' + [f(0), f(8), f(4)].map((x) => hex2(x * 255)).join(''), alpha: a ?? 1 }; }
  if (NAMED[v]) return { hex: NAMED[v], alpha: 1 };
  return { hex: '#808080', alpha: 1 };
}

// 2D affine matrices [a b c d e f]
const I = [1, 0, 0, 1, 0, 0];
const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
const ap = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
function transform(t) {
  let m = I;
  for (const f of String(t || '').matchAll(/(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g)) {
    const v = f[2].split(/[\s,]+/).filter(Boolean).map(Number); let n = I;
    if (f[1] === 'matrix') n = v.slice(0, 6);
    if (f[1] === 'translate') n = [1, 0, 0, 1, v[0] || 0, v[1] || 0];
    if (f[1] === 'scale') n = [v[0], 0, 0, v[1] ?? v[0], 0, 0];
    if (f[1] === 'rotate') { const r = (v[0] || 0) * Math.PI / 180, c = Math.cos(r), s = Math.sin(r); n = [c, s, -s, c, 0, 0]; if (v.length >= 3) n = mul(mul([1, 0, 0, 1, v[1], v[2]], n), [1, 0, 0, 1, -v[1], -v[2]]); }
    if (f[1] === 'skewX') n = [1, 0, Math.tan((v[0] || 0) * Math.PI / 180), 1, 0, 0];
    if (f[1] === 'skewY') n = [1, Math.tan((v[0] || 0) * Math.PI / 180), 0, 1, 0, 0];
    m = mul(m, n);
  }
  return m;
}

// Path data -> absolute subpaths of L and C segments (arcs converted to curves).
function arcToCubics(x1, y1, rx, ry, phi, fa, fs, x2, y2) {
  if (!rx || !ry) return [[x1, y1, x2, y2, x2, y2]];
  const s = Math.sin(phi * Math.PI / 180), c = Math.cos(phi * Math.PI / 180);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2, x1p = c * dx + s * dy, y1p = -s * dx + c * dy;
  rx = Math.abs(rx); ry = Math.abs(ry); const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry); if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
  const sign = fa === fs ? -1 : 1, num2 = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p, den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  const co = sign * Math.sqrt(Math.max(0, num2 / den)), cxp = co * rx * y1p / ry, cyp = -co * ry * x1p / rx;
  const cx = c * cxp - s * cyp + (x1 + x2) / 2, cy = s * cxp + c * cyp + (y1 + y2) / 2;
  const ang = (ux, uy, vx, vy) => { const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy); return a; };
  let t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry), dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!fs && dt > 0) dt -= 2 * Math.PI; if (fs && dt < 0) dt += 2 * Math.PI;
  const n = Math.ceil(Math.abs(dt) / (Math.PI / 2)), d = dt / n, k = (4 / 3) * Math.tan(d / 4), out = [];
  const pt = (t) => [cx + rx * Math.cos(t) * c - ry * Math.sin(t) * s, cy + rx * Math.cos(t) * s + ry * Math.sin(t) * c];
  const der = (t) => [-rx * Math.sin(t) * c - ry * Math.cos(t) * s, -rx * Math.sin(t) * s + ry * Math.cos(t) * c];
  for (let i = 0; i < n; i++) { const a = t1 + i * d, b = a + d, [ax, ay] = pt(a), [bx, by] = pt(b), [dax, day] = der(a), [dbx, dby] = der(b); out.push([ax + k * dax, ay + k * day, bx - k * dbx, by - k * dby, bx, by]); }
  return out;
}
function pathSubs(d) {
  const toks = String(d).match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g) || [];
  let i = 0, cmd = null, x = 0, y = 0, sx = 0, sy = 0, lc = null, lq = null; const subs = []; let cur = null;
  const isCmd = (t) => /^[a-zA-Z]$/.test(t); const n = () => parseFloat(toks[i++]);
  const flag = () => { const t = toks[i]; if (/^[01]{2,}/.test(t)) { toks.splice(i, 1, t[0], t.slice(1)); } return +toks[i++]; };
  const start = () => { if (!cur) { cur = { start: [x, y], segs: [] }; subs.push(cur); } };
  while (i < toks.length) {
    if (isCmd(toks[i])) cmd = toks[i++]; if (!cmd) break;
    const rel = cmd === cmd.toLowerCase(), C = cmd.toUpperCase(), ox = rel ? x : 0, oy = rel ? y : 0;
    if (C === 'Z') { if (cur) { cur.closed = true; x = sx; y = sy; } cur = null; lc = lq = null; continue; }
    if (i >= toks.length || isCmd(toks[i])) { cmd = null; continue; }
    if (C === 'M') { x = n() + ox; y = n() + oy; sx = x; sy = y; cur = null; start(); cmd = rel ? 'l' : 'L'; lc = lq = null; continue; }
    start();
    if (C === 'L') { x = n() + ox; y = n() + oy; cur.segs.push(['L', x, y]); lc = lq = null; }
    else if (C === 'H') { x = n() + ox; cur.segs.push(['L', x, y]); lc = lq = null; }
    else if (C === 'V') { y = n() + oy; cur.segs.push(['L', x, y]); lc = lq = null; }
    else if (C === 'C') { const a = [n() + ox, n() + oy, n() + ox, n() + oy, n() + ox, n() + oy]; cur.segs.push(['C', ...a]); lc = [a[2], a[3]]; lq = null; [x, y] = [a[4], a[5]]; }
    else if (C === 'S') { const c1 = lc ? [2 * x - lc[0], 2 * y - lc[1]] : [x, y]; const a = [n() + ox, n() + oy, n() + ox, n() + oy]; cur.segs.push(['C', ...c1, ...a]); lc = [a[0], a[1]]; lq = null; [x, y] = [a[2], a[3]]; }
    else if (C === 'Q' || C === 'T') { const q = C === 'Q' ? [n() + ox, n() + oy] : (lq ? [2 * x - lq[0], 2 * y - lq[1]] : [x, y]); const p = [n() + ox, n() + oy]; cur.segs.push(['C', x + 2 / 3 * (q[0] - x), y + 2 / 3 * (q[1] - y), p[0] + 2 / 3 * (q[0] - p[0]), p[1] + 2 / 3 * (q[1] - p[1]), ...p]); lq = q; lc = null; [x, y] = p; }
    else if (C === 'A') { const rx = n(), ry = n(), phi = n(), fa = flag(), fs = flag(), ex = n() + ox, ey = n() + oy; for (const c of arcToCubics(x, y, rx, ry, phi, fa, fs, ex, ey)) cur.segs.push(['C', ...c]); x = ex; y = ey; lc = lq = null; }
    else { i++; }
  }
  return subs;
}
const ellipseSubs = (cx, cy, rx, ry) => { const k = 0.5523; return [{ start: [cx + rx, cy], segs: [['C', cx + rx, cy + k * ry, cx + k * rx, cy + ry, cx, cy + ry], ['C', cx - k * rx, cy + ry, cx - rx, cy + k * ry, cx - rx, cy], ['C', cx - rx, cy - k * ry, cx - k * rx, cy - ry, cx, cy - ry], ['C', cx + k * rx, cy - ry, cx + rx, cy - k * ry, cx + rx, cy]], closed: true }]; };
function shapeSubs(tag, a) {
  if (tag === 'path') return pathSubs(a.d || '');
  if (tag === 'rect') { const x = num(a.x), y = num(a.y), w = num(a.width), h = num(a.height); if (!(w > 0 && h > 0)) return []; let rx = num(a.rx, NaN), ry = num(a.ry, NaN); if (Number.isNaN(rx)) rx = Number.isNaN(ry) ? 0 : ry; if (Number.isNaN(ry)) ry = rx; rx = Math.min(rx, w / 2); ry = Math.min(ry, h / 2);
    if (!rx || !ry) return pathSubs(`M${x} ${y}H${x + w}V${y + h}H${x}Z`); return pathSubs(`M${x + rx} ${y}H${x + w - rx}A${rx} ${ry} 0 0 1 ${x + w} ${y + ry}V${y + h - ry}A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + h - ry}V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z`); }
  if (tag === 'circle') return num(a.r) > 0 ? ellipseSubs(num(a.cx), num(a.cy), num(a.r), num(a.r)) : [];
  if (tag === 'ellipse') return num(a.rx) > 0 && num(a.ry) > 0 ? ellipseSubs(num(a.cx), num(a.cy), num(a.rx), num(a.ry)) : [];
  if (tag === 'polygon' || tag === 'polyline') { const p = String(a.points || '').trim().split(/[\s,]+/).map(Number).filter(Number.isFinite); if (p.length < 6) return []; return pathSubs('M' + p.join(' ') + 'Z'); }
  return [];
}
const r2 = (v) => Math.round(v * 100) / 100;
const subsToD = (subs, m) => subs.map((s) => `M ${ap(m, ...s.start).map(r2).join(' ')} ` + s.segs.map((g) => (g[0] === 'L' ? `L ${ap(m, g[1], g[2]).map(r2).join(' ')}` : `C ${[...ap(m, g[1], g[2]), ...ap(m, g[3], g[4]), ...ap(m, g[5], g[6])].map(r2).join(' ')}`)).join(' ') + ' Z').join(' ');

export function importSvg(src) {
  const warnings = []; let s = String(src || '');
  if (s.length > 3e6) throw new Error('The file is too big (over 3 MB).');
  s = s.replace(/<!--[\s\S]*?-->/g, '').replace(/<\?xml[\s\S]*?\?>/g, '').replace(/<!DOCTYPE[\s\S]*?>/gi, '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  const root = /<svg\b([^>]*)>/i.exec(s); if (!root) throw new Error('This is not an SVG file.');
  const ra = attrsOf(root[1]);
  let vb = (ra.viewBox || ra.viewbox || '').split(/[\s,]+/).map(Number);
  if (vb.length !== 4 || vb.some((v) => !Number.isFinite(v)) || !(vb[2] > 0 && vb[3] > 0)) { const w = num(ra.width, 0), h = num(ra.height, 0); if (!(w > 0 && h > 0)) throw new Error('The SVG has no size (no viewBox, width or height).'); vb = [0, 0, w, h]; }
  // CSS classes and gradients
  const cls = {};
  for (const st of s.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)) for (const rule of st[1].matchAll(/([^{}]+)\{([^}]*)\}/g)) { const decl = styleOf(rule[2]); for (const sel of rule[1].split(',')) { const m = /^\s*\.([\w-]+)\s*$/.exec(sel); if (m) cls[m[1]] = { ...(cls[m[1]] || {}), ...decl }; } }
  const grads = {}, gradSrc = {};
  for (const g of s.matchAll(/<(linearGradient|radialGradient)\b([^>]*?)(\/>|>([\s\S]*?)<\/\1>)/gi)) {
    const a = attrsOf(g[2]); if (!a.id) continue; const stops = [...String(g[4] || '').matchAll(/<stop\b([^>]*)>/gi)].map((x) => { const sa = attrsOf(x[1]), ss = { ...(sa.class ? cls[sa.class] || {} : {}), ...styleOf(sa.style) }; return colour(ss['stop-color'] || sa['stop-color'] || '#000', {}); }).filter(Boolean);
    if (stops.length) { const avg = [1, 3, 5].map((k) => stops.reduce((t, c) => t + parseInt(c.hex.slice(k, k + 2), 16), 0) / stops.length); grads[a.id] = '#' + avg.map(hex2).join(''); }
    const href = a['xlink:href'] || a.href; if (href?.startsWith('#')) gradSrc[a.id] = href.slice(1);
  }
  for (const [id, from] of Object.entries(gradSrc)) if (!grads[id] && grads[from]) grads[id] = grads[from];
  if (Object.keys(grads).length) warnings.push('Gradients were turned into their average solid colour.');
  // elements by id for <use>
  const byId = {};
  for (const m of s.matchAll(/<(path|rect|circle|ellipse|polygon|polyline|g|symbol)\b([^>]*?\bid\s*=\s*["']([^"']+)["'][^>]*?)(\/?)>/gi)) byId[m[3]] = m.index;
  // walk the tags
  const body = s.slice(root.index + root[0].length);
  const SKIP = /^(defs|clipPath|mask|pattern|symbol|metadata|title|desc|style|script|foreignObject|linearGradient|radialGradient|filter|marker|text|switch)$/i;
  const stack = [{ m: I, fill: { hex: '#000000', alpha: 1 }, op: 1, fillOp: 1, hidden: false }];
  const out = []; let skipDepth = 0, skipTag = null, strokeOnly = 0, dropped = new Set(), images = 0;
  const re = /<(\/?)([\w:-]+)([^>]*?)(\/?)>/g; let t;
  const emitShape = (tag, a, ctx) => {
    if (ctx.hidden) return;
    const subs = shapeSubs(tag, a); if (!subs.length) return;
    if (ctx.fill === null) { if (ctx.stroke) strokeOnly++; return; }
    const d = subsToD(subs, ctx.m); const op = ctx.op * ctx.fillOp * (ctx.fill.alpha ?? 1);
    if (op <= 0.003) return;
    out.push(`<path d="${d}" fill="${ctx.fill.hex}"${op < 0.999 ? ` opacity="${r2(op)}"` : ''}/>`);
  };
  const ctxFor = (top, a) => {
    const st = { ...(a.class ? String(a.class).split(/\s+/).reduce((o, c) => ({ ...o, ...(cls[c] || {}) }), {}) : {}), ...styleOf(a.style) };
    const get = (k) => st[k] ?? a[k];
    const fillV = colour(get('fill'), grads), strokeV = colour(get('stroke'), grads);
    return { m: mul(top.m, transform(a.transform)), fill: fillV === undefined ? top.fill : fillV, stroke: strokeV === undefined ? top.stroke : strokeV,
      op: top.op * num(get('opacity'), 1), fillOp: (get('fill-opacity') != null ? num(get('fill-opacity'), 1) : top.fillOp),
      hidden: top.hidden || get('display') === 'none' || get('visibility') === 'hidden' };
  };
  while ((t = re.exec(body))) {
    const [, close, rawTag, attrStr, self] = t; const tag = rawTag.replace(/^svg:/, '');
    if (skipDepth) { if (tag === skipTag) { if (close) skipDepth--; else if (!self) skipDepth++; } continue; }
    if (close) { if (tag === 'g' || tag === 'a' || tag === 'svg') stack.pop(); continue; }
    if (SKIP.test(tag)) { if (/^(text|foreignObject)$/i.test(tag)) dropped.add(tag); if (!self) { skipDepth = 1; skipTag = tag; } continue; }
    const a = attrsOf(attrStr), top = stack.at(-1);
    if (tag === 'g' || tag === 'a' || tag === 'svg') { const c = ctxFor(top, a); if (tag === 'svg') c.m = mul(c.m, [1, 0, 0, 1, num(a.x), num(a.y)]); if (!self) stack.push(c); continue; }
    if (tag === 'image') { images++; continue; }
    if (tag === 'line') { strokeOnly++; continue; }
    if (tag === 'use') {
      const href = (a['xlink:href'] || a.href || '').replace(/^#/, ''); const at = byId[href];
      if (at == null) continue;
      const ref = /<(\w+)\b([^>]*?)(\/?)>/.exec(s.slice(at)); if (!ref) continue;
      const c = ctxFor(ctxFor(top, { ...a, transform: `${a.transform || ''} translate(${num(a.x)} ${num(a.y)})` }), attrsOf(ref[2]));
      if (/^(path|rect|circle|ellipse|polygon|polyline)$/.test(ref[1])) emitShape(ref[1], attrsOf(ref[2]), c); else dropped.add('use of a group');
      continue;
    }
    if (/^(path|rect|circle|ellipse|polygon|polyline)$/.test(tag)) { emitShape(tag, a, ctxFor(top, a)); continue; }
  }
  if (strokeOnly) warnings.push(`${strokeOnly} outline-only line(s) were left out: the renderer draws filled shapes, not strokes.`);
  if (images) warnings.push(`${images} embedded photo(s) were left out: only vector shapes are used.`);
  if (dropped.size) warnings.push(`Left out: ${[...dropped].join(', ')} (not supported in videos).`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb.map(r2).join(' ')}">\n${out.join('\n')}\n</svg>`;
  const c = compileSvg(svg);
  if (!c.shapes.length) throw new Error('No filled shapes found. Outline-only (stroke) icons cannot be drawn; use a filled version of the icon.');
  if (c.shapes.length > 600) warnings.push(`${c.shapes.length} shapes: very detailed drawings make renders slower.`);
  return { svg, shapes: c.shapes.length, warnings };
}
