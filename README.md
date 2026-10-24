# Pipeline — Sales Tracking

Zero-dependency sales pipeline tracker with a live dashboard. Drop a CRM export in
`inbox/`, it ingests itself, and a web UI shows the whole pipeline with charts.
Needs Node 22 (`node:sqlite`) and nothing else.

## Two launchd agents (both installed & running)

| Agent | What it does |
|---|---|
| `com.pratham.sales-tracker` | Ingests `inbox/` on change + hourly → `data/sales.db` + `reports/*.txt` |
| `com.pratham.sales-dashboard` | Serves the web UI at `http://127.0.0.1:4325`, restarts on failure |

```sh
launchctl print gui/$(id -u)/com.pratham.sales-tracker | head   # is the ingest agent alive?
launchctl print gui/$(id -u)/com.pratham.sales-dashboard | head  # is the server alive?
npm run uninstall-scheduler      # stop the ingest agent
npm run uninstall-dashboard      # stop the server
```

## Use it
```sh
node track.mjs run       # ingest inbox + write a text report (what the ingest agent calls)
node track.mjs report    # report only
node track.mjs deals     # top 50 deals
node track.mjs history   # last 40 stage/amount changes
node track.mjs add "Acme" proposal 48000 Riya   # hand-enter a deal
npm test                 # 18 assertions + 15 unit assertions
```
Then open **`http://127.0.0.1:4325`** for the charts.

## Feeding it
Copy `.csv`, `.tsv`, `.json`, `.jsonl` or `.ndjson` into `inbox/`. Files move to `processed/`
after ingest. CRM headers (`Deal Name`, `Account Name`, `Pipeline Stage`, `Deal Value`,
`Close Date`, `Owner`, `Lead Source`, …) match case-, space- and underscore-insensitively,
including trailing-token matches; `$12,500.50` parses fine.

Rows upsert by `id`, falling back to `company|contact`, so re-importing the same export
updates stages instead of duplicating deals. Every stage and amount change is an `events`
row — that is your audit trail.

## What the dashboard shows
KPI cards (open pipeline, weighted forecast, won/lost, win rate, avg deal size, new leads,
stalled deals) with per-month sparklines · won/lost revenue and new deals over time ·
conversion funnel · pipeline value by stage · deal aging · source performance · rep
leaderboard · full deal table with sort · alerts for stalled and idle high-value deals ·
a deal detail drawer with stage-move buttons and the activity timeline. Filters by rep,
source, stage and search, with a 30/60/90/180/365-day window.

## Not included
No inbound integrations (HubSpot/Salesforce/Freshsales APIs, email, Google Sheets) — it
only knows what you drop in `inbox/`. No alerting on stale deals (they are surfaced in the
sidebar and the report). No multi-user auth.
