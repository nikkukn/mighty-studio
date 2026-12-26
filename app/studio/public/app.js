// Mighty Studio editor. Everything runs on this computer; the board shows exactly the layers the renderer draws.
import { compileSvg } from '/mod/svg.mjs';
import { evalElement, camera } from '/mod/motion.mjs';
import { careSymbol } from '/mod/symbols.mjs';
import { defaults, uid, estimateWords, svgColors, recolorSource, mix, PRESETS, parseDialogue, looksLikeDialogue, BACKGROUNDS, applyBackground } from '/mod/project.mjs';
import { openMaker } from '/public/maker.js';
import { openResearch, modelOptions } from '/public/research.js';
import { openAISettings } from '/public/ai.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const NS = 'http://www.w3.org/2000/svg';
const api = async (url, opts = {}) => { const r = await fetch(url, { ...opts, headers: { 'content-type': 'application/json' }, body: opts.body && typeof opts.body !== 'string' ? JSON.stringify(opts.body) : opts.body }); const j = await r.json().catch(() => ({})); if (!r.ok) { if (r.status === 404 && url.startsWith('/api/') && (j.error === 'Not found' || !j.error)) throw new Error('The studio server is an older version than this page. Restart it: press Ctrl+C in its Terminal window, start it again, then reload this page.'); throw new Error(j.error || r.statusText); } return j; };
export function toast(msg, err = false, ms = 3200) { const t = $('#toast'); t.textContent = msg; t.className = 'toast' + (err ? ' err' : ''); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.add('hidden'), ms); }
export const modal = { open(html, wide) { $('#modalbody').innerHTML = html; $('#modal .sheet').style.width = wide ? 'min(1180px,96vw)' : ''; $('#modal').classList.remove('hidden'); return $('#modalbody'); }, close() { $('#modal').classList.add('hidden'); $('#modalbody').innerHTML = ''; } };

const STUDIO_BUILD = '2026-12-25 pictures-landscape'; // keep in step with BUILD in server.mjs
let LANGS = { en: { name: 'English', speed: 1, voices: [['af_heart', 'Heart']] }, hi: { name: 'हिन्दी Hindi', speed: 0.96, voices: [['hf_alpha', 'Alpha']] } };
const voiceOptions = (lang, cur) => { const vs = LANGS[lang]?.voices || []; const miss = LANGS[lang]?.missing || []; const has = vs.some(([v]) => v === cur); const first = (vs.find(([v]) => !miss.includes(v)) || vs[0] || [])[0]; return vs.map(([v, label]) => `<option value="${v}" ${(has ? v === cur : v === first) ? 'selected' : ''}>${esc(label)}${miss.includes(v) ? (v.startsWith('parler:') ? ' · setup needed' : ' · download needed') : ''}</option>`).join(''); };
// Two different voices for a two-person script: a female and a male voice that are ready on this computer, when there are.
const pairVoices = (lang) => { const vs = LANGS[lang]?.voices || [], miss = LANGS[lang]?.missing || []; const ok = vs.filter(([v]) => !miss.includes(v)); const pool = ok.length >= 2 ? ok : vs;
  const fem = pool.find(([, l]) => /female|महिला/i.test(l)), male = pool.find(([, l]) => /पुरुष|(^|[^e])male/i.test(l) && !/female/i.test(l)); return [(fem || pool[0] || [])[0], (male || pool.find(([v]) => v !== (fem || pool[0])[0]) || [])[0]]; };
// Little preview swatches for the moving backgrounds (the real drawings move in the video).
const BG_SWATCH = { plain: 'linear-gradient(#2a2a30,#0a0a0c)', space: 'radial-gradient(circle at 75% 80%,#f08a24 0 9%,transparent 10%),radial-gradient(circle at 20% 30%,#fff 0 1%,transparent 2%),radial-gradient(circle at 60% 20%,#fff 0 1%,transparent 2%),linear-gradient(#0b0f2a,#03040c)', sea: 'linear-gradient(#0d2c4f 0 55%,#1b5f8f 55% 70%,#1877b0 70% 85%,#2391c9 85%)', desert: 'radial-gradient(circle at 70% 62%,#ffd94a 0 12%,transparent 13%),linear-gradient(#3d1f45 0 55%,#b5573a 55% 68%,#c96a3b 68% 82%,#e08a4a 82%)', sky: 'radial-gradient(ellipse at 25% 25%,#fff8 0 10%,transparent 11%),radial-gradient(ellipse at 75% 55%,#fff6 0 9%,transparent 10%),linear-gradient(#1d4f91,#3f86c9)', city: 'linear-gradient(#0d1430 0 60%,#232e52 60% 72%,#141c33 72%)', hills: 'radial-gradient(circle at 30% 66%,#ffce00aa 0 10%,transparent 11%),linear-gradient(#1b2a4a 0 58%,#1f5a46 58% 75%,#2e7d5b 75%)' };
const bgCards = (cur) => Object.entries(BACKGROUNDS).map(([k, v]) => `<div class="card ${k === cur ? 'on' : ''}" data-bg="${k}" style="padding:0;width:92px;height:70px;background:${BG_SWATCH[k] || BG_SWATCH.plain};display:flex;align-items:flex-end;justify-content:center"><span class="small" style="background:#000a;padding:1px 6px;border-radius:6px;margin-bottom:4px">${esc(v.label)}</span></div>`).join('');
const AVATARS = [['st-ic-woman', 'Woman'], ['st-ic-man', 'Man']];
const needsDownload = (v) => Object.values(LANGS).some((l) => (l.missing || []).includes(v));
// Shows a Download / Set up button next to a voice menu when the chosen voice is not on this computer yet.
function wireVoiceDownload(sel, btn, after) {
  const upd = () => { const v = sel.value; btn.style.display = needsDownload(v) ? '' : 'none'; btn.textContent = v.startsWith('parler:') ? 'Set up AI4Bharat voices' : 'Download voice'; };
  sel.addEventListener('change', upd); upd();
  btn.onclick = async () => {
    if (sel.value.startsWith('parler:')) return openParlerSetup(async () => { LANGS = await api('/api/voices'); after?.(sel.value); upd(); });
    btn.disabled = true; btn.textContent = 'Downloading (about 60 MB)…';
    try { const r = await api('/api/voice-install', { method: 'POST', body: { voice: sel.value } }); LANGS = await api('/api/voices'); after?.(sel.value); toast('Voice ready. Licence: ' + r.licence, false, 8000); } catch (e) { toast(e.message, true, 9000); }
    btn.disabled = false; upd();
  };
}
// One-time setup of the AI4Bharat voices: free Hugging Face token, then install and model download run in the background.
function openParlerSetup(done) {
  const w = document.createElement('div'); w.className = 'modal'; w.style.zIndex = 75;
  w.innerHTML = `<div class="sheet" style="width:min(760px,94vw)"><h2>Set up AI4Bharat Hindi voices</h2>
    <p>Natural Hindi voices: <b>Divya</b> and <b>Rani</b> (female), <b>Rohit</b> and <b>Aman</b> (male). Free, offline after setup, Apache 2.0 licence. One-time setup: about 1 GB of software and a 3.5 GB model, 10 to 30 minutes.</p>
    <ol class="small" style="line-height:1.7"><li>Make a free account at <a href="https://huggingface.co/join" target="_blank" style="color:#9fb8f0">huggingface.co/join</a>.</li>
    <li>Open <a href="https://huggingface.co/ai4bharat/indic-parler-tts" target="_blank" style="color:#9fb8f0">huggingface.co/ai4bharat/indic-parler-tts</a> and click <b>Agree and access repository</b>.</li>
    <li>Create a token at <a href="https://huggingface.co/settings/tokens" target="_blank" style="color:#9fb8f0">huggingface.co/settings/tokens</a> (type <b>Read</b>) and paste it here. It is used only to download the model and is not saved by the studio.</li></ol>
    <div class="row gap"><input id="psTok" type="password" placeholder="hf_...  (leave empty if you already signed in once)" style="flex:3"><button id="psGo" class="primary">Install</button></div>
    <div class="steps" id="psSteps"></div><pre class="log hidden" id="psLog"></pre>
    <div class="row gap"><span class="muted small" style="flex:3">You can close this window: setup keeps running in the background.</span><button id="psClose">Close</button></div></div>`;
  document.body.append(w); const $w = (q) => w.querySelector(q);
  $w('#psClose').onclick = () => { clearInterval(w.t); w.remove(); };
  const poll = async () => {
    const st = await api('/api/parler/status'); const j = st.job;
    if (!j) { if (st.ready) $w('#psSteps').innerHTML = '<span class="done">Ready</span>'; return; }
    $w('#psLog').classList.remove('hidden'); $w('#psLog').textContent = j.log.join('\n'); $w('#psLog').scrollTop = 1e9;
    $w('#psSteps').innerHTML = `<span class="${j.state === 'done' ? 'done' : j.state === 'failed' ? '' : 'cur'}">${esc(j.state === 'done' ? 'Ready: the AI4Bharat voices are installed' : j.state === 'failed' ? 'Failed: ' + (j.error || '') : j.step)}</span>`;
    if (j.state !== 'running') { clearInterval(w.t); $w('#psGo').disabled = false; if (j.state === 'done') { toast('AI4Bharat voices are ready'); done?.(); } }
  };
  $w('#psGo').onclick = async () => { try { $w('#psGo').disabled = true; await api('/api/parler/setup', { method: 'POST', body: { token: $w('#psTok').value } }); $w('#psTok').value = ''; clearInterval(w.t); w.t = setInterval(poll, 2000); poll(); } catch (e) { $w('#psGo').disabled = false; toast(e.message, true); } };
  poll(); w.t = setInterval(poll, 2000);
}
const langOptions = (cur) => Object.entries(LANGS).map(([k, v]) => `<option value="${k}" ${k === cur ? 'selected' : ''}>${esc(v.name)}</option>`).join('');
let previewAudio = null;
async function previewVoice(voice, speed, btn) { if (needsDownload(voice)) return toast('Press "Download voice" first.', true); try { if (btn) btn.textContent = voice.startsWith('parler:') ? 'Making sample (first time ~1 min)…' : 'Making sample…'; const r = await api('/api/voice-preview', { method: 'POST', body: { voice, speed } }); previewAudio?.pause(); previewAudio = new Audio(r.url); await previewAudio.play(); } catch (e) { toast(e.message, true); } if (btn) btn.textContent = 'Play sample'; }
const ENTER = ['', 'pop', 'fade', 'drop', 'slide-up', 'slide-left', 'draw'];
const LOOPS = ['', 'bob', 'sway', 'spin', 'pulse', 'shake', 'hop'];
const SFX = ['', 'pop', 'tick', 'whoosh', 'chime', 'thud', 'sting', 'riser'];
const TRANS = ['fade', 'slide', 'wipe', 'zoom', 'cut'];
const CAMS = ['', 'push', 'pull', 'pan', 'drift'];

let P = null, NAME = null, cur = 0, sel = null, T = null, playing = null;
let assetNames = [], hist = [], fut = [], saveTimer = null, dirty = false;
const srcCache = new Map(), compCache = new Map();

// ---------- data helpers ----------
const scene = () => P.scenes[cur];
const layer = () => scene()?.layers.find((l) => l.id === sel);
const W = () => P.video.width, H = () => P.video.height, U = () => Math.min(W(), H()) / 1080;
async function svgSource(name) { if (!srcCache.has(name)) { const r = await fetch('/svg/' + name + '.svg'); srcCache.set(name, r.ok ? await r.text() : null); } return srcCache.get(name); }
function compiled(L) {
  if (L.kind === 'symbol' || L.symbol) { const k = 'sym' + JSON.stringify(L.symbol); if (!compCache.has(k)) compCache.set(k, compileSvg(careSymbol(L.symbol.kind, L.symbol.opts || {}, L.symbol.color || '#ffffff'))); return compCache.get(k); }
  const src = srcCache.get(L.svg); if (!src) return null;
  const k = L.svg + JSON.stringify(L.colors || {}); if (!compCache.has(k)) { try { compCache.set(k, compileSvg(recolorSource(src, L.colors))); } catch { compCache.set(k, null); } } return compCache.get(k);
}
async function preload() { const names = new Set(P.scenes.flatMap((s) => s.layers.filter((l) => l.svg).map((l) => l.svg))); await Promise.all([...names].map(svgSource)); }
export function drawingToPath(d) { const t = d.trim().split(/\s+/); let o = '', i = 0; while (i < t.length) { const c = t[i++]; if (c === 'm' || c === 'l') { o += (c === 'm' ? 'M' : 'L') + t[i] + ' ' + t[i + 1] + ' '; i += 2; } else if (c === 'b') { o += 'C' + t.slice(i, i + 6).join(' ') + ' '; i += 6; } else i++; } return o + 'Z'; }
export function compiledMarkup(c, opacity = 1, tint = null) { if (!c) return ''; return c.shapes.map((sh) => `<path transform="translate(${sh.x0} ${sh.y0}) scale(0.125)" d="${drawingToPath(sh.drawing)}" fill="${tint || sh.fill}" fill-opacity="${(sh.opacity * opacity).toFixed(3)}"/>`).join(''); }
const sceneDur = (i = cur) => { const s = P.scenes[i]; if (P.timing === 'manual' || !s.narration?.trim()) return Math.max(0.5, +s.duration || 3); return Math.max(1.5, s.narration.split(/\s+/).filter(Boolean).length * 0.37 + 0.9 + (+s.hold || 0)); };
const normW = (w) => String(w).toLowerCase().replace(/[०-९]/g, (d) => '०१२३४५६७८९'.indexOf(d)).replace(/[^\p{L}\p{M}\p{N}]/gu, '');
function resolveAt(at, words, fb = 0) { if (at == null) return fb; if (typeof at === 'number') return at; if (at.word) { const w = words.filter((x) => normW(x.w) === normW(at.word))[at.nth ?? 0]; return w ? w.start + (at.offset ?? -0.05) : fb + (at.offset ?? 0); } return fb; }

// ---------- history + save ----------
function commit(redraw = true) { hist.push(JSON.stringify(P)); if (hist.length > 100) hist.shift(); fut = []; dirty = true; scheduleSave(); if (redraw) refresh(); }
function scheduleSave() { $('#savestate').textContent = 'Unsaved'; clearTimeout(saveTimer); saveTimer = setTimeout(save, 1200); }
async function save() { if (!NAME) return; clearTimeout(saveTimer); try { await api('/api/project/' + NAME, { method: 'PUT', body: P }); dirty = false; $('#savestate').textContent = 'Saved'; localStorage.setItem('studio-last', NAME); } catch (e) { $('#savestate').textContent = 'Save failed'; toast(e.message, true); } }
function undo() { if (hist.length < 2) return; fut.push(hist.pop()); P = JSON.parse(hist.at(-1)); scheduleSave(); clampSel(); refresh(); }
function redo() { if (!fut.length) return; const s = fut.pop(); hist.push(s); P = JSON.parse(s); scheduleSave(); clampSel(); refresh(); }
function clampSel() { cur = Math.min(cur, P.scenes.length - 1); if (!layer()) sel = null; }

async function load(name, proj) {
  NAME = name; P = defaults(proj || await api('/api/project/' + name)); cur = 0; sel = null; T = null; hist = [JSON.stringify(P)]; fut = [];
  $('#title').value = P.title; await preload(); refresh(); $('#savestate').textContent = 'Saved'; localStorage.setItem('studio-last', name);
}
function refresh() { renderScenes(); renderBoard(); renderInspector(); }

// ---------- board ----------
function fitStage() {
  const wrap = $('#stagewrap'), aw = wrap.clientWidth - 28, ah = wrap.clientHeight - 28, s = Math.min(aw / W(), ah / H());
  $('#stage').style.width = Math.floor(W() * s) + 'px'; $('#stage').style.height = Math.floor(H() * s) + 'px'; return s;
}
const bgOf = (s) => s.background || P.background;
function bgMarkup(bg, id) {
  if (!bg || bg.type === 'solid') return `<rect x="0" y="0" width="${W()}" height="${H()}" fill="${bg?.color || '#15151a'}"/>`;
  return `<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${bg.from}"/><stop offset="1" stop-color="${bg.to}"/></linearGradient></defs><rect x="0" y="0" width="${W()}" height="${H()}" fill="url(#${id})"/>`;
}
function layerState(L, i) {
  const base = { x: L.x ?? W() / 2, y: L.y ?? H() / 2, w: L.kind === 'text' ? 100 : (L.w ?? 300), rot: L.rot || 0, alpha: L.alpha ?? 1 };
  if (T == null) return { ...base, clipFrac: 1 };
  const words = estimateWords(scene().narration, 0, sceneDur());
  const el = { ...base, enter: L.enter ? { ...L.enter, at: resolveAt(L.enter.at, words, 0) } : null, exit: L.exit ? { ...L.exit, at: resolveAt(L.exit.at, words, 99) } : null, keys: (L.keys || []).map((k) => ({ ...k, at: resolveAt(k.at, words, 0) })), loop: L.loop || null };
  return evalElement(el, T);
}
function textMarkup(L, st) {
  const s = st.w / 100, size = (L.size ?? 56) * 0.87, lines = String(L.text ?? '').split(/\n|\\N/);
  const lh = (L.size ?? 56) * 1.0, y0 = -((lines.length - 1) * lh) / 2;
  const stroke = L.box ? '' : `stroke="${L.outlineColor || '#000'}" stroke-width="${(L.outline ?? 5) * 2}" stroke-linejoin="round" paint-order="stroke"`;
  const tsp = lines.map((ln, k) => `<tspan x="0" y="${(y0 + k * lh).toFixed(1)}">${esc(ln) || ' '}</tspan>`).join('');
  return `<g transform="translate(${st.x} ${st.y}) rotate(${st.rot}) scale(${s})" opacity="${st.alpha}">${L.box ? `<rect class="tbox" rx="2" fill="${L.box}" data-pad="${L.pad ?? 14}"/>` : ''}<text text-anchor="${L.align === 'left' ? 'start' : 'middle'}" dominant-baseline="central" font-family="Arial, 'Kohinoor Devanagari', 'Noto Sans Devanagari', Helvetica, 'DejaVu Sans', sans-serif" font-weight="700" font-size="${size}" fill="${L.color || '#fff'}" ${stroke}>${tsp}</text></g>`;
}
function svgLayerMarkup(L, st) {
  const c = compiled(L); if (!c) return `<g transform="translate(${st.x} ${st.y})"><rect x="-60" y="-40" width="120" height="80" fill="#552" /><text fill="#fff" text-anchor="middle" font-size="16">missing ${esc(L.svg)}</text></g>`;
  const vb = c.viewBox, s = st.w / vb.w;
  const clip = st.clipFrac < 1 ? ` clip-path="inset(0 ${(1 - st.clipFrac) * 100}% 0 0)"` : '';
  return `<g transform="translate(${st.x} ${st.y}) rotate(${st.rot}) scale(${s}) translate(${-vb.x - vb.w / 2} ${-vb.y - vb.h / 2})"${clip}>${compiledMarkup(c, st.alpha, L.tint)}</g>`;
}
function renderBoard() {
  if (!P) return;
  const sc = scene(); const board = $('#board'); fitStage();
  board.setAttribute('viewBox', `0 0 ${W()} ${H()}`);
  let cam = { k: 1, dx: 0, dy: 0 };
  if (T != null) cam = camera(sc.camera, T, sceneDur());
  const cx = W() / 2, cy = H() * 0.45;
  const parts = [bgMarkup(bgOf(sc), 'bg' + cur)];
  sc.layers.forEach((L, i) => { if (!L.bg || L.hidden) return; const st = layerState(L, i); if (st) parts.push(`<g pointer-events="none">${svgLayerMarkup(L, st)}</g>`); }); // moving background: outside the camera, not clickable
  parts.push(`<g id="camg" transform="translate(${cx + cam.dx} ${cy + cam.dy}) scale(${cam.k}) translate(${-cx} ${-cy})">`);
  sc.layers.forEach((L, i) => {
    if (L.hidden || L.bg) return; const st = layerState(L, i); if (!st) return;
    parts.push(`<g class="L" data-id="${L.id}" style="cursor:move">${L.kind === 'text' ? textMarkup(L, st) : svgLayerMarkup(L, st)}</g>`);
  });
  parts.push('</g>');
  if ($('#guides').checked) {
    if (P.timing === 'narration' && P.captions.on) { const cs = P.captions.size || 74 * U(); parts.push(`<rect x="${W() * 0.12}" y="${P.captions.y - cs * 1.15}" width="${W() * 0.76}" height="${cs * 2.3}" fill="#ffce00" fill-opacity="0.06" stroke="#ffce00" stroke-opacity="0.5" stroke-dasharray="${12 * U()} ${8 * U()}" stroke-width="${2 * U()}" pointer-events="none"/><text x="${W() / 2}" y="${P.captions.y}" text-anchor="middle" dominant-baseline="central" fill="#ffce00" fill-opacity="0.45" font-size="${28 * U()}" font-family="Arial" pointer-events="none">captions appear here</text>`); }
    parts.push(`<g id="snap" pointer-events="none"></g>`);
  }
  parts.push('<g id="selbox"></g>');
  board.innerHTML = parts.join('');
  $$('rect.tbox', board).forEach((r) => { const t = r.nextElementSibling.getBBox(), p = +r.dataset.pad; r.setAttribute('x', t.x - p); r.setAttribute('y', t.y - p * 0.6); r.setAttribute('width', t.width + 2 * p); r.setAttribute('height', t.height + p * 1.2); });
  drawSelection();
  $('#tdisp').textContent = T == null ? `edit · ${sceneDur().toFixed(1)} s` : `${T.toFixed(1)} / ${sceneDur().toFixed(1)} s`;
  $('#scrub').max = sceneDur().toFixed(2); if (T == null) $('#scrub').value = $('#scrub').max;
}
function drawSelection() {
  const g = $('#selbox'); if (!g) return; g.innerHTML = '';
  const el = sel && $(`#board g.L[data-id="${sel}"]`); if (!el || T != null) return;
  const b = el.getBBox(); const k = U(); const L = layer();
  const r = `<rect x="${b.x}" y="${b.y}" width="${b.width}" height="${b.height}" fill="none" stroke="#2f9bff" stroke-width="${3 * k}" stroke-dasharray="${10 * k} ${6 * k}"/>`;
  const hs = 26 * k;
  g.innerHTML = r + `<rect class="h-scale" x="${b.x + b.width - hs / 2}" y="${b.y + b.height - hs / 2}" width="${hs}" height="${hs}" fill="#2f9bff" stroke="#fff" stroke-width="${2 * k}" style="cursor:nwse-resize"/>`
    + `<line x1="${b.x + b.width / 2}" y1="${b.y}" x2="${b.x + b.width / 2}" y2="${b.y - 50 * k}" stroke="#2f9bff" stroke-width="${3 * k}"/><circle class="h-rot" cx="${b.x + b.width / 2}" cy="${b.y - 50 * k}" r="${hs / 2}" fill="#fff" stroke="#2f9bff" stroke-width="${3 * k}" style="cursor:grab"/>`
    + `<text x="${b.x}" y="${b.y - 12 * k}" fill="#2f9bff" font-size="${24 * k}" font-family="Arial">${esc(L?.svg || (L?.text || '').split('\n')[0].slice(0, 24))}</text>`;
}
function boardPoint(e) { const svg = $('#board'); const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY; return pt.matrixTransform(svg.getScreenCTM().inverse()); }
let drag = null;
function onDown(e) {
  if (!P) return; if (T != null) { stopPlay(); T = null; renderBoard(); }
  const p = boardPoint(e); const t = e.target;
  if (t.classList.contains('h-scale') || t.classList.contains('h-rot')) {
    const L = layer(); drag = { mode: t.classList.contains('h-scale') ? 'scale' : 'rot', L, p0: p, x: L.x, y: L.y, w: L.w, size: L.size, rot: L.rot || 0 };
  } else {
    const g = t.closest('g.L'); if (!g) { sel = null; renderBoard(); renderInspector(); return; }
    sel = g.dataset.id; const L = layer(); if (L.locked) { renderBoard(); renderInspector(); return; }
    drag = { mode: 'move', L, p0: p, x: L.x, y: L.y, moved: false };
    renderBoard(); renderInspector();
  }
  $('#board').setPointerCapture(e.pointerId);
}
function onMove(e) {
  if (!drag) return; const p = boardPoint(e), L = drag.L, k = U();
  if (drag.mode === 'move') {
    let x = drag.x + (p.x - drag.p0.x), y = drag.y + (p.y - drag.p0.y); const snapD = 10 * k * (1080 / Math.min(W(), H())) * 1.4; const lines = [];
    const targets = [[W() / 2, 'x'], [H() / 2, 'y'], [H() * 0.45, 'y']].concat(scene().layers.filter((o) => o !== L && !o.hidden).flatMap((o) => [[o.x, 'x'], [o.y, 'y']]));
    for (const [v, ax] of targets) { if (ax === 'x' && Math.abs(x - v) < snapD) { x = v; lines.push(`<line x1="${v}" y1="0" x2="${v}" y2="${H()}" stroke="#ff3ec9" stroke-width="${2 * k}"/>`); } if (ax === 'y' && Math.abs(y - v) < snapD) { y = v; lines.push(`<line x1="0" y1="${v}" x2="${W()}" y2="${v}" stroke="#ff3ec9" stroke-width="${2 * k}"/>`); } }
    L.x = Math.round(x); L.y = Math.round(y); drag.moved = true; renderBoard(); const sg = $('#snap'); if (sg) sg.innerHTML = lines.join('');
  } else if (drag.mode === 'scale') {
    const d0 = Math.hypot(drag.p0.x - drag.x, drag.p0.y - drag.y) || 1, d1 = Math.hypot(p.x - drag.x, p.y - drag.y), r = Math.max(0.05, d1 / d0);
    if (L.kind === 'text') L.size = Math.max(8, Math.round(drag.size * r)); else L.w = Math.max(8, Math.round(drag.w * r)); drag.moved = true; renderBoard();
  } else if (drag.mode === 'rot') {
    let a = Math.atan2(p.y - drag.y, p.x - drag.x) * 180 / Math.PI + 90; if (e.shiftKey) a = Math.round(a / 15) * 15; else if (Math.abs(a % 90) < 4) a = Math.round(a / 90) * 90;
    L.rot = Math.round(((a + 540) % 360) - 180); drag.moved = true; renderBoard();
  }
  syncInspectorNumbers();
}
function onUp() { if (drag?.moved) commit(false), renderInspector(); drag = null; const sg = $('#snap'); if (sg) sg.innerHTML = ''; }
function syncInspectorNumbers() { const L = layer(); if (!L) return; for (const k of ['x', 'y', 'w', 'size', 'rot']) { const i = $(`#inspector [data-bind="${k}"]`); if (i && document.activeElement !== i) i.value = L[k] ?? ''; } }

// ---------- scenes ----------
function renderScenes() {
  $('#scenes').innerHTML = P.scenes.map((s, i) => { const head = s.layers.find((l) => l.role === 'headline')?.text || s.headline || ''; const ai = s.layers.some((l) => l.aiDrawn); return `<div class="scene ${i === cur ? 'on' : ''}" data-i="${i}"><div class="n">${i + 1}</div><div class="t"><b>${ai ? '<span title="AI drawing, please check" style="color:#ffce00">✎ </span>' : ''}${esc(head.replace(/\n/g, ' ') || s.label || 'Scene ' + (i + 1))}</b><span>${esc(s.narration || (P.timing === 'manual' ? '' : 'no narration'))} · ${sceneDur(i).toFixed(1)} s</span></div></div>`; }).join('');
}
function addScene(copy) {
  const base = copy ? JSON.parse(JSON.stringify(scene())) : { label: '', narration: '', duration: 3, transition: 'fade', camera: null, background: null, layers: [] };
  base.id = uid('s'); base.layers.forEach((l) => { l.id = uid(); }); P.scenes.splice(cur + 1, 0, base); cur++; sel = null; if (P.bgTemplate) applyBackground(P, P.bgTemplate); commit();
}

function addSources(srcs) { P.sources = P.sources || []; for (const s of srcs) if (!P.sources.some((x) => x.url === s.url)) P.sources.push(s); }

// ---------- library ----------
let libShown = 0;
function renderLibrary(reset = true) {
  const q = $('#libq').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const list = assetNames.filter((n) => q.every((w) => n.includes(w)));
  if (reset) { $('#lib').innerHTML = ''; libShown = 0; }
  const next = list.slice(libShown, libShown + 90); libShown += next.length;
  $('#lib').insertAdjacentHTML('beforeend', next.map((n) => `<div class="asset" draggable="true" data-name="${n}" title="${n}"><img loading="lazy" src="/svg/${n}.svg" alt=""><div>${n}</div></div>`).join(''));
  $('#libmore').innerHTML = list.length > libShown ? `<button id="libMoreBtn" class="wide">Show more (${list.length - libShown})</button>` : `${list.length} drawings`;
}
async function addSvgLayer(name, x, y) {
  if (!P) return; await svgSource(name);
  const c = compiled({ svg: name }); const w = Math.round(Math.min(W(), H()) * 0.34);
  const L = { id: uid(), kind: 'svg', svg: name, x: Math.round(x ?? W() / 2), y: Math.round(y ?? H() * 0.45), w, rot: 0, alpha: 1, enter: { type: 'pop', at: 0.2, dur: 0.4 } };
  scene().layers.push(L); sel = L.id; commit(); if (!c) toast('That SVG could not be read by the renderer.', true);
}
function addText() { const L = { id: uid(), kind: 'text', text: 'NEW TEXT', x: W() / 2, y: H() * 0.3, size: Math.round(56 * U()), color: '#101012', box: '#ffce00', pad: 14 * U(), rot: 0, alpha: 1, enter: { type: 'pop', at: 0.2, dur: 0.3 } }; scene().layers.push(L); sel = L.id; commit(); }

// ---------- inspector ----------
const num = (v) => (v === '' || v == null ? null : +v);
function field(label, html) { return `<div class="field"><label>${label}</label>${html}</div>`; }
const inp = (bind, v, type = 'number', extra = '') => `<input data-bind="${bind}" type="${type}" value="${esc(v ?? '')}" ${extra}>`;
const sel_ = (bind, v, opts) => `<select data-bind="${bind}">${opts.map((o) => { const [val, lab] = Array.isArray(o) ? o : [o, o || 'none']; return `<option value="${esc(val)}" ${String(v ?? '') === String(val) ? 'selected' : ''}>${esc(lab)}</option>`; }).join('')}</select>`;
function wordOptions(atVal) {
  const toks = String(scene().narration || '').split(/\s+/).filter(Boolean); const seen = {};
  const opts = toks.map((t) => { const n = normW(t); const k = seen[n] = (seen[n] ?? -1) + 1; return [`${t.replace(/[^\p{L}\p{M}\p{N}'-]/gu, '')}|${k}`, `${t}${k ? ' (' + (k + 1) + ')' : ''}`]; });
  const cur_ = atVal && typeof atVal === 'object' ? `${atVal.word}|${atVal.nth ?? 0}` : '';
  return `<select data-timeword>${['', ...opts].map((o) => (o ? `<option value="${esc(o[0])}" ${o[0].toLowerCase() === cur_.toLowerCase() ? 'selected' : ''}>${esc(o[1])}</option>` : '<option value="">choose a word…</option>')).join('')}</select>`;
}
function animBlock(L, key, types) {
  const a = L[key]; const isWord = a && typeof a.at === 'object';
  let h = `<h4>${key === 'enter' ? 'Entrance' : 'Exit'}</h4><div class="grid2">${field('Type', `<select data-anim="${key}" data-p="type">${types.map((t) => `<option value="${t}" ${(a?.type || '') === t ? 'selected' : ''}>${t || 'none'}</option>`).join('')}</select>`)}`;
  if (a) {
    h += field('Length (s)', `<input data-anim="${key}" data-p="dur" type="number" step="0.05" value="${a.dur ?? (key === 'enter' ? 0.45 : 0.3)}">`) + '</div>';
    h += `<div class="grid2">${field('Starts', `<select data-anim="${key}" data-p="mode" ${scene().narration ? '' : 'disabled'}><option value="time">at a time</option><option value="word" ${isWord ? 'selected' : ''}>on a spoken word</option></select>`)}`;
    h += isWord ? field('Offset (s)', `<input data-anim="${key}" data-p="offset" type="number" step="0.05" value="${a.at.offset ?? -0.05}">`) + '</div>' + `<div data-animkey="${key}">${field('Word', wordOptions(a.at))}</div>`
      : field('At (s)', `<input data-anim="${key}" data-p="at" type="number" step="0.05" min="0" value="${a.at ?? 0}">`) + '</div>';
  } else h += '</div>';
  return h;
}
async function renderInspector() {
  const box = $('#inspector'); if (!P) { box.innerHTML = ''; return; }
  const L = layer(); const sc = scene();
  if (!L) {
    const bg = sc.background; const mode = bg ? bg.type : 'inherit';
    box.innerHTML = `<h3>Scene ${cur + 1}</h3>
      <div class="row gap"><button id="iAddText">+ Text</button><button id="iAddSvg">+ Drawing</button></div>
      ${field(P.timing === 'narration' ? 'Narration (spoken, sets the timing)' : 'Narration (not spoken in manual mode; used to sync words)', `<textarea data-sbind="narration" rows="4">${esc(sc.narration)}</textarea><button id="iResearch" class="wide">Research this scene online</button>`)}
      ${P.speakers?.length ? `<div class="row gap">${field('Who speaks this scene', `<select id="iSpeaker">${P.speakers.map((x, i) => `<option value="${i}" ${(sc.speaker || 0) === i ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>`)}<button id="iRelayout" style="margin-top:14px">Redo this scene's layout</button></div>` : ''}
      ${P.timing === 'manual' ? field('Duration (s)', `<input data-sbind="duration" type="number" step="0.1" min="0.5" value="${sc.duration ?? 3}">`) : field('Extra hold after speech (s)', `<input data-sbind="hold" type="number" step="0.1" min="0" value="${sc.hold ?? 0}">`)}
      <div class="grid2">${field('Transition in', `<select data-sbind="transition" ${cur ? '' : 'disabled'}>${TRANS.map((t) => `<option ${sc.transition === t ? 'selected' : ''}>${t}</option>`).join('')}</select>`)}
      ${field('Camera', `<select data-cam="type">${CAMS.map((t) => `<option value="${t}" ${(sc.camera?.type || '') === t ? 'selected' : ''}>${t || 'still'}</option>`).join('')}</select>`)}</div>
      ${sc.camera && ['push', 'pull'].includes(sc.camera.type) ? `<div class="grid2">${field('Zoom from', `<input data-cam="from" type="number" step="0.01" value="${sc.camera.from ?? (sc.camera.type === 'push' ? 1 : 1.08)}">`)}${field('Zoom to', `<input data-cam="to" type="number" step="0.01" value="${sc.camera.to ?? (sc.camera.type === 'push' ? 1.06 : 1)}">`)}</div>` : ''}
      ${sc.camera?.type === 'pan' ? `<div class="grid2">${field('Pan X (px)', `<input data-cam="dx" type="number" value="${sc.camera.dx ?? -40}">`)}${field('Pan Y (px)', `<input data-cam="dy" type="number" value="${sc.camera.dy ?? 0}">`)}</div>` : ''}
      <h4>Background</h4>
      ${field('', `<select id="bgmode"><option value="inherit" ${mode === 'inherit' ? 'selected' : ''}>Project background</option><option value="solid" ${mode === 'solid' ? 'selected' : ''}>Solid colour</option><option value="gradient" ${mode === 'gradient' ? 'selected' : ''}>Gradient</option></select>`)}
      ${bg?.type === 'solid' ? `<div class="row gap">${'<input type="color" data-bg="color" value="' + bg.color + '">'}<span class="muted small">Scene colour</span></div>` : ''}
      ${bg?.type === 'gradient' ? `<div class="row gap"><input type="color" data-bg="from" value="${bg.from}"><input type="color" data-bg="to" value="${bg.to}"><span class="muted small">Top → bottom</span></div>` : ''}
      <button id="bgAll" class="wide">Use this background on every scene</button>
      <h4>Layers (top = front)</h4>
      <div class="list">${sc.layers.map((l, i) => ({ l, i })).reverse().map(({ l }) => `<div class="item"><div><b>${esc(l.kind === 'text' ? '“' + String(l.text).split('\n')[0].slice(0, 22) + '”' : l.svg || l.symbol?.kind)}</b><span class="muted small">${l.kind}${l.role ? ' · ' + l.role : ''}${l.hidden ? ' · hidden' : ''}</span></div><button data-pick="${l.id}">Select</button></div>`).join('') || '<div class="muted small">No layers yet. Drag drawings from the Library or add text.</div>'}</div>`;
    bindScene(box); return;
  }
  const isText = L.kind === 'text';
  let h = `<h3>${isText ? 'Text' : 'Drawing'}</h3><div class="row gap"><button id="iDup">Duplicate</button><button id="iHide">${L.hidden ? 'Show' : 'Hide'}</button><button id="iDel" class="danger">Delete</button></div>
    <div class="row gap"><button id="iFront">To front</button><button id="iFwd">Forward</button><button id="iBack">Back</button><button id="iBottom">To back</button></div>`;
  if (isText) h += field('Text (new line = Enter)', `<textarea data-bind="text" rows="2">${esc(L.text)}</textarea>`) + `<div class="grid3">${field('Size', inp('size', L.size))}${field('Colour', inp('color', L.color || '#ffffff', 'color'))}${field('Outline', inp('outline', L.outline ?? 5, 'number', 'step="0.5" min="0"'))}</div>
    <div class="grid3">${field('Box', `<input type="checkbox" id="tbox" ${L.box ? 'checked' : ''}>`)}${L.box ? field('Box colour', inp('box', L.box, 'color')) + field('Padding', inp('pad', L.pad ?? 14, 'number', 'step="1"')) : ''}</div>`;
  else h += `<div class="field"><label>Drawing</label><div class="row gap"><input value="${esc(L.svg || 'care symbol')}" disabled><button id="iSwap">Swap</button></div></div>`
    + (L.aiDrawn ? `<div class="hint" style="border-color:#8a6d1f;background:#2a2312;color:#f3dc8a"><b>AI drawing, please check.</b> Drawn by your local AI because no icon or library drawing matched this scene. Keep it, redraw it, or swap it before publishing.<div class="row gap"><input id="iSubj" value="${esc(L.subject || '')}" placeholder="what to draw, in English" style="flex:2"><button id="iRedraw" style="flex:1">Redraw</button><button id="iOk" style="flex:1">Looks good</button></div></div>` : '')
    + (L.libraryPick ? '<p class="muted small">Picked from your library to match this scene.</p>' : '');
  h += `<div class="grid2">${field('X', inp('x', L.x))}${field('Y', inp('y', L.y))}</div><div class="grid3">${isText ? '' : field('Width', inp('w', L.w))}${field('Rotation°', inp('rot', L.rot || 0))}${field('Opacity', inp('alpha', L.alpha ?? 1, 'number', 'step="0.05" min="0" max="1"'))}</div>`;
  if (!isText && L.svg) {
    const src = await svgSource(L.svg); const cols = src ? svgColors(src) : [];
    h += `<h4>Colours <span class="muted small">(${cols.length})</span></h4><div class="swatches">${cols.map((c) => `<div class="sw"><input type="color" data-col="${c}" value="${(L.colors || {})[c] || c}"><span class="orig" style="background:${c}"></span></div>`).join('')}</div>
      <div class="row gap"><button id="iTint">${L.tint ? 'Remove one-colour' : 'One colour'}</button><button id="iColReset">Reset colours</button></div>${L.tint ? field('One colour for the whole drawing', inp('tint', L.tint, 'color')) : ''}
      <button id="iBake" class="wide">Save these colours as a new SVG</button>`;
  }
  h += animBlock(L, 'enter', ENTER) + animBlock(L, 'exit', ['', 'fade', 'shrink']);
  h += `<h4>Loop</h4><div class="grid3">${field('Type', `<select data-loop="type">${LOOPS.map((t) => `<option value="${t}" ${(L.loop?.type || '') === t ? 'selected' : ''}>${t || 'none'}</option>`).join('')}</select>`)}${L.loop ? field('Amount', `<input data-loop="amp" type="number" step="0.5" value="${L.loop.amp ?? ''}" placeholder="auto">`) + field('Period (s)', `<input data-loop="period" type="number" step="0.1" value="${L.loop.period ?? ''}" placeholder="auto">`) : ''}</div>`;
  h += `<div class="grid2">${field('Sound on entrance', sel_('sfx', L.sfx || '', SFX))}${field('Locked', `<input type="checkbox" id="iLock" ${L.locked ? 'checked' : ''}>`)}</div>`;
  box.innerHTML = h; bindLayer(box, L);
}
function bindScene(box) {
  const sc = scene();
  $$('[data-sbind]', box).forEach((el) => { el.oninput = () => { const k = el.dataset.sbind; sc[k] = el.type === 'number' ? num(el.value) : el.value; renderBoard(); }; el.onchange = () => { renderScenes(); commit(false); }; });
  $$('[data-cam]', box).forEach((el) => el.onchange = () => { const k = el.dataset.cam; if (k === 'type') sc.camera = el.value ? { type: el.value } : null; else sc.camera[k] = num(el.value); commit(); });
  $('#bgmode', box).onchange = (e) => { const v = e.target.value; const pb = P.background; sc.background = v === 'inherit' ? null : v === 'solid' ? { type: 'solid', color: pb.type === 'solid' ? pb.color : pb.from } : { type: 'gradient', from: pb.from || pb.color, to: pb.to || mix(pb.color, '#000000', 0.5) }; commit(); };
  $$('[data-bg]', box).forEach((el) => { el.oninput = () => { sc.background[el.dataset.bg] = el.value; renderBoard(); }; el.onchange = () => commit(false); });
  $('#bgAll', box).onclick = () => { const b = sc.background; if (b) { P.background = { ...b }; P.scenes.forEach((s) => { s.background = null; }); } else P.scenes.forEach((s) => { s.background = null; }); commit(); toast('Background set for every scene'); };
  // Two-person projects: changing the speaker re-lays out the scene (who is big and lit, name tag, voice).
  const relayoutDialogue = async () => { const r = await api('/api/autolayout', { method: 'POST', body: { template: 'dialogue', split: false, width: W(), height: H(), timing: P.timing, language: P.language, speakers: P.speakers, mainCharacter: P.mainCharacter || '', series: P.title, palette: 0, lines: P.scenes.map((s2) => ({ speaker: s2.speaker || 0, narration: s2.narration || '', headline: s2.headline, drawing: (s2.layers.find((l2) => l2.name === 'picture') || {}).svg })) } }); const rs = r.scenes[cur]; if (rs) { sc.layers = rs.layers; sc.headline = rs.headline; sc.keywords = rs.keywords; sc.label = rs.label; } sel = null; await preload(); commit(); };
  if ($('#iSpeaker', box)) { $('#iSpeaker', box).onchange = async (e) => { sc.speaker = +e.target.value; await relayoutDialogue(); }; $('#iRelayout', box).onclick = relayoutDialogue; }
  $('#iResearch', box).onclick = () => research({ api, toast, mode: 'scene', language: P.language, topic: P.title !== 'Untitled' ? P.title : '', onInsert: (text, srcs, how) => { sc.narration = how === 'append' && sc.narration ? sc.narration.trim() + ' ' + text : text; addSources(srcs); commit(); } });
  $('#iAddText', box).onclick = addText; $('#iAddSvg', box).onclick = () => { $$('.tabs button')[1].click(); $('#libq').focus(); };
  $$('[data-pick]', box).forEach((b) => b.onclick = () => { sel = b.dataset.pick; renderBoard(); renderInspector(); });
}
function bindLayer(box, L) {
  $$('[data-bind]', box).forEach((el) => {
    el.oninput = () => { const k = el.dataset.bind; L[k] = el.type === 'number' ? num(el.value) : el.value; if (k === 'sfx' && !el.value) delete L.sfx; renderBoard(); };
    el.onchange = () => { commit(false); renderScenes(); };
  });
  const act = (id, fn) => { const b = $(id, box); if (b) b.onclick = fn; };
  const arr = scene().layers, idx = () => arr.indexOf(L);
  act('#iDel', () => { arr.splice(idx(), 1); sel = null; commit(); });
  act('#iDup', () => { const c = JSON.parse(JSON.stringify(L)); c.id = uid(); c.x += 30 * U(); c.y += 30 * U(); delete c.role; arr.splice(idx() + 1, 0, c); sel = c.id; commit(); });
  act('#iHide', () => { L.hidden = !L.hidden; commit(); });
  act('#iFront', () => { arr.splice(idx(), 1); arr.push(L); commit(); }); act('#iBottom', () => { arr.splice(idx(), 1); arr.unshift(L); commit(); });
  act('#iFwd', () => { const i = idx(); if (i < arr.length - 1) { [arr[i], arr[i + 1]] = [arr[i + 1], arr[i]]; commit(); } });
  act('#iBack', () => { const i = idx(); if (i > 0) { [arr[i], arr[i - 1]] = [arr[i - 1], arr[i]]; commit(); } });
  act('#iSwap', () => openPicker((n) => { L.svg = n; L.colors = {}; delete L.aiDrawn; delete L.libraryPick; svgSource(n).then(() => commit()); }));
  act('#iOk', () => { delete L.aiDrawn; api('/api/ai/approve', { method: 'POST', body: { name: L.svg } }).catch(() => {}); commit(); toast('Marked as checked: it will not be flagged again'); });
  act('#iRedraw', async () => { const b2 = $('#iRedraw', box); const subject = $('#iSubj', box).value.trim(); if (!subject) return toast('Type what to draw, in English.', true); b2.disabled = true; b2.textContent = 'Drawing (up to a minute)…';
    try { const r = await api('/api/ai/draw', { method: 'POST', body: { subject } }); assetNames = await api('/api/svgs'); srcCache.delete(r.name); await svgSource(r.name); L.svg = r.name; L.colors = {}; L.subject = subject; commit(); toast('New drawing: ' + r.name); } catch (e) { toast(e.message, true, 8000); }
    b2.disabled = false; b2.textContent = 'Redraw'; });
  act('#iTint', () => { L.tint = L.tint ? null : '#ffffff'; if (!L.tint) delete L.tint; commit(); });
  act('#iColReset', () => { L.colors = {}; commit(); });
  act('#iBake', async () => { const src = await svgSource(L.svg); const name = prompt('Name for the new SVG (starts with st-)', 'st-' + L.svg.replace(/^st-/, '').slice(0, 40) + '-recolor'); if (!name) return; try { await api('/api/svgs', { method: 'POST', body: { name, svg: recolorSource(src, L.colors), note: 'recoloured ' + L.svg } }); srcCache.delete(name); L.svg = name; L.colors = {}; assetNames = await api('/api/svgs'); await svgSource(name); commit(); toast('Saved ' + name); } catch (e) { toast(e.message, true); } });
  const tb = $('#tbox', box); if (tb) tb.onchange = () => { L.box = tb.checked ? '#ffce00' : null; if (tb.checked) { L.color = '#101012'; L.pad = L.pad ?? 14 * U(); } else L.color = '#ffffff'; commit(); };
  const lk = $('#iLock', box); if (lk) lk.onchange = () => { L.locked = lk.checked; commit(false); };
  $$('[data-col]', box).forEach((el) => { el.oninput = () => { L.colors = { ...(L.colors || {}), [el.dataset.col]: el.value }; renderBoard(); }; el.onchange = () => commit(false); });
  $$('[data-loop]', box).forEach((el) => el.onchange = () => { const k = el.dataset.loop; if (k === 'type') L.loop = el.value ? { type: el.value } : null; else { if (el.value === '') delete L.loop[k]; else L.loop[k] = +el.value; } commit(); });
  $$('[data-anim]', box).forEach((el) => el.onchange = () => {
    const key = el.dataset.anim, p = el.dataset.p;
    if (p === 'type') { if (!el.value) L[key] = null; else L[key] = { ...(L[key] || { at: key === 'enter' ? 0.2 : 2, dur: key === 'enter' ? 0.45 : 0.3 }), type: el.value }; }
    else if (p === 'mode') { const toks = String(scene().narration).split(/\s+/).filter(Boolean); L[key].at = el.value === 'word' ? { word: (toks[0] || '').replace(/[^\p{L}\p{M}\p{N}'-]/gu, ''), nth: 0, offset: -0.1 } : 0.2; }
    else if (p === 'offset') L[key].at.offset = +el.value; else L[key][p] = +el.value;
    commit();
  });
  $$('[data-timeword]', box).forEach((el) => el.onchange = () => { const key = el.closest('[data-animkey]').dataset.animkey; const [w, n] = el.value.split('|'); if (w) { L[key].at = { word: w, nth: +n, offset: L[key].at?.offset ?? -0.1 }; commit(); } });
}

// ---------- preview playback ----------
function stopPlay() { if (playing) cancelAnimationFrame(playing.raf); playing = null; $('#bPlay').textContent = 'Play scene'; $('#bPlayAll').textContent = 'Play all'; }
function play(all) {
  if (playing) { stopPlay(); T = null; renderBoard(); return; }
  sel = null; renderInspector(); const t0 = performance.now(); let startScene = all ? 0 : cur; let acc = 0; if (all) { cur = 0; renderScenes(); }
  playing = { all }; $(all ? '#bPlayAll' : '#bPlay').textContent = 'Stop';
  const tick = (now) => { let t = (now - t0) / 1000 - acc; if (t > sceneDur()) { if (all && cur < P.scenes.length - 1) { acc += sceneDur(); cur++; renderScenes(); t = 0; } else { stopPlay(); T = null; if (all) cur = startScene; refresh(); return; } } T = t; renderBoard(); playing.raf = requestAnimationFrame(tick); };
  playing.raf = requestAnimationFrame(tick);
}

// ---------- dialogs ----------
function openPicker(onPick) {
  const b = modal.open(`<h2>Choose a drawing</h2><input id="pq" placeholder="Search" autofocus><div id="plist" style="display:grid;grid-template-columns:repeat(8,1fr);gap:6px;margin-top:10px;max-height:60vh;overflow:auto"></div><div class="row gap"><span></span><button id="pc">Cancel</button></div>`, true);
  const draw = () => { const q = $('#pq', b).value.toLowerCase(); $('#plist', b).innerHTML = assetNames.filter((n) => n.includes(q)).slice(0, 240).map((n) => `<div class="asset" data-n="${n}"><img loading="lazy" src="/svg/${n}.svg"><div>${n}</div></div>`).join(''); $$('.asset', b).forEach((a) => a.onclick = () => { modal.close(); onPick(a.dataset.n); }); };
  $('#pq', b).oninput = draw; $('#pc', b).onclick = modal.close; draw();
}
async function openProjects() {
  const { studio, mm } = await api('/api/projects');
  const b = modal.open(`<h2>Open</h2><div class="grid2"><div><h3>Studio projects</h3><div class="list">${studio.map((p) => `<div class="item"><div><b>${esc(p.title || p.name)}</b><span class="muted small">${p.name} · ${p.size} · ${p.scenes} scenes</span></div><button data-open="${p.name}">Open</button></div>`).join('') || '<div class="muted">None yet</div>'}</div></div>
    <div><h3>Mighty Mistakes scripts</h3><p class="muted small">Import makes an editable copy. The original script is never changed.</p><div class="list" style="max-height:55vh;overflow:auto">${mm.map((m) => `<div class="item"><div><b>${esc(m.title)}</b><span class="muted small">${m.file}</span></div><button data-imp="${m.file}">Import</button></div>`).join('')}</div></div></div><div class="row gap"><span></span><button id="pcl">Close</button></div>`, true);
  $('#pcl', b).onclick = modal.close;
  $$('[data-open]', b).forEach((x) => x.onclick = async () => { modal.close(); await load(x.dataset.open); });
  $$('[data-imp]', b).forEach((x) => x.onclick = async () => { try { const r = await api('/api/import-mm', { method: 'POST', body: { file: x.dataset.imp } }); modal.close(); await load(r.name); toast('Imported as ' + r.name); } catch (e) { toast(e.message, true); } });
}
const slugify = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'project';
let aiState = { ok: false, models: [] };
// Checks Ollama live (it may have started after this page loaded) and updates the badge.
async function refreshAI() {
  try { aiState = await api('/api/ai/status'); } catch { aiState = { ok: false, models: [] }; }
  window.__msPreferredModel = aiState.preferred || '';
  const pill = $('#aipill'); pill.textContent = aiState.ok ? (aiState.preferred ? 'AI: ' + aiState.preferred.replace(/^@[a-z]+\//, '') : aiState.ollama ? 'AI: built-in + Ollama' : 'AI: built-in + cloud') : 'AI: built-in'; pill.title = 'AI settings'; pill.style.cursor = 'pointer'; pill.classList.toggle('ok', aiState.ok);
  return aiState;
}
const research = async (o) => { await refreshAI(); openResearch({ ...o, ai: aiState }); };
async function openWizard() {
  await refreshAI();
  const pal = [['#1e1e23', '#0a0a0c'], ['#1d2b4a', '#0b1020'], ['#2a1f4a', '#120c24'], ['#14332c', '#07160f'], ['#3a1f1f', '#160a0a'], ['#1f2f3a', '#0a141a']];
  const st = { sources: [], orient: 'vertical', w: 1080, h: 1920, length: 30, timing: 'narration', music: 'pad', palette: 0, mode: 'write', bg: 'plain' };
  const b = modal.open(`<h2>New video</h2>
   <div class="grid3"><div>${field('Name', '<input id="wname" value="my-video">')}</div><div>${field('Language (script, voice, captions)', `<select id="wlang">${langOptions('en')}</select>`)}</div><div>${field('Frames per second', '<select id="wfps"><option>30</option><option>25</option><option>24</option><option>60</option></select>')}</div></div>
   <h3>1 · Size and orientation</h3><div class="cards" id="worient">${Object.entries(PRESETS).map(([k, v]) => `<div class="card ${k === 'vertical' ? 'on' : ''}" data-o="${k}"><div class="shape" style="width:${v.width / 40}px;height:${v.height / 40}px"></div>${v.label}<div class="muted small">${v.width}×${v.height}</div></div>`).join('')}<div class="card" data-o="custom"><div class="shape" style="width:30px;height:30px;border:1px dashed #666;background:none"></div>Custom<div class="grid2" style="margin-top:6px"><input id="wcw" type="number" value="1280"><input id="wch" type="number" value="720"></div></div></div>
   <h3 style="margin-top:14px">2 · Length and timing</h3><div class="grid3">${field('Target length (seconds)', '<input id="wlen" type="number" value="30" min="3">')}${field('Timing', '<select id="wtiming"><option value="narration">Narration voice sets the timing</option><option value="manual">No voice: I set each scene\'s seconds</option></select>')}${field('Music', '<select id="wmusic"><option value="pad">Calm pad</option><option value="arc">Tension → release</option><option value="none">None</option></select>')}</div>
   <div class="row gap" id="wvoicerow"><div class="field" style="flex:3"><label>Voice</label><select id="wvoice">${voiceOptions('en')}</select></div><button id="wvdl" class="primary" style="flex:1;margin-top:14px">Download voice</button><button id="wvprev" style="flex:1;margin-top:14px">Play sample</button></div>
   <div class="row gap" id="wspeedrow"><div class="field" style="flex:3"><label>Speaking speed: <b id="wspeedv">1.00×</b></label><input id="wspeed" type="range" min="0.8" max="1.4" step="0.05" value="1"></div><span class="muted small" style="flex:2">Faster keeps the same voice pitch. 1.1–1.2× suits Shorts.</span></div>
   <h3 style="margin-top:6px">3 · What the video says</h3>
   <div class="tabs" id="wtabs"><button data-m="write" class="on">I'll write it</button><button data-m="ai">AI writes it</button><button data-m="blank">Empty board</button></div>
   <div id="wm-write"><button id="wres" class="wide" style="margin:0 0 6px">Research the topic online (official sources)</button><textarea id="wlines" rows="7" placeholder="One line per scene. Optional: LABEL | Headline | Narration\nExample:\nTHE HABIT | Ice to the brim | Will your full iced glass overflow as it melts?\nTHE ANSWER | Level stays put | Floating ice already pushes aside its own weight in water."></textarea><p class="muted small">Built-in layout picks drawings from your library by the words in each line, places them, adds headlines and syncs each entrance to its word. Everything stays editable.</p></div>
   <div id="wm-ai" class="hidden"><div class="grid3">${field('Topic', '<input id="wtopic" placeholder="why ice does not overflow a full glass">')}${field('Scenes', '<input id="wscenes" type="number" value="6" min="2" max="12">')}${field('Model', `<select id="wmodel">${modelOptions(aiState.models, 'text') || '<option value="">No AI model (click the AI button) · Ollama not running</option>'}</select>`)}</div><button id="wai" ${aiState.ok && aiState.models.length ? '' : 'disabled'}>Write with AI</button> <button id="waicheck">Check again</button> <span id="waist" class="muted small">${aiState.ok && aiState.models.length ? 'The script appears in the box below so you can check and edit it.' : esc(aiState.hint || 'Ollama is not running.')}</span><button id="wres2" class="wide" style="margin-top:8px">Research online first (recommended for news and schemes)</button><textarea id="wlines2" rows="6" style="margin-top:8px" placeholder="AI script appears here"></textarea></div>
   <div id="wm-blank" class="hidden">${field('Number of empty scenes', '<input id="wblank" type="number" value="5" min="1" max="30">')}</div>
   <div class="row gap" style="margin-top:10px"><div class="field" style="flex:1"><label>Scene design</label><select id="wtpl"><option value="explainer">Explainer: headline, big icon, key-fact badge (recommended)</option><option value="dialogue">Debate / Q&amp;A: two people, two voices</option><option value="classic">Classic: drawings from the library</option></select></div>
   <label class="small" style="flex:1;margin-top:16px"><input type="checkbox" id="wai2" ${aiState.ok && aiState.models.length ? 'checked' : 'disabled'}> Let AI design each scene (headline, icon, key fact)${aiState.ok ? '' : ' · needs Ollama'}</label></div>
   <div class="row gap" id="wmainrow" style="margin:8px 0 0"><div class="field" style="flex:2"><label>Main character or topic picture (optional)</label><input id="wmain" placeholder="e.g. Shiva, farmer, train, शिव"></div><span class="muted small" style="flex:3;margin-top:16px">Shown whenever a scene has no picture of its own. Taken from the library (your uploads too); if it is missing and AI is on, Ollama draws it.</span></div>
   <div id="wdlg" class="hidden" style="margin-top:8px;padding:10px;border:1px solid #333;border-radius:10px">
     <p class="small" style="margin:0 0 8px"><b>Two-person script.</b> One line per turn, starting with who speaks: <code>Q:</code> / <code>A:</code>, <code>सवाल:</code> / <code>जवाब:</code>, <code>P1:</code> / <code>P2:</code> or names like <code>Riya:</code> / <code>Aman:</code>. Optional headline: <code>Q: Headline | what she says</code>. Lines without a name alternate automatically.</p>
     ${[0, 1].map((i) => `<div class="row gap" style="margin:0 0 6px"><div class="field" style="flex:2"><label>Speaker ${i + 1} name</label><input id="wsn${i}" placeholder="from the script"></div><div class="field" style="flex:3"><label>Voice</label><select id="wsv${i}"></select></div><div class="field" style="flex:1.2"><label>Picture</label><select id="wsa${i}">${AVATARS.map(([v, l], k) => `<option value="${v}" ${k === i ? 'selected' : ''}>${l}</option>`).join('')}</select></div><button id="wsd${i}" class="primary" style="flex:1;margin-top:14px">Download voice</button><button id="wsp${i}" style="flex:1;margin-top:14px">Play sample</button></div>`).join('')}
     <div id="wdlgprev" class="muted small"></div>
   </div>
   <div id="wdlghint" class="hidden small" style="margin-top:6px">This looks like a two-person script. <button id="wdlgon">Use Debate / Q&amp;A (two voices)</button></div>
   <h3 style="margin-top:10px">4 · Background</h3><div class="row gap" id="wbg" style="flex-wrap:wrap">${bgCards('plain')}</div><p class="muted small" style="margin:4px 0">Moving scenes (stars twinkle, waves and dunes drift) fit vertical, square and landscape. With "Plain colour", pick the colours below.</p><div class="row gap" id="wpal">${pal.map((p, i) => `<div class="card ${i ? '' : 'on'}" data-p="${i}" style="padding:0;height:42px;background:linear-gradient(${p[0]},${p[1]})"></div>`).join('')}</div>
   <div class="row gap" style="margin-top:14px"><span></span><button id="wcancel">Cancel</button><button id="wgo" class="primary">Create video</button></div>`, true);
  $$('#worient .card', b).forEach((c) => c.onclick = (e) => { if (e.target.tagName === 'INPUT') return; $$('#worient .card', b).forEach((x) => x.classList.remove('on')); c.classList.add('on'); st.orient = c.dataset.o; });
  $$('#wbg .card', b).forEach((c) => c.onclick = () => { $$('#wbg .card', b).forEach((x) => x.classList.remove('on')); c.classList.add('on'); st.bg = c.dataset.bg; $('#wpal', b).style.opacity = st.bg === 'plain' ? 1 : 0.35; });
  $$('#wpal .card', b).forEach((c) => c.onclick = () => { $$('#wpal .card', b).forEach((x) => x.classList.remove('on')); c.classList.add('on'); st.palette = +c.dataset.p; });
  $$('#wtabs button', b).forEach((t) => t.onclick = () => { $$('#wtabs button', b).forEach((x) => x.classList.remove('on')); t.classList.add('on'); st.mode = t.dataset.m; ['write', 'ai', 'blank'].forEach((m) => $('#wm-' + m, b).classList.toggle('hidden', m !== st.mode)); });
  $('#wcancel', b).onclick = modal.close;
  // Debate / Q&A: two speakers with their own voices; the main voice menu is not used.
  const isDlg = () => $('#wtpl', b).value === 'dialogue';
  const fillSpeakerVoices = () => { const l = $('#wlang', b).value, pair = pairVoices(l); [0, 1].forEach((i) => { const sel = $('#wsv' + i, b); sel.innerHTML = voiceOptions(l, pair[i]); sel.dispatchEvent(new Event('change')); }); };
  [0, 1].forEach((i) => { wireVoiceDownload($('#wsv' + i, b), $('#wsd' + i, b), (v) => { $('#wsv' + i, b).innerHTML = voiceOptions($('#wlang', b).value, v); }); $('#wsp' + i, b).onclick = (e) => previewVoice($('#wsv' + i, b).value, +$('#wspeed', b).value, e.target); });
  const scriptText = () => (st.mode === 'ai' ? $('#wlines2', b).value : $('#wlines', b).value);
  const dlgPreview = () => {
    const t = scriptText(); $('#wdlghint', b).classList.toggle('hidden', isDlg() || !looksLikeDialogue(t));
    if (!isDlg()) return; const r = parseDialogue(t, $('#wlang', b).value);
    [0, 1].forEach((i) => { $('#wsn' + i, b).placeholder = r.names[i]; });
    const n = [0, 1].map((i) => r.lines.filter((l) => l.speaker === i).length);
    $('#wdlgprev', b).textContent = r.lines.length ? `${r.lines.length} turns: ${$('#wsn0', b).value || r.names[0]} ${n[0]}, ${$('#wsn1', b).value || r.names[1]} ${n[1]}.${r.tagged ? '' : ' No names found, so the lines alternate.'}${r.warnings.length ? ' ⚠ ' + r.warnings.join(' ') : ''}` : '';
  };
  const syncTpl = () => { const d = isDlg(); $('#wdlg', b).classList.toggle('hidden', !d); $('#wvoicerow', b).style.display = d || $('#wtiming', b).value === 'manual' ? 'none' : ''; $('#wai2', b).closest('label').lastChild.textContent = d ? ' Let AI pick a picture for each turn and draw missing ones' + (aiState.ok ? '' : ' · needs Ollama') : ' Let AI design each scene (headline, icon, key fact)' + (aiState.ok ? '' : ' · needs Ollama'); if (d) { if (!$('#wsv0', b).options.length) fillSpeakerVoices(); $('#wlines', b).placeholder = $('#wlang', b).value === 'hi' ? 'सवाल: सीएम कमल योजना क्या है?\nजवाब: यह यूपी की महिलाओं के लिए नई योजना है।\nसवाल: पैसा कितना मिलेगा?\nजवाब: कुल ₹20,000, पहली किस्त ₹10,000 की।' : 'Q: Does a full iced glass overflow as the ice melts?\nA: No. Floating ice already pushes aside its own weight in water.\nQ: So the level stays the same?\nA: Exactly, it stays put.'; } dlgPreview(); };
  $('#wtpl', b).addEventListener('change', syncTpl);
  $('#wdlgon', b).onclick = () => { $('#wtpl', b).value = 'dialogue'; syncTpl(); };
  ['#wlines', '#wlines2'].forEach((id) => $(id, b).addEventListener('input', dlgPreview)); ['#wsn0', '#wsn1'].forEach((id) => $(id, b).addEventListener('input', dlgPreview));
  $('#wlang', b).addEventListener('change', () => { fillSpeakerVoices(); syncTpl(); });
  wireVoiceDownload($('#wvoice', b), $('#wvdl', b), (v) => { $('#wvoice', b).innerHTML = voiceOptions($('#wlang', b).value, v); });
  const syncLang = () => { const l = $('#wlang', b).value; $('#wvoice', b).innerHTML = voiceOptions(l); $('#wvoice', b).dispatchEvent(new Event('change')); $('#wlines', b).placeholder = l === 'hi' ? 'हर सीन के लिए एक लाइन। चाहें तो: लेबल | हेडलाइन | नैरेशन | pictures: farmer, money\nउदाहरण:\nसवाल | क्या गिलास छलकेगा? | क्या पूरा भरा गिलास बर्फ पिघलने पर छलक जाएगा?' : $('#wlines', b).placeholder; };
  $('#wlang', b).onchange = syncLang; $('#wtiming', b).onchange = () => { const m = $('#wtiming', b).value === 'manual'; $('#wvoicerow', b).style.display = m || isDlg() ? 'none' : ''; $('#wspeedrow', b).style.display = m ? 'none' : ''; };
  $('#wspeed', b).oninput = () => { $('#wspeedv', b).textContent = (+$('#wspeed', b).value).toFixed(2) + '×'; };
  $('#wvprev', b).onclick = (e) => previewVoice($('#wvoice', b).value, +$('#wspeed', b).value, e.target);
  const setModels = () => { const l = $('#wlang', b).value; $('#wmodel', b).innerHTML = modelOptions(aiState.models, l === 'hi' ? 'hi' : 'text') || '<option value="">No AI model (click the AI button) · Ollama not running</option>'; $('#wai', b).disabled = !(aiState.ok && aiState.models.length); $('#waist', b).textContent = aiState.ok && aiState.models.length ? 'The script appears in the box below so you can check and edit it.' : (aiState.hint || 'Ollama is not running.'); };
  $('#waicheck', b).onclick = async () => { await refreshAI(); setModels(); toast(aiState.ok ? `AI models: ${aiState.models.join(', ')}` : aiState.hint, !aiState.ok); };
  $('#wlang', b).addEventListener('change', setModels); setModels();
  const research = (target) => openResearch({ api, toast, ai: aiState, mode: 'video', language: $('#wlang', b).value, topic: $('#wtopic', b)?.value || '', scenes: +$('#wscenes', b).value || 6, length: +$('#wlen', b).value || 30, onInsert: (text, srcs, how, title) => { const t = $(target, b); t.value = how === 'append' && t.value.trim() ? t.value.trim() + '\n' + text : text; for (const x of srcs) if (!st.sources.some((y) => y.url === x.url)) st.sources.push(x); if (title && (!$('#wname', b).value || $('#wname', b).value === 'my-video')) $('#wname', b).value = slugify(title); toast(`Inserted. ${st.sources.length} source${st.sources.length === 1 ? '' : 's'} will be saved with the project.`); } });
  $('#wres', b).onclick = async () => { await refreshAI(); setModels(); research('#wlines'); }; $('#wres2', b).onclick = async () => { await refreshAI(); setModels(); research('#wlines2'); };
  $('#wai', b).onclick = async () => { const s = $('#waist', b); localStorage.setItem('studio-model-' + ($('#wlang', b).value === 'hi' ? 'hi' : 'text'), $('#wmodel', b).value); s.textContent = 'Writing… (a small model on an 8 GB Mac can take a minute)'; try { const r = await api('/api/ai/script', { method: 'POST', body: { model: $('#wmodel', b).value, topic: $('#wtopic', b).value, scenes: +$('#wscenes', b).value, length: +$('#wlen', b).value, language: $('#wlang', b).value } }); $('#wlines2', b).value = r.lines.map((l) => `${l.label} | ${l.headline} | ${l.narration}${l.pictures ? ' | pictures: ' + l.pictures : ''}`).join('\n'); if (!$('#wname', b).value || $('#wname', b).value === 'my-video') $('#wname', b).value = slugify(r.title); s.textContent = r.note; } catch (e) { s.textContent = e.message; } };
  $('#wgo', b).onclick = async () => {
    const preset = PRESETS[st.orient]; const width = preset ? preset.width : +$('#wcw', b).value, height = preset ? preset.height : +$('#wch', b).value;
    const text = st.mode === 'ai' ? $('#wlines2', b).value : $('#wlines', b).value;
    let lines = text.split('\n').map((x) => x.replace(/^\s*(?:[•●▪◦*\-–—]+|\(?\d{1,2}[.)]|[०-९]{1,2}[.)])\s*/, '').trim()).filter((x) => x && /[\p{L}\p{N}]/u.test(x)).map((x) => { const p = x.split('|').map((y) => y.trim()); let pictures = ''; if (p.length > 1 && /^pictures?:/i.test(p.at(-1))) pictures = p.pop().replace(/^pictures?:\s*/i, ''); const o = p.length >= 3 ? { label: p[0], headline: p[1], narration: p.slice(2).join(' ') } : p.length === 2 ? { headline: p[0], narration: p[1] } : { narration: p[0] }; return { ...o, pictures }; });
    let speakers = null, dlgWarn = [];
    if (isDlg() && st.mode !== 'blank') { const r = parseDialogue(text, $('#wlang', b).value); lines = r.lines; dlgWarn = r.warnings; speakers = [0, 1].map((i) => ({ name: $('#wsn' + i, b).value.trim() || r.names[i], voice: $('#wsv' + i, b).value, avatar: $('#wsa' + i, b).value })); }
    if (isDlg() && [0, 1].some((i) => needsDownload($('#wsv' + i, b).value)) && $('#wtiming', b).value === 'narration') { toast('A chosen voice is not on this computer yet: press its Download / Set up button first.', true); return; }
    if (st.mode === 'blank') lines = Array.from({ length: +$('#wblank', b).value || 3 }, (_, i) => ({ headline: 'Scene ' + (i + 1), narration: '' }));
    if (!lines.length) { toast('Write at least one line, or pick "Empty board".', true); return; }
    const timing = $('#wtiming', b).value; const go = $('#wgo', b); go.disabled = true; go.textContent = $('#wai2', b).checked ? (isDlg() ? 'AI is picking and drawing pictures…' : 'AI is designing the scenes…') : 'Creating…';
    try {
      const proj = await api('/api/autolayout', { method: 'POST', body: { width, height, fps: +$('#wfps', b).value, timing, language: $('#wlang', b).value, voice: isDlg() ? $('#wsv0', b).value : $('#wvoice', b).value, speed: +$('#wspeed', b).value, template: $('#wtpl', b).value, ai: $('#wai2', b).checked, speakers, mainCharacter: $('#wmain', b).value.trim(), series: $('#wname', b).value, music: $('#wmusic', b).value, length: +$('#wlen', b).value, palette: st.palette, seed: Math.floor(Math.random() * 6), title: $('#wname', b).value, lines, labels: lines.some((l) => l.label) } });
      if (st.sources.length) proj.sources = st.sources;
      if (st.bg !== 'plain') applyBackground(proj, st.bg);
      if (st.mode === 'blank') proj.scenes.forEach((s) => { s.layers = s.layers.filter((l) => l.role === 'headline'); s.narration = ''; });
      let name = slugify($('#wname', b).value); const { studio } = await api('/api/projects'); let n = name, k = 2; while (studio.some((p) => p.name === n)) n = `${name}-${k++}`;
      await api('/api/project/' + n, { method: 'PUT', body: proj }); modal.close(); await load(n); toast(`Created ${n}: ${proj.scenes.length} scenes. ${proj.aiNote ? proj.aiNote + '. ' : ''}${dlgWarn.length ? dlgWarn.join(' ') + ' ' : ''}Drag anything to adjust it.`, !!dlgWarn.length, 7000);
    } catch (e) { toast(e.message, true); go.disabled = false; go.textContent = 'Create video'; }
  };
}
function openProjectSettings() {
  const c = P.captions, wm = P.watermark, bg = P.background;
  const b = modal.open(`<h2>Project settings</h2><div class="grid2"><div>
    ${field('Title', `<input id="ps-title" value="${esc(P.title)}">`)}
    <h3>Size</h3><div class="grid3">${field('Preset', `<select id="ps-preset"><option value="">custom</option>${Object.entries(PRESETS).map(([k, v]) => `<option value="${k}" ${v.width === W() && v.height === H() ? 'selected' : ''}>${v.label}</option>`).join('')}</select>`)}${field('Width', `<input id="ps-w" type="number" value="${W()}">`)}${field('Height', `<input id="ps-h" type="number" value="${H()}">`)}</div>
    <label class="small"><input type="checkbox" id="ps-refit" checked> Move and resize layers to fit the new size</label>
    <div class="grid3" style="margin-top:8px">${field('FPS', `<select id="ps-fps">${[24, 25, 30, 60].map((f) => `<option ${P.video.fps === f ? 'selected' : ''}>${f}</option>`).join('')}</select>`)}${field('Timing', `<select id="ps-timing"><option value="narration" ${P.timing === 'narration' ? 'selected' : ''}>Narration</option><option value="manual" ${P.timing === 'manual' ? 'selected' : ''}>Manual</option></select>`)}${field('Music', `<select id="ps-music">${['pad', 'arc', 'none'].map((m) => `<option ${P.music === m ? 'selected' : ''}>${m}</option>`).join('')}</select>`)}</div>
    <div class="grid2">${field('Language', `<select id="ps-lang">${langOptions(P.language)}</select>`)}<div class="field"><label>Voice</label><div class="row gap" style="margin:0"><select id="ps-voice" style="flex:3">${voiceOptions(P.language, P.voice)}</select><button id="ps-vdl" class="primary" style="flex:1">Download voice</button><button id="ps-vprev" style="flex:1">Play sample</button></div></div></div>
    ${P.speakers?.length ? `<h3>Two voices</h3>${P.speakers.map((x, i) => `<div class="row gap" style="margin:0 0 6px"><div class="field" style="flex:2"><label>Speaker ${i + 1}</label><input id="ps-sn${i}" value="${esc(x.name)}"></div><div class="field" style="flex:3"><label>Voice</label><select id="ps-sv${i}">${voiceOptions(P.language, x.voice)}</select></div><button id="ps-sd${i}" class="primary" style="flex:1;margin-top:14px">Download voice</button><button id="ps-sp${i}" style="flex:1;margin-top:14px">Play sample</button></div>`).join('')}` : ''}
    <div class="grid3"><div class="field"><label>Speaking speed: <b id="ps-speedv">${(+P.speed || 1).toFixed(2)}×</b></label><input id="ps-speed" type="range" min="0.8" max="1.4" step="0.05" value="${P.speed || 1}"></div>${field('Music turns at scene', `<input id="ps-turn" type="number" min="1" value="${(P.turnScene ?? P.audio?.turnScene ?? Math.floor(P.scenes.length * 0.6)) + 1}">`)}</div>
    </div><div>
    <h3>Captions</h3><div class="grid2">${field('Show captions', `<input type="checkbox" id="ps-cap" ${c.on ? 'checked' : ''}>`)}${field('Highlight colour', `<input type="color" id="ps-hl" value="${c.highlight || '#ffce00'}">`)}</div><div class="grid2">${field('Position Y', `<input id="ps-cy" type="number" value="${c.y}">`)}${field('Size', `<input id="ps-cs" type="number" value="${c.size}">`)}</div>
    <h3>Branding</h3><div class="grid2">${field('Watermark', `<input type="checkbox" id="ps-wm" ${wm.on ? 'checked' : ''}>`)}${field('End card', `<input type="checkbox" id="ps-end" ${P.endCard ? 'checked' : ''}>`)}</div>${field('Watermark text', `<input id="ps-wmt" value="${esc(wm.text)}">`)}
    <h3>Sources (${(P.sources || []).length})</h3><div class="small" style="max-height:90px;overflow:auto">${(P.sources || []).map((x, i) => `<div>${i + 1}. <a href="${esc(x.url)}" target="_blank" style="color:#9fb8f0">${esc(x.title)}</a>${x.date ? ' · ' + esc(x.date) : ''}</div>`).join('') || '<span class="muted">None. Use Research to add some.</span>'}</div>
    <h3>Moving background</h3><div class="row gap" id="ps-bgtpl" style="flex-wrap:wrap">${bgCards(P.bgTemplate || 'plain')}</div>
    <h3>Default background</h3><div class="row gap"><select id="ps-bgt"><option value="gradient" ${bg.type === 'gradient' ? 'selected' : ''}>Gradient</option><option value="solid" ${bg.type === 'solid' ? 'selected' : ''}>Solid</option></select><input type="color" id="ps-bg1" value="${bg.type === 'solid' ? bg.color : bg.from}"><input type="color" id="ps-bg2" value="${bg.to || '#000000'}"></div>
    </div></div><div class="row gap" style="margin-top:14px"><span></span><button id="ps-x">Cancel</button><button id="ps-ok" class="primary">Apply</button></div>`, true);
  $('#ps-preset', b).onchange = (e) => { const p = PRESETS[e.target.value]; if (p) { $('#ps-w', b).value = p.width; $('#ps-h', b).value = p.height; } };
  $('#ps-x', b).onclick = modal.close;
  let bgPick = P.bgTemplate || 'plain';
  $$('#ps-bgtpl .card', b).forEach((c) => c.onclick = () => { $$('#ps-bgtpl .card', b).forEach((x) => x.classList.remove('on')); c.classList.add('on'); bgPick = c.dataset.bg; });
  wireVoiceDownload($('#ps-voice', b), $('#ps-vdl', b), (v) => { $('#ps-voice', b).innerHTML = voiceOptions($('#ps-lang', b).value, v); });
  $('#ps-lang', b).onchange = () => { const l = $('#ps-lang', b).value; $('#ps-voice', b).innerHTML = voiceOptions(l); $('#ps-voice', b).dispatchEvent(new Event('change')); };
  $('#ps-speed', b).oninput = () => { $('#ps-speedv', b).textContent = (+$('#ps-speed', b).value).toFixed(2) + '×'; };
  $('#ps-vprev', b).onclick = (e) => previewVoice($('#ps-voice', b).value, +$('#ps-speed', b).value, e.target);
  (P.speakers || []).forEach((x, i) => { wireVoiceDownload($('#ps-sv' + i, b), $('#ps-sd' + i, b), (v) => { $('#ps-sv' + i, b).innerHTML = voiceOptions($('#ps-lang', b).value, v); }); $('#ps-sp' + i, b).onclick = (e) => previewVoice($('#ps-sv' + i, b).value, +$('#ps-speed', b).value, e.target); });
  if (P.speakers?.length) $('#ps-lang', b).addEventListener('change', () => { const l = $('#ps-lang', b).value, pair = pairVoices(l); P.speakers.forEach((x, i) => { $('#ps-sv' + i, b).innerHTML = voiceOptions(l, pair[i]); $('#ps-sv' + i, b).dispatchEvent(new Event('change')); }); });
  $('#ps-ok', b).onclick = async () => {
    // Speaker names and voices; a new name is replaced on every name tag.
    (P.speakers || []).forEach((x, i) => { const nn = $('#ps-sn' + i, b).value.trim() || x.name; if (nn !== x.name) P.scenes.forEach((s2) => { if (s2.label === x.name) s2.label = nn; s2.layers.forEach((l2) => { if (l2.kind === 'text' && l2.text === x.name) l2.text = nn; }); }); x.name = nn; x.voice = $('#ps-sv' + i, b).value; });
    const nw = Math.round(+$('#ps-w', b).value / 2) * 2, nh = Math.round(+$('#ps-h', b).value / 2) * 2;
    if (nw !== W() || nh !== H()) { if ($('#ps-refit', b).checked) P = defaults(await api('/api/refit', { method: 'POST', body: { project: P, width: nw, height: nh } })); else P.video = { ...P.video, width: nw, height: nh }; }
    P.title = $('#ps-title', b).value; $('#title').value = P.title; P.video.fps = +$('#ps-fps', b).value; P.timing = $('#ps-timing', b).value; P.music = $('#ps-music', b).value; P.language = $('#ps-lang', b).value; P.voice = $('#ps-voice', b).value; P.speed = +$('#ps-speed', b).value; P.turnScene = Math.max(0, +$('#ps-turn', b).value - 1);
    P.captions = { ...P.captions, on: $('#ps-cap', b).checked, highlight: $('#ps-hl', b).value, y: +$('#ps-cy', b).value, size: +$('#ps-cs', b).value };
    P.watermark = { ...P.watermark, on: $('#ps-wm', b).checked, text: $('#ps-wmt', b).value }; P.endCard = $('#ps-end', b).checked;
    P.background = $('#ps-bgt', b).value === 'solid' ? { type: 'solid', color: $('#ps-bg1', b).value } : { type: 'gradient', from: $('#ps-bg1', b).value, to: $('#ps-bg2', b).value };
    if (bgPick !== (P.bgTemplate || 'plain') || P.bgTemplate) applyBackground(P, bgPick);
    modal.close(); await preload(); commit();
  };
}
// Add SVG files to the library: you say where they come from (licence), the server cleans them for video.
async function openUpload(files) {
  files = files.filter((f) => /\.svg$/i.test(f.name) || f.type === 'image/svg+xml');
  if (!files.length) return toast('Choose .svg files.', true);
  const texts = await Promise.all(files.map((f) => f.text()));
  const b = modal.open(`<h2>Add ${files.length} SVG file${files.length > 1 ? 's' : ''} to the library</h2>
    <div class="small muted" style="max-height:90px;overflow:auto">${files.map((f) => esc(f.name)).join(' · ')}</div>
    <h3>Where are they from?</h3>
    <label class="small"><input type="radio" name="upsrc" value="own" checked> I made them, or the channel owns them</label><br>
    <label class="small"><input type="radio" name="upsrc" value="licence"> From someone else, with a free licence</label>
    <div id="uplic" class="hidden grid3" style="margin-top:6px">${field('Author or website (credit)', '<input id="upcredit" placeholder="e.g. Twemoji by Twitter">')}${field('Licence', '<select id="uplicence"><option>CC0 (public domain)</option><option>CC BY 4.0</option><option>CC BY-SA 4.0</option><option>MIT</option><option>Apache 2.0</option><option value="other">Other free licence…</option></select><input id="upother" class="hidden" placeholder="Licence name" style="margin-top:4px">')}${field('Link (optional)', '<input id="upurl" placeholder="https://…">')}</div>
    <p class="muted small">Only use drawings you have the right to use. The licence and credit are saved with each drawing and added to the video description when it is used. Files are cleaned for video: colours become solid, outline-only lines and photos are left out.</p>
    <div id="upres"></div>
    <div class="row gap" style="margin-top:10px"><span></span><button id="upx">Cancel</button><button id="upgo" class="primary">Add to library</button></div>`);
  $$('input[name=upsrc]', b).forEach((r) => r.onchange = () => $('#uplic', b).classList.toggle('hidden', $('input[name=upsrc]:checked', b).value !== 'licence'));
  $('#uplicence', b).onchange = () => $('#upother', b).classList.toggle('hidden', $('#uplicence', b).value !== 'other');
  $('#upx', b).onclick = modal.close;
  $('#upgo', b).onclick = async () => {
    const source = $('input[name=upsrc]:checked', b).value; const licence = $('#uplicence', b).value === 'other' ? $('#upother', b).value.trim() : $('#uplicence', b).value;
    const go = $('#upgo', b); go.disabled = true; go.textContent = 'Adding…';
    try {
      const r = await api('/api/svgs/import', { method: 'POST', body: { source, credit: $('#upcredit', b).value, licence, url: $('#upurl', b).value, files: files.map((f, i) => ({ name: f.name, svg: texts[i] })) } });
      assetNames = await api('/api/svgs'); renderLibrary();
      const ok = r.results.filter((x) => x.name);
      $('#upres', b).innerHTML = `<h3>${ok.length} added${r.results.length - ok.length ? `, ${r.results.length - ok.length} not added` : ''}</h3><div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px;max-height:45vh;overflow:auto">${r.results.map((x) => `<div class="asset" style="cursor:default">${x.name ? `<img src="/svg/${x.name}.svg?${Date.now()}" alt=""><div><b>${esc(x.name)}</b></div>` : `<div style="color:#f77">${esc(x.file)}: ${esc(x.error)}</div>`}${(x.warnings || []).map((w) => `<div class="muted small">⚠ ${esc(w)}</div>`).join('')}</div>`).join('')}</div>`;
      go.textContent = 'Done'; go.disabled = false; go.onclick = modal.close; $('#upx', b).classList.add('hidden');
      toast(`${ok.length} drawing${ok.length === 1 ? '' : 's'} added to the library (search "st-up").`);
    } catch (e) { toast(e.message, true); go.disabled = false; go.textContent = 'Add to library'; }
  };
}
let lastJob = null;
async function openRender() {
  await save();
  const past = await api('/api/renders/' + NAME).catch(() => []);
  const b = modal.open(`<h2>Render “${esc(P.title)}”</h2><p class="muted">${W()}×${H()} · ${P.video.fps} fps · ${LANGS[P.language]?.name || 'English'} · ${P.timing === 'narration' ? 'voice ' + P.voice : 'manual timing, no voice'} · music: ${P.music} · about ${P.scenes.reduce((s, _, i) => s + sceneDur(i), 0).toFixed(0)} s</p>
    <div class="row gap"><button id="rDraft" class="primary">Render draft (fast)</button><button id="rFinal">Render final (best quality)</button>${P.source?.mm ? '<button id="rExport">Export to Mighty Mistakes (render-v3)</button>' : ''}<button id="rClose">Close</button></div>
    <div id="rprog"></div><h3 style="margin-top:14px">Earlier renders</h3><div class="list">${past.map((r) => `<div class="item"><div><b>${r.dir}</b><span class="muted small">${r.width}×${r.height} · ${r.duration.toFixed(1)} s${r.warnings.length ? ' · ' + r.warnings.length + ' warnings' : ''}</span></div><button data-show="${r.dir}">Watch</button></div>`).join('') || '<div class="muted small">None yet</div>'}</div>`, true);
  $('#rClose', b).onclick = modal.close;
  $$('[data-show]', b).forEach((x) => x.onclick = () => { $('#rprog', b).innerHTML = player(x.dataset.show); });
  const go = async (quality) => {
    try { lastJob = await api('/api/render/' + NAME, { method: 'POST', body: { quality } }); } catch (e) { toast(e.message, true); return; }
    const steps = ['timeline', 'voice', 'layers', 'captions', 'audio', 'encode', 'finish'];
    const poll = async () => {
      if (!$('#rprog')) return; const j = await api('/api/jobs/' + lastJob.id);
      const ci = steps.indexOf(j.step);
      $('#rprog').innerHTML = `<div class="steps">${steps.map((s, i) => `<span class="${j.state === 'done' || i < ci ? 'done' : i === ci ? 'cur' : ''}">${s}</span>`).join('')}</div>${j.state === 'running' ? `<p>Rendering… ${Math.round((Date.now() - j.started) / 1000)} s <button id="rCancel">Cancel</button></p>` : ''}${j.state === 'failed' ? `<p style="color:#ff8b7d">Render failed: ${esc(j.error || 'see log')}</p>` : ''}${j.state === 'done' ? player(j.result.video.split('/').slice(-2, -1)[0], j.result) : ''}<details ${j.state === 'failed' ? 'open' : ''}><summary class="muted small">Log</summary><pre class="log">${esc(j.log.join('\n'))}</pre></details>`;
      const c = $('#rCancel'); if (c) c.onclick = () => api(`/api/jobs/${j.id}/cancel`, { method: 'POST' });
      if (j.state === 'running') setTimeout(poll, 1000);
    };
    poll();
  };
  $('#rDraft', b).onclick = () => go('draft'); $('#rFinal', b).onclick = () => go('final');
  const ex = $('#rExport', b); if (ex) ex.onclick = async () => { try { const r = await api('/api/export-mm/' + NAME, { method: 'POST' }); $('#rprog', b).innerHTML = `<div class="hint">Wrote <b>${esc(r.file)}</b> in your project folder (the original script is unchanged).<br>To render it with render-v3 and its QC, run in Terminal: <span class="kbd">${esc(r.command)}</span><br>${esc(r.note)}</div>`; } catch (e) { toast(e.message, true); } };
}
function player(dir, r) { return `<div style="margin-top:10px"><video controls autoplay src="/renders/${dir}/video.mp4"></video><p class="muted small">Saved in: ${esc(window.__msRendersDir || 'studio/renders')}/${esc(dir)}/video.mp4${r?.warnings?.length ? '<br>Warnings: ' + esc(r.warnings.join('; ')) : ''}</p></div>`; }
async function openAI() { await openAISettings({ api, toast, modal, refreshAI }); }

// ---------- wiring ----------
async function init() {
  $$('.tabs button[data-tab]').forEach((b) => b.onclick = () => { $$('.tabs button[data-tab]').forEach((x) => x.classList.toggle('on', x === b)); $$('.tab').forEach((t) => t.classList.toggle('on', t.id === 'tab-' + b.dataset.tab)); if (b.dataset.tab === 'library' && !$('#lib').children.length) renderLibrary(); });
  $('#board').addEventListener('pointerdown', onDown); $('#board').addEventListener('pointermove', onMove); $('#board').addEventListener('pointerup', onUp);
  $('#stage').addEventListener('dragover', (e) => e.preventDefault());
  $('#stage').addEventListener('drop', (e) => { e.preventDefault(); const n = e.dataTransfer.getData('text/svg-name'); if (n) { const p = boardPoint(e); addSvgLayer(n, p.x, p.y); } });
  $('#lib').addEventListener('dragstart', (e) => { const a = e.target.closest('.asset'); if (a) e.dataTransfer.setData('text/svg-name', a.dataset.name); });
  $('#lib').addEventListener('click', (e) => { const a = e.target.closest('.asset'); if (a) addSvgLayer(a.dataset.name); });
  $('#libmore').addEventListener('click', (e) => { if (e.target.id === 'libMoreBtn') renderLibrary(false); });
  $('#libq').oninput = () => renderLibrary();
  $('#scenes').onclick = (e) => { const s = e.target.closest('.scene'); if (s) { stopPlay(); T = null; cur = +s.dataset.i; sel = null; refresh(); } };
  $('#bAddScene').onclick = () => addScene(false); $('#bDupScene').onclick = () => addScene(true);
  $('#bDelScene').onclick = () => { if (P.scenes.length < 2) return toast('A video needs at least one scene', true); if (!confirm('Delete scene ' + (cur + 1) + '?')) return; P.scenes.splice(cur, 1); cur = Math.max(0, cur - 1); sel = null; commit(); };
  $('#bUpScene').onclick = () => { if (cur > 0) { [P.scenes[cur - 1], P.scenes[cur]] = [P.scenes[cur], P.scenes[cur - 1]]; cur--; commit(); } };
  $('#bDownScene').onclick = () => { if (cur < P.scenes.length - 1) { [P.scenes[cur + 1], P.scenes[cur]] = [P.scenes[cur], P.scenes[cur + 1]]; cur++; commit(); } };
  $('#bAutoScene').onclick = async () => { const sc = scene(); if (!sc.narration?.trim()) return toast('Write this scene\'s narration first (it picks drawings by the words).', true); if (sc.layers.length && !confirm('Replace this scene\'s layers with a new automatic layout?')) return; const head = sc.layers.find((l) => l.role === 'headline'); const lab = sc.layers.find((l) => l.role === 'label'); await refreshAI(); const all = P.scenes.map((s2) => ({ narration: s2.narration || '', speaker: s2.speaker || 0, headline: P.template === 'dialogue' ? s2.headline : undefined })); const r = await api('/api/autolayout', { method: 'POST', body: { width: W(), height: H(), timing: P.timing, language: P.language, template: P.template || 'explainer', speakers: P.speakers, mainCharacter: P.mainCharacter || '', ai: aiState.ok, series: P.title, seed: Math.floor(Math.random() * 6), lines: all } }); const rs = r.scenes[Math.min(cur, r.scenes.length - 1)]; sc.layers = rs.layers; sc.headline = rs.headline; sc.keywords = rs.keywords; sel = null; await preload(); commit(); };
  $('#bAutoAll').onclick = async () => {
    if (!P.scenes.some((s2) => s2.narration?.trim())) return toast('Write narration in the scenes first.', true);
    if (P.template === 'dialogue') { if (!confirm('Redo every scene with the two-person layout? Narration and speakers are kept; layers are replaced (Undo brings them back).')) return; const r = await api('/api/autolayout', { method: 'POST', body: { template: 'dialogue', split: false, width: W(), height: H(), timing: P.timing, language: P.language, speakers: P.speakers, mainCharacter: P.mainCharacter || '', series: P.title, lines: P.scenes.map((s2) => ({ speaker: s2.speaker || 0, narration: s2.narration || '' })) } }); r.scenes.forEach((rs, i) => { const s2 = P.scenes[i]; if (s2) { s2.layers = rs.layers; s2.headline = rs.headline; s2.keywords = rs.keywords; s2.label = rs.label; } }); sel = null; await preload(); commit(); toast('All scenes redone with the two-person layout'); return; }
    if (!confirm('Redesign every scene with the Explainer design? Narration is kept; layers are replaced (Undo brings them back).')) return;
    const btn = $('#bAutoAll'); btn.disabled = true; await refreshAI(); btn.textContent = aiState.ok ? 'AI is designing…' : 'Designing…';
    try {
      const r = await api('/api/autolayout', { method: 'POST', body: { width: W(), height: H(), timing: P.timing, language: P.language, template: 'explainer', ai: aiState.ok, mainCharacter: P.mainCharacter || '', series: P.title, seed: Math.floor(Math.random() * 6), lines: P.scenes.map((s2) => ({ narration: s2.narration || '' })) } });
      r.scenes.forEach((rs, i) => { const s2 = P.scenes[i]; if (!s2) return; s2.layers = rs.layers; s2.headline = rs.headline; s2.keywords = rs.keywords; s2.camera = rs.camera; s2.transition = i ? rs.transition : null; s2.background = rs.background; });
      P.template = 'explainer'; sel = null; await preload(); commit(); toast(r.aiNote || 'All scenes redesigned', false, 5000);
    } catch (e) { toast(e.message, true); }
    btn.disabled = false; btn.textContent = 'Redesign all scenes';
  };
  $('#bNew').onclick = openWizard; $('#bOpen').onclick = openProjects; $('#bProject').onclick = () => P && openProjectSettings();
  $('#bUndo').onclick = undo; $('#bRedo').onclick = redo; $('#bRender').onclick = () => P && openRender(); $('#aipill').onclick = openAI;
  $('#bPlay').onclick = () => play(false); $('#bPlayAll').onclick = () => play(true);
  $('#scrub').oninput = (e) => { stopPlay(); T = +e.target.value; if (T >= sceneDur() - 0.01) T = null; renderBoard(); };
  $('#guides').onchange = renderBoard;
  $('#title').onchange = (e) => { P.title = e.target.value; commit(false); };
  $('#bMaker').onclick = async () => { await refreshAI(); openMakerNow(); };
  $('#bUpload').onclick = () => $('#upfile').click();
  $('#upfile').onchange = (e) => { openUpload([...e.target.files]); e.target.value = ''; };
  $('#tab-library').addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.items || [])].some((i) => i.kind === 'file')) { e.preventDefault(); $('#tab-library').classList.add('dropping'); } });
  $('#tab-library').addEventListener('dragleave', () => $('#tab-library').classList.remove('dropping'));
  $('#tab-library').addEventListener('drop', (e) => { const fs2 = [...(e.dataTransfer?.files || [])]; if (!fs2.length) return; e.preventDefault(); $('#tab-library').classList.remove('dropping'); openUpload(fs2); });
  const openMakerNow = () => openMaker({ modal, toast, api, svgSource, compiledMarkup, aiState: () => aiState, onSaved: async (name, add) => { assetNames = await api('/api/svgs'); srcCache.delete(name); renderLibrary(); if (add && P) addSvgLayer(name); } });
  $('#modal').addEventListener('pointerdown', (e) => { if (e.target.id === 'modal') modal.close(); });
  window.addEventListener('resize', () => P && renderBoard());
  window.addEventListener('beforeunload', (e) => { if (dirty) { save(); e.preventDefault(); } });
  document.addEventListener('keydown', (e) => {
    if (!P || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) || !$('#modal').classList.contains('hidden')) return;
    const L = layer(), mod = e.metaKey || e.ctrlKey, k = e.shiftKey ? 10 : 1;
    if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
    else if (mod && e.key.toLowerCase() === 'd' && L) { e.preventDefault(); $('#iDup')?.click(); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && L) { e.preventDefault(); $('#iDel')?.click(); }
    else if (L && e.key.startsWith('Arrow')) { e.preventDefault(); const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; L.x += d[0] * k; L.y += d[1] * k; renderBoard(); syncInspectorNumbers(); clearTimeout(init.nt); init.nt = setTimeout(() => commit(false), 400); }
    else if (e.key === ' ') { e.preventDefault(); play(false); }
    else if (e.key === 'Escape') { sel = null; renderBoard(); renderInspector(); }
  });
  [assetNames, LANGS] = await Promise.all([api('/api/svgs'), api('/api/voices')]); await refreshAI();
  // The page files are read fresh, but layouts come from the running server: if that server is older, say so loudly.
  api('/api/version').then((v) => { if (v.build !== STUDIO_BUILD) throw new Error(v.build); }).catch((e) => {
    const bar = document.createElement('div'); bar.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:9999;background:#d8402f;color:#fff;padding:10px 14px;font:600 15px system-ui;text-align:center';
    bar.textContent = `Mighty Studio was updated, but an OLD server is still running (${/^20/.test(e.message) ? 'build ' + e.message : 'older build'}). New layouts will not work until you restart it: close every Terminal window running Studio, then double-click studio/start.command.`;
    document.body.appendChild(bar);
  });
  setInterval(() => { if ($('#modal').classList.contains('hidden')) refreshAI(); }, 30000);
  const tools = await api('/api/tools'); const miss = [!tools.ffmpeg && 'ffmpeg', tools.ffmpeg && !tools.libass && 'ffmpeg-full (run in Terminal: brew install ffmpeg-full)', !tools.kokoro && 'Kokoro voice', !tools.piper && 'Rohan Hindi voice engine (Terminal: python3 -m pip install --user piper-tts)'].filter(Boolean);
  window.__msDesktop = !!tools.desktop; window.__msRendersDir = tools.rendersDir || 'studio/renders';
  if (miss.length) toast(tools.desktop ? 'Part of the app is missing (' + miss.join(', ') + '). Please reinstall Mighty Studio.' : 'Rendering needs: ' + miss.join(', ') + '. See studio/README.md', true, 9000);
  const last = localStorage.getItem('studio-last');
  const { studio } = await api('/api/projects');
  if (last && studio.some((p) => p.name === last)) await load(last); else if (studio.length) await load(studio[0].name); else openWizard();
}
init().catch((e) => toast(e.message, true, 8000));
