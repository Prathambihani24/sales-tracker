# Field operations pilot

Run `npm ci` and `npm run dev`. For the salesperson demo, use `aarav.shah@unque.me`. The role picker lets you inspect the same browser’s records as an admin. Use sample records only.

Optional map setup: enable Maps JavaScript API on the team’s billing-enabled Google Cloud project. Restrict the browser key to the tracker’s website origins and the Maps JavaScript API. Set `VITE_GOOGLE_MAPS_API_KEY` and a JavaScript `VITE_GOOGLE_MAPS_MAP_ID` in `.env.local` or in Vercel’s build environment. Rebuild after updating them. A development build can use Google’s `DEMO_MAP_ID`. The timeline and Open in Google Maps links work without an API key.

### Shift route and breaks

At clock-in, select the work-route checkbox to start foreground GPS recording. Start and end breaks with the shift controls. A break, clock-out or hidden page stops the watcher. The tracker separates route segments when recording resumes and excludes weak fixes, short jitter and extended gaps from distance. Recorded distance is an estimate based on the points received.

Clock-in from the salesperson home opens the Field Map. Use Mark Visit for an assigned salon or walk-in, then End Visit to save the prefilled salon, outcome, possible follow-up, notes and one optional JPEG, PNG or WebP photo. Clock-out asks for confirmation and opens Track History with a date picker, map and timeline. Assigned-stop pins use previous check-ins where available and Maps directions work for stops without a pin. In the admin Field Map, choose an associate and date to see shift and break events, GPS segments, numbered salon visits and the visit detail, including attached proof when available.

This pilot stores routes, shifts, visits, profiles, assignments, photos and follow-ups in the current browser. Use test data. Photos are resized and re-encoded without their original metadata, and are never uploaded by the pilot. A shared deployment requires authenticated server storage and rep/admin access controls. Continuous screen-off recording requires a mobile app with background-location support.
