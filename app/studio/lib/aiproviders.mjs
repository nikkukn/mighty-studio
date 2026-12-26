// Cloud AI providers for Mighty Studio (optional). Ollama stays the free, offline default; these let a user plug in
// their own API key for OpenAI, Anthropic (Claude), Google Gemini, OpenRouter or any OpenAI-compatible server
// (Groq, LM Studio, Together, a company proxy...). Keys stay on this computer in ai-settings.json and are sent only
// to the provider the user chose. Model ids in the studio look like "@openai/gpt-4.1-mini".
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const STUDIO = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const FILE = path.join(process.env.MM_HOME || STUDIO, 'ai-settings.json');

export const PROVIDERS = {
  openai: { name: 'OpenAI (ChatGPT)', kind: 'openai', base: 'https://api.openai.com/v1', keyUrl: 'https://platform.openai.com/api-keys' },
  anthropic: { name: 'Anthropic (Claude)', kind: 'anthropic', base: 'https://api.anthropic.com/v1', keyUrl: 'https://console.anthropic.com/settings/keys' },
  gemini: { name: 'Google Gemini', kind: 'gemini', base: 'https://generativelanguage.googleapis.com/v1beta', keyUrl: 'https://aistudio.google.com/apikey' },
  openrouter: { name: 'OpenRouter (hundreds of models, one key)', kind: 'openai', base: 'https://openrouter.ai/api/v1', keyUrl: 'https://openrouter.ai/keys' },
  custom: { name: 'Other OpenAI-compatible server (Groq, LM Studio, ...)', kind: 'openai', base: '', keyUrl: '' },
};

export function loadSettings() {
  try { const j = JSON.parse(fs.readFileSync(FILE, 'utf8')); return { providers: j.providers || {}, default: j.default || '' }; } catch { return { providers: {}, default: '' }; }
}
function saveSettings(s) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(s, null, 1), { mode: 0o600 });
  try { fs.chmodSync(FILE, 0o600); } catch { /* Windows */ }
}
const mask = (k) => (k ? `${'•'.repeat(6)}${String(k).slice(-4)}` : '');
// What the settings window may see: everything except the keys themselves.
export function publicSettings() {
  const s = loadSettings();
  const providers = Object.fromEntries(Object.entries(PROVIDERS).map(([id, p]) => { const c = s.providers[id] || {}; return [id, { name: p.name, keyUrl: p.keyUrl, needsBase: id === 'custom', base: c.base || p.base, hasKey: !!c.key, key: mask(c.key), models: c.models || [], enabled: !!c.enabled }]; }));
  return { providers, default: s.default, file: FILE };
}
// Saves one provider. An empty key field keeps the stored key; "remove" deletes it.
export function updateProvider(id, { key, base, models, enabled, remove } = {}) {
  if (!PROVIDERS[id]) throw new Error('Unknown provider ' + id);
  const s = loadSettings(); const c = s.providers[id] || {};
  if (remove) { delete s.providers[id]; if (s.default.startsWith(`@${id}/`)) s.default = ''; saveSettings(s); return publicSettings(); }
  if (key && !/^•+/.test(key)) c.key = String(key).trim();
  if (base !== undefined) c.base = String(base).trim().replace(/\/+$/, '');
  if (Array.isArray(models)) c.models = [...new Set(models.map((m) => String(m).trim()).filter(Boolean))].slice(0, 40);
  if (enabled !== undefined) c.enabled = !!enabled;
  s.providers[id] = c; saveSettings(s); return publicSettings();
}
export function setDefault(model) { const s = loadSettings(); s.default = String(model || ''); saveSettings(s); return publicSettings(); }

// Models the user switched on, as studio ids.
export function cloudModels() {
  const s = loadSettings();
  return Object.entries(s.providers).filter(([id, c]) => PROVIDERS[id] && c.enabled && c.key !== undefined && (c.key || id === 'custom') && (c.models || []).length)
    .flatMap(([id, c]) => c.models.map((m) => `@${id}/${m}`));
}
export const isCloud = (model) => String(model).startsWith('@');
function parse(model) {
  const m = /^@([a-z]+)\/(.+)$/.exec(String(model)); if (!m || !PROVIDERS[m[1]]) throw new Error('Unknown AI model ' + model);
  const s = loadSettings(); const c = s.providers[m[1]] || {};
  const p = PROVIDERS[m[1]];
  const base = (c.base || p.base || '').replace(/\/+$/, '');
  if (!base) throw new Error(`Set the server address for ${p.name} in AI settings.`);
  if (!c.key && m[1] !== 'custom') throw new Error(`Add your ${p.name} API key in AI settings.`);
  return { id: m[1], p, base, key: c.key || '', model: m[2] };
}

async function post(url, headers, body, ms) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) });
  const text = await r.text();
  if (!r.ok) { const e = new Error(`${r.status}: ${text.slice(0, 300)}`); e.status = r.status; e.body = text; throw e; }
  return JSON.parse(text);
}
// The first JSON object in a model's answer (cloud models sometimes wrap JSON in ``` fences or add a sentence).
export function extractJson(t) {
  const s = String(t).replace(/^\s*```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '');
  try { JSON.parse(s); return s; } catch { /* look for the object */ }
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  return a >= 0 && b > a ? s.slice(a, b + 1) : s;
}

// One prompt in, the model's text out (same contract as the Ollama generate()).
export async function cloudGenerate(model, prompt, { json = false, temperature = 0.6, maxTokens = 4096, timeoutMs = 240000 } = {}) {
  const c = parse(model);
  const sys = json ? 'Answer with one valid JSON object only. No markdown, no code fences, no text before or after it.' : '';
  let out = '';
  if (c.p.kind === 'openai') {
    const headers = { authorization: `Bearer ${c.key}` };
    if (c.id === 'openrouter') Object.assign(headers, { 'HTTP-Referer': 'https://github.com/nikkukn/mighty-studio', 'X-Title': 'Mighty Studio' });
    const body = { model: c.model, messages: [...(sys ? [{ role: 'system', content: sys }] : []), { role: 'user', content: prompt }], temperature };
    if (json) body.response_format = { type: 'json_object' };
    let j;
    try { j = await post(`${c.base}/chat/completions`, headers, body, timeoutMs); } catch (e) {
      // Some models accept only the default temperature, or no JSON mode: retry once without them.
      if (e.status === 400 && /temperature|response_format|json/i.test(e.body || '')) { delete body.temperature; if (/response_format|json/i.test(e.body || '')) delete body.response_format; j = await post(`${c.base}/chat/completions`, headers, body, timeoutMs); } else throw e;
    }
    out = j.choices?.[0]?.message?.content || '';
  } else if (c.p.kind === 'anthropic') {
    const body = { model: c.model, max_tokens: maxTokens, temperature: Math.min(1, temperature), messages: [{ role: 'user', content: prompt }], ...(sys ? { system: sys } : {}) };
    const j = await post(`${c.base}/messages`, { 'x-api-key': c.key, 'anthropic-version': '2023-06-01' }, body, timeoutMs);
    out = (j.content || []).filter((x) => x.type === 'text').map((x) => x.text).join('');
  } else if (c.p.kind === 'gemini') {
    const body = { contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature, maxOutputTokens: maxTokens, ...(json ? { responseMimeType: 'application/json' } : {}) }, ...(sys ? { systemInstruction: { parts: [{ text: sys }] } } : {}) };
    const j = await post(`${c.base}/models/${encodeURIComponent(c.model)}:generateContent`, { 'x-goog-api-key': c.key }, body, timeoutMs);
    out = (j.candidates?.[0]?.content?.parts || []).map((x) => x.text || '').join('');
  }
  if (!out.trim()) throw new Error(`${c.p.name} returned an empty answer.`);
  return json ? extractJson(out) : out;
}

// Lists the models a key can use, straight from the provider (so the list is never out of date).
export async function listModels(id, { key, base } = {}) {
  const p = PROVIDERS[id]; if (!p) throw new Error('Unknown provider ' + id);
  const saved = loadSettings().providers[id] || {};
  const k = key && !/^•+/.test(key) ? key.trim() : saved.key;
  const b = String(base || saved.base || p.base).replace(/\/+$/, '');
  if (!b) throw new Error('Enter the server address first.');
  if (!k && id !== 'custom') throw new Error('Enter your API key first.');
  const get = async (url, headers) => { const r = await fetch(url, { headers, signal: AbortSignal.timeout(20000) }); const t = await r.text(); if (!r.ok) throw new Error(`${p.name} said ${r.status}: ${t.slice(0, 200)}`); return JSON.parse(t); };
  let ids = [];
  if (p.kind === 'openai') ids = ((await get(`${b}/models`, k ? { authorization: `Bearer ${k}` } : {})).data || []).map((m) => m.id);
  else if (p.kind === 'anthropic') ids = ((await get(`${b}/models?limit=100`, { 'x-api-key': k, 'anthropic-version': '2023-06-01' })).data || []).map((m) => m.id);
  else if (p.kind === 'gemini') ids = ((await get(`${b}/models?pageSize=200`, { 'x-goog-api-key': k })).models || []).filter((m) => (m.supportedGenerationMethods || []).includes('generateContent')).map((m) => m.name.replace(/^models\//, ''));
  // Chat models first; embeddings, audio, image and moderation models are not useful here.
  return ids.filter((m) => !/embed|whisper|tts|dall-e|moderation|audio|realtime|transcribe|image|vision-preview|search-preview/i.test(m)).sort();
}

export async function testModel(model) {
  const t0 = Date.now();
  const r = await cloudGenerate(model, 'Reply with the JSON {"ok": true, "word": "ready"}.', { json: true, temperature: 0, maxTokens: 50, timeoutMs: 60000 });
  return { ok: /ready|true/i.test(r), ms: Date.now() - t0, sample: r.slice(0, 120) };
}
