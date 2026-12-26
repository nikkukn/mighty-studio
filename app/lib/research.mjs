// Stores research runs, attaches scripts, exports render-v2 JSON, and records renders.
import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { spawnSync, execFileSync } from 'node:child_process';
import path from 'node:path';
import { now, tx } from './db.mjs';
import { getTopic, transition } from './topics.mjs';
import { checkResearch, lintScript } from './verify.mjs';
import { validateVideo } from './schema.mjs';

export function researchTemplate(topic, today = new Date().toISOString().slice(0, 10)) {
  return {
    topicId: topic.id,
    topicTitle: topic.title,
    researcher: 'claude-research-task',
    researchedAt: new Date().toISOString(),
    verdict: 'verified | insufficient | conflicting',
    sources: [{ ref: 'S1', url: 'https://...', title: '', publisher: '', type: 'government', accessed: today }],
    claims: [{ ref: 'C1', text: '', kind: 'fact', status: 'supported', caveats: '',
      evidence: [{ source: 'S1', section: '', quote: 'exact words from the page, max 30', paraphrase: '' }] }],
    hook: { text: '', basedOn: ['C1'], justification: '' },
    notes: '',
  };
}

// Validates and stores a research file. Moves the topic to VERIFIED, REJECTED, or leaves it RESEARCHING.
export function submitResearch(db, topicId, file, { auth, actor = 'research-task' } = {}) {
  const topic = getTopic(db, topicId);
  if (topic.status !== 'RESEARCHING') throw new Error(`Topic ${topicId} is ${topic.status}; select it first (it must be RESEARCHING)`);
  let r;
  try { r = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { throw new Error(`Cannot read research file: ${e.message}`); }
  const res = checkResearch(r, topic, { auth });
  const passed = res.issues.length === 0 && r.verdict === 'verified';
  const ts = now();
  const runId = tx(db, () => {
    const run = db.prepare(`INSERT INTO research_runs(topic_id,file,researcher,researched_at,verdict,passed,hook,issues,warnings,submitted_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).run(topic.id, file, r.researcher || '', r.researchedAt || '', String(r.verdict || ''),
      passed ? 1 : 0, r.hook?.text || '', JSON.stringify(res.issues), JSON.stringify(res.warnings), ts);
    const rid = Number(run.lastInsertRowid);
    if (res.issues.length) return rid; // malformed runs are logged but their contents are not stored
    const srcIds = new Map();
    for (const s of res.sources) {
      const x = db.prepare('INSERT INTO sources(run_id,ref,url,host,title,publisher,type,accessed,authoritative) VALUES (?,?,?,?,?,?,?,?,?)')
        .run(rid, s.ref, s.url, s.host, s.title || '', s.publisher, s.type, s.accessed, s.authoritative ? 1 : 0);
      srcIds.set(s.ref, Number(x.lastInsertRowid));
    }
    for (const c of r.claims) {
      const x = db.prepare('INSERT INTO claims(run_id,ref,text,kind,status,caveats) VALUES (?,?,?,?,?,?)')
        .run(rid, c.ref, c.text, c.kind, c.status, c.caveats || '');
      for (const e of c.evidence || []) {
        if (!srcIds.has(e.source)) continue;
        db.prepare('INSERT INTO evidence(claim_id,source_id,section,quote,paraphrase) VALUES (?,?,?,?,?)')
          .run(Number(x.lastInsertRowid), srcIds.get(e.source), e.section || '', e.quote || '', e.paraphrase || '');
      }
    }
    return rid;
  });
  let outcome = 'needs-fixes';
  if (passed) { transition(db, topic.id, 'VERIFIED', { actor, note: `research run ${runId} passed all gates` }); outcome = 'verified'; }
  else if (!res.issues.length && ['insufficient', 'conflicting'].includes(r.verdict)) {
    transition(db, topic.id, 'REJECTED', { actor, note: `research ${r.verdict}: ${r.notes || 'no notes'}` });
    outcome = 'rejected';
  }
  return { runId, outcome, ...res };
}

export function latestPassedRun(db, topicId) {
  const run = db.prepare('SELECT * FROM research_runs WHERE topic_id=? AND passed=1 ORDER BY id DESC LIMIT 1').get(Number(topicId));
  if (!run) return null;
  const sources = db.prepare('SELECT * FROM sources WHERE run_id=? ORDER BY id').all(run.id);
  const claims = db.prepare('SELECT * FROM claims WHERE run_id=? ORDER BY id').all(run.id).map((c) => ({
    ...c,
    evidence: db.prepare(`SELECT e.*, s.ref AS source, s.url, s.accessed, s.authoritative FROM evidence e
      JOIN sources s ON s.id=e.source_id WHERE e.claim_id=? ORDER BY e.id`).all(c.id),
  }));
  return { run, sources, claims };
}

// Builds the render-v2 JSON: sources and per-claim checks come only from the verified research run.
export function buildVideoJson(db, topicId, draft) {
  const data = latestPassedRun(db, topicId);
  if (!data) throw new Error(`Topic ${topicId} has no verified research run`);
  const used = new Map();
  const checks = [];
  for (const c of data.claims) {
    if (c.status !== 'supported') continue;
    if (c.kind === 'illustrative') { checks.push(`Illustrative example (fictional figures): ${c.text}`); continue; }
    const ev = c.evidence.filter((e) => e.authoritative);
    for (const e of ev) used.set(e.url, true);
    const parts = ev.map((e) => `${e.url} (${e.section || 'section not given'}): ${e.paraphrase || '"' + e.quote + '"'} Accessed ${e.accessed}.`);
    checks.push(`Claim ${c.ref} (${c.kind}): ${c.text} Evidence: ${parts.join(' | ')}${c.caveats ? ' Caveat: ' + c.caveats : ''}`);
  }
  return {
    title: draft.title,
    description: draft.description,
    sources: [...used.keys()],
    checks,
    scenes: draft.scenes,
    visuals: draft.visuals || [],
    ...(draft.v3 ? { v3: draft.v3 } : {}), // storyboard for render-v3; ignored by render-v2
    research: { topicId: Number(topicId), runId: data.run.id, hook: data.run.hook },
  };
}

// Local calendar date (MM_TZ, e.g. Asia/Kolkata, else the system time zone) for file names.
export const localDate = (tz = process.env.MM_TZ || Intl.DateTimeFormat().resolvedOptions().timeZone) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

export function attachScript(db, topicId, draftFile, { root, actor = 'research-task', date = localDate() } = {}) {
  const topic = getTopic(db, topicId);
  if (topic.status !== 'VERIFIED') throw new Error(`Topic ${topicId} is ${topic.status}; only VERIFIED topics can get a script`);
  const draft = JSON.parse(readFileSync(draftFile, 'utf8'));
  const data = latestPassedRun(db, topicId);
  const lint = lintScript(draft, data.claims, topic);
  const video = buildVideoJson(db, topicId, draft);
  let name = `${date}-${topic.slug}.json`, n = 2;
  while (existsSync(path.join(root, name))) name = `${date}-${topic.slug}-${n++}.json`;
  const schemaErrors = validateVideo(video, name);
  const issues = [...lint.issues, ...schemaErrors];
  if (issues.length) return { ok: false, issues, warnings: lint.warnings };
  writeFileSync(path.join(root, name), JSON.stringify(video, null, 1) + '\n', { flag: 'wx' });
  db.prepare('UPDATE topics SET video_json=?, updated_at=? WHERE id=?').run(name, now(), topic.id);
  transition(db, topic.id, 'SCRIPT_READY', { actor, note: `script ${name}` });
  return { ok: true, file: name, warnings: lint.warnings };
}

// Runs render-v2.mjs (unchanged) and checks its output before moving the topic on.
export function renderTopic(db, topicId, { root, actor = 'research-task', engine = 'v2', existing = false } = {}) {
  const topic = getTopic(db, topicId);
  if (topic.status !== 'SCRIPT_READY' || !topic.video_json) throw new Error(`Topic ${topicId} is ${topic.status}; it must be SCRIPT_READY with a script`);
  if (!['v2', 'v3'].includes(engine)) throw new Error('engine must be v2 or v3');
  const outDir = path.join('output', topic.video_json.slice(0, -5) + '-' + engine);
  if (existing) {
    // Accept a render already made from this exact script (v3: only if its QC passed).
    const rv = path.join(root, outDir, 'review.json');
    if (!existsSync(rv) || readFileSync(rv, 'utf8') !== readFileSync(path.join(root, topic.video_json), 'utf8')) throw new Error(`${outDir} was not rendered from ${topic.video_json}`);
    if (engine === 'v3' && JSON.parse(readFileSync(path.join(root, outDir, 'qc-report.json'), 'utf8')).status !== 'PASS') throw new Error(`${outDir} did not pass QC`);
  } else {
    const r = spawnSync(process.execPath, [`render-${engine}.mjs`, topic.video_json], { cwd: root, stdio: 'inherit' });
    if (r.status !== 0) throw new Error(`render-${engine}.mjs failed with exit code ${r.status} (v3: 2 = quality control found issues); topic stays SCRIPT_READY`);
  }
  const qa = checkRender(path.join(root, outDir));
  if (qa.issues.length) throw new Error('Render QA failed: ' + qa.issues.join('; '));
  db.prepare('UPDATE topics SET output_dir=?, updated_at=? WHERE id=?').run(outDir, now(), topic.id);
  transition(db, topic.id, 'RENDERED', { actor, note: `${outDir} ${qa.summary}` });
  transition(db, topic.id, 'AWAITING_APPROVAL', { actor, note: 'render QA passed; waiting for human review and manual upload' });
  return { outDir, ...qa };
}

export function checkRender(dir) {
  const issues = [];
  const files = existsSync(dir) ? readdirSync(dir) : [];
  for (const f of ['short.mp4', 'captions.srt', 'metadata.txt', 'review.json']) if (!files.includes(f)) issues.push(`missing ${f}`);
  let summary = '';
  if (files.includes('short.mp4')) {
    const j = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height,channels',
      '-of', 'json', path.join(dir, 'short.mp4')]).toString());
    const v = j.streams.find((s) => s.codec_type === 'video'), a = j.streams.find((s) => s.codec_type === 'audio');
    if (!v || v.width !== 1080 || v.height !== 1920) issues.push('video is not 1080x1920');
    if (!a) issues.push('no audio stream');
    const d = Number(j.format.duration);
    if (!(d > 10 && d < 90)) issues.push(`duration ${d}s outside 10-90s`);
    summary = `${v?.width}x${v?.height}, ${d.toFixed(1)}s, audio ${a ? a.channels + 'ch' : 'none'}`;
  }
  return { issues, summary };
}
