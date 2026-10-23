#!/usr/bin/env node
import { readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { openDb, INBOX } from './lib/db.js';
import { ingestFile } from './lib/ingest.js';
import { report } from './lib/report.js';

const db = openDb();
const cmd = process.argv[2] || 'run';

if (cmd === 'run' || cmd === 'ingest') {
  const files = existsSync(INBOX)
    ? readdirSync(INBOX).filter((f) => /\.(csv|tsv|json|jsonl|ndjson)$/i.test(f) && !f.startsWith('.'))
    : [];
  for (const f of files) {
    try {
      const r = ingestFile(db, join(INBOX, f));
      console.log(`${r.file}: ${r.rows} rows, ${r.added} new, ${r.changed} stage moves`);
    } catch (err) { console.error(`${f}: FAILED ${err.message}`); }
  }
  if (!files.length) console.log('inbox empty — nothing to ingest');
}

if (cmd === 'run' || cmd === 'report') {
  const days = Number(process.env.SALES_WINDOW_DAYS || 30);
  const { text, file } = report(db, { days });
  console.log(`\n${text}\n\nsaved -> ${file}`);
}

if (cmd === 'deals') {
  const rows = db.prepare('select id, company, stage, amount, owner, updated_at from deals order by amount desc limit 50').all();
  console.table(rows);
}

if (cmd === 'history') {
  const rows = db.prepare('select deal_id, kind, detail, at from events order by at desc limit 40').all();
  console.table(rows);
}

if (cmd === 'add') {
  const [, , , company, stage = 'lead', amount = '0', owner = 'unassigned'] = process.argv;
  if (!company) { console.error('usage: track.mjs add <company> [stage] [amount] [owner]'); process.exit(1); }
  const id = `manual:${company.toLowerCase().replace(/\W+/g, '-')}`;
  const stamp = new Date().toISOString();
  db.prepare(`insert or ignore into deals (id, company, stage, amount, owner, created_at, updated_at) values (?, ?, ?, ?, ?, ?, ?)`)
    .run(id, company, stage, Number(amount) || 0, owner, stamp, stamp);
  db.prepare('insert into events (deal_id, kind, detail, at) values (?, ?, ?, ?)').run(id, 'manual', stage, stamp);
  console.log(`added ${company} (${stage}, ${amount}, ${owner})`);
}
