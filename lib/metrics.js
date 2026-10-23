import { STAGES } from './db.js';

const openStages = STAGES.filter((s) => s !== 'won' && s !== 'lost');

export function metrics(db, { days = 30 } = {}) {
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const pipeline = db.prepare(
    `select stage, count(*) deals, coalesce(sum(amount),0) value from deals
     where stage in (${openStages.map(() => '?').join(',')}) group by stage`,
  ).all(...openStages);
  const won = db.prepare("select count(*) deals, coalesce(sum(amount),0) value from deals where stage = 'won' and closed_at >= ?").get(since);
  const lost = db.prepare("select count(*) deals, coalesce(sum(amount),0) value from deals where stage = 'lost' and closed_at >= ?").get(since);
  const byOwner = db.prepare(
    `select owner,
       sum(case when stage = 'won' then 1 else 0 end) won,
       sum(case when stage = 'won' then amount else 0 end) value,
       sum(case when stage in (${openStages.map(() => '?').join(',')}) then amount else 0 end) open
     from deals group by owner order by value desc`,
  ).all(...openStages);
  const bySource = db.prepare(
    "select source, count(*) deals, sum(case when stage = 'won' then 1 else 0 end) won from deals group by source order by deals desc",
  ).all();
  const stalled = db.prepare(
    `select id, company, owner, stage, amount, updated_at from deals
     where stage in (${openStages.map(() => '?').join(',')}) and updated_at < ? order by amount desc`,
  ).all(...openStages, since);
  const wonCount = won.deals, lostCount = lost.deals;
  return {
    days,
    openStages: STAGES.map((stage) => ({ stage, deals: 0, value: 0, ...pipeline.find((p) => p.stage === stage) }),
    openValue: pipeline.reduce((sum, p) => sum + p.value, 0),
    openDeals: pipeline.reduce((sum, p) => sum + p.deals, 0),
    won, lost,
    winRate: wonCount + lostCount ? Math.round((wonCount / (wonCount + lostCount)) * 100) : null,
    avgDealSize: wonCount ? Math.round(won.value / wonCount) : 0,
    byOwner, bySource, stalled,
  };
}
