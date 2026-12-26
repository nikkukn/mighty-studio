// Minimal SVG reader for original Mighty Mistakes artwork, converted to libass vector drawings.
// Supported: <svg viewBox>, <g transform>, <path d>, <rect rx>, <circle>, <ellipse>, <polygon>, <text>.
// Path commands: M L H V C S Q T Z (absolute and relative). Arcs are not supported (author with curves).
// Transforms: translate() and scale() only. Fill only (no strokes): outlines are drawn as filled rings.

const K = 0.5522847498; // cubic Bezier circle constant

function parseAttrs(s) {
  const a = {};
  for (const m of s.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)) a[m[1]] = m[2];
  return a;
}

function parseTransform(t = '') {
  let m = [1, 0, 0, 1, 0, 0]; // a b c d e f  (x' = a x + c y + e)
  for (const f of t.matchAll(/(translate|scale)\(([^)]*)\)/g)) {
    const v = f[2].split(/[\s,]+/).filter(Boolean).map(Number);
    const n = f[1] === 'translate' ? [1, 0, 0, 1, v[0] || 0, v[1] || 0] : [v[0], 0, 0, v[1] ?? v[0], 0, 0];
    m = mul(m, n);
  }
  return m;
}
const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
const apply = (m, [x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

// Returns subpaths: [{ start:[x,y], segs:[{t:'L',p:[x,y]} | {t:'C',c1,c2,p}] }]
export function parsePath(d) {
  const toks = String(d).match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?/g) || [];
  const subs = []; let cur = null; let i = 0; let cmd = null;
  let x = 0, y = 0, sx = 0, sy = 0, lc = null, lq = null;
  const num = () => { const v = Number(toks[i++]); if (Number.isNaN(v)) throw new Error('Bad path number near ' + toks[i - 1]); return v; };
  while (i < toks.length) {
    if (/[a-zA-Z]/.test(toks[i])) cmd = toks[i++];
    if (!cmd) throw new Error('Path must start with a command');
    const rel = cmd === cmd.toLowerCase(); const C = cmd.toUpperCase();
    if (C === 'A') throw new Error('Arc commands are not supported; use curves');
    if (C === 'Z') { if (cur) { x = sx; y = sy; } cur = null; lc = lq = null; continue; }
    if (C === 'M') {
      const nx = num() + (rel ? x : 0), ny = num() + (rel ? y : 0);
      x = sx = nx; y = sy = ny; cur = { start: [x, y], segs: [] }; subs.push(cur);
      cmd = rel ? 'l' : 'L'; lc = lq = null; continue;
    }
    if (!cur) { cur = { start: [x, y], segs: [] }; subs.push(cur); }
    if (C === 'L' || C === 'H' || C === 'V') {
      let nx = x, ny = y;
      if (C === 'L') { nx = num() + (rel ? x : 0); ny = num() + (rel ? y : 0); }
      if (C === 'H') nx = num() + (rel ? x : 0);
      if (C === 'V') ny = num() + (rel ? y : 0);
      cur.segs.push({ t: 'L', p: [nx, ny] }); x = nx; y = ny; lc = lq = null;
    } else if (C === 'C' || C === 'S') {
      let c1;
      if (C === 'C') c1 = [num() + (rel ? x : 0), num() + (rel ? y : 0)];
      else c1 = lc ? [2 * x - lc[0], 2 * y - lc[1]] : [x, y];
      const c2 = [num() + (rel ? x : 0), num() + (rel ? y : 0)];
      const p = [num() + (rel ? x : 0), num() + (rel ? y : 0)];
      cur.segs.push({ t: 'C', c1, c2, p }); lc = c2; lq = null; [x, y] = p;
    } else if (C === 'Q' || C === 'T') {
      let q;
      if (C === 'Q') q = [num() + (rel ? x : 0), num() + (rel ? y : 0)];
      else q = lq ? [2 * x - lq[0], 2 * y - lq[1]] : [x, y];
      const p = [num() + (rel ? x : 0), num() + (rel ? y : 0)];
      const c1 = [x + (2 / 3) * (q[0] - x), y + (2 / 3) * (q[1] - y)];
      const c2 = [p[0] + (2 / 3) * (q[0] - p[0]), p[1] + (2 / 3) * (q[1] - p[1])];
      cur.segs.push({ t: 'C', c1, c2, p }); lq = q; lc = null; [x, y] = p;
    } else throw new Error('Unsupported path command ' + cmd);
  }
  return subs.filter((s) => s.segs.length);
}

export function ellipsePath(cx, cy, rx, ry, reverse = false) {
  const kx = rx * K, ky = ry * K;
  const pts = reverse
    ? `M ${cx + rx} ${cy} C ${cx + rx} ${cy - ky} ${cx + kx} ${cy - ry} ${cx} ${cy - ry} C ${cx - kx} ${cy - ry} ${cx - rx} ${cy - ky} ${cx - rx} ${cy} C ${cx - rx} ${cy + ky} ${cx - kx} ${cy + ry} ${cx} ${cy + ry} C ${cx + kx} ${cy + ry} ${cx + rx} ${cy + ky} ${cx + rx} ${cy} Z`
    : `M ${cx + rx} ${cy} C ${cx + rx} ${cy + ky} ${cx + kx} ${cy + ry} ${cx} ${cy + ry} C ${cx - kx} ${cy + ry} ${cx - rx} ${cy + ky} ${cx - rx} ${cy} C ${cx - rx} ${cy - ky} ${cx - kx} ${cy - ry} ${cx} ${cy - ry} C ${cx + kx} ${cy - ry} ${cx + rx} ${cy - ky} ${cx + rx} ${cy} Z`;
  return pts;
}

export function rectPath(x, y, w, h, r = 0) {
  if (!r) return `M ${x} ${y} L ${x + w} ${y} L ${x + w} ${y + h} L ${x} ${y + h} Z`;
  r = Math.min(r, w / 2, h / 2); const k = r * (1 - K);
  return `M ${x + r} ${y} L ${x + w - r} ${y} C ${x + w - k} ${y} ${x + w} ${y + k} ${x + w} ${y + r} L ${x + w} ${y + h - r} `
    + `C ${x + w} ${y + h - k} ${x + w - k} ${y + h} ${x + w - r} ${y + h} L ${x + r} ${y + h} C ${x + k} ${y + h} ${x} ${y + h - k} ${x} ${y + h - r} `
    + `L ${x} ${y + r} C ${x} ${y + k} ${x + k} ${y} ${x + r} ${y} Z`;
}

const COLOR = { black: '#000000', white: '#ffffff', none: null };
function normColor(c) {
  if (c == null) return '#000000';
  c = c.trim().toLowerCase();
  if (c in COLOR) return COLOR[c];
  if (/^#[0-9a-f]{3}$/.test(c)) return '#' + c.slice(1).split('').map((h) => h + h).join('');
  if (/^#[0-9a-f]{6}$/.test(c)) return c;
  throw new Error('Unsupported colour ' + c);
}

// Parses SVG markup into { viewBox, shapes:[{id,fill,opacity,subs}], texts:[...] } in viewBox units.
export function parseSvg(src) {
  const svgTag = String(src).match(/<svg\b([^>]*)>/);
  if (!svgTag) throw new Error('Not an SVG');
  const vb = (parseAttrs(svgTag[1]).viewBox || '0 0 100 100').split(/[\s,]+/).map(Number);
  const shapes = [], texts = [];
  const stack = [{ m: [1, 0, 0, 1, 0, 0], fill: '#000000', opacity: 1 }];
  const body = String(src).slice(svgTag.index + svgTag[0].length);
  const re = /<(\/?)(\w+)([^>]*?)(\/?)>([^<]*)/g;
  let m;
  while ((m = re.exec(body))) {
    const [, close, tag, attrStr, selfClose, after] = m;
    if (tag === 'svg' || tag === 'defs' || tag === 'title' || tag === 'desc') continue;
    const top = stack.at(-1);
    if (close) { if (tag === 'g') stack.pop(); continue; }
    const a = parseAttrs(attrStr);
    const ctx = {
      m: mul(top.m, parseTransform(a.transform)),
      fill: a.fill !== undefined ? normColor(a.fill) : top.fill,
      opacity: top.opacity * (a.opacity !== undefined ? Number(a.opacity) : 1) * (a['fill-opacity'] !== undefined ? Number(a['fill-opacity']) : 1),
    };
    if (tag === 'g') { if (!selfClose) stack.push(ctx); continue; }
    let d = null;
    if (tag === 'path') d = a.d;
    else if (tag === 'rect') d = rectPath(+a.x || 0, +a.y || 0, +a.width, +a.height, +(a.rx || 0));
    else if (tag === 'circle') d = ellipsePath(+a.cx || 0, +a.cy || 0, +a.r, +a.r, a['data-hole'] === 'true');
    else if (tag === 'ellipse') d = ellipsePath(+a.cx || 0, +a.cy || 0, +a.rx, +a.ry, a['data-hole'] === 'true');
    else if (tag === 'polygon') {
      const p = a.points.trim().split(/[\s,]+/).map(Number);
      d = 'M ' + p.slice(0, 2).join(' ') + ' ' + p.slice(2).reduce((s, v, j) => s + (j % 2 ? ' ' + v : ' L ' + v), '') + ' Z';
    } else if (tag === 'text') {
      const [x, y] = apply(ctx.m, [+a.x || 0, +a.y || 0]);
      texts.push({ id: a.id || null, x, y, size: (+a['font-size'] || 10) * ctx.m[0], fill: ctx.fill, opacity: ctx.opacity,
        anchor: a['text-anchor'] || 'start', text: after.trim() });
      continue;
    } else continue;
    if (!ctx.fill) continue; // fill="none": nothing to draw
    const subs = parsePath(d).map((s) => ({
      start: apply(ctx.m, s.start),
      segs: s.segs.map((g) => (g.t === 'L' ? { t: 'L', p: apply(ctx.m, g.p) } : { t: 'C', c1: apply(ctx.m, g.c1), c2: apply(ctx.m, g.c2), p: apply(ctx.m, g.p) })),
    }));
    shapes.push({ id: a.id || null, fill: ctx.fill, opacity: ctx.opacity, subs });
  }
  return { viewBox: { x: vb[0], y: vb[1], w: vb[2], h: vb[3] }, shapes, texts };
}

export function bbox(subs) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = ([x, y]) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); };
  for (const s of subs) { add(s.start); for (const g of s.segs) { if (g.t === 'C') { add(g.c1); add(g.c2); } add(g.p); } }
  return { x0, y0, x1, y1 };
}

// Signed area of a subpath polygon (control points ignored): >0 clockwise in screen coordinates.
export function signedArea(sub) {
  const pts = [sub.start, ...sub.segs.map((g) => g.p)];
  let a = 0;
  for (let i = 0; i < pts.length; i++) { const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length]; a += x1 * y2 - x2 * y1; }
  return a / 2;
}

// libass drawing string (\p4 => coordinates in 1/8 units), translated so the bbox starts at 0,0.
export function toAssDrawing(subs, origin) {
  const f = (v, o) => Math.round((v - o) * 8);
  const P = ([x, y]) => `${f(x, origin.x0)} ${f(y, origin.y0)}`;
  return subs.map((s) => `m ${P(s.start)} ` + s.segs.map((g) => (g.t === 'L' ? `l ${P(g.p)}` : `b ${P(g.c1)} ${P(g.c2)} ${P(g.p)}`)).join(' ')).join(' ');
}

export function assColor(hex) {
  const h = hex.replace('#', '');
  return `&H${h.slice(4, 6)}${h.slice(2, 4)}${h.slice(0, 2)}&`.toUpperCase();
}
export const assAlpha = (opacity) => `&H${Math.round((1 - Math.max(0, Math.min(1, opacity))) * 255).toString(16).padStart(2, '0').toUpperCase()}&`;

// Prepares an SVG for animation: each shape gets its drawing string and local offset.
export function compileSvg(src) {
  const svg = parseSvg(src);
  const shapes = svg.shapes.map((s) => {
    const b = bbox(s.subs);
    return { id: s.id, fill: s.fill, opacity: s.opacity, drawing: toAssDrawing(s.subs, b), x0: b.x0, y0: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0 };
  });
  return { viewBox: svg.viewBox, shapes, texts: svg.texts };
}
