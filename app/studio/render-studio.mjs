#!/usr/bin/env node
// Studio renderer: renders a studio project (studio/projects/<name>.json) at any size, with narration
// (Kokoro, offline) or manual scene timing. Reuses the render-v3 engine parts; render-v3.mjs is unchanged.
// Usage: node studio/render-studio.mjs studio/projects/<name>.json [--quality draft|final] [--out dir]
// Prints "STEP <name>" progress lines and a final "RESULT {json}" line.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { compileSvg, assColor } from '../lib/v3/svg.mjs';
import { careSymbol } from '../lib/v3/symbols.mjs';
import { prepareSentence, generateMusic, generateMusicArc, generateSfx, buildSfxTrack, buildVoiceTrack, mixAudio, VOICE_WARM, PAUSE } from '../lib/v3/audio.mjs';
import { splitSentences, synthesise, speakable, spokenPair, mergeTimedWords, LANGS, langOfVoice, defaultVoice, scriptFont } from './lib/speech.mjs';
import { wordTimes, chunkWords } from '../lib/v3/captions.mjs';
import { makeMeasurer } from './lib/measure.mjs';
import { fontWidth, libassInkWidth, fontsDirFor } from './lib/textwidth.mjs';
import { findFfmpeg, NO_LIBASS } from './lib/ffbin.mjs';
import { animateScenes, assEvent } from './lib/anim.mjs';
import { defaults, resolveAt, estimateWords, recolorSource, backgroundSvg, assLines, SLUG, norm } from './lib/project.mjs';

const STUDIO = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(STUDIO);
const DATA = process.env.MM_HOME || ROOT; // writable folder in the desktop app; the repo itself otherwise
const argv = process.argv.slice(2);
const opt = (k, d = null) => { const i = argv.indexOf('--' + k); return i < 0 ? d : argv[i + 1]; };
const step = (s) => console.log('STEP ' + s);
const TRANS = 0.45;

async function main() {
  const file = argv.find((a) => a.endsWith('.json'));
  if (!file) throw new Error('Usage: node studio/render-studio.mjs <project.json> [--quality draft|final]');
  const P = defaults(JSON.parse(fs.readFileSync(file, 'utf8')));
  const W = Math.round(P.video.width / 2) * 2, H = Math.round(P.video.height / 2) * 2, FPS = P.video.fps || 30;
  if (W < 240 || H < 240 || W > 3840 || H > 3840) throw new Error(`Unsupported size ${W}x${H}`);
  if (!P.scenes.length) throw new Error('The project has no scenes');
  const U = Math.min(W, H) / 1080; // type and art scale relative to the 1080 design size
  const quality = opt('quality', 'draft');
  const name = path.basename(file, '.json').replace(/[^a-z0-9-]/gi, '-').toLowerCase();
  const out = opt('out') || path.join(process.env.MM_HOME ? path.join(DATA, 'renders') : path.join(STUDIO, 'renders'), `${name}-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}`);
  fs.mkdirSync(out, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-studio-'));
  const warnings = [];
  const mac = process.platform === 'darwin';
  // The desktop app ships its own font (MM_FONT_FILE / MM_FONT_NAME) so videos look the same on Windows, macOS and Linux.
  const bundledFont = process.env.MM_FONT_FILE && fs.existsSync(process.env.MM_FONT_FILE) ? process.env.MM_FONT_FILE : null;
  const fontFile = bundledFont || (mac ? ['/System/Library/Fonts/Supplemental/Arial Bold.ttf', '/Library/Fonts/Arial Bold.ttf'] : ['/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', path.join(STUDIO, 'fonts', 'LiberationSans-Bold.ttf')]).find((f) => fs.existsSync(f));
  if (!fontFile) throw new Error('Font not found (Arial Bold on macOS, DejaVu Sans Bold on Linux)');
  const LANG = LANGS[P.language] ? P.language : 'en';
  const SF = scriptFont(LANG, mac);
  if (LANG === 'hi' && !SF) warnings.push('No Devanagari font found; Hindi text may show as boxes');
  const fontName = SF ? SF.name : (bundledFont ? (process.env.MM_FONT_NAME || 'Liberation Sans') : mac ? 'Arial' : /Liberation/.test(fontFile) ? 'Liberation Sans' : 'DejaVu Sans'), fontsDir = SF ? SF.dir : path.dirname(fontFile);
  let VOICE = P.voice || defaultVoice(LANG);
  if (langOfVoice(VOICE) !== LANG) { const dv = LANG === 'hi' ? 'piper:hi_IN-rohan-medium' : defaultVoice(LANG); warnings.push(`Voice ${VOICE} does not speak ${LANGS[LANG].name}; using ${dv}`); VOICE = dv; }
  const FF = findFfmpeg(); if (!FF) throw new Error(NO_LIBASS);
  process.env.MM_FFMPEG_LIBASS = FF;
  // Devanagari fonts reserve tall line space, so libass draws their letters smaller than Latin at the same size.
  // Measure once per font (cached) and scale Hindi text so it matches the board.
  const TK = SF ? scriptScale(SF, FF) : 1;
  if (SF && TK === 1.45) warnings.push('Hindi text size estimated (install ImageMagick for an exact match)');

  // 1. Timeline: speech (narration mode) or the scene durations you set (manual mode).
  step('timeline');
  const narr = P.timing === 'narration';
  // Each sentence is read in its speech-friendly form (money, percents and symbols spelled out); captions show that form.
  // Hindi numbers are read as words (10,000 -> दस हज़ार) while captions keep the digits.
  const pairsByScene = P.scenes.map((s) => (narr && s.narration?.trim() ? splitSentences(s.narration).map((x) => speakable(x, LANG)).filter(Boolean).map((d) => spokenPair(d, LANG)) : []));
  const sentencesByScene = pairsByScene.map((ps) => ps.map((p) => p.spoken));
  // Two-person scripts: each scene is read by its speaker's voice (P.speakers[scene.speaker].voice).
  const speakerVoice = new Map();
  const voiceOf = (si) => {
    const sp = P.speakers?.[P.scenes[si].speaker];
    if (!sp?.voice) return VOICE;
    if (!speakerVoice.has(sp.voice)) {
      let v = sp.voice;
      if (langOfVoice(v) !== LANG) { warnings.push(`${sp.name || 'Speaker'}: voice ${v} does not speak ${LANGS[LANG].name}; using ${VOICE}`); v = VOICE; }
      speakerVoice.set(sp.voice, v);
    }
    return speakerVoice.get(sp.voice);
  };
  const key = (v, text) => v + '\u0001' + text;
  let synth = new Map();
  if (narr && sentencesByScene.some((x) => x.length)) {
    step('voice');
    const byVoice = new Map();
    sentencesByScene.forEach((ss, si) => { const v = voiceOf(si); if (!byVoice.has(v)) byVoice.set(v, new Set()); ss.forEach((x) => byVoice.get(v).add(x)); });
    for (const [v, set] of byVoice) {
      if (byVoice.size > 1) console.log(`  voice ${v}: ${set.size} sentence(s)`);
      synthesise([...set], { root: ROOT, cacheDir: path.join(DATA, 'cache', 'v3', 'tts'), voice: v, speed: P.speed || LANGS[LANG].speed, lang: LANG, log: (m) => console.log('  ' + m) })
        .forEach((r) => { const prep = prepareSentence(r.raw, r.raw.replace(/\.wav$/, '.trim48.wav')); synth.set(key(v, r.text), { text: r.text, file: prep.file, dur: prep.dur, pauses: prep.pauses, words: r.meta.words, phonemes: r.meta.phonemes, timings: r.meta.timings }); });
    }
  }
  let t = narr ? PAUSE.lead : 0; const sentences = [], bounds = [];
  P.scenes.forEach((sc, si) => {
    const ss = sentencesByScene[si], first = t;
    if (ss.length) {
      const v = narr ? voiceOf(si) : VOICE; ss.forEach((text, j) => { const s = synth.get(key(v, text)); const pr = pairsByScene[si][j]; sentences.push({ ...s, scene: si, start: t, end: t + s.dur, display: pr.display, counts: pr.counts }); t += s.dur + (j < ss.length - 1 ? PAUSE.sentence : 0); });
      if (sc.hold) t += Number(sc.hold) || 0;
    } else t += Math.max(0.5, Number(sc.duration) || 3);
    bounds.push({ speechStart: first, speechEnd: t });
    if (narr) t += si < P.scenes.length - 1 ? PAUSE.scene : PAUSE.tail;
  });
  const total = +(narr ? t : t).toFixed(3);
  const tl = bounds.map((b, i) => ({ ...b, start: i === 0 ? 0 : (bounds[i - 1].speechEnd + b.speechStart) / 2, end: i === bounds.length - 1 ? total : (b.speechEnd + bounds[i + 1].speechStart) / 2 }));
  if (!narr) tl.forEach((s) => { s.start = s.speechStart; s.end = s.speechEnd; });
  const words = narr ? sentences.flatMap((s) => mergeTimedWords(wordTimes(s), s.counts, String(s.display).split(/\s+/).filter(Boolean)).map((w) => ({ ...w, scene: s.scene }))) : [];
  const sceneWords = (i) => (narr && sentencesByScene[i].length ? words.filter((w) => w.scene === i) : estimateWords(P.scenes[i].narration, tl[i].start, tl[i].end));

  // 2. Layers -> animated elements.
  step('layers');
  const svgCache = new Map(); const used = new Set(); const sfx = [];
  const loadSvg = (name, colors) => {
    const key = name + JSON.stringify(colors || {});
    if (!svgCache.has(key)) {
      const f = path.join(DATA, 'assets', 'v3', 'svg', name.replace(/\.svg$/, '') + '.svg');
      if (!/^[\w.-]+$/.test(name) || !fs.existsSync(f)) throw new Error(`Missing SVG ${name}`);
      svgCache.set(key, compileSvg(recolorSource(fs.readFileSync(f, 'utf8'), colors)));
      used.add(path.relative(DATA, f));
    }
    return svgCache.get(key);
  };
  const bgElement = (bg, si) => ({ id: `bg${si}`, kind: 'svg', svg: compileSvg(backgroundSvg(bg, W, H)), x: W / 2, y: H / 2, w: W * 1.14, layer: -9, alpha: 1 });
  const animScenes = P.scenes.map((sc, i) => {
    const ws = sceneWords(i), start = tl[i].start;
    const warn = (m) => warnings.push(`Scene ${i + 1}: ${m}`);
    const R = (at, fb) => resolveAt(at, ws, start, fb, warn);
    const els = [bgElement(sc.background || P.background, i)];
    sc.layers.forEach((L, n) => {
      if (L.hidden) return;
      const enter = L.enter ? { ...L.enter, at: R(L.enter.at, 0) } : null;
      const exit = L.exit ? { ...L.exit, at: R(L.exit.at, 99) } : null;
      const keys = (L.keys || []).map((k) => ({ ...k, at: R(k.at, 0) }));
      const base = { id: L.id || `l${n}`, layer: n, x: L.x ?? W / 2, y: L.y ?? H / 2, rot: L.rot || 0, alpha: L.alpha ?? 1, enter, exit, keys, loop: L.loop || null, tint: L.tint || null, fixed: !!L.fixed, bg: !!L.bg };
      if (L.sfx && enter) sfx.push({ type: L.sfx, at: start + enter.at, gain: L.sfxGain });
      if (L.kind === 'svg' || L.svg) els.push({ ...base, kind: 'svg', svg: loadSvg(L.svg, L.colors), w: L.w ?? 300 });
      else if (L.kind === 'symbol' || L.symbol) { els.push({ ...base, kind: 'svg', svg: compileSvg(careSymbol(L.symbol.kind, L.symbol.opts || {}, L.symbol.color || '#ffffff')), w: L.w ?? 160 }); used.add('symbol:care-symbols'); }
      else if (L.text != null) els.push({ ...base, kind: 'text', text: assLines(L.text), size: Math.round((L.size ?? 56) * TK), color: L.color || '#ffffff', box: L.box || null, pad: L.pad, outline: L.outline, outlineColor: L.outlineColor, w: 100, baseW: 100, align: L.align });
    });
    return { start: tl[i].start, end: tl[i].end, elements: els, camera: sc.camera || null,
      transIn: i ? { type: sc.transition || 'fade', dur: sc.transition === 'cut' ? 0 : TRANS } : null,
      transOut: i < P.scenes.length - 1 ? { type: P.scenes[i + 1].transition || 'fade', dur: P.scenes[i + 1].transition === 'cut' ? 0 : TRANS } : null };
  });

  // 3. Captions (narration only), watermark and optional end card.
  step('captions');
  const CAP = { size: Math.round((P.captions.size || Math.round(74 * U)) * TK), maxLineChars: (W > H ? 34 : 18) + (LANG === 'hi' ? 8 : 0), maxLines: 2, maxWords: W > H ? 9 : 6, maxWidth: Math.round(W * (W > H ? 0.62 : 0.76)) };
  let measure;
  try { measure = makeMeasurer({ fontFile: SF ? SF.file : fontFile, fontName, fontsDir, cacheDir: path.join(DATA, 'cache', 'v3') }); measure('Test', CAP.size); }
  catch (e) { measure = (text, size) => Math.round(String(text).length * size * 0.58); warnings.push('Caption widths are estimated (' + String(e.message).slice(0, 80) + ')'); }
  const capEvents = [];
  if (narr && P.captions.on && words.length) {
    const YEL0 = assColor(P.captions.highlight || '#ffce00'), WHITE = assColor(P.captions.color || '#ffffff');
    const keywords = new Set(P.scenes.flatMap((s) => s.keywords || []).map(norm));
    const chunks = sentences.flatMap((s) => chunkWords(words.filter((w) => w.start >= s.start - 1e-6 && w.end <= s.end + 1e-6), (x) => measure(x, CAP.size), CAP).map((c) => ({ ...c, sceneEnd: tl[s.scene].end - 0.05 })));
    chunks.forEach((ch, ci) => {
      const next = chunks[ci + 1], ws = ch.words;
      const spc = P.speakers?.[P.scenes[ws[0]?.scene]?.speaker]?.color; const YEL = spc ? assColor(spc) : YEL0;
      const end = Math.min(next ? next.words[0].start : ws.at(-1).end + 0.6, ws.at(-1).end + 0.45, ch.sceneEnd);
      ws.forEach((w, i) => {
        const a = i === 0 ? Math.max(0, w.start - 0.04) : w.start, b = i === ws.length - 1 ? Math.max(end, w.end) : ws[i + 1].start;
        let idx = 0;
        const lines = ch.lines.map((line) => line.split(' ').map((tok) => { const j = idx++; if (j === i) return `{\\1c${YEL}\\fscx112\\fscy112\\u1}${tok}{\\u0\\fscx100\\fscy100\\1c${WHITE}}`; return keywords.has(norm(tok)) ? `{\\1c${YEL}}${tok}{\\1c${WHITE}}` : tok; }).join(' '));
        capEvents.push({ layer: 100, a, b, style: 'Cap', text: `{\\pos(${W / 2},${P.captions.y})${i === 0 ? '\\fad(70,0)' : ''}}${lines.join('\\N')}` });
      });
    });
  }
  const endCard = P.endCard ? Math.max((tl.at(-1).speechEnd ?? total) + 0.3, total - 1.5) : null;
  const brand = [];
  if (P.watermark.on && P.watermark.text) brand.push({ layer: 95, a: 0, b: total, style: 'Brand', text: `{\\an4\\pos(${Math.round(176 * U)},${Math.round(194 * U)})\\alpha&H60&}${P.watermark.text}` });
  if (endCard) brand.push(
    { layer: 96, a: endCard, b: total + 0.1, style: 'Draw', text: `{\\an7\\pos(0,0)\\1c${assColor('#101012')}\\fad(350,0)\\p1}m 0 0 l ${W} 0 l ${W} ${H} l 0 ${H}{\\p0}` },
    { layer: 97, a: endCard + 0.25, b: total + 0.1, style: 'Brand', text: `{\\an5\\pos(${W / 2},${Math.round(H * 0.55)})\\fs${Math.round(64 * U * TK)}\\alpha&H00&\\fad(300,0)}${P.watermark.text || P.title}` });
  const ev = animateScenes(animScenes, { fps: FPS, W, H });
  const assFile = path.join(tmp, 'scene.ass');
  const style = (n, size, prim, outl, back, bs, o, sh, al) => `Style: ${n},${fontName},${size},${prim},${prim},${outl},${back},-1,0,0,0,100,100,0,0,${bs},${o},${sh},${al},0,0,0,1`;
  fs.writeFileSync(assFile, ['[Script Info]', 'ScriptType: v4.00+', `PlayResX: ${W}`, `PlayResY: ${H}`, 'WrapStyle: 2', 'ScaledBorderAndShadow: yes', '',
    '[V4+ Styles]', 'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    style('Draw', 10, '&H0000CEFF', '&H00000000', '&H00000000', 1, 0, 0, 7), style('Art', 40, '&H00FFFFFF', '&H00000000', '&H00000000', 1, 0, 0, 5),
    style('Chip', 44, '&H00121010', '&H0000CEFF', '&H0000CEFF', 3, 12, 0, 5), style('Cap', CAP.size, assColor(P.captions.color || '#ffffff'), assColor(P.captions.outlineColor || '#000000'), '&H8C000000', 1, Math.max(3, Math.round(7 * U)), 3, 5),
    style('Brand', Math.round(34 * U * TK), '&H0000CEFF', '&H00000000', '&H00000000', 1, 0, 0, 4), '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...ev.map(assEvent), ...capEvents.map(assEvent), ...brand.map(assEvent), ''].join('\n'));

  // 4. Audio: voice (if any), original music, effects, loudness to -14 LUFS.
  step('audio');
  const voiceWav = path.join(tmp, 'voice.wav'), musicWav = path.join(tmp, 'music.wav'), sfxWav = path.join(tmp, 'sfx.wav'), audioWav = path.join(tmp, 'audio.wav');
  const ff = (...a) => execFileSync(FF, ['-hide_banner', '-loglevel', 'error', '-y', ...a.map(String)]);
  if (sentences.length) buildVoiceTrack({ sentences, total }, voiceWav, { pitch: P.audio?.pitch });
  else ff('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono', '-t', total.toFixed(3), '-c:a', 'pcm_f32le', voiceWav);
  const music = P.music || 'pad';
  const turnIdx = Math.min(P.scenes.length - 1, P.turnScene ?? P.audio?.turnScene ?? Math.floor(P.scenes.length * 0.6));
  const mdir = path.join(DATA, 'cache', 'v3', 'music'); fs.mkdirSync(mdir, { recursive: true });
  if (music === 'none') ff('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono', '-t', total.toFixed(3), musicWav);
  else if (music === 'arc') { const turn = tl[turnIdx].start; const c = path.join(mdir, `mm-arc-${total.toFixed(2)}-${turn.toFixed(2)}.wav`); generateMusicArc(c, total, turn); fs.copyFileSync(c, musicWav); }
  else { const c = path.join(mdir, `mm-pad-1-${total.toFixed(1)}.wav`); generateMusic(c, total); fs.copyFileSync(c, musicWav); }
  const nw = norm;
  const extra = (P.audio?.cues || []).flatMap((c) => {
    let at = c.at ?? null;
    if (c.scene != null && !P.scenes[c.scene]) return [];
    if (c.word) { const w = (c.scene != null ? sceneWords(c.scene) : words).filter((x) => nw(x.w) === nw(c.word))[c.nth ?? 0]; at = w ? w.start : null; }
    else if (c.scene != null && tl[c.scene]) at = tl[c.scene][c.edge === 'end' ? 'end' : 'start'];
    if (at == null) { warnings.push(`audio cue "${c.type}" word "${c.word}" not found; skipped`); return []; }
    at += c.offset ?? 0;
    return Array.from({ length: c.repeat ?? 1 }, (_, k) => ({ type: c.type, at: Math.max(0, at + k * (c.every ?? 0)), gain: c.gain }));
  });
  const cues = [...sfx, ...extra, ...tl.slice(1).filter((_, i) => P.scenes[i + 1].transition !== 'cut').map((sc) => ({ type: 'whoosh', at: Math.max(0, sc.start - 0.22), gain: 0.45 }))].sort((a, b) => a.at - b.at);
  const sfxFiles = generateSfx(path.join(DATA, 'cache', 'v3', 'sfx'));
  buildSfxTrack(cues.filter((c) => sfxFiles[c.type]), sfxFiles, total, sfxWav);
  mixAudio({ voice: voiceWav, music: musicWav, sfx: sfxWav, total, out: audioWav, musicGain: music === 'arc' ? 0.26 : sentences.length ? 0.22 : 0.5, voiceFx: P.audio?.voice === 'warm' ? VOICE_WARM : null });

  // 5. Encode (one pass): base colour -> animated layers + captions -> optional logo watermark.
  step('encode');
  const video = path.join(out, 'video.mp4');
  const logo = path.join(ROOT, 'logo.png');
  const useLogo = P.watermark.on && P.watermark.logo !== false && fs.existsSync(logo);
  const base = (P.background.type === 'solid' ? P.background.color : P.background.to) || '#000000';
  const ins = ['-f', 'lavfi', '-i', `color=c=${base.replace('#', '0x')}:s=${W}x${H}:r=${FPS}:d=${total.toFixed(3)}`];
  if (useLogo) ins.push('-loop', '1', '-framerate', String(FPS), '-i', logo);
  ins.push('-i', audioWav);
  // Named filter options work on every ffmpeg version (newer ones reject the short "subtitles=file:fontsdir=" form).
  const q = (v) => "'" + String(v).replace(/\\/g, '/') + "'";
  // Windows drive letters (C:) break ffmpeg filter options: the encode runs from the subtitle's folder with relative paths.
  const encCwd = path.dirname(assFile);
  const rel = (p) => { const r = path.relative(encCwd, p); return r && !/^[a-z]:/i.test(r) ? r : p; };
  const lw = Math.round(96 * U);
  const tail = useLogo
    ? `;[1:v]colorkey=black:0.12:0.05,scale=${lw}:-1,format=rgba,colorchannelmixer=aa=0.75[w];[s][w]overlay=${Math.round(66 * U)}:${Math.round(146 * U)}:format=auto${endCard ? `:enable='lt(t,${endCard.toFixed(2)})'` : ''},format=yuv420p[v]`
    : ';[s]null[v]';
  const fast = quality !== 'final';
  const encode = (subFilter) => spawnSync(FF, ['-v', 'error', '-y', ...ins, '-filter_complex', `[0:v]format=yuv420p,${subFilter}[s]` + tail, '-map', '[v]', '-map', `${useLogo ? 2 : 1}:a`, '-t', total.toFixed(3), '-r', String(FPS),
    '-c:v', 'libx264', '-preset', process.env.MM_PRESET || (fast ? 'veryfast' : 'medium'), '-crf', fast ? '24' : '19', '-pix_fmt', 'yuv420p', '-threads', '4',
    '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', video], { encoding: 'utf8', cwd: encCwd });
  // The ass filter with complex shaping draws Hindi vowel signs in the right order (the subtitles filter scrambles मिलने into मलिने).
  let r = encode(`ass=filename=${q(rel(assFile))}:fontsdir=${q(fontsDirFor(encCwd, fontsDir))}:shaping=complex`);
  if (r.status !== 0) { console.log('  ass filter failed, trying the subtitles filter: ' + (r.stderr || '').split('\n').filter(Boolean).slice(-1)[0]); r = encode(`subtitles=filename=${q(rel(assFile))}:fontsdir=${q(fontsDirFor(encCwd, fontsDir))}`); }
  if (r.status !== 0 && /No such filter|Filter not found|Unknown filter/i.test(r.stderr || '')) throw new Error(NO_LIBASS);
  if (r.status !== 0) throw new Error('ffmpeg encode failed: ' + (r.stderr || '').slice(-600));

  // 6. Outputs: video, project copy, captions, a poster frame and a result summary.
  step('finish');
  fs.copyFileSync(file, path.join(out, 'project.json'));
  if (P.sources?.length) fs.writeFileSync(path.join(out, 'description.txt'), [P.title, '', 'Sources:', ...P.sources.map((s) => `${s.title}${s.date ? ' (' + s.date + ')' : ''}: ${s.url}`)].join('\n') + '\n');
  const poster = path.join(out, 'poster.jpg');
  spawnSync(FF, ['-v', 'error', '-y', '-ss', String(Math.min(total - 0.1, tl[0].end * 0.7)), '-i', video, '-frames:v', '1', '-q:v', '4', poster]);
  const result = { textScale: TK, video: path.relative(ROOT, video), poster: path.relative(ROOT, poster), width: W, height: H, fps: FPS, duration: total, timing: P.timing, language: LANG, voice: narr ? VOICE : null, ...(speakerVoice.size ? { voices: [...new Set(speakerVoice.values())] } : {}), scenes: tl.map((s, i) => ({ scene: i + 1, start: +s.start.toFixed(2), end: +s.end.toFixed(2) })), assets: [...used], warnings };
  fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(result, null, 1));
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('RESULT ' + JSON.stringify(result));
}
function scriptScale(sf, FF) {
  const cacheF = path.join(DATA, 'cache', 'v3', 'script-scale.json');
  let c = {}; try { c = JSON.parse(fs.readFileSync(cacheF, 'utf8')); } catch {}
  const key = sf.name + '|' + sf.file + '|ass'; if (c[key]) return c[key];
  try {
    const probe = 'Hello 0123 नमस्ते';
    const IM = process.platform === 'win32' || process.env.MM_NO_IMAGEMAGICK ? '' : String(spawnSync('sh', ['-c', 'command -v magick || command -v convert'], { encoding: 'utf8' }).stdout || '').trim();
    if (!IM) { // portable path: font metrics + libass pixels, no ImageMagick
      const fw = fontWidth(probe, sf.file, 100); if (!fw) return 1.45;
      const lw = libassInkWidth(probe, sf.name, sf.dir, 100);
      if (!(lw > 0)) return 1.45;
      const k = Math.min(2.2, Math.max(1, +(0.87 / (lw / fw)).toFixed(3)));
      c[key] = k; fs.mkdirSync(path.dirname(cacheF), { recursive: true }); fs.writeFileSync(cacheF, JSON.stringify(c, null, 1)); return k;
    }
    const imW = Number(spawnSync(IM, ['-font', sf.file, '-pointsize', '100', 'label:' + probe, '-format', '%w', 'info:'], { encoding: 'utf8' }).stdout.trim());
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-scale-')), ass = path.join(d, 'p.ass'), png = path.join(d, 'p.png');
    fs.writeFileSync(ass, ['[Script Info]', 'ScriptType: v4.00+', 'PlayResX: 2400', 'PlayResY: 400', '', '[V4+ Styles]', 'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
      `Style: M,${sf.name},100,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1`, '', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text', `Dialogue: 0,0:00:00.00,0:00:01.00,M,,0,0,0,,{\\pos(20,20)}${probe}`].join('\n'));
    spawnSync(FF, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=black:s=2400x400:d=1', '-vf', `ass=filename='${ass}':fontsdir='${sf.dir}':shaping=complex`, '-frames:v', '1', png]);
    const laW = Number(spawnSync(IM, [png, '-trim', '-format', '%w', 'info:'], { encoding: 'utf8' }).stdout.trim());
    fs.rmSync(d, { recursive: true, force: true });
    if (!(imW > 0 && laW > 0)) return 1.45;
    const k = Math.min(2.2, Math.max(1, +(0.87 / (laW / imW)).toFixed(3)));
    c[key] = k; fs.mkdirSync(path.dirname(cacheF), { recursive: true }); fs.writeFileSync(cacheF, JSON.stringify(c, null, 1)); return k;
  } catch { return 1.45; }
}

main().catch((e) => { console.error('Error: ' + e.message); process.exitCode = 1; });
