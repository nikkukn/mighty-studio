// Research popup: search official sources, read them, then let the local AI write from them (with a fact check)
// or insert sentences you select yourself. Opens above any other window and returns text to the box it came from.
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const BADGE = { official: ['OFFICIAL', '#1f4535', '#9fe3bf'], reference: ['REFERENCE', '#1c2a4a', '#9fb8f0'], other: ['OTHER SITE', '#3a3320', '#e8d48a'] };
export function pickModel(models, kind = 'text') {
  const saved = localStorage.getItem('studio-model-' + kind); if (saved && models.includes(saved)) return saved;
  const def = typeof window !== 'undefined' && window.__msPreferredModel; if (def && models.includes(def)) return def; // default chosen in AI settings
  const pref = kind === 'svg' ? [/coder/, /qwen/, /llama3\.2/] : kind === 'hi' ? [/gemma/, /qwen2\.5:(?!.*coder)/, /llama3\.2/, /^(?!.*coder)/] : [/llama3\.2/, /qwen2\.5:(?!.*coder)/, /gemma|mistral|phi/, /^(?!.*coder)/];
  for (const r of pref) { const m = models.find((x) => r.test(x) && !(kind === 'text' && /coder/.test(x)) && !/8b|13b|70b/.test(x)); if (m) return m; }
  return models[0] || '';
}
export const modelOptions = (models, kind) => { const d = pickModel(models, kind); return models.map((m) => `<option ${m === d ? 'selected' : ''}>${esc(m)}</option>`).join(''); };

// opts: { api, toast, ai: {ok, models}, mode: 'video'|'scene', topic, scenes, length, onInsert(text, sources, how) }
export function openResearch(opts) {
  const { api, toast } = opts; const ai = opts.ai || { ok: false, models: [] };
  const wrap = document.createElement('div'); wrap.className = 'modal'; wrap.style.zIndex = 70;
  wrap.innerHTML = `<div class="sheet" style="width:min(1180px,96vw)">
    <h2>Research ${opts.mode === 'scene' ? 'this scene' : 'the script'}</h2>
    <div class="row gap"><select id="rsLang" style="flex:none;width:150px" title="Script language"><option value="en" ${opts.language === 'hi' ? '' : 'selected'}>English script</option><option value="hi" ${opts.language === 'hi' ? 'selected' : ''}>हिन्दी script</option></select><input id="rsQ" placeholder="Topic, e.g. latest government scheme for farmers" value="${esc(opts.topic || '')}" style="flex:4"><button id="rsGo" class="primary" style="flex:1">Search</button></div>
    <div class="row gap small" style="justify-content:flex-start;gap:14px">
      <label style="flex:none"><input type="checkbox" id="rsPib" checked> Government press releases (PIB)</label>
      <label style="flex:none"><input type="checkbox" id="rsGov" checked> Government websites (gov.in, nic.in, myScheme)</label>
      <label style="flex:none"><input type="checkbox" id="rsWiki" checked> Wikipedia</label>
      <label style="flex:none"><input type="checkbox" id="rsWeb"> Other websites</label></div>
    <div class="grid2" style="margin-top:10px;align-items:start">
      <div><h3>1 · Results <span id="rsCount" class="muted small"></span></h3><div id="rsRes" class="list" style="max-height:44vh;overflow:auto"><p class="muted small">Search to see pages. Official pages come first, newest first where they have dates.</p></div>
        <button id="rsRead" class="wide" disabled>Read selected</button></div>
      <div><h3>2 · Sources you read</h3><div id="rsSrc" style="max-height:44vh;overflow:auto"><p class="muted small">Tick results and press "Read selected". You can select sentences in a source and press "Add selection".</p></div></div>
    </div>
    <h3 style="margin-top:12px">3 · Script</h3>
    <div class="row gap" style="align-items:flex-end">
      <div class="field" style="flex:2"><label>AI model</label><select id="rsModel" ${ai.ok ? '' : 'disabled'}>${ai.ok ? modelOptions(ai.models, opts.language === 'hi' ? 'hi' : 'text') : '<option>Ollama not running</option>'}</select></div>
      ${opts.mode === 'scene' ? '' : `<div class="field"><label>Scenes</label><input id="rsScenes" type="number" min="2" max="12" value="${opts.scenes || 6}"></div><div class="field"><label>Seconds</label><input id="rsLen" type="number" min="5" value="${opts.length || 30}"></div>`}
      <div class="field" style="flex:2"><button id="rsWrite" class="wide primary" disabled>Write from these sources</button></div></div>
    <div id="rsFactsWrap" class="hidden" style="margin-top:8px"><div class="row" style="gap:8px;align-items:center"><b style="flex:none">Key facts found</b><span class="muted small" style="flex:3">Edit, delete or add facts (one per line). The script uses only these.</span><button id="rsRewrite" style="flex:none">Rewrite from these facts</button></div><textarea id="rsFacts" rows="5" style="margin-top:4px"></textarea></div>
    <div id="rsAIst" class="muted small">${ai.ok ? '' : 'AI writing needs a model: start Ollama or connect a cloud AI (click the AI button at the top). You can still add sentences you select from the sources.'}</div>
    <textarea id="rsOut" rows="${opts.mode === 'scene' ? 3 : 7}" placeholder="${opts.mode === 'scene' ? 'Narration for this scene' : 'LABEL | Headline | Narration | pictures: English nouns, one line per scene'}"></textarea>
    <div id="rsCheck"></div>
    <div class="row gap" style="margin-top:10px"><span class="muted small" style="flex:3">Facts come only from the pages you read. Check everything before publishing, especially amounts, dates and who is eligible.</span>
      <button id="rsCancel">Cancel</button><button id="rsAppend">Add to the end</button><button id="rsInsert" class="primary">Replace with this</button></div></div>`;
  document.body.append(wrap);
  let results = [], sources = [];
  const close = () => wrap.remove();
  wrap.addEventListener('pointerdown', (e) => { if (e.target === wrap) close(); });
  $('#rsCancel', wrap).onclick = close;
  const setBusy = (btn, on, label) => { btn.disabled = on; if (label) btn.textContent = label; };
  const drawResults = () => {
    $('#rsRes', wrap).innerHTML = results.map((r, i) => { const [t, bg, fg] = BADGE[r.kind] || BADGE.other; return `<div class="item" style="align-items:flex-start"><input type="checkbox" data-i="${i}" ${r.picked ? 'checked' : ''} style="margin-top:4px"><div><span style="background:${bg};color:${fg};font-size:10px;padding:1px 6px;border-radius:8px">${t}</span> <span class="muted small">${esc(new URL(r.url).hostname.replace(/^www\./, ''))}${r.date ? ' · ' + esc(r.date) : ''}</span><b><a href="${esc(r.url)}" target="_blank" rel="noopener" style="color:inherit">${esc(r.title)}</a></b><span class="muted small">${esc(r.snippet)}</span></div></div>`; }).join('') || '<p class="muted">No results. Try other words, or tick "Other websites".</p>';
    $$('#rsRes input[type=checkbox]', wrap).forEach((c) => c.onchange = () => { results[+c.dataset.i].picked = c.checked; const n = results.filter((r) => r.picked).length; $('#rsRead', wrap).disabled = !n; $('#rsRead', wrap).textContent = n ? `Read selected (${n})` : 'Read selected'; });
  };
  const drawSources = () => {
    $('#rsSrc', wrap).innerHTML = sources.map((s, i) => `<div style="border:1px solid var(--line);border-radius:8px;padding:8px;margin-bottom:8px"><div class="row" style="gap:6px"><b style="flex:4">${esc(s.title)}</b><button data-rm="${i}" style="flex:0">Remove</button></div><div class="muted small">${esc(new URL(s.url).hostname)}${s.date ? ' · ' + esc(s.date) : ''} · ${s.text.length.toLocaleString()} characters</div>${s.warning ? `<div class="small" style="color:#e8d48a;margin-top:4px">⚠ ${esc(s.warning)} <a href="${esc(s.url)}" target="_blank" rel="noopener" style="color:#9fb8f0">Open page</a></div>` : ''}<div class="srctext" style="max-height:150px;overflow:auto;white-space:pre-wrap;font-size:12px;margin-top:6px;background:#0f1014;padding:6px;border-radius:6px;user-select:text">${esc(s.text.slice(0, 6000))}${s.text.length > 6000 ? '\n…' : ''}</div><button data-sel="${i}" style="margin-top:6px">Add selection</button></div>`).join('') || '<p class="muted small">Nothing read yet.</p>';
    $$('[data-rm]', wrap).forEach((b) => b.onclick = () => { sources.splice(+b.dataset.rm, 1); drawSources(); });
    $$('[data-sel]', wrap).forEach((b) => b.onclick = () => { const t = String(window.getSelection()).replace(/\s+/g, ' ').trim(); if (!t) return toast('Select some text in that source first.', true); const out = $('#rsOut', wrap); out.value = (out.value ? out.value + (opts.mode === 'scene' ? ' ' : '\n') : '') + (opts.mode === 'scene' ? t : `NOTE | ${t.split(' ').slice(0, 4).join(' ')} | ${t}`); check(); });
    $('#rsWrite', wrap).disabled = !sources.length || !ai.ok;
  };
  const check = async () => {
    const text = $('#rsOut', wrap).value; if (!text.trim() || !sources.length) { $('#rsCheck', wrap).innerHTML = ''; return; }
    const c = await api('/api/research/check', { method: 'POST', body: { text, sources } }); showCheck(c);
  };
  const showCheck = (c) => {
    const nums = c.issues.filter((i) => i.kind === 'number'), names = c.issues.filter((i) => i.kind === 'name');
    $('#rsCheck', wrap).innerHTML = `<div class="hint" style="${nums.length ? 'border-color:#d8402f;background:#2a1714;color:#ffb3a8' : 'border-color:#2f6b52;background:#132a20;color:#9fe3bf'}">${nums.length ? `<b>Not found in your sources:</b> ${nums.map((i) => `<span class="kbd">${esc(i.text)}</span> (line ${i.line})`).join(', ')}. Fix or delete these before inserting.` : 'Every number and date in the script appears in your sources.'}${names.length ? `<br><span style="color:#e8d48a">Names to double-check (not found word for word): ${names.map((i) => esc(i.text)).join(', ')}</span>` : ''}</div>`;
  };
  $('#rsOut', wrap).addEventListener('input', () => { clearTimeout(check.t); check.t = setTimeout(check, 600); });
  const go = async () => {
    const btn = $('#rsGo', wrap); setBusy(btn, true, 'Searching…');
    try {
      const r = await api('/api/research/search', { method: 'POST', body: { query: $('#rsQ', wrap).value, sources: { pib: $('#rsPib', wrap).checked, govt: $('#rsGov', wrap).checked, wiki: $('#rsWiki', wrap).checked, web: $('#rsWeb', wrap).checked }, language: $('#rsLang', wrap).value } });
      results = r.results; drawResults(); $('#rsCount', wrap).textContent = `${results.length} found`;
      if (r.errors.length) toast('Some sources did not answer: ' + r.errors.join('; '), true, 7000);
    } catch (e) { toast(e.message, true, 7000); }
    setBusy(btn, false, 'Search');
  };
  $('#rsGo', wrap).onclick = go; $('#rsQ', wrap).addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  $('#rsRead', wrap).onclick = async () => {
    const btn = $('#rsRead', wrap); const picked = results.filter((r) => r.picked && !sources.some((s) => s.url === r.url)); setBusy(btn, true, 'Reading…');
    const got = await Promise.allSettled(picked.map((r) => api('/api/research/read', { method: 'POST', body: { url: r.url, snippet: r.snippet } })));
    got.forEach((g, i) => { if (g.status === 'fulfilled') sources.push({ ...g.value, title: g.value.title || picked[i].title, date: g.value.date || picked[i].date }); else toast(`${picked[i].title}: ${g.reason.message}`, true, 7000); });
    results.forEach((r) => { r.picked = false; }); drawResults(); drawSources(); setBusy(btn, true, 'Read selected');
  };
  const write = async (useFacts) => {
    if (!useFacts && sources.reduce((n, x) => n + x.text.length, 0) < 1200 && !confirm('Your sources contain very little text, so the script may be thin or vague. Write anyway? (Better: read another result, or copy details from the page with "Add selection".)')) return;
    const btn = $('#rsWrite', wrap), st = $('#rsAIst', wrap); const model = $('#rsModel', wrap).value; const lang = $('#rsLang', wrap).value; localStorage.setItem('studio-model-' + (lang === 'hi' ? 'hi' : 'text'), model);
    const facts = useFacts ? $('#rsFacts', wrap).value.split('\n').map((x) => x.replace(/^\s*[-•\d.)]+\s*/, '').trim()).filter(Boolean) : null;
    setBusy(btn, true, 'Working…'); $('#rsRewrite', wrap).disabled = true;
    st.textContent = (useFacts ? 'Writing from your facts' : 'Step 1: finding the key facts · Step 2: writing') + (lang === 'hi' ? ' · Step 3: translating to Hindi and checking every line (1–3 minutes)…' : ' (about 1 minute)…');
    try {
      const r = await api('/api/ai/from-sources', { method: 'POST', body: { model, language: lang, topic: $('#rsQ', wrap).value, mode: opts.mode, facts, scenes: +($('#rsScenes', wrap)?.value || 6), length: +($('#rsLen', wrap)?.value || 30), sources: sources.map(({ title, url, date, text }) => ({ title, url, date, text })) } });
      $('#rsFacts', wrap).value = (r.facts || []).join('\n'); $('#rsFactsWrap', wrap).classList.remove('hidden');
      $('#rsOut', wrap).value = r.text; showCheck(r.check); st.textContent = r.note || 'Done. Check the facts and the script, edit anything, then insert it.'; wrap.dataset.title = r.title || '';
    } catch (e) { st.textContent = e.message; }
    setBusy(btn, false, 'Write from these sources'); $('#rsRewrite', wrap).disabled = false;
  };
  $('#rsWrite', wrap).onclick = () => write(false);
  $('#rsRewrite', wrap).onclick = () => write(true);
  const insert = (how) => { const text = $('#rsOut', wrap).value.trim(); if (!text) return toast('The script box is empty.', true);
    if ($('#rsCheck .kbd', wrap) && !confirm('Some numbers or dates are not in your sources (shown in red). Insert anyway?')) return; opts.onInsert(text, sources.map(({ title, url, date, kind }) => ({ title, url, date, kind })), how, wrap.dataset.title || ''); close(); };
  $('#rsInsert', wrap).onclick = () => insert('replace'); $('#rsAppend', wrap).onclick = () => insert('append');
  drawSources(); setTimeout(() => $('#rsQ', wrap).focus(), 50); if (opts.topic) go();
}
