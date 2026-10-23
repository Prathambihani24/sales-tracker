import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const DATA = join(ROOT, 'data');
export const INBOX = join(ROOT, 'inbox');

const STAGES = ['lead', 'qualified', 'proposal', 'negotiation', 'won', 'lost'];
export { STAGES };

export function openDb(file = join(DATA, 'sales.db')) {
  mkdirSync(dirname(file), { recursive: true });
  mkdirSync(INBOX, { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('pragma journal_mode = wal;');
  db.exec(`
    create table if not exists deals (
      id text primary key, company text, contact text, owner text, source text,
      stage text not null default 'lead', amount real not null default 0,
      created_at text not null, updated_at text not null, closed_at text
    );
    create table if not exists events (
      deal_id text not null, kind text not null, detail text, at text not null
    );
    create table if not exists seen_files (name text primary key, bytes integer, rows integer, at text);
  `);
  return db;
}

export const now = () => new Date().toISOString();
