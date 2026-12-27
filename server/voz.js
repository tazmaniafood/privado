// Voz propia (Piper), en vivo. El programa se abre al necesitarlo y se apaga solo para devolver la memoria.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const DIR = process.env.VOZ_DIR || '/opt/hoytetoca-voz';
const PY = path.join(DIR, 'venv/bin/python');
const IDLE = Number(process.env.VOZ_ESPERA_MS) || 6 * 60e3, LIMIT = 45e3, MAX = 12;
export const RATE = 22050;
export const ready = () => ['venv/bin/python', 'enc.onnx', 'dec.onnx', 'voz.onnx.json'].every(f => fs.existsSync(path.join(DIR, f)));
const bad = (status, code) => Object.assign(new Error(code), { status, code });

let kid = null, buf = Buffer.alloc(0), idle, timer, now = null;
const line = [];

function finish(e) {
  const j = now; now = null; clearTimeout(timer);
  if (j) {
    if (j.first) console.log(`voz: primer sonido ${((j.first - j.t0) / 1e3).toFixed(2)} s, ${(j.n / 2 / RATE).toFixed(1)} s de audio en ${((Date.now() - j.t0) / 1e3).toFixed(1)} s${j.off ? ' (interrumpida)' : ''}`);
    e ? j.no(e) : j.ok();
  }
  next();
}
function start() {
  const k = kid = spawn(PY, [path.join(import.meta.dirname, 'voz.py'), DIR], {
    cwd: '/', stdio: ['pipe', 'pipe', 'pipe'],
    env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', PYTHONDONTWRITEBYTECODE: '1' },
  });
  buf = Buffer.alloc(0);
  try { fs.writeFileSync(`/proc/${k.pid}/oom_score_adj`, '600') } catch {}
  k.stdin.on('error', () => {});
  k.stderr.setEncoding('utf8').on('data', d => console.error(d.trim().slice(0, 400)));
  k.stdout.on('data', d => {
    if (k !== kid) return;
    buf = buf.length ? Buffer.concat([buf, d]) : d;
    while (buf.length >= 4) {
      const n = buf.readUInt32BE(0);
      if (n === 0xffffffff) { buf = buf.subarray(4); finish(bad(502, 'voice_error')); continue }
      if (buf.length < 4 + n) break;
      const pcm = Buffer.from(buf.subarray(4, 4 + n)); buf = buf.subarray(4 + n);
      if (!n) { finish(); continue }
      if (now && !now.off) { now.first ||= Date.now(); now.n += n; now.on(pcm) }
    }
  });
  const end = () => { if (k !== kid) return; kid = null; finish(bad(502, 'voice_error')) };
  k.on('error', e => { console.error('voz:', e.message); end() });
  k.on('close', end);
}
function next() {
  clearTimeout(idle);
  if (now) return;
  while (line.length && line[0].off) line.shift().ok();
  if (!line.length) { if (kid) { const k = kid; idle = setTimeout(() => k.kill(), IDLE); idle.unref() } return }
  now = line.shift(); now.t0 = Date.now();
  if (!kid) start();
  const k = kid;
  timer = setTimeout(() => k.kill('SIGKILL'), LIMIT);
  k.stdin.write(JSON.stringify({ t: now.t, s: now.s }) + '\n');
}
// Entrega el audio a "on" a medida que se crea. Sin texto, solo deja la voz preparada.
export function say(text, speed, res, on) {
  if (!ready()) throw bad(503, 'no_voice');
  if (line.length >= MAX) throw bad(429, 'busy');
  const s = Math.min(1.5, Math.max(.7, Number(speed) || 1));
  return new Promise((ok, no) => {
    const j = { t: text.replace(/\s+/g, ' ').trim().slice(0, 500), s, ok, no, on, n: 0, off: false };
    res.on('close', () => { if (j.off) return; j.off = true; if (now === j && j.first) kid?.kill('SIGUSR1') });
    line.push(j); next();
  });
}
export const stop = () => kid?.kill();
