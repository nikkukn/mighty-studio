// Content hashing, resumable step state and retry-based error recovery.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

export const hash = (o) => createHash('sha256').update(typeof o === 'string' ? o : JSON.stringify(o)).digest('hex').slice(0, 16);
export const fileHash = (f) => createHash('sha256').update(readFileSync(f)).digest('hex').slice(0, 16);
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// Each step records the hash of its inputs and its output files. A rerun skips any step whose
// inputs are unchanged and whose outputs still exist, so an interrupted render resumes.
export class RenderState {
  constructor(dir, { log = console.log, retries = 1 } = {}) {
    mkdirSync(dir, { recursive: true });
    this.dir = dir; this.file = path.join(dir, 'state.json'); this.log = log; this.retries = retries;
    this.state = existsSync(this.file) ? JSON.parse(readFileSync(this.file, 'utf8')) : { steps: {} };
  }
  save() { writeFileSync(this.file, JSON.stringify(this.state, null, 2)); }
  step(name, inputs, outputs, fn) {
    const h = hash(inputs);
    const prev = this.state.steps[name];
    if (prev && prev.hash === h && prev.status === 'done' && outputs.every((o) => existsSync(o))) {
      this.log(`  [skip] ${name} (cached)`);
      return prev.result;
    }
    for (let attempt = 0; ; attempt++) {
      const t0 = Date.now();
      try {
        this.state.steps[name] = { hash: h, status: 'running', startedAt: new Date().toISOString() };
        this.save();
        const result = fn();
        this.state.steps[name] = { hash: h, status: 'done', seconds: +((Date.now() - t0) / 1000).toFixed(1), result: result ?? null };
        this.save();
        this.log(`  [done] ${name} (${this.state.steps[name].seconds}s)`);
        return result;
      } catch (e) {
        const msg = String(e.message || e).split('\n').slice(0, 4).join(' ');
        if (attempt < this.retries && !e.noRetry) { this.log(`  [retry] ${name}: ${msg}`); sleep(1000); continue; }
        this.state.steps[name] = { hash: h, status: 'failed', error: msg, failedAt: new Date().toISOString() };
        this.state.failed = name; this.save();
        const err = new Error(`Step "${name}" failed: ${msg}. Fix the cause and run the same command again to resume.`);
        err.step = name; throw err;
      }
    }
  }
}
