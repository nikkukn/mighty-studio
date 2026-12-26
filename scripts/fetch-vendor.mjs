#!/usr/bin/env node
// Downloads everything the app bundles for ONE platform into vendor/<platform>-<arch>/ and app/models/:
//   - ffmpeg + ffprobe with libass (draws all text and animation)
//   - a self-contained Python with the Kokoro and Piper voice engines (no Python install needed on the user's computer)
//   - the Kokoro voice model files
// Usage: node scripts/fetch-vendor.mjs [--platform win32|darwin|linux] [--arch x64|arm64]
// Runs in GitHub Actions on each operating system (and works locally for the current system).
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const PLATFORM = arg('platform', process.platform), ARCH = arg('arch', process.arch);
const OUT = path.join(ROOT, 'vendor', `${PLATFORM}-${ARCH}`);
const MODELS = path.join(ROOT, 'app', 'models');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ms-vendor-'));
const IS_WIN = PLATFORM === 'win32';
const PY_PACKAGES = ['kokoro-onnx>=0.4.7', 'soundfile', 'piper-tts>=1.3.0'];

const log = (...a) => console.log('[vendor]', ...a);
async function download(url, file) {
  if (fs.existsSync(file) && fs.statSync(file).size > 0) return file;
  log('download', url);
  const headers = { 'user-agent': 'mighty-studio-build' };
  if (process.env.GITHUB_TOKEN && /api\.github\.com/.test(url)) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers, redirect: 'follow' });
      if (res.status === 404) throw Object.assign(new Error(`Download failed 404: ${url}`), { final: true });
      if (!res.ok) throw new Error(`Download failed ${res.status}: ${url}`);
      const buf = Buffer.from(await res.arrayBuffer());
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file + '.part', buf); fs.renameSync(file + '.part', file);
      return file;
    } catch (e) {
      if (e.final || attempt >= 4) throw e;
      log(`retry ${attempt} after: ${e.cause?.message || e.message}`);
      await new Promise((r) => setTimeout(r, 3000 * attempt));
    }
  }
}
// tar is built into Windows 10+, macOS and Linux and unpacks .zip, .tar.gz and .tar.xz alike.
const untar = (archive, dest) => { fs.mkdirSync(dest, { recursive: true }); execFileSync('tar', ['-xf', archive, '-C', dest], { stdio: 'inherit' }); };
const findFile = (dir, name) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isFile() && e.name === name) return p;
    if (e.isDirectory()) { const f = findFile(p, name); if (f) return f; }
  }
  return null;
};

async function ffmpeg() {
  const bin = path.join(OUT, 'bin'); fs.mkdirSync(bin, { recursive: true });
  const exe = (n) => (IS_WIN ? n + '.exe' : n);
  // Only ffmpeg is bundled (the app reads sound lengths itself), which saves about 170 MB.
  if (fs.existsSync(path.join(bin, exe('ffmpeg')))) return log('ffmpeg already present');
  if (PLATFORM === 'darwin') {
    // Martin Riedl's static macOS builds (include libass); Apple Silicon and Intel.
    const a = ARCH === 'arm64' ? 'arm64' : 'amd64';
    for (const tool of ['ffmpeg']) {
      const z = await download(`https://ffmpeg.martin-riedl.de/redirect/latest/macos/${a}/release/${tool}.zip`, path.join(TMP, `${tool}.zip`));
      const d = path.join(TMP, tool); untar(z, d);
      fs.copyFileSync(findFile(d, tool), path.join(bin, tool)); fs.chmodSync(path.join(bin, tool), 0o755);
    }
  } else {
    // BtbN's static GPL builds (include libass) for Windows and Linux.
    const name = IS_WIN ? 'ffmpeg-master-latest-win64-gpl.zip' : ARCH === 'arm64' ? 'ffmpeg-master-latest-linuxarm64-gpl.tar.xz' : 'ffmpeg-master-latest-linux64-gpl.tar.xz';
    // "latest" is rebuilt daily and its files briefly disappear during the rebuild, so look for the newest release
    // that actually has the file (GitHub API), falling back to "latest".
    const urls = [];
    try {
      const rels = JSON.parse(fs.readFileSync(await download('https://api.github.com/repos/BtbN/FFmpeg-Builds/releases?per_page=8', path.join(TMP, 'btbn.json')), 'utf8'));
      // Any static GPL build for this system (not the "shared" DLL variant); names change over time, so match loosely.
      const want = IS_WIN ? /win64-gpl(?!-shared)[^/]*\.zip$/ : ARCH === 'arm64' ? /linuxarm64-gpl(?!-shared)[^/]*\.tar\.xz$/ : /linux64-gpl(?!-shared)[^/]*\.tar\.xz$/;
      for (const r of rels) {
        const names = (r.assets || []).map((x) => x.name);
        const as = (r.assets || []).filter((x) => want.test(x.name)).sort((x, y) => (x.name.includes('master') ? 1 : 0) - (y.name.includes('master') ? 1 : 0))[0];
        if (as) urls.push(as.browser_download_url); else log(`release ${r.tag_name}: no match among ${names.length} files, e.g. ${names.slice(0, 4).join(', ')}`);
      }
    } catch (e) { log('release list unavailable:', e.message); }
    urls.push(`https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/${name}`);
    let a = null;
    for (const u of urls) { try { a = await download(u, path.join(TMP, name)); break; } catch (e) { log('skip', e.message); } }
    if (!a) throw new Error('Could not download ffmpeg (' + name + ')');
    const d = path.join(TMP, 'ff'); untar(a, d);
    for (const tool of ['ffmpeg']) { const f = findFile(d, exe(tool)); fs.copyFileSync(f, path.join(bin, exe(tool))); if (!IS_WIN) fs.chmodSync(path.join(bin, exe(tool)), 0o755); }
  }
  log('ffmpeg ready');
}

async function python() {
  const dir = path.join(OUT, 'python');
  const py = IS_WIN ? path.join(dir, 'python.exe') : path.join(dir, 'bin', 'python3');
  if (!fs.existsSync(py)) {
    // python-build-standalone: a relocatable CPython that runs from any folder.
    const triple = PLATFORM === 'darwin' ? `${ARCH === 'arm64' ? 'aarch64' : 'x86_64'}-apple-darwin`
      : IS_WIN ? 'x86_64-pc-windows-msvc' : `${ARCH === 'arm64' ? 'aarch64' : 'x86_64'}-unknown-linux-gnu`;
    // A fixed, tested release (reproducible builds): CPython 3.12.7, python-build-standalone 20241016.
    const name = `cpython-3.12.7+20241016-${triple}-install_only.tar.gz`;
    const t = await download(`https://github.com/astral-sh/python-build-standalone/releases/download/20241016/${encodeURIComponent(name)}`, path.join(TMP, name));
    const d = path.join(TMP, 'py'); untar(t, d);
    fs.rmSync(dir, { recursive: true, force: true });
    // Copy, not rename: the temp folder can be on another drive (Windows runners use C: and D:).
    fs.cpSync(path.join(d, 'python'), dir, { recursive: true, verbatimSymlinks: true });
  }
  const CHECK = 'import kokoro_onnx, soundfile, onnxruntime; from piper import PiperVoice; print("voice engines OK")';
  // A cached, already-trimmed Python (pip removed) is reused as it is when the voice engines import.
  if (spawnSync(py, ['-c', CHECK], { encoding: 'utf8' }).status === 0) return log('bundled Python with voice engines already present');
  log('installing voice engines into the bundled Python');
  const r = spawnSync(py, ['-m', 'pip', 'install', '--no-warn-script-location', '--disable-pip-version-check', ...PY_PACKAGES], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('pip install failed');
  const t = spawnSync(py, ['-c', CHECK], { encoding: 'utf8' });
  if (t.status !== 0) throw new Error('Voice engines did not import: ' + t.stderr);
  log(t.stdout.trim());
  // Trim what the app never uses (tests, caches, headers) to keep the installer smaller.
  const site = IS_WIN ? path.join(dir, 'Lib') : path.join(dir, 'lib');
  const rmIf = (p) => { if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true }); };
  rmIf(path.join(dir, 'include'));
  // The app never uses Tk (GUI toolkit), pip or setuptools at run time.
  for (const d of ['tcl8.6', 'tk8.6', 'Tix8.4.3', 'itcl4.2.4', 'thread2.8.9', 'tcl']) rmIf(path.join(dir, 'lib', d));
  const sp = IS_WIN ? path.join(dir, 'Lib', 'site-packages') : path.join(dir, 'lib', 'python3.12', 'site-packages');
  for (const e of fs.existsSync(sp) ? fs.readdirSync(sp) : []) if (/^(pip|setuptools)(-|$)/.test(e)) rmIf(path.join(sp, e));
  // Linux builds of Python ship with debug symbols (libpython ~200 MB); stripping them leaves ~30 MB.
  if (PLATFORM === 'linux') {
    const lib = path.join(dir, 'lib', 'libpython3.12.so.1.0');
    if (fs.existsSync(lib)) spawnSync('strip', ['--strip-unneeded', lib], { stdio: 'inherit' });
  }
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) { if (['__pycache__', 'tests', 'test', 'idlelib', 'tkinter', 'turtledemo', 'ensurepip'].includes(e.name)) rmIf(p); else walk(p); } } };
  walk(site);
}

async function models() {
  fs.mkdirSync(MODELS, { recursive: true });
  const base = 'https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0';
  for (const f of ['kokoro-v1.0.int8.onnx', 'voices-v1.0.bin']) await download(`${base}/${f}`, path.join(MODELS, f));
  log('voice models ready');
}

async function verify() {
  const exe = (n) => path.join(OUT, 'bin', IS_WIN ? n + '.exe' : n);
  if (PLATFORM !== process.platform) return log('cross-platform fetch: skipping the run check');
  const f = spawnSync(exe('ffmpeg'), ['-hide_banner', '-filters'], { encoding: 'utf8' });
  if (f.status !== 0 || !/\sass\s/.test(f.stdout)) throw new Error('The bundled ffmpeg cannot draw subtitles (no libass).');
  log('ffmpeg has libass: OK');
}

(async () => {
  await ffmpeg(); await python(); await models(); await verify();
  fs.rmSync(TMP, { recursive: true, force: true });
  log('done:', OUT);
})().catch((e) => { console.error(e); process.exit(1); });
