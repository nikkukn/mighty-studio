#!/usr/bin/env node
// Smoke test: renders a project with ONLY the bundled parts (vendor ffmpeg + Python voices + bundled fonts), the same way
// the desktop app sets things up. Used in CI on Windows, macOS and Linux before an installer is built.
// Usage: node scripts/smoke-render.mjs <project.json> [--voice af_heart] [--home <dir>]
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const APP = path.join(ROOT, 'app');
const VENDOR = path.join(ROOT, 'vendor', `${process.platform}-${process.arch}`);
const IS_WIN = process.platform === 'win32';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const projectFile = process.argv[2] && !process.argv[2].startsWith('--') ? path.resolve(process.argv[2]) : path.join(ROOT, 'tests', 'smoke-project.json');
const home = arg('home') || fs.mkdtempSync(path.join(os.tmpdir(), 'ms-home-'));

// Same environment as electron/main.cjs configureEnv().
const bin = path.join(VENDOR, 'bin'), pyDir = path.join(VENDOR, 'python');
const python = IS_WIN ? path.join(pyDir, 'python.exe') : path.join(pyDir, 'bin', 'python3');
const env = { ...process.env,
  PATH: [bin, IS_WIN ? pyDir : path.join(pyDir, 'bin'), process.env.PATH].join(path.delimiter),
  MM_FFMPEG: path.join(bin, IS_WIN ? 'ffmpeg.exe' : 'ffmpeg'), MM_PYTHON: python, PYTHONNOUSERSITE: '1', PYTHONIOENCODING: 'utf-8',
  MM_HOME: home, MM_NO_IMAGEMAGICK: '1', MM_DESKTOP: '1',
  MM_FONT_FILE: path.join(APP, 'studio', 'fonts', 'LiberationSans-Bold.ttf'), MM_FONT_NAME: 'Liberation Sans',
  MM_DEVANAGARI_FONT: path.join(APP, 'studio', 'fonts', 'NotoSansDevanagari-Bold.ttf'), MM_DEVANAGARI_NAME: 'Noto Sans Devanagari' };

// Library sync (same as the app's first run).
const src = path.join(APP, 'assets', 'v3'), dst = path.join(home, 'assets', 'v3');
fs.mkdirSync(path.join(dst, 'svg'), { recursive: true });
for (const f of fs.readdirSync(path.join(src, 'svg'))) if (!fs.existsSync(path.join(dst, 'svg', f))) fs.copyFileSync(path.join(src, 'svg', f), path.join(dst, 'svg', f));
if (!fs.existsSync(path.join(dst, 'LICENSES.json'))) fs.copyFileSync(path.join(src, 'LICENSES.json'), path.join(dst, 'LICENSES.json'));

const P = JSON.parse(fs.readFileSync(projectFile, 'utf8'));
if (arg('voice')) { P.voice = arg('voice'); if (arg('lang')) P.language = arg('lang'); }
fs.mkdirSync(path.join(home, 'projects'), { recursive: true });
const pf = path.join(home, 'projects', path.basename(projectFile));
fs.writeFileSync(pf, JSON.stringify(P));
const out = path.join(home, 'renders', 'smoke');
const t0 = Date.now();
const r = spawnSync(process.execPath, [path.join(APP, 'studio', 'render-studio.mjs'), pf, '--quality', 'draft', '--out', out], { env, cwd: APP, encoding: 'utf8', maxBuffer: 64e6 });
process.stdout.write(r.stdout.split('\n').filter((l) => /^(STEP|RESULT|Error|TTS|  )/.test(l) || l.includes('warn')).join('\n') + '\n');
if (r.status !== 0) { console.error(r.stderr.slice(-3000)); console.error('SMOKE FAILED'); process.exit(1); }
const video = path.join(out, 'video.mp4');
if (!fs.existsSync(video) || fs.statSync(video).size < 50000) { console.error('SMOKE FAILED: no video'); process.exit(1); }
console.log(`SMOKE OK: ${video} (${(fs.statSync(video).size / 1e6).toFixed(1)} MB) in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
