// Studio copy of lib/v3/measure.mjs (unchanged there), using named ffmpeg filter options so it works on newer ffmpeg.
// Text width measurement matching libass output: ImageMagick font metrics, calibrated once per
// font and size against a real libass render (cached), so overflow checks use true pixel widths.
import { spawnSync, execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makePortableMeasurer } from './textwidth.mjs';

// ImageMagick is optional: without it (Windows, the desktop app) widths come from the font file, calibrated against libass.
const IM = process.env.MM_NO_IMAGEMAGICK ? null : (() => { for (const c of ['magick', 'convert']) { const r = spawnSync(c, ['-version'], { encoding: 'utf8' }); if (r.status === 0 && /ImageMagick/.test(r.stdout || '')) return c; } return null; })();

function imWidth(text, fontFile, size) {
  const r = spawnSync(IM, ['-font', fontFile, '-pointsize', String(size), `label:${text.replace(/^[@]/, ' @')}`, '-format', '%w', 'info:'], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error('ImageMagick measure failed: ' + r.stderr);
  return Number(r.stdout.trim());
}

function libassWidth(text, fontName, fontsDir, size) {
  const dir = path.join(os.tmpdir(), 'mm-measure'); mkdirSync(dir, { recursive: true });
  const ass = path.join(dir, `m${size}.ass`), png = path.join(dir, `m${size}.png`);
  writeFileSync(ass, ['[Script Info]', 'ScriptType: v4.00+', 'PlayResX: 1080', 'PlayResY: 400', '', '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: M,${fontName},${size},&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1`, '', '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    `Dialogue: 0,0:00:00.00,0:00:01.00,M,,0,0,0,,{\\pos(20,20)}${text}`].join('\n'));
  execFileSync(process.env.MM_FFMPEG_LIBASS || 'ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=black:s=1080x400:d=1', '-vf', `ass=filename='${ass}':fontsdir='${fontsDir}':shaping=complex`, '-frames:v', '1', png]);
  const r = spawnSync(IM, [png, '-trim', '-format', '%w', 'info:'], { encoding: 'utf8' });
  return Number(r.stdout.trim());
}

export function makeMeasurer({ fontFile, fontName, fontsDir, cacheDir }) {
  if (!IM) return makePortableMeasurer({ fontFile, fontName, fontsDir, cacheDir });
  mkdirSync(cacheDir, { recursive: true });
  const calFile = path.join(cacheDir, 'calibration-studio-ass.json');
  const cal = existsSync(calFile) ? JSON.parse(readFileSync(calFile, 'utf8')) : {};
  const memo = new Map();
  const ratio = (size) => {
    const key = `${fontName}|${size}`;
    if (!cal[key]) {
      const probe = 'Read the tag before washing 0123';
      cal[key] = libassWidth(probe, fontName, fontsDir, size) / imWidth(probe, fontFile, size);
      writeFileSync(calFile, JSON.stringify(cal, null, 2));
    }
    return cal[key];
  };
  return (text, size) => {
    const k = `${size}|${text}`;
    if (!memo.has(k)) memo.set(k, Math.round(imWidth(text, fontFile, size) * ratio(size)));
    return memo.get(k);
  };
}
