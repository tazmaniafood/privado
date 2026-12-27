// Ofrece a la interfaz lo mismo que window.claude.use(), pero contra nuestro servidor.
(() => {
  const me = crypto.randomUUID(), err = (code, m) => Object.assign(new Error(m || code), { code });
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  let inside = false;
  async function api(path, o = {}) {
    let r;
    try { r = await fetch(path, { ...o, headers: { 'x-client': me, ...o.headers } }) }
    catch (e) { throw e.name === 'AbortError' ? err('cancelled') : err('network') }
    if (r.ok) return r;
    const code = (await r.json().catch(() => ({}))).error || 'server_error';
    if (r.status === 401 && code === 'no_session' && inside) { inside = false; location.reload() }
    throw Object.assign(err(code), { status: r.status });
  }
  const post = (p, b, o) => api(p, { method: 'POST', body: JSON.stringify(b), ...o, headers: { 'content-type': 'application/json' } });

  // ---- datos ----
  const cache = new Map(), subs = new Map(), dirty = new Set();
  let busy = 0, writes = 0, timer;
  // Se avisa a la interfaz solo cuando no queda nada por guardar, para no pisar lo que se está escribiendo.
  const flush = () => { clearTimeout(timer); timer = setTimeout(() => {
    if (busy) return;
    for (const c of dirty) { dirty.delete(c); const M = cache.get(c); if (M) for (const s of subs.get(c) || [])
      s.ok({ docs: [...M].map(([id, v]) => ({ id, data: () => v })), metadata: { fromCache: false } }) }
  }, 0) };
  const mark = c => { dirty.add(c); flush() };
  async function load(c) {
    for (let i = 0; ; i++) {
      try {
        const w = writes, rows = await (await api('/api/db/' + c)).json();
        if (busy || w !== writes) { await sleep(150); continue }   // había cambios en camino: se vuelve a leer
        cache.set(c, new Map(rows)); return mark(c);
      } catch (e) { if (e.status || i > 5) throw e; await sleep(1000 * 2 ** i) }
    }
  }
  const reloadAll = () => { for (const c of subs.keys()) load(c).catch(() => {}) };
  let es;
  function listen() {
    if (es) return;
    let first = true;
    es = new EventSource('/api/live');
    es.onopen = () => { if (!first) reloadAll(); first = false };
    es.onmessage = e => { const { from, col, id, v } = JSON.parse(e.data), M = cache.get(col); if (from === me || !M) return; v ? M.set(id, v) : M.delete(id); mark(col) };
    es.onerror = () => { if (es.readyState === 2) { es = null; api('/api/me').catch(() => {}); setTimeout(() => { if (inside) { listen(); reloadAll() } }, 5000) } };
  }
  async function save(path, v) {
    const [c, ...r] = path.split('/'), id = r.join('/'), M = cache.get(c), body = v && JSON.stringify(v);
    busy++; writes++;
    try {
      if (M) v ? M.set(id, v) : M.delete(id);
      for (let i = 0; ; i++) {
        try { await api(`/api/db/${c}/${encodeURIComponent(id)}`, v ? { method: 'PUT', body, headers: { 'content-type': 'application/json' } } : { method: 'DELETE' }); break }
        catch (e) { if ((e.status && e.status < 502) || i > 4) throw e; await sleep(1000 * 2 ** i) }
      }
    } finally { busy--; if (M) dirty.add(c); flush() }
  }
  const db = {
    doc: p => ({
      get: async () => { const [c, ...r] = p.split('/'), { v } = await (await api(`/api/db/${c}/${encodeURIComponent(r.join('/'))}`)).json(); return { exists: v !== null, data: () => v } },
      set: v => save(p, v), delete: () => save(p, null),
    }),
    collection: c => ({ onSnapshot(ok, no) {
      const s = { ok }; subs.has(c) ? subs.get(c).add(s) : subs.set(c, new Set([s]));
      listen(); load(c).catch(e => no?.(e)); return () => subs.get(c).delete(s);
    } }),
  };

  // ---- IA ----
  const b64 = b => new Promise((y, n) => { const f = new FileReader(); f.onload = () => y(f.result.split(',')[1]); f.onerror = n; f.readAsDataURL(b) });
  async function turn(body, signal, onText) {
    const r = await post('/api/ai', body, { signal }), rd = r.body.getReader(), dec = new TextDecoder();
    let buf = '', end;
    try {
      for (;;) {
        const { done, value } = await rd.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        let i; while ((i = buf.indexOf('\n')) >= 0) {
          const d = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
          if (d.t) onText(d.t); else if (d.error) throw err(d.error); else if (d.end) end = d.end;
        }
      }
    } catch (e) { throw signal?.aborted ? err('cancelled') : e.code ? e : err('network') }
    if (!end) throw err('network');
    return end;
  }
  async function sample(input, o = {}) {
    const messages = (typeof input === 'string' ? [{ role: 'user', content: input }] : input).map(m => ({ role: m.role, content: m.content }));
    if (o.images?.length) {
      const l = messages.at(-1), im = await Promise.all(o.images.map(async b => ({ type: 'image', source: { type: 'base64', media_type: b.type || 'image/jpeg', data: await b64(b) } })));
      l.content = [...im, { type: 'text', text: l.content }];
    }
    const T = o.tools || [], tools = T.map(t => ({ name: t.name, description: t.description, input_schema: t.inputSchema }));
    let text = '';
    for (let n = 0; n < 10; n++) {
      let part = '';
      const pre = text ? text + '\n\n' : '';
      const e = await turn({ messages, tools, tier: o.modelTier }, o.signal, t => { part += t; o.onText?.({ text: pre + part, delta: t }) });
      if (part) text = pre + part;
      if (e.stop !== 'tool_use') { if (!text.trim()) throw err(e.stop === 'refusal' ? 'refused' : 'upstream_error'); return { text } }
      messages.push({ role: 'assistant', content: e.content });
      const out = [];
      for (const c of e.content) if (c.type === 'tool_use') {
        let r, bad = false;
        try { r = await T.find(t => t.name === c.name).execute(c.input) } catch (x) { r = x?.message || 'Falló'; bad = true }
        out.push({ type: 'tool_result', tool_use_id: c.id, content: typeof r === 'string' ? r || 'ok' : JSON.stringify(r ?? 'ok'), ...(bad ? { is_error: true } : {}) });
      }
      messages.push({ role: 'user', content: out });
    }
    if (text) return { text };
    throw err('upstream_error');
  }
  const parse = t => {
    t = t.replace(/```(?:json)?/gi, '').trim();
    const i = t.search(/[[{]/), z = Math.max(t.lastIndexOf(']'), t.lastIndexOf('}'));
    return JSON.parse(t.slice(i, z + 1));
  };
  sample.json = async (p, o) => {
    try { return parse((await sample(p, o)).text) }
    catch (e) { if (!(e instanceof SyntaxError)) throw e }
    try { return parse((await sample(p + '\n\nResponde únicamente con JSON válido, sin nada más.', o)).text) }
    catch (e) { throw e instanceof SyntaxError ? err('bad_json') : e }
  };
  sample.limits = async () => ({ images: { maxCount: 4 }, tools: true });

  // ---- archivos ----
  const assets = {
    upload: async (blob, o = {}) => (await api('/api/files', { method: 'POST', body: blob, headers: { 'content-type': 'application/octet-stream', 'x-file-type': o.type || blob.type || '' } })).json(),
    delete: id => api('/api/files/' + id, { method: 'DELETE' }),
  };

  // Voz y dictado: null hace que la interfaz use los del navegador.
  const all = { db, sample, assets, tts: null, dictation: null };
  window.claude = { use: async n => all[n] ?? null };
  window.hoy = {
    me: async () => { const r = await (await api('/api/me')).json(); inside = true; return r },
    login: async (user, pass) => { const r = await (await post('/api/login', { user, pass })).json(); inside = true; return r },
    say: async (text, speed, signal) => (await post('/api/voz', { text, speed }, { signal })).blob(),
    logout: async () => { inside = false; await post('/api/logout', {}) },
    account: async b => (await post('/api/account', b)).json(),
  };
})();
