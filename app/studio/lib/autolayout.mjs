// Built-in, offline "smart layout": turns a script (one line per scene) into a full studio project:
// background per scene, artwork picked from the SVG library by the words spoken, varied layouts,
// headline chips, word-synced entrances, cameras and transitions. No model, no network, no credits.
import { defaults, uid } from './project.mjs';

const STOP = new Set('a an the and or but so of to in on at for with by from is are was were be been it its this that these those you your yours we our they their he she his her i me my not no do does did can will just very more most than then too also into over under about as if when what why how which who all any each every some there here up down out off only own same such own get got make made use using one two'.split(' '));
const SYN = { mobile: 'phone', smartphone: 'phone', cellphone: 'phone', laptop: 'laptop', computer: 'laptop', water: 'water', drink: 'glass', cup: 'mug', tea: 'tea', coffee: 'mug', money: 'rupee', cash: 'rupee', sleep: 'bed', bedtime: 'bed', night: 'moon', sun: 'sun', clean: 'sponge', wash: 'tap', hands: 'hand', food: 'plate', cook: 'pot', cooking: 'pot', kitchen: 'kitchen', fridge: 'fridge', light: 'bulb', idea: 'bulb', time: 'clock', minutes: 'clock', hours: 'clock', study: 'book', exam: 'book', brain: 'brain', think: 'brain', heart: 'heart', germs: 'germ', bacteria: 'germ', walk: 'shoe', run: 'running', exercise: 'gym', workout: 'gym' };
// Common Hindi words -> English drawing names, so Hindi scripts still find pictures offline.
const HI = { 'पानी': 'water', 'गिलास': 'glass', 'बर्फ': 'ice', 'बर्फ़': 'ice', 'फोन': 'phone', 'फ़ोन': 'phone', 'मोबाइल': 'phone', 'किसान': 'farmer', 'किसानों': 'farmer', 'पैसा': 'rupee', 'पैसे': 'rupee', 'रुपये': 'rupee', 'रुपया': 'rupee', 'घर': 'house', 'बच्चा': 'kid', 'बच्चे': 'kid', 'बच्चों': 'kid', 'खाना': 'plate', 'भोजन': 'plate', 'नींद': 'bed', 'बिस्तर': 'bed', 'रात': 'moon', 'सूरज': 'sun', 'धूप': 'sun', 'चाय': 'tea', 'कॉफी': 'mug', 'दूध': 'milk', 'फ्रिज': 'fridge', 'रसोई': 'kitchen', 'बिजली': 'bulb', 'पंखा': 'fan', 'समय': 'clock', 'घड़ी': 'clock', 'मिनट': 'clock', 'किताब': 'book', 'पढ़ाई': 'book', 'परीक्षा': 'exam', 'दिमाग': 'brain', 'दिल': 'heart', 'हाथ': 'hand', 'साबुन': 'soap', 'दांत': 'tooth', 'डॉक्टर': 'doctor', 'दवा': 'pill', 'बैंक': 'bank', 'खाता': 'bank', 'कार्ड': 'card', 'आधार': 'card', 'सरकार': 'government', 'योजना': 'document', 'आवेदन': 'form', 'फॉर्म': 'form', 'दस्तावेज़': 'document', 'कागज': 'paper', 'खेत': 'field', 'फसल': 'crop', 'गाय': 'cow', 'बारिश': 'rain', 'पेड़': 'tree', 'पौधा': 'plant', 'कपड़े': 'shirt', 'जूते': 'shoe', 'बस': 'bus', 'गाड़ी': 'car', 'सड़क': 'road', 'दुकान': 'shop', 'बाजार': 'shop', 'कीमत': 'price', 'लैपटॉप': 'laptop', 'कंप्यूटर': 'laptop', 'इंटरनेट': 'wifi', 'पासवर्ड': 'padlock', 'ताला': 'padlock', 'चाबी': 'key', 'नल': 'tap', 'चूल्हा': 'stove', 'गैस': 'gas', 'तेल': 'oil', 'नमक': 'salt', 'चीनी': 'sugar', 'अंडा': 'egg', 'केला': 'banana', 'सेब': 'apple', 'स्कूल': 'school', 'शिक्षक': 'teacher', 'महिला': 'woman', 'महिलाओं': 'woman', 'लड़की': 'girl', 'बुजुर्ग': 'elder', 'स्वास्थ्य': 'heart', 'अस्पताल': 'hospital', 'कैलेंडर': 'calendar', 'तारीख': 'calendar', 'चेतावनी': 'alert', 'सवाल': 'question', 'जवाब': 'check', 'सही': 'check', 'गलत': 'cross' };
// Faith, philosophy and history words (picked by name from the library: shiva-meditating, nataraja-dance, ...).
Object.assign(HI, { 'शिव': 'shiva', 'शिवजी': 'shiva', 'महादेव': 'shiva', 'भोलेनाथ': 'shiva', 'शंकर': 'shiva', 'नटराज': 'nataraja', 'त्रिशूल': 'trishul', 'डमरू': 'damru', 'शिवलिंग': 'shivling', 'ध्यान': 'meditation', 'साधना': 'meditation', 'साधक': 'meditation', 'योग': 'meditation', 'ब्रह्मांड': 'galaxy', 'ब्रह्माण्ड': 'galaxy', 'ग्रंथ': 'scripture', 'ग्रंथों': 'scripture', 'शिवसूत्र': 'scripture', 'सूत्र': 'scripture', 'शास्त्र': 'scripture', 'पशुपति': 'pashupati', 'मुहर': 'seal', 'मंदिर': 'temple', 'संग्रहालय': 'museum', 'तर्क': 'balance', 'तर्कों': 'balance', 'प्रमाण': 'balance', 'नटराज': 'nataraja', 'चेतना': 'brain', 'मन': 'brain' });
export const stem = (w) => { w = String(w).toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, ''); if (HI[w]) return HI[w]; if (/[\u0900-\u097f]/.test(w)) return w; if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y'; if (w.length > 5 && w.endsWith('ing')) return w.slice(0, -3); if (w.length > 3 && w.endsWith('es') && /(sh|ch|x|ss)es$/.test(w)) return w.slice(0, -2); if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1); return w; };
const BG = /(^|-)(bg|background|room|bedroom|kitchen|counter|office|street|sky|wall|scene|backdrop|landscape|park|bathroom|classroom|shop)(-|$)/;
const PALETTES = [
  ['#1e1e23', '#0a0a0c'], ['#1d2b4a', '#0b1020'], ['#2a1f4a', '#120c24'], ['#14332c', '#07160f'], ['#3a1f1f', '#160a0a'], ['#1f2f3a', '#0a141a'],
];
const CAMS = [{ type: 'push', from: 1, to: 1.06 }, null, { type: 'pan', dx: -30 }, { type: 'push', from: 1, to: 1.05 }, { type: 'drift' }, null, { type: 'pull', from: 1.07, to: 1 }];
const TRANS = ['fade', 'slide', 'wipe', 'zoom', 'fade', 'slide'];
const ENTERS = ['pop', 'drop', 'slide-up', 'pop', 'fade', 'slide-left'];
const CHIPS = ['#d8402f', '#2f6fd6', '#5b3fa0', '#2f9e6b', '#e07a1f'];

// names: SVG file names without .svg. Returns an index of {name, tokens, bg}.
export function indexAssets(names) {
  return names.filter((n) => !/^st-(panel|divider)$/.test(n)).map((n) => {
    let t = n.split('-'); if (t.length > 1 && t[0].length <= 3) t = t.slice(1);
    return { name: n, tokens: t.map(stem).filter((x) => x && !/^\d+$/.test(x)), bg: BG.test(n) };
  });
}

function pickAssets(text, index, usedRecently, max = 3, pictures = []) {
  const words = String(text).split(/\s+/).filter(Boolean).map((w) => ({ raw: w, sync: true })).concat(pictures.map((p) => ({ raw: p, sync: false })));
  const scored = new Map();
  words.forEach(({ raw, sync }, wi) => {
    const s = stem(raw); if (!s || STOP.has(s) || s.length < 3) return;
    const cands = [s, SYN[s] && stem(SYN[s])].filter(Boolean);
    for (const a of index) {
      let sc = 0;
      for (const c of cands) { if (a.tokens[0] === c) sc = Math.max(sc, 3); else if (a.tokens.includes(c)) sc = Math.max(sc, 2); }
      if (!sc) continue;
      sc -= a.tokens.length * 0.15; if (usedRecently.has(a.name)) sc -= 1.2;
      const k = a.name; const prev = scored.get(k);
      if (!sync) sc += 0.5; // the script's own picture words are the best hint
      const word = raw.replace(/[^\p{L}\p{M}\p{N}'-]/gu, '');
      if (prev && (prev.sync || sync)) { // same drawing matched by a spoken word and a picture word: keep the spoken word for timing
        const sp = prev.sync ? prev : { word, wi }; scored.set(k, { asset: a, score: Math.max(prev.score, sc), word: sp.word, wi: sp.wi, sync: true });
      } else if (!prev || prev.score < sc) scored.set(k, { asset: a, score: sc, word, wi, sync });
    }
  });
  const best = [...scored.values()].sort((x, y) => y.score - x.score);
  const out = [], words2 = new Set(); let bg = null;
  for (const b of best) {
    if (b.asset.bg) { if (!bg) bg = b; continue; }
    if (words2.has(stem(b.word))) continue;
    out.push(b); words2.add(stem(b.word)); if (out.length >= max) break;
  }
  return { items: out.sort((a, b) => a.wi - b.wi), bg };
}

// Art box for the frame: where pictures go, clear of headline and captions.
export function frame(W, H) {
  const vert = H > W * 1.2, sq = !vert && W < H * 1.2;
  if (vert) return { vert, chipY: H * 0.172, headY: H * 0.215, art: { cx: W / 2, cy: H * 0.455, w: W * 0.86, h: H * 0.3 }, unit: W / 1080 };
  if (sq) return { vert, chipY: H * 0.09, headY: H * 0.16, art: { cx: W / 2, cy: H * 0.5, w: W * 0.86, h: H * 0.42 }, unit: W / 1080 };
  return { vert, chipY: H * 0.09, headY: H * 0.17, art: { cx: W / 2, cy: H * 0.52, w: W * 0.8, h: H * 0.48 }, unit: H / 1080 };
}

function placeItems(n, pattern, A) {
  const S = Math.min(A.w, A.h * 1.4);
  if (n === 1) return [{ x: A.cx, y: A.cy, w: S * 0.62 }];
  if (n === 2) return pattern % 2 ? [{ x: A.cx - A.w * 0.24, y: A.cy + A.h * 0.05, w: S * 0.42 }, { x: A.cx + A.w * 0.24, y: A.cy - A.h * 0.05, w: S * 0.42 }]
    : [{ x: A.cx - A.w * 0.26, y: A.cy, w: S * 0.44 }, { x: A.cx + A.w * 0.26, y: A.cy, w: S * 0.44 }];
  if (pattern % 3 === 1) return [{ x: A.cx, y: A.cy - A.h * 0.12, w: S * 0.5 }, { x: A.cx - A.w * 0.3, y: A.cy + A.h * 0.28, w: S * 0.3 }, { x: A.cx + A.w * 0.3, y: A.cy + A.h * 0.28, w: S * 0.3 }];
  if (pattern % 3 === 2) return [{ x: A.cx - A.w * 0.3, y: A.cy - A.h * 0.2, w: S * 0.32 }, { x: A.cx, y: A.cy, w: S * 0.32 }, { x: A.cx + A.w * 0.3, y: A.cy + A.h * 0.2, w: S * 0.32 }];
  return [-1, 0, 1].map((k) => ({ x: A.cx + k * A.w * 0.33, y: A.cy, w: S * 0.3 }));
}

// opts: { width, height, fps, timing, length, title, palette, lines:[{narration, headline?, label?}], assets:[names], seed }
export function autoLayout(opts) {
  const W = opts.width || 1080, H = opts.height || 1920;
  const F = frame(W, H), U = F.unit;
  const index = indexAssets(opts.assets || []);
  const lines = (opts.lines || []).filter((l) => (l.narration || l.headline || '').trim());
  const pal = PALETTES[(opts.palette ?? opts.seed ?? 0) % PALETTES.length];
  const totalWords = lines.reduce((s, l) => s + Math.max(3, String(l.narration || '').split(/\s+/).length), 0);
  const recent = new Set();
  const scenes = lines.map((l, i) => {
    const text = l.narration || l.headline;
    const pics = String(l.pictures || '').split(/[,;]/).map((x) => x.trim()).filter(Boolean);
    const { items, bg } = pickAssets(text, index, recent, 3, pics);
    items.forEach((x) => recent.add(x.asset.name)); if (recent.size > 8) recent.delete(recent.values().next().value);
    const layers = [];
    const pattern = (i + (opts.seed || 0)) % 6;
    if (bg && opts.backgroundArt) layers.push({ id: uid(), kind: 'svg', svg: bg.asset.name, name: 'background art', x: F.art.cx, y: F.art.cy, w: Math.min(F.art.w, F.art.h * 1.6), alpha: items.length ? 0.45 : 1, enter: { type: 'fade', at: 0.03, dur: 0.35 } });
    const spots = placeItems(Math.max(1, items.length), pattern, F.art);
    const enterType = ENTERS[i % ENTERS.length];
    items.forEach((it, k) => {
      const p = spots[k];
      const at = it.sync ? { word: it.word, nth: 0, offset: -0.12 } : +(0.35 + k * 0.7).toFixed(2); // picture words that are not spoken enter on a beat
      layers.push({ id: uid(), kind: 'svg', svg: it.asset.name, x: Math.round(p.x), y: Math.round(p.y), w: Math.round(p.w), enter: { type: k === 0 ? enterType : 'pop', at, dur: 0.4 }, loop: k === 0 && i % 3 === 1 ? { type: 'bob', amp: 6 * U, period: 1.6 } : null, sfx: k === 0 ? 'pop' : 'tick' });
      if (items.length > 1 && it.sync) layers.push({ id: uid(), kind: 'text', text: it.word.toUpperCase(), x: Math.round(p.x), y: Math.round(p.y + p.w * 0.62 + 30 * U), size: Math.round(36 * U), color: '#101012', box: '#ffce00', enter: { type: 'pop', at: { ...at, offset: -0.05 }, dur: 0.3 } });
    });
    if (!items.length) {
      const kw = String(text).split(/\s+/).map((w) => w.replace(/[^\p{L}\p{M}\p{N}'-]/gu, '')).filter((w) => w.length > 3 && !STOP.has(stem(w))).sort((a, b) => b.length - a.length)[0] || 'NOTE';
      layers.push({ id: uid(), kind: 'text', text: kw.toUpperCase(), x: F.art.cx, y: F.art.cy, size: Math.round(96 * U), color: '#ffffff', box: CHIPS[i % CHIPS.length], pad: 28 * U, enter: { type: 'pop', at: { word: kw, nth: 0, offset: -0.1 }, dur: 0.4 }, sfx: 'pop' });
    }
    const headline = l.headline || shortHead(text);
    if (l.label || opts.labels !== false) layers.push({ id: uid(), kind: 'text', role: 'label', text: (l.label || (opts.language === 'hi' ? `भाग ${i + 1}` : `PART ${i + 1}`)).toUpperCase(), x: W / 2, y: Math.round(F.chipY), size: Math.round(44 * U), color: '#101012', box: '#ffce00', pad: 12 * U, enter: i ? { type: 'fade', at: 0.05, dur: 0.3 } : null });
    layers.push({ id: uid(), kind: 'text', role: 'headline', text: wrapHead(headline, (F.vert ? 16 : 28) + (opts.language === 'hi' ? 6 : 0)), x: W / 2, y: Math.round(F.headY + 44 * U), size: Math.round(70 * U), color: '#ffffff', outline: 6 * U, enter: i ? { type: 'slide-up', at: 0.1, dur: 0.45 } : null });
    const words = Math.max(3, String(l.narration || '').split(/\s+/).length) * (opts.language === 'hi' ? 1.15 : 1);
    const dur = opts.length ? Math.max(1.5, +(opts.length * words / totalWords).toFixed(2)) : Math.max(2.5, +(words * 0.42).toFixed(2));
    const lift = i % 2 ? 0.06 : 0;
    return { id: uid('s'), label: l.label || '', headline, narration: l.narration || '', duration: dur, transition: i ? TRANS[(i + (opts.seed || 0)) % TRANS.length] : null,
      camera: CAMS[(i + (opts.seed || 0)) % CAMS.length], background: { type: 'gradient', from: lighten(pal[0], lift), to: pal[1] }, layers, keywords: items.filter((x) => x.sync).map((x) => x.word), pictures: pics.join(', ') };
  });
  return defaults({ title: opts.title || 'Untitled', language: opts.language || 'en', voice: opts.voice, speed: opts.speed, video: { width: W, height: H, fps: opts.fps || 30 }, timing: opts.timing || 'narration', music: opts.music || 'pad',
    background: { type: 'gradient', from: pal[0], to: pal[1] }, captions: { on: opts.timing !== 'manual' }, targetLength: opts.length || null, scenes });
}
const shortHead = (t) => { const w = String(t).replace(/[.?!]+$/, '').split(/\s+/).filter(Boolean); return w.slice(0, Math.min(5, w.length)).join(' '); };
const wrapHead = (s, n) => { const lines = ['']; for (const w of String(s).split(/\s+/)) { if ((lines.at(-1) + ' ' + w).trim().length > n && lines.at(-1)) lines.push(w); else lines[lines.length - 1] = (lines.at(-1) + ' ' + w).trim(); } return lines.slice(0, 3).join('\n'); };
function lighten(hex, t) { const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); return '#' + v.map((c) => Math.round(c + (255 - c) * t).toString(16).padStart(2, '0')).join(''); }

// Moves every layer when the video size changes, keeping the composition centred and in proportion.
export function refit(project, W2, H2) {
  const W1 = project.video.width, H1 = project.video.height;
  const F1 = frame(W1, H1), F2 = frame(W2, H2);
  const s = Math.min(F2.art.w / F1.art.w, F2.art.h / F1.art.h);      // drawings follow the art area
  const su = Math.min(W2, H2) / Math.min(W1, H1);                      // text follows the short side
  for (const sc of project.scenes) for (const L of sc.layers) {
    const isText = L.kind === 'text';
    if (L.role === 'label') { L.x = W2 / 2; L.y = Math.round(F2.chipY); }
    else if (L.role === 'headline') { L.x = W2 / 2; L.y = Math.round(F2.headY + (L.y - F1.headY) * su); }
    else { L.x = Math.round(F2.art.cx + (L.x - F1.art.cx) * s); L.y = Math.round(F2.art.cy + (L.y - F1.art.cy) * s); }
    const k = isText ? su : s;
    if (L.w) L.w = Math.round(L.w * k); if (L.size) L.size = Math.round(L.size * k); if (L.pad) L.pad = +(L.pad * k).toFixed(1); if (L.outline) L.outline = +(L.outline * k).toFixed(1);
    for (const kf of L.keys || []) { if (kf.x != null) kf.x = Math.round(F2.art.cx + (kf.x - F1.art.cx) * s); if (kf.y != null) kf.y = Math.round(F2.art.cy + (kf.y - F1.art.cy) * s); if (kf.w != null) kf.w = Math.round(kf.w * k); }
  }
  project.video = { ...project.video, width: W2, height: H2 };
  project.captions = { ...project.captions, y: Math.round(H2 * (H2 > W2 ? 0.68 : 0.86)), size: Math.round(74 * Math.min(W2, H2) / 1080) };
  return project;
}

// ---------------------------------------------------------------------------------------------
// Explainer template: progress bar, series title, short headline, big icon on a soft card,
// a highlight badge for the key fact (amount, date, time, number) and gently moving shapes.
// Uses the st-ic-* icon set, chosen by English or Hindi keywords, or by the AI art director.
export const ICONS = {
  woman: 'woman women lady ladies female girl girls mother mothers wife sister महिला महिलाओं महिलाएं महिलाएँ लड़की लड़कियों बेटी बेटियों माँ मां बहन बहनों स्त्री नारी',
  man: 'man men male boy father husband brother पुरुष आदमी लड़का बेटा पिता पति भाई',
  family: 'family families parent parents household परिवार परिवारों घरवाले',
  farmer: 'farmer farmers farming agriculture crop crops field harvest किसान किसानों खेती कृषि फसल खेत',
  govt: 'government govt state ministry minister chief cm pm department official authority सरकार सरकारी मंत्री मुख्यमंत्री प्रधानमंत्री विभाग राज्य शासन प्रशासन केंद्र',
  scheme: 'scheme schemes yojana policy programme program plan initiative mission योजना योजनाओं नीति कार्यक्रम अभियान मिशन',
  calendar: 'date dates deadline schedule calendar starts begins january february march april may june july august september october november december जनवरी फरवरी मार्च अप्रैल मई जून जुलाई अगस्त सितंबर सितम्बर अक्टूबर नवंबर नवम्बर दिसंबर दिसम्बर तारीख तिथि दिनांक अंतिम',
  money: 'money amount rupee rupees cash payment paid pay fund funds financial assistance grant installment instalment subsidy pension रुपये रुपया पैसा पैसे राशि आर्थिक सहायता किस्त अनुदान भुगतान पेंशन वित्तीय धनराशि',
  bank: 'bank banks account accounts loan loans credit interest emi बैंक खाता खाते ऋण लोन कर्ज ब्याज',
  phone: 'online phone mobile app website portal internet digital otp sms ऑनलाइन मोबाइल फोन फ़ोन ऐप वेबसाइट पोर्टल इंटरनेट डिजिटल',
  form: 'apply application form register registration enrol enroll submit आवेदन फॉर्म फार्म पंजीकरण रजिस्ट्रेशन अप्लाई भरें',
  checklist: 'eligible eligibility criteria condition conditions documents document required requirement list पात्र पात्रता शर्त शर्तें दस्तावेज़ दस्तावेज कागजात ज़रूरी जरूरी',
  shop: 'business businesses shop shops self employment selfemployment enterprise startup trade work job jobs व्यवसाय स्वरोजगार रोजगार दुकान उद्यम व्यापार काम नौकरी',
  megaphone: 'announce announced announcement news launch launched new update घोषणा खबर नई नया लॉन्च शुरू',
  question: 'what why how who which when क्या क्यों कैसे कौन किसे कब',
  idea: 'idea purpose aim objective tip tips know learn उद्देश्य मकसद जानिए जानें टिप',
  target: 'target goal goals mission aim लक्ष्य',
  growth: 'growth grow increase rise develop development progress independent selfreliant बढ़ोतरी वृद्धि विकास बढ़ेगा आत्मनिर्भर प्रगति',
  gift: 'benefit benefits free gift reward bonus लाभ फायदा मुफ्त मुफ़्त इनाम',
  warning: 'warning careful beware caution fraud scam important note सावधान सावधानी ध्यान धोखा ठगी जरूरी महत्वपूर्ण',
  thumbsup: 'help support good right easy yes मदद समर्थन अच्छा सही आसान हाँ',
  clock: 'time hour hours minute minutes am pm समय बजे घंटे मिनट',
  idcard: 'aadhaar aadhar id identity card ration pan voter आधार पहचान कार्ड राशन',
  house: 'house home housing shelter घर आवास मकान',
  education: 'education school student students study college exam training skill शिक्षा स्कूल छात्र छात्राओं पढ़ाई कॉलेज परीक्षा प्रशिक्षण कौशल',
};
const ICON_WORDS = Object.entries(ICONS).map(([k, v]) => [k, new Set(v.split(/\s+/).map((w) => w.toLowerCase()))]);
const HI_STOP = new Set('का की के है हैं था थी थे में से को और यह यहाँ वह इस उस इन उन एक भी पर तक लिए ही या तो जो कि ने हो होगा होगी होंगे गया गई गए कर करें करना करने किया किए अब आप हम वे इसका इसकी इसके उसका उनका अपना अपने अपनी साथ बाद द्वारा तथा एवं प्रति सकता सकती सकते रहा रही रहे जाता जाती जाते जाएगा जाएगी वाले वाली वाला'.split(' '));
const MONTHS = 'january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec|जनवरी|फरवरी|फ़रवरी|मार्च|अप्रैल|मई|जून|जुलाई|अगस्त|सितंबर|सितम्बर|अक्टूबर|नवंबर|नवम्बर|दिसंबर|दिसम्बर';
// The most useful fact to show big: an amount, a date, a time, a percent or an age range.
export function findFact(text) {
  const t = String(text);
  const tests = [
    ['money', /(?:₹|rs\.?\s?|inr\s?)\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:लाख|करोड़|हज़ार|हजार|lakh|crore|thousand))?|\d[\d,]*(?:\.\d+)?\s?(?:लाख|करोड़|हज़ार|हजार|lakh|crore)?\s?(?:रुपये|रुपए|रुपया|rupees?)/i],
    ['date', new RegExp(`\\d{1,2}(?:st|nd|rd|th)?\\s+(?:${MONTHS})(?:,?\\s+\\d{4})?|(?:${MONTHS})\\s+\\d{1,2}(?:,?\\s+\\d{4})?`, 'i')],
    ['time', /\d{1,2}[:.]\d{2}\s?(?:बजे|am|pm|a\.m\.|p\.m\.)?|\d{1,2}\s?(?:बजे|am|pm)/i],
    ['percent', /\d+(?:\.\d+)?\s?(?:%|प्रतिशत|percent)/i],
    ['range', /\d+\s?(?:से|-|–|to)\s?\d+\s?(?:वर्ष|साल|years?|आयु)/i],
    ['number', /\b\d[\d,]{2,}\b|\b(?:19|20)\d{2}\b/],
  ];
  for (const [kind, re] of tests) { const m = t.match(re); if (m) return { kind, text: m[0].trim().replace(/[,.]$/, ''), index: m.index }; }
  return null;
}
const iconFromFact = { money: 'money', date: 'calendar', time: 'clock', percent: 'growth', range: 'checklist' };
export function pickIcons(text, pictures = []) {
  const words = String(text).toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
  const hits = [];
  const add = (icon, word, sync) => { if (!hits.some((h) => h.icon === icon)) hits.push({ icon, word, sync }); };
  for (const p of pictures) { const w = p.toLowerCase().trim(); for (const [k, set] of ICON_WORDS) if (set.has(w) || set.has(stem(w))) add(k, p, false); }
  words.forEach((w) => { let direct = false; for (const [k, set] of ICON_WORDS) if (set.has(w)) { add(k, w, true); direct = true; }
    if (!direct && w.length > 4) for (const [k, set] of ICON_WORDS) if (set.has(stem(w))) add(k, w, true); });
  const ABSTRACT = new Set(['idea', 'question', 'megaphone', 'thumbsup', 'target', 'growth', 'scheme']);
  return hits.map((h, i) => ({ ...h, i })).sort((a, b) => (ABSTRACT.has(a.icon) - ABSTRACT.has(b.icon)) || a.i - b.i);
}
function keyHeadline(text, lang, max = 3) {
  const clean = String(text).replace(/[।.!]+$/, '').trim();
  if (/\?$/.test(clean) && clean.split(/\s+/).length <= 6) return clean;
  const ws = clean.split(/;|:\s|,\s/)[0].split(/\s+/).filter(Boolean);
  const stop = (w) => { const n = w.toLowerCase().replace(/[^\p{L}\p{M}\p{N}₹]/gu, ''); return n.length < 2 || HI_STOP.has(n) || STOP.has(n); };
  let a = 0; while (a < ws.length - 1 && stop(ws[a])) a++;
  let win = ws.slice(a, a + max + 1);
  while (win.length > 1 && stop(win[win.length - 1])) win.pop();
  if (win.length > max) win = win.slice(0, max); while (win.length > 1 && stop(win[win.length - 1])) win.pop();
  return win.join(' ');
}
export const STYLES = ['card', 'paper', 'bold'];
// ₹10,000 / Rs 5,000 / 2 लाख रुपये -> number; anything that is not money (a date, a count) -> null.
function moneyValue(t) {
  const s = String(t).replace(/[०-९]/g, (d) => '०१२३४५६७८९'.indexOf(d));
  if (!/₹|rs\.?\s|रुपये|रुपए|rupees?/i.test(s)) return null;
  const m = /(\d+(?:,\d+)*(?:\.\d+)?)\s*(लाख|lakh|करोड़|crore|हज़ार|हजार|thousand)?/i.exec(s); if (!m) return null;
  const mult = { लाख: 1e5, lakh: 1e5, करोड़: 1e7, crore: 1e7, हज़ार: 1e3, हजार: 1e3, thousand: 1e3 }[String(m[2] || '').toLowerCase()] || 1;
  return parseFloat(m[1].replace(/,/g, '')) * mult;
}
function shade(hex, t) { const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); return '#' + v.map((c) => Math.round(c * (1 - t)).toString(16).padStart(2, '0')).join(''); }
const ACCENTS = ['#d8402f', '#2f6fd6', '#6a4bb0', '#2f9e6b', '#f08a24', '#1fa3a3', '#e0457b'];

// Scene patterns that make a line's meaning visible: section titles, numbered steps, sums, yes/no contrasts and feature chips.
const ORD = { 'पहली': 1, 'पहला': 1, 'पहले': 1, 'दूसरी': 2, 'दूसरा': 2, 'दूसरे': 2, 'तीसरी': 3, 'तीसरा': 3, 'तीसरे': 3, 'चौथी': 4, 'चौथा': 4, 'पाँचवीं': 5, 'पांचवीं': 5, first: 1, second: 2, third: 3, fourth: 4, fifth: 5 };
const FEATURES = ['ब्याज मुक्त', 'ब्याज-मुक्त', 'बिना ब्याज', 'बिना गारंटी', 'बिना जमानत', 'निःशुल्क', 'नि:शुल्क', 'मुफ्त', 'मुफ़्त', 'ऑनलाइन', 'घर बैठे', 'interest free', 'interest-free', 'zero interest', 'no guarantee', 'without guarantee', 'collateral free', 'collateral-free', 'free of cost', 'online'];
const isHeading = (t) => { const x = String(t).trim(); return x.length > 0 && !/[।.!?|]$/.test(x) && !/\d/.test(x) && x.split(/\s+/).length <= 9; };
function stepInfo(text) {
  const ws = String(text).toLowerCase().split(/\s+/);
  for (let k = 0; k < ws.length - 1; k++) { const o = ORD[ws[k].replace(/[^\p{L}\p{M}]/gu, '')]; if (o) return { n: o, noun: ws[k + 1].replace(/[^\p{L}\p{M}]/gu, '') }; }
  return null;
}
function polarity(text) {
  const t = String(text).replace(/[।.!]+$/, '');
  const ws = t.split(/\s+/);
  const ni = ws.findIndex((w) => /^(नहीं|ना|not|no|never)$/i.test(w));
  if (ni >= 0 && /(होगी|होगा|होंगे|पड़ेगी|पड़ेगा|है|have to|need|required)/i.test(t)) return { kind: 'yes', phrase: ws.slice(Math.max(0, ni - 1), ni + 2).join(' ') };
  const hi = ws.findIndex((w) => /^(होगा|होगी|होंगे|पड़ेगा|पड़ेगी)$/.test(w));
  if (hi >= 1 && /(करना|करनी|देना|देनी|लौटाना|चुकाना|भरना|जमा)/.test(ws[hi - 1])) return { kind: 'must', phrase: ws.slice(Math.max(0, hi - 2), hi + 1).join(' ') };
  const m = t.match(/\b(must|have to|has to|need to|needs to)\s+(\w+)(\s+\w+)?/i);
  if (m) return { kind: 'must', phrase: m[0] };
  return null;
}
const featuresIn = (text) => { const t = String(text).toLowerCase(); return FEATURES.filter((f) => t.includes(f.toLowerCase())).filter((f, i, a) => !a.some((g, j) => j !== i && g.length > f.length && g.includes(f))).slice(0, 3); };

export function explainerLayout(opts) {
  const W = opts.width || 1080, H = opts.height || 1920, lang = opts.language || 'en';
  const vert = H > W * 1.2, land = W > H * 1.2;
  const U = Math.min(W, H) / 1080;
  const lines = (opts.lines || []).filter((l) => (l.narration || l.headline || '').trim());
  const pal = PALETTES[(opts.palette ?? opts.seed ?? 0) % PALETTES.length];
  const totalWords = lines.reduce((s, l) => s + Math.max(3, String(l.narration || '').split(/\s+/).length), 0);
  const series = String(opts.series || opts.title || '').replace(/-/g, ' ').slice(0, 34);
  const n = lines.length; const GEN = ['scheme', 'idea', 'megaphone', 'thumbsup', 'target'];
  let lastIcon = null, section = '';
  // Looks: 'card' (dark, framed card), 'paper' (light page, dark type), 'bold' (full colour background per scene).
  const STYLE = STYLES.includes(opts.style) ? opts.style : 'card';
  const ink = STYLE === 'paper' ? '#15171d' : '#ffffff', inkLine = STYLE === 'paper' ? 0 : 1;
  const amounts = []; const stepTotals = {};
  lines.forEach((l) => { const st = stepInfo(l.narration || ''); if (st) stepTotals[st.noun] = Math.max(stepTotals[st.noun] || 0, st.n); });
  const scenes = lines.map((l, i) => {
    const raw = String(l.narration || l.headline || '');
    const title = !l.headline && isHeading(raw) && i < lines.length - 1;
    if (title) section = raw.replace(/^(योजना के अंतर्गत|योजना के तहत|under the scheme)\s*/i, '').replace(/^(मिलने वाले|मिलने वाली|प्राप्त होने वाले)\s*/, '').trim().slice(0, 28) || raw.slice(0, 28);
    const step = stepInfo(raw); const pol = polarity(raw); const feats = featuresIn(raw);
    let isSum = /(^|\s)(कुल|total|in total|altogether)(\s|$)/i.test(raw) && amounts.length >= 2;
    const text = l.narration || l.headline; const accent = ACCENTS[(i + (opts.seed || 0)) % ACCENTS.length];
    const pics = String(l.pictures || '').split(/[,;]/).map((x) => x.trim()).filter(Boolean);
    const fact = l.fact ? { kind: 'given', text: l.fact } : findFact(text);
    // Show "A + B = total" only when the last two amounts really add up to this scene's amount.
    if (isSum) { const p = amounts.slice(-2).map(moneyValue); isSum = !!fact && p.every((x) => x != null) && moneyValue(fact.text) === p[0] + p[1]; }
    let hits = pickIcons(text, pics);
    if (l.icon && ICONS[l.icon] && !l.noIcon) hits = [{ icon: l.icon, word: null, sync: false }, ...hits.filter((h) => h.icon !== l.icon)];
    if (!hits.length && fact && iconFromFact[fact.kind]) hits = [{ icon: iconFromFact[fact.kind], word: null, sync: false }];
    if (!hits.length && /[?？]\s*$/.test(text)) hits = [{ icon: 'question', word: null, sync: false }];
    if (pol?.kind === 'yes' && !hits.some((h) => h.icon === 'thumbsup')) hits.unshift({ icon: 'thumbsup', word: null, sync: false });
    if (pol?.kind === 'must' && !hits.some((h) => h.icon === 'warning')) hits.unshift({ icon: 'warning', word: null, sync: false });
    if (!hits.length) hits = [{ icon: GEN[i % GEN.length], word: null, sync: false }];
    if (hits.length > 1 && hits[0].icon === lastIcon && !pol && !step) hits.push(hits.shift()); // avoid the same big icon twice in a row
    lastIcon = hits[0].icon;
    // Real pictures before generic icons: the line's drawing, a library drawing named after a word ("शिव" -> shiva-meditating),
    // and the main character when the icons found nothing in the words.
    const libPic = !l.drawing && opts.library ? libraryPicture(text, opts.library, opts.mainPicture) : null;
    const direct = hits.some((h) => h.sync);
    const drawing = l.drawing || libPic?.name || (!direct && opts.mainPicture ? opts.mainPicture : null);
    const at = (h, d = 0.25) => (h?.sync && h.word ? { word: h.word, nth: 0, offset: -0.12 } : d);
    const factWord = fact ? String(fact.text).split(/\s+/)[0] : null;
    const L = [];
    // moving background shapes
    L.push({ id: uid(), kind: 'svg', svg: 'st-deco-circle', x: Math.round(W * (vert ? 0.1 : 0.06)), y: Math.round(H * (vert ? 0.84 : 0.85)), w: Math.round(Math.max(W, H) * 0.34), loop: { type: 'bob', amp: 14 * U, period: 6 }, name: 'background shape' });
    L.push({ id: uid(), kind: 'svg', svg: 'st-deco-circle', x: Math.round(W * 0.92), y: Math.round(H * (vert ? 0.17 : 0.14)), w: Math.round(Math.max(W, H) * 0.24), loop: { type: 'bob', amp: 10 * U, period: 7.5 }, name: 'background shape' });
    // progress bar
    const gap = Math.round((n > 12 ? 6 : 10) * U), segW = Math.round(Math.min((land ? 46 : 56) * U, (W * (land ? 0.3 : 0.7) - (n - 1) * gap) / n)), totalW = n * segW + (n - 1) * gap;
    const px0 = land ? Math.round(W * 0.06) : Math.round(W / 2 - totalW / 2), py = Math.round(H * (vert ? 0.07 : 0.065));
    for (let k = 0; k < n; k++) L.push({ id: uid(), kind: 'svg', svg: k <= i ? 'st-dot-on' : 'st-dot-off', x: px0 + k * (segW + gap) + segW / 2, y: py, w: segW, name: 'progress', fixed: true, ...(STYLE === 'paper' && k > i ? { colors: { '#ffffff': '#15171d' } } : {}) });
    // series title + headline
    const chipText = (l.label || (title ? series : section) || series || '').toUpperCase().slice(0, 30);
    const headline = l.headline || (title ? raw : keyHeadline(text.replace(/^(नमस्कार|नमस्ते|hello|hi)[।.!,]?\s*/i, ''), lang, land ? 4 : 3));
    const hl = { x: land ? Math.round(W * 0.7) : W / 2, chipY: Math.round(H * (vert ? 0.115 : land ? 0.2 : 0.11)), headY: Math.round(H * (vert ? 0.19 : land ? 0.36 : 0.19)) };
    if (chipText) L.push({ id: uid(), kind: 'text', role: 'label', text: chipText, x: hl.x, y: hl.chipY, size: Math.round(40 * U), color: '#ffffff', box: STYLE === 'bold' ? '#101012' : accent, pad: 12 * U, enter: i ? { type: 'fade', at: 0.05, dur: 0.3 } : null });
    const hText = wrapHead(headline, (land ? 18 : 14) + (lang === 'hi' ? 6 : 0)); const hLines = hText.split('\n').length;
    L.push({ id: uid(), kind: 'text', role: 'headline', text: hText, x: hl.x, y: Math.round(hl.headY + (hLines - 1) * (land ? 78 : 86) * U * 0.55), size: Math.round((land ? 78 : 86) * U * (STYLE === 'bold' ? 1.1 : 1)), color: ink, outline: 4 * U * inkLine, outlineColor: '#0b1020', enter: { type: STYLE === 'bold' ? 'pop' : 'slide-up', at: 0.08, dur: 0.45 } });
    // card + icon(s)
    const card = land ? { x: W * 0.3, y: H * 0.5, w: W * 0.4 } : vert ? { x: W / 2, y: H * 0.43, w: W * 0.8 } : { x: W / 2, y: H * 0.46, w: W * 0.66 };
    if (STYLE === 'card') L.push({ id: uid(), kind: 'svg', svg: 'st-card', x: Math.round(card.x), y: Math.round(card.y), w: Math.round(card.w), enter: { type: 'fade', at: 0.02, dur: 0.4 }, name: 'card' });
    const busy = !land && (fact || pol); const crowded = !land && (isSum || (feats.length && fact));
    const iconW = Math.round(card.w * (land ? 0.6 : crowded ? 0.36 : busy ? 0.48 : 0.56) * (STYLE === 'card' ? 1 : 1.12));
    const iconY = Math.round(card.y - (land ? 0 : crowded ? card.w * 0.2 : busy ? card.w * 0.1 : 0));
    const ENTER = ['pop', 'drop', 'pop', 'slide-up'];
    const mainSvg = drawing || 'st-ic-' + hits[0].icon;
    L.push({ id: uid(), kind: 'svg', svg: mainSvg, x: Math.round(card.x), y: iconY, w: iconW, enter: { type: ENTER[i % ENTER.length], at: 0.2, dur: 0.45 }, loop: { type: 'bob', amp: 6 * U, period: 2.6 }, sfx: 'pop', ...(l.aiDrawn ? { aiDrawn: true, subject: l.picture || '' } : {}), ...(l.libraryPick ? { libraryPick: true } : {}) });
    if (drawing && hits[0] && !l.noIcon && hits[0].sync) hits.unshift(hits[0]); // keep the matching icon as the small one
    if (drawing && hits[1] && !hits[1].sync) hits.splice(1, 1); // no generic little icon next to a real picture
    if (hits[1]) L.push({ id: uid(), kind: 'svg', svg: 'st-ic-' + hits[1].icon, x: Math.round(card.x + card.w * 0.34), y: Math.round(card.y - card.w * 0.26), w: Math.round(card.w * 0.22), enter: { type: 'pop', at: at(hits[1], 0.9), dur: 0.4 }, sfx: 'tick' });
    // key fact badge, or a pattern: sum, yes/no, feature chips, step counter
    const bx = land ? hl.x : Math.round(card.x), by = land ? Math.round(H * 0.6) : Math.round(card.y + card.w * 0.27);
    const badge = (text, x, y, box = '#ffce00', color = '#101012', at = 0.6, size = land ? 70 : 74) => L.push({ id: uid(), kind: 'text', text, x: Math.round(x), y: Math.round(y), size: Math.round(size * U), color, box, pad: 18 * U, enter: { type: 'pop', at, dur: 0.4 }, sfx: 'pop' });
    const factAt = factWord ? { word: factWord, nth: 0, offset: -0.08 } : 0.6;
    if (isSum && fact) {
      // ₹A + ₹B = total, built up piece by piece
      const parts = amounts.slice(-2); const ey = land ? H * 0.46 : card.y + card.w * 0.02;
      L.push({ id: uid(), kind: 'text', text: `${parts[0]}  +  ${parts[1]}`, x: Math.round(land ? hl.x : card.x), y: Math.round(ey), size: Math.round(62 * U), color: ink, outline: 3 * U * inkLine, outlineColor: '#0b1020', enter: { type: 'slide-up', at: 0.35, dur: 0.4 }, sfx: 'tick' });
      L.push({ id: uid(), kind: 'text', text: '=', x: Math.round(land ? hl.x : card.x), y: Math.round(ey + (land ? H * 0.065 : card.w * 0.1)), size: Math.round(56 * U), color: '#ffce00', outline: 3 * U, outlineColor: '#0b1020', enter: { type: 'pop', at: 0.7, dur: 0.3 } });
      badge(fact.text, bx, by + (land ? H * 0.06 : card.w * 0.05), '#ffce00', '#101012', factAt, land ? 80 : 86);
    } else if (pol) {
      badge(pol.phrase, bx, by, pol.kind === 'yes' ? '#2f9e6b' : '#d8402f', '#ffffff', { word: pol.phrase.split(' ')[0], nth: 0, offset: -0.08 });
      if (fact) badge(fact.text, bx, by - card.w * 0.13, '#ffce00', '#101012', factAt, 56);
    } else {
      if (fact) badge(fact.text, bx, by, '#ffce00', '#101012', factAt);
      feats.forEach((f, k) => { const n2 = feats.length, gx = (land ? hl.x : card.x) + (k - (n2 - 1) / 2) * (land ? W * 0.13 : card.w * 0.38);
        L.push({ id: uid(), kind: 'text', text: f, x: Math.round(gx), y: Math.round(land ? (fact ? by + H * 0.1 : by) : (fact ? card.y + card.w * 0.08 : by)), size: Math.round(44 * U), color: '#ffffff', box: '#2f6fd6', pad: 12 * U, enter: { type: 'pop', at: { word: f.split(/[\s-]/)[0], nth: 0, offset: -0.05 }, dur: 0.35 }, sfx: 'tick' }); });
    }
    if (step && stepTotals[step.noun] > 1) L.push({ id: uid(), kind: 'text', text: `${step.n} / ${stepTotals[step.noun]}`, x: Math.round((land ? card.x : card.x) - card.w * 0.36), y: Math.round(card.y - card.w * 0.3), size: Math.round(48 * U), color: '#101012', box: '#ffffff', pad: 12 * U, enter: { type: 'pop', at: 0.25, dur: 0.35 } });
    if ((fact?.kind === 'money' || fact?.kind === 'given') && moneyValue(fact.text) != null) amounts.push(fact.text);
    const words = Math.max(3, String(l.narration || '').split(/\s+/).length) * (lang === 'hi' ? 1.15 : 1);
    const dur = opts.length ? Math.max(1.5, +(opts.length * words / totalWords).toFixed(2)) : Math.max(2.5, +(words * 0.42).toFixed(2));
    return { id: uid('s'), label: l.label || '', headline, narration: l.narration || '', duration: dur, transition: i ? ['fade', 'slide', 'zoom', 'wipe'][(i + (opts.seed || 0)) % 4] : null,
      camera: i % 2 ? { type: 'push', from: 1, to: 1.04 } : { type: 'drift' }, background: STYLE === 'paper' ? { type: 'gradient', from: i % 2 ? '#fbf3e4' : '#f7f4ee', to: '#e6dcc8' } : STYLE === 'bold' ? { type: 'gradient', from: shade(accent, 0.1), to: shade(accent, 0.55) } : { type: 'gradient', from: lighten(pal[0], i % 2 ? 0.05 : 0.02), to: pal[1] }, layers: L,
      keywords: [...hits.filter((h) => h.sync).map((h) => h.word), ...(fact ? [factWord] : [])].filter(Boolean), pictures: pics.join(', '), fact: fact?.text || '', icon: drawing || hits[0].icon, aiDrawn: !!l.aiDrawn };
  });
  return defaults({ title: opts.title || 'Untitled', template: 'explainer', style: STYLE, mainPicture: opts.mainPicture || null, mainCharacter: opts.mainCharacter || null, language: lang, voice: opts.voice, speed: opts.speed, video: { width: W, height: H, fps: opts.fps || 30 },
    timing: opts.timing || 'narration', music: opts.music || 'pad', background: { type: 'gradient', from: pal[0], to: pal[1] }, captions: { on: opts.timing !== 'manual', ...(STYLE === 'paper' ? { color: '#15171d', outlineColor: '#ffffff', highlight: '#d8402f' } : {}) }, targetLength: opts.length || null, scenes });
}

// A drawing from the library named after a word in the text (Hindi words go through the dictionary): "शिव" -> shiva-meditating.
export function libraryPicture(text, names, avoid = null) {
  const seen = new Set(), hits = [];
  for (const raw of String(text || '').split(/\s+/)) {
    const w = stem(raw); if (!w || seen.has(w) || w.length < 3 || /[\u0900-\u097f]/.test(w) || STOP.has(w)) continue; seen.add(w);
    const hit = findInLibrary(w, names); if (hit) hits.push({ name: hit, word: raw.replace(/[^\p{L}\p{M}\p{N}]/gu, '') });
  }
  return hits.find((h) => h.name !== avoid) || hits[0] || null; // something more specific than the main character first
}
// Library search for a subject such as "tractor" or "hospital bed": the best-matching drawing, or null.
const SKIP_LIB = /^(st-(panel|divider|card|deco|dot|bg|var|ai)|st-ic-)/;
export function findInLibrary(subject, names) {
  const words = String(subject || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !STOP.has(w)).map(stem);
  if (!words.length) return null;
  let best = null;
  for (const a of indexAssets(names)) {
    if (SKIP_LIB.test(a.name) || a.bg) continue;
    let sc = 0;
    for (const w of words) { if (a.tokens[0] === w) sc += 3; else if (a.tokens.includes(w)) sc += 2; else { sc = -1; break; } }
    if (sc <= 0) continue;
    sc -= a.tokens.length * 0.2;
    if (!best || sc > best.sc) best = { name: a.name, sc };
  }
  return best && best.sc >= 1.5 ? best.name : null;
}
// English subject for a scene without AI help: English nouns in the text, or Hindi words from the built-in dictionary.
export function guessSubject(text) {
  const ws = String(text).toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
  for (const w of ws) { const st = stem(w); if (/^[a-z]+$/.test(st) && st.length > 3 && !STOP.has(st) && st !== w.replace(/[^a-z]/g, '') + 'x') { if (/[\u0900-\u097f]/.test(w) || /^[a-z]+$/.test(w)) return st; } }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Dialogue layout (debate, interview, question and answer): two people on screen, the one speaking is big and lit,
// a speech card above shows the key words of the turn. Each line: { speaker: 0|1, narration, headline? }.
export const SPEAKER_COLORS = ['#e0457b', '#2f6fd6'];
export function dialogueSpeakers(speakers = [], lang = 'en') {
  return [0, 1].map((i) => ({ name: (lang === 'hi' ? ['व्यक्ति 1', 'व्यक्ति 2'] : ['Person 1', 'Person 2'])[i], color: SPEAKER_COLORS[i], avatar: i ? 'st-ic-man' : 'st-ic-woman', voice: null, ...(speakers[i] || {}) }));
}
export function dialogueLayout(opts) {
  const W = opts.width || 1080, H = opts.height || 1920, lang = opts.language || 'en';
  const vert = H > W * 1.2, land = W > H * 1.2, U = Math.min(W, H) / 1080;
  const lines = (opts.lines || []).filter((l) => (l.narration || l.headline || '').trim());
  const SP = dialogueSpeakers(opts.speakers, lang);
  const pal = PALETTES[(opts.palette ?? opts.seed ?? 0) % PALETTES.length];
  const totalWords = lines.reduce((s, l) => s + Math.max(3, String(l.narration || '').split(/\s+/).length), 0);
  const series = String(opts.series || opts.title || '').replace(/-/g, ' ').slice(0, 34);
  const n = lines.length;
  // geometry
  const av = land ? { y: H * 0.6, x: [W * 0.14, W * 0.86], big: W * 0.2, small: W * 0.15 } : vert ? { y: H * 0.635, x: [W * 0.27, W * 0.73], big: W * 0.36, small: W * 0.27 } : { y: H * 0.62, x: [W * 0.25, W * 0.75], big: W * 0.3, small: W * 0.23 };
  const card = land ? { x: W / 2, y: H * 0.47, w: H * 0.74 } : vert ? { x: W / 2, y: H * 0.335, w: W * 0.82 } : { x: W / 2, y: H * 0.33, w: W * 0.74 };
  const cardH = card.w * 0.8, nameY = av.y + av.big * 0.55 + 44 * U, capY = Math.round(land ? H * 0.88 : H * (vert ? 0.865 : 0.88));
  let lastIcon = null;
  const scenes = lines.map((l, i) => {
    const sp = l.speaker === 1 ? 1 : 0, other = 1 - sp, S = SP[sp], same = i > 0 && (lines[i - 1].speaker === 1 ? 1 : 0) === sp;
    const text = String(l.narration || l.headline);
    const fact = l.fact ? { kind: 'given', text: l.fact } : findFact(text);
    let headline = l.headline || keyHeadline(text.replace(/^(नमस्कार|नमस्ते|hello|hi)[।.!,]?\s*/i, '').replace(/^(पहली|दूसरी|तीसरी|first|second|third)[,،]\s*/i, ''), lang, land ? 5 : 4);
    if (!l.headline && headline.replace(/[^\p{L}]/gu, '').length < 6) headline = text.split(/\s+/).slice(0, 4).join(' ').replace(/[,।]$/, ''); // too short to mean anything
    let hits = pickIcons(text, String(l.pictures || '').split(/[,;]/).map((x) => x.trim()).filter(Boolean));
    if (l.icon && ICONS[l.icon]) hits = [{ icon: l.icon, word: null, sync: false }, ...hits];
    if (!hits.length && /[?？]\s*$/.test(text)) hits = [{ icon: 'question', word: null, sync: false }];
    const icon = hits.find((h) => h.icon !== lastIcon) || null; lastIcon = icon?.icon || null;
    const factWord = fact ? String(fact.text).split(/\s+/)[0] : null;
    const L = [];
    L.push({ id: uid(), kind: 'svg', svg: 'st-deco-circle', x: Math.round(W * 0.1), y: Math.round(H * 0.9), w: Math.round(Math.max(W, H) * 0.34), loop: { type: 'bob', amp: 12 * U, period: 6 }, name: 'background shape', fixed: true });
    // progress
    const gap = Math.round((n > 12 ? 6 : 10) * U), segW = Math.round(Math.min((land ? 46 : 56) * U, (W * (land ? 0.3 : 0.7) - (n - 1) * gap) / n)), totalW = n * segW + (n - 1) * gap;
    const px0 = land ? Math.round(W * 0.06) : Math.round(W / 2 - totalW / 2), py = Math.round(H * (vert ? 0.07 : 0.065));
    for (let k = 0; k < n; k++) L.push({ id: uid(), kind: 'svg', svg: k <= i ? 'st-dot-on' : 'st-dot-off', x: px0 + k * (segW + gap) + segW / 2, y: py, w: segW, name: 'progress', fixed: true });
    if (series) L.push({ id: uid(), kind: 'text', role: 'label', text: series.toUpperCase().slice(0, 30), x: W / 2, y: Math.round(H * (vert ? 0.11 : land ? 0.065 : 0.13)), size: Math.round(38 * U), color: '#ffffff', box: '#101012', pad: 12 * U, fixed: true });
    // people: the speaker is big, lit and gently moving; the listener is smaller and dimmed
    for (const k of [0, 1]) {
      const on = k === sp;
      if (on) L.push({ id: uid(), kind: 'svg', svg: 'st-deco-circle', x: Math.round(av.x[k]), y: Math.round(av.y - av.big * 0.05), w: Math.round(av.big * 1.25), colors: { '#ffffff': SP[k].color }, name: 'speaker glow', ...(same ? {} : { enter: { type: 'fade', at: 0, dur: 0.25 } }) });
      L.push({ id: uid(), kind: 'svg', svg: SP[k].avatar, ...({ 'st-ic-man': { colors: { '#2f6fd6': SP[k].color } }, 'st-ic-woman': { colors: { '#e0457b': SP[k].color } } }[SP[k].avatar] || {}), x: Math.round(av.x[k]), y: Math.round(av.y + (on ? 0 : av.big * 0.08)), w: Math.round(on ? av.big : av.small), alpha: on ? 1 : 0.8, name: on ? 'speaker' : 'listener', ...(on ? { loop: { type: 'bob', amp: 5 * U, period: 2.4 }, ...(same ? {} : { enter: { type: 'pop', at: 0, dur: 0.3 } }) } : {}) });
      L.push({ id: uid(), kind: 'text', role: on ? 'speaker-name' : 'listener-name', text: SP[k].name, x: Math.round(av.x[k]), y: Math.round(nameY), size: Math.round((on ? 58 : 46) * U), color: on ? '#ffffff' : '#d5d8de', box: on ? SP[k].color : '#3a3f4b', pad: 14 * U });
    }
    // speech card: who is talking, the key words, a fact badge and a small icon
    L.push({ id: uid(), kind: 'svg', svg: 'st-card', x: Math.round(card.x), y: Math.round(card.y), w: Math.round(card.w), enter: { type: 'fade', at: 0.02, dur: 0.25 }, name: 'speech card' });
    const tagY = card.y - cardH / 2 + 70 * U;
    L.push({ id: uid(), kind: 'text', role: 'label', text: S.name, x: Math.round(card.x - card.w / 2 + 50 * U + S.name.length * 16 * U), y: Math.round(tagY), size: Math.round(50 * U), color: '#ffffff', box: S.color, pad: 14 * U, enter: { type: 'pop', at: 0.05, dur: 0.3 } });
    const hText = wrapHead(headline, (land ? 20 : 16) + (lang === 'hi' ? 6 : 0)), hLines = hText.split('\n').length, hs = Math.round((land ? 70 : 80) * U);
    const hy = card.y - (fact ? cardH * 0.08 : 0);
    L.push({ id: uid(), kind: 'text', role: 'headline', text: hText, x: Math.round(card.x), y: Math.round(hy + (hLines - 1) * hs * 0.3), size: hs, color: '#ffffff', outline: 3 * U, outlineColor: '#0b1020', enter: { type: 'slide-up', at: 0.1, dur: 0.4 } });
    if (fact) L.push({ id: uid(), kind: 'text', text: fact.text, x: Math.round(card.x), y: Math.round(card.y + cardH * 0.3), size: Math.round(66 * U), color: '#101012', box: '#ffce00', pad: 16 * U, enter: { type: 'pop', at: factWord ? { word: factWord, nth: 0, offset: -0.08 } : 0.5, dur: 0.35 }, sfx: 'pop' });
    const pic = l.drawing ? { name: l.drawing, word: null } : (opts.library ? libraryPicture(text, opts.library, opts.mainPicture) : null) || (opts.mainPicture ? { name: opts.mainPicture, word: null, main: true } : null);
    if (pic) {
      // big picture in the card: headline moves to the top, the fact badge sits at the bottom corner
      const hd = L.find((x) => x.role === 'headline'); hd.y = Math.round(card.y - cardH * 0.25); hd.size = Math.round(hs * 0.82);
      const pw = Math.round(card.w * (land ? 0.52 : 0.46));
      L.push({ id: uid(), kind: 'svg', svg: pic.name, x: Math.round(card.x), y: Math.round(card.y + cardH * 0.14), w: pw, enter: { type: pic.main ? 'fade' : 'pop', at: 0.2, dur: 0.4 }, loop: { type: 'bob', amp: 4 * U, period: 3.2 }, sfx: pic.main ? undefined : 'pop', ...(l.aiDrawn ? { aiDrawn: true, subject: l.picture || '' } : {}), name: pic.main ? 'main character' : 'picture' });
      const fb = L.find((x) => x.box === '#ffce00'); if (fb) { fb.x = Math.round(card.x + card.w * 0.27); fb.y = Math.round(card.y + cardH * 0.36); fb.size = Math.round(54 * U); }
    }
    if (icon && !pic) L.push({ id: uid(), kind: 'svg', svg: 'st-ic-' + icon.icon, x: Math.round(card.x + card.w / 2 - card.w * 0.12), y: Math.round(card.y - cardH / 2 + card.w * 0.1), w: Math.round(card.w * 0.18), enter: { type: 'pop', at: icon.sync && icon.word ? { word: icon.word, nth: 0, offset: -0.1 } : 0.35, dur: 0.35 }, sfx: 'tick' });
    const words = Math.max(3, String(l.narration || '').split(/\s+/).length) * (lang === 'hi' ? 1.15 : 1);
    const dur = opts.length ? Math.max(1.5, +(opts.length * words / totalWords).toFixed(2)) : Math.max(2, +(words * 0.42).toFixed(2));
    return { id: uid('s'), label: S.name, speaker: sp, headline, narration: l.narration || '', duration: dur, transition: i ? 'cut' : null, camera: { type: 'drift' },
      background: { type: 'gradient', from: lighten(pal[0], 0.03), to: pal[1] }, layers: L, keywords: [...(icon?.sync ? [icon.word] : []), ...(fact ? [factWord] : [])].filter(Boolean), fact: fact?.text || '', icon: icon?.icon || '' };
  });
  return defaults({ title: opts.title || 'Untitled', template: 'dialogue', mainPicture: opts.mainPicture || null, mainCharacter: opts.mainCharacter || null, language: lang, voice: opts.voice || SP[0].voice, speed: opts.speed, video: { width: W, height: H, fps: opts.fps || 30 },
    timing: opts.timing || 'narration', music: opts.music || 'pad', background: { type: 'gradient', from: pal[0], to: pal[1] }, captions: { on: opts.timing !== 'manual', y: capY }, speakers: SP, targetLength: opts.length || null, scenes });
}
