// macOS: every program inside the app (Electron, ffmpeg, Python and its libraries) gets a free ad-hoc signature.
// Apple Silicon refuses to run unsigned code ("is damaged"); with ad-hoc signing the user only sees the normal
// "unidentified developer" prompt once (System Settings > Privacy & Security > Open Anyway).
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const MACHO = new Set(['feedface', 'feedfacf', 'cefaedfe', 'cffaedfe', 'cafebabe', 'bebafeca']);
function isMachO(f) {
  try { const fd = fs.openSync(f, 'r'); const b = Buffer.alloc(4); fs.readSync(fd, b, 0, 4, 0); fs.closeSync(fd); return MACHO.has(b.toString('hex')); } catch { return false; }
}
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isSymbolicLink()) continue;
    if (e.isDirectory()) walk(p, out); else if (e.isFile() && isMachO(p)) out.push(p);
  }
  return out;
}
exports.default = async function afterPack(ctx) {
  if (ctx.electronPlatformName !== 'darwin') return;
  const appPath = path.join(ctx.appOutDir, `${ctx.packager.appInfo.productFilename}.app`);
  const vendor = path.join(appPath, 'Contents', 'Resources', 'vendor');
  const files = fs.existsSync(vendor) ? walk(vendor) : [];
  let failed = 0;
  for (const f of files) {
    const r = spawnSync('codesign', ['--force', '--sign', '-', f], { encoding: 'utf8' });
    if (r.status !== 0) { failed++; console.log(`  codesign skipped ${path.relative(appPath, f)}: ${(r.stderr || '').trim().split('\n').pop()}`); }
  }
  console.log(`  ad-hoc signed ${files.length - failed}/${files.length} bundled programs`);
  const r = spawnSync('codesign', ['--force', '--deep', '--sign', '-', appPath], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error('codesign of the app failed: ' + r.stderr);
  const v = spawnSync('codesign', ['--verify', '--deep', '--strict', appPath], { encoding: 'utf8' });
  console.log('  verify:', v.status === 0 ? 'OK' : v.stderr.trim());
};
