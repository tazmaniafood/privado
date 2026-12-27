// Login de un solo usuario: scrypt, sesiones guardadas como hash y límite de intentos.
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { pool, q } from './db.js';

const scrypt = promisify(crypto.scrypt);
const OPT = { N: 65536, r: 8, p: 1, maxmem: 128 * 1024 * 1024 };
export const COOKIE = '__Host-hoytetoca';
const DAYS = 30, WINDOW = 15 * 60e3, MAX_FAILS = 6;
export const MIN = 10;

const sha = t => crypto.createHash('sha256').update(t).digest();
const derive = (p, salt) => scrypt(p.normalize('NFC'), salt, 64, OPT);

export async function setAccount(username, password) {
  const salt = crypto.randomBytes(16), hash = await derive(password, salt);
  await q(`insert into account(one, username, salt, hash) values(true, $1, $2, $3)
    on conflict(one) do update set username = $1, salt = $2, hash = $3`, [username, salt, hash]);
}
export const username = async () => (await q('select username from account')).rows[0]?.username ?? null;
export const setUsername = u => q('update account set username = $1', [u]);

const fails = new Map();
// Un cálculo a la vez: así una lluvia de intentos no agota la memoria del servidor.
let line = Promise.resolve(), waiting = 0;
function queued(f) {
  if (waiting >= 8) throw Object.assign(new Error('ocupado'), { status: 429, code: 'too_many' });
  waiting++;
  const r = line.then(f);
  line = r.catch(() => {}).finally(() => { waiting-- });
  return r;
}

export async function check(user, password, ip) {
  const now = Date.now();
  if (fails.size > 5000) for (const [k, v] of fails) if (v.until < now) fails.delete(k);
  const f = fails.get(ip);
  if (f && f.until > now && f.n >= MAX_FAILS)
    throw Object.assign(new Error('muchos intentos'), { status: 429, code: 'too_many' });
  // El intento se cuenta antes de comprobarlo, para que varios a la vez no se salten el límite.
  const e = f && f.until > now ? f : { n: 0, until: 0 };
  e.n++; e.until = now + WINDOW; fails.set(ip, e);
  const ok = await queued(async () => {
    const a = (await q('select * from account')).rows[0];
    const h = await derive(password, a?.salt ?? Buffer.alloc(16));
    return !!a && crypto.timingSafeEqual(h, a.hash) && user === a.username;
  });
  if (ok) fails.delete(ip);
  return ok;
}

export async function open() {
  const token = crypto.randomBytes(32).toString('base64url');
  await q('delete from sessions where expires < now()');
  await q(`insert into sessions(token, expires) values($1, now() + interval '${DAYS} days')`, [sha(token)]);
  return token;
}
export async function valid(token) {
  if (!token) return false;
  const r = (await q('select seen < now() - interval \'1 day\' as old from sessions where token = $1 and expires > now()', [sha(token)])).rows[0];
  if (r?.old) await q(`update sessions set seen = now(), expires = now() + interval '${DAYS} days' where token = $1`, [sha(token)]);
  return r ? (r.old ? 'renew' : 'ok') : false;
}
export const close = token => q('delete from sessions where token = $1', [sha(token)]);
export const closeAll = () => q('delete from sessions');
export const cookie = t => `${COOKIE}=${t}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${t ? DAYS * 86400 : 0}`;
export const end = () => pool.end();
