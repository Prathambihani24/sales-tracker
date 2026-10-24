// Pure-logic tests for the dashboard analytics layer (no server, no network).
import assert from 'node:assert';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../lib/db.js';
import { dashboard } from '../lib/analytics.js';

const db = openDb(join(mkdtempSync(join(tmpdir(), 'sales-')), 'sales.db'));
const stamp = (d) => new Date(d).toISOString();
const add = (id, company, stage, amount, owner, source, created, updated, closed) =>
  db.prepare(`insert into deals (id, company, contact, owner, source, stage, amount, created_at, updated_at, closed_at)
    values (?,?,?,?,?,?,?,?,?,?)`).run(id, company, `${company}@x.com`, owner, source, stage, amount, stamp(created), stamp(updated), closed ? stamp(closed) : null);
const bump = (id, detail) => db.prepare('insert into events (deal_id, kind, detail, at) values (?,?,?,?)').run(id, 'stage', detail, stamp());

// A: pipeline value, win rate, weighted forecast
add('a1', 'Acme', 'negotiation', 100000, 'Riya', 'inbound', '2026-10-01', '2026-10-10');
add('a2', 'Beta', 'won', 40000, 'Riya', 'inbound', '2026-10-02', '2026-10-09', '2026-10-09');
add('a3', 'Gamma', 'lost', 10000, 'Riya', 'inbound', '2026-10-03', '2026-10-08', '2026-10-08');
const d = dashboard(db, { days: 30 });
assert.equal(d.kpis.openValue, 100000);
assert.equal(d.kpis.wonValue, 40000);
assert.equal(d.kpis.wonDeals, 1);
assert.equal(d.kpis.lostDeals, 1);
assert.equal(d.kpis.winRate, 50);
assert.equal(d.kpis.weighted, 75000); // 100000 * 0.75
assert.equal(d.kpis.avgDealSize, 40000);
assert.equal(d.kpis.newDeals, 3);

// B: aging buckets partition every open deal exactly
const open = d.deals.filter((x) => x.stage !== 'won' && x.stage !== 'lost');
assert.equal(d.aging.reduce((s, b) => s + b.deals, 0), open.length);
assert.equal(d.stages.filter((s) => s.deals && s.stage !== 'won' && s.stage !== 'lost').reduce((s, x) => s + x.deals, 0), open.length);

// C: trend months cover the window; wonDeals/lostDeals are non-negative and consistent
assert.ok(d.trend.length >= 6);
assert.ok(d.trend.every((m) => m.wonDeals >= 0 && m.lostDeals >= 0 && m.new >= 0));
assert.equal(d.trend.reduce((s, m) => s + m.new, 0), d.kpis.newDeals);

// D: funnel is monotonic and lead == all deals
assert.ok(d.funnel.every((s, i) => i === 0 || d.funnel[i - 1].deals >= s.deals));
assert.equal(d.funnel[0].deals, d.kpis.totalDealCount);
assert.equal(d.funnel[0].pct, 100);
assert.equal(d.funnel[d.funnel.length - 1].stepPct, 100);

// E: rep aggregation is consistent with the deals
const rep = d.reps.find((r) => r.key === 'Riya');
assert.equal(rep.wonDeals, 1);
assert.equal(rep.wonValue, 40000);
assert.equal(rep.deals, 3);
assert.equal(rep.winRate, 50);

// F: filters actually filter
assert.equal(dashboard(db, { days: 30, owner: 'Riya' }).kpis.totalDealCount, 3);
assert.equal(dashboard(db, { days: 30, stage: 'won' }).deals.length, 1);
assert.equal(dashboard(db, { days: 30, source: 'inbound' }).kpis.totalDealCount, 3);
assert.equal(dashboard(db, { days: 30, q: 'acme' }).deals.length, 1); // matches company + contact + id

// G: a deal that never moved past lead still counts in the funnel lead row
add('a4', 'Delta', 'lead', 5000, 'Riya', 'inbound', '2026-10-04', '2026-10-04');
const d2 = dashboard(db, { days: 30 });
assert.equal(d2.funnel[0].deals, 4);
assert.equal(d2.funnel.find((s) => s.stage === 'qualified').deals, 1);

// H: weighted forecast respects stage probability
assert.equal(d2.kpis.weighted, 100000 * 0.75 + 5000 * 0.1);

// I: a deal closed before the window is excluded from won/lost
add('a5', 'Epsilon', 'won', 99999, 'Riya', 'inbound', '2025-01-01', '2025-01-02', '2025-01-02');
const d3 = dashboard(db, { days: 30 });
assert.equal(d3.kpis.wonDeals, 1);
assert.equal(d3.kpis.totalDealCount, 5);

// J: search matches company, contact and id
assert.equal(dashboard(db, { days: 30, q: 'epsilon' }).deals.length, 1);
assert.equal(dashboard(db, { days: 30, q: 'a4' }).deals.length, 1);
assert.equal(dashboard(db, { days: 30, q: 'riya' }).deals.length, 5); // matches owner via contact

console.log('analytics assertions passed');
