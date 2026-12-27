// Base de datos: PostgreSQL por socket local, sin contraseña.
import pg from 'pg';

export const COLS = new Set(['cards', 'subjects', 'days', 'ideas', 'events', 'notes', 'texts', 'chats',
  'money', 'habits', 'tables', 'prefs', 'maps', 'nodes', 'links', 'results', 'ink']);

export const pool = new pg.Pool({
  host: process.env.PGHOST || '/var/run/postgresql',
  user: process.env.PGUSER || 'hoytetoca',
  database: process.env.PGDATABASE || 'hoytetoca',
  max: 5,
});
pool.on('error', e => console.error('postgres:', e.message));
export const q = (t, v) => pool.query(t, v);

// "json" y no "jsonb": conserva el orden de las claves tal como las guarda la interfaz.
export const migrate = () => q(`
  create table if not exists docs(
    col text not null, id text not null, body json not null,
    updated timestamptz not null default now(), primary key(col, id));
  create table if not exists files(
    id text primary key, mime text not null, size bigint not null, created timestamptz not null default now());
  create table if not exists account(
    one boolean primary key default true check(one), username text not null, salt bytea not null, hash bytea not null);
  create table if not exists sessions(
    token bytea primary key, seen timestamptz not null default now(), expires timestamptz not null);
  create table if not exists ai_usage(
    month text primary key, usd double precision not null default 0, calls integer not null default 0);
`);
