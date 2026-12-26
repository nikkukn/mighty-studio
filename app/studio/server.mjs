#!/usr/bin/env node
// Mighty Studio: a local, offline board for building SVG videos. Start: node studio/server.mjs  ->  http://localhost:4321
// Runs only on this computer (127.0.0.1). No accounts, no internet, no credits. Optional local AI via Ollama.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { compileSvg } from '../lib/v3/svg.mjs';
import { defaults, fromMM, SLUG, recolorSource, backgroundSvg, expandHex, applyBackground, splitTurns } from './lib/project.mjs';
import { importSvg } from './lib/svgimport.mjs';
import { autoLayout, refit, explainerLayout, dialogueLayout, libraryPicture, stem as stemWord, ICONS, pickIcons, findInLibrary, guessSubject } from './lib/autolayout.mjs';
import * as AI from './lib/ollama.mjs';
import * as CLOUD from './lib/aiproviders.mjs';
import * as R from './lib/research.mjs';
import { findFfmpeg } from './lib/ffbin.mjs';
import { LANGS, synthesiseAsync, speakable, spokenPair, langOfVoice, PIPER, piperPath, piperInstalled, parlerReady } from './lib/speech.mjs';

const BUILD = '2026-12-25 pictures-landscape'; // keep in step with STUDIO_BUILD in public/app.js
const STUDIO = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(STUDIO);
// DATA: where projects, renders, caches and the (growing) drawing library live. In the desktop app it is the user's
// "Mighty Studio" folder (MM_HOME); run from the repo it is the repo itself, exactly as before.
const DATA = process.env.MM_HOME || ROOT;
const DESKTOP = !!process.env.MM_HOME;
const SVG_DIR = path.join(DATA, 'assets', 'v3', 'svg');
const LIC = path.join(DATA, 'assets', 'v3', 'LICENSES.json');
const PROJ = DESKTOP ? path.join(DATA, 'projects') : path.join(STUDIO, 'projects'), RENDERS = DESKTOP ? path.join(DATA, 'renders') : path.join(STUDIO, 'renders');
const PYTHON = process.env.MM_PYTHON || 'python3';
const PORT = Number(process.env.STUDIO_PORT || 4321);
for (const d of [PROJ, RENDERS]) fs.mkdirSync(d, { recursive: true });
R.loadAuthorities(ROOT);

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.mp4': 'video/mp4', '.jpg': 'image/jpeg', '.png': 'image/png', '.wav': 'audio/wav' };
const BROWSER_MODULES = { 'svg.mjs': path.join(ROOT, 'lib/v3/svg.mjs'), 'motion.mjs': path.join(ROOT, 'lib/v3/motion.mjs'), 'symbols.mjs': path.join(ROOT, 'lib/v3/symbols.mjs'), 'project.mjs': path.join(STUDIO, 'lib/project.mjs') };
const send = (res, code, body, type = 'application/json') => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
const readBody = (req, max = 20e6) => new Promise((ok, bad) => { let b = ''; req.on('data', (c) => { b += c; if (b.length > max) { bad(new Error('Too large')); req.destroy(); } }); req.on('end', () => { try { ok(b ? JSON.parse(b) : {}); } catch (e) { bad(new Error('Bad JSON')); } }); });
const svgNames = () => fs.readdirSync(SVG_DIR).filter((f) => f.endsWith('.svg')).map((f) => f.slice(0, -4)).sort();

function serveFile(req, res, file) {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, { error: 'Not found' });
  const type = TYPES[path.extname(file)] || 'application/octet-stream', size = fs.statSync(file).size, range = req.headers.range;
  if (range && type === 'video/mp4') {
    const [s, e] = range.replace('bytes=', '').split('-'); const start = +s, end = e ? +e : size - 1;
    res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${start}-${end}/${size}`, 'accept-ranges': 'bytes', 'content-length': end - start + 1 });
    return fs.createReadStream(file, { start, end }).pipe(res);
  }
  res.writeHead(200, { 'content-type': type, 'content-length': size, 'cache-control': type.startsWith('image/svg') ? 'max-age=60' : 'no-store' });
  fs.createReadStream(file).pipe(res);
}
const inside = (base, p) => { const r = path.resolve(base, p); return r.startsWith(path.resolve(base) + path.sep) ? r : null; };

// "शिव" -> "shiva" through the Hindi dictionary; English stays as it is.
const englishOf = (t) => { const w = String(t || '').trim(); if (!w) return ''; if (!/[\u0900-\u097f]/.test(w)) return w; return w.split(/\s+/).map((x) => stemWord(x)).filter((x) => x && !/[\u0900-\u097f]/.test(x)).join(' '); };
// Licence register: every new drawing made here is original work owned by the channel.
function registerLicence(name, note, upload = null) {
  const txt = fs.readFileSync(LIC, 'utf8'); const j = JSON.parse(txt);
  const key = `assets/v3/svg/${name}.svg`;
  if (!j.assets[key] || upload) {
    j.assets[key] = upload
      ? (upload.source === 'own'
        ? { provider: 'owner-upload', author: upload.credit || 'Channel owner', license: 'Uploaded by the channel owner, who stated they own it or made it', source: upload.file || 'uploaded file', asset: `${name}.svg`, uploaded: new Date().toISOString().slice(0, 10) }
        : { provider: 'owner-upload', author: upload.credit, license: upload.licence, attribution: upload.licence && !/^(cc0|public domain)/i.test(upload.licence) ? `${upload.credit} (${upload.licence})` : '', source: upload.url || upload.file || 'uploaded file', asset: `${name}.svg`, uploaded: new Date().toISOString().slice(0, 10) })
      : { provider: 'original', author: `Mighty Mistakes (made in Mighty Studio${note ? ', ' + note : ''})`, license: 'Original work owned by the channel; no third-party material', source: 'assets/v3/svg', asset: `${name}.svg` };
    fs.writeFileSync(LIC, JSON.stringify(j, null, 1) + (txt.endsWith('\n') ? '\n' : ''));
  }
}
function saveSvg(name, svg, { overwrite = false, note = '', upload = null } = {}) {
  if (!/^st-[a-z0-9][a-z0-9-]{0,60}$/.test(name)) throw new Error('Name must look like st-my-drawing (lowercase letters, digits, dashes).');
  const c = compileSvg(svg); if (!c.shapes.length) throw new Error('The drawing has no filled shapes.');
  const f = path.join(SVG_DIR, name + '.svg');
  if (fs.existsSync(f) && !overwrite) throw new Error(`${name} already exists. Choose another name or tick "replace".`);
  fs.writeFileSync(f, svg.trim() + '\n'); registerLicence(name, note, upload);
  return { name, shapes: c.shapes.length };
}

// Studio project -> new Mighty Mistakes script for render-v3 (1080x1920, narration). The original file is never changed.
function exportMM(name) {
  const P = defaults(JSON.parse(fs.readFileSync(path.join(PROJ, name + '.json'), 'utf8')));
  if (!P.source?.mm) throw new Error('Only projects imported from a Mighty Mistakes script can be exported back.');
  if (P.video.width !== 1080 || P.video.height !== 1920 || P.timing !== 'narration') throw new Error('render-v3 needs 1080x1920 with narration timing.');
  const video = JSON.parse(fs.readFileSync(path.join(DATA, P.source.mm), 'utf8'));
  if (video.scenes.length !== P.scenes.length) throw new Error('render-v3 needs the same number of scenes as the original script (its story checks expect the 7 beats).');
  const variant = (svg, colors) => {
    if (!colors || !Object.keys(colors).length) return svg;
    const src = fs.readFileSync(path.join(SVG_DIR, svg + '.svg'), 'utf8');
    const n = `st-var-${svg.slice(0, 30)}-${crypto.createHash('sha1').update(JSON.stringify(colors)).digest('hex').slice(0, 6)}`;
    if (!fs.existsSync(path.join(SVG_DIR, n + '.svg'))) saveSvg(n, recolorSource(src, colors), { note: `recoloured ${svg}` });
    return n;
  };
  video.scenes = video.scenes.map((s, i) => {
    const sc = P.scenes[i]; const label = sc.layers.find((l) => l.role === 'label'); const head = sc.layers.find((l) => l.role === 'headline');
    return [label ? label.text : s[0], head ? head.text.replace(/\n/g, ' ') : s[1], sc.narration || s[2]];
  });
  video.v3.storyboard = video.v3.storyboard.map((sb, i) => {
    const sc = P.scenes[i]; const layers = [];
    if (sc.background) { const n = `st-bg-${crypto.createHash('sha1').update(JSON.stringify(sc.background)).digest('hex').slice(0, 8)}`; if (!fs.existsSync(path.join(SVG_DIR, n + '.svg'))) saveSvg(n, backgroundSvg(sc.background, 1200, 2134), { note: 'scene background' }); layers.push({ svg: n, x: 540, y: 960, w: 1200, id: 'studio-bg', layer: 0 }); }
    sc.layers.filter((l) => !l.role && !l.hidden).forEach((L, k) => {
      const { id, kind, colors, name: _n, role, hidden, ...rest } = L;
      if (kind === 'svg') layers.push({ ...rest, svg: variant(L.svg, colors), id: id || `l${k}`, layer: layers.length });
      else layers.push({ ...rest, id: id || `l${k}`, layer: layers.length });
    });
    const head = sc.layers.find((l) => l.role === 'headline');
    const out = { ...sb, transition: sc.transition || sb.transition, camera: sc.camera, visual: { type: 'layers', layers } };
    if (i === 0 && sb.hookText && head) out.hookText = head.text.replace(/\n/g, ' ');
    return out;
  });
  if (P.audio) video.audio = P.audio;
  let n = 1, file; const base = P.source.mm.replace(/\.json$/, '').replace(/-edit-\d+$/, '');
  do file = `${base}-edit-${n++}.json`; while (fs.existsSync(path.join(DATA, file)));
  fs.writeFileSync(path.join(DATA, file), JSON.stringify(video, null, 1) + '\n');
  return { file, command: `node render-v3.mjs ${file}`, note: 'Label and headline positions come from render-v3 itself; your text changes are kept.' };
}

// Downloads a Piper voice (model, settings, model card with its licence) into models/piper/.
async function installPiper(name) {
  const v = PIPER[name]; if (!v) throw new Error('Unknown voice');
  if (piperInstalled(DATA, name)) return { ok: true, already: true, licence: v.licence };
  const dir = path.dirname(piperPath(DATA, name)); fs.mkdirSync(dir, { recursive: true });
  const errs = [];
  try {
    for (const u of v.files) {
      const r = await fetch(u, { redirect: 'follow', signal: AbortSignal.timeout(300000) }); if (!r.ok) throw new Error(`${new URL(u).hostname} answered ${r.status}`);
      const base = path.basename(new URL(u).pathname); const out = path.join(dir, base === 'MODEL_CARD' ? name + '.MODEL_CARD.txt' : base);
      fs.writeFileSync(out + '.part', Buffer.from(await r.arrayBuffer())); fs.renameSync(out + '.part', out);
    }
  } catch (e) { errs.push('Hugging Face: ' + e.message); }
  if (!piperInstalled(DATA, name) && v.tarball) {
    try {
      const r = await fetch(v.tarball, { redirect: 'follow', signal: AbortSignal.timeout(300000) }); if (!r.ok) throw new Error('GitHub answered ' + r.status);
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-voice-')); const tb = path.join(tmp, 'v.tar.bz2'); fs.writeFileSync(tb, Buffer.from(await r.arrayBuffer()));
      const x = spawnSync('tar', ['xjf', tb, '-C', tmp], { encoding: 'utf8' }); if (x.status !== 0) throw new Error('could not unpack: ' + x.stderr);
      const sub = fs.readdirSync(tmp).find((d) => d.startsWith('vits-piper-')); const src = path.join(tmp, sub);
      for (const f of [name + '.onnx', name + '.onnx.json']) fs.copyFileSync(path.join(src, f), path.join(dir, f));
      if (fs.existsSync(path.join(src, 'MODEL_CARD'))) fs.copyFileSync(path.join(src, 'MODEL_CARD'), path.join(dir, name + '.MODEL_CARD.txt'));
      fs.rmSync(tmp, { recursive: true, force: true });
    } catch (e) { errs.push('GitHub: ' + e.message); }
  }
  if (!piperInstalled(DATA, name)) throw new Error('Could not download the voice. ' + errs.join('; '));
  return { ok: true, licence: v.licence };
}

// AI drawings you marked "Looks good" are not flagged again when reused.
const APPROVED = path.join(PROJ, '.ai-approved.json');
const approved = () => { try { return JSON.parse(fs.readFileSync(APPROVED, 'utf8')); } catch { return []; } };

// AI4Bharat setup runs studio/setup-parler.sh in the background; the token is passed only through the environment.
let parlerJob = null;
function startParlerSetup(token) {
  if (parlerJob?.state === 'running') return { state: 'running' };
  const saved = fs.existsSync(path.join(os.homedir(), '.cache', 'huggingface', 'token'));
  if (!token && !saved && !parlerReady(ROOT)) throw new Error('Paste your Hugging Face read token first.');
  parlerJob = { state: 'running', step: 'Starting', log: [], error: null };
  if (process.platform === 'win32') throw new Error('The AI4Bharat voices can only be set up on macOS or Linux for now. Use Rohan or the Kokoro Hindi voices on Windows.');
  const ch = spawn('bash', [path.join(STUDIO, 'setup-parler.sh')], { cwd: ROOT, env: { ...process.env, HF_TOKEN: token } });
  const on = (d) => String(d).split('\n').forEach((l) => { l = l.replace(/hf_[A-Za-z0-9]{10,}/g, 'hf_***').trimEnd(); if (!l) return; parlerJob.log.push(l); if (parlerJob.log.length > 300) parlerJob.log.shift(); if (l.startsWith('STEP ')) parlerJob.step = l.slice(5); if (/^Error|ERROR:|error:/.test(l)) parlerJob.error = l; });
  ch.stdout.on('data', on); ch.stderr.on('data', on);
  ch.on('close', (code) => { parlerJob.state = code === 0 && parlerReady(ROOT) ? 'done' : 'failed'; if (parlerJob.state === 'failed' && !parlerJob.error) parlerJob.error = 'Setup stopped (exit ' + code + '). See the log.'; });
  return { state: 'running' };
}

const jobs = new Map();
function startRender(name, quality) {
  for (const j of jobs.values()) if (j.state === 'running') throw new Error('A render is already running. Wait for it to finish (one at a time keeps an 8 GB Mac responsive).');
  const id = crypto.randomBytes(4).toString('hex');
  const job = { id, name, quality, state: 'running', step: 'starting', log: [], started: Date.now(), result: null, error: null };
  // Inside Electron, process.execPath is the app itself: ELECTRON_RUN_AS_NODE makes it run the renderer as plain Node.
  const env = process.versions.electron ? { ...process.env, ELECTRON_RUN_AS_NODE: '1' } : process.env;
  const p = spawn(process.execPath, [path.join(STUDIO, 'render-studio.mjs'), path.join(PROJ, name + '.json'), '--quality', quality, '--out', path.join(RENDERS, `${name}-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}`)], { cwd: ROOT, env });
  job.proc = p; jobs.set(id, job);
  const onLine = (line) => { if (!line.trim()) return; job.log.push(line); if (job.log.length > 400) job.log.shift(); if (line.startsWith('STEP ')) job.step = line.slice(5); if (line.startsWith('RESULT ')) job.result = JSON.parse(line.slice(7)); if (line.startsWith('Error: ')) job.error = line.slice(7); };
  let buf = ''; const feed = (d) => { buf += d; const ls = buf.split('\n'); buf = ls.pop(); ls.forEach(onLine); };
  p.stdout.on('data', feed); p.stderr.on('data', (d) => String(d).split('\n').filter((l) => !/cpuid|onnxruntime/i.test(l)).forEach(onLine));
  p.on('close', (code) => { onLine(buf); job.state = code === 0 && job.result ? 'done' : (job.state === 'cancelled' ? 'cancelled' : 'failed'); job.ended = Date.now(); delete job.proc; });
  return job;
}
const pub = (j) => { const { proc, ...rest } = j; return { ...rest, log: j.log.slice(-60) }; };

function tools() {
  const has = (c, a = ['-version']) => spawnSync(c, a, { encoding: 'utf8' }).status === 0;
  const ff = spawnSync('ffmpeg', ['-hide_banner', '-filters'], { encoding: 'utf8' }); const full = findFfmpeg();
  const py = spawnSync(PYTHON, ['-c', 'import kokoro_onnx, soundfile'], { encoding: 'utf8' });
  const pip = spawnSync(PYTHON, ['-c', 'import importlib.util as u, sys; sys.exit(0 if (u.find_spec("piper_tts") or u.find_spec("piper")) else 1)'], { encoding: 'utf8' });
  return { node: process.version, ffmpeg: ff.status === 0, libass: !!full, ffmpegForVideo: full, imagemagick: has('magick') || has('convert'),
    kokoro: py.status === 0, piper: pip.status === 0, desktop: DESKTOP, rendersDir: DESKTOP ? RENDERS : 'studio/renders', parler: parlerReady(ROOT), models: fs.existsSync(path.join(ROOT, 'models', 'kokoro-v1.0.int8.onnx')) };
}

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://localhost'); const p = decodeURIComponent(u.pathname); const M = req.method;
    if (M === 'GET' && (p === '/' || p === '/index.html')) return serveFile(req, res, path.join(STUDIO, 'public', 'index.html'));
    if (M === 'GET' && p.startsWith('/public/')) { const f = inside(path.join(STUDIO, 'public'), p.slice(8)); return f ? serveFile(req, res, f) : send(res, 404, {}); }
    if (M === 'GET' && p.startsWith('/mod/')) { const f = BROWSER_MODULES[p.slice(5)]; return f ? serveFile(req, res, f) : send(res, 404, {}); }
    if (M === 'GET' && p.startsWith('/svg/')) { const n = p.slice(5).replace(/\.svg$/, ''); return /^[\w.-]+$/.test(n) ? serveFile(req, res, path.join(SVG_DIR, n + '.svg')) : send(res, 400, {}); }
    if (M === 'GET' && p.startsWith('/tts/')) { const n = p.slice(5); return /^[a-f0-9]{16}\.wav$/.test(n) ? serveFile(req, res, path.join(DATA, 'cache', 'v3', 'tts', n)) : send(res, 400, {}); }
    if (M === 'GET' && p.startsWith('/renders/')) { const f = inside(RENDERS, p.slice(9)); return f ? serveFile(req, res, f) : send(res, 404, {}); }

    if (p === '/api/version') return send(res, 200, { build: BUILD });
    if (p === '/api/tools') return send(res, 200, tools());
    if (p === '/api/svgs' && M === 'GET') return send(res, 200, svgNames());
    // Upload SVG files into the library: cleaned to plain filled shapes, licence recorded for each one.
    if (p === '/api/svgs/import' && M === 'POST') {
      const b = await readBody(req, 40e6);
      if (!['own', 'licence'].includes(b.source)) return send(res, 400, { error: 'Say where the drawings come from.' });
      if (b.source === 'licence' && !(String(b.credit || '').trim() && String(b.licence || '').trim())) return send(res, 400, { error: 'For a drawing from someone else, enter the author or site and its licence (for example CC BY 4.0).' });
      const names = new Set(svgNames()); const results = [];
      for (const f of (b.files || []).slice(0, 50)) {
        const base = 'st-up-' + (String(f.name || 'drawing').replace(/\.svg$/i, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'drawing');
        let name = base, k = 2; while (names.has(name)) name = `${base}-${k++}`;
        try { const r = importSvg(f.svg); saveSvg(name, r.svg, { upload: { source: b.source, credit: String(b.credit || '').trim(), licence: String(b.licence || '').trim(), url: String(b.url || '').trim(), file: f.name } }); names.add(name); results.push({ file: f.name, name, shapes: r.shapes, warnings: r.warnings }); }
        catch (e) { results.push({ file: f.name, error: e.message }); }
      }
      return send(res, 200, { results });
    }
    if (p === '/api/svgs' && M === 'POST') { const b = await readBody(req); return send(res, 200, saveSvg(b.name, b.svg, { overwrite: !!b.overwrite, note: b.note })); }
    if (p === '/api/projects' && M === 'GET') {
      const studio = fs.readdirSync(PROJ).filter((f) => f.endsWith('.json')).map((f) => { const s = fs.statSync(path.join(PROJ, f)); let t = {}; try { t = JSON.parse(fs.readFileSync(path.join(PROJ, f), 'utf8')); } catch {} return { name: f.slice(0, -5), title: t.title, size: t.video ? `${t.video.width}x${t.video.height}` : '', scenes: t.scenes?.length || 0, updated: s.mtimeMs }; }).sort((a, b) => b.updated - a.updated);
      const mm = fs.readdirSync(DATA).filter((f) => /^\d{4}-\d\d-\d\d-.*\.json$/.test(f)).sort().reverse().map((f) => { let t = ''; try { t = JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8')).title; } catch {} return { file: f, title: t }; });
      return send(res, 200, { studio, mm });
    }
    let m;
    if ((m = p.match(/^\/api\/project\/([a-z0-9-]+)$/))) {
      if (!SLUG.test(m[1])) return send(res, 400, { error: 'Bad name' });
      const f = path.join(PROJ, m[1] + '.json');
      if (M === 'GET') return fs.existsSync(f) ? send(res, 200, defaults(JSON.parse(fs.readFileSync(f, 'utf8')))) : send(res, 404, { error: 'No such project' });
      if (M === 'PUT') { const b = await readBody(req); const proj = defaults(b); fs.writeFileSync(f, JSON.stringify(proj, null, 1)); return send(res, 200, { ok: true, saved: Date.now() }); }
    }
    if (p === '/api/import-mm' && M === 'POST') {
      const b = await readBody(req);
      if (!/^\d{4}-\d\d-\d\d-[a-z0-9-]+\.json$/.test(b.file || '')) return send(res, 400, { error: 'Bad file' });
      const proj = fromMM(JSON.parse(fs.readFileSync(path.join(DATA, b.file), 'utf8')), b.file);
      let name = b.name || b.file.replace(/\.json$/, '').slice(0, 70); let n = name, k = 2; while (fs.existsSync(path.join(PROJ, n + '.json'))) n = `${name}-${k++}`;
      fs.writeFileSync(path.join(PROJ, n + '.json'), JSON.stringify(proj, null, 1)); return send(res, 200, { name: n });
    }
    if ((m = p.match(/^\/api\/export-mm\/([a-z0-9-]+)$/)) && M === 'POST') return send(res, 200, exportMM(m[1]));
    if (p === '/api/autolayout' && M === 'POST') {
      const b = await readBody(req); let lines = b.lines || [], aiNote = '';
      if ((b.template || 'explainer') === 'classic') return send(res, 200, autoLayout({ ...b, assets: svgNames() }));
      if (b.template === 'dialogue') {
        // Pictures for a two-person video: the main character (library or a new AI drawing), then per turn:
        // the line's own picture -> a library drawing named after a word -> (AI on) a subject the AI picks, drawn if missing.
        const names = svgNames(); const notes = []; let drawn = 0;
        const st = b.ai ? await AI.status() : { ok: false, models: [] };
        const drawModel = st.preferred || st.models.find((m) => /coder/.test(m)) || st.models.find((m) => /qwen|llama3\.2|gemma/.test(m));
        const textModel = st.preferred || st.models.find((m) => (b.language === 'hi' ? /gemma/ : /llama3\.2|gemma/).test(m) && !/coder|8b|13b|70b/.test(m)) || st.models.find((m) => !/coder/.test(m));
        const draw = async (subject) => {
          const slug = 'st-ai-' + subject.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
          if (names.includes(slug)) return { name: slug, ai: !approved().includes(slug) };
          if (!(st.ok && drawModel) || drawn >= 4) return null;
          try { const r = await AI.makeSvg({ model: drawModel, prompt: subject }); saveSvg(slug, r.svg, { note: `AI drawing of "${subject}" by ${drawModel}, check before publishing` }); names.push(slug); drawn++; return { name: slug, ai: true }; }
          catch { notes.push(`could not draw "${subject}"`); return null; }
        };
        let mainPicture = null;
        if (b.mainCharacter) {
          const subj = englishOf(b.mainCharacter) || String(b.mainCharacter);
          mainPicture = findInLibrary(subj, names);
          if (!mainPicture && /^[\x20-\x7e]+$/.test(subj)) { const d = await draw(subj); if (d) { mainPicture = d.name; notes.push(`main character drawn by AI ("${subj}"): please check it`); } }
          if (!mainPicture) notes.push(`no drawing found for the main character "${b.mainCharacter}"${st.ok ? '' : ' (start Ollama to let AI draw it)'}`);
        }
        let lines = b.split === false ? (b.lines || []) : splitTurns(b.lines || []);
        if (st.ok && textModel) { try { const ad = await AI.artDirect({ model: textModel, lines, language: b.language || 'en', icons: Object.keys(ICONS) }); lines = lines.map((l, i) => ({ ...l, picture: l.picture || ad[i]?.picture || '' })); } catch (e) { notes.push('AI picture ideas skipped'); } }
        for (const l of lines) {
          const own = String(l.pictures || '').split(/[,;]/)[0].trim();
          if (own) { const hit = findInLibrary(own, names); if (hit) { l.drawing = hit; continue; } }
          if (libraryPicture(l.narration || '', names)) continue; // the layout picks it
          const subj = own || l.picture;
          if (subj) { const hit = findInLibrary(subj, names); if (hit) { l.drawing = hit; continue; } const d = await draw(subj); if (d) { l.drawing = d.name; l.aiDrawn = d.ai; l.picture = subj; } }
        }
        const proj = dialogueLayout({ ...b, lines, library: names, mainPicture });
        if (drawn) notes.push(`${drawn} new AI drawing(s): please check them (marked in the inspector)`);
        proj.aiNote = [`Two voices: ${proj.speakers.map((x) => x.name).join(' and ')}`, ...notes].join('. ');
        return send(res, 200, proj);
      }
      if (b.ai) {
        const st = await AI.status();
        const model = b.model && st.models.includes(b.model) ? b.model : (st.preferred || st.models.find((m) => (b.language === 'hi' ? /gemma/ : /llama3\.2|gemma/).test(m) && !/coder|8b|13b|70b/.test(m)) || st.models.find((m) => !/coder/.test(m)));
        if (st.ok && model) { try { lines = await AI.artDirect({ model, lines, language: b.language || 'en', icons: Object.keys(ICONS) }); aiNote = 'AI designed the scenes with ' + model; } catch (e) { aiNote = 'AI design skipped (' + e.message + '); built-in rules used'; } }
        else aiNote = 'Ollama not running; built-in rules used';
      }
      // Pictures: icon set -> whole library -> AI drawing (at most 3 new drawings per run; each subject drawn once).
      const names = svgNames(); let drawn = 0, fromLib = 0; const st2 = b.ai ? await AI.status() : { ok: false, models: [] };
      const drawModel = st2.preferred || st2.models.find((m) => /coder/.test(m)) || st2.models.find((m) => /qwen|llama3\.2|gemma/.test(m));
      for (const l of lines) {
        const text = l.narration || l.headline || '';
        const hasIcon = (l.icon && ICONS[l.icon] && !l.noIcon) || (!l.noIcon && pickIcons(text, String(l.pictures || '').split(',').filter(Boolean)).length);
        if (hasIcon) continue;
        const subject = l.picture || String(l.pictures || '').split(',')[0].trim() || guessSubject(text);
        if (!subject) continue;
        const lib = findInLibrary(subject, names);
        if (lib) { l.drawing = lib; l.libraryPick = true; l.picture = subject; fromLib++; continue; }
        const slug = 'st-ai-' + subject.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
        if (names.includes(slug)) { l.drawing = slug; l.picture = subject; if (!approved().includes(slug)) l.aiDrawn = true; continue; }
        if (st2.ok && drawModel && drawn < 3) {
          try { const r = await AI.makeSvg({ model: drawModel, prompt: subject }); saveSvg(slug, r.svg, { note: `AI drawing of "${subject}" by ${drawModel}, check before publishing` }); names.push(slug); l.drawing = slug; l.aiDrawn = true; l.picture = subject; drawn++; }
          catch (e) { aiNote += (aiNote ? '; ' : '') + `could not draw "${subject}"`; }
        }
      }
      if (fromLib) aiNote += (aiNote ? '. ' : '') + `${fromLib} picture(s) from your library`;
      if (drawn) aiNote += (aiNote ? '. ' : '') + `${drawn} new AI drawing(s): please check them (marked in the inspector)`;
      let mainPicture = null;
      if (b.mainCharacter) { const subj = englishOf(b.mainCharacter) || String(b.mainCharacter); mainPicture = findInLibrary(subj, names);
        if (!mainPicture && st2.ok && drawModel && /^[\x20-\x7e]+$/.test(subj)) { const slug = 'st-ai-' + subj.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40); try { if (!names.includes(slug)) { const r = await AI.makeSvg({ model: drawModel, prompt: subj }); saveSvg(slug, r.svg, { note: `AI drawing of "${subj}" by ${drawModel}, check before publishing` }); names.push(slug); } mainPicture = slug; aiNote += (aiNote ? '. ' : '') + `main character drawn by AI ("${subj}"): please check it`; } catch { /* keep going */ } }
        if (!mainPicture) aiNote += (aiNote ? '. ' : '') + `no drawing found for "${b.mainCharacter}"`; }
      const proj = explainerLayout({ ...b, lines, library: names, mainPicture }); proj.aiNote = aiNote; return send(res, 200, proj);
    }
    if (p === '/api/refit' && M === 'POST') { const b = await readBody(req); const r = refit(defaults(b.project), b.width, b.height); if (r.bgTemplate) applyBackground(r, r.bgTemplate); return send(res, 200, r); }
    if ((m = p.match(/^\/api\/render\/([a-z0-9-]+)$/)) && M === 'POST') { const b = await readBody(req); return send(res, 200, pub(startRender(m[1], b.quality === 'final' ? 'final' : 'draft'))); }
    if ((m = p.match(/^\/api\/jobs\/([a-f0-9]+)$/))) { const j = jobs.get(m[1]); if (!j) return send(res, 404, { error: 'No such job' }); return send(res, 200, pub(j)); }
    if ((m = p.match(/^\/api\/jobs\/([a-f0-9]+)\/cancel$/)) && M === 'POST') { const j = jobs.get(m[1]); if (j?.proc) { j.state = 'cancelled'; j.proc.kill('SIGTERM'); } return send(res, 200, { ok: true }); }
    if ((m = p.match(/^\/api\/renders\/([a-z0-9-]+)$/))) {
      const list = fs.readdirSync(RENDERS).filter((d) => d.startsWith(m[1] + '-') && fs.existsSync(path.join(RENDERS, d, 'result.json'))).sort().reverse().slice(0, 12).map((d) => ({ dir: d, ...JSON.parse(fs.readFileSync(path.join(RENDERS, d, 'result.json'), 'utf8')) }));
      return send(res, 200, list);
    }
    if (p === '/api/ai/status') return send(res, 200, await AI.status());
    if (p === '/api/ai/settings' && M === 'GET') return send(res, 200, CLOUD.publicSettings());
    if (p === '/api/ai/settings' && M === 'POST') { const b = await readBody(req); return send(res, 200, b.default !== undefined && !b.provider ? CLOUD.setDefault(b.default) : CLOUD.updateProvider(b.provider, b)); }
    if (p === '/api/ai/list-models' && M === 'POST') { const b = await readBody(req); try { return send(res, 200, { models: await CLOUD.listModels(b.provider, b) }); } catch (e) { return send(res, 400, { error: e.message }); } }
    if (p === '/api/ai/test' && M === 'POST') { const b = await readBody(req); try { return send(res, 200, await CLOUD.testModel(b.model)); } catch (e) { return send(res, 400, { error: String(e.message).slice(0, 300) }); } }
    if (p === '/api/ai/script' && M === 'POST') { const b = await readBody(req); return send(res, 200, await AI.writeScript(b)); }
    if (p === '/api/ai/approve' && M === 'POST') { const b = await readBody(req); const n = String(b.name || ''); if (/^st-ai-[a-z0-9-]+$/.test(n)) { const a = approved(); if (!a.includes(n)) { a.push(n); fs.writeFileSync(APPROVED, JSON.stringify(a, null, 1)); } } return send(res, 200, { ok: true }); }
    if (p === '/api/ai/draw' && M === 'POST') { // Redraw an AI picture for a subject and save it under a fresh name
      const b = await readBody(req); const st3 = await AI.status(); const model = st3.preferred || st3.models.find((m) => /coder/.test(m)) || st3.models.find((m) => /qwen|llama3\.2|gemma/.test(m));
      if (!st3.ok || !model) throw new Error('Ollama is not running.');
      const subject = String(b.subject || '').replace(/[^a-zA-Z\s-]/g, ' ').trim().slice(0, 40); if (!subject) throw new Error('Type what to draw.');
      const r = await AI.makeSvg({ model, prompt: subject + (b.hint ? ', ' + String(b.hint).slice(0, 80) : '') });
      const base = 'st-ai-' + subject.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 34); let name = base, k = 2; while (svgNames().includes(name)) name = `${base}-${k++}`;
      saveSvg(name, r.svg, { note: `AI drawing of "${subject}" by ${model}, check before publishing` }); return send(res, 200, { name, model });
    }
    if (p === '/api/ai/svg' && M === 'POST') { const b = await readBody(req); return send(res, 200, await AI.makeSvg(b)); }
    if (p === '/api/voices') return send(res, 200, Object.fromEntries(Object.entries(LANGS).map(([k, v]) => [k, { name: v.name, speed: v.speed, voices: v.voices, missing: v.voices.map(([id]) => id).filter((id) => (id.startsWith('piper:') && !piperInstalled(DATA, id.slice(6))) || (id.startsWith('parler:') && !parlerReady(ROOT))) }])));
    if (p === '/api/parler/setup' && M === 'POST') { const b = await readBody(req); return send(res, 200, startParlerSetup(String(b.token || '').trim())); }
    if (p === '/api/parler/status') return send(res, 200, { ready: parlerReady(ROOT), job: parlerJob && { state: parlerJob.state, step: parlerJob.step, log: parlerJob.log.slice(-40), error: parlerJob.error } });
    if (p === '/api/voice-install' && M === 'POST') { const b = await readBody(req); return send(res, 200, await installPiper(String(b.voice || '').replace(/^piper:/, ''))); }
    if (p === '/api/voice-preview' && M === 'POST') {
      const b = await readBody(req); const lang = langOfVoice(b.voice || '');
      const text = spokenPair(speakable(String(b.text || (lang === 'hi' ? 'नमस्ते! पहली किस्त ₹10,000 की है, और पंजीकरण सुबह 11:30 बजे शुरू होगा।' : 'Hi! This is a short sample of the voice for your video.')).slice(0, 220), lang), lang).spoken;
      const [r] = await synthesiseAsync([text], { root: ROOT, data: DATA, cacheDir: path.join(DATA, 'cache', 'v3', 'tts'), voice: b.voice, speed: +b.speed || LANGS[lang].speed, lang });
      return send(res, 200, { url: '/tts/' + path.basename(r.raw) });
    }
    if (p === '/api/research/search' && M === 'POST') { const b = await readBody(req); return send(res, 200, await R.search(b.query, b.sources, b.language)); }
    if (p === '/api/research/read' && M === 'POST') { const b = await readBody(req); return send(res, 200, await R.read(b.url, b.snippet)); }
    if (p === '/api/research/check' && M === 'POST') { const b = await readBody(req); return send(res, 200, R.factCheck(b.text, b.sources || [])); }
    if (p === '/api/ai/from-sources' && M === 'POST') { const b = await readBody(req); const r = await AI.writeFromSources(b); return send(res, 200, { ...r, check: R.factCheck(r.text, b.sources || []) }); }
    if (p === '/api/check-svg' && M === 'POST') { const b = await readBody(req); const c = compileSvg(b.svg); return send(res, 200, { shapes: c.shapes.length, viewBox: c.viewBox }); }
    return send(res, 404, { error: 'Not found' });
  } catch (e) { send(res, 400, { error: e.message }); }
});
server.on('error', (e) => { if (e.code === 'EADDRINUSE') { console.error(`\nPort ${PORT} is already used by an older Mighty Studio. Close the other Terminal window running Studio (or restart the Mac), then double-click start.command again.`); process.exit(1); } throw e; });
server.listen(PORT, '127.0.0.1', () => {
  const t = tools();
  console.log(`Mighty Studio (build ${BUILD}) is running: http://localhost:${PORT}  (Ctrl+C to stop)`);
  const miss = [!t.ffmpeg && 'ffmpeg', t.ffmpeg && !t.libass && 'ffmpeg with subtitles (run: brew install ffmpeg-full)', !t.kokoro && 'Kokoro voice (pip3 install --user kokoro-onnx soundfile)', !t.imagemagick && 'ImageMagick (optional, exact caption widths)'].filter(Boolean);
  if (miss.length) console.log('Missing: ' + miss.join(', ') + '. See studio/README.md.');
});
