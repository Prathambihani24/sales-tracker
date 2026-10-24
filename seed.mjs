#!/usr/bin/env node
// Generates ~14 months of plausible pipeline data with real stage-move history.
// The funnel and trend charts read events, so deals get a journey, not just a final stage.
import { openDb, now } from './lib/db.js';
import { STAGES } from './lib/db.js';

const db = openDb();
if (process.argv[2] !== '--keep') {
  db.exec('delete from deals; delete from events; delete from seen_files;');
}

const COMPANIES = ['Northwind Traders', 'Globex', 'Initech', 'Umbrella Group', 'Hooli', 'Stark Industries',
  'Wayne Enterprises', 'Soylent Corp', 'Wonka Industries', 'Cyberdyne', 'Tyrell Systems', 'Massive Dynamic',
  'Aperture Labs', 'Vandelay Imports', 'Pied Piper', 'Aviation Partners', 'Sitka Networks', 'Bluth Company',
  'Oscorp', 'Nakatomi Trading', 'Gekko Capital', 'Robard Industries', 'Prestige Worldwide', 'Duff Enterprises',
  'Veridian Dynamics', 'Hexagon Foods', 'Cloudbreak Media', 'Lumen Health', 'Black Mesa Systems', 'Ferris Air'];
const OWNERS = ['Riya Sharma', 'Sam Patel', 'Dev Nair', 'Maya Rao', 'Tom Fell'];
const SOURCES = ['inbound', 'referral', 'cold-outbound', 'webinar', 'partner', 'events'];
const OPEN_STAGES = STAGES.filter((s) => s !== 'won' && s !== 'lost');
const DAY = 864e5;

let rngState = 20261023;
const rnd = () => { rngState = (rngState * 1103515245 + 12345) & 0x7fffffff; return rngState / 0x7fffffff; };
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const between = (lo, hi) => lo + Math.floor(rnd() * (hi - lo));

// deterministic-ish weighted outcome so win rate lands near 45%
function outcome() {
  const r = rnd();
  if (r < 0.45) return 'won';
  if (r < 0.75) return 'lost';
  return pick(OPEN_STAGES);
}

const insert = db.prepare(`insert or replace into deals
  (id, company, contact, owner, source, stage, amount, created_at, updated_at, closed_at)
  values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
const event = db.prepare('insert into events (deal_id, kind, detail, at) values (?, ?, ?, ?)');
const iso = (ms) => new Date(ms).toISOString();

const rows = [];
for (let i = 0; i < 240; i += 1) {
  const company = pick(COMPANIES);
  const id = `${company.toLowerCase().replace(/\W+/g, '-')}-${i}`;
  const createdMs = Date.now() - between(3, 420) * DAY;
  const stage = outcome();
  const dealSize = pick([between(8, 25), between(25, 70), between(60, 160), between(150, 400)]) * 1000;
  const closedMs = stage === 'won' || stage === 'lost' ? createdMs + between(12, 95) * DAY : null;
  const finalMs = closedMs || Date.now() - between(0, 150) * DAY;
  rows.push({
    id, company, contact: `${pick(['Alok', 'Priya', 'John', 'Mei', 'Sara', 'Ivan', 'Nadia'])} ${company.split(' ')[0]}@${company.toLowerCase().split(' ')[0]}.com`,
    owner: pick(OWNERS), source: pick(SOURCES), stage, amount: dealSize,
    created_at: iso(createdMs), updated_at: iso(Math.min(finalMs, Date.now())), closed_at: closedMs ? iso(closedMs) : null,
  });
}

for (const r of rows) {
  insert.run(r.id, r.company, r.contact, r.owner, r.source, r.stage, r.amount, r.created_at, r.updated_at, r.closed_at);
  event.run(r.id, 'created', 'lead', r.created_at);
  if (r.stage === 'lead') continue;
  const path = OPEN_STAGES.slice(1, OPEN_STAGES.indexOf(r.stage) + 1);
  if (r.stage === 'won' || r.stage === 'lost') path.push('negotiation');
  let t = Date.parse(r.created_at);
  let prev = 'lead';
  for (const next of path) {
    t += between(4, 18) * DAY;
    if (t > Date.now()) break;
    event.run(r.id, 'stage', `${prev} -> ${next}`, iso(t));
    prev = next;
  }
  if (r.closed_at) event.run(r.id, 'stage', `${prev} -> ${r.stage}`, r.closed_at);
}

console.log(`seeded ${rows.length} deals, ${db.prepare('select count(*) n from events').get().n} events`);
