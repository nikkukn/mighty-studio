// Caption engine: word timing, two-line chunks, keyword highlighting, Shorts safe zones.
// Sentence start/end times are exact (each sentence is synthesised and measured separately).
// Inside a sentence, word times come from the TTS engine when it reports them; otherwise they are
// estimated from phoneme counts, anchored to measured pauses at commas.
import { assColor } from './svg.mjs';

// YouTube Shorts: keep text out of the top bar, the right-hand action buttons and the bottom title area.
export const SAFE = { x0: 60, x1: 940, y0: 200, y1: 1480 };
export const CAPTION = { y: 1310, size: 74, maxLineChars: 18, maxLines: 2, maxWords: 6, maxWidth: 820 };

const norm = (w) => w.toLowerCase().replace(/[^a-z0-9]/g, '');

// sentence: { text, start, end, words:[...], phonemes:[...], timings:[[s,e]]|null, pauses:[[s,e]] (relative) }
export function wordTimes(sentence) {
  const words = sentence.words;
  const dur = sentence.end - sentence.start;
  if (sentence.timings && sentence.timings.length === words.length) {
    return words.map((w, i) => ({ w, start: sentence.start + sentence.timings[i][0], end: sentence.start + sentence.timings[i][1], measured: true }));
  }
  const weight = words.map((w, i) => Math.max(1, (sentence.phonemes?.[i] ?? w.replace(/[^a-z0-9]/gi, '').length)) + 0.6);
  // phrases split after , ; : and matched to measured spoken segments when the counts agree
  const phrases = []; let cur = [];
  words.forEach((w, i) => { cur.push(i); if (/[,;:]$/.test(w) && i < words.length - 1) { phrases.push(cur); cur = []; } });
  if (cur.length) phrases.push(cur);
  const segs = speechSegments(sentence.pauses || [], dur);
  const spans = segs.length === phrases.length ? segs : [[0, dur]];
  const groups = segs.length === phrases.length ? phrases : [words.map((_, i) => i)];
  const out = new Array(words.length);
  groups.forEach((g, gi) => {
    const [s, e] = spans[gi]; const W = g.reduce((q, i) => q + weight[i], 0); let acc = s;
    for (const i of g) { const d = (e - s) * weight[i] / W; out[i] = { w: words[i], start: sentence.start + acc, end: sentence.start + acc + d, measured: false }; acc += d; }
  });
  return out;
}

export function speechSegments(pauses, dur) {
  const segs = []; let s = 0;
  for (const [ps, pe] of pauses) { if (ps > s + 0.05) segs.push([s, ps]); s = pe; }
  if (dur > s + 0.05) segs.push([s, dur]);
  return segs;
}

// Splits timed words into chunks of at most 2 lines; measure(text) returns pixel width.
export function chunkWords(words, measure, cfg = CAPTION) {
  const chunks = []; let cur = [];
  const fits = (ws) => {
    const lines = layoutLines(ws.map((x) => x.w), measure, cfg);
    return lines && lines.length <= cfg.maxLines && ws.length <= cfg.maxWords;
  };
  for (const w of words) {
    if (cur.length && !fits([...cur, w])) { chunks.push(cur); cur = []; }
    cur.push(w);
    if (/[.?!]$/.test(w.w) || (/[,;:]$/.test(w.w) && cur.length >= 3)) { chunks.push(cur); cur = []; }
  }
  if (cur.length) chunks.push(cur);
  return chunks.map((ws) => ({ words: ws, lines: layoutLines(ws.map((x) => x.w), measure, cfg) || [ws.map((x) => x.w).join(' ')] }));
}

// Balanced line breaking: one line if it fits, else the most even two-line split.
export function layoutLines(words, measure, cfg = CAPTION) {
  const ok = (s) => s.length <= cfg.maxLineChars && measure(s) <= cfg.maxWidth;
  const one = words.join(' ');
  if (ok(one) && words.length <= 3) return [one];
  let best = null;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' '), b = words.slice(i).join(' ');
    if (!ok(a) || !ok(b)) continue;
    const score = Math.abs(measure(a) - measure(b));
    if (!best || score < best.score) best = { lines: [a, b], score };
  }
  if (best) return best.lines;
  return ok(one) ? [one] : null;
}

// ASS caption events: chunk shown while spoken; active word pops; keywords stay yellow.
export function captionEvents(chunks, { keywords = new Set(), sceneEnds = [], layer = 100 } = {}) {
  const YEL = assColor('#ffce00'), WHITE = assColor('#ffffff');
  const events = [];
  chunks.forEach((ch, ci) => {
    const next = chunks[ci + 1];
    const words = ch.words;
    const hardEnd = next ? next.words[0].start : words.at(-1).end + 0.6;
    const end = Math.min(hardEnd, words.at(-1).end + 0.45, ch.sceneEnd ?? Infinity);
    words.forEach((w, i) => {
      const a = i === 0 ? Math.max(0, w.start - 0.04) : w.start;
      const b = i === words.length - 1 ? Math.max(end, w.end) : words[i + 1].start;
      let idx = 0;
      const lines = ch.lines.map((line) => line.split(' ').map((tok) => {
        const j = idx++;
        const kw = keywords.has(norm(tok));
        if (j === i) return `{\\1c${YEL}\\fscx112\\fscy112\\u1}${tok}{\\u0\\fscx100\\fscy100\\1c${WHITE}}`;
        return kw ? `{\\1c${YEL}}${tok}{\\1c${WHITE}}` : tok;
      }).join(' '));
      events.push({ layer, a, b, style: 'Cap', text: `{\\pos(540,${CAPTION.y})${i === 0 ? '\\fad(70,0)' : ''}}${lines.join('\\N')}` });
    });
  });
  return events;
}

export const normWord = norm;
