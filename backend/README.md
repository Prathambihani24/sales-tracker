# UnQue Sales Tracker API — first backend slice

Node.js (22+), Fastify 5, TypeScript, MongoDB. The existing root page remains the browser demo. A separate `/workspace` UI connects to the API for Google login, role-specific dashboards, attendance, visit stages, qualification, assignment, salon history and follow-up resolution. Production verification requires company credentials.

## Run

1. `npm ci` in `backend/`.
2. Copy `.env.example` to `.env`; configure MongoDB, a random JWT secret, Google web client ID and the exact frontend origin. Never commit secrets.
3. `npm run bootstrap-admin -- your.admin@unque.me` using the company-approved first admin email.
4. `npm run build && npm start` (default port 3001).
5. `npm test` uses disposable MongoDB, never the production database. `npm run test:contracts` runs the permission contract checks without a MongoDB process.

Google Identity Services supplies a credential to `POST /api/auth/google` as `{ "credential": "GOOGLE_ID_TOKEN" }`. The API checks signature, audience, verified email, hosted domain and an enabled account in MongoDB. Send the returned one-hour token as `Authorization: Bearer TOKEN`. Keep tokens in memory when connecting the UI. Roles come from MongoDB on every request; there is no public signup, demo password or client-controlled role.

## Implemented endpoints

| Endpoint | Purpose |
| --- | --- |
| GET /health | Database readiness |
| POST /api/auth/google; GET /api/me | Google credential exchange and identity |
| GET /api/dashboard/me | Own assigned salons, completed visits, pending/overdue follow-ups and active shift/visit |
| GET/POST /api/team | Admin account directory and provisioning |
| GET/POST /api/salons | Assigned salon list; admin creation |
| GET /api/salons/:id | Salon profile and company visit history for its assigned associate/admin |
| PATCH /api/salons/:id/profile | Persist chairs, rating, reviews, software and computed ICP |
| PATCH /api/salons/:id/assignment | Admin reassignment with history |
| GET /api/attendance; POST /api/attendance/start | Shift list and clock in |
| POST /api/attendance/:id/break, /resume, /end | Breaks, resume, clock out |
| GET /api/visits; POST /api/visits/start | Visit history and travel start |
| PATCH /api/visits/:id/stage | Travel → pre-planning → entering |
| POST /api/visits/:id/end | Outcome, contact, decision maker, temperature and next action |
| GET /api/follow-ups; PATCH /api/follow-ups/:id | Pending commitments and completion |
| GET /api/dashboard/company | Admin counts from stored records |

Unique partial indexes prevent duplicate open shifts/visits. Follow-up details are embedded in the visit completion write to avoid losing the commitment if another write fails. Server timestamps are UTC; render them in Asia/Kolkata. GPS is optional; missing data is never replaced with zero.

ICP is computed on the server from chairs ≥3, Google rating ≥3.5 and reviews ≥100. Null values yield “Needs profiling”; sales temperature is kept separate. Admin dashboard counts unique salon records by ICP category. Profile writes include the editing user and timestamp. Reassigned associates can read the salon's previous visit history without changing the original visit attribution.

## Verification

`npm run build` and `npm test` pass in this workspace. The real MongoDB test uses `--nounixsocket`, avoiding the workspace restriction that blocked its original startup. Integration checks cover ownership restrictions, ICP thresholds/unknowns, admin counts, reassignment history, visit stages, duplicate open records, follow-ups, breaks and clock-out guards. Live Google verification and frontend-to-API operation still need company configuration.

## Before production

Attendance mutations use revision checks to reject stale updates. MongoDB transactions with shared user/salon revision writes serialize visit start against clock-out, break and reassignment across server instances. A MongoDB replica set or Atlas deployment is required. Tests run against a disposable one-node replica set, including simultaneous visit-start/clock-out attempts. Personal dashboard counts are all-time and scoped to the authenticated user.

- Verify `/workspace` with real company Google accounts and MongoDB. Sessions remain in memory; reloading requires sign-in. No existing browser/sample records are uploaded.
- Supply company MongoDB and Google OAuth settings through the hosting secret manager. Live Google authentication has not been tested without these credentials.
- shortcut: list endpoints cap results at 200; add cursor pagination before larger team rollout.
- Still pending: photo/audio storage, full qualification questionnaire, route telemetry/distance, scheduled notifications, targets/reports, and demo/trial/payment workflows. Counts here are all-time, not date-filtered reports.
- Vercel uses `api/index.ts` and `vercel.json` to deploy the same-origin API. `/api/config` exposes only readiness, missing key names and the public Google client ID. Unconfigured data endpoints return 503; no demo authentication bypass is available.

