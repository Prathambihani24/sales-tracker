// Hand-rolled charts, no dependencies.
// Line/bar charts render SVG at the container's measured pixel width so text never distorts;
// horizontal bar charts are plain HTML/CSS, which is responsive and crisper than SVG.
const NS = 'http://www.w3.org/2000/svg';

export const money = (n) => {
  const v = Number(n) || 0;
  const abs = Math.abs(v);
  if (abs >= 1e6) return `$${(v / 1e6).toFixed(abs >= 1e7 ? 1 : 2)}M`;
  if (abs >= 1e3) return `$${Math.round(v / 1e3)}k`;
  return `$${Math.round(v)}`;
};
export const full = (n) => `$${Math.round(Number(n) || 0).toLocaleString('en-US')}`;
const el = (name, attrs = {}, kids = []) => {
  const node = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  for (const kid of [].concat(kids)) node.appendChild(typeof kid === 'string' ? document.createTextNode(kid) : kid);
  return node;
};
const fmtMonth = (ym) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' });
const tipNode = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'tip' }));
export function showTip(html, x, y) {
  tipNode.innerHTML = html;
  tipNode.style.opacity = '1';
  const box = tipNode.getBoundingClientRect();
  tipNode.style.left = `${Math.min(Math.max(10, x - box.width / 2), innerWidth - box.width - 10)}px`;
  tipNode.style.top = `${Math.max(10, y - box.height - 16)}px`;
}
export const hideTip = () => { tipNode.style.opacity = '0'; };

function hover(node, html) {
  node.addEventListener('mousemove', (e) => showTip(typeof html === 'function' ? html() : html, e.clientX, e.clientY));
  node.addEventListener('mouseleave', hideTip);
}

// rounds a max up to a readable step so gridlines land on nice numbers
function niceScale(max, count = 4) {
  if (!(max > 0)) return { top: 1, ticks: [0, 1] };
  const raw = max / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s * count >= max) ?? mag * 10;
  const top = Math.ceil(max / step) * step;
  return { top, ticks: Array.from({ length: top / step + 1 }, (_, i) => i * step) };
}

export function trendChart(target, rows) {
  const w = Math.max(360, target.clientWidth || 880);
  const h = 300;
  const pad = { t: 16, r: 10, b: 28, l: 48 };
  const iw = w - pad.l - pad.r;
  const ih = h - pad.t - pad.b;
  const svg = el('svg', { viewBox: `0 0 ${w} ${h}`, width: w, height: h, role: 'img', 'aria-label': 'Monthly closed-won revenue, lost revenue and new deals' });
  const max = Math.max(1, ...rows.map((r) => Math.max(r.won, r.lost)));
  const { top, ticks } = niceScale(max);
  const scaleY = (v) => pad.t + ih - (v / top) * ih;
  const stepX = iw / Math.max(1, rows.length);
  const cx = (i) => pad.l + stepX * (i + 0.5);

  for (const t of ticks) {
    svg.appendChild(el('line', { class: t === 0 ? 'axis' : 'grid-line', x1: pad.l, x2: pad.l + iw, y1: scaleY(t), y2: scaleY(t) }));
    svg.appendChild(el('text', { class: 'axis-label', x: pad.l - 9, y: scaleY(t) + 3.5, 'text-anchor': 'end' }, money(t)));
  }
  const barW = Math.max(6, Math.min(22, stepX * 0.3));
  rows.forEach((r, i) => {
    const wonBar = el('rect', { class: 'bar', x: cx(i) - barW - 1, y: scaleY(r.won), width: barW, height: Math.max(0, pad.t + ih - scaleY(r.won)), rx: 3, fill: 'var(--win)' });
    const lostBar = el('rect', { class: 'bar', x: cx(i) + 1, y: scaleY(r.lost), width: barW, height: Math.max(0, pad.t + ih - scaleY(r.lost)), rx: 3, fill: 'var(--loss)', opacity: .85 });
    svg.append(wonBar, lostBar);
    svg.appendChild(el('text', { class: 'axis-label', x: cx(i), y: pad.t + ih + 17, 'text-anchor': 'middle' }, fmtMonth(r.month)));
  });
  const maxNew = Math.max(1, ...rows.map((r) => r.new));
  const pts = rows.map((r, i) => [cx(i), pad.t + ih - (r.new / maxNew) * ih * 0.8]);
  svg.appendChild(el('path', { d: `M${pts.map((p) => p.map(Math.round).join(',')).join(' L')}`, fill: 'none', stroke: 'var(--brand-2)', 'stroke-width': 2.2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
  pts.forEach((p) => svg.appendChild(el('circle', { cx: p[0], cy: p[1], r: 3.4, fill: 'var(--panel)', stroke: 'var(--brand-2)', 'stroke-width': 2 })));
  rows.forEach((r, i) => {
    const hit = el('rect', { class: 'hit', x: pad.l + stepX * i, y: pad.t - 10, width: stepX, height: ih + 22 });
    hover(hit, () => `<b>${fmtMonth(r.month)}</b>
      <div class="r"><span>Won</span><span>${full(r.won)}</span></div>
      <div class="r"><span>Lost</span><span>${full(r.lost)}</span></div>
      <div class="r"><span>Deals won</span><span>${r.wonDeals}</span></div>
      <div class="r"><span>New deals</span><span>${r.new}</span></div>
      ${r.winRate === null || r.winRate === undefined ? '' : `<div class="r"><span>Win rate</span><span>${r.winRate}%</span></div>`}`);
    svg.appendChild(hit);
  });
  target.replaceChildren(svg);
  return [
    { name: 'Won revenue', color: 'var(--win)' },
    { name: 'Lost revenue', color: 'var(--loss)' },
    { name: 'New deals', color: 'var(--brand-2)', line: true },
  ];
}

export function stageBars(target, stages, openTotal) {
  const open = stages.filter((s) => !['won', 'lost'].includes(s.stage));
  const w = Math.max(240, target.clientWidth || 280);
  const h = 200;
  const pad = { t: 24, r: 4, b: 34, l: 4 };
  const iw = w - pad.l - pad.r;
  const ih = h - pad.t - pad.b;
  const svg = el('svg', { viewBox: `0 0 ${w} ${h}`, width: w, height: h, role: 'img', 'aria-label': 'Open pipeline value by stage' });
  const { top, ticks } = niceScale(Math.max(1, ...open.map((s) => s.value)), 3);
  for (const t of ticks) {
    svg.appendChild(el('line', { class: t === 0 ? 'axis' : 'grid-line', x1: pad.l, x2: pad.l + iw, y1: pad.t + ih - (t / top) * ih, y2: pad.t + ih - (t / top) * ih }));
  }
  const step = iw / open.length;
  const bw = Math.min(44, step * 0.66);
  open.forEach((s, i) => {
    const bh = Math.max(2, (s.value / top) * ih);
    const bx = pad.l + step * i + (step - bw) / 2;
    svg.appendChild(el('rect', { class: 'bar', x: bx, y: pad.t + ih - bh, width: bw, height: bh, rx: 5, fill: `var(--stage-${s.stage})` }));
    svg.appendChild(el('text', { x: bx + bw / 2, y: pad.t + ih - bh - 7, 'text-anchor': 'middle', class: 'val-label' }, money(s.value)));
    svg.appendChild(el('text', { x: bx + bw / 2, y: pad.t + ih + 15, 'text-anchor': 'middle', class: 'axis-label' }, s.stage.slice(0, 9)));
    svg.appendChild(el('text', { x: bx + bw / 2, y: pad.t + ih + 26, 'text-anchor': 'middle', class: 'axis-label' }, `${s.deals}d`));
    const hit = el('rect', { class: 'hit', x: pad.l + step * i, y: pad.t - 14, width: step, height: ih + 34 });
    hover(hit, () => `<b>${s.stage}</b>
      <div class="r"><span>Open value</span><span>${full(s.value)}</span></div>
      <div class="r"><span>Deals</span><span>${s.deals}</span></div>
      <div class="r"><span>Share of pipeline</span><span>${openTotal ? Math.round((s.value / openTotal) * 100) : 0}%</span></div>`);
    svg.appendChild(hit);
  });
  target.replaceChildren(svg);
}

export function agingChart(target, buckets) {
  const w = Math.max(240, target.clientWidth || 280);
  const h = 190;
  const pad = { t: 22, r: 4, b: 30, l: 4 };
  const iw = w - pad.l - pad.r;
  const ih = h - pad.t - pad.b;
  const svg = el('svg', { viewBox: `0 0 ${w} ${h}`, width: w, height: h, role: 'img', 'aria-label': 'Open deals grouped by days since last activity' });
  const { top, ticks } = niceScale(Math.max(1, ...buckets.map((b) => b.deals)), 3);
  for (const t of ticks) svg.appendChild(el('line', { class: t === 0 ? 'axis' : 'grid-line', x1: pad.l, x2: pad.l + iw, y1: pad.t + ih - (t / top) * ih, y2: pad.t + ih - (t / top) * ih }));
  const step = iw / buckets.length;
  const bw = Math.min(46, step * 0.66);
  const colors = ['var(--win)', 'var(--stage-qualified)', 'var(--warn)', 'var(--loss)'];
  buckets.forEach((b, i) => {
    const bh = Math.max(2, (b.deals / top) * ih);
    const bx = pad.l + step * i + (step - bw) / 2;
    svg.appendChild(el('rect', { class: 'bar', x: bx, y: pad.t + ih - bh, width: bw, height: bh, rx: 5, fill: colors[i] }));
    svg.appendChild(el('text', { x: bx + bw / 2, y: pad.t + ih - bh - 7, 'text-anchor': 'middle', class: 'val-label' }, String(b.deals)));
    svg.appendChild(el('text', { x: bx + bw / 2, y: pad.t + ih + 15, 'text-anchor': 'middle', class: 'axis-label' }, b.label));
    const hit = el('rect', { class: 'hit', x: pad.l + step * i, y: pad.t - 14, width: step, height: ih + 26 });
    hover(hit, () => `<b>${b.label}</b>
      <div class="r"><span>Open deals</span><span>${b.deals}</span></div>
      <div class="r"><span>Value</span><span>${full(b.value)}</span></div>`);
    svg.appendChild(hit);
  });
  target.replaceChildren(svg);
}

/* ---- HTML bar charts: no SVG text scaling, inherit fonts and theming ---- */
function bars(target, rows) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  const list = document.createElement('div');
  list.className = 'bars';
  list.setAttribute('role', 'list');
  list.setAttribute('aria-label', rows[0]?.aria || 'chart');
  for (const r of rows) {
    const row = document.createElement('div');
    row.className = 'bar-row';
    row.setAttribute('role', 'listitem');
    row.innerHTML = `<div class="bar-top"><span class="bar-name">${esc(r.name)}</span><span class="bar-val">${r.display}</span></div>
      <div class="bar-track">${r.secondary ? `<i class="bar-sec" style="width:${Math.max(1, (r.secondary / max) * 100)}%"></i>` : ''}
        <i style="width:${Math.max(1, (r.value / max) * 100)}%;background:${r.color || 'var(--brand)'}"></i></div>
      ${r.note ? `<div class="bar-note">${r.note}</div>` : ''}`;
    if (r.tip) hover(row, r.tip);
    if (r.onclick) { row.tabIndex = 0; row.onclick = r.onclick; row.onkeydown = (e) => e.key === 'Enter' && r.onclick(); }
    list.append(row);
  }
  target.replaceChildren(list);
}
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function funnelChart(target, steps) {
  bars(target, steps.map((s, i) => ({
    name: `${s.stage} · ${s.deals}`,
    display: `${s.pct}%`,
    value: s.deals,
    color: `var(--stage-${s.stage})`,
    note: i ? `${s.stepPct}% kept from ${steps[i - 1].stage}` : 'all deals entering pipeline',
    tip: () => `<b>${s.stage}</b>
      <div class="r"><span>Reached stage</span><span>${s.deals}</span></div>
      <div class="r"><span>Open value</span><span>${full(s.value)}</span></div>
      <div class="r"><span>Of all leads</span><span>${s.pct}%</span></div>
      ${i ? `<div class="r"><span>From previous</span><span>${s.stepPct}%</span></div>` : ''}`,
  })));
}

export function sourceChart(target, sources) {
  bars(target, sources.slice(0, 6).map((s) => ({
    name: s.key,
    display: money(s.wonValue),
    value: s.wonValue,
    color: 'var(--brand)',
    note: `${s.winRate ?? 0}% win rate · ${s.deals} deals`,
    tip: () => `<b>${s.key}</b>
      <div class="r"><span>Won</span><span>${full(s.wonValue)}</span></div>
      <div class="r"><span>Win rate</span><span>${s.winRate ?? 0}%</span></div>
      <div class="r"><span>Deals</span><span>${s.deals}</span></div>
      <div class="r"><span>Open</span><span>${full(s.openValue)}</span></div>`,
  })));
}

export function repChart(target, reps, medianWon) {
  bars(target, reps.map((r) => ({
    name: r.key,
    display: money(r.wonValue),
    value: r.wonValue,
    secondary: r.openValue,
    color: r.wonValue >= medianWon ? 'var(--win)' : 'var(--brand-2)',
    note: `${r.wonDeals}W / ${r.lostDeals}L · ${r.winRate ?? 0}% win rate · ${money(r.openValue)} open · ${money(r.weighted)} weighted`,
    tip: () => `<b>${r.key}</b>
      <div class="r"><span>Won</span><span>${full(r.wonValue)}</span></div>
      <div class="r"><span>Open (behind bar)</span><span>${full(r.openValue)}</span></div>
      <div class="r"><span>Weighted</span><span>${full(r.weighted)}</span></div>
      <div class="r"><span>Win rate</span><span>${r.winRate ?? 0}%</span></div>
      <div class="r"><span>Total deals</span><span>${r.deals}</span></div>`,
  })));
}

export function sparkline(values, color = 'var(--brand-2)') {
  const w = 120, h = 26;
  const svg = el('svg', { 'aria-hidden': 'true', viewBox: `0 0 ${w} ${h}`, class: 'spark' });
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const span = max - min || 1;
  const pts = values.map((v, i) => [(i / Math.max(1, values.length - 1)) * w, h - 2 - ((v - min) / span) * (h - 5)]);
  if (pts.length > 1) {
    svg.appendChild(el('path', { d: `M${pts.map((p) => p.map((n) => n.toFixed(1)).join(',')).join(' L')} L${w},${h} L0,${h} Z`, fill: color, opacity: .14 }));
    svg.appendChild(el('path', { d: `M${pts.map((p) => p.map((n) => n.toFixed(1)).join(',')).join(' L')}`, fill: 'none', stroke: color, 'stroke-width': 1.8, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', 'vector-effect': 'non-scaling-stroke' }));
  }
  const last = pts.at(-1);
  if (last) svg.appendChild(el('circle', { cx: last[0], cy: last[1], r: 2.4, fill: color }));
  return svg;
}

export function legend(target, series) {
  target.replaceChildren(...series.map((s) => {
    const span = document.createElement('span');
    if (s.line) {
      span.innerHTML = `<svg width="15" height="9" aria-hidden="true"><path d="M0 5h15" stroke="${s.color}" stroke-width="2.2" stroke-linecap="round"/></svg>`;
      span.append(s.name);
    } else {
      const i = document.createElement('i');
      i.style.background = s.color;
      span.append(i, document.createTextNode(s.name));
    }
    return span;
  }));
}

