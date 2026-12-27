// Claude con la cuenta de Omar: ejecuta Claude Code sin herramientas, solo para que lea la pregunta y conteste.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const BIN = process.env.CLAUDE_BIN || '/usr/bin/claude';
const HOME = process.env.DATA_DIR || '/var/lib/hoytetoca', CWD = path.join(HOME, 'claude');
const LIMIT = 4 * 60e3, OPEN = '<accion>', SHUT = '</accion>';
const fail = (status, code) => { throw Object.assign(new Error(code), { status, code }) };

// De una en una: cada pregunta abre un proceso y el servidor tiene 2 GB.
const line = []; let busy = false;
const enter = signal => new Promise((go, no) => {
  if (!busy) { busy = true; return go() }
  if (line.length >= 12) return no(Object.assign(new Error('fila'), { status: 429, code: 'busy' }));
  const me = { go };
  line.push(me);
  signal.addEventListener('abort', () => { const i = line.indexOf(me); if (i >= 0) { line.splice(i, 1); no(new Error('cancelado')) } }, { once: true });
});
const leave = () => { const n = line.shift(); n ? n.go() : busy = false };

const flat = c => typeof c === 'string' ? c : c.map(b => b.type === 'text' ? b.text
  : b.type === 'tool_use' ? OPEN + JSON.stringify({ name: b.name, input: b.input }) + SHUT
  : b.type === 'tool_result' ? `<resultado${b.is_error ? ' error="sí"' : ''}>${b.content}</resultado>` : '').filter(Boolean).join('\n');

export function prompt(messages, tools = []) {
  const images = messages.flatMap(m => Array.isArray(m.content) ? m.content.filter(b => b.type === 'image') : []);
  const text = messages.length === 1 ? flat(messages[0].content)
    : 'Esta es la conversación hasta ahora. Escribe solo la siguiente respuesta del asistente, sin poner "Asistente:".\n\n'
      + messages.map(m => `<${m.role === 'user' ? 'usuario' : 'asistente'}>\n${flat(m.content)}\n</${m.role === 'user' ? 'usuario' : 'asistente'}>`).join('\n\n');
  const system = 'Eres Sofía, la asistente de una app personal de estudio y organización que también se llama Sofía. Funcionas con Claude, de Anthropic. Sigue las instrucciones del mensaje y responde directamente.'
    + (tools.length ? `\n\nPuedes hacer cambios en la app con estas acciones:\n${tools.map(t => `- ${t.name}: ${t.description} Parámetros: ${JSON.stringify(t.input_schema)}`).join('\n')}\n`
      + `Para usarlas, termina tu mensaje con una línea por acción, con este formato exacto, y no escribas nada después:\n${OPEN}{"name":"nombre","input":{}}${SHUT}\n`
      + 'Recibirás el resultado y entonces contestas. No digas que hiciste algo antes de ver su resultado. Nunca menciones este formato.' : '');
  return { system, content: [...images, { type: 'text', text }] };
}

// Separa el texto visible de las acciones, sin mostrar una etiqueta a medio llegar.
export function splitter(send, on) {
  let all = '', shown = 0;
  const safe = () => {
    if (!on) return all.length;
    const i = all.indexOf(OPEN); if (i >= 0) return i;
    for (let n = Math.min(OPEN.length - 1, all.length); n > 0; n--) if (OPEN.startsWith(all.slice(-n))) return all.length - n;
    return all.length;
  };
  return {
    add(t) { all += t; const s = safe(); if (s > shown) { send(all.slice(shown, s)); shown = s } },
    end(names) {
      const i = on ? all.indexOf(OPEN) : -1, text = (i < 0 ? all : all.slice(0, i)).trimEnd(), content = text ? [{ type: 'text', text }] : [];
      if (i < 0 && all.length > shown) send(all.slice(shown));
      if (i >= 0) for (const m of all.slice(i).matchAll(/<accion>([\s\S]*?)<\/accion>/g)) {
        try { const a = JSON.parse(m[1]); if (names.includes(a.name)) content.push({ type: 'tool_use', id: 'a_' + crypto.randomUUID(), name: a.name, input: a.input || {} }) } catch {}
      }
      return { content, stop: content.some(b => b.type === 'tool_use') ? 'tool_use' : 'end_turn' };
    },
  };
}

const code = (e, t = '') => /authentication|oauth|account_on_hold/.test(e || '') || /not logged in|invalid (api key|bearer)|\/login|setup-token|authenticat/i.test(t) ? 'bad_login_claude'
  : /rate_limit|billing/.test(e || '') || /(usage|session|weekly|hit your).{0,20}limit/i.test(t) ? 'rate_limited' : e === 'overloaded' ? 'busy' : 'upstream_error';

export async function run(body, model, res) {
  if (!process.env.CLAUDE_CODE_OAUTH_TOKEN) fail(503, 'no_account');
  if (!fs.existsSync(BIN)) fail(503, 'no_claude');
  const ac = new AbortController();
  res.on('close', () => ac.abort());
  try { await enter(ac.signal) } catch (e) { if (ac.signal.aborted) return; throw e }
  try {
    if (ac.signal.aborted) return;
    fs.mkdirSync(CWD, { recursive: true, mode: 0o700 });
    const tools = Array.isArray(body.tools) ? body.tools : [], p = prompt(body.messages, tools);
    const kid = spawn(BIN, ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
      '--no-session-persistence', '--strict-mcp-config', '--setting-sources', '', '--disable-slash-commands', '--no-chrome',
      '--permission-prompts', 'none', '--model', model, '--system-prompt', p.system, '--tools', ''], {
      cwd: CWD, stdio: ['pipe', 'pipe', 'pipe'],
      // Entorno mínimo: no recibe nada de la base de datos ni la clave de la API.
      env: { PATH: '/usr/local/bin:/usr/bin:/bin', HOME, LANG: 'C.UTF-8', TMPDIR: '/tmp', CLAUDE_CODE_OAUTH_TOKEN: process.env.CLAUDE_CODE_OAUTH_TOKEN,
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1', CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1',
        ...(process.env.CLAUDE_PRUEBA_URL ? { ANTHROPIC_BASE_URL: process.env.CLAUDE_PRUEBA_URL } : {}) },
    });
    // La voz y la app van primero.
    try { os.setPriority(kid.pid, 5) } catch {}
    // Si falta memoria, que caiga esta pregunta y no la app.
    try { fs.writeFileSync(`/proc/${kid.pid}/oom_score_adj`, '700') } catch {}
    const kill = () => { kid.kill('SIGTERM'); setTimeout(() => kid.kill('SIGKILL'), 3000).unref() };
    ac.signal.addEventListener('abort', kill, { once: true });
    const timer = setTimeout(kill, LIMIT);
    kid.stdin.on('error', () => {});
    kid.stdin.end(JSON.stringify({ type: 'user', message: { role: 'user', content: p.content } }) + '\n');

    const write = o => {
      if (res.destroyed) return;
      if (!res.headersSent) res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
      res.write(JSON.stringify(o) + '\n');
    };
    const out = splitter(t => write({ t }), tools.length > 0);
    let buf = '', errs = '', got = false, result, why;
    kid.stdout.setEncoding('utf8'); kid.stderr.setEncoding('utf8');
    kid.stderr.on('data', d => { errs = (errs + d).slice(-2000) });
    kid.stdout.on('data', d => {
      buf += d; let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const s = buf.slice(0, i); buf = buf.slice(i + 1);
        let m; try { m = JSON.parse(s) } catch { continue }
        if (m.type === 'stream_event' && m.event?.delta?.type === 'text_delta') { got = true; out.add(m.event.delta.text) }
        else if (m.type === 'assistant' && m.error) why = m.error;
        else if (m.type === 'system' && m.subtype === 'api_retry') { why = m.error; if (/authentication|rate_limit|billing|oauth/.test(m.error || '')) kill() }
        else if (m.type === 'result') result = m;
      }
    });
    const exit = await new Promise(r => { kid.on('error', e => { errs += e.message; r(-1) }); kid.on('close', r) });
    clearTimeout(timer);
    if (ac.signal.aborted) return;
    if (result && !result.is_error && result.subtype === 'success') {
      if (!got && result.result) out.add(result.result);
      write({ end: out.end(tools.map(t => t.name)) });
      return res.end();
    }
    const said = String(result?.result || '') + ' ' + errs, c = code(why, said);
    console.error('claude:', exit, why || '', said.trim().slice(0, 300));
    if (!res.headersSent) fail(c === 'rate_limited' || c === 'busy' ? 429 : 502, c);
    write({ error: c }); res.end();
  } finally { leave() }
}
