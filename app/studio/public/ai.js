// AI settings window: free local AI (Ollama) and optional cloud AI with the user's own API key.
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const EXAMPLE = { openai: 'for example: gpt-4.1-mini', anthropic: 'for example: claude-sonnet-5-5', gemini: 'for example: gemini-2.5-flash', openrouter: 'for example: meta-llama/llama-3.3-70b-instruct', custom: 'for example: llama-3.3-70b-versatile' };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ctx: { api, toast, modal, refreshAI }
export async function openAISettings(ctx) {
  const { api, toast, modal } = ctx;
  let ai = await ctx.refreshAI();
  let S = await api('/api/ai/settings');
  const b = modal.open('<div id="aiset"></div>', true);
  const draw = () => {
    const allModels = ai.models || [];
    const cards = Object.entries(S.providers).map(([id, p]) => `
      <div class="aicard" data-prov="${id}">
        <div class="row gap" style="align-items:center"><b style="flex:1">${esc(p.name)}</b>
          <label class="small" style="display:inline;width:auto"><input type="checkbox" data-k="enabled" ${p.enabled ? 'checked' : ''}> Use</label></div>
        <div class="row gap" style="margin-top:8px">
          ${p.needsBase ? `<div class="field" style="flex:2"><label>Server address</label><input data-k="base" value="${esc(p.base)}" placeholder="https://api.groq.com/openai/v1  or  http://localhost:1234/v1"></div>` : ''}
          <div class="field" style="flex:2"><label>API key ${p.keyUrl ? `<a href="${esc(p.keyUrl)}" target="_blank" class="small">get a key</a>` : '(if the server needs one)'}</label><input data-k="key" type="password" autocomplete="off" value="${esc(p.key)}" placeholder="paste your key"></div>
          <div class="field" style="flex:1"><label>&nbsp;</label><button data-a="list">Load models</button></div>
        </div>
        <div class="field"><label>Models to use (one per line, or pick from "Load models")</label>
          <textarea data-k="models" rows="${Math.max(1, Math.min(4, p.models.length))}" placeholder="${esc(EXAMPLE[id] || 'model name')}">${esc(p.models.join('\n'))}</textarea></div>
        <div data-list class="small" style="max-height:150px;overflow:auto"></div>
        <div class="row gap" style="margin-top:6px"><button data-a="save">Save</button>${p.hasKey ? '<button data-a="remove">Remove key</button>' : ''}<span data-st class="muted small" style="flex:1"></span></div>
      </div>`).join('');
    $('#aiset', b).innerHTML = `<style>#aiset{text-align:left}#aiset a{color:#ffce00}#aiset .aicard{border:1px solid #2c2c34;border-radius:10px;padding:10px 12px;margin:8px 0;text-align:left}#aiset .aicard label{text-align:left;display:block}#aiset .aicard .field{margin:4px 0}#aiset .aicard textarea{min-height:0}#aiset .aicard button{width:auto;padding:6px 14px}#aiset h3{margin:14px 0 6px}</style><h2>AI settings</h2>
      <p class="muted">The <b>built-in layout</b> needs no AI. An AI model writes scripts, checks facts against your sources, designs scenes and draws new pictures. Pick a free local model (Ollama) or connect a cloud AI with your own key.</p>
      <h3>1 · Local AI: Ollama (free, private, works offline)</h3>
      <p>${ai.ollama ? `<span style="color:#9fe3bf">Running</span> at ${esc(ai.base)}. Models: ${esc((allModels.filter((m) => !m.startsWith('@')).join(', ')) || 'none yet')}` : '<span style="color:#e8a08a">Not running.</span>'}
        <button id="aiRecheck" class="small">Check again</button></p>
      <div class="hint">Set up once: install Ollama from <a href="https://ollama.com/download" target="_blank">ollama.com</a>, open it, then in a terminal run
        <span class="kbd">ollama pull qwen2.5:3b</span> (English, about 2 GB) or <span class="kbd">ollama pull gemma3:4b</span> (better Hindi, about 3 GB).
        Small models make more mistakes: always check facts.</div>
      <h3 style="margin-top:14px">2 · Cloud AI (optional, your own key)</h3>
      <div class="hint">Your key is saved only on this computer (${esc(S.file)}) and sent only to the provider you choose. When you use a cloud model, your script text and the source pages you picked are sent to that provider. They charge your account for use.</div>
      ${cards}
      <h3 style="margin-top:14px">3 · Default model</h3>
      <div class="row gap"><div class="field" style="flex:2"><select id="aiDefault"><option value="">Automatic (best local model)</option>${allModels.map((m) => `<option ${m === S.default ? 'selected' : ''}>${esc(m)}</option>`).join('')}</select></div>
        <button id="aiTest">Test it</button><span id="aiTestSt" class="muted small" style="flex:1"></span></div>
      <div class="row gap" style="margin-top:10px"><span style="flex:1"></span><button id="aiClose">Done</button></div>`;
    wire();
  };
  const readCard = (card) => ({ provider: card.dataset.prov, enabled: $('[data-k=enabled]', card).checked, key: $('[data-k=key]', card).value, base: $('[data-k=base]', card)?.value, models: $('[data-k=models]', card).value.split('\n') });
  const reload = async () => { S = await api('/api/ai/settings'); ai = await ctx.refreshAI(); draw(); };
  const wire = () => {
    $('#aiClose', b).onclick = () => modal.close();
    $('#aiRecheck', b).onclick = reload;
    $('#aiDefault', b).onchange = async (e) => { S = await api('/api/ai/settings', { method: 'POST', body: { default: e.target.value } }); await ctx.refreshAI(); toast(e.target.value ? 'Default AI: ' + e.target.value : 'Default AI: automatic'); };
    $('#aiTest', b).onclick = async () => {
      const m = $('#aiDefault', b).value; const st = $('#aiTestSt', b);
      if (!m) return (st.textContent = 'Pick a model first.');
      if (!m.startsWith('@')) return (st.textContent = 'Local models are tested when you use them (Ollama is ' + (ai.ollama ? 'running' : 'not running') + ').');
      st.textContent = 'Testing…';
      try { const r = await api('/api/ai/test', { method: 'POST', body: { model: m } }); st.textContent = r.ok ? `Works (${(r.ms / 1000).toFixed(1)} s).` : 'Answered, but not as expected: ' + r.sample; } catch (e) { st.textContent = 'Failed: ' + e.message; }
    };
    $$('[data-prov]', b).forEach((card) => {
      const st = $('[data-st]', card);
      $('[data-a=save]', card).onclick = async () => { const v = readCard(card); if (v.models.filter(Boolean).length) v.enabled = v.enabled || true; try { S = await api('/api/ai/settings', { method: 'POST', body: v }); toast('Saved ' + S.providers[v.provider].name); await reload(); } catch (e) { st.textContent = e.message; } };
      $('[data-a=remove]', card)?.addEventListener('click', async () => { if (!confirm('Remove the saved key for this provider?')) return; await api('/api/ai/settings', { method: 'POST', body: { provider: card.dataset.prov, remove: true } }); await reload(); });
      $('[data-a=list]', card).onclick = async () => {
        const v = readCard(card); st.textContent = 'Loading models…';
        try {
          const r = await api('/api/ai/list-models', { method: 'POST', body: v });
          st.textContent = `${r.models.length} models. Tick the ones to use, then Save.`;
          const chosen = new Set(v.models.map((x) => x.trim()).filter(Boolean));
          $('[data-list]', card).innerHTML = r.models.map((m) => `<label style="display:inline-block;width:32%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"><input type="checkbox" value="${esc(m)}" ${chosen.has(m) ? 'checked' : ''}> ${esc(m)}</label>`).join('');
          $$('[data-list] input', card).forEach((x) => x.onchange = () => {
            const ta = $('[data-k=models]', card); const cur = new Set(ta.value.split('\n').map((s) => s.trim()).filter(Boolean));
            if (x.checked) cur.add(x.value); else cur.delete(x.value); ta.value = [...cur].join('\n');
          });
        } catch (e) { st.textContent = e.message; }
      };
    });
  };
  draw();
}
