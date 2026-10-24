import { trendChart, funnelChart, stageBars, agingChart, sourceChart, repChart, sparkline, legend, money, full } from './charts.js';

const $ = (s) => document.querySelector(s);
const state = {
  days: Number(localStorage.getItem('days') || 90),
  owner: localStorage.getItem('owner') || '',
  source: localStorage.getItem('source') || '',
  stage: localStorage.getItem('stage') || '',
  q: '',
  sort: JSON.parse(localStorage.getItem('sort') || '{"key":"amount","dir":"desc"}'),
  data: null,
  timer: null,
};
const COLS = [
  { key: 'company', label: 'Company', type: 'text' },
  { key: 'stage', label: 'Stage', type: 'text' },
  { key: 'amount', label: 'Value', type: 'num' },
  { key: 'weighted', label: 'Forecast', type: 'num' },
  { key: 'ageDays', label: 'Age', type: 'num' },
  { key: 'owner', label: 'Rep', type: 'text' },
  { key: 'source', label: 'Source', type: 'text' },
  { key: 'activity', label: 'Actions', type: 'num' },
];
const PROB = { lead: 10, qualified: 25, proposal: 50, negotiation: 75, won: 100, lost: 0 };

const toast = (msg, kind = '') => {
  const node = Object.assign(document.createElement('div'), { className: `toast ${kind}`, textContent: msg });
  $('#toasts').append(node);
  setTimeout(() => node.remove(), 3200);
};
const pct = (n) => `${Math.round(n)}%`;

async function load({ silent = false } = {}) {
  const params = new URLSearchParams({ days: String(state.days) });
  for (const k of ['owner', 'source', 'stage', 'q']) if (state[k]) params.set(k, state[k]);
  try {
    const res = await fetch(`/api/dashboard?${params}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    state.data = await res.json();
    render();
    setStatus(true);
  } catch (err) {
    setStatus(false);
    if (!silent) toast(`Could not load data — ${err.message}`, 'err');
  }
}
function setStatus(ok, extra = '') {
  const line = $('#status-line');
  line.classList.toggle('is-off', !ok);
  if (!ok) { line.textContent = 'disconnected — retrying'; return; }
  const at = new Date(state.data?.generatedAt || Date.now()).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
  line.textContent = `live · ${state.data?.kpis.totalDealCount ?? 0} deals · updated ${at}${extra}`;
}

function render() {
  const d = state.data;
  if (!d) return;
  renderKpis(d);
  legend($('#trend-legend'), trendChart($('#chart-trend'), d.trend));
  $('#trend-sub').textContent = `Closed-won vs lost value and new deals · last ${d.days} days`;
  funnelChart($('#chart-funnel'), d.funnel);
  stageBars($('#chart-stages'), d.stages, d.kpis.openValue);
  agingChart($('#chart-aging'), d.aging);
  sourceChart($('#chart-sources'), d.sources);
  const sortedWon = d.reps.map((r) => r.wonValue).sort((a, b) => a - b);
  repChart($('#chart-reps'), d.reps, sortedWon[Math.floor(sortedWon.length / 2)] ?? 0);
  $('#chart-reps').hidden = $('#btn-toggle-reps').getAttribute('aria-expanded') !== 'true';
  renderAlerts(d);
  renderFilters(d);
  renderTable(d);
  setStatus(true);
}

// SVG line/bar charts measure their container, so re-draw them when it resizes.
let resizeTimer = 0;
new ResizeObserver(() => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (state.data) {
    trendChart($('#chart-trend'), state.data.trend);
    stageBars($('#chart-stages'), state.data.stages, state.data.kpis.openValue);
    agingChart($('#chart-aging'), state.data.aging);
  } }, 120);
}).observe($('.content'));

function delta(v, invert = false) {
  if (v === null || v === undefined) return '';
  const good = invert ? v < 0 : v > 0;
  return `<span class="${good ? 'trend-up' : 'trend-down'}">${v > 0 ? '▲' : '▼'} ${Math.abs(v)}%</span> vs prior period`;
}
function renderKpis(d) {
  const k = d.kpis;
  const wonTrend = d.trend.map((t) => t.won);
  const newTrend = d.trend.map((t) => t.new);
  const openTrend = d.trend.map((t) => t.created - t.won - t.lost);
  const cards = [
    { k: 'Open pipeline', v: money(k.openValue), accent: 'var(--brand)', sub: `${k.openDeals} deals in flight`, spark: openTrend },
    { k: 'Weighted forecast', v: money(k.weighted), accent: 'var(--brand-2)', sub: 'stage-probability adjusted', spark: openTrend },
    { k: `Won · ${d.days}d`, v: money(k.wonValue), accent: 'var(--win)', sub: delta(k.wonDelta) || `${k.wonDeals} deals closed`, spark: wonTrend },
    { k: 'Win rate', v: k.winRate === null ? '—' : pct(k.winRate), accent: 'var(--info)', sub: `${k.wonDeals} won / ${k.lostDeals} lost`, spark: d.trend.map((t) => t.winRate ?? 0) },
    { k: 'Avg deal size', v: money(k.avgDealSize), accent: 'var(--violet)', sub: 'on closed-won', spark: wonTrend },
    { k: 'New leads', v: String(k.newDeals), accent: 'var(--stage-qualified)', sub: `created in ${d.days}d`, spark: newTrend },
    { k: 'Stalled deals', v: String(k.stalledDeals), accent: 'var(--warn)', sub: `untouched > ${d.days}d`, spark: newTrend },
  ];
  $('#kpis').replaceChildren(...cards.map((c) => {
    const node = document.createElement('div');
    node.className = 'kpi';
    node.style.setProperty('--accent', c.accent);
    node.innerHTML = `<div class="k">${c.k}</div><div class="v">${c.v}</div><div class="d">${c.sub}</div>`;
    if (c.spark?.length > 1) node.append(sparkline(c.spark, c.accent));
    return node;
  }));
}

function renderAlerts(d) {
  const open = d.deals.filter((x) => x.stage !== 'won' && x.stage !== 'lost');
  const stalled = open.filter((x) => x.ageDays > d.days).sort((a, b) => b.amount - a.amount);
  const bigStuck = open.filter((x) => x.amount >= 100000 && x.ageDays > 30 && !stalled.includes(x)).sort((a, b) => b.amount - a.amount);
  const rows = [
    ...stalled.slice(0, 6).map((x) => ({ ...x, why: `no activity in ${x.ageDays} days`, cls: 'pill-warn' })),
    ...bigStuck.slice(0, 4).map((x) => ({ ...x, why: `large deal idle ${x.ageDays} days`, cls: 'pill-loss' })),
  ];
  $('#alert-count').textContent = String(stalled.length + bigStuck.length);
  const list = $('#alert-list');
  if (!rows.length) { list.replaceChildren(Object.assign(document.createElement('li'), { textContent: 'Nothing stale — all deals touched recently.' })); return; }
  list.replaceChildren(...rows.map((x) => {
    const li = document.createElement('li');
    li.className = x.cls;
    li.innerHTML = `<b>${x.company}</b><span class="t">${x.why}</span><span class="t">${money(x.amount)} · ${x.stage} · ${x.owner}</span>`;
    li.onclick = () => openDrawer(x);
    return li;
  }));
}

function renderFilters(d) {
  const fill = (sel, label, values, current) => {
    const node = $(sel);
    const wanted = [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b));
    const sig = wanted.join('|');
    if (node.dataset.sig !== sig) {
      node.dataset.sig = sig;
      node.replaceChildren(new Option(`All ${label}`, ''), ...wanted.map((v) => new Option(v, v)));
    }
    node.value = current;
  };
  fill('#f-owner', 'reps', d.reps.map((r) => r.key), state.owner);
  fill('#f-source', 'sources', d.sources.map((s) => s.key), state.source);
  fill('#f-stage', 'stages', ['lead', 'qualified', 'proposal', 'negotiation', 'won', 'lost'], state.stage);
  $('#owner-list').replaceChildren(...d.reps.map((r) => Object.assign(document.createElement('option'), { value: r.key })));
}

function sortRows(rows) {
  const { key, dir } = state.sort;
  const mul = dir === 'asc' ? 1 : -1;
  const openFirst = (x) => (x.stage !== 'won' && x.stage !== 'lost' ? 0 : 1);
  return [...rows].sort((a, b) => (openFirst(a) - openFirst(b)) || mul * cmp(a, b));
  function cmp(a, b) {
    const av = key === 'weighted' ? a.amount * (PROB[a.stage] / 100) : a[key];
    const bv = key === 'weighted' ? b.amount * (PROB[b.stage] / 100) : b[key];
    if (typeof av === 'number' || typeof bv === 'number') return (Number(av) || 0) - (Number(bv) || 0);
    return String(av ?? '').localeCompare(String(bv ?? ''));
  }
}

function renderTable(d) {
  if (!$('#deal-head').childElementCount) {
    $('#deal-head').replaceChildren(...COLS.map((c) => {
      const th = document.createElement('th');
      th.textContent = c.label;
      th.className = c.type === 'num' ? 'num' : '';
      th.onclick = () => {
        state.sort = { key: c.key, dir: state.sort.key === c.key && state.sort.dir === 'desc' ? 'asc' : 'desc' };
        localStorage.setItem('sort', JSON.stringify(state.sort));
        renderTable(state.data);
      };
      $('#deal-head').append(th);
    }));
  }
  [...$('#deal-head').children].forEach((th, i) => th.dataset.dir = COLS[i].key === state.sort.key ? state.sort.dir : '');
  const rows = sortRows(d.deals);
  const maxAmount = Math.max(1, ...rows.map((r) => r.amount));
  $('#deal-count').textContent = `· ${rows.length} shown of ${d.kpis.totalDealCount}`;
  $('#deals-empty').hidden = rows.length > 0;
  $('#deal-body').replaceChildren(...rows.map((r) => {
    const tr = document.createElement('tr');
    const forecast = r.amount * (PROB[r.stage] / 100);
    const ageCls = r.ageDays > 60 ? 'age-hot' : r.ageDays > 30 ? 'age-warm' : '';
    tr.innerHTML = `<td><div class="co">${esc(r.company)}</div><div class="chan">${esc(r.contact || r.id)}</div></td>
      <td><span class="stage ${r.stage}">${r.stage}</span></td>
      <td class="num bar-cell">${money(r.amount)}<i style="width:${Math.round((r.amount / maxAmount) * 100)}%"></i></td>
      <td class="num">${r.stage === 'won' || r.stage === 'lost' ? '—' : money(forecast)}</td>
      <td class="num ${ageCls}">${r.ageDays ?? 0}d</td>
      <td>${esc(r.owner)}</td><td class="chan">${esc(r.source)}</td>
      <td class="num">${r.activity}</td>`;
    tr.onclick = () => openDrawer(r);
    tr.tabIndex = 0;
    tr.onkeydown = (e) => { if (e.key === 'Enter') openDrawer(r); };
    return tr;
  }));
}
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function openDrawer(deal) {
  const d = state.data;
  const history = (d.activity || []).filter((e) => e.deal_id === deal.id);
  const body = $('#drawer-body');
  $('#drawer-title').textContent = deal.company;
  body.innerHTML = `
    <div class="meta">
      <div><div class="k">Value</div><div class="v">${full(deal.amount)}</div></div>
      <div><div class="k">Forecast</div><div class="v">${full(deal.amount * PROB[deal.stage] / 100)}</div></div>
      <div><div class="k">Rep</div><div class="v">${esc(deal.owner)}</div></div>
      <div><div class="k">Source</div><div class="v">${esc(deal.source)}</div></div>
      <div><div class="k">Contact</div><div class="v" style="font-size:12px">${esc(deal.contact || '—')}</div></div>
      <div><div class="k">Idle</div><div class="v">${deal.ageDays}d</div></div>
    </div>
    <div><div class="k" style="font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:var(--ink-3);font-weight:600">Move stage</div>
      <div class="stage-move" style="margin-top:7px">${['lead', 'qualified', 'proposal', 'negotiation', 'won', 'lost']
        .map((s) => `<button data-stage="${s}" class="${s === deal.stage ? 'is-on' : ''}">${s}</button>`).join('')}</div></div>
    <div><div class="k" style="font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:var(--ink-3);font-weight:600">Activity timeline</div>
      <ul class="timeline" style="margin-top:10px">${history.length ? history.map((e) => `<li class="${e.detail?.includes('won') ? 'won' : e.detail?.includes('lost') ? 'lost' : ''}">
        <div>${e.kind === 'stage' ? esc(e.detail) : `${esc(e.kind)} · ${esc(e.detail)}`}</div>
        <div class="when">${new Date(e.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</div></li>`).join('')
        : '<li>Only a creation event so far.</li>'}
      </ul></div>`;
  body.querySelectorAll('[data-stage]').forEach((btn) => {
    btn.onclick = async () => {
      const res = await fetch('/api/stage', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: deal.id, stage: btn.dataset.stage }) });
      const out = await res.json();
      if (!out.ok) return toast(out.error || 'update failed', 'err');
      toast(`${deal.company} → ${btn.dataset.stage}`, 'ok');
      $('#drawer').hidden = true;
      load({ silent: true });
    };
  });
  $('#drawer').hidden = false;
  $('#drawer-close').focus();
}

/* controls */
$('#search').oninput = (e) => { state.q = e.target.value; clearTimeout(state.timer); state.timer = setTimeout(load, 260); };
for (const [sel, key] of [['#f-owner', 'owner'], ['#f-source', 'source'], ['#f-stage', 'stage']]) {
  $(sel).onchange = (e) => { state[key] = e.target.value; localStorage.setItem(key, e.target.value); load(); };
}
$('.segmented').onclick = (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  state.days = Number(btn.dataset.days);
  localStorage.setItem('days', String(state.days));
  document.querySelectorAll('.segmented button').forEach((b) => b.classList.toggle('is-on', b === btn));
  load();
};
$('#btn-clear').onclick = () => {
  Object.assign(state, { owner: '', source: '', stage: '', q: '' });
  for (const k of ['owner', 'source', 'stage']) localStorage.removeItem(k);
  $('#search').value = '';
  load();
};
$('#btn-refresh').onclick = () => load().then(() => toast('Refreshed', 'ok'));
$('#btn-ingest').onclick = async () => {
  const out = await (await fetch('/api/ingest', { method: 'POST' })).json();
  const n = out.results?.reduce((t, r) => t + (r.rows || 0), 0) || 0;
  $('#ingest-out').textContent = out.results?.length ? `${out.results.length} file(s), ${n} rows` : 'inbox empty';
  load({ silent: true });
};
$('#btn-add').onclick = () => { $('#modal').hidden = false; $('#modal').querySelector('input[name=company]').focus(); };
$('#modal-cancel').onclick = () => { $('#modal').hidden = true; };
$('#modal').onclick = (e) => { if (e.target === $('#modal')) $('#modal').hidden = true; };
$('#deal-form').onsubmit = async (e) => {
  e.preventDefault();
  const body = Object.fromEntries(new FormData(e.target));
  body.amount = Number(body.amount) || 0;
  const res = await fetch('/api/deals', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const out = await res.json();
  if (!out.ok) return toast(out.error || 'save failed', 'err');
  toast(`${body.company} saved`, 'ok');
  $('#modal').hidden = true;
  $('#deal-form').reset();
  load({ silent: true });
};
$('#drawer-close').onclick = () => { $('#drawer').hidden = true; $('#search').focus(); };
$('#btn-toggle-reps').onclick = (e) => {
  const open = e.currentTarget.getAttribute('aria-expanded') !== 'true';
  e.currentTarget.setAttribute('aria-expanded', String(open));
  e.currentTarget.textContent = open ? 'Hide' : 'Show';
  $('#chart-reps').hidden = !open;
};

const theme = document.createElement('button');
theme.className = 'theme-toggle';
theme.setAttribute('aria-label', 'Toggle colour theme');
theme.textContent = localStorage.getItem('theme') === 'light' ? '☾' : '☀';
theme.onclick = () => {
  const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
  document.documentElement.dataset.theme = next;
  localStorage.setItem('theme', next);
  theme.textContent = next === 'light' ? '☾' : '☀';
};
theme.textContent = localStorage.getItem('theme') === 'light' ? '☾' : '☀';
document.documentElement.dataset.theme = localStorage.getItem('theme') || 'dark';
$('.controls').append(theme);

document.onkeydown = (e) => {
  if (e.target.matches('input, select, textarea')) {
    if (e.key === 'Escape') e.target.blur();
    return;
  }
  if (e.key === '/') { e.preventDefault(); $('#search').focus(); }
  if (e.key.toLowerCase() === 'r') load().then(() => toast('Refreshed', 'ok'));
  if (e.key.toLowerCase() === 'n') { e.preventDefault(); $('#btn-add').click(); }
  if (e.key === 'Escape') { $('#drawer').hidden = true; $('#modal').hidden = true; }
};

document.addEventListener('visibilitychange', () => { if (!document.hidden) load({ silent: true }); });
setInterval(() => load({ silent: true }), 60000);
document.querySelector('.segmented button[data-days="90"]').classList.toggle('is-on', state.days === 90);
document.querySelectorAll('.segmented button').forEach((b) => b.classList.toggle('is-on', Number(b.dataset.days) === state.days));
load();
