import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prompt, splitter } from '../server/cuenta.js';

test('una acción no se ve en pantalla y se convierte en herramienta', () => {
  let seen = ''; const s = splitter(t => { seen += t }, true);
  for (const c of 'Si a < b, voy.\n<accion>{"name":"x","input":{"a":"é"}}</accion>\n<accion>{"name":"otra"}</accion><accion>{roto</accion>') s.add(c);
  const r = s.end(['x']);
  assert.equal(seen.trim(), 'Si a < b, voy.'); assert.equal(r.stop, 'tool_use'); assert.equal(r.content.length, 2);
  assert.deepEqual(r.content[1].input, { a: 'é' });
});
test('texto normal, también si termina en una etiqueta a medias', () => {
  let seen = ''; const s = splitter(t => { seen += t }, true); s.add('x <acc'); assert.equal(seen, 'x ');
  assert.deepEqual(s.end([]), { content: [{ type: 'text', text: 'x <acc' }], stop: 'end_turn' }); assert.equal(seen, 'x <acc');
});
test('la conversación, las imágenes y los resultados llegan al mensaje', () => {
  const p = prompt([{ role: 'user', content: [{ type: 'image', source: {} }, { type: 'text', text: 'mira' }] },
    { role: 'assistant', content: [{ type: 'tool_use', id: '1', name: 'x', input: {} }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: '1', content: 'creado' }] }], [{ name: 'x', description: 'd', input_schema: {} }]);
  assert.equal(p.content[0].type, 'image'); assert.match(p.content[1].text, /mira[\s\S]*<accion>[\s\S]*<resultado>creado/); assert.match(p.system, /- x: d/);
});
