// Audio engine: sentence-level TTS (cached), timeline with natural pauses, original music bed,
// subtle sound effects, ducking, two-pass loudness normalisation, clipping detection.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { hash } from './cache.mjs';

export const PAUSE = { lead: 0.12, sentence: 0.24, scene: 0.42, tail: 1.6 };
// v4: snappier delivery, suspense beats, and a short tail so the Short loops back into its hook.
export const PAUSE_V4 = { lead: 0.05, sentence: 0.14, scene: 0.22, tail: 0.45, suspense: 0.45, question: 0.12 };
const ff = (...a) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...a.map(String)], { stdio: ['ignore', 'pipe', 'pipe'] });
// Duration in seconds. WAV files are read from their header (exact, no extra program); anything else asks ffprobe,
// or ffmpeg when ffprobe is not installed (the desktop app ships ffmpeg only).
export const duration = (f) => {
  try {
    const b = readFileSync(f);
    if (b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WAVE') {
      let p = 12, byteRate = 0;
      while (p + 8 <= b.length) {
        const id = b.toString('ascii', p, p + 4), size = b.readUInt32LE(p + 4);
        if (id === 'fmt ') byteRate = b.readUInt32LE(p + 16);
        if (id === 'data' && byteRate) return Math.min(size, b.length - p - 8) / byteRate;
        p += 8 + size + (size % 2);
      }
    }
  } catch { /* fall through */ }
  const pr = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { encoding: 'utf8' });
  if (pr.status === 0 && parseFloat(pr.stdout) > 0) return parseFloat(pr.stdout);
  const m = /Duration: (\d+):(\d+):([\d.]+)/.exec(spawnSync('ffmpeg', ['-hide_banner', '-i', f], { encoding: 'utf8' }).stderr || '');
  if (!m) throw new Error('Could not read the duration of ' + f);
  return +m[1] * 3600 + +m[2] * 60 + +m[3];
};

export function splitSentences(text) {
  return String(text).match(/[^.?!]+[.?!]+["')]*|[^.?!]+$/g).map((s) => s.trim()).filter(Boolean);
}

// Synthesises every sentence not already in the cache with one Python process (one model load).
export function synthesise(sentences, { root, cacheDir, voice = 'am_michael', speed = 1.05, python = 'python3', log = () => {} }) {
  mkdirSync(cacheDir, { recursive: true });
  const model = path.join(root, 'models', 'kokoro-v1.0.int8.onnx'), voices = path.join(root, 'models', 'voices-v1.0.bin');
  if (!existsSync(model) || !existsSync(voices)) throw new Error('Kokoro model files missing in models/');
  const items = sentences.map((text) => ({ text, out: path.join(cacheDir, hash({ text, voice, speed, model: 'kokoro-v1.0.int8' }) + '.wav') }));
  const todo = items.filter((it) => !existsSync(it.out) || !existsSync(it.out + '.json'));
  if (todo.length) {
    const job = path.join(cacheDir, `job-${process.pid}.json`);
    writeFileSync(job, JSON.stringify({ voice, speed, lang: 'en-us', model, voices, items: todo }));
    const r = spawnSync(python, [path.join(root, 'tts_kokoro_v3.py'), job], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error('Kokoro TTS failed: ' + (r.stderr || '').split('\n').filter((l) => !/cpuid|warning/i.test(l)).slice(-4).join(' '));
    log(`TTS: ${r.stdout.trim()}`);
  } else log(`TTS: all ${items.length} sentences cached (model not loaded)`);
  return items.map((it) => ({ text: it.text, raw: it.out, meta: JSON.parse(readFileSync(it.out + '.json', 'utf8')) }));
}

// Trims silence at both ends and measures internal pauses (for phrase-level caption anchors).
export function prepareSentence(raw, out) {
  if (!existsSync(out)) {
    ff('-i', raw, '-af', 'silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse', '-ar', '48000', '-ac', '1', out);
  }
  const d = duration(out);
  const r = spawnSync('ffmpeg', ['-hide_banner', '-i', out, '-af', 'silencedetect=n=-38dB:d=0.09', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  const ss = [...r.matchAll(/silence_start: ([\d.]+)/g)].map((m) => +m[1]), se = [...r.matchAll(/silence_end: ([\d.]+)/g)].map((m) => +m[1]);
  return { file: out, dur: d, pauses: ss.map((s, i) => [s, se[i] ?? d]).filter(([s, e]) => s > 0.05 && e < d - 0.05) };
}

// Places sentences on the timeline. scenes: [[sentence,...],...] with .dur. Returns times and scene bounds.
export function layoutTimeline(sceneSentences, pause = PAUSE) {
  let t = pause.lead; const out = []; const bounds = [];
  sceneSentences.forEach((ss, si) => {
    const first = t;
    ss.forEach((s, j) => {
      out.push({ ...s, scene: si, start: t, end: t + s.dur });
      // Expressive pacing: a sentence ending in "..." holds a beat before the reveal; a question gets a short beat.
      const tx = String(s.text || '').trim();
      const extra = /(\.\.\.|\u2026)$/.test(tx) ? (pause.suspense ?? 0) : /\?$/.test(tx) ? (pause.question ?? 0) : 0;
      t += s.dur + (j < ss.length - 1 ? pause.sentence + extra : extra);
    });
    bounds.push({ speechStart: first, speechEnd: t });
    t += si < sceneSentences.length - 1 ? pause.scene : pause.tail;
  });
  const total = t;
  const scenes = bounds.map((b, i) => ({
    start: i === 0 ? 0 : (bounds[i - 1].speechEnd + b.speechStart) / 2,
    end: i === bounds.length - 1 ? total : (b.speechEnd + bounds[i + 1].speechStart) / 2,
    ...b,
  }));
  return { sentences: out, scenes, total };
}

// Warm, close-mic voice: rumble cut, chest warmth, presence lift, de-essing, gentle compression and a very small room.
export const VOICE_WARM = 'highpass=f=75,equalizer=f=170:t=q:w=1:g=2.5,equalizer=f=3200:t=q:w=1.2:g=3,equalizer=f=9000:t=q:w=1:g=1.5,deesser=i=0.4,acompressor=threshold=0.08:ratio=3:attack=6:release=90:makeup=1.6,aecho=0.85:0.5:24|41:0.10|0.06';

// pitch: optional semitone offset per scene (e.g. slightly lower and graver for the reveal); tempo is kept.
export function buildVoiceTrack(timeline, out, { pitch = null } = {}) {
  const inputs = [], parts = [];
  timeline.sentences.forEach((s, i) => {
    inputs.push('-i', s.file);
    const st = pitch?.[s.scene] ?? 0;
    const f = Math.pow(2, st / 12);
    const shift = st ? `aresample=48000,asetrate=${(48000 * f).toFixed(1)},aresample=48000,atempo=${(1 / f).toFixed(5)},` : '';
    parts.push(`[${i}]${shift}adelay=${Math.round(s.start * 1000)}:all=1[d${i}]`);
  });
  const mix = timeline.sentences.map((_, i) => `[d${i}]`).join('') + `amix=inputs=${timeline.sentences.length}:duration=longest:dropout_transition=0:normalize=0,apad=whole_dur=${timeline.total.toFixed(3)}[v]`;
  ff(...inputs, '-filter_complex', parts.join(';') + ';' + mix, '-map', '[v]', '-t', timeline.total.toFixed(3), '-ar', '48000', '-ac', '1', '-c:a', 'pcm_f32le', out);
}

// Original music bed: slow chord pad from pure sine partials (no third-party material).
export function generateMusic(out, dur, { seed = 'mm-pad-1' } = {}) {
  if (existsSync(out)) return;
  const chords = [[220.0, 261.63, 329.63], [174.61, 220.0, 261.63], [261.63, 329.63, 392.0], [196.0, 246.94, 293.66]]; // Am F C G
  const seg = 4;
  const term = (fs, i) => `between(mod(t,${seg * 4}),${i * seg},${(i + 1) * seg})*(${fs.map((f, j) => `${(0.5 / (j + 1)).toFixed(2)}*sin(2*PI*${f}*t)+${(0.12 / (j + 1)).toFixed(2)}*sin(4*PI*${f}*t)`).join('+')}+0.35*sin(PI*${fs[0]}*t))`;
  const env = `(0.55+0.45*sin(PI*mod(t,${seg})/${seg}))`;
  const expr = `0.16*${env}*(${chords.map(term).join('+')})`.replace(/,/g, '\\,'); // commas escaped for the filter parser
  ff('-f', 'lavfi', '-i', `aevalsrc=${expr}:s=48000:d=${dur.toFixed(2)}`, '-af', 'lowpass=f=1600,afade=t=in:d=1.5,afade=t=out:st=' + Math.max(0, dur - 2).toFixed(2) + ':d=2', '-ac', '1', out);
}

// v5 emotional bed: a low, throbbing minor drone that builds tension until `turn` (the twist), a beat of
// near-silence, then a bright major-key pad for the fix. Original procedural synthesis, no samples.
export function generateMusicArc(out, dur, turn) {
  if (existsSync(out)) return;
  const T = Math.max(1, Math.min(turn, dur - 1));
  const tension = `(0.45*sin(2*PI*110*t)+0.28*sin(2*PI*164.81*t)+0.2*sin(2*PI*130.81*t)+0.05*sin(2*PI*220*t))*(0.55+0.45*sin(2*PI*1.15*t)^2)*(0.65+0.35*min(1,t/${T.toFixed(2)}))`;
  const chords = [[261.63, 329.63, 392.0], [196.0, 246.94, 293.66], [220.0, 261.63, 329.63], [174.61, 220.0, 261.63]]; // C G Am F
  const seg = 2;
  const lt = `(t-${T.toFixed(2)})`;
  const term = (fs, i) => `between(mod(${lt},${seg * 4}),${i * seg},${(i + 1) * seg})*(${fs.map((f, j) => `${(0.5 / (j + 1)).toFixed(2)}*sin(2*PI*${f}*t)+${(0.1 / (j + 1)).toFixed(2)}*sin(4*PI*${f}*t)`).join('+')})`;
  const release = `(${chords.map(term).join('+')})*(0.7+0.3*sin(PI*mod(${lt},${seg})/${seg}))`;
  const wT = `(1-min(1,max(0,(t-${(T - 0.35).toFixed(2)})/0.3)))`;
  const wR = `min(1,max(0,${lt}/0.5))`;
  const expr = `0.17*(${wT}*${tension}+${wR}*${release})`.replace(/,/g, '\\,');
  ff('-f', 'lavfi', '-i', `aevalsrc=${expr}:s=48000:d=${dur.toFixed(2)}`, '-af', 'lowpass=f=2200,afade=t=in:d=0.4,afade=t=out:st=' + Math.max(0, dur - 1.5).toFixed(2) + ':d=1.5', '-ac', '1', out);
}

// Original sound effects made from filtered noise and tones.
export function generateSfx(dir) {
  mkdirSync(dir, { recursive: true });
  const fx = {
    whoosh: ['-f', 'lavfi', '-i', 'anoisesrc=color=pink:d=0.5:a=0.5', '-af', 'bandpass=f=900:width_type=o:w=2,afade=t=in:d=0.22,afade=t=out:st=0.22:d=0.28,volume=0.8'],
    pop: ['-f', 'lavfi', '-i', 'sine=f=720:d=0.12', '-af', 'afade=t=out:st=0.01:d=0.11:curve=exp,volume=0.5'],
    tick: ['-f', 'lavfi', '-i', 'sine=f=1500:d=0.05', '-af', 'afade=t=out:d=0.05:curve=exp,volume=0.35'],
    // Emotional cues (v5): "uh-oh" sting at the mistake, low thud at the reveal, riser into a twist, bright chime at the fix.
    sting: ['-f', 'lavfi', '-i', 'aevalsrc=0.55*sin(2*PI*if(lt(t\\,0.17)\\,622\\,415)*t)*exp(-4*mod(t\\,0.17)):d=0.55', '-af', 'lowpass=f=2500,afade=t=out:st=0.35:d=0.2'],
    thud: ['-f', 'lavfi', '-i', 'aevalsrc=0.95*sin(2*PI*(50+70*exp(-18*t))*t)*exp(-6*t):d=0.6', '-af', 'afade=t=out:st=0.45:d=0.15'],
    riser: ['-f', 'lavfi', '-i', 'anoisesrc=color=pink:d=1.1:a=0.5', '-af', 'highpass=f=400,lowpass=f=5000,afade=t=in:d=1.0:curve=exp,afade=t=out:st=1.0:d=0.1,volume=0.7'],
    heartbeat: ['-f', 'lavfi', '-i', 'aevalsrc=0.9*(sin(2*PI*52*t)*exp(-14*t)+gte(t\\,0.22)*0.75*sin(2*PI*48*(t-0.22))*exp(-14*(t-0.22))):d=0.7', '-af', 'lowpass=f=180'],
    chime: ['-f', 'lavfi', '-i', 'aevalsrc=0.4*(sin(2*PI*784*t)*exp(-4*t)+gte(t\\,0.09)*sin(2*PI*988*t)*exp(-4*(t-0.09))+gte(t\\,0.18)*sin(2*PI*1175*t)*exp(-4*(t-0.18))):d=1.0', '-af', 'afade=t=out:st=0.8:d=0.2'],
  };
  const files = {};
  for (const [name, args] of Object.entries(fx)) {
    const f = path.join(dir, name + '.wav');
    if (!existsSync(f)) ff(...args, '-ar', '48000', '-ac', '1', f);
    files[name] = f;
  }
  return files;
}

export function buildSfxTrack(cues, sfxFiles, total, out) {
  if (!cues.length) { ff('-f', 'lavfi', '-i', `anullsrc=r=48000:cl=mono`, '-t', total.toFixed(3), out); return; }
  const inputs = [], parts = [];
  cues.forEach((c, i) => {
    inputs.push('-i', sfxFiles[c.type]);
    parts.push(`[${i}]adelay=${Math.max(0, Math.round(c.at * 1000))}:all=1,volume=${c.gain ?? 1}[s${i}]`);
  });
  const mix = cues.map((_, i) => `[s${i}]`).join('') + `amix=inputs=${cues.length}:duration=longest:dropout_transition=0:normalize=0,apad=whole_dur=${total.toFixed(3)}[x]`;
  ff(...inputs, '-filter_complex', parts.join(';') + ';' + mix, '-map', '[x]', '-t', total.toFixed(3), '-ar', '48000', '-ac', '1', '-c:a', 'pcm_f32le', out);
}

// Voice + ducked music + effects, then two-pass loudness normalisation to -14 LUFS / -1.5 dBTP.
export function mixAudio({ voice, music, sfx, total, out, musicGain = 0.22, sfxGain = 0.5, voiceFx = null }) {
  const pre = out.replace(/\.wav$/, '.premix.wav');
  const stem = out.replace(/\.wav$/, '.music-ducked.wav');
  const graph = `[0]aformat=sample_fmts=fltp:channel_layouts=mono,${voiceFx ? voiceFx + ',' : ''}asplit=2[v][vsc];[1]aformat=sample_fmts=fltp:channel_layouts=mono,volume=${musicGain}[m];[2]aformat=sample_fmts=fltp:channel_layouts=mono[fx0];[m][vsc]sidechaincompress=threshold=0.02:ratio=10:attack=15:release=350:makeup=1,asplit=2[md][mstem];`
    + `[fx0]volume=${sfxGain}[fx];[v][md][fx]amix=inputs=3:duration=first:dropout_transition=0:normalize=0,aformat=channel_layouts=stereo[a]`;
  // 32-bit float intermediates: nothing clips before the final limiter.
  ff('-i', voice, '-i', music, '-i', sfx, '-filter_complex', graph, '-map', '[a]', '-t', total.toFixed(3), '-ar', '48000', '-c:a', 'pcm_f32le', pre,
    '-map', '[mstem]', '-t', total.toFixed(3), '-ar', '48000', '-c:a', 'pcm_f32le', stem);
  return normalise(pre, out, { target: -14, tp: -1.5 });
}

// Exact loudness: measure, apply the gain, true-peak limit, re-measure; one corrective pass if needed.
export function normalise(input, out, { target = -14, tp = -1.5 } = {}) {
  const passes = [];
  let src = input;
  for (let i = 0; i < 3; i++) {
    const m = loudness(src, String(target), String(tp), '20');
    const I = parseFloat(m.input_i);
    passes.push({ inputLufs: I, inputTruePeak: parseFloat(m.input_tp) });
    if (i > 0 && Math.abs(I - target) <= 0.3) break;
    const gain = (target - I).toFixed(2);
    const next = out.replace(/\.wav$/, `.pass${i + 1}.wav`);
    ff('-i', src, '-af', `volume=${gain}dB,alimiter=limit=${Math.pow(10, (tp - 0.3) / 20).toFixed(4)}:attack=1:release=60:level=false,aresample=48000`, '-c:a', 'pcm_f32le', '-ac', '2', next);
    src = next;
  }
  ff('-i', src, '-c:a', 'pcm_s24le', '-ac', '2', out);
  return { passes };
}

export function loudness(file, I = '-14', TP = '-1.5', LRA = '11') {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-i', file, '-af', `loudnorm=I=${I}:TP=${TP}:LRA=${LRA}:print_format=json`, '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  return JSON.parse(r.slice(r.lastIndexOf('{'), r.lastIndexOf('}') + 1));
}

// Clipping and level analysis of a finished file.
export function audioStats(file) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-i', file, '-af', 'astats=measure_overall=Peak_level+Number_of_samples+Flat_factor:measure_perchannel=none,volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  const num = (re) => { const m = r.match(re); return m ? parseFloat(m[1]) : null; };
  const l = loudness(file);
  return {
    peakDb: num(/Peak level dB:\s*(-?[\d.]+|-inf)/),
    maxVolumeDb: num(/max_volume:\s*(-?[\d.]+) dB/),
    meanVolumeDb: num(/mean_volume:\s*(-?[\d.]+) dB/),
    flatFactor: num(/Flat factor:\s*([\d.]+)/),
    integratedLufs: parseFloat(l.input_i), truePeakDb: parseFloat(l.input_tp), lra: parseFloat(l.input_lra),
  };
}

const meanDb = (file, start, dur) => {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-ss', String(start), '-t', String(dur), '-i', file, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  const m = r.match(/mean_volume:\s*(-?[\d.]+) dB/); return m ? parseFloat(m[1]) : null;
};
// Ducking: music level during the longest sentence vs. the undisturbed music bed at the same moment.
export function duckingCheck(rawMusic, duckedStem, musicGain, sentence) {
  const d = Math.max(0.5, Math.min(2, sentence.end - sentence.start - 0.4)), s = sentence.start + 0.2;
  const ducked = meanDb(duckedStem, s, d), bed = meanDb(rawMusic, s, d);
  if (ducked == null || bed == null) return null;
  const bedAtGain = bed + 20 * Math.log10(musicGain);
  return { window: [s, s + d], undisturbedDb: +bedAtGain.toFixed(1), duckedDb: ducked, reductionDb: +(bedAtGain - ducked).toFixed(1) };
}
