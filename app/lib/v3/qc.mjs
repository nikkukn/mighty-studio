// Automated quality control for render-v3 output.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { SAFE, CAPTION } from './captions.mjs';

export function probe(file) {
  const j = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,codec_name,width,height,r_frame_rate,pix_fmt,channels,sample_rate', '-of', 'json', file]).toString());
  const v = j.streams.find((s) => s.codec_type === 'video'), a = j.streams.find((s) => s.codec_type === 'audio');
  const [n, d] = (v?.r_frame_rate || '0/1').split('/').map(Number);
  return { duration: Number(j.format.duration), width: v?.width, height: v?.height, fps: d ? n / d : 0, pixFmt: v?.pix_fmt, vcodec: v?.codec_name, audio: a ? { codec: a.codec_name, channels: a.channels, sampleRate: Number(a.sample_rate) } : null };
}

export function blackSegments(file) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-i', file, '-vf', 'blackdetect=d=0.25:pic_th=0.98:pix_th=0.06', '-an', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  return [...r.matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)].map((m) => [+m[1], +m[2]]);
}

export function frameAt(file, t, out) {
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', t.toFixed(3), '-i', file, '-frames:v', '1', out]);
  return out;
}

const IM = spawnSync('which', ['magick']).status === 0 ? 'magick' : 'convert';
export function frameStd(png) {
  return Number(spawnSync(IM, [png, '-colorspace', 'gray', '-format', '%[fx:standard_deviation]', 'info:'], { encoding: 'utf8' }).stdout.trim());
}
export function ssim(a, b) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-i', a, '-i', b, '-lavfi', 'ssim', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  const m = r.match(/All:([\d.]+)/); return m ? Number(m[1]) : null;
}

// Caption timing: ordered, long enough to read, inside the spoken sentence, inside the video.
export function checkCaptionTiming(chunks, sentences, total) {
  const issues = [], warnings = [];
  let prevEnd = -1;
  chunks.forEach((c, i) => {
    const s = c.words[0].start, e = c.words.at(-1).end;
    if (s < prevEnd - 0.01) issues.push(`Caption ${i + 1} starts before the previous one ends`);
    if (e - s < 0.35) warnings.push(`Caption ${i + 1} "${c.lines.join(' ')}" is on screen only ${(e - s).toFixed(2)}s`);
    if (e > total) issues.push(`Caption ${i + 1} ends after the video`);
    if (c.lines.length > CAPTION.maxLines) issues.push(`Caption ${i + 1} has ${c.lines.length} lines`);
    for (const w of c.words) {
      if (w.end - w.start < 0.06) warnings.push(`Word "${w.w}" lasts ${(w.end - w.start).toFixed(3)}s`);
      const sen = sentences.find((x) => w.start >= x.start - 0.01 && w.end <= x.end + 0.01);
      if (!sen) issues.push(`Word "${w.w}" at ${w.start.toFixed(2)}s falls outside its spoken sentence`);
    }
    prevEnd = e;
  });
  return { issues, warnings };
}

// Text overflow: measured widths against their limits and the Shorts safe zone.
export function checkOverflow(items, measure) {
  const issues = [], rows = [];
  for (const it of items) {
    const lines = Array.isArray(it.text) ? it.text : [it.text];
    for (const line of lines) {
      const w = measure(line, it.size);
      rows.push({ where: it.where, line, width: w, max: it.max });
      if (w > it.max) issues.push(`${it.where}: "${line}" is ${w}px wide (limit ${it.max}px)`);
      if (w > SAFE.x1 - SAFE.x0) issues.push(`${it.where}: "${line}" is wider than the safe zone`);
    }
  }
  return { issues, rows };
}

export function checkRepetition(signatures, ssims = []) {
  const issues = [], warnings = [];
  for (let i = 1; i < signatures.length; i++) if (signatures[i] === signatures[i - 1]) issues.push(`Scenes ${i} and ${i + 1} use the same visual (${signatures[i]})`);
  const counts = {};
  for (const s of signatures) counts[s] = (counts[s] || 0) + 1;
  for (const [s, n] of Object.entries(counts)) if (n > 2) issues.push(`Visual ${s} is used ${n} times`);
  ssims.forEach((v, i) => { if (v != null && v > 0.97) warnings.push(`Scenes ${i + 1} and ${i + 2} look nearly identical (SSIM ${v.toFixed(3)})`); });
  return { issues, warnings };
}

export function checkAssets(used, licenses, root) {
  const issues = [];
  for (const a of used) {
    if (a.startsWith('symbol:')) continue;
    if (!existsSync(path.join(root, a))) issues.push(`Missing asset ${a}`);
    if (!licenses[a]) issues.push(`No licence record for ${a}`);
  }
  return { issues };
}

export function contactSheet(file, shots, out, tmp) {
  mkdirSync(tmp, { recursive: true });
  const args = [];
  shots.forEach((s, i) => { const png = frameAt(file, s.t, path.join(tmp, `cs${i}.png`)); args.push('-label', s.label, png); });
  const [bin, pre] = IM === 'magick' ? ['magick', ['montage']] : ['montage', []];
  execFileSync(bin, [...pre, ...args, '-tile', `${Math.min(shots.length, 5)}x`, '-geometry', '324x576+8+8', '-background', '#2a2a2e', '-fill', '#ffffff', '-pointsize', '22', out]);
  return out;
}
