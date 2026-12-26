// Text width without ImageMagick (used by the desktop app, where ImageMagick is not installed).
// Widths come from the font file itself (opentype.js), calibrated once per font and size against a real libass
// render read straight from ffmpeg's pixels, so caption fitting matches what the encoder draws.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import { readdirSync, copyFileSync } from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
let opentype = null;
try { opentype = require('opentype.js'); } catch { /* optional: falls back to measuring every string with ffmpeg */ }

const fonts = new Map();
function loadFont(file) {
  if (!opentype || /\.ttc$/i.test(file)) return null; // font collections are not supported by opentype.js
  if (!fonts.has(file)) {
    try { const b = readFileSync(file); fonts.set(file, opentype.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))); } catch { fonts.set(file, null); }
  }
  return fonts.get(file);
}
// Advance width of the text at `size` px, straight from the font's metrics (with kerning).
export function fontWidth(text, fontFile, size) {
  const f = loadFont(fontFile);
  if (!f) return null;
  return f.getAdvanceWidth(String(text), size, { kerning: true });
}

// A fontsdir value ffmpeg can parse when run from `cwd`: a relative path, or (Windows drive letters, another drive)
// a "fonts" folder next to the subtitle file holding copies of the font files.
export function fontsDirFor(cwd, fontsDir) {
  const rel = path.relative(cwd, fontsDir);
  if (rel && !/^[a-z]:/i.test(rel) && !rel.includes(':')) return rel.replace(/\\/g, '/');
  if (!rel) return '.';
  const local = path.join(cwd, 'fonts'); mkdirSync(local, { recursive: true });
  for (const f of readdirSync(fontsDir)) if (/\.(ttf|otf|ttc)$/i.test(f) && !existsSync(path.join(local, f))) copyFileSync(path.join(fontsDir, f), path.join(local, f));
  return 'fonts';
}
const ffmpegBin = () => process.env.MM_FFMPEG_LIBASS || process.env.MM_FFMPEG || 'ffmpeg';
// Ink width in pixels of `text` drawn by libass (the same renderer the encoder uses).
export function libassInkWidth(text, fontName, fontsDir, size, { canvasW = 2400, canvasH = Math.max(200, Math.round(size * 3)) } = {}) {
  const dir = path.join(os.tmpdir(), 'mm-textwidth'); mkdirSync(dir, { recursive: true });
  const ass = path.join(dir, `w${process.pid}.ass`);
  writeFileSync(ass, ['[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${canvasW}`, `PlayResY: ${canvasH}`, '', '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: M,${fontName},${size},&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1`, '', '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    `Dialogue: 0,0:00:00.00,0:00:01.00,M,,0,0,0,,{\\pos(20,${Math.round(size * 0.5)})}${text}`].join('\n'));
  // Relative paths (cwd = the .ass folder): Windows drive letters would break the filter options.
  const fdir = fontsDirFor(dir, fontsDir);
  const r = spawnSync(ffmpegBin(), ['-v', 'error', '-f', 'lavfi', '-i', `color=black:s=${canvasW}x${canvasH}:d=1`,
    '-vf', `ass=filename='${path.basename(ass)}':fontsdir='${fdir}':shaping=complex`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'],
  { cwd: dir, maxBuffer: canvasW * canvasH + 1024 });
  if (r.status !== 0 || !r.stdout || r.stdout.length < canvasW * canvasH) throw new Error('libass measure failed: ' + String(r.stderr || '').slice(-200));
  const px = r.stdout; let minX = canvasW, maxX = -1;
  for (let y = 0; y < canvasH; y++) {
    const row = y * canvasW;
    for (let x = 0; x < minX; x++) if (px[row + x] > 40) { minX = x; break; }
    for (let x = canvasW - 1; x > maxX; x--) if (px[row + x] > 40) { maxX = x; break; }
  }
  return maxX >= minX ? maxX - minX + 1 : 0;
}

// Measurer with the same contract as lib/measure.mjs makeMeasurer: (text, size) => pixel width as libass draws it.
export function makePortableMeasurer({ fontFile, fontName, fontsDir, cacheDir }) {
  mkdirSync(cacheDir, { recursive: true });
  const calFile = path.join(cacheDir, 'calibration-portable.json');
  let cal = {}; try { if (existsSync(calFile)) cal = JSON.parse(readFileSync(calFile, 'utf8')); } catch { cal = {}; }
  const memo = new Map();
  const haveFont = fontWidth('Test', fontFile, 100) != null;
  const ratio = (size) => {
    const key = `${fontName}|${path.basename(fontFile)}|${size}`;
    if (!cal[key]) {
      const probe = 'Read the tag before washing 0123';
      cal[key] = libassInkWidth(probe, fontName, fontsDir, size) / fontWidth(probe, fontFile, size);
      try { writeFileSync(calFile, JSON.stringify(cal, null, 1)); } catch { /* cache only */ }
    }
    return cal[key];
  };
  return (text, size) => {
    const k = `${size}|${text}`;
    if (!memo.has(k)) memo.set(k, Math.round(haveFont ? fontWidth(text, fontFile, size) * ratio(size) : libassInkWidth(text, fontName, fontsDir, size)));
    return memo.get(k);
  };
}
