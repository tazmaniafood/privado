// Crea el usuario o cambia su clave. Se ejecuta en el servidor; la clave no se ve ni queda en el historial.
import readline from 'node:readline/promises';
import { Writable } from 'node:stream';
import { migrate } from './db.js';
import { setAccount, closeAll, end, MIN } from './auth.js';

if (!process.stdin.isTTY) { console.error('Ejecútalo en una terminal: ssh -t …'); process.exit(1) }
let quiet = false;
const out = new Writable({ write(c, e, cb) { if (!quiet) process.stdout.write(c); cb() } });
const rl = readline.createInterface({ input: process.stdin, output: out, terminal: true });
const secret = async t => { process.stdout.write(t); quiet = true; const v = await rl.question(''); quiet = false; process.stdout.write('\n'); return v };
const u = (await rl.question('Usuario: ')).trim().toLowerCase();
const a = await secret(`Clave (mínimo ${MIN} caracteres, no se ve al escribir): `), b = await secret('Repítela: ');
rl.close();
const bad = !u ? 'Falta el usuario.' : a.length < MIN ? 'La clave es muy corta.' : a !== b ? 'No coinciden.' : '';
if (bad) { console.error(bad + ' No cambié nada.'); await end(); process.exit(1) }
await migrate(); await setAccount(u, a); await closeAll(); await end();
console.log('Listo. Ya puedes entrar con ese usuario.');
