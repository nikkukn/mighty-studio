// Topic records: creation with duplicate detection, scoring, status workflow, selection, reviews.
import { CATEGORIES, CRITERIA, WEIGHTS, STATUSES, TRANSITIONS, HUMAN_ONLY,
  DUPLICATE_THRESHOLD, SIMILAR_THRESHOLD, SEMANTIC_DUPLICATE } from './constants.mjs';
import { normalizeTitle, lexicalSimilarity, cosine } from './similarity.mjs';
import { detectFlags } from './risk.mjs';
import { now, tx } from './db.mjs';

export function scoreOf(r) {
  let s = 0;
  for (const c of CRITERIA) {
    const v = r[c];
    if (!Number.isInteger(v) || v < 1 || v > 5) throw new Error(`${c} must be an integer 1-5`);
    s += WEIGHTS[c] * ((v - 1) / 4) * 100;
  }
  return Math.round(s);
}

export function slugify(t) {
  return String(t).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60).replace(/-$/, '');
}

export function categoryId(db, name) {
  const row = db.prepare('SELECT id FROM categories WHERE lower(name)=lower(?)').get(name);
  if (!row) throw new Error(`Unknown category "${name}". Use one of: ${CATEGORIES.map((c) => c.name).join(', ')}`);
  return row.id;
}

// Compares a candidate title with every stored topic (rejected ones included, so ideas are not repeated).
export async function findSimilar(db, title, { embed = null, limit = 5 } = {}) {
  const rows = db.prepare('SELECT id, title, status FROM topics').all();
  const norm = normalizeTitle(title);
  let candVec = null;
  if (embed) { try { candVec = await embed(title); } catch { candVec = null; } }
  const out = [];
  for (const r of rows) {
    const lexical = lexicalSimilarity(title, r.title);
    let semantic = null;
    if (candVec) { try { semantic = Math.round(cosine(candVec, await embed(r.title)) * 1000) / 1000; } catch { semantic = null; } }
    const exact = normalizeTitle(r.title) === norm;
    const duplicate = exact || lexical >= DUPLICATE_THRESHOLD || (semantic != null && semantic >= SEMANTIC_DUPLICATE);
    if (duplicate || lexical >= SIMILAR_THRESHOLD || (semantic != null && semantic >= 0.8)) {
      out.push({ id: r.id, title: r.title, status: r.status, lexical, semantic, exact, duplicate });
    }
  }
  out.sort((a, b) => Number(b.duplicate) - Number(a.duplicate) || (b.semantic ?? b.lexical) - (a.semantic ?? a.lexical));
  return out.slice(0, limit);
}

export async function addTopic(db, t, { embed = null } = {}) {
  const title = String(t.title || '').trim();
  if (title.length < 8) throw new Error('Title too short');
  const ratings = Object.fromEntries(CRITERIA.map((c, i) => [c, t.ratings?.[c] ?? t.ratings?.[i]]));
  const score = scoreOf(ratings);
  const catId = categoryId(db, t.category);
  const similar = await findSimilar(db, title, { embed });
  const dup = similar.find((s) => s.duplicate);
  if (dup) return { added: false, duplicateOf: dup, similar };
  const flags = detectFlags({ title, angle: t.angle, category: t.category, declared: t.flags || [] });
  let slug = slugify(title), n = 2;
  while (db.prepare('SELECT 1 FROM topics WHERE slug=?').get(slug)) slug = `${slugify(title)}-${n++}`;
  const ts = now();
  const id = tx(db, () => {
    const r = db.prepare(`INSERT INTO topics(slug,title,norm_title,category_id,angle,relevance,curiosity,usefulness,
      evidence,visual,score,status,risk_flags,origin,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,'DISCOVERED',?,?,?,?)`).run(slug, title, normalizeTitle(title), catId,
      t.angle || '', ratings.relevance, ratings.curiosity, ratings.usefulness, ratings.evidence, ratings.visual,
      score, flags.join(','), t.origin || 'manual', ts, ts);
    const tid = Number(r.lastInsertRowid);
    db.prepare('INSERT INTO topic_events(topic_id,from_status,to_status,actor,note,at) VALUES (?,?,?,?,?,?)')
      .run(tid, null, 'DISCOVERED', t.origin || 'manual', 'created', ts);
    return tid;
  });
  return { added: true, id, score, flags, similar };
}

const SELECT = `SELECT t.*, c.name AS category FROM topics t JOIN categories c ON c.id=t.category_id`;
const flagsOf = (t) => (t.risk_flags ? t.risk_flags.split(',') : []);

export function getTopic(db, id) {
  const t = db.prepare(`${SELECT} WHERE t.id=?`).get(Number(id));
  if (!t) throw new Error(`No topic ${id}`);
  return { ...t, flags: flagsOf(t) };
}

export function listTopics(db, { status, category, flagged, limit = 200 } = {}) {
  const where = [], args = [];
  if (status) { if (!STATUSES.includes(status)) throw new Error('Unknown status ' + status); where.push('t.status=?'); args.push(status); }
  if (category) { where.push('c.id=?'); args.push(categoryId(db, category)); }
  if (flagged === true) where.push("t.risk_flags<>''");
  if (flagged === false) where.push("t.risk_flags=''");
  const sql = `${SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY t.score DESC, t.id ASC LIMIT ?`;
  return db.prepare(sql).all(...args, Number(limit)).map((t) => ({ ...t, flags: flagsOf(t) }));
}

export function hasReview(db, id, stage) {
  return !!db.prepare("SELECT 1 FROM reviews WHERE topic_id=? AND stage=? AND decision='approved'").get(Number(id), stage);
}

// Eligible for automated research: DISCOVERED, and either unflagged or cleared by a qualified human.
export function eligibleTopics(db, limit = 10) {
  const where = `WHERE t.status='DISCOVERED' AND (t.risk_flags='' OR EXISTS (
      SELECT 1 FROM reviews r WHERE r.topic_id=t.id AND r.stage='topic' AND r.decision='approved'))`;
  let rows;
  try {
    // Real channel performance nudges the order: category_boost is a bounded -10..+10 from YouTube Analytics.
    rows = db.prepare(`SELECT t.*, c.name AS category, COALESCE(b.boost, 0) AS perf_boost FROM topics t JOIN categories c ON c.id=t.category_id
      LEFT JOIN category_boost b ON b.category_id=t.category_id ${where}
      ORDER BY t.score + COALESCE(b.boost, 0) DESC, t.id ASC LIMIT ?`).all(Number(limit));
  } catch {
    rows = db.prepare(`${SELECT} ${where} ORDER BY t.score DESC, t.id ASC LIMIT ?`).all(Number(limit));
  }
  return rows.map((t) => ({ ...t, flags: flagsOf(t) }));
}

// The owner's standing authorization for automatic publishing (set by `publisher.mjs enable --confirm`).
export function autoPublishAuthorized(db) {
  try { return !!db.prepare("SELECT value FROM meta WHERE key='auto_publish_authorization'").get(); } catch { return false; }
}

export function transition(db, id, to, { actor = 'system', note = '', human = false, autoPublish = false } = {}) {
  const t = getTopic(db, id);
  if (!STATUSES.includes(to)) throw new Error('Unknown status ' + to);
  if (!TRANSITIONS[t.status].includes(to)) throw new Error(`Cannot move topic ${id} from ${t.status} to ${to}`);
  const standing = autoPublish && to === 'PUBLISHED' && autoPublishAuthorized(db);
  if (HUMAN_ONLY.has(`${t.status}>${to}`) && !human && !standing) throw new Error(`${t.status} -> ${to} must be done by a human (use --confirm)`);
  if (to === 'PUBLISHED' && t.flags.length && !hasReview(db, id, 'content')) {
    throw new Error(`Topic ${id} is flagged (${t.flags.join(', ')}); a qualified content review is required before PUBLISHED`);
  }
  const ts = now();
  tx(db, () => {
    db.prepare('UPDATE topics SET status=?, updated_at=? WHERE id=?').run(to, ts, t.id);
    db.prepare('INSERT INTO topic_events(topic_id,from_status,to_status,actor,note,at) VALUES (?,?,?,?,?,?)')
      .run(t.id, t.status, to, actor, note, ts);
  });
  return getTopic(db, id);
}

export function selectTopic(db, id, { actor = 'system', force = false } = {}) {
  const t = getTopic(db, id);
  if (t.status !== 'DISCOVERED') throw new Error(`Topic ${id} is ${t.status}, not DISCOVERED`);
  if (t.flags.length && !hasReview(db, id, 'topic') && !force) {
    throw new Error(`Topic ${id} is flagged (${t.flags.join(', ')}). A qualified reviewer must approve it first (mm review ${id} --stage topic ...), or a human can use --force.`);
  }
  return transition(db, id, 'RESEARCHING', { actor, note: force ? 'selected (forced by human)' : 'selected' });
}

export function selectNext(db, { actor = 'system' } = {}) {
  const busy = db.prepare("SELECT id FROM topics WHERE status='RESEARCHING'").get();
  if (busy) return { topic: getTopic(db, busy.id), resumed: true };
  const [top] = eligibleTopics(db, 1);
  if (!top) return { topic: null };
  return { topic: selectTopic(db, top.id, { actor }), resumed: false };
}

export function addReview(db, id, { stage, reviewer, qualification, decision, note = '' }) {
  const t = getTopic(db, id);
  if (!['topic', 'content'].includes(stage)) throw new Error('stage must be topic or content');
  if (!['approved', 'rejected'].includes(decision)) throw new Error('decision must be approved or rejected');
  if (!reviewer?.trim() || !qualification?.trim()) throw new Error('reviewer name and qualification are required');
  db.prepare('INSERT INTO reviews(topic_id,stage,reviewer,qualification,decision,note,at) VALUES (?,?,?,?,?,?,?)')
    .run(t.id, stage, reviewer.trim(), qualification.trim(), decision, note, now());
  if (decision === 'rejected' && t.status !== 'REJECTED' && t.status !== 'PUBLISHED') {
    transition(db, id, 'REJECTED', { actor: `review:${reviewer}`, note: `review rejected: ${note}` });
  }
  return getTopic(db, id);
}

export function progress(db) {
  const byStatus = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  for (const r of db.prepare('SELECT status, count(*) n FROM topics GROUP BY status').all()) byStatus[r.status] = r.n;
  const byCategory = db.prepare(`SELECT c.name category, count(t.id) total,
      sum(t.status='DISCOVERED') discovered, sum(t.status IN ('RESEARCHING','VERIFIED','SCRIPT_READY','RENDERED','AWAITING_APPROVAL')) in_progress,
      sum(t.status='PUBLISHED') published, sum(t.status='REJECTED') rejected, sum(t.risk_flags<>'') flagged,
      round(avg(t.score)) avg_score
    FROM categories c LEFT JOIN topics t ON t.category_id=c.id GROUP BY c.id ORDER BY c.id`).all();
  const recent = db.prepare(`SELECT e.at, e.topic_id, t.title, e.from_status, e.to_status, e.actor, e.note
    FROM topic_events e JOIN topics t ON t.id=e.topic_id ORDER BY e.id DESC LIMIT 10`).all();
  const flagged = db.prepare("SELECT count(*) n FROM topics WHERE risk_flags<>''").get().n;
  const total = db.prepare('SELECT count(*) n FROM topics').get().n;
  return { total, flagged, byStatus, byCategory, recent };
}

export function history(db, id) {
  return db.prepare('SELECT at, from_status, to_status, actor, note FROM topic_events WHERE topic_id=? ORDER BY id').all(Number(id));
}
