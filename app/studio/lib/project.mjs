// Studio project format, Mighty Mistakes import/export, and time resolution shared by the server and renderer.
// A studio project keeps every layer in absolute video pixels, so the board, the renderer and an export agree.
//
// {
//   studio: 1, title, video: { width, height, fps },
//   timing: 'narration' | 'manual', voice, speed, music: 'pad' | 'arc' | 'none', turnScene,
//   captions: { on, y, size, highlight }, watermark: { on, text }, background: { type: 'solid'|'gradient', color, from, to, angle },
//   audio: { ...optional Mighty Mistakes emotional audio block (pitch, cues, voice) },
//   source: { mm: '2026-...json' },
//   scenes: [{ id, label, narration, duration, transition, camera, background|null, layers: [
//     { id, kind: 'svg', svg, x, y, w, rot, alpha, colors: { '#old': '#new' }, enter, exit, loop, keys, sfx, name },
//     { id, kind: 'text', text, x, y, size, color, box, pad, outline, enter, exit, loop, keys, sfx },
//     { id, kind: 'symbol', symbol: { kind, opts, color }, x, y, w, ... } ] }]
// }
// Layer order in the array is the stacking order (last drawn on top).
export const PRESETS = {
  vertical: { width: 1080, height: 1920, label: 'Vertical 9:16 (Shorts, Reels)' },
  landscape: { width: 1920, height: 1080, label: 'Landscape 16:9 (YouTube)' },
  square: { width: 1080, height: 1080, label: 'Square 1:1' },
};
export const SLUG = /^[a-z0-9][a-z0-9-]{0,80}$/;
export const uid = (p = 'l') => p + Math.random().toString(36).slice(2, 8);

export function defaults(p = {}) {
  const video = { width: 1080, height: 1920, fps: 30, ...(p.video || {}) };
  const vert = video.height > video.width;
  const language = p.language || (/^h[fm]_/.test(p.voice || '') ? 'hi' : 'en');
  return {
    studio: 1, title: 'Untitled', timing: 'narration', music: 'pad',
    ...p, language, voice: p.voice || (language === 'hi' ? 'piper:hi_IN-rohan-medium' : 'af_heart'), speed: p.speed ?? 1.0, video,
    captions: { on: true, y: Math.round(video.height * (vert ? 0.68 : 0.86)), size: Math.round(74 * Math.min(video.width, video.height) / 1080), ...(p.captions || {}) },
    watermark: { on: false, text: 'MIGHTY MISTAKES', ...(p.watermark || {}) },
    background: { type: 'gradient', from: '#1e1e23', to: '#0a0a0c', ...(p.background || {}) },
    scenes: (p.scenes || []).map((s, i) => ({ id: s.id || uid('s'), label: '', narration: '', duration: 4, transition: i ? 'fade' : null, camera: null, background: null, ...s, layers: (s.layers || []).map((l) => ({ id: l.id || uid(), alpha: 1, rot: 0, ...l })) })),
  };
}

// Splits "\n" or "\\N" headline text into lines for libass.
export const assLines = (t) => String(t).replace(/\r/g, '').split(/\n|\\N/).join('\\N');

function wrapWords(s, n, max = 4) {
  const lines = [''];
  for (const w of String(s).split(/\s+/).filter(Boolean)) {
    if ((lines.at(-1) + ' ' + w).trim().length > n && lines.at(-1)) lines.push(w); else lines[lines.length - 1] = (lines.at(-1) + ' ' + w).trim();
  }
  return lines.slice(0, max);
}

const addAt = (at, d) => (at == null ? d : typeof at === 'number' ? at + d : { ...at, offset: (at.offset ?? -0.05) + d });

// Expands a render-v3 storyboard visual (layers, compare, diagram) into absolute layers, exactly as lib/v3/scenes.mjs places them.
function expandVisual(V, ART_Y = 870) {
  if (!V) return [];
  const mk = (L, i, dx = 0, dy = 0) => {
    const { layer, ...rest } = L;
    const base = { ...rest, id: L.id ? `${L.id}-${i}` : uid(), x: (L.x ?? 540) + dx, y: (L.y ?? ART_Y) + dy, z: layer ?? i };
    if (L.svg) return { ...base, kind: 'svg', w: L.w ?? 300 };
    if (L.symbol) return { ...base, kind: 'symbol', w: L.w ?? 160 };
    return { ...base, kind: 'text', size: L.size ?? 56 };
  };
  let out = [];
  if (V.type === 'layers' || V.type === 'footage') out = (V.layers || (V.fallback ? expandVisual(V.fallback) : [])).map((L, i) => (L.kind ? L : mk(L, i)));
  else if (V.type === 'diagram') {
    const n = V.items.length, cols = V.cols ?? 3, size = V.size ?? 170, top = V.top ?? 700, rowGap = V.rowGap ?? 270, colGap = V.colGap ?? 300;
    V.items.forEach((it, i) => {
      const r = Math.floor(i / cols), c = i % cols, inRow = Math.min(cols, n - r * cols);
      const x = 540 + (c - (inRow - 1) / 2) * colGap, y = top + r * rowGap;
      const at = it.at ?? 0.3 + i * 0.35;
      out.push(mk({ symbol: it.symbol, svg: it.svg, x, y, w: size, enter: { type: 'pop', at, dur: 0.4 }, sfx: 'tick', layer: 2 }, i));
      out.push(mk({ text: it.label, x, y: y + size * 0.62 + 34, size: 42, color: it.color || '#ffce00', enter: { type: 'fade', at: addAt(at, 0.12), dur: 0.3 }, layer: 3 }, 100 + i));
    });
    out.push(...(V.layers || []).map((L, i) => mk({ ...L, layer: 50 + i }, 50 + i)));
  } else if (V.type === 'compare') {
    const reveal = V.revealAt ?? 1.2;
    [['left', 285, 0.15], ['right', 795, reveal]].forEach(([k, cx, at]) => {
      const S = V[k];
      out.push({ id: uid('p'), kind: 'svg', svg: 'st-panel', x: cx, y: ART_Y + 20, w: 470, z: 0, enter: { type: k === 'left' ? 'fade' : 'draw', at, dur: 0.5 } });
      out.push({ id: uid('t'), kind: 'text', text: S.title, x: cx, y: ART_Y - 255, size: 44, color: k === 'left' ? '#c9c9cf' : '#ffce00', z: 4, enter: { type: 'fade', at, dur: 0.3 } });
      S.layers.forEach((L, i) => out.push(mk({ ...L, enter: L.enter || { type: 'pop', at: addAt(at, 0.15 + i * 0.12), dur: 0.4 }, layer: 2 + (L.layer ?? i) }, i, cx - 540)));
    });
    out.push({ id: uid('d'), kind: 'svg', svg: 'st-divider', x: 540, y: ART_Y + 20, w: 8, z: 6, enter: { type: 'fade', at: reveal, dur: 0.3 } });
  }
  return out;
}

// Mighty Mistakes script (render-v3 JSON) -> studio project (1080x1920, narration timing).
export function fromMM(video, file) {
  const SB = video.v3?.storyboard || [];
  const v4 = video.style === 'v4';
  const scenes = video.scenes.map((s, i) => {
    const sb = SB[i] || {};
    const layers = expandVisual(sb.visual).concat((sb.overlays || []).map((o, j) => ({ ...expandVisual({ type: 'layers', layers: [o] })[0], z: 20 + j })));
    if (!v4) {
      const head = wrapWords(sb.hookText || s[1], 16, 3);
      layers.push({ id: 'chip', kind: 'text', text: s[0], size: 44, color: '#101012', box: '#ffce00', pad: 12, x: 540, y: 330, z: 30, enter: i ? { type: 'fade', at: 0.05, dur: 0.3 } : null, role: 'label' });
      layers.push({ id: 'head', kind: 'text', text: head.join('\n'), size: 74, color: '#ffffff', outline: 6, x: 540, y: 395 + head.length * 44, z: 31, enter: i ? { type: 'slide-up', at: 0.1, dur: 0.45 } : null, role: 'headline' });
    } else if (i === 0 && sb.hookText) {
      const lines = wrapWords(sb.hookText, 14, 3);
      layers.push({ id: 'head', kind: 'text', text: lines.join('\n'), size: 96, color: '#ffffff', outline: 8, x: 540, y: 330 + lines.length * 56, z: 31, role: 'headline' });
    }
    layers.sort((a, b) => (a.z ?? 0) - (b.z ?? 0));
    return { id: uid('s'), label: s[0], headline: s[1], narration: s[2], beat: sb.beat, keywords: sb.keywords, note: sb.note, duration: 4,
      transition: i ? sb.transition || 'fade' : null, camera: sb.camera || null, background: null, layers: layers.map(({ z, ...l }) => l) };
  });
  return defaults({ title: video.title, language: 'en', voice: 'am_michael', speed: 1.05, video: { width: 1080, height: 1920, fps: 30 }, timing: 'narration', music: video.audio?.music === 'arc' ? 'arc' : 'pad',
    turnScene: video.audio?.turnScene, audio: video.audio || null, watermark: { on: true, text: 'MIGHTY MISTAKES' }, endCard: !v4, source: { mm: file }, scenes });
}

// Time spec -> scene-local seconds. words: [{w, start}] in global time; sceneStart global.
export const norm = (w) => String(w).toLowerCase().replace(/[०-९]/g, (d) => '०१२३४५६७८९'.indexOf(d)).replace(/[^\p{L}\p{M}\p{N}]/gu, '');
export function resolveAt(at, words, sceneStart, fallback = 0, warn = () => {}) {
  if (at == null) return fallback;
  if (typeof at === 'number') return at;
  if (at.word) {
    const w = words.filter((x) => norm(x.w) === norm(at.word))[at.nth ?? 0];
    if (!w) { warn(`sync word "${at.word}" not spoken`); return fallback + (at.offset ?? 0); }
    return w.start - sceneStart + (at.offset ?? -0.05);
  }
  return fallback;
}

// Evenly estimated word times for a scene without real speech timing (manual mode and the board preview).
export function estimateWords(text, start, end) {
  const ws = String(text || '').split(/\s+/).filter(Boolean);
  if (!ws.length) return [];
  const a = start + 0.25, b = Math.max(a + 0.3, end - 0.4), wt = ws.map((w) => Math.max(2, w.replace(/[^\p{L}\p{M}\p{N}]/gu, '').length) + 1), tot = wt.reduce((x, y) => x + y, 0);
  let t = a; return ws.map((w, i) => { const d = (b - a) * wt[i] / tot; const o = { w, start: t, end: t + d }; t += d; return o; });
}

// Distinct fill colours of an SVG source, for the colour inspector and recolouring.
export function svgColors(src) {
  return [...new Set([...String(src).matchAll(/fill\s*=\s*"(#[0-9a-fA-F]{3,6})"/g)].map((m) => expandHex(m[1])))];
}
export const expandHex = (c) => { c = c.toLowerCase(); return /^#[0-9a-f]{3}$/.test(c) ? '#' + [...c.slice(1)].map((h) => h + h).join('') : c; };
export function recolorSource(src, colors = {}) {
  if (!colors || !Object.keys(colors).length) return src;
  return String(src).replace(/fill\s*=\s*"(#[0-9a-fA-F]{3,6})"/g, (m, c) => { const n = colors[expandHex(c)]; return n ? `fill="${n}"` : m; });
}

// Background SVG (solid or banded gradient) at any size; used by the MM export.
export function backgroundSvg(bg, w, h) {
  if (!bg || bg.type === 'solid') return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><rect x="0" y="0" width="${w}" height="${h}" fill="${bg?.color || '#15151a'}"/></svg>`;
  const n = 32, rows = [];
  for (let i = 0; i < n; i++) rows.push(`<rect x="0" y="${(h * i / n).toFixed(1)}" width="${w}" height="${(h / n + 1).toFixed(1)}" fill="${mix(bg.from, bg.to, i / (n - 1))}"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">${rows.join('')}</svg>`;
}
export function mix(a, b, t) {
  const p = (c) => [1, 3, 5].map((i) => parseInt(expandHex(c).slice(i, i + 2), 16));
  const A = p(a || '#000000'), B = p(b || '#000000');
  return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('');
}

// ---------------------------------------------------------------------------------------------
// Two-person scripts (debate, interview, question and answer). One line per turn:
//   Q: ...   A: ...        सवाल: ...   जवाब: ...        P1: ...   P2: ...        Riya: ...   Aman: ...        [Riya] ...
// Optional headline after the tag:  Q: Headline | What she says
// The first two different tags become speaker 1 and speaker 2. A line without a tag continues the same speaker;
// if no line has a tag at all, the lines simply alternate between the two speakers.
const TAG = /^\s*(?:\[([^\]\n]{1,24})\]\s*[:：\-–—]?|([^:：|\n]{1,24}?)\s*[:：])\s*(.*)$/u;
const FRIENDLY = { q: ['Question', 'सवाल'], a: ['Answer', 'जवाब'], question: ['Question', 'सवाल'], answer: ['Answer', 'जवाब'], p1: ['Person 1', 'व्यक्ति 1'], p2: ['Person 2', 'व्यक्ति 2'] };
const isTag = (t) => { const s = t.trim(); return s && s.split(/\s+/).length <= 3 && !/^\d+$/.test(s) && !/[।.?!,]/.test(s) && /[\p{L}]/u.test(s); };
export function parseDialogue(text, lang = 'en') {
  const raw = String(text || '').split('\n').map((x) => x.replace(/^\s*(?:[•●▪◦*\-–—]+|\(?\d{1,2}[.)]|[०-९]{1,2}[.)])\s+/, '').trim()).filter((x) => x && /[\p{L}\p{N}]/u.test(x));
  const tags = [], warnings = [], lines = [];
  const tagged = raw.map((x) => { const m = TAG.exec(x); const name = m ? (m[1] ?? m[2]) : null; return name && isTag(name) && m[3].trim() ? { tag: name.trim(), body: m[3].trim(), line: x } : { tag: null, body: x, line: x }; });
  const anyTag = tagged.some((t) => t.tag);
  let prev = -1;
  for (const t of tagged) {
    let sp;
    if (!anyTag) sp = prev === 0 ? 1 : 0;
    else if (!t.tag) sp = prev < 0 ? 0 : prev;
    else {
      const key = t.tag.toLowerCase();
      let i = tags.findIndex((x) => x.toLowerCase() === key);
      if (i < 0 && tags.length < 2) { tags.push(t.tag); i = tags.length - 1; }
      if (i < 0) { warnings.push(`"${t.tag}:" is not one of the two speakers (${tags.join(', ')}), so that line is read as written by the same speaker`); t.body = t.line; i = prev < 0 ? 0 : prev; }
      sp = i;
    }
    const parts = t.body.split('|').map((y) => y.trim()).filter(Boolean);
    lines.push({ speaker: sp, ...(parts.length >= 2 ? { headline: parts[0], narration: parts.slice(1).join(' ') } : { narration: parts[0] }) });
    prev = sp;
  }
  const hi = lang === 'hi' ? 1 : 0;
  const names = [0, 1].map((i) => { const t = tags[i]; if (!t) return anyTag ? (hi ? `व्यक्ति ${i + 1}` : `Person ${i + 1}`) : (hi ? ['सवाल', 'जवाब'][i] : ['Question', 'Answer'][i]); return FRIENDLY[t.toLowerCase()]?.[hi] || t; });
  return { lines, names, tagged: anyTag, warnings };
}
// Looks like a two-person script: at least two lines that start with two different short "Name:" tags.
export function looksLikeDialogue(text) { const r = parseDialogue(text); return r.tagged && new Set(r.lines.map((l) => l.speaker)).size === 2 && r.lines.length >= 2; }

// ---------------------------------------------------------------------------------------------
// Moving background templates. Each one is a sky gradient plus a few drawings (st-bg-*) that drift, float or twinkle.
// Sizes follow the frame, so the same template fits vertical, square and landscape videos.
// band(): a wide 6:1 strip anchored at the bottom, wide enough to drift without showing its edges.
const band = (W, H, frac) => { const w = Math.max(W * 1.25, H * frac * 6), h = w / 6; return { w, h, vis: Math.min(h, H * frac) }; };
// Centre y so that only the top `vis` pixels of the strip show (in landscape the strips are taller than needed; the rest sits below the frame).
const bottom = (H, b, lift = 0) => H - b.vis + b.h / 2 + lift * (b.vis / b.h);
export const BACKGROUNDS = {
  plain: { label: 'Plain colour', sky: null, layers: () => [] },
  space: { label: 'Space', sky: ['#0b0f2a', '#03040c'], layers: (W, H) => { const m = Math.max(W, H) * 1.05; return [
    { svg: 'st-bg-stars-a', x: W / 2, y: H / 2, w: m, loop: { type: 'twinkle', period: 3.2, depth: 0.55 } },
    { svg: 'st-bg-stars-b', x: W / 2, y: H / 2, w: m * 0.9, loop: { type: 'twinkle', period: 2.3, depth: 0.7, phase: 1.7 } },
    { svg: 'st-bg-planet', x: W > H ? W * 0.06 : W * 0.12, y: W > H ? H * 0.22 : H * 0.95, w: Math.min(W, H) * (W > H ? 0.2 : 0.3), alpha: 0.9, loop: { type: 'float', amp: 18, period: 14 } },
    { svg: 'st-bg-moon', x: W * 0.92, y: H * 0.07, w: Math.min(W, H) * 0.11, alpha: 0.85, loop: { type: 'float', amp: 10, period: 11, phase: 2 } }]; } },
  sea: { label: 'Sea', sky: ['#0d2c4f', '#164b7a'], layers: (W, H) => { const b = band(W, H, 0.34); return [
    { svg: 'st-bg-moon', x: W * 0.92, y: H * 0.07, w: Math.min(W, H) * 0.11, alpha: 0.8 },
    { svg: 'st-bg-wave-back', x: W / 2, y: bottom(H, b, -b.h * 0.16), w: b.w, loop: { type: 'drift', amp: 50, period: 9 } },
    { svg: 'st-bg-wave-mid', x: W / 2, y: bottom(H, b, -b.h * 0.05), w: b.w, loop: { type: 'drift', amp: 70, period: 7, phase: 2 } },
    { svg: 'st-bg-wave-front', x: W / 2, y: bottom(H, b, b.h * 0.06), w: b.w, loop: { type: 'drift', amp: 90, period: 5.5, phase: 4 } }]; } },
  desert: { label: 'Desert', sky: ['#3d1f45', '#b5573a'], layers: (W, H) => { const b = band(W, H, 0.32); return [
    { svg: 'st-bg-sun', x: W * 0.7, y: H - b.vis * 0.95, w: Math.min(W, H) * 0.5, loop: { type: 'pulse', amp: 0.03, period: 4 } },
    { svg: 'st-bg-dunes-back', x: W / 2, y: bottom(H, b, -b.h * 0.12), w: b.w, loop: { type: 'drift', amp: 25, period: 16 } },
    { svg: 'st-bg-cactus', x: W * 0.16, y: H - b.vis * 0.55, w: Math.min(W, H) * 0.16 },
    { svg: 'st-bg-dunes-front', x: W / 2, y: bottom(H, b, b.h * 0.05), w: b.w, loop: { type: 'drift', amp: 40, period: 12, phase: 1 } }]; } },
  sky: { label: 'Sky', sky: ['#1d4f91', '#3f86c9'], layers: (W, H) => { const c = Math.min(W, H); return [
    { svg: 'st-bg-sun', x: W * 0.9, y: H * 0.07, w: c * 0.24, alpha: 0.9 },
    { svg: 'st-bg-cloud', x: W * 0.2, y: H * 0.2, w: c * 0.42, alpha: 0.35, loop: { type: 'drift', amp: W * 0.06, period: 18 } },
    { svg: 'st-bg-cloud', x: W * 0.78, y: H * 0.5, w: c * 0.34, alpha: 0.25, loop: { type: 'drift', amp: W * 0.05, period: 15, phase: 2 } },
    { svg: 'st-bg-cloud', x: W * 0.3, y: H * 0.86, w: c * 0.5, alpha: 0.3, loop: { type: 'drift', amp: W * 0.07, period: 21, phase: 4 } }]; } },
  city: { label: 'City night', sky: ['#0d1430', '#2a2350'], layers: (W, H) => { const b = band(W, H, 0.3), m = Math.max(W, H) * 1.05; return [
    { svg: 'st-bg-stars-b', x: W / 2, y: H * 0.35, w: m, alpha: 0.6, loop: { type: 'twinkle', period: 3, depth: 0.5 } },
    { svg: 'st-bg-moon', x: W * 0.92, y: H * 0.07, w: Math.min(W, H) * 0.11 },
    { svg: 'st-bg-city-back', x: W / 2, y: bottom(H, b, -b.h * 0.18), w: b.w, loop: { type: 'drift', amp: 20, period: 20 } },
    { svg: 'st-bg-city', x: W / 2, y: bottom(H, b), w: b.w }]; } },
  hills: { label: 'Hills at dusk', sky: ['#1b2a4a', '#7a4a6a'], layers: (W, H) => { const b = band(W, H, 0.3); return [
    { svg: 'st-bg-sun', x: W * 0.3, y: H - b.vis * 0.9, w: Math.min(W, H) * 0.42, alpha: 0.85 },
    { svg: 'st-bg-cloud', x: W * 0.75, y: H * 0.22, w: Math.min(W, H) * 0.36, alpha: 0.18, loop: { type: 'drift', amp: W * 0.05, period: 17 } },
    { svg: 'st-bg-hills-back', x: W / 2, y: bottom(H, b, -b.h * 0.15), w: b.w, loop: { type: 'drift', amp: 20, period: 18 } },
    { svg: 'st-bg-hills-front', x: W / 2, y: bottom(H, b, b.h * 0.04), w: b.w, loop: { type: 'drift', amp: 35, period: 13, phase: 1 } }]; } },
};
// Puts a background template on every scene: replaces earlier template layers (bg: true), keeps everything else.
// 'plain' removes the moving layers and keeps the colours you had.
export function applyBackground(P, name) {
  const T = BACKGROUNDS[name] || BACKGROUNDS.plain, W = P.video.width, H = P.video.height;
  const layers = T.layers(W, H).map((l, k) => ({ id: `bg-${name}-${k}`, kind: 'svg', bg: true, fixed: true, alpha: 1, rot: 0, name: 'background', ...l, x: Math.round(l.x), y: Math.round(l.y), w: Math.round(l.w) }));
  P.bgTemplate = name === 'plain' ? null : name;
  if (T.sky) P.background = { type: 'gradient', from: T.sky[0], to: T.sky[1] };
  for (const sc of P.scenes) {
    sc.layers = [...layers.map((l) => ({ ...l })), ...sc.layers.filter((l) => !l.bg)];
    if (T.sky) sc.background = { type: 'gradient', from: T.sky[0], to: T.sky[1] };
  }
  return P;
}
// Long turns become several scenes (same speaker), so the picture and headline change while someone talks.
// Sentences are grouped to about maxWords words; a turn's own headline stays on its first part.
export function splitTurns(lines, maxWords = 26) {
  const out = [];
  for (const l of lines) {
    const text = String(l.narration || '').trim();
    const words = text.split(/\s+/).filter(Boolean).length;
    if (words <= maxWords + 6) { out.push(l); continue; }
    const sents = text.split(/(?<=[।॥?!.])\s+/).filter(Boolean);
    const parts = []; let cur = [];
    for (const s of sents) { const n = (cur.join(' ') + ' ' + s).trim().split(/\s+/).length; if (cur.length && n > maxWords) { parts.push(cur.join(' ')); cur = [s]; } else cur.push(s); }
    if (cur.length) parts.push(cur.join(' '));
    parts.forEach((p, i) => out.push({ ...l, narration: p, headline: i ? undefined : l.headline, part: i, parts: parts.length }));
  }
  return out;
}
