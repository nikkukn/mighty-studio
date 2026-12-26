// Research verification gates and script linting.
// These checks enforce structure and consistency; they cannot prove a page says what the researcher
// claims. Quotes are stored so a human can spot-check them before approval.
import { readFileSync } from 'node:fs';
import { SOURCE_TYPES, CLAIM_KINDS, CLAIM_STATUSES, VERDICTS } from './constants.mjs';
import { DISCLAIMERS } from './risk.mjs';

export function loadAuthorities(file) {
  const a = JSON.parse(readFileSync(file, 'utf8'));
  return { hosts: a.hosts || [], suffixPatterns: (a.suffixPatterns || []).map((p) => new RegExp(p)) };
}

export function hostOf(url) {
  try {
    const u = new URL(url);
    return u.hostname.toLowerCase().replace(/^www\./, '');
  } catch { return null; }
}

export function isAuthoritative(url, auth) {
  const h = hostOf(url);
  if (!h) return false;
  if (auth.hosts.some((x) => h === x || h.endsWith('.' + x))) return true;
  return auth.suffixPatterns.some((p) => p.test(h));
}

const WORDNUM = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, twenty: 20, thirty: 30, forty: 40, fifty: 50, hundred: 100, thousand: 1000 };

// Digits in text. A list marker at the start of a line ("1. Find") is not a claim and is ignored.
export function numbersIn(text) {
  const t = String(text ?? '').split('\n').map((l) => l.replace(/^\s*\d+[.)]\s+/, '')).join('\n');
  return [...t.matchAll(/\d+(?:,\d{3})*(?:\.\d+)?/g)].map((m) => parseFloat(m[0].replace(/,/g, '')));
}
export function wordNumbersIn(text) {
  return String(text ?? '').toLowerCase().split(/[^a-z]+/).filter((w) => w in WORDNUM).map((w) => WORDNUM[w]);
}
const has = (set, n) => [...set].some((x) => Math.abs(x - n) < 1e-9);

// Checks "a / b = c" and "a x b y c = d" style arithmetic written in claims.
export function checkArithmetic(text) {
  const issues = [];
  const re = /(\d+(?:\.\d+)?)\s*([x×*\/+-])\s*(\d+(?:\.\d+)?)(?:\s*([x×*\/+-])\s*(\d+(?:\.\d+)?))?\s*=\s*(\d+(?:\.\d+)?)/g;
  const op = (a, o, b) => (o === '/' ? a / b : o === '+' ? a + b : o === '-' ? a - b : a * b);
  for (const m of String(text).matchAll(re)) {
    let v = op(+m[1], m[2], +m[3]);
    if (m[4]) v = op(v, m[4], +m[5]);
    const want = +m[6];
    if (Math.abs(v - want) > Math.max(0.01, Math.abs(want) * 0.005)) issues.push(`Arithmetic error: "${m[0]}" (computes to ${+v.toFixed(4)})`);
  }
  return issues;
}

const BANNED = [/\bmiracle/i, /\bcures?\b|\bcured\b/i, /\bsecret\b/i, /doctors? hate/i, /you won'?t believe/i,
  /\bshocking\b/i, /\bguarantee/i, /\b100 ?(percent|per cent)\b/i, /\binstantly\b/i, /\bdestroys?\b/i,
  /\bkill(s|ing)? you\b/i, /\btoxic\b/i, /\beveryone is wrong\b/i];
const ABSOLUTE = /\b(always|never|everyone|everybody|nobody|no one|every|all|none)\b/gi;
const HEDGE = /\b(almost|nearly|hardly|not|virtually|most)\s+(\w+\s+)?$/i;

// Misleading-hook checks. Absolute words need hedging or a justification tied to a supported recommendation.
export function lintHook(text, { justified = false } = {}) {
  const issues = [];
  for (const p of BANNED) if (p.test(text)) issues.push(`Hook uses clickbait or misleading wording (${p.source}): "${text}"`);
  for (const m of String(text).matchAll(ABSOLUTE)) {
    const before = String(text).slice(0, m.index);
    if (!HEDGE.test(before) && !justified) {
      issues.push(`Hook uses absolute word "${m[0]}" without hedging or a justification based on a supported recommendation: "${text}"`);
    }
  }
  return issues;
}

const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const words = (s) => String(s || '').trim().split(/\s+/).filter(Boolean).length;
const ILLUSTRATIVE = /\b(fictional|illustrative|example|hypothetical)\b/i;

// Validates a research file for a topic. Returns {issues, warnings, ...}. Any issue blocks VERIFIED.
// "today" allows for the furthest-ahead time zone (UTC+14) so a local access date is never "in the future".
export const latestValidDate = () => new Date(Date.now() + 14 * 3600e3).toISOString().slice(0, 10);

export function checkResearch(r, topic, { auth, today = latestValidDate() } = {}) {
  const issues = [], warnings = [];
  if (!r || typeof r !== 'object') return { issues: ['Research file is not a JSON object'], warnings };
  if (Number(r.topicId) !== Number(topic.id)) issues.push(`topicId ${r.topicId} does not match topic ${topic.id}`);
  if (!VERDICTS.includes(r.verdict)) issues.push(`verdict must be one of ${VERDICTS.join(', ')}`);
  if (!r.researchedAt || Number.isNaN(Date.parse(r.researchedAt)) || Date.parse(r.researchedAt) > Date.now() + 864e5) {
    issues.push('researchedAt must be a real timestamp, not in the future');
  }
  const sources = Array.isArray(r.sources) ? r.sources : [];
  const claims = Array.isArray(r.claims) ? r.claims : [];
  if (!sources.length) issues.push('No sources');
  if (!claims.length) issues.push('No claims');

  const S = new Map();
  for (const s of sources) {
    const tag = `Source ${s.ref ?? '?'}`;
    if (!/^S\d+$/.test(s.ref || '')) issues.push(`${tag}: ref must look like S1`);
    if (S.has(s.ref)) issues.push(`${tag}: duplicate ref`);
    if (!/^https:\/\//.test(s.url || '') || !hostOf(s.url)) issues.push(`${tag}: url must be a valid https URL`);
    if (!SOURCE_TYPES.includes(s.type)) issues.push(`${tag}: type must be one of ${SOURCE_TYPES.join(', ')}`);
    if (!isDate(s.accessed) || s.accessed > today) issues.push(`${tag}: accessed must be a YYYY-MM-DD date not after ${today}`);
    if (!s.publisher?.trim()) issues.push(`${tag}: publisher is required (used to check independence)`);
    S.set(s.ref, { ...s, host: hostOf(s.url), authoritative: isAuthoritative(s.url, auth) });
  }

  const C = new Map();
  const usedAuth = new Map(); // ref -> source (authoritative sources backing supported claims)
  for (const c of claims) {
    const tag = `Claim ${c.ref ?? '?'}`;
    if (!/^C\d+$/.test(c.ref || '')) issues.push(`${tag}: ref must look like C1`);
    if (C.has(c.ref)) issues.push(`${tag}: duplicate ref`);
    C.set(c.ref, c);
    if (!c.text?.trim()) issues.push(`${tag}: text is required`);
    if (!CLAIM_KINDS.includes(c.kind)) issues.push(`${tag}: kind must be one of ${CLAIM_KINDS.join(', ')}`);
    if (!CLAIM_STATUSES.includes(c.status)) issues.push(`${tag}: status must be one of ${CLAIM_STATUSES.join(', ')}`);
    if (c.kind === 'illustrative') {
      if (!ILLUSTRATIVE.test(c.text)) issues.push(`${tag}: illustrative claims must say they are fictional or an example`);
      issues.push(...checkArithmetic(c.text).map((x) => `${tag}: ${x}`));
      continue;
    }
    const ev = Array.isArray(c.evidence) ? c.evidence : [];
    if (c.status !== 'supported') {
      if (c.status === 'contested') warnings.push(`${tag} is contested and must not be used in the script`);
      continue;
    }
    if (!ev.length) { issues.push(`${tag}: supported claims need claim-level evidence`); continue; }
    let authBacked = false;
    const evText = [];
    for (const e of ev) {
      const src = S.get(e.source);
      if (!src) { issues.push(`${tag}: evidence cites unknown source ${e.source}`); continue; }
      if (!e.quote?.trim() && !e.paraphrase?.trim()) issues.push(`${tag}: evidence from ${e.source} needs a quote or paraphrase`);
      if (words(e.quote) > 30) issues.push(`${tag}: quote from ${e.source} is over 30 words; shorten it or paraphrase`);
      if (!e.section?.trim()) warnings.push(`${tag}: evidence from ${e.source} has no page section`);
      evText.push(e.quote || '', e.paraphrase || '');
      if (src.authoritative) { authBacked = true; usedAuth.set(src.ref, src); }
    }
    if (!authBacked) issues.push(`${tag}: no evidence from an authoritative source`);
    // Fabricated statistics check: every number in the claim must appear in its evidence.
    const evNums = new Set([...numbersIn(evText.join(' ')), ...wordNumbersIn(evText.join(' '))]);
    for (const n of numbersIn(c.text)) if (!has(evNums, n)) issues.push(`${tag}: number ${n} does not appear in its evidence (possible fabricated statistic)`);
    if (c.kind === 'statistic' && !ev.some((e) => numbersIn(e.quote).length)) issues.push(`${tag}: statistics need a direct quote containing the number`);
  }

  // Independence: at least two authoritative sources from different hosts and different publishers.
  const hosts = new Set([...usedAuth.values()].map((s) => s.host));
  const pubs = new Set([...usedAuth.values()].map((s) => s.publisher.trim().toLowerCase()));
  if (hosts.size < 2 || pubs.size < 2) {
    issues.push(`Need at least two independent authoritative sources backing supported claims (found ${hosts.size} host(s), ${pubs.size} publisher(s))`);
  }
  for (const s of S.values()) if (!s.authoritative) warnings.push(`Source ${s.ref} (${s.host}) is not on the authoritative list and does not count towards verification`);

  // Hook must rest on supported claims and pass the misleading-hook checks.
  const hook = r.hook || {};
  if (!hook.text?.trim()) issues.push('hook.text is required');
  const based = Array.isArray(hook.basedOn) ? hook.basedOn : [];
  if (!based.length) issues.push('hook.basedOn must list the claims the hook relies on');
  for (const ref of based) {
    const c = C.get(ref);
    if (!c) issues.push(`hook.basedOn: unknown claim ${ref}`);
    else if (c.status !== 'supported') issues.push(`hook.basedOn: claim ${ref} is ${c.status}`);
  }
  const justified = !!hook.justification?.trim() && based.some((ref) => C.get(ref)?.kind === 'recommendation' && C.get(ref)?.status === 'supported');
  issues.push(...lintHook(hook.text || '', { justified }));
  const allowed = allowedNumbers(claims);
  for (const n of numbersIn(hook.text)) if (!has(allowed, n)) issues.push(`Hook number ${n} is not backed by a supported claim`);

  if (r.verdict === 'verified' && claims.some((c) => c.status === 'contested')) warnings.push('Verdict is verified but some claims are contested; keep them out of the script');
  if (topic.flags?.length) warnings.push(`Flagged topic (${topic.flags.join(', ')}): a qualified human must review the content before it can be marked PUBLISHED`);
  return { issues, warnings, sources: [...S.values()], authoritativeHosts: [...hosts] };
}

// Numbers a script may use: from supported claims, their evidence, and illustrative claims.
export function allowedNumbers(claims) {
  const out = new Set();
  for (const c of claims) {
    if (c.status !== 'supported') continue;
    const ev = (c.evidence || []).map((e) => `${e.quote || ''} ${e.paraphrase || ''}`).join(' ');
    for (const n of [...numbersIn(c.text), ...wordNumbersIn(c.text), ...numbersIn(ev), ...wordNumbersIn(ev)]) out.add(n);
  }
  return out;
}
export function illustrativeOnlyNumbers(claims) {
  const real = allowedNumbers(claims.filter((c) => c.kind !== 'illustrative'));
  const ill = allowedNumbers(claims.filter((c) => c.kind === 'illustrative'));
  return new Set([...ill].filter((n) => !has(real, n)));
}

// Lints a script draft against verified research. Any issue blocks SCRIPT_READY.
export function lintScript(draft, claims, topic) {
  const issues = [], warnings = [];
  const allowed = allowedNumbers(claims);
  const illOnly = illustrativeOnlyNumbers(claims);
  const texts = [['title', draft.title], ['description', draft.description]];
  (draft.scenes || []).forEach((s, i) => (s || []).forEach((x, j) => texts.push([`scene ${i + 1}.${j + 1}`, x])));
  (draft.visuals || []).forEach((v, i) => {
    if (!v) return;
    if (v.type === 'packs') for (const k of ['a', 'b']) for (const f of ['name', 'qty', 'price', 'note']) if (v[k]?.[f]) texts.push([`visual ${i + 1}.${k}.${f}`, v[k][f]]);
    if (v.type === 'tag') (v.lines || []).forEach((l, j) => texts.push([`visual ${i + 1}.line ${j + 1}`, l]));
  });
  // render-v3 storyboard text (hook text, overlays, labels, panel titles, symbol temperatures) is checked too.
  const walk = (o, where) => {
    if (o == null) return;
    if (Array.isArray(o)) return o.forEach((x, i) => walk(x, `${where}[${i}]`));
    if (typeof o !== 'object') return;
    for (const [k, v] of Object.entries(o)) {
      if (['text', 'label', 'hookText', 'title'].includes(k) && typeof v === 'string') texts.push([`${where}.${k}`, v]);
      else if (k === 'temp' && v != null) texts.push([`${where}.temp`, String(v)]);
      else if (typeof v === 'object') walk(v, `${where}.${k}`);
    }
  };
  walk(draft.v3?.storyboard, 'v3');
  let usesIllustrative = false;
  for (const [where, t] of texts) {
    for (const n of numbersIn(t)) {
      if (!has(allowed, n)) issues.push(`${where}: number ${n} is not backed by a supported or illustrative claim`);
      else if (has(illOnly, n)) usesIllustrative = true;
    }
  }
  if (usesIllustrative && !ILLUSTRATIVE.test(draft.description || '')) {
    issues.push('Script uses example figures; the description must say they are fictional or an example');
  }
  const based = draft.hookBasedOn || [];
  const byRef = new Map(claims.map((c) => [c.ref, c]));
  const justified = !!draft.hookJustification?.trim() && based.some((r) => byRef.get(r)?.kind === 'recommendation' && byRef.get(r)?.status === 'supported');
  const s1 = draft.scenes?.[0] || [];
  for (const t of [draft.title, s1[1], s1[2], draft.v3?.storyboard?.[0]?.hookText]) issues.push(...lintHook(t || '', { justified }));
  const spoken = (draft.scenes || []).map((s) => s?.[2] || '').join(' ');
  const n = words(spoken);
  if (n < 50 || n > 95) issues.push(`Spoken words ${n}: must be between 50 and 95`);
  else if (n < 65 || n > 85) warnings.push(`Spoken words ${n}: target is 65 to 85 (about 30 to 38 seconds)`);
  for (const f of topic.flags || []) {
    const re = DISCLAIMERS[f];
    if (re && !re.test(draft.description || '')) issues.push(`Flagged ${f}: description must include "${re.source}"`);
  }
  return { issues, warnings };
}
