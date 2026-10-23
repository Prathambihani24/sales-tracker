# sales-tracker

Zero-dependency sales pipeline tracker. Drop a CRM export in `inbox/`, it ingests itself and
rewrites the report. Needs Node 22 (`node:sqlite`) and nothing else.

## Auto mode (already installed)
launchd runs `track.mjs run` whenever `inbox/` changes (`WatchPaths`) and hourly (`StartInterval`).
Log: `logs/run.log`.

```sh
npm run install-scheduler     # load the agent (already done)
npm run uninstall-scheduler   # stop it
launchctl print gui/$(id -u)/com.pratham.sales-tracker | head   # is it alive?
```

## Manual
```sh
node track.mjs run       # ingest inbox + rewrite report (what the scheduler calls)
node track.mjs report    # report only
node track.mjs deals     # top 50 deals
node track.mjs history   # last 40 stage/amount changes
node track.mjs add "Acme" proposal 48000 Riya   # hand-enter a deal
npm test                 # assertions
```

## Feeding it
Copy `.csv`, `.tsv`, `.json`, `.jsonl` or `.ndjson` into `inbox/`. Files move to `processed/`
after ingest. CRM headers (`Deal Name`, `Account Name`, `Pipeline Stage`, `Deal Value`,
`Close Date`, …) match case-, space- and underscore-insensitively, including trailing-token
matches; `$` and thousands separators in amounts parse fine.

Rows upsert by `id`, falling back to `company|contact`, so re-importing the same export updates
stages instead of duplicating deals. Every stage and amount change lands in `events` — that is
your history.

## Outputs
`reports/report-YYYY-MM-DD.txt`: open pipeline value, won/lost, win rate, avg won deal, per-stage,
per-rep, per-source, and stale deals (untouched for `SALES_WINDOW_DAYS`, default 30).
Database: `data/sales.db`.

## Not included
No inbound integrations (HubSpot/Salesforce/Freshsales APIs, email, Google Sheets) — it only knows
what you drop in `inbox/`. No UI, no alerting on stale deals.
