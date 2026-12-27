// Servidor de "Sofía". Escucha solo en local; nginx pone el HTTPS delante.
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { COLS, migrate, pool, q } from './db.js';
import * as auth from './auth.js';
import * as ai from './ai.js';
import * as voz from './voz.js';

const PUB = path.resolve(import.meta.dirname, '../public');
const UP = path.join(process.env.DATA_DIR || '/var/lib/hoytetoca', 'uploads');
const PORT = Number(process.env.PORT) || 3000;
const FILE_MAX = 33 * 1048576, DISK_MIN = 2 * 1024 ** 3;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' data: blob:; worker-src 'self' blob:; media-src 'self' blob: data:; connect-src 'self' blob: data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

const fail = (status, code) => { throw Object.assign(new Error(code), { status, code }) };
const json = (res, o, status = 200, h = {}) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...h });
  res.end(JSON.stringify(o));
};
async function read(req, max) {
  if (!/^application\/json\b/.test(req.headers['content-type'] || '')) fail(415, 'bad_request');
  const p = []; let n = 0;
  for await (const c of req) { if ((n += c.length) > max) fail(413, 'too_large'); p.push(c) }
  try { return JSON.parse(Buffer.concat(p).toString('utf8')) } catch { fail(400, 'bad_request') }
}
const token = req => (req.headers.cookie || '').split(/;\s*/).find(c => c.startsWith(auth.COOKIE + '='))?.slice(auth.COOKIE.length + 1) || '';

// Avisos en vivo entre dispositivos
const live = new Set();
const tell = (from, col, id, v) => {
  const s = `data: ${JSON.stringify({ from, col, id, v })}\n\n`;
  for (const r of live) r.write(s);
};
const hangUp = () => { for (const r of live) r.end(); live.clear() };
setInterval(() => { for (const r of live) r.write(':\n\n') }, 25000).unref();

async function statics(p, res) {
  const f = path.join(PUB, p === '/' ? 'index.html' : p), type = TYPES[path.extname(f)];
  if (!f.startsWith(PUB + path.sep) || !type) fail(404, 'not_found');
  const st = await fsp.stat(f).catch(() => null);
  if (!st?.isFile()) fail(404, 'not_found');
  res.writeHead(200, { 'content-type': type, 'content-length': st.size, 'content-security-policy': CSP,
    'cache-control': p.startsWith('/lib/') ? 'public, max-age=604800' : 'no-cache' });
  await pipeline(fs.createReadStream(f), res);
}

async function handle(req, res) {
  const u = new URL(req.url, 'http://x'), m = req.method, ip = req.headers['x-real-ip'] || req.socket.remoteAddress;
  let p; try { p = decodeURIComponent(u.pathname) } catch { fail(400, 'bad_request') }
  if (p.includes('\0')) fail(400, 'bad_request');
  if (m !== 'GET' && m !== 'HEAD') {
    // Solo se aceptan cambios pedidos por la propia página.
    let o; try { o = new URL(req.headers.origin).host } catch { fail(403, 'origin') }
    if (o !== req.headers.host) fail(403, 'origin');
  }
  if (p === '/api/health') { await q('select 1'); return json(res, { ok: true }) }
  if (p === '/api/login' && m === 'POST') {
    const b = await read(req, 4096);
    if (typeof b?.user !== 'string' || typeof b.pass !== 'string' || b.pass.length > 500) fail(400, 'bad_request');
    if (!await auth.check(b.user.trim().toLowerCase(), b.pass, ip)) {
      console.warn('login fallido desde', ip);
      fail(401, 'bad_login');
    }
    return json(res, { user: await auth.username() }, 200, { 'set-cookie': auth.cookie(await auth.open()) });
  }
  if (!p.startsWith('/api/') && !p.startsWith('/_blob/')) { if (m !== 'GET' && m !== 'HEAD') fail(405, 'method'); return statics(p, res) }

  // De aquí en adelante, solo con sesión.
  const tk = token(req), ok = await auth.valid(tk);
  if (!ok) fail(401, 'no_session');
  if (ok === 'renew') res.setHeader('set-cookie', auth.cookie(tk));

  if (p === '/api/me' && m === 'GET') return json(res, { user: await auth.username(), usd: await ai.spent(), cap: ai.cap(), ai: ai.ready(), mode: ai.mode(), voice: voz.ready() });
  if (p === '/api/logout' && m === 'POST') { await auth.close(tk); return json(res, {}, 200, { 'set-cookie': auth.cookie('') }) }
  if (p === '/api/account' && m === 'POST') {
    const b = await read(req, 4096), user = String(b?.user || '').trim().toLowerCase(), pw = String(b?.pass || '');
    if (!user || user.length > 60 || pw.length > 500 || (pw && pw.length < auth.MIN)) fail(400, 'bad_request');
    if (!await auth.check(await auth.username(), String(b?.current || '').slice(0, 500), ip)) fail(403, 'bad_login');
    if (!pw) { await auth.setUsername(user); return json(res, { user }) }
    await auth.setAccount(user, pw); await auth.closeAll(); hangUp();
    return json(res, { user }, 200, { 'set-cookie': auth.cookie(await auth.open()) });
  }
  if (p === '/api/live' && m === 'GET') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
    res.write(':\n\n'); live.add(res); res.on('close', () => live.delete(res));
    return;
  }
  if (p === '/api/ai' && m === 'POST') return ai.run(await read(req, 30 * 1048576), res);

  if (p === '/api/voz' && m === 'POST') {
    const b = await read(req, 8192);
    if (typeof b?.text !== 'string') fail(400, 'bad_request');
    const wav = await voz.say(b.text, b.speed, res);   // sin texto: solo se prepara
    if (res.destroyed) return;
    if (!b.text.trim()) return json(res, {});
    res.writeHead(200, { 'content-type': 'audio/wav', 'content-length': wav.length, 'cache-control': 'no-store' });
    return res.end(wav);
  }

  let x = p.match(/^\/api\/db\/([a-z]+)(?:\/(.+))?$/s);
  if (x) {
    const [, col, id] = x, from = String(req.headers['x-client'] || '').slice(0, 40);
    if (!COLS.has(col) || (id && id.length > 200)) fail(404, 'not_found');
    if (m === 'GET' && !id) {
      const r = await q('select id, body from docs where col = $1 order by id', [col]);
      return json(res, r.rows.map(d => [d.id, d.body]));
    }
    if (m === 'GET') { const r = await q('select body from docs where col = $1 and id = $2', [col, id]); return json(res, { v: r.rows[0]?.body ?? null }) }
    if (m === 'PUT' && id) {
      const v = await read(req, 16 * 1048576);
      if (!v || typeof v !== 'object' || Array.isArray(v)) fail(400, 'bad_request');
      await q(`insert into docs(col, id, body) values($1, $2, $3)
        on conflict(col, id) do update set body = $3, updated = now()`, [col, id, JSON.stringify(v)]);
      if (col !== 'ink') tell(from, col, id, v);
      return json(res, {});
    }
    if (m === 'DELETE' && id) {
      await q('delete from docs where col = $1 and id = $2', [col, id]);
      if (col !== 'ink') tell(from, col, id, null);
      return json(res, {});
    }
  }
  if (p === '/api/files' && m === 'POST') {
    const d = await fsp.statfs(UP);
    if (d.bavail * d.bsize < DISK_MIN) fail(507, 'quota_or_state');
    const id = crypto.randomUUID(), f = path.join(UP, id), mime = String(req.headers['x-file-type'] || '').slice(0, 120);
    let n = 0;
    const lim = new Transform({ transform(c, _, cb) { n += c.length; cb(n > FILE_MAX ? Object.assign(new Error('grande'), { status: 413, code: 'too_large' }) : null, c) } });
    try {
      await pipeline(req, lim, fs.createWriteStream(f, { flags: 'wx', mode: 0o600 }));
      await q('insert into files(id, mime, size) values($1, $2, $3)', [id, /^[\w.+-]+\/[\w.+-]+$/.test(mime) ? mime : 'application/octet-stream', n]);
    } catch (e) { await fsp.rm(f, { force: true }); throw e }
    return json(res, { id });
  }
  x = p.match(/^\/(?:api\/files|_blob)\/([0-9a-f-]{36})$/);
  if (x) {
    const f = path.join(UP, x[1]);
    if (m === 'DELETE') { await q('delete from files where id = $1', [x[1]]); await fsp.rm(f, { force: true }); return json(res, {}) }
    if (m === 'GET') {
      const r = (await q('select mime from files where id = $1', [x[1]])).rows[0], st = r && await fsp.stat(f).catch(() => null);
      if (!st) fail(404, 'not_found');
      const safe = /^(image\/(png|jpeg|webp|gif|avif|heic|heif)|application\/pdf)$/.test(r.mime);
      res.writeHead(200, { 'content-type': safe ? r.mime : 'application/octet-stream', 'content-length': st.size,
        'content-disposition': safe ? 'inline' : 'attachment', 'content-security-policy': "default-src 'none'; sandbox", 'cache-control': 'private, max-age=86400' });
      return pipeline(fs.createReadStream(f), res);
    }
  }
  fail(404, 'not_found');
}

const server = http.createServer((req, res) => {
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('referrer-policy', 'no-referrer');
  res.setHeader('permissions-policy', 'microphone=(self), camera=(), geolocation=()');
  handle(req, res).catch(e => {
    if (!e.status && e.code !== 'ERR_STREAM_PREMATURE_CLOSE') console.error(req.method, req.url.split('?')[0], e);
    if (res.headersSent) return res.destroy();
    json(res, { error: e.status ? e.code : 'server_error' }, e.status || 500, e.status === 413 ? { connection: 'close' } : {});
  });
});

await migrate();
await fsp.mkdir(UP, { recursive: true, mode: 0o700 });
server.listen(PORT, '127.0.0.1', () => console.log('Sofía en 127.0.0.1:' + server.address().port));
const stop = () => { hangUp(); voz.stop(); server.close(() => pool.end().then(() => process.exit(0))); setTimeout(() => process.exit(0), 5000).unref() };
process.on('SIGTERM', stop); process.on('SIGINT', stop);
