// macOS: every program inside the app (Electron, ffmpeg, Python and its libraries) gets a free ad-hoc signature.
// Apple Silicon refuses to run unsigned code ("is damaged"); with ad-hoc signing the user only sees the normal
// "unidentified developer" prompt once (System Settings > Privacy & Security > Open Anyway).
const { execFileSync } = require('node:child_process');
const path = require('node:path');
exports.default = async function afterPack(ctx) {
  if (ctx.electronPlatformName !== 'darwin') return;
  const appPath = path.join(ctx.appOutDir, `${ctx.packager.appInfo.productFilename}.app`);
  const vendor = path.join(appPath, 'Contents', 'Resources', 'vendor');
  // Inner binaries first (Mach-O files: ffmpeg, ffprobe, python, .so/.dylib), then the whole bundle.
  execFileSync('bash', ['-c', `find "${vendor}" -type f \\( -perm -u+x -o -name '*.so' -o -name '*.dylib' \\) -print0 | xargs -0 -I{} sh -c 'file "{}" | grep -q Mach-O && codesign --force --sign - "{}" || true'`], { stdio: 'inherit' });
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', appPath], { stdio: 'inherit' });
  console.log('  ad-hoc signed', appPath);
};
