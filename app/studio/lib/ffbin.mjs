// Finds an ffmpeg that can draw subtitles (libass). Homebrew's standard ffmpeg no longer includes libass;
// "brew install ffmpeg-full" installs a full build beside it (not on PATH), which this finds automatically.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
let cached;
export function findFfmpeg() {
  if (cached !== undefined) return cached;
  const cands = [process.env.MM_FFMPEG, '/opt/homebrew/opt/ffmpeg-full/bin/ffmpeg', '/usr/local/opt/ffmpeg-full/bin/ffmpeg', 'ffmpeg',
    '/opt/homebrew/opt/ffmpeg@7/bin/ffmpeg', '/usr/local/opt/ffmpeg@7/bin/ffmpeg', '/opt/homebrew/opt/ffmpeg@6/bin/ffmpeg', '/usr/local/opt/ffmpeg@6/bin/ffmpeg'].filter(Boolean);
  for (const c of cands) {
    if (c.includes('/') && !existsSync(c)) continue;
    const r = spawnSync(c, ['-hide_banner', '-filters'], { encoding: 'utf8' });
    if (r.status === 0 && /\ssubtitles\s/.test(r.stdout)) return (cached = c);
  }
  return (cached = null);
}
export const NO_LIBASS = 'Your ffmpeg cannot draw subtitles (it was built without libass), which the renderer needs for every layer. Fix: in Terminal run  brew install ffmpeg-full  then render again. The studio finds it automatically.';
