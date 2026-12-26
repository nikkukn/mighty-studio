// Duplicate detection: normalized titles, lexical similarity, and optional local embeddings.
// Lexical similarity always runs. Semantic similarity runs only when a local Ollama server
// is configured (MM_EMBED_URL, e.g. http://localhost:11434) - free and offline, no paid API.

const STOP = new Set(`a an the of to in on for and or with your you yours is are be been by at from into
before after than as it its that this do does doing not no why how what when while can could should would
will just too very more most less about over up down out off my our their them they we i me right again
straight way get gets getting make makes making using use`.split(/\s+/));

const SYN = {
  refrigerator: 'fridge', fridges: 'fridge', smartphone: 'phone', smartphones: 'phone', mobile: 'phone',
  cellphone: 'phone', children: 'kid', child: 'kid', kids: 'kid', babies: 'baby', infant: 'baby',
  infants: 'baby', newborn: 'baby', newborns: 'baby', rinse: 'wash', rinsing: 'wash', rinsed: 'wash',
  washing: 'wash', washed: 'wash', cleaning: 'clean', cleaned: 'clean', cleaner: 'clean', cleaners: 'clean',
  medicine: 'medication', medicines: 'medication', medications: 'medication', drug: 'medication',
  drugs: 'medication', tablets: 'medication', pills: 'medication', costs: 'cost', prices: 'price',
  pricing: 'price', cheaper: 'cheap', cheapest: 'cheap', kilo: 'kg', kilogram: 'kg', kilograms: 'kg',
  kilos: 'kg', grams: 'g', gram: 'g', refrigerate: 'fridge', refrigerating: 'fridge', telly: 'tv',
  television: 'tv', sleeping: 'sleep', slept: 'sleep', storing: 'store', stored: 'store',
};

function stem(w) {
  if (w.length > 5 && w.endsWith('ing')) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.length > 4 && /(sh|ch|x|ss)es$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  if (w.length > 4 && w.endsWith('ed')) return w.slice(0, -2);
  return w;
}

export function tokens(text) {
  return String(text).toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean)
    .map((w) => SYN[w] || w).filter((w) => !STOP.has(w))
    .map((w) => { const s = stem(w); return SYN[s] || s; });
}

// Order-insensitive key: "Washing raw chicken" and "raw chicken washing" normalise the same.
export function normalizeTitle(text) {
  return [...new Set(tokens(text))].sort().join(' ');
}

function trigrams(s) {
  const t = ` ${s} `;
  const m = new Map();
  for (let i = 0; i < t.length - 2; i++) { const g = t.slice(i, i + 3); m.set(g, (m.get(g) || 0) + 1); }
  return m;
}
function cosineMaps(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (const [k, v] of a) { na += v * v; if (b.has(k)) dot += v * b.get(k); }
  for (const v of b.values()) nb += v * v;
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

// 0..1. Token Jaccard (60%) plus character-trigram cosine on the normalised text (40%).
export function lexicalSimilarity(a, b) {
  const A = new Set(tokens(a)), B = new Set(tokens(b));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  const jac = inter / (A.size + B.size - inter);
  const cos = cosineMaps(trigrams(normalizeTitle(a)), trigrams(normalizeTitle(b)));
  return Math.round((0.6 * jac + 0.4 * cos) * 1000) / 1000;
}

export function cosine(u, v) {
  let dot = 0, nu = 0, nv = 0;
  for (let i = 0; i < u.length; i++) { dot += u[i] * v[i]; nu += u[i] ** 2; nv += v[i] ** 2; }
  return nu && nv ? dot / Math.sqrt(nu * nv) : 0;
}

// Returns an embedder function or null when no local embedding server is available.
export async function localEmbedder(db, {
  url = process.env.MM_EMBED_URL, model = process.env.MM_EMBED_MODEL || 'nomic-embed-text',
} = {}) {
  if (!url) return null;
  const get = db?.prepare('SELECT vector FROM embeddings WHERE text=? AND model=?');
  const put = db?.prepare('INSERT OR REPLACE INTO embeddings(text, model, vector) VALUES (?,?,?)');
  const embed = async (text) => {
    const cached = get?.get(text, model);
    if (cached) return JSON.parse(cached.vector);
    const r = await fetch(url.replace(/\/$/, '') + '/api/embeddings', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model, prompt: text }), signal: AbortSignal.timeout(5000),
    });
    if (!r.ok) throw new Error('embedding server ' + r.status);
    const vec = (await r.json()).embedding;
    if (!Array.isArray(vec)) throw new Error('no embedding returned');
    put?.run(text, model, JSON.stringify(vec));
    return vec;
  };
  try { await embed('mighty mistakes'); return embed; } catch { return null; }
}
