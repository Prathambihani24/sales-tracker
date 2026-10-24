import { STAGES } from './db.js';

export const OPEN = STAGES.filter((s) => s !== 'won' && s !== 'lost');
export const PROBABILITY = { lead: 0.1, qualified: 0.25, proposal: 0.5, negotiation: 0.75 };

// One filtered read, everything else aggregated in JS: fewer queries, one place for filters.
// filters: { days, owner, source, stage, q }
export function dashboard(db, filters = {}) {
  const days = Number(filters.days) || 90;
  const clauses = [];
  const params = [];
  if (filters.owner) { clauses.push('owner = ?'); params.push(filters.owner); }
  if (filters.source) { clauses.push('source = ?'); params.push(filters.source); }
  if (filters.stage) { clauses.push('stage = ?'); params.push(filters.stage); }
  if (filters.q) {
    clauses.push('(lower(company) like ? or lower(contact) like ? or lower(id) like ?)');
    const like = `%${String(filters.q).toLowerCase()}%`;
    params.push(like, like, like);
  }
  const deals = db.prepare(`select * from deals ${clauses.length ? `where ${clauses.join(' and ')}` : ''}`).all(...params);

  const now = Date.now();
  const daySpan = (iso) => (iso ? Math.floor((now - Date.parse(iso)) / 864e5) : null);
  const inWindow = (iso, from, to) => {
    if (!iso) return false;
    const t = Date.parse(iso);
    return t >= from && t < to;
  };
  const since = now - days * 864e5;
  const prevSince = now - days * 2 * 864e5;
  const isOpen = (d) => OPEN.includes(d.stage);
  const sum = (rows) => rows.reduce((t, d) => t + (d.amount || 0), 0);
  const weighted = (rows) => Math.round(rows.reduce((t, d) => t + (d.amount || 0) * (PROBABILITY[d.stage] || 0), 0));

  const open = deals.filter(isOpen);
  const won = deals.filter((d) => d.stage === 'won' && inWindow(d.closed_at, since, now + 1));
  const lost = deals.filter((d) => d.stage === 'lost' && inWindow(d.closed_at, since, now + 1));
  const wonPrev = deals.filter((d) => d.stage === 'won' && inWindow(d.closed_at, prevSince, since));
  const lostPrev = deals.filter((d) => d.stage === 'lost' && inWindow(d.closed_at, prevSince, since));
  const decided = won.length + lost.length;
  const newDeals = deals.filter((d) => Date.parse(d.created_at) >= since);
  const stalled = open.filter((d) => daySpan(d.updated_at) > days);

  const monthKey = (ms) => new Date(ms).toISOString().slice(0, 7);
  const months = [];
  const cursor = new Date();
  cursor.setUTCDate(1);
  cursor.setUTCHours(0, 0, 0, 0);
  for (let i = 0; i < Math.max(6, Math.ceil(days / 30) + 1); i += 1) {
    months.unshift({ month: monthKey(cursor), won: 0, wonDeals: 0, lost: 0, lostDeals: 0, new: 0, created: 0 });
    cursor.setUTCMonth(cursor.getUTCMonth() - 1);
  }
  const slot = (iso) => months.find((m) => m.month === monthKey(Date.parse(iso)));
  for (const d of deals) {
    const m = d.stage === 'won' || d.stage === 'lost' ? slot(d.closed_at) : null;
    if (m) {
      if (d.stage === 'won') { m.won += d.amount; m.wonDeals += 1; } else { m.lost += d.amount; m.lostDeals += 1; }
      m.winRate = m.wonDeals + m.lostDeals ? Math.round((m.wonDeals / (m.wonDeals + m.lostDeals)) * 100) : null;
    }
    const c = slot(d.created_at);
    if (c) { c.new += 1; c.created += d.amount || 0; }
  }

  // funnel: stages each deal has actually reached, from event history plus current stage
  const stageMoves = db.prepare("select deal_id, detail from events where kind in ('stage','created')").all();
  const reached = new Map();
  const mark = (id, stage) => {
    const set = reached.get(id) || new Set();
    reached.set(id, set);
    const idx = OPEN.indexOf(stage);
    for (let i = 0; i <= idx; i += 1) set.add(OPEN[i]);
  };
  for (const row of stageMoves) {
    for (const part of String(row.detail || '').split('->')) {
      const stage = part.trim();
      mark(row.deal_id, stage === 'won' || stage === 'lost' ? 'negotiation' : stage);
    }
  }
  for (const d of deals) if (isOpen(d)) mark(d.id, d.stage);
  const visible = new Set(deals.map((d) => d.id));
  const funnel = OPEN.map((stage) => deals.filter((d) => visible.has(d.id) && (reached.get(d.id) || new Set()).has(stage)));
  const funnelSteps = OPEN.map((stage, i) => ({
    stage,
    deals: funnel[i].length,
    value: sum(funnel[i]),
    pct: funnel[0].length ? Math.round((funnel[i].length / funnel[0].length) * 100) : 0,
    stepPct: i === 0 || !funnel[i - 1].length ? 100 : Math.round((funnel[i].length / funnel[i - 1].length) * 100),
  }));

  const groupBy = (key, rows) => {
    const map = new Map();
    for (const d of rows) {
      const k = d[key] || 'unassigned';
      const g = map.get(k) || { key: k, deals: 0, wonDeals: 0, lostDeals: 0, wonValue: 0, openValue: 0, openDeals: 0, weighted: 0 };
      g.deals += 1;
      if (d.stage === 'won') { g.wonDeals += 1; g.wonValue += d.amount || 0; }
      else if (d.stage === 'lost') g.lostDeals += 1;
      else { g.openDeals += 1; g.openValue += d.amount || 0; g.weighted += (d.amount || 0) * (PROBABILITY[d.stage] || 0); }
      map.set(k, g);
    }
    return [...map.values()].map((g) => ({
      ...g,
      wonValue: Math.round(g.wonValue),
      openValue: Math.round(g.openValue),
      weighted: Math.round(g.weighted),
      winRate: g.wonDeals + g.lostDeals ? Math.round((g.wonDeals / (g.wonDeals + g.lostDeals)) * 100) : null,
    }));
  };

  const AGING = [['0-14 days', 0, 14], ['15-30 days', 15, 30], ['31-60 days', 31, 60], ['60+ days', 61, Infinity]];
  const aging = AGING.map(([label, lo, hi]) => {
    const rows = open.filter((d) => { const a = daySpan(d.updated_at); return a >= lo && a <= hi; });
    return { label, deals: rows.length, value: Math.round(sum(rows)) };
  });

  const actMap = new Map();
  for (const e of db.prepare('select deal_id, count(*) n from events group by deal_id').all()) actMap.set(e.deal_id, e.n);
  const list = deals
    .map((d) => ({ ...d, ageDays: daySpan(d.updated_at), probability: PROBABILITY[d.stage] || (d.stage === 'won' ? 100 : 0), activity: actMap.get(d.id) || 0 }))
    .sort((a, b) => (isOpen(a) ? 0 : 1) - (isOpen(b) ? 0 : 1) || b.amount - a.amount)
    .slice(0, 400);

  const ids = new Set(deals.map((d) => d.id));
  const activity = db.prepare('select * from events order by at desc limit 400').all()
    .filter((e) => ids.has(e.deal_id)).slice(0, 40)
    .map((e) => {
      const d = deals.find((x) => x.id === e.deal_id);
      return { ...e, company: d?.company, amount: d?.amount, owner: d?.owner, stage: d?.stage };
    });

  return {
    generatedAt: new Date().toISOString(),
    days,
    filters,
    stages: STAGES.map((stage) => ({
      stage,
      deals: deals.filter((d) => d.stage === stage).length,
      value: Math.round(sum(deals.filter((d) => d.stage === stage))),
    })),
    kpis: {
      openValue: Math.round(sum(open)),
      openDeals: open.length,
      weighted: weighted(open),
      wonValue: Math.round(sum(won)),
      wonDeals: won.length,
      lostValue: Math.round(sum(lost)),
      lostDeals: lost.length,
      winRate: decided ? Math.round((won.length / decided) * 100) : null,
      avgDealSize: won.length ? Math.round(sum(won) / won.length) : 0,
      newDeals: newDeals.length,
      stalledDeals: stalled.length,
      wonDelta: wonPrev.length ? Math.round(((sum(won) - sum(wonPrev)) / (sum(wonPrev) || 1)) * 100)
        : (won.length ? null : null),
      lostDelta: lostPrev.length ? Math.round(((sum(lost) - sum(lostPrev)) / (sum(lostPrev) || 1)) * 100) : null,
      totalDealCount: deals.length,
    },
    trend: months,
    funnel: funnelSteps,
    reps: groupBy('owner', deals).sort((a, b) => b.wonValue - a.wonValue || b.openValue - a.openValue),
    sources: groupBy('source', deals).sort((a, b) => b.wonValue - a.wonValue || b.deals - a.deals),
    aging,
    deals: list,
    activity,
  };
}
