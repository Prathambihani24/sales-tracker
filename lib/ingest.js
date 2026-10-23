import { readFileSync, renameSync } from 'node:fs';
import { basename, join } from 'node:path';
import { INBOX, ROOT, now, STAGES } from './db.js';

const ALIAS = {
  id: ['id', 'deal_id', 'dealid', 'opportunity_id', 'lead_id'],
  company: ['company', 'account', 'organization', 'client', 'name', 'customer'],
  contact: ['contact', 'person', 'email', 'owner_email'],
  owner: ['owner', 'rep', 'sales_rep', 'salesperson', 'assignee', 'user'],
  source: ['source', 'channel', 'lead_source'],
  stage: ['stage', 'status', 'pipeline_stage', 'step'],
  amount: ['amount', 'deal_value', 'value', 'revenue', 'price', 'ctcvr'],
  created_at: ['created_at', 'created', 'date', 'closed_date', 'stage_updated_at'],
};

const STAGE_WORDS = {
  new: 'lead', open: 'lead', prospecting: 'lead', discovery: 'lead', lead: 'lead',
  qualified: 'qualified', demo: 'qualified', proposal: 'proposal', quote: 'proposal',
  negotiation: 'negotiation', contract: 'negotiation', closed: 'proposal',
  won: 'won', 'closed won': 'won', 'deal won': 'won',
  lost: 'lost', 'closed lost': 'lost', 'deal lost': 'lost', churn: 'lost',
};

export function normaliseStage(raw) {
  if (raw === undefined || raw === null) return null;
  const key = String(raw).toLowerCase().trim();
  if (STAGE_WORDS[key]) return STAGE_WORDS[key];
  for (const [word, stage] of Object.entries(STAGE_WORDS)) if (key.includes(word)) return stage;
  return STAGES.includes(key) ? key : 'lead';
}

function pick(row, names) {
  const lower = new Map();
  for (const [k, v] of Object.entries(row)) {
    lower.set(k.toLowerCase().trim().replace(/[\s\-]+/g, '_').replace(/^_+|_+$/g, ''), v);
  }
  const usable = (value) => value !== undefined && value !== null && String(value).trim() !== '';
  for (const name of names) {
    for (const [key, value] of lower) if (key === name && usable(value)) return value;
  }
  // exports arrive as "Deal Name", "Account Owner", "Net Amount"; match the trailing token
  for (const name of names) {
    for (const [key, value] of lower) if (key.endsWith(`_${name}`) && usable(value)) return value;
  }
  return null;
}

export function normaliseRow(row) {
  const company = pick(row, ALIAS.company) || 'unknown';
  const rawAmount = pick(row, ALIAS.amount);
  const amount = Number(String(rawAmount ?? 0).replace(/[^0-9.\-]/g, '')) || 0;
  const created = pick(row, ALIAS.created_at);
  return {
    id: String(pick(row, ALIAS.id) || `${company}|${pick(row, ALIAS.contact) || ''}`.replace(/\|$/, '')).toLowerCase(),
    company: String(company).trim(),
    contact: String(pick(row, ALIAS.contact) || '').trim(),
    owner: String(pick(row, ALIAS.owner) || 'unassigned').trim(),
    source: String(pick(row, ALIAS.source) || 'unknown').trim(),
    stage: normaliseStage(pick(row, ALIAS.stage)) || 'lead',
    amount,
    created_at: created ? String(created) : now(),
  };
}

export function parseCsv(text) {
  const rows = [];
  let field = '', row = [], quoted = false, header = null;
  const push = () => {
    if (row.length === 1 && row[0] === '') { field = ''; row = []; return; }
    if (!header) header = row.map((h) => h.trim());
    else rows.push(Object.fromEntries(header.map((h, i) => [h, (row[i] ?? '').trim()])));
    row = [];
  };
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i += 1; } else quoted = false; }
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); push(); field = ''; }
    else if (c !== '\r') field += c;
  }
  if (field !== '' || row.length) { row.push(field); push(); }
  return rows;
}

export function parseFile(path) {
  const text = readFileSync(path, 'utf8');
  if (path.endsWith('.json')) {
    const data = JSON.parse(text);
    return Array.isArray(data) ? data : data.deals || data.records || data.data || [];
  }
  if (path.endsWith('.ndjson') || path.endsWith('.jsonl')) {
    return text.split('\n').filter(Boolean).map((line) => JSON.parse(line));
  }
  return parseCsv(text);
}

export function ingestFile(db, path) {
  const rows = parseFile(path).map(normaliseRow).filter((r) => r.company || r.id);
  const existing = db.prepare('select id, stage, amount from deals where id = ?');
  const insert = db.prepare(`insert into deals (id, company, contact, owner, source, stage, amount, created_at, updated_at, closed_at)
    values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const update = db.prepare(`update deals set company = ?, contact = ?, owner = ?, source = ?, stage = ?, amount = ?,
    updated_at = ?, closed_at = ? where id = ?`);
  const event = db.prepare('insert into events (deal_id, kind, detail, at) values (?, ?, ?, ?)');
  let added = 0, changed = 0;
  for (const r of rows) {
    const prior = existing.get(r.id);
    const stamp = now();
    const closed = (r.stage === 'won' || r.stage === 'lost') ? (prior?.closed_at || r.created_at) : null;
    if (!prior) {
      insert.run(r.id, r.company, r.contact, r.owner, r.source, r.stage, r.amount, r.created_at, stamp, closed);
      event.run(r.id, 'created', r.stage, stamp);
      added += 1;
    } else {
      update.run(r.company, r.contact, r.owner, r.source, r.stage, r.amount, stamp, closed, r.id);
      if (prior.stage !== r.stage) { event.run(r.id, 'stage', `${prior.stage} -> ${r.stage}`, stamp); changed += 1; }
      if (prior.amount !== r.amount) event.run(r.id, 'amount', `${prior.amount} -> ${r.amount}`, stamp);
    }
  }
  db.prepare('insert or replace into seen_files (name, bytes, rows, at) values (?, ?, ?, ?)')
    .run(basename(path), Buffer.byteLength(text_of(path)), rows.length, now());
  if (path.startsWith(INBOX)) renameSync(path, join(PROCESSED, basename(path)));
  return { file: basename(path), rows: rows.length, added, changed };
}

const PROCESSED = join(ROOT, 'processed');
const text_of = (path) => readFileSync(path, 'utf8');
