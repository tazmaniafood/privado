// Puente con Claude. Las claves viven solo en el servidor.
import { q } from './db.js';
import * as cuenta from './cuenta.js';

// IA=cuenta usa la suscripción de Claude; IA=api usa una clave de pago por uso.
export const mode = () => process.env.IA === 'api' ? 'api' : 'cuenta';
export const ready = () => !!(mode() === 'api' ? process.env.ANTHROPIC_API_KEY : process.env.CLAUDE_CODE_OAUTH_TOKEN);

const MODELS = {
  quick: process.env.MODELO_RAPIDO || 'claude-haiku-5-5',
  main: process.env.MODELO_PRINCIPAL || 'claude-sonnet-5-6',
};
// US$ por millón de tokens: entrada, salida, escritura de caché (5 min), lectura de caché.
const price = (model, prompt) => /haiku/.test(model)
  ? (prompt > 1e5 ? [.5, 2.5, .625, .05] : [.1, .5, .125, .01])
  : /sonnet/.test(model) ? [2, 10, 2.5, .1] : [10, 50, 12.5, 1]; // modelo desconocido: se cuenta caro
export function cost(model, u) {
  const i = u.input_tokens || 0, w = u.cache_creation_input_tokens || 0, r = u.cache_read_input_tokens || 0;
  const p = price(model, i + w + r);
  return (i * p[0] + (u.output_tokens || 0) * p[1] + w * p[2] + r * p[3]) / 1e6;
}
export const cap = () => { const n = Number(process.env.TOPE_USD); return process.env.TOPE_USD && n >= 0 ? n : 5 };
const month = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' }).slice(0, 7);
export const spent = async () => (await q('select usd from ai_usage where month = $1', [month()])).rows[0]?.usd ?? 0;
const charge = usd => q(`insert into ai_usage(month, usd, calls) values($1, $2, 1)
  on conflict(month) do update set usd = ai_usage.usd + $2, calls = ai_usage.calls + 1`, [month(), usd]);

const fail = (status, code) => { throw Object.assign(new Error(code), { status, code }) };

export async function run(body, res) {
  if (!Array.isArray(body?.messages) || !body.messages.length) fail(400, 'bad_request');
  if (mode() === 'cuenta') return cuenta.run(body, MODELS[body.tier === 'quick' ? 'quick' : 'main'], res);
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) fail(503, 'no_key');
  if (await spent() >= cap()) fail(429, 'cap');
  const model = MODELS[body.tier === 'quick' ? 'quick' : 'main'];
  const ac = new AbortController();
  res.on('close', () => ac.abort());

  let up;
  try {
    up = await fetch((process.env.ANTHROPIC_URL || 'https://api.anthropic.com') + '/v1/messages', {
      method: 'POST', signal: ac.signal,
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model, max_tokens: 16000, stream: true, messages: body.messages,
        ...(Array.isArray(body.tools) && body.tools.length ? { tools: body.tools } : {}),
      }),
    });
  } catch (e) { if (ac.signal.aborted) return; console.error('ia:', e.message); fail(502, 'upstream_error') }
  if (!up.ok) {
    const t = await up.text().catch(() => '');
    console.error('ia:', up.status, t.slice(0, 300));
    fail(up.status === 429 || up.status === 529 ? 429 : 502,
      up.status === 401 ? 'bad_key' : up.status === 429 || up.status === 529 ? 'rate_limited' : /credit balance/i.test(t) ? 'no_credit' : 'upstream_error');
  }

  res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
  const send = o => { if (!res.destroyed) res.write(JSON.stringify(o) + '\n') };
  const content = [], usage = {};
  let stop = null, buf = '', chars = 0, done = false, err = null;
  const event = d => {
    if (d.type === 'message_start') Object.assign(usage, d.message.usage);
    else if (d.type === 'content_block_start') { content[d.index] = { ...d.content_block }; if (d.content_block.type === 'tool_use') content[d.index].input = '' }
    else if (d.type === 'content_block_delta') {
      const b = content[d.index], x = d.delta;
      if (x.type === 'text_delta') { b.text += x.text; chars += x.text.length; send({ t: x.text }) }
      else if (x.type === 'input_json_delta') { b.input += x.partial_json; chars += x.partial_json.length }
      else if (x.type === 'thinking_delta') { b.thinking += x.thinking; chars += x.thinking.length }
      else if (x.type === 'signature_delta') b.signature = (b.signature || '') + x.signature;
    } else if (d.type === 'content_block_stop') { const b = content[d.index]; if (b?.type === 'tool_use') b.input = b.input ? JSON.parse(b.input) : {} }
    else if (d.type === 'message_delta') { stop = d.delta.stop_reason; for (const [k, v] of Object.entries(d.usage || {})) if (v != null) usage[k] = v }
    else if (d.type === 'message_stop') done = true;
    else if (d.type === 'error') err = d.error?.type === 'overloaded_error' ? 'rate_limited' : 'upstream_error';
  };
  try {
    const dec = new TextDecoder();
    for await (const chunk of up.body) {
      buf += dec.decode(chunk, { stream: true });
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (line.startsWith('data:')) event(JSON.parse(line.slice(5)));
      }
    }
  } catch (e) { if (!ac.signal.aborted) { err = 'upstream_error'; console.error('ia:', e.message) } }
  // Si se cortó a mitad, la salida se estima para no contar de menos.
  if (!done) usage.output_tokens = Math.max(usage.output_tokens || 0, Math.ceil(chars / 3));
  await charge(cost(model, usage)).catch(e => console.error('consumo:', e.message));
  if (done && !err) send({ end: { content, stop } }); else send({ error: err || 'upstream_error' });
  res.end();
}
