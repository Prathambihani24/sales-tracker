#!/usr/bin/env node
// Local dashboard server: JSON API + static files. No dependencies, binds to 127.0.0.1.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { openDb, ROOT, STAGES } from './lib/db.js';
import { dashboard } from './lib/analytics.js';
import { ingestFile } from './lib/ingest.js';
import { readdirSync } from 'node:fs';

const db = openDb();
const PORT = Number(process.env.SALES_PORT || 4325);
const WEB = join(ROOT, 'web');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json' };

const send = (res, status, body, type = 'application/json') => {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(body);
};
const json = (res, status, data) => send(res, status, JSON.stringify(data), 'application/json; charset=utf-8');
const readBody = (req) => new Promise((resolve, reject) => {
  let raw = '';
  req.on('data', (c) => { raw += c; if (raw.length > 1e6) { reject(new Error('body too large')); req.destroy(); } });
  req.on('end', () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch { reject(new Error('invalid JSON body')); } });
  req.on('error', reject);
});

const clean = (s) => String(s ?? '').trim();

function upsertDeal(body) {
  const company = clean(body.company);
  if (!company) throw new Error('company is required');
  const stage = STAGES.includes(clean(body.stage)) ? clean(body.stage) : 'lead';
  const amount = Math.max(0, Number(body.amount) || 0);
  const id = clean(body.id) || `manual:${company.toLowerCase().replace(/\W+/g, '-')}`;
  const stamp = new Date().toISOString();
  const prior = db.prepare('select * from deals where id = ?').get(id);
  const closed = stage === 'won' || stage === 'lost' ? (prior?.closed_at || clean(body.closed_at) || stamp) : null;
  db.prepare(`insert into deals (id, company, contact, owner, source, stage, amount, created_at, updated_at, closed_at)
    values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    on conflict(id) do update set company=excluded.company, contact=excluded.contact, owner=excluded.owner,
      source=excluded.source, stage=excluded.stage, amount=excluded.amount, updated_at=excluded.updated_at, closed_at=excluded.closed_at`)
    .run(id, company, clean(body.contact), clean(body.owner) || 'unassigned', clean(body.source) || 'manual',
      stage, amount, prior?.created_at || clean(body.created_at) || stamp, stamp, closed);
  if (!prior) db.prepare('insert into events (deal_id, kind, detail, at) values (?, ?, ?, ?)').run(id, 'created', stage, stamp);
  else if (prior.stage !== stage) db.prepare('insert into events (deal_id, kind, detail, at) values (?, ?, ?, ?)').run(id, 'stage', `${prior.stage} -> ${stage}`, stamp);
  else if (prior.amount !== amount) db.prepare('insert into events (deal_id, kind, detail, at) values (?, ?, ?, ?)').run(id, 'amount', `${prior.amount} -> ${amount}`, stamp);
  return { ok: true, id, created: !prior };
}

const routes = {
  'GET /api/dashboard': (req, res, url) => json(res, 200, dashboard(db, Object.fromEntries(url.searchParams))),
  'GET /api/health': (req, res) => json(res, 200, { ok: true, deals: db.prepare('select count(*) n from deals').get().n, port: PORT, at: new Date().toISOString() }),
  'POST /api/deals': async (req, res) => { try { json(res, 200, upsertDeal(await readBody(req))); } catch (err) { json(res, 400, { ok: false, error: err.message }); } },
  'POST /api/stage': async (req, res) => {
    const body = await readBody(req);
    const id = clean(body.id);
    const stage = clean(body.stage);
    const deal = db.prepare('select * from deals where id = ?').get(id);
    if (!deal) return json(res, 404, { ok: false, error: 'deal not found' });
    if (!STAGES.includes(stage)) return json(res, 400, { ok: false, error: `unknown stage: ${stage}` });
    return json(res, 200, upsertDeal({ ...deal, stage }));
  },
  'POST /api/ingest': (req, res) => {
    const files = existsSync(join(ROOT, 'inbox'))
      ? readdirSync(join(ROOT, 'inbox')).filter((f) => /\.(csv|tsv|json|jsonl|ndjson)$/i.test(f) && !f.startsWith('.')) : [];
    const results = [];
    for (const f of files) {
      try { results.push(ingestFile(db, join(ROOT, 'inbox', f))); } catch (err) { results.push({ file: f, error: err.message }); }
    }
    return json(res, 200, { ok: true, results });
  },
};

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const handler = routes[`${req.method} ${url.pathname}`];
  if (handler) {
    try { await handler(req, res, url); } catch (err) { json(res, 500, { ok: false, error: err.message }); }
    return;
  }
  if (url.pathname.startsWith('/api/')) return json(res, 404, { ok: false, error: 'not found' });
  const requested = url.pathname === '/' ? 'index.html' : normalize(url.pathname).replace(/^(\.\.(\/|\\|$))+/, '').slice(1);
  const file = join(WEB, requested);
  if (!file.startsWith(WEB)) return send(res, 403, 'forbidden', 'text/plain');
  try {
    const body = await readFile(file);
    send(res, 200, body, TYPES[extname(file)] || 'application/octet-stream');
  } catch {
    send(res, 404, 'not found', 'text/plain');
  }
});

server.listen(PORT, '127.0.0.1', () => console.log(`sales dashboard: http://127.0.0.1:${PORT}`));
