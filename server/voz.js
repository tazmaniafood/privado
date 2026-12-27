// Voz propia (Piper). El programa se abre al necesitarlo y se apaga solo para devolver la memoria.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const DIR = process.env.VOZ_DIR || '/opt/hoytetoca-voz';
const PY = path.join(DIR, 'venv/bin/python'), MODEL = path.join(DIR, 'voz.onnx');
const IDLE = Number(process.env.VOZ_ESPERA_MS) || 4 * 60e3, LIMIT = 45e3, MAX = 12;
export const ready = () => fs.existsSync(PY) && fs.existsSync(MODEL) && fs.existsSync(MODEL + '.json');
const bad = (status, code) => Object.assign(new Error(code), { status, code });

let kid = null, buf = Buffer.alloc(0), idle, timer, now = null;
const line = [];

function start() {
  const k = kid = spawn(PY, [path.join(import.meta.dirname, 'voz.py'), MODEL], {
    cwd: '/', stdio: ['pipe', 'pipe', 'pipe'],
    env: { PATH: '/usr/bin:/bin', LANG: 'C.UTF-8', PYTHONDONTWRITEBYTECODE: '1', PYTHONUNBUFFERED: '1', ORT_DISABLE_TELEMETRY: '1' },
  });
  buf = Buffer.alloc(0);
  try { fs.writeFileSync(`/proc/${k.pid}/oom_score_adj`, '600') } catch {}
  k.stdin.on('error', () => {});
  k.stderr.setEncoding('utf8').on('data', d => console.error(d.trim().slice(0, 400)));
  k.stdout.on('data', d => {
    if (k !== kid) return;
    buf = Buffer.concat([buf, d]);
    while (buf.length >= 4 && buf.length >= 4 + buf.readUInt32BE(0)) {
      const n = buf.readUInt32BE(0), wav = Buffer.from(buf.subarray(4, 4 + n));
      buf = buf.subarray(4 + n);
      const j = now; now = null; clearTimeout(timer);
      if (j) n ? j.ok(wav) : j.no(bad(502, 'voice_error'));
      next();
    }
  });
  const end = () => { if (k !== kid) return; kid = null; clearTimeout(timer); const j = now; now = null; j?.no(bad(502, 'voice_error')); next() };
  k.on('error', e => { console.error('voz:', e.message); end() });
  k.on('close', end);
}
function next() {
  clearTimeout(idle);
  if (now) return;
  while (line.length && line[0].off) line.shift();
  if (!line.length) { if (kid) { const k = kid; idle = setTimeout(() => k.kill(), IDLE); idle.unref() } return }
  now = line.shift();
  if (!kid) start();
  const k = kid;
  timer = setTimeout(() => k.kill('SIGKILL'), LIMIT);
  k.stdin.write(JSON.stringify({ t: now.t, s: now.s }) + '\n');
}
export function say(text, speed, res) {
  if (!ready()) throw bad(503, 'no_voice');
  if (line.length >= MAX) throw bad(429, 'busy');
  const s = Math.min(1.5, Math.max(.7, Number(speed) || 1));
  return new Promise((ok, no) => {
    const j = { t: text.replace(/\s+/g, ' ').trim().slice(0, 500), s, ok, no, off: false };
    res.on('close', () => { j.off = true });
    line.push(j); next();
  });
}
export const stop = () => kid?.kill();
