import assert from 'node:assert/strict';
import { activeBreak, addFix, formatDistance, shiftAction, shiftSummary } from '../src/shift-route.js';
import { googleDirectionsUrl } from '../src/field-data.js';

const clock = time => '2026-11-25T' + time + ':00+05:30';
const fix = (time, lat, segment, accuracy = 20) => ({
  lat, lng: 73.86, segment, accuracy, at: Date.parse(clock(time)),
});
const rep = 'Aarav';
const started = shiftAction({ shifts: [], visits: [] }, rep, 'in-with-gps', clock('09:00'));
assert(started.shifts[0].gps);
assert.equal(shiftAction(started, rep, 'in', clock('09:01')), started);
const paused = shiftAction(started, rep, 'break-start', clock('10:00'));
assert(activeBreak(paused.shifts[0]));
assert.equal(shiftAction(paused, rep, 'break-start', clock('10:01')), paused);
const resumed = shiftAction(paused, rep, 'break-end', clock('10:15'));
assert(!activeBreak(resumed.shifts[0]));
const finished = shiftAction(resumed, rep, 'out', clock('11:00'));
assert.equal(finished.shifts[0].out, clock('11:00'));
const closedOnBreak = shiftAction(paused, rep, 'out', clock('10:15'));
assert.equal(closedOnBreak.shifts[0].breaks[0].end, clock('10:15'));
const visiting = { ...started, visits: [{ rep }] };
assert.equal(shiftAction(visiting, rep, 'out', clock('09:30')), visiting);
assert.equal(shiftAction(visiting, rep, 'break-start', clock('09:30')), visiting);

const first = addFix([], fix('09:00', 18.520, 'a'));
assert.equal(addFix(first, fix('09:01', 18.521, 'a', 150)), first);
assert.equal(addFix(first, fix('09:01', 18.52001, 'a')), first);
assert.equal(addFix(first, fix('09:01', 18.82, 'a')), first);
const beforeBreak = addFix(first, fix('09:01', 18.521, 'a'));
const afterBreak = addFix(beforeBreak, fix('10:16', 19, 'b'));
const more = addFix(afterBreak, fix('10:17', 19.001, 'b'));
const withGap = addFix(more, fix('10:25', 19.040, 'b'));
const shift = { ...finished.shifts[0], points: withGap };
const result = shiftSummary([shift], '2026-11-25', Date.parse(clock('11:30')));
assert.equal(result.paths.length, 3);
assert.equal(formatDistance(result), '0.22 km');
assert.equal(result.workMs / 60000, 105);
assert.equal(result.breakMs / 60000, 15);
assert.equal(result.timeline.length, 4);
assert.equal(formatDistance(shiftSummary(started.shifts, '2026-11-25', Date.parse(clock('09:30')))), '—');

const overnight = { in: clock('23:00'), out: '2026-11-26T01:00:00+05:30', breaks: [] };
assert.equal(shiftSummary([overnight], '2026-11-26', Date.parse(overnight.out)).workMs / 60000, 60);
assert.match(googleDirectionsUrl({ name: 'Aura Hair Studio', area: 'Baner', city: 'Pune' }), /Aura%20Hair%20Studio%2C%20Baner%2C%20Pune/);
console.log('Shift, break, GPS filtering, distance, overnight and directions tests passed.');
