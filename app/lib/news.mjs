// Hindi news track: government schemes and job notifications, rendered by the studio explainer.
// A news Short may go public automatically only when newsGate() passes; otherwise it is uploaded unlisted.
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync } from 'node:fs';
import { spawnSync, execFileSync } from 'node:child_process';
import path from 'node:path';
import { now } from './db.mjs';
import { getTopic, transition } from './topics.mjs';
import { latestPassedRun, localDate } from './research.mjs';
import { isAuthoritative } from './verify.mjs';
import { explainerLayout } from '../studio/lib/autolayout.mjs';

export const NEWS_CATEGORY = 'Govt schemes and jobs';
export const NEWS_KINDS = { scheme: { maxAgeDays: 45, label: 'सरकारी योजना' }, job: { maxAgeDays: 21, label: 'सरकारी नौकरी' } };
export const NEWS_STYLES = ['card', 'paper', 'bold'];
const MIN_DEADLINE_DAYS = 2;
const BANNED_HI = [/गारंटी/, /पक्की\s*नौकरी/, /100\s*%|१००\s*%/, /सबको\s+मिलेगा/, /बिना\s+परीक्षा/, /चमत्कार/, /\bguarantee/i, /\bshocking\b/i, /\bsecret\b/i];

const DEV = '०१२३४५६७८९';
const ascii = (s) => String(s ?? '').replace(/[०-९]/g, (d) => String(DEV.indexOf(d)));
const END = '(?![\\p{L}\\p{M}])';
const MULT = [[new RegExp('^(लाख|lakhs?|lac)' + END, 'iu'), 1e5], [new RegExp('^(करोड़|करोड|crores?)' + END, 'iu'), 1e7], [new RegExp('^(हज़ार|हजार|thousand)' + END, 'iu'), 1e3]];

// Numbers in text, Indian grouping allowed ("2,00,000"); "2 लाख" also counts as 200000.
export function newsNumbers(text, { listMarkers = true } = {}) {
  let t = ascii(text);
  if (listMarkers) t = t.split('\n').map((l) => l.replace(/^\s*\d+[.)]\s+/, '')).join('\n');
  const out = [];
  for (const m of t.matchAll(/\d+(?:,\d+)*(?:\.\d+)?/g)) {
    const n = parseFloat(m[0].replace(/,/g, ''));
    const after = t.slice(m.index + m[0].length).replace(/^\s+/, '');
    const mult = MULT.find(([re]) => re.test(after));
    out.push({ n, alt: mult ? n * mult[1] : null, raw: m[0] });
  }
  return out;
}

const dayMs = 864e5;
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !Number.isNaN(Date.parse(s));
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / dayMs);
export const devanagariShare = (text) => {
  const letters = [...String(text)].filter((c) => /\p{L}/u.test(c));
  return letters.length ? letters.filter((c) => /[\u0900-\u097f]/.test(c)).length / letters.length : 0;
};
const scriptText = (script) => [script.title, ...(script.lines || []).flatMap((l) => [l.narration, l.headline, l.fact, l.label])].filter(Boolean).join('\n');

// Date checks alone, so a queued Short can be checked again on the day it is scheduled.
export function newsDateChecks(news, today) {
  const checks = [];
  const kind = NEWS_KINDS[news?.kind];
  const age = isDate(news?.published) ? daysBetween(news.published, today) : null;
  checks.push({ name: 'fresh', ok: !!kind && age != null && age >= -1 && age <= kind.maxAgeDays,
    detail: age == null ? 'news.published must be YYYY-MM-DD' : `published ${news.published}, ${age} day(s) ago (limit ${kind?.maxAgeDays ?? '?'})` });
  if (news?.kind === 'job' || news?.deadline) {
    const left = isDate(news?.deadline) ? daysBetween(today, news.deadline) : null;
    checks.push({ name: 'deadline', ok: left != null && left >= MIN_DEADLINE_DAYS,
      detail: left == null ? 'a job notification needs news.deadline (last date to apply), YYYY-MM-DD' : `last date ${news.deadline}, ${left} day(s) left (need ${MIN_DEADLINE_DAYS}+)` });
  }
  return checks;
}

// Full gate. research: the research file (with its news block); data: latestPassedRun(); script: the Hindi script.
export function newsGate({ research, data, script, auth, today = localDate() }) {
  const news = research?.news || {};
  const checks = [];
  const add = (name, ok, detail) => checks.push({ name, ok: !!ok, detail });
  add('kind', NEWS_KINDS[news.kind], `news.kind is "${news.kind}" (scheme or job)`);
  const src = (research?.sources || []).find((s) => s.ref === news.primarySource);
  add('official-source', src && src.type === 'government' && isAuthoritative(src.url, auth),
    src ? `${src.publisher}: ${src.url}` : 'news.primarySource must name a source ref such as S1');
  const used = new Set((data?.claims || []).filter((c) => c.status === 'supported').flatMap((c) => c.evidence.map((e) => e.source)));
  add('primary-source-used', src && used.has(src.ref), 'at least one supported claim must quote the official primary source');
  checks.push(...newsDateChecks(news, today));

  const lines = Array.isArray(script?.lines) ? script.lines : [];
  add('scene-count', lines.length >= 5 && lines.length <= 9, `${lines.length} scenes (5 to 9)`);
  const narr = lines.map((l) => String(l.narration || '').trim());
  const words = narr.join(' ').split(/\s+/).filter(Boolean).length;
  add('length', words >= 40 && words <= 150, `${words} spoken words (40 to 150, about 20 to 55 seconds)`);
  const long = narr.map((t, i) => [i + 1, t.split(/\s+/).length]).filter(([, n]) => n > 32);
  add('sentence-length', !long.length, long.length ? `scene(s) ${long.map(([i, n]) => `${i} (${n} words)`).join(', ')} too long (max 32 words)` : 'ok');
  const share = devanagariShare(narr.join(' '));
  add('hindi', share >= 0.6, `${Math.round(share * 100)}% Devanagari letters in the narration (need 60%)`);
  add('title', script?.title && script.title.length <= 95 && !/[<>]/.test(script.title), `title "${script?.title || ''}" (max 95 characters, no < or >)`);
  add('official-site-line', narr.some((t) => /आधिकारिक|official/i.test(t)), 'one scene must tell viewers to apply or check only on the official website');
  const banned = BANNED_HI.filter((re) => re.test(scriptText(script)));
  add('no-hype', !banned.length, banned.length ? `misleading wording: ${banned.map((r) => r.source).join(', ')}` : 'ok');

  // Every number shown or spoken must appear in a quote or paraphrase from an authoritative source.
  const evidence = (data?.claims || []).filter((c) => c.status === 'supported').flatMap((c) => c.evidence.filter((e) => e.authoritative)).map((e) => `${e.quote || ''} ${e.paraphrase || ''}`).join('\n');
  const pool = new Set(newsNumbers(evidence, { listMarkers: false }).flatMap((x) => [x.n, x.alt]).filter((x) => x != null));
  const missing = [...new Set(newsNumbers(scriptText(script)).filter((x) => !pool.has(x.n) && !(x.alt != null && pool.has(x.alt))).map((x) => x.raw))];
  add('numbers-sourced', !missing.length, missing.length ? `not found in official evidence: ${missing.join(', ')}` : 'every number appears in official evidence');

  const failed = checks.filter((c) => !c.ok);
  return { status: failed.length ? 'FAIL' : 'PASS', checkedAt: new Date().toISOString(), today, kind: news.kind, news, checks, reasons: failed.map((c) => `${c.name}: ${c.detail}`) };
}

// Picks the look for the next news Short so consecutive ones differ.
export function nextStyle(db) {
  const n = db.prepare(`SELECT count(*) n FROM topics t JOIN categories c ON c.id=t.category_id WHERE c.name=? AND t.output_dir IS NOT NULL AND t.output_dir != ''`).get(NEWS_CATEGORY).n;
  return NEWS_STYLES[n % NEWS_STYLES.length];
}

function probe(file) {
  const j = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height,channels', '-of', 'json', file]).toString());
  const v = j.streams.find((s) => s.codec_type === 'video'), a = j.streams.find((s) => s.codec_type === 'audio');
  let mean = null;
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-vn', '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' });
  const m = /mean_volume:\s*(-?[\d.]+) dB/.exec(r.stderr || ''); if (m) mean = Number(m[1]);
  return { width: v?.width, height: v?.height, duration: Number(j.format.duration), audioChannels: a?.channels || 0, meanVolumeDb: mean };
}

export function newsQc(file, result = {}) {
  const p = probe(file), issues = [];
  if (p.width !== 1080 || p.height !== 1920) issues.push(`video is ${p.width}x${p.height}, not 1080x1920`);
  if (!(p.duration >= 15 && p.duration <= 60)) issues.push(`duration ${p.duration.toFixed(1)}s outside 15-60s`);
  if (!p.audioChannels) issues.push('no audio stream');
  if (p.meanVolumeDb == null || p.meanVolumeDb < -35) issues.push(`audio too quiet (mean ${p.meanVolumeDb} dB)`);
  const warn = (result.warnings || []).filter((w) => /boxes|does not speak|not found|missing/i.test(w));
  issues.push(...warn.map((w) => `renderer: ${w}`));
  return { status: issues.length ? 'FAIL' : 'PASS', checks: p, issues, warnings: result.warnings || [] };
}

// mm news <id> <script.json>: gate, studio render, QC, review files, and AWAITING_APPROVAL.
// A gate FAIL still renders (it can go out unlisted); a QC FAIL leaves the topic VERIFIED.
export function produceNews(db, topicId, scriptFile, { root, auth, actor = 'producer', style = null, quality = 'final', date = localDate(), voice = 'piper:hi_IN-rohan-medium', speed = 1.1, renderFn = null } = {}) {
  const topic = getTopic(db, topicId);
  if (topic.category !== NEWS_CATEGORY) throw new Error(`Topic ${topicId} is in "${topic.category}", not "${NEWS_CATEGORY}"`);
  if (topic.status !== 'VERIFIED') throw new Error(`Topic ${topicId} is ${topic.status}; it must be VERIFIED (mm submit) first`);
  const data = latestPassedRun(db, topic.id);
  const research = JSON.parse(readFileSync(path.isAbsolute(data.run.file) ? data.run.file : path.join(root, data.run.file), 'utf8'));
  const script = JSON.parse(readFileSync(scriptFile, 'utf8'));
  const gate = newsGate({ research, data, script, auth });
  const kind = NEWS_KINDS[research.news?.kind] || NEWS_KINDS.scheme;
  const official = (research.sources || []).find((s) => s.ref === research.news?.primarySource);
  const sources = [...new Set([official?.url, ...data.sources.filter((s) => s.authoritative).map((s) => s.url)].filter(Boolean))];
  const disclaimer = 'यह चैनल सरकारी नहीं है। जानकारी आधिकारिक स्रोतों से ली गई है; आवेदन से पहले आधिकारिक वेबसाइट पर नियम और अंतिम तिथि ज़रूर जाँचें। कोई भी फ़ीस केवल आधिकारिक वेबसाइट पर ही भरें।';
  const video = {
    title: script.title, description: [script.description || '', disclaimer].filter(Boolean).join('\n\n'), sources, language: 'hi',
    news: { ...research.news, official: official?.url || null }, lines: script.lines,
    tags: script.tags || [], research: { topicId: topic.id, runId: data.run.id },
  };
  let name = `${date}-${topic.slug}.json`, n = 2;
  while (existsSync(path.join(root, name)) || existsSync(path.join(root, 'output', name.slice(0, -5) + '-hi'))) name = `${date}-${topic.slug}-${n++}.json`;
  const outRel = path.join('output', name.slice(0, -5) + '-hi'), out = path.join(root, outRel);
  mkdirSync(out, { recursive: true });
  const chosen = NEWS_STYLES.includes(style) ? style : nextStyle(db);
  const project = explainerLayout({ lines: script.lines, language: 'hi', width: 1080, height: 1920, voice, speed, style: chosen, seed: topic.id,
    series: kind.label, title: script.title, timing: 'narration', music: 'pad' });
  project.watermark = { ...project.watermark, on: false }; // the series chip sits where the logo would
  const projectFile = path.join(out, 'project.json');
  writeFileSync(projectFile, JSON.stringify(project, null, 1) + '\n');
  writeFileSync(path.join(out, 'news-gate.json'), JSON.stringify(gate, null, 2) + '\n');

  const run = renderFn || ((proj, dir) => {
    const r = spawnSync(process.execPath, [path.join(root, 'studio', 'render-studio.mjs'), proj, '--quality', quality, '--out', dir], { cwd: root, encoding: 'utf8', maxBuffer: 64e6 });
    const line = (r.stdout || '').split('\n').find((l) => l.startsWith('RESULT '));
    if (r.status !== 0 || !line) throw new Error(`studio render failed: ${String(r.stderr || r.stdout).trim().split('\n').slice(-3).join(' ')}`);
    return JSON.parse(line.slice(7));
  });
  const result = run(projectFile, out);
  const mp4 = path.join(out, 'video.mp4');
  if (!existsSync(mp4)) throw new Error('render produced no video; topic stays VERIFIED');
  renameSync(mp4, path.join(out, 'short.mp4'));
  const qc = newsQc(path.join(out, 'short.mp4'), result);
  writeFileSync(path.join(out, 'qc-report.json'), JSON.stringify(qc, null, 2) + '\n');
  const lic = JSON.parse(readFileSync(path.join(root, 'assets', 'v3', 'LICENSES.json'), 'utf8'));
  const licenses = {};
  for (const a of result.assets || []) { const k = Object.keys(lic).find((x) => x === a || x.endsWith('/' + a + '.svg') || x.endsWith('/' + a)); if (k) licenses[k] = lic[k]; }
  licenses['generated:voice'] = { provider: voice, license: voice.startsWith('piper:') ? 'IIT Madras IndicTTS licence (royalty-free; notice kept in models/piper/MODEL_CARD.txt)' : 'see studio/README.md', attribution: '' };
  writeFileSync(path.join(out, 'licenses.json'), JSON.stringify(licenses, null, 1) + '\n');
  const body = JSON.stringify(video, null, 1) + '\n';
  writeFileSync(path.join(out, 'review.json'), body);
  if (qc.status !== 'PASS') throw new Error(`QC failed: ${qc.issues.join('; ')}. Topic stays VERIFIED; files in ${outRel}`);
  writeFileSync(path.join(root, name), body, { flag: 'wx' });
  db.prepare('UPDATE topics SET video_json=?, output_dir=?, updated_at=? WHERE id=?').run(name, outRel, now(), topic.id);
  transition(db, topic.id, 'SCRIPT_READY', { actor, note: `news script ${name} (gate ${gate.status})` });
  transition(db, topic.id, 'RENDERED', { actor, note: `${outRel} ${qc.checks.duration.toFixed(1)}s, look ${chosen}` });
  transition(db, topic.id, 'AWAITING_APPROVAL', { actor, note: gate.status === 'PASS' ? 'news gate passed: may be scheduled public' : `news gate FAILED (unlisted only): ${gate.reasons.join(' | ')}` });
  return { outRel, gate, qc, style: chosen, file: name };
}

// Re-checks a rendered news Short at queue time: gate file passed and its dates still hold today.
export function newsPublicOk(dir, today = localDate()) {
  const f = path.join(dir, 'news-gate.json');
  if (!existsSync(f)) return { ok: false, reasons: ['no news-gate.json'] };
  const g = JSON.parse(readFileSync(f, 'utf8'));
  if (g.status !== 'PASS') return { ok: false, reasons: g.reasons || ['news gate failed'] };
  const again = newsDateChecks(g.news, today).filter((c) => !c.ok);
  return { ok: !again.length, reasons: again.map((c) => `${c.name}: ${c.detail}`), published: g.news?.published, kind: g.kind };
}
