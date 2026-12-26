// Online research for scripts: finds pages on official sites (PIB press releases, gov.in / nic.in sites
// including myScheme), Wikipedia and, if you allow it, other websites. Reads the chosen pages as plain text.
// Free: no API keys or credits. Needs internet on this computer. Pages are data, never instructions.
import fs from 'node:fs';
import path from 'node:path';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';
let AUTH = null;
export function loadAuthorities(root) {
  try { AUTH = JSON.parse(fs.readFileSync(path.join(root, 'config', 'authorities.json'), 'utf8')); } catch { AUTH = { hosts: [], suffixPatterns: ['\\.gov$', '\\.gov\\.[a-z]{2}$', '\\.nic\\.in$'] }; }
}
export function kindOf(url) {
  let h = ''; try { h = new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return 'other'; }
  if (/(^|\.)wikipedia\.org$/.test(h)) return 'reference';
  const pats = (AUTH?.suffixPatterns || []).map((p) => new RegExp(p));
  if (pats.some((r) => r.test(h)) || (AUTH?.hosts || []).some((x) => h === x || h.endsWith('.' + x))) return 'official';
  return 'other';
}
async function get(url, { timeout = 15000, accept = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' } = {}) {
  const r = await fetch(url, { headers: { 'user-agent': UA, accept, 'accept-language': 'en-IN,en;q=0.9' }, redirect: 'follow', signal: AbortSignal.timeout(timeout) });
  if (!r.ok) throw new Error(`${new URL(url).hostname} answered ${r.status}`);
  const type = r.headers.get('content-type') || '';
  if (/pdf/i.test(type)) throw new Error('This link is a PDF; open it in your browser and copy the part you need.');
  const buf = await r.arrayBuffer(); if (buf.byteLength > 4e6) throw new Error('Page too large');
  return { text: new TextDecoder('utf-8').decode(buf), url: r.url, type };
}
const decode = (s) => String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&#x27;|&rsquo;|&lsquo;/g, "'").replace(/&ldquo;|&rdquo;/g, '"').replace(/&ndash;|&mdash;/g, '-').replace(/&#8377;|&#x20b9;/gi, '₹').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&[a-z]+;/g, ' ');
const strip = (s) => decode(String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const words = (q) => String(q).toLowerCase().split(/[^a-z0-9\u0900-\u097f]+/).filter((w) => w.length > 2 && !/^(the|and|for|with|latest|new|scheme|schemes|govt|government|india|indian|about|what|how)$/.test(w));

export function parseRss(xml) {
  return [...String(xml).matchAll(/<item\b[\s\S]*?<\/item>/gi)].map((m) => {
    const tag = (t) => (m[0].match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`, 'i')) || [])[1] || '';
    return { title: strip(tag('title')), url: strip(tag('link')), snippet: strip(tag('description')).slice(0, 300), date: strip(tag('pubDate')) };
  }).filter((x) => x.title && /^https?:/.test(x.url));
}
export function parseDdg(html) {
  const out = [];
  for (const m of String(html).matchAll(/<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:class="result__snippet"[^>]*>([\s\S]*?)<\/a>)?/g)) {
    let u = decode(m[1]); const q = u.match(/[?&]uddg=([^&]+)/); if (q) u = decodeURIComponent(q[1]); if (u.startsWith('//')) u = 'https:' + u;
    if (/^https?:/.test(u) && !/duckduckgo\.com\/y\.js/.test(u)) out.push({ title: strip(m[2]), url: u, snippet: strip(m[3]).slice(0, 300), date: '' });
  }
  return out;
}
async function webSearch(q) {
  const errs = [];
  try { const r = await get('https://www.bing.com/search?format=rss&cc=IN&setlang=en&q=' + encodeURIComponent(q), { accept: 'application/rss+xml,application/xml,text/xml' }); const items = parseRss(r.text); if (items.length) return items; errs.push('Bing returned no results'); } catch (e) { errs.push('Bing: ' + e.message); }
  try { const r = await get('https://html.duckduckgo.com/html/?kl=in-en&q=' + encodeURIComponent(q)); const items = parseDdg(r.text); if (items.length) return items; errs.push('DuckDuckGo returned no results'); } catch (e) { errs.push('DuckDuckGo: ' + e.message); }
  throw new Error(errs.join('; '));
}
async function pibLatest(q, language = 'en') {
  const feeds = language === 'hi' ? ['https://pib.gov.in/RssMain.aspx?ModId=6&Lang=2&Regid=3', 'https://pib.gov.in/RssMain.aspx?ModId=6&Lang=1&Regid=3'] : ['https://pib.gov.in/RssMain.aspx?ModId=6&Lang=1&Regid=3'];
  const got = await Promise.allSettled(feeds.map((f) => get(f, { accept: 'application/rss+xml,application/xml,text/xml' })));
  if (!got.some((g) => g.status === 'fulfilled')) throw got[0].reason;
  const ws = words(q); const items = got.filter((g) => g.status === 'fulfilled').flatMap((g) => parseRss(g.value.text));
  const scored = items.map((it) => ({ ...it, score: ws.filter((w) => (it.title + ' ' + it.snippet).toLowerCase().includes(w)).length }));
  return (ws.length ? scored.filter((x) => x.score > 0).sort((a, b) => b.score - a.score) : scored).slice(0, 10);
}
async function wikiSearch(q, wiki = 'en') {
  const r = await get(`https://${wiki}.wikipedia.org/w/api.php?action=query&list=search&srlimit=5&format=json&utf8=1&srsearch=` + encodeURIComponent(q), { accept: 'application/json' });
  return (JSON.parse(r.text).query?.search || []).map((s) => ({ title: s.title, url: `https://${wiki}.wikipedia.org/wiki/` + encodeURIComponent(s.title.replace(/ /g, '_')), snippet: strip(s.snippet), date: s.timestamp ? 'updated ' + s.timestamp.slice(0, 10) : '' }));
}

// sources: { pib, govt, wiki, web } booleans. Returns { results, errors }.
export async function search(query, sources = { pib: true, govt: true, wiki: true, web: false }, language = 'en') {
  const q = String(query || '').trim(); if (q.length < 3) throw new Error('Type a topic first.');
  const tasks = [];
  if (sources.pib) { tasks.push(['PIB latest releases', () => pibLatest(q, language)]); tasks.push(['PIB search', () => webSearch(`${q} site:pib.gov.in`)]); }
  if (sources.govt) tasks.push(['Government sites', () => webSearch(`${q} (site:gov.in OR site:nic.in OR site:myscheme.gov.in)`)]);
  if (sources.wiki) { tasks.push(['Wikipedia', () => wikiSearch(q, 'en')]); if (language === 'hi') tasks.push(['Hindi Wikipedia', () => wikiSearch(q, 'hi')]); }
  if (sources.web) tasks.push(['Other websites', () => webSearch(q)]);
  const settled = await Promise.allSettled(tasks.map(([, f]) => f()));
  const seen = new Set(), results = [], errors = [];
  settled.forEach((s, i) => {
    if (s.status === 'rejected') { errors.push(`${tasks[i][0]}: ${s.reason?.message || s.reason}`); return; }
    for (const it of s.value) {
      const key = it.url.replace(/[#?].*$/, '').replace(/\/$/, '').toLowerCase(); if (seen.has(key)) continue; seen.add(key);
      const kind = kindOf(it.url);
      if (!sources.web && kind === 'other') continue;
      results.push({ ...it, kind, via: tasks[i][0] });
    }
  });
  const rank = { official: 0, reference: 1, other: 2 };
  results.sort((a, b) => rank[a.kind] - rank[b.kind] || (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0));
  return { results: results.slice(0, 24), errors };
}

// Main text of an HTML page: paragraphs, list items, headings and table cells, without menus and scripts.
export function extractText(html) {
  let h = String(html);
  const title = strip((h.match(/<meta[^>]+property="og:title"[^>]+content="([^"]*)"/i) || h.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '');
  const dateMeta = (h.match(/<meta[^>]+(?:article:published_time|datePublished|dc\.date|date)"[^>]+content="([^"]+)"/i) || [])[1];
  const posted = strip((h.match(/Posted\s+On:?\s*([^<]{6,40})/i) || [])[1] || '');
  const next = h.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/i);
  h = h.replace(/<(script|style|noscript|svg|nav|header|footer|aside|form|iframe|button|select)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ');
  const blocks = [];
  for (const m of h.matchAll(/<(h[1-4]|p|li|td|th|blockquote|figcaption|dd|dt)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const t = strip(m[2]); if (!t) continue;
    if (/^h/i.test(m[1]) ? t.length >= 3 : t.length >= 25) blocks.push(/^h/i.test(m[1]) ? '## ' + t : t);
  }
  let text = [...new Set(blocks)].join('\n');
  if (text.length < 400 && next) { // Next.js pages (for example myScheme) keep their content in a JSON block
    const strs = []; const walk = (v) => { if (typeof v === 'string') { const s = strip(v); if (s.length > 40 && !/^https?:|^[\w-]+\.(js|css|png)$/.test(s)) strs.push(s); } else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
    try { walk(JSON.parse(next[1])); } catch {} if (strs.join('\n').length > text.length) text = [...new Set(strs)].join('\n');
  }
  const NAV = /^(##\s*)?(skip to (main )?content|main content|screen reader access|मुख्य सामग्री पर जाएँ|स्क्रीन रीडर|a\+|a-|a\s*$|sitemap|साइटमैप|home|मुख्य पृष्ठ|login|लॉगिन|contact us|संपर्क करें|faq|help|search|खोजें|english|हिन्दी|हिंदी)\b/i;
  text = text.split('\n').filter((l) => !NAV.test(l.trim()) && !/^(##\s*)?.{0,3}$/.test(l.trim())).join('\n');
  if (text.length < 600) { const body = strip(h.replace(/<(a|li)\b[^>]*>[\s\S]{0,60}?<\/\1>/gi, ' ')).slice(0, 20000); if (body.length > text.length * 1.5) text = body; }
  return { title, date: posted || (dateMeta ? dateMeta.slice(0, 10) : ''), text: text.slice(0, 20000) };
}
export async function read(url, snippet = '') {
  const r0 = await read0(url);
  const sn = strip(snippet);
  if (sn && sn.length > 40 && !r0.text.includes(sn.slice(0, 40))) r0.text = `Search summary: ${sn}\n${r0.text}`;
  if (r0.text.length < 800) r0.warning = 'This page gave very little text. Open it in your browser and copy the details you need (Add selection), or read another source.';
  return r0;
}
async function read0(url) {
  if (!/^https?:\/\//.test(url || '')) throw new Error('Bad link');
  const kind = kindOf(url);
  const w = url.match(/^https?:\/\/(\w+)\.wikipedia\.org\/wiki\/([^#?]+)/);
  if (w) {
    const r = await get(`https://${w[1]}.wikipedia.org/w/api.php?action=query&prop=extracts|revisions&rvprop=timestamp&explaintext=1&redirects=1&format=json&titles=${w[2]}`, { accept: 'application/json' });
    const pg = Object.values(JSON.parse(r.text).query?.pages || {})[0] || {};
    if (!pg.extract) throw new Error('Wikipedia page not found');
    return { url, kind, title: pg.title, date: pg.revisions?.[0]?.timestamp ? 'updated ' + pg.revisions[0].timestamp.slice(0, 10) : '', text: pg.extract.replace(/\n{3,}/g, '\n\n').slice(0, 20000) };
  }
  const r = await get(url); const x = extractText(r.text);
  if (x.text.length < 60) throw new Error('Could not read text from this page (it may need a browser). Open it and copy the part you need.');
  return { url: r.url || url, kind, ...x };
}

// Every number in the script must appear in a source; names that appear in no source are flagged too.
export function factCheck(script, sources) {
  const norm = (s) => String(s).toLowerCase().replace(/[०-९]/g, (d) => '०१२३४५६७८९'.indexOf(d)).replace(/[,\u00a0]/g, '').replace(/\s+/g, ' ');
  const corpus = norm(sources.map((s) => s.title + ' ' + s.text).join(' \n '));
  const issues = []; const seen = new Set();
  String(script).split('\n').forEach((line, li) => {
    const parts = line.split('|').map((x) => x.trim()); if (parts.length > 1 && /^pictures:/i.test(parts.at(-1))) parts.pop();
    const text = parts.at(-1).replace(/[०-९]/g, (d) => '०१२३४५६७८९'.indexOf(d));
    const devanagari = /[\u0900-\u097f]/.test(text);
    for (const m of text.matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
      const n = m[0].replace(/,/g, '').replace(/\.$/, ''); if (!n || seen.has('n' + n)) continue; seen.add('n' + n);
      const re = new RegExp(`(^|[^0-9.])${n.replace('.', '\\.')}([^0-9]|$)`);
      if (!re.test(corpus)) issues.push({ kind: 'number', text: m[0].replace(/[,.]+$/, ''), line: li + 1 });
    }
    if (!devanagari) for (const m of text.matchAll(/(?<![.!?]\s|^)\b([A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)*)/g)) {
      const t = m[1]; if (t.length < 4 || seen.has('w' + t) || /^(The|This|That|These|They|You|Your|And|But|Here|There|What|When|Why|How|Its|It's|So|Now|Just|Also|Then|If)$/.test(t)) continue; seen.add('w' + t);
      if (!corpus.includes(t.toLowerCase())) issues.push({ kind: 'name', text: t, line: li + 1 });
    }
  });
  return { ok: !issues.some((i) => i.kind === 'number'), issues };
}
