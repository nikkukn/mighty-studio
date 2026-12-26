import { fileURLToPath } from 'node:url';
// Studio speech: Kokoro (offline, Apache-2.0) in English or Hindi, with speech-friendly text and Hindi sentence splitting.
// lib/v3/audio.mjs is unchanged; this wrapper adds the language and a cleaner reading of money, percents and symbols.
import { existsSync, readFileSync, writeFileSync, mkdirSync, unlinkSync } from 'node:fs';
import path from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';

export const LANGS = {
  en: { name: 'English', kokoro: 'en-us', speed: 1.0, voices: [
    ['af_heart', 'Heart · female, warm (most natural)'], ['af_bella', 'Bella · female, bright'], ['af_nicole', 'Nicole · female, soft'], ['af_sarah', 'Sarah · female'], ['am_fenrir', 'Fenrir · male, deep'], ['am_michael', 'Michael · male (Mighty Mistakes)'], ['am_puck', 'Puck · male, lively'], ['am_adam', 'Adam · male'], ['bf_emma', 'Emma · British female'], ['bm_george', 'George · British male'], ['bm_lewis', 'Lewis · British male']] },
  hi: { name: 'हिन्दी Hindi', kokoro: 'hi', speed: 1.0, voices: [['parler:Divya', 'Divya · महिला / female · AI4Bharat (most natural, slower to make)'], ['parler:Rani', 'Rani · महिला / female · AI4Bharat'], ['parler:Rohit', 'Rohit · पुरुष / male · AI4Bharat'], ['parler:Aman', 'Aman · पुरुष / male · AI4Bharat'], ['piper:hi_IN-rohan-medium', 'Rohan · पुरुष / male · native Hindi speaker (fast)'], ['hf_alpha', 'Alpha · महिला / female (less natural accent)'], ['hf_beta', 'Beta · महिला / female (less natural accent)'], ['hm_omega', 'Omega · पुरुष / male (less natural accent)'], ['hm_psi', 'Psi · पुरुष / male (less natural accent)']] },
};
export const defaultVoice = (lang) => LANGS[lang]?.voices[0][0] || 'af_heart';
export const langOfVoice = (v) => (/^h[fm]_|^piper:hi_|^parler:/.test(v) ? 'hi' : 'en');
export const parlerPython = (root) => path.join(root, 'studio', '.venv-parler', 'bin', 'python');
export const parlerReady = (root) => existsSync(parlerPython(root)) && existsSync(path.join(root, 'studio', '.venv-parler', 'READY'));
// Piper voices (native-speaker datasets). Downloaded on request into models/piper/. Licences: see each MODEL_CARD.
export const PIPER = {
  'hi_IN-rohan-medium': { lang: 'hi', size: '63 MB', licence: 'IIT Madras Indic TTS licence (royalty-free; keep the copyright notice when sharing the voice files; do not sell the voice itself)',
    files: ['https://huggingface.co/rhasspy/piper-voices/resolve/main/hi/hi_IN/rohan/medium/hi_IN-rohan-medium.onnx', 'https://huggingface.co/rhasspy/piper-voices/resolve/main/hi/hi_IN/rohan/medium/hi_IN-rohan-medium.onnx.json', 'https://huggingface.co/rhasspy/piper-voices/resolve/main/hi/hi_IN/rohan/medium/MODEL_CARD'],
    tarball: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-hi_IN-rohan-medium.tar.bz2' },
};
// Downloaded voices go to the writable data folder (MM_HOME) in the desktop app, else next to the models.
export const piperPath = (root, name) => path.join(process.env.MM_HOME || root, 'models', 'piper', name + '.onnx');
export const piperInstalled = (root, name) => existsSync(piperPath(root, name)) && existsSync(piperPath(root, name) + '.json');

const END = /[.?!।॥]/;
export function splitSentences(text) {
  const parts = (String(text).match(/[^.?!।॥]+[.?!।॥]+["')”’]*|[^.?!।॥]+$/g) || []).map((s) => s.trim()).filter((s) => s && /[\p{L}\p{N}]/u.test(s));
  // A one- or two-word sentence ("नमस्कार।") is read together with the next one: some voices (AI4Bharat) return no audio for it alone.
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    if (parts[i].split(/\s+/).length <= 2 && i < parts.length - 1) { parts[i + 1] = parts[i] + ' ' + parts[i + 1]; continue; }
    out.push(parts[i]);
  }
  return out;
}
const DEV = '०१२३४५६७८९';
export const asciiDigits = (s) => String(s).replace(/[०-९]/g, (d) => String(DEV.indexOf(d)));

// Text the voice reads (captions show it too): symbols and money spelled out so the voice flows.
export function speakable(text, lang = 'en') {
  let t = asciiDigits(text).replace(/\s+/g, ' ').trim();
  if (lang === 'hi') {
    t = t.replace(/(?:₹|Rs\.?|INR)\s?(\d(?:[\d,]*\d)?(?:\.\d+)?)(\s*(?:लाख|करोड़|हज़ार|हजार))?/g, (_, n, u) => `${n}${u || ''} रुपये`)
      .replace(/([\d.]+)\s?%/g, '$1 प्रतिशत').replace(/&/g, ' और ').replace(/\s*[\/]\s*/g, ' या ')
      .replace(/(\p{L})-(\p{L})/gu, '$1 $2');
  } else {
    t = t.replace(/(?:₹|Rs\.?|INR)\s?(\d(?:[\d,]*\d)?(?:\.\d+)?)(\s*(?:lakh|crore|thousand|million|billion))?/gi, (_, n, u) => `${n}${u || ''} rupees`)
      .replace(/\$\s?(\d(?:[\d,]*\d)?(?:\.\d+)?)/g, '$1 dollars').replace(/([\d.]+)\s?%/g, '$1 percent').replace(/&/g, ' and ').replace(/\s+\/\s+/g, ' or ')
      .replace(/\b([A-Z]{2,})-([A-Z]{2,})\b/g, '$1 $2').replace(/\be\.g\./gi, 'for example').replace(/\bi\.e\./gi, 'that is').replace(/\bvs\.?\b/gi, 'versus');
  }
  // Symbols are never read aloud: brackets, quotes, bullets, dashes, emojis and markers are removed or turned into pauses.
  t = t.replace(/[‘’ʼ]/g, "'").replace(/⚠.*$/, '').replace(/\|\s*pictures?:.*$/i, '').replace(/https?:\/\/\S+|www\.\S+/g, '')
    .replace(/\s*[—–]\s*/g, ', ').replace(/(\p{L})\s*-\s+|\s+-\s*(\p{L})/gu, '$1, $2').replace(/[|•·●▪►→←↑↓✓✔✗✘★☆#*_~^`<>{}\[\]()«»“”"„‟]/g, ' ')
    .replace(/\p{Extended_Pictographic}/gu, '').replace(/\.{2,}|…/g, ',').replace(/(?<!\d)\s*:\s*|\s*:\s*(?!\d)/g, ', ').replace(/(^|\s)'|'(\s|$)/g, '$1$2').replace(/;/g, ',').replace(/,\s*,+/g, ',');
  if (lang === 'hi') t = t.replace(/'/g, ' ');
  return t.replace(/\s+([,.?!।])/g, '$1').replace(/^[,\s]+|[,\s]+$/g, '').replace(/\s+/g, ' ').trim() + (/[.?!।]$/.test(t.trim()) ? '' : '');
}

// Plans a voice job: which sentences still need audio, and the command that makes them (Kokoro, Piper or AI4Bharat).
function plan(sentences, { root, cacheDir, voice, speed, lang = 'en', python = process.env.MM_PYTHON || 'python3' }) {
  mkdirSync(cacheDir, { recursive: true });
  const v = String(voice);
  let engine = 'kokoro', cmd = python, script = path.join(root, 'tts_kokoro_v3.py'), job = {}, keyExtra = {};
  if (v.startsWith('piper:')) {
    const name = v.slice(6), model = piperPath(root, name);
    if (!piperInstalled(root, name)) { const e = new Error(`The voice ${name} is not downloaded yet. Open Project settings and press "Download voice".`); e.noRetry = true; throw e; }
    engine = 'piper'; cmd = python; script = path.join(root, 'studio', 'tts_piper.py'); job = { model, length_scale: +(1 / (speed || 1)).toFixed(3) }; keyExtra = { engine };
  } else if (v.startsWith('parler:')) {
    if (!parlerReady(root)) { const e = new Error('The AI4Bharat voices are not set up yet. Open Project settings and press "Set up AI4Bharat voices".'); e.noRetry = true; throw e; }
    engine = 'parler'; cmd = parlerPython(root); script = path.join(root, 'studio', 'tts_parler.py'); job = { speaker: v.slice(7), speed: speed || 1 }; keyExtra = { engine, desc: 2 };
  } else {
    const model = path.join(root, 'models', 'kokoro-v1.0.int8.onnx'), voices = path.join(root, 'models', 'voices-v1.0.bin');
    if (!existsSync(model) || !existsSync(voices)) throw new Error('Kokoro model files missing in models/');
    const kl = LANGS[lang]?.kokoro || 'en-us';
    job = { voice, speed, lang: kl, model, voices }; keyExtra = lang === 'en' ? { model: 'kokoro-v1.0.int8' } : { lang: kl, model: 'kokoro-v1.0.int8' };
  }
  const key = (text) => createHash('sha256').update(JSON.stringify({ text, voice, speed, ...keyExtra })).digest('hex').slice(0, 16);
  const items = sentences.map((text) => ({ text, out: path.join(cacheDir, key(text) + '.wav') }));
  const todo = items.filter((it) => !existsSync(it.out) || !existsSync(it.out + '.json'));
  if (engine === 'parler' && todo.some((it) => existsSync(it.out + '.raw.wav') && existsSync(it.out + '.json'))) { finishTempo({ engine, items: todo, jobData: { speed: speed || 1 } }); return plan(sentences, { root, cacheDir, voice, speed, lang, python }); }
  const jobFile = path.join(cacheDir, `job-${process.pid}-${Date.now()}.json`);
  return { engine, cmd, script, items, todo, jobFile, jobData: { ...job, items: todo } };
}
// AI4Bharat writes speed-changed sentences as <file>.raw.wav; the speed change is applied here (outside the model's process).
function finishTempo(P) {
  const speed = +P.jobData?.speed || 1;
  if (P.engine !== 'parler' || Math.abs(speed - 1) < 0.01) return;
  const chain = []; let s = speed; while (s > 2) { chain.push('atempo=2.0'); s /= 2; } while (s < 0.5) { chain.push('atempo=0.5'); s /= 0.5; } chain.push(`atempo=${s.toFixed(4)}`);
  for (const it of P.items) {
    const raw = it.out + '.raw.wav';
    if (existsSync(it.out) || !existsSync(raw)) continue;
    const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', raw, '-filter:a', chain.join(','), it.out], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error('Could not change the speaking speed: ' + String(r.stderr || '').trim().slice(-200));
    try { unlinkSync(raw); } catch { /* a leftover temp file is harmless */ }
  }
}
const result = (items) => items.map((it) => ({ text: it.text, raw: it.out, meta: JSON.parse(readFileSync(it.out + '.json', 'utf8')) }));
function failure(engine, stderr) {
  const err = String(stderr || '').split('\n').filter((l) => l.trim() && !/warning|cpuid|parler: \d/i.test(l)).slice(-3).join(' ');
  if (/No module named/.test(err)) return new Error(engine === 'piper' ? 'The Piper voice engine is not installed. In Terminal run:  python3 -m pip install --user piper-tts' : engine === 'parler' ? 'The AI4Bharat voice engine is incomplete. Run "Set up AI4Bharat voices" again.' : 'Kokoro is not installed: pip3 install --user kokoro-onnx soundfile');
  if (/401|403|gated|Access to model|restricted/i.test(err)) return new Error('Hugging Face refused the AI4Bharat model: accept its terms at huggingface.co/ai4bharat/indic-parler-tts and set up again with a valid token.');
  return new Error(`${engine} voice failed: ${err}`);
}
export function synthesise(sentences, opts) {
  const P = plan(sentences, opts); const log = opts.log || (() => {});
  if (P.todo.length) {
    writeFileSync(P.jobFile, JSON.stringify(P.jobData));
    const r = spawnSync(P.cmd, [P.script, P.jobFile], { encoding: 'utf8', maxBuffer: 64e6 });
    if (r.status !== 0) throw failure(P.engine, r.stderr);
    finishTempo(P);
    log(`TTS: ${r.stdout.trim().split('\n').at(-1)}`);
  } else log(`TTS: all ${P.items.length} sentences cached`);
  return result(P.items);
}
// Same, without blocking (used by the server for voice samples).
export function synthesiseAsync(sentences, opts) {
  const P = plan(sentences, opts);
  if (!P.todo.length) return Promise.resolve(result(P.items));
  writeFileSync(P.jobFile, JSON.stringify(P.jobData));
  return new Promise((ok, bad) => {
    const ch = spawn(P.cmd, [P.script, P.jobFile]); let err = '';
    ch.stderr.on('data', (d) => { err += d; }); ch.stdout.on('data', () => {});
    ch.on('close', (code) => { if (code !== 0) return bad(failure(P.engine, err)); try { finishTempo(P); ok(result(P.items)); } catch (e) { bad(e); } });
    ch.on('error', (e) => bad(e));
  });
}

// Devanagari-capable font for libass and the measurer.
export function scriptFont(lang, mac) {
  if (lang !== 'hi') return null;
  if (process.env.MM_DEVANAGARI_FONT && existsSync(process.env.MM_DEVANAGARI_FONT)) { const f = process.env.MM_DEVANAGARI_FONT; return { file: f, name: process.env.MM_DEVANAGARI_NAME || 'Noto Sans Devanagari', dir: path.dirname(f) }; }
  const c = mac ? [['/System/Library/Fonts/Kohinoor.ttc', 'Kohinoor Devanagari'], ['/System/Library/Fonts/Supplemental/Devanagari Sangam MN.ttc', 'Devanagari Sangam MN'], ['/System/Library/Fonts/Supplemental/ITFDevanagari.ttc', 'ITF Devanagari']]
    : [['/usr/share/fonts/truetype/noto/NotoSansDevanagari-Bold.ttf', 'Noto Sans Devanagari'], ['/usr/share/fonts/opentype/noto/NotoSansDevanagari-Bold.ttf', 'Noto Sans Devanagari'], ['/usr/share/fonts/truetype/lohit-devanagari/Lohit-Devanagari.ttf', 'Lohit Devanagari'], ['/usr/share/fonts/truetype/fonts-deva-extra/kalimati.ttf', 'Kalimati']];
  c.push([path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'fonts', 'NotoSansDevanagari-Bold.ttf'), 'Noto Sans Devanagari']);
  const f = c.find(([p]) => existsSync(p)); return f ? { file: f[0], name: f[1], dir: path.dirname(f[0]) } : null;
}

// ---------------------------------------------------------------------------------------------
// Hindi numbers in words (Indian system), so every voice says "दस हज़ार" for 10,000 and captions can still show digits.
const HI_0_99 = 'शून्य एक दो तीन चार पाँच छह सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस बीस इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस तीस इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस सैंतीस अड़तीस उनतालीस चालीस इकतालीस बयालीस तैंतालीस चवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास पचास इक्यावन बावन तिरपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ साठ इकसठ बासठ तिरसठ चौंसठ पैंसठ छियासठ सड़सठ अड़सठ उनहत्तर सत्तर इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उन्यासी अस्सी इक्यासी बयासी तिरासी चौरासी पचासी छियासी सत्तासी अट्ठासी नवासी नब्बे इक्यानबे बानबे तिरानबे चौरानबे पचानबे छियानबे सत्तानबे अट्ठानबे निन्यानबे'.split(' ');
export function hindiNumber(n) {
  n = Math.floor(Math.abs(Number(n)));
  if (!Number.isFinite(n)) return '';
  if (n < 100) return HI_0_99[n];
  const parts = [];
  const scales = [[1e9, 'अरब'], [1e7, 'करोड़'], [1e5, 'लाख'], [1e3, 'हज़ार'], [1e2, 'सौ']];
  for (const [v, w] of scales) { if (n >= v) { parts.push(hindiNumber(Math.floor(n / v)), w); n %= v; } }
  if (n) parts.push(HI_0_99[n]);
  return parts.join(' ');
}
const hindiYear = (n) => (n >= 1100 && n <= 1999 && n % 100 !== 0 ? `${HI_0_99[Math.floor(n / 100)]} सौ ${HI_0_99[n % 100]}` : hindiNumber(n));
const digitsAloud = (s) => s.replace(/\D/g, '').split('').map((d) => HI_0_99[+d]).join(' ');
function hindiTime(h, m) {
  h = +h; m = +m; const H = (x) => HI_0_99[((x - 1 + 12) % 12) + 1];
  if (m === 0) return H(h);
  if (m === 30) return h % 12 === 1 ? 'डेढ़' : h % 12 === 2 ? 'ढाई' : `साढ़े ${H(h)}`;
  if (m === 15) return `सवा ${H(h)}`;
  if (m === 45) return h % 12 === 0 ? 'पौने एक' : `पौने ${H(h + 1)}`;
  return `${H(h)} बजकर ${HI_0_99[m]} मिनट`;
}
// Spoken words for one display token (punctuation kept on the last word). next = the following token.
function spokenHindiToken(tok, next) {
  const m = tok.match(/^([^\d]*?)([\d][\d,.:\-–]*\d|\d)([^\d]*)$/);
  if (!m) return [tok];
  const [, pre, core, post] = m;
  let words;
  const t = core.match(/^(\d{1,2})[:.](\d{2})$/);
  if (t && +t[1] < 24 && +t[2] < 60 && (/^बजे/.test(next || '') || core.includes(':'))) {
    words = hindiTime(t[1], t[2]).split(' ');
    if (!/^बजे/.test(next || '')) words.push('बजे');
  } else if (/^\d+[-–]\d+$/.test(core)) { const [a, b] = core.split(/[-–]/); words = [...hindiNumber(a).split(' '), 'से', ...hindiNumber(b).split(' ')]; }
  else if (/^0\d{5,}$|^\d{7,}$/.test(core.replace(/[-\s]/g, '')) && !core.includes(',')) words = digitsAloud(core).split(' ');
  else if (/^\d[\d,]*\.\d+$/.test(core)) { const [a, b] = core.replace(/,/g, '').split('.'); words = [...hindiNumber(a).split(' '), 'दशमलव', ...b.split('').map((d) => HI_0_99[+d])]; }
  else if (/^\d[\d,]*$/.test(core)) { const n = +core.replace(/,/g, ''); words = (!core.includes(',') && n >= 1100 && n <= 2099 ? hindiYear(n) : hindiNumber(n)).split(' '); }
  else return [tok];
  if (pre) words[0] = pre + words[0];
  if (post) words[words.length - 1] += post;
  return words;
}
// For a display sentence (already speakable): the text the voice reads and, per display word, how many spoken words it became.
export function spokenPair(display, lang = 'en') {
  const toks = String(display).split(/\s+/).filter(Boolean);
  if (lang !== 'hi') return { display, spoken: display, counts: toks.map(() => 1) };
  const out = [], counts = [];
  toks.forEach((tk, i) => { const w = spokenHindiToken(tk, toks[i + 1]); out.push(...w); counts.push(w.length); });
  return { display, spoken: out.join(' '), counts };
}
// Joins timed spoken words back into the display words (captions show "10,000" while the voice says "दस हज़ार").
export function mergeTimedWords(timed, counts, displayTokens) {
  if (!counts || counts.reduce((a, b) => a + b, 0) !== timed.length) return timed;
  const out = []; let k = 0;
  counts.forEach((c, i) => { const g = timed.slice(k, k + c); k += c; out.push({ ...g[0], w: displayTokens[i], end: g[g.length - 1].end }); });
  return out;
}
