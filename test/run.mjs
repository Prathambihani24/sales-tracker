import assert from 'node:assert';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../lib/db.js';
import { ingestFile, normaliseRow, normaliseStage, parseCsv } from '../lib/ingest.js';
import { metrics } from '../lib/metrics.js';

const dir = mkdtempSync(join(tmpdir(), 'sales-'));
const db = openDb(join(dir, 'sales.db'));

assert.equal(normaliseStage('Closed Won'), 'won');
assert.equal(normaliseStage('In Negotiation'), 'negotiation');
assert.equal(normaliseStage('weird'), 'lead');
assert.deepEqual(parseCsv('a,b\n1,"x,y"\n')[0], { a: '1', b: 'x,y' });

const r1 = normaliseRow({ 'Deal Name': 'Acme Corp', 'Pipeline Stage': 'Proposal', 'Deal Value': '$12,500.50', Rep: 'Riya' });
assert.equal(r1.company, 'Acme Corp');
assert.equal(r1.stage, 'proposal');
assert.equal(r1.amount, 12500.5);
assert.equal(r1.owner, 'Riya');

const csv = join(dir, 'deals.csv');
writeFileSync(csv, 'id,company,stage,amount,owner\n1,Acme,negotiation,50000,Riya\n2,Beta,lead,10000,Sam\n');
const out1 = ingestFile(db, csv);
assert.equal(out1.rows, 2);
assert.equal(out1.added, 2);
assert.equal(out1.changed, 0);

writeFileSync(csv, 'id,company,stage,amount,owner\n1,Acme,won,60000,Riya\n2,Beta,lead,10000,Sam\n');
const out2 = ingestFile(db, csv);
assert.equal(out2.added, 0);
assert.equal(out2.changed, 1);

const m = metrics(db, { days: 30 });
assert.equal(m.won.deals, 1);
assert.equal(m.won.value, 60000);
assert.equal(m.winRate, 100);
assert.equal(m.openDeals, 1);
assert.equal(db.prepare('select count(*) n from events').get().n, 4);
assert.equal(db.prepare("select detail from events where kind = 'stage'").get().detail, 'negotiation -> won');
assert.ok(db.prepare('select closed_at from deals where id = ?').get('1').closed_at);

console.log('all assertions passed');
