// Stock and local footage with licence records. Credentials come only from the environment
// (PEXELS_API_KEY, PIXABAY_API_KEY); nothing is ever invented. Downloads are cached.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

export class NoCredentials extends Error { constructor(p) { super(`${p}: no API key in the environment`); this.code = 'NO_CREDENTIALS'; } }
export class MissingLicense extends Error { constructor(f) { super(`${f}: no licence record (${f}.license.json)`); this.code = 'MISSING_LICENSE'; } }

const ENV_KEYS = { pexels: 'PEXELS_API_KEY', pixabay: 'PIXABAY_API_KEY' };
export function credential(provider, env = process.env) {
  const k = env[ENV_KEYS[provider]];
  if (!k || !String(k).trim()) throw new NoCredentials(provider);
  return String(k).trim();
}

// Prefer portrait files at least 1080 wide, closest to 1080x1920; otherwise the largest.
function pickFile(files) {
  const portrait = files.filter((f) => f.height >= f.width);
  const pool = portrait.length ? portrait : files;
  return pool.slice().sort((a, b) => {
    const sa = (a.width >= 1080 ? 0 : 1e6) + Math.abs(a.height - 1920), sb = (b.width >= 1080 ? 0 : 1e6) + Math.abs(b.height - 1920);
    return sa - sb;
  })[0];
}

export function parsePexels(json) {
  return (json.videos || []).map((v) => {
    const f = pickFile((v.video_files || []).filter((x) => x.link && x.width && x.height).map((x) => ({ url: x.link, width: x.width, height: x.height })));
    if (!f) return null;
    return { provider: 'pexels', id: String(v.id), page: v.url, file: f.url, width: f.width, height: f.height, duration: v.duration,
      author: v.user?.name || 'unknown', authorUrl: v.user?.url || '', license: 'Pexels License', licenseUrl: 'https://www.pexels.com/license/',
      attribution: `Video by ${v.user?.name || 'unknown'} on Pexels` };
  }).filter(Boolean);
}

export function parsePixabay(json) {
  return (json.hits || []).map((h) => {
    const files = Object.values(h.videos || {}).filter((x) => x && x.url && x.width).map((x) => ({ url: x.url, width: x.width, height: x.height }));
    const f = pickFile(files);
    if (!f) return null;
    return { provider: 'pixabay', id: String(h.id), page: h.pageURL, file: f.url, width: f.width, height: f.height, duration: h.duration,
      author: h.user || 'unknown', authorUrl: h.user_id ? `https://pixabay.com/users/${h.user}-${h.user_id}/` : '',
      license: 'Pixabay Content License', licenseUrl: 'https://pixabay.com/service/license-summary/', attribution: `Video by ${h.user || 'unknown'} from Pixabay` };
  }).filter(Boolean);
}

export async function searchStock(provider, query, { env = process.env, fetchImpl = fetch } = {}) {
  const key = credential(provider, env);
  if (provider === 'pexels') {
    const r = await fetchImpl(`https://api.pexels.com/videos/search?query=${encodeURIComponent(query)}&orientation=portrait&per_page=15`, { headers: { Authorization: key }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error(`pexels search HTTP ${r.status}`);
    return parsePexels(await r.json());
  }
  if (provider === 'pixabay') {
    const r = await fetchImpl(`https://pixabay.com/api/videos/?key=${encodeURIComponent(key)}&q=${encodeURIComponent(query)}&per_page=15&safesearch=true`, { signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error(`pixabay search HTTP ${r.status}`);
    return parsePixabay(await r.json());
  }
  throw new Error('Unknown provider ' + provider);
}

export async function download(candidate, cacheDir, { fetchImpl = fetch } = {}) {
  mkdirSync(cacheDir, { recursive: true });
  const file = path.join(cacheDir, `${candidate.provider}-${candidate.id}.mp4`);
  const lic = file + '.license.json';
  if (!existsSync(file)) {
    const r = await fetchImpl(candidate.file, { signal: AbortSignal.timeout(120000) });
    if (!r.ok) throw new Error(`download HTTP ${r.status}`);
    writeFileSync(file, Buffer.from(await r.arrayBuffer()));
  }
  const record = { asset: path.basename(file), source: candidate.page, provider: candidate.provider, id: candidate.id, author: candidate.author,
    authorUrl: candidate.authorUrl, license: candidate.license, licenseUrl: candidate.licenseUrl, attribution: candidate.attribution,
    downloadedAt: new Date().toISOString() };
  if (!existsSync(lic)) writeFileSync(lic, JSON.stringify(record, null, 2));
  return { file, license: JSON.parse(readFileSync(lic, 'utf8')) };
}

// Local footage must sit in assets/local/ with a sidecar <file>.license.json describing its rights.
export function localFootage(root, name) {
  const file = path.join(root, 'assets', 'local', name);
  if (!existsSync(file)) throw new Error(`local footage not found: assets/local/${name}`);
  if (!existsSync(file + '.license.json')) throw new MissingLicense(`assets/local/${name}`);
  const license = JSON.parse(readFileSync(file + '.license.json', 'utf8'));
  for (const k of ['source', 'license']) if (!license[k]) throw new MissingLicense(`assets/local/${name} (field ${k})`);
  return { file, license: { asset: name, provider: 'local', ...license } };
}

// Tries providers in order; returns footage or the reasons it fell back.
export async function resolveFootage(spec, { root, cacheDir, env = process.env, fetchImpl = fetch } = {}) {
  const reasons = [];
  for (const p of spec.providers || ['pexels', 'pixabay', 'local']) {
    try {
      if (p === 'local') { if (!spec.local) { reasons.push('local: no file named in storyboard'); continue; } return { ...localFootage(root, spec.local), via: 'local' }; }
      const found = await searchStock(p, spec.query, { env, fetchImpl });
      const pick = found.find((c) => (c.duration ?? 99) >= (spec.minDuration ?? 3));
      if (!pick) { reasons.push(`${p}: no suitable result for "${spec.query}"`); continue; }
      return { ...(await download(pick, cacheDir, { fetchImpl })), via: p };
    } catch (e) { reasons.push(`${p}: ${e.message}`); }
  }
  return { fallback: true, reasons };
}
