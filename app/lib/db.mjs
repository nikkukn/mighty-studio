// SQLite storage using Node's built-in node:sqlite (no npm dependencies).
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CATEGORIES, STATUSES } from './constants.mjs';

// node:sqlite prints an ExperimentalWarning on some Node versions; hide only that one.
const emit = process.emitWarning;
process.emitWarning = function (w, ...a) {
  const type = typeof a[0] === 'string' ? a[0] : a[0]?.type;
  if (type === 'ExperimentalWarning' && /sqlite/i.test(String(w))) return;
  return emit.call(this, w, ...a);
};
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');

export const SCHEMA_VERSION = 1;
const statusList = STATUSES.map((s) => `'${s}'`).join(',');

const SCHEMA_V1 = `
CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  default_flags TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS topics (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  norm_title TEXT NOT NULL UNIQUE,
  category_id INTEGER NOT NULL REFERENCES categories(id),
  angle TEXT NOT NULL DEFAULT '',
  relevance INTEGER NOT NULL CHECK (relevance BETWEEN 1 AND 5),
  curiosity INTEGER NOT NULL CHECK (curiosity BETWEEN 1 AND 5),
  usefulness INTEGER NOT NULL CHECK (usefulness BETWEEN 1 AND 5),
  evidence INTEGER NOT NULL CHECK (evidence BETWEEN 1 AND 5),
  visual INTEGER NOT NULL CHECK (visual BETWEEN 1 AND 5),
  score INTEGER NOT NULL CHECK (score BETWEEN 0 AND 100),
  status TEXT NOT NULL DEFAULT 'DISCOVERED' CHECK (status IN (${statusList})),
  risk_flags TEXT NOT NULL DEFAULT '',
  origin TEXT NOT NULL DEFAULT 'manual',
  video_json TEXT,
  output_dir TEXT,
  published_url TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_topics_status_score ON topics(status, score DESC);
CREATE TABLE IF NOT EXISTS topic_events (
  id INTEGER PRIMARY KEY,
  topic_id INTEGER NOT NULL REFERENCES topics(id),
  from_status TEXT,
  to_status TEXT NOT NULL,
  actor TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS research_runs (
  id INTEGER PRIMARY KEY,
  topic_id INTEGER NOT NULL REFERENCES topics(id),
  file TEXT NOT NULL,
  researcher TEXT NOT NULL DEFAULT '',
  researched_at TEXT NOT NULL DEFAULT '',
  verdict TEXT NOT NULL,
  passed INTEGER NOT NULL CHECK (passed IN (0,1)),
  hook TEXT NOT NULL DEFAULT '',
  issues TEXT NOT NULL DEFAULT '[]',
  warnings TEXT NOT NULL DEFAULT '[]',
  submitted_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sources (
  id INTEGER PRIMARY KEY,
  run_id INTEGER NOT NULL REFERENCES research_runs(id),
  ref TEXT NOT NULL,
  url TEXT NOT NULL,
  host TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  publisher TEXT NOT NULL DEFAULT '',
  type TEXT NOT NULL,
  accessed TEXT NOT NULL,
  authoritative INTEGER NOT NULL CHECK (authoritative IN (0,1)),
  UNIQUE (run_id, ref)
);
CREATE TABLE IF NOT EXISTS claims (
  id INTEGER PRIMARY KEY,
  run_id INTEGER NOT NULL REFERENCES research_runs(id),
  ref TEXT NOT NULL,
  text TEXT NOT NULL,
  kind TEXT NOT NULL,
  status TEXT NOT NULL,
  caveats TEXT NOT NULL DEFAULT '',
  UNIQUE (run_id, ref)
);
CREATE TABLE IF NOT EXISTS evidence (
  id INTEGER PRIMARY KEY,
  claim_id INTEGER NOT NULL REFERENCES claims(id),
  source_id INTEGER NOT NULL REFERENCES sources(id),
  section TEXT NOT NULL DEFAULT '',
  quote TEXT NOT NULL DEFAULT '',
  paraphrase TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY,
  topic_id INTEGER NOT NULL REFERENCES topics(id),
  stage TEXT NOT NULL CHECK (stage IN ('topic','content')),
  reviewer TEXT NOT NULL,
  qualification TEXT NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('approved','rejected')),
  note TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS embeddings (
  text TEXT NOT NULL,
  model TEXT NOT NULL,
  vector TEXT NOT NULL,
  PRIMARY KEY (text, model)
);
`;

// Cross-system lock. The database is used both by the Mac (upload worker) and by a Linux VM that sees the same
// folder through a shared mount, where SQLite's own file locks do not coordinate. Every process that opens the
// database first takes this lock: a small file holding the owner's token. Deletion may be blocked, so the file
// is never removed: an empty file means free. A lock older than STALE_MS is treated as left by a crashed process.
const STALE_MS = 15 * 60 * 1000, WAIT_MS = 10 * 60 * 1000;
const held = new Map(); // lockFile -> token
function sleepMs(ms) { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); }
export function acquireDbLock(file, { waitMs = WAIT_MS, staleMs = STALE_MS } = {}) {
  const lockFile = file + '.lock';
  if (held.has(lockFile)) return lockFile; // re-entrant within one process
  const token = `${os.hostname()}:${process.pid}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
  const start = Date.now();
  for (;;) {
    let cur = '', age = Infinity;
    try { cur = readFileSync(lockFile, 'utf8').trim(); age = Date.now() - statSync(lockFile).mtimeMs; } catch {}
    if (!cur || age > staleMs) {
      writeFileSync(lockFile, token);
      sleepMs(150); // let a competing writer on the other system land, then check who won
      let now = ''; try { now = readFileSync(lockFile, 'utf8').trim(); } catch {}
      if (now === token) { held.set(lockFile, token); hookExit(); return lockFile; }
    }
    if (Date.now() - start > waitMs) throw new Error(`Database is busy (locked by ${cur || 'another process'}); try again later`);
    sleepMs(1000 + Math.floor(Math.random() * 500));
  }
}
export function releaseDbLocks() {
  for (const [lockFile, token] of held) {
    try { if (readFileSync(lockFile, 'utf8').trim() === token) writeFileSync(lockFile, ''); } catch {}
  }
  held.clear();
}
let hooked = false;
function hookExit() {
  if (hooked) return; hooked = true;
  process.on('exit', releaseDbLocks);
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { releaseDbLocks(); process.exit(128 + (sig === 'SIGINT' ? 2 : 15)); });
}

export function openDb(file) {
  if (file !== ':memory:') {
    mkdirSync(path.dirname(file), { recursive: true });
    acquireDbLock(file);
  }
  const db = new DatabaseSync(file);
  // TRUNCATE journal: crash-safe and never deletes files (works in sandboxes that block deletion).
  db.exec('PRAGMA journal_mode=TRUNCATE; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  migrate(db);
  return db;
}

export function migrate(db) {
  db.exec('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  const v = Number(db.prepare("SELECT value FROM meta WHERE key='schema_version'").get()?.value || 0);
  if (v < 1) {
    tx(db, () => {
      db.exec(SCHEMA_V1);
      const ins = db.prepare('INSERT OR IGNORE INTO categories(name, default_flags) VALUES (?, ?)');
      for (const c of CATEGORIES) ins.run(c.name, c.flags.join(','));
      db.prepare("INSERT OR REPLACE INTO meta(key, value) VALUES ('schema_version', ?)").run(String(SCHEMA_VERSION));
    });
  }
  // Categories added later (e.g. the news track) are inserted into existing databases too.
  const ins = db.prepare('INSERT OR IGNORE INTO categories(name, default_flags) VALUES (?, ?)');
  for (const c of CATEGORIES) ins.run(c.name, c.flags.join(','));
}

export function tx(db, fn) {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export const now = () => new Date().toISOString();
