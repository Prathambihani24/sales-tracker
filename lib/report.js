import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './db.js';
import { metrics } from './metrics.js';

const money = (n) => `$${Math.round(n).toLocaleString('en-US')}`;

export function report(db, { days = 30 } = {}) {
  const m = metrics(db, { days });
  const lines = [
    `Sales report — last ${m.days} days (generated ${new Date().toISOString()})`,
    '',
    `Open pipeline: ${money(m.openValue)} across ${m.openDeals} deals`,
    `Won: ${money(m.won.value)} (${m.won.deals} deals) | Lost: ${money(m.lost.value)} (${m.lost.deals} deals)` +
      (m.winRate === null ? '' : ` | Win rate: ${m.winRate}%`),
    ...(m.avgDealSize ? [`Average won deal: ${money(m.avgDealSize)}`] : []),
    '',
    'Stage breakdown:',
    ...m.openStages.filter((s) => s.deals).map((s) => `  ${s.stage.padEnd(12)} ${String(s.deals).padStart(3)} deals  ${money(s.value).padStart(12)}`),
    '',
    'Reps:',
    ...m.byOwner.map((r) => `  ${(r.owner || 'unassigned').padEnd(16)} won ${money(r.value).padStart(11)}  open ${money(r.open).padStart(11)}  (${r.won} won)`),
    '',
    'Lead sources:',
    ...m.bySource.slice(0, 10).map((s) => `  ${String(s.source).padEnd(18)} ${String(s.deals).padStart(3)} leads, ${s.won} won`),
    '',
    m.stalled.length
      ? `Stale deals (no movement in ${m.days} days):`
      : `No stale deals (all touched in ${m.days} days).`,
    ...m.stalled.slice(0, 15).map((d) => `  ${d.company.padEnd(24)} ${d.stage.padEnd(12)} ${money(d.amount).padStart(11)}  last touch ${d.updated_at.slice(0, 10)}  (${d.owner})`),
  ];
  const text = lines.join('\n');
  const name = `report-${new Date().toISOString().slice(0, 10)}.txt`;
  writeFileSync(join(ROOT, 'reports', name), text + '\n');
  return { text, file: join(ROOT, 'reports', name) };
}
