# Field operations pilot

Run `npm ci` and `npm run dev`. For the salesperson demo, use `aarav.shah@unque.me`. The role picker lets you inspect the same browser’s records as an admin. Use sample records only.

Optional map setup: enable Maps JavaScript API on the team’s billing-enabled Google Cloud project. Restrict the browser key to the tracker’s website origins and the Maps JavaScript API. Set `VITE_GOOGLE_MAPS_API_KEY` and a JavaScript `VITE_GOOGLE_MAPS_MAP_ID` in `.env.local` or in Vercel’s build environment. Rebuild after updating them. A development build can use Google’s `DEMO_MAP_ID`. The timeline and Open in Google Maps links work without an API key.

This pilot uses local browser storage for shifts, visits, profiles, assignments and follow-ups. It captures location only when the associate selects it for a check-in. It has no shared database, verified company login, background tracking, or Places lookup. Before running a field pilot with real staff, add authenticated server writes and rep/admin access controls.
