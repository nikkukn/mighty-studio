// Original drawings of the five basic textile care symbols (ISO 3758 / GINETEX layout), built as
// filled outline rings so they render crisply. Meanings follow the sources cited in the research
// file (GINETEX brochure; Canada Office of Consumer Affairs). The symbols are GINETEX trademarks:
// they are drawn here only to explain what labels mean.

const f = (n) => Math.round(n * 100) / 100;

function offsetPolyline(pts, d, closed) {
  const n = pts.length, out = [];
  const norm = (a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; return [-dy / l, dx / l]; };
  for (let i = 0; i < n; i++) {
    const prev = closed ? pts[(i - 1 + n) % n] : pts[Math.max(0, i - 1)];
    const next = closed ? pts[(i + 1) % n] : pts[Math.min(n - 1, i + 1)];
    const n1 = (closed || i > 0) ? norm(prev, pts[i]) : norm(pts[i], next);
    const n2 = (closed || i < n - 1) ? norm(pts[i], next) : n1;
    let mx = n1[0] + n2[0], my = n1[1] + n2[1];
    const ml = Math.hypot(mx, my) || 1; mx /= ml; my /= ml;
    const cos = mx * n1[0] + my * n1[1];
    const len = Math.max(-3 * Math.abs(d), Math.min(3 * Math.abs(d), d / Math.max(cos, 0.2)));
    out.push([pts[i][0] + mx * len, pts[i][1] + my * len]);
  }
  return out;
}
const poly = (pts) => 'M ' + pts.map((p) => `${f(p[0])} ${f(p[1])}`).join(' L ') + ' Z';

// A thick line along an open polyline, as one closed filled path.
export function ribbon(pts, w) {
  const a = offsetPolyline(pts, w / 2, false), b = offsetPolyline(pts, -w / 2, false).reverse();
  return poly([...a, ...b]);
}
// A thick outline of a closed polygon: outer path plus reversed inner path (nonzero fill leaves a hole).
export function ring(pts, w) {
  const outer = offsetPolyline(pts, w / 2, true), inner = offsetPolyline(pts, -w / 2, true).reverse();
  return poly(outer) + ' ' + poly(inner);
}
export function circleRing(cx, cy, r, w) {
  const pts = (rr, rev) => Array.from({ length: 48 }, (_, i) => { const a = (rev ? -1 : 1) * i / 48 * 2 * Math.PI; return [cx + rr * Math.cos(a), cy + rr * Math.sin(a)]; });
  return poly(pts(r + w / 2, false)) + ' ' + poly(pts(r - w / 2, true));
}
const dot = (cx, cy, r) => `<circle cx="${cx}" cy="${cy}" r="${r}"/>`;
const sample = (p0, c1, c2, p1, n = 10) => Array.from({ length: n + 1 }, (_, i) => {
  const t = i / n, u = 1 - t;
  return [u * u * u * p0[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * p1[0], u * u * u * p0[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * p1[1]];
});

const W = 6; // line weight in viewBox units (viewBox 0 0 100 112)
const cross = () => `<path d="${ribbon([[10, 12], [90, 104]], W)}"/><path d="${ribbon([[90, 12], [10, 104]], W)}"/>`;
const bars = (n) => [0, 1].slice(0, n).map((i) => `<rect x="18" y="${94 + i * 9}" width="64" height="5" rx="2"/>`).join('');

function wash({ temp = null, bars: b = 0, hand = false, cross: x = false } = {}) {
  const tub = ribbon([[12, 34], [22, 86], [78, 86], [88, 34]], W);
  const wave = [];
  for (let i = 0; i < 4; i++) wave.push(...sample([12 + i * 19, 40], [16 + i * 19, 32], [22 + i * 19, 32], [31 + i * 19, 40], 6).slice(i ? 1 : 0));
  let inner = '';
  if (hand) {
    inner = `<path d="M 40 50 L 64 50 C 68 50 70 53 70 57 L 70 66 L 66 66 L 66 74 C 66 77 62 77 62 74 L 62 66 L 58 66 L 58 76 C 58 79 54 79 54 76 L 54 66 L 50 66 L 50 74 C 50 77 46 77 46 74 L 46 66 L 42 66 L 42 70 C 42 73 38 73 38 70 L 38 54 C 38 51 39 50 40 50 Z"/>`;
  } else if (temp != null) inner = `<text x="50" y="72" font-size="27" text-anchor="middle">${temp}</text>`;
  return `<path d="${tub}"/><path d="${ribbon(wave, W - 1)}"/>${inner}${bars(b)}${x ? cross() : ''}`;
}
function bleach({ mode = 'any', cross: x = false } = {}) {
  const tri = [[50, 14], [90, 84], [10, 84]];
  let inner = '';
  if (mode === 'non-chlorine') inner = `<path d="${ribbon([[38, 78], [56, 46]], 5)}"/><path d="${ribbon([[50, 78], [66, 50]], 5)}"/>`;
  return `<path d="${ring(tri, W)}"/>${inner}${x ? cross() : ''}`;
}
function dry({ tumble = true, dots = 0, cross: x = false } = {}) {
  const sq = [[14, 16], [86, 16], [86, 88], [14, 88]];
  let inner = '';
  if (tumble) {
    inner = `<path d="${circleRing(50, 52, 27, W)}"/>`;
    if (dots === 1) inner += dot(50, 52, 5);
    if (dots === 2) inner += dot(41, 52, 5) + dot(59, 52, 5);
  }
  return `<path d="${ring(sq, W)}"/>${inner}${x ? cross() : ''}`;
}
function iron({ dots = 0, cross: x = false } = {}) {
  const body = [[10, 82], [90, 82], [90, 58], ...sample([90, 58], [90, 44], [80, 40], [68, 40], 6).slice(1), [34, 40], ...sample([34, 40], [22, 40], [14, 56], [10, 82], 8).slice(1, -1)];
  const handle = ribbon([[36, 40], [36, 26], [80, 26], [80, 40]], W - 1);
  const d = [[], [[56, 66]], [[46, 66], [64, 66]], [[40, 66], [56, 66], [72, 66]]][dots] || [];
  return `<path d="${ring(body, W)}"/><path d="${handle}"/>${d.map(([cx, cy]) => dot(cx, cy, 4.5)).join('')}${x ? cross() : ''}`;
}
function pro({ letter = 'P', cross: x = false } = {}) {
  return `<path d="${circleRing(50, 52, 36, W)}"/>${letter ? `<text x="50" y="66" font-size="38" text-anchor="middle">${letter}</text>` : ''}${x ? cross() : ''}`;
}

const KINDS = { wash, bleach, dry, iron, pro };

// Returns SVG markup for one care symbol. kind: wash | bleach | dry | iron | pro.
export function careSymbol(kind, opts = {}, color = '#ffffff') {
  if (!KINDS[kind]) throw new Error('Unknown care symbol ' + kind);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 112"><g fill="${color}">${KINDS[kind](opts)}</g></svg>`;
}

// What each variant means, for on-screen labels and QC (wording follows the cited sources).
export function symbolMeaning(kind, o = {}) {
  if (o.cross) return { wash: 'Do not wash', bleach: 'Do not bleach', dry: 'Do not tumble dry', iron: 'Do not iron', pro: 'Do not dry clean' }[kind];
  if (kind === 'wash') return o.hand ? 'Hand wash, max 40 C' : `Max ${o.temp} C` + (o.bars === 1 ? ', mild' : o.bars === 2 ? ', very mild' : '');
  if (kind === 'bleach') return o.mode === 'non-chlorine' ? 'Only non-chlorine bleach' : 'Any bleach';
  if (kind === 'dry') return o.tumble ? (o.dots === 1 ? 'Tumble dry, low heat' : o.dots === 2 ? 'Tumble dry, normal heat' : 'Tumble dry') : 'Drying';
  if (kind === 'iron') return ['Ironing', 'Iron max 110 C', 'Iron max 150 C', 'Iron max 200 C'][o.dots || 0];
  return 'Professional cleaning';
}
