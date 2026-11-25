# Field operations pilot

Run `npm ci` and `npm run dev`. For the salesperson demo, use `aarav.shah@unque.me`. The role picker lets you inspect the same browser’s records as an admin. Use sample records only.

Optional map setup: enable Maps JavaScript API on the team’s billing-enabled Google Cloud project. Restrict the browser key to the tracker’s website origins and the Maps JavaScript API. Set `VITE_GOOGLE_MAPS_API_KEY` and a JavaScript `VITE_GOOGLE_MAPS_MAP_ID` in `.env.local` or in Vercel’s build environment. Rebuild after updating them. A development build can use Google’s `DEMO_MAP_ID`. The timeline and Open in Google Maps links work without an API key.

### Shift route and breaks

At clock-in, select the work-route checkbox to start foreground GPS recording. Start and end breaks with the shift controls. A break, clock-out or hidden page stops the watcher. The tracker separates route segments when recording resumes and excludes weak fixes, short jitter and extended gaps from distance. Recorded distance is an estimate based on the points received.

The salesperson home lists assigned stops with Maps directions. The optional stops map shows prior check-in locations when available. In the admin Field Map, choose an associate and date to see shift and break events, GPS segments, numbered salon visits and the most recent fix.

This pilot stores routes, shifts, visits, profiles, assignments and follow-ups in the current browser. Use test data. A shared deployment requires authenticated server storage and rep/admin access controls. Continuous screen-off recording requires a mobile app with background-location support.
