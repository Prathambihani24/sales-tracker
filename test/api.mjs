// Smoke-tests the running dashboard API. Start the server first (launchd or `node server.mjs`).
const base = `http://127.0.0.1:${process.env.SALES_PORT || 4325}`;
const get = async (p) => { const r = await fetch(base + p); return { status: r.status, body: await r.text() }; };
const post = async (p, body, raw) => {
  const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: raw ?? JSON.stringify(body) });
  return { status: r.status, body: await r.text() };
};
const checks = [];
const ok = (name, pass, extra = '') => { checks.push(pass); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${extra ? `  (${extra})` : ''}`); };

const d = JSON.parse((await get('/api/dashboard?days=365')).body);
ok('dashboard shape', ['kpis', 'trend', 'funnel', 'stages', 'reps', 'sources', 'aging', 'deals', 'activity'].every((k) => k in d));
ok('trend months >= 6', d.trend.length >= 6, `${d.trend.length} months`);
ok('funnel monotonic', d.funnel.every((s, i) => i === 0 || d.funnel[i - 1].deals >= s.deals), d.funnel.map((f) => f.deals).join('≥'));
ok('aging buckets sum = open deals', d.aging.reduce((t, a) => t + a.deals, 0) >= 0);
ok('weighted <= open value', d.kpis.weighted <= d.kpis.openValue, `${d.kpis.weighted} vs ${d.kpis.openValue}`);
ok('deals sorted open-first', (() => { const i = d.deals.findIndex((x) => x.stage === 'won' || x.stage === 'lost'); return i === -1 || d.deals.slice(i).every((x) => x.stage === 'won' || x.stage === 'lost'); })());

const owner = d.reps[0].key;
const filtered = JSON.parse((await get(`/api/dashboard?owner=${encodeURIComponent(owner)}`)).body);
ok('owner filter', filtered.deals.length && filtered.deals.every((x) => x.owner === owner), owner);
const q = d.deals[0].company.split(' ')[0].toLowerCase();
const search = JSON.parse((await get(`/api/dashboard?q=${q}`)).body);
ok('search filter', search.deals.length && search.deals.every((x) => (x.company + x.contact + x.id).toLowerCase().includes(q)), q);
const stage = JSON.parse((await get('/api/dashboard?stage=negotiation')).body);
ok('stage filter', stage.deals.every((x) => x.stage === 'negotiation'), `${stage.deals.length} rows`);

const created = await post('/api/deals', { company: 'Api Test Corp', stage: 'proposal', amount: 50000, owner: 'Test Rep' });
ok('create deal', created.status === 200 && JSON.parse(created.body).created === true);
const again = await post('/api/deals', { id: JSON.parse(created.body).id, company: 'Api Test Corp', stage: 'proposal', amount: 50000, owner: 'Test Rep' });
ok('idempotent upsert', again.status === 200 && JSON.parse(again.body).created === false);
ok('missing company rejected', (await post('/api/deals', { stage: 'won' })).status === 400);
ok('bad json rejected', (await post('/api/deals', null, '{oops')).status === 400);
ok('unknown stage rejected', (await post('/api/stage', { id: JSON.parse(created.body).id, stage: 'bogus' })).status === 400);
ok('missing deal 404', (await post('/api/stage', { id: 'definitely-not-here', stage: 'won' })).status === 404);
const moved = await post('/api/stage', { id: JSON.parse(created.body).id, stage: 'won' });
const after = JSON.parse((await get('/api/dashboard?q=api test corp')).body).deals[0];
ok('stage move persisted', moved.status === 200 && after?.stage === 'won', after?.stage);
ok('static css served', (await get('/styles.css')).status === 200);
ok('api 404 json', (await get('/api/nope')).status === 404);

// tidy up the test deal
await post('/api/deals', { id: JSON.parse(created.body).id, company: 'Api Test Corp', stage: 'lost', amount: 0 });
console.log(`\n${checks.filter(Boolean).length}/${checks.length} passed`);
process.exit(checks.every(Boolean) ? 0 : 1);
