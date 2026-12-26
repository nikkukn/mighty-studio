// Mirrors the validation in render-v2.mjs so a script is checked before rendering.
// Keep in sync with render-v2.mjs (a test renders-validates the reference script with both).

const valid = (s) => typeof s === 'string' && s.trim() && /^[\x20-\x7e]+$/.test(s) && !/[％%\\@{}]/.test(s);

export function wrap(s, n, max) {
  const lines = [''];
  for (const word of s.split(' ').filter(Boolean)) {
    if (word.length > n) throw new Error(word + ' too long');
    if ((lines.at(-1) + ' ' + word).trim().length > n) lines.push(word);
    else lines[lines.length - 1] = (lines.at(-1) + ' ' + word).trim();
  }
  if (lines.length > max) throw new Error('Shorten: ' + s);
  return lines;
}

export function validateVideo(d, filename = 'x.json') {
  const errors = [];
  const tryIt = (fn) => { try { fn(); } catch (e) { errors.push(e.message); } };
  if (!/^[a-z0-9-]+\.json$/.test(filename)) errors.push('Use a lowercase slug.json filename');
  if (!d.title || !d.description || !d.checks?.length || !Array.isArray(d.sources) || !Array.isArray(d.scenes) || d.scenes.length < 3 || d.scenes.length > 10) {
    errors.push('Missing metadata or scenes');
    return errors;
  }
  if (filename !== 'demo.json') tryIt(() => {
    if (new Set(d.sources.map((s) => new URL(s).hostname)).size < 2 || d.sources.some((s) => !s.startsWith('https://'))) throw new Error('Need two HTTPS source domains');
  });
  for (const a of d.scenes) {
    if (!Array.isArray(a) || a.length !== 3 || !a.every(valid) || a[0].length > 18) { errors.push('Invalid scene ' + a); continue; }
    tryIt(() => wrap(a[1], 14, 4));
    tryIt(() => wrap(a[2], 27, 6));
  }
  const visuals = d.visuals || [];
  if (!Array.isArray(visuals) || (visuals.length && visuals.length !== d.scenes.length)) errors.push('visuals must have one entry per scene');
  const vstr = (s, n) => { if (!valid(s) || s.length > n) throw new Error('Invalid visual text: ' + s); };
  for (const v of Array.isArray(visuals) ? visuals : []) {
    if (v == null) continue;
    tryIt(() => {
      if (v.type === 'packs') {
        for (const p of [v.a, v.b]) { vstr(p.name, 10); vstr(p.qty, 8); vstr(p.price, 10); if (p.note != null) vstr(p.note, 12); }
        if (v.win != null && !['a', 'b'].includes(v.win)) throw new Error('win must be a or b');
      } else if (v.type === 'tag') {
        if (!Array.isArray(v.lines) || !v.lines.length || v.lines.length > 5) throw new Error('tag needs 1-5 lines');
        v.lines.forEach((l) => vstr(l, 24));
      } else throw new Error('Unknown visual type ' + v.type);
    });
  }
  return errors;
}
