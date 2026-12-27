// Prueba el servidor completo contra un PostgreSQL de prueba (PGHOST/PGUSER/PGDATABASE) y una API de Claude simulada.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

if (!/prueba/.test(process.env.PGDATABASE || '')) throw new Error('PGDATABASE debe contener "prueba": estas pruebas borran datos.');
const PORT = 3999, B = `http://127.0.0.1:${PORT}`, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hoy-'));
let app, fake, db, au, ck = '', seen, mode = 'ok';
const call = (p, o = {}) => fetch(B + p, { ...o, headers: { origin: B, cookie: ck, 'x-real-ip': o.ip || '1.1.1.1', ...(o.body && !o.raw ? { 'content-type': 'application/json' } : {}), ...o.headers } });
const post = (p, b, o) => call(p, { method: 'POST', body: JSON.stringify(b), ...o });

before(async () => {
  fake = http.createServer(async (q, s) => {
    const p = []; for await (const c of q) p.push(c); seen = JSON.parse(Buffer.concat(p));
    if (mode === '401') { s.writeHead(401); return s.end('{}') }
    s.writeHead(200, { 'content-type': 'text/event-stream' });
    const e = o => s.write(`event: ${o.type}\ndata: ${JSON.stringify(o)}\n\n`);
    e({ type: 'message_start', message: { usage: { input_tokens: 1000000, output_tokens: 1 } } });
    e({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
    e({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Hola ñ' } });
    if (mode === 'cut') return setTimeout(() => s.destroy(), 200);
    e({ type: 'content_block_stop', index: 0 });
    e({ type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 't1', name: 'x', input: {} } });
    e({ type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"a":' } });
    e({ type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '1}' } });
    e({ type: 'content_block_stop', index: 1 });
    e({ type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 100000 } });
    e({ type: 'message_stop' }); s.end();
  }).listen(0, '127.0.0.1');
  await new Promise(r => fake.once('listening', r));
  db = await import('../server/db.js'); au = await import('../server/auth.js');
  await db.migrate(); await db.q('truncate docs, files, account, sessions, ai_usage');
  await au.setAccount('omar', 'clave-de-prueba');
  app = spawn(process.execPath, ['server/index.js'], { stdio: 'inherit', env: { ...process.env, PORT, DATA_DIR: dir, IA: 'api', ANTHROPIC_API_KEY: 'x', TOPE_USD: '5', ANTHROPIC_URL: 'http://127.0.0.1:' + fake.address().port } });
  for (let i = 0; i < 50; i++) { try { if ((await fetch(B + '/api/health')).ok) return } catch {} await new Promise(r => setTimeout(r, 100)) }
  throw new Error('no arrancó');
});
after(async () => { app.kill(); fake.close(); await db.pool.end(); fs.rmSync(dir, { recursive: true }) });

test('sin sesión no se ve nada', async () => {
  for (const p of ['/api/me', '/api/db/cards', '/api/live', '/_blob/00000000-0000-0000-0000-000000000000']) assert.equal((await call(p)).status, 401, p);
  assert.equal((await call('/')).status, 200);
  for (const p of ['/../package.json', '/%2e%2e/package.json', '/..%2fserver%2findex.js', '/lib/']) assert.equal((await call(p)).status, 404, p);
});
test('login, origen ajeno y límite de intentos', async () => {
  const d = { user: 'Omar', pass: 'clave-de-prueba' };
  assert.equal((await post('/api/login', d, { headers: { origin: 'https://malo.com', 'content-type': 'application/json' } })).status, 403);
  const all = await Promise.all(Array.from({ length: 8 }, () => post('/api/login', { user: 'omar', pass: 'no' }, { ip: '9.9.9.9' })));
  assert.equal(all.filter(r => r.status === 401).length, 6);
  assert.equal((await post('/api/login', d, { ip: '9.9.9.9' })).status, 429);
  const r = await post('/api/login', d); assert.equal(r.status, 200);
  const c = r.headers.get('set-cookie'); assert.match(c, /HttpOnly; Secure; SameSite=Strict/); ck = c.split(';')[0];
  assert.equal((await (await call('/api/me')).json()).user, 'omar');
});
test('datos: guardar, leer, avisar, borrar', async () => {
  const ac = new AbortController(), rd = (await call('/api/live', { signal: ac.signal })).body.getReader();
  const v = { z: 1, a: "comilla ' \" ñ ∫ \u0000 fin", 10: 'x' };
  assert.equal((await call('/api/db/tables/uno-1', { method: 'PUT', body: JSON.stringify(v) })).status, 200);
  let t = ''; while (!t.includes('uno-1')) t += new TextDecoder().decode((await rd.read()).value); ac.abort();
  assert.deepEqual(await (await call('/api/db/tables')).json(), [['uno-1', v]]);
  assert.equal((await call('/api/db/lock/main')).status, 404);
  await call('/api/db/tables/uno-1', { method: 'DELETE' });
  assert.deepEqual(await (await call('/api/db/tables/uno-1')).json(), { v: null });
});
test('archivos', async () => {
  const up = (b, ty) => call('/api/files', { method: 'POST', body: b, headers: { 'x-file-type': ty, 'content-type': 'application/octet-stream' } });
  const { id } = await (await up(Buffer.from('<script>'), 'text/html')).json(), r = await call('/_blob/' + id);
  assert.equal(await r.text(), '<script>'); assert.equal(r.headers.get('content-type'), 'application/octet-stream');
  assert.equal((await fetch(B + '/_blob/' + id)).status, 401);
  assert.equal((await call('/api/files/' + id, { method: 'DELETE' })).status, 200);
  assert.equal((await call('/_blob/' + id)).status, 404);
  const big = await up(Buffer.alloc(34 * 1048576), 'image/png').catch(() => null); assert.ok(!big || big.status === 413);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'uploads')), []);
});
test('IA: respuesta, herramientas, consumo y tope', async () => {
  const ask = () => post('/api/ai', { messages: [{ role: 'user', content: 'hola' }], model: 'otro-caro' });
  const lines = (await (await ask()).text()).trim().split('\n').map(JSON.parse);
  assert.equal(seen.model, 'claude-sonnet-5-6'); assert.equal(lines[0].t, 'Hola ñ');
  assert.deepEqual(lines[1].end.content[1].input, { a: 1 }); assert.equal(lines[1].end.stop, 'tool_use');
  assert.equal((await (await call('/api/me')).json()).usd, 3);
  mode = '401'; assert.equal((await (await ask()).json()).error, 'bad_key');
  mode = 'cut'; assert.match(await (await ask()).text(), /upstream_error/);
  mode = 'ok'; const r = await ask(); assert.equal(r.status, 429); assert.equal((await r.json()).error, 'cap');
});
test('cambiar clave cierra las demás sesiones', async () => {
  const old = ck;
  assert.equal((await post('/api/account', { user: 'omar', pass: 'otra-clave-larga', current: 'mala' })).status, 403);
  const r = await post('/api/account', { user: 'omar', pass: 'otra-clave-larga', current: 'clave-de-prueba' }); assert.equal(r.status, 200);
  assert.equal((await call('/api/me')).status, 401); ck = r.headers.get('set-cookie').split(';')[0];
  assert.notEqual(ck, old); assert.equal((await call('/api/me')).status, 200);
  await post('/api/logout', {}); assert.equal((await call('/api/me')).status, 401);
});
test('voz propia: exige sesión y avisa si no está instalada', async () => {
  assert.equal((await post('/api/voz', { text: 'hola' })).status, 401);
  const r = await post('/api/login', { user: 'omar', pass: 'otra-clave-larga' }); ck = r.headers.get('set-cookie').split(';')[0];
  const v = await post('/api/voz', { text: 'hola' }); assert.equal(v.status, 503); assert.equal((await v.json()).error, 'no_voice');
});
