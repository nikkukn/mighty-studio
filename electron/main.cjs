// Mighty Studio desktop app (Windows, macOS, Linux).
// Starts the studio's local server inside the app, with its own ffmpeg, Python voices and fonts, and shows it in a window.
// Nothing is sent anywhere: the server listens on 127.0.0.1 only. Online features (research, cloud AI) are opt-in.
const { app, BrowserWindow, shell, Menu, dialog } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const net = require('node:net');
const http = require('node:http');
const { pathToFileURL } = require('node:url');

const IS_WIN = process.platform === 'win32';
// Packaged: <resources>/app/{app,electron,...}; development: the repo folder.
const BASE = app.isPackaged ? path.join(process.resourcesPath, 'app') : path.join(__dirname, '..');
const APP = path.join(BASE, 'app');
const VENDOR = app.isPackaged ? path.join(process.resourcesPath, 'vendor') : path.join(BASE, 'vendor', `${process.platform}-${process.arch}`);

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

function userHome() {
  // Projects, renders and new drawings go to a visible "Mighty Studio" folder in Documents.
  const dir = path.join(app.getPath('documents'), 'Mighty Studio');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// Copies the bundled drawing library into the user's folder: missing files only, so the user's own drawings and
// edits are never overwritten, and new drawings from app updates still arrive. The licence register is merged.
function syncLibrary(home) {
  const src = path.join(APP, 'assets', 'v3'), dst = path.join(home, 'assets', 'v3');
  fs.mkdirSync(path.join(dst, 'svg'), { recursive: true });
  for (const f of fs.readdirSync(path.join(src, 'svg'))) {
    const d = path.join(dst, 'svg', f);
    if (!fs.existsSync(d)) fs.copyFileSync(path.join(src, 'svg', f), d);
  }
  const licSrc = path.join(src, 'LICENSES.json'), licDst = path.join(dst, 'LICENSES.json');
  const bundled = JSON.parse(fs.readFileSync(licSrc, 'utf8'));
  let mine = { assets: {} };
  try { mine = JSON.parse(fs.readFileSync(licDst, 'utf8')); } catch { /* first run */ }
  mine.assets = { ...bundled.assets, ...(mine.assets || {}) };
  fs.writeFileSync(licDst, JSON.stringify(mine, null, 1));
}

function exe(name) { return IS_WIN ? name + '.exe' : name; }
function configureEnv(home, port) {
  const bin = path.join(VENDOR, 'bin');
  const pyDir = path.join(VENDOR, 'python');
  const python = IS_WIN ? path.join(pyDir, 'python.exe') : path.join(pyDir, 'bin', 'python3');
  const pathParts = [bin, IS_WIN ? pyDir : path.join(pyDir, 'bin')].filter((p) => fs.existsSync(p));
  process.env.PATH = [...pathParts, process.env.PATH || ''].join(path.delimiter);
  if (fs.existsSync(path.join(bin, exe('ffmpeg')))) process.env.MM_FFMPEG = path.join(bin, exe('ffmpeg'));
  if (fs.existsSync(python)) {
    process.env.MM_PYTHON = python;
    process.env.PYTHONNOUSERSITE = '1'; // never mix in packages from the user's own Python
    process.env.PYTHONIOENCODING = 'utf-8';
  }
  process.env.MM_HOME = home;
  process.env.MM_NO_IMAGEMAGICK = '1'; // same text measuring on every computer
  process.env.MM_FONT_FILE = path.join(APP, 'studio', 'fonts', 'LiberationSans-Bold.ttf');
  process.env.MM_FONT_NAME = 'Liberation Sans';
  process.env.MM_DEVANAGARI_FONT = path.join(APP, 'studio', 'fonts', 'NotoSansDevanagari-Bold.ttf');
  process.env.MM_DEVANAGARI_NAME = 'Noto Sans Devanagari';
  process.env.STUDIO_PORT = String(port);
  process.env.MM_DESKTOP = '1';
}

function freePort() {
  return new Promise((ok, bad) => {
    const s = net.createServer();
    s.unref(); s.on('error', bad);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); });
  });
}
function waitFor(port, ms = 30000) {
  const end = Date.now() + ms;
  return new Promise((ok, bad) => {
    const tryOnce = () => {
      const req = http.get({ host: '127.0.0.1', port, path: '/api/tools', timeout: 3000 }, (res) => { res.resume(); ok(); });
      req.on('error', () => (Date.now() > end ? bad(new Error('The studio did not start in time.')) : setTimeout(tryOnce, 300)));
      req.on('timeout', () => req.destroy());
    };
    tryOnce();
  });
}

let win;
async function start() {
  const home = userHome();
  const logFile = path.join(home, 'studio.log');
  const log = fs.createWriteStream(logFile, { flags: 'a' });
  const write = (k) => (...a) => { try { log.write(`[${new Date().toISOString()}] ${k} ${a.join(' ')}\n`); } catch { /* ignore */ } };
  console.log = write('log'); console.error = write('err'); console.warn = write('warn');
  try {
    syncLibrary(home);
    const port = await freePort();
    configureEnv(home, port);
    await import(pathToFileURL(path.join(APP, 'studio', 'server.mjs')).href);
    await waitFor(port);
    win = new BrowserWindow({
      width: 1440, height: 900, minWidth: 1024, minHeight: 680, title: 'Mighty Studio', backgroundColor: '#121216',
      icon: path.join(BASE, 'build', IS_WIN ? 'icon.ico' : 'icon.png'),
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    // Links to web pages (sources, help) open in the normal browser, never inside the studio window.
    win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url) && !url.startsWith(`http://127.0.0.1:${port}`)) shell.openExternal(url); return { action: 'deny' }; });
    win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(`http://127.0.0.1:${port}`)) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); } });
    await win.loadURL(`http://127.0.0.1:${port}/`);
    // Self-test (CI): save a screenshot of the loaded studio and quit.
    if (process.env.MS_SELFTEST) {
      if (process.env.MS_SELFTEST_JS) setTimeout(() => win.webContents.executeJavaScript(process.env.MS_SELFTEST_JS).catch(() => {}), 2500);
      setTimeout(async () => { const img = await win.webContents.capturePage(); fs.writeFileSync(process.env.MS_SELFTEST, img.toPNG()); console.log('selftest screenshot saved'); app.exit(0); }, 6000);
    }
  } catch (e) {
    write('fatal')(e.stack || e.message);
    dialog.showErrorBox('Mighty Studio could not start', `${e.message}\n\nDetails are in:\n${logFile}`);
    app.quit();
  }
}

const template = [
  ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
  { label: 'File', submenu: [
    { label: 'Open my Mighty Studio folder', click: () => shell.openPath(userHome()) },
    { type: 'separator' }, process.platform === 'darwin' ? { role: 'close' } : { role: 'quit' }] },
  { role: 'editMenu' },
  { label: 'View', submenu: [{ role: 'reload' }, { role: 'togglefullscreen' }, { type: 'separator' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }, { type: 'separator' }, { role: 'toggleDevTools' }] },
  { role: 'help', submenu: [
    { label: 'Mighty Studio on GitHub', click: () => shell.openExternal('https://github.com/nikkukn/mighty-studio') },
    { label: 'Get Ollama (free local AI)', click: () => shell.openExternal('https://ollama.com/download') }] },
];

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(() => { Menu.setApplicationMenu(Menu.buildFromTemplate(template)); start(); });
app.on('window-all-closed', () => app.quit());
