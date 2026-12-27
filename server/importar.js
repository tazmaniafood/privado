// Importa datos: node server/importar.js datos.json   Formato: {"cards":{"id":{…}},…}
// No pisa lo que ya existe, salvo que se agregue --reemplazar.
import fs from 'node:fs';
import { COLS, migrate, pool } from './db.js';

const file = process.argv[2], over = process.argv.includes('--reemplazar');
const all = JSON.parse(fs.readFileSync(file, 'utf8')), c = await pool.connect();
await migrate();
try {
  await c.query('begin');
  for (const [col, docs] of Object.entries(all)) {
    if (!COLS.has(col)) { console.log('Omito', col); continue }
    let n = 0;
    for (const [id, v] of Object.entries(docs))
      n += (await c.query(`insert into docs(col, id, body) values($1, $2, $3) on conflict(col, id) do ${over ? 'update set body = $3, updated = now()' : 'nothing'}`, [col, id, JSON.stringify(v)])).rowCount;
    console.log(col + ':', n, 'de', Object.keys(docs).length);
  }
  await c.query('commit');
} catch (e) { await c.query('rollback'); console.error('No importé nada:', e.message); process.exitCode = 1 }
c.release(); await pool.end();
