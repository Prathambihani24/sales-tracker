const radians = value => value * Math.PI / 180;
const dayMs = 24 * 60 * 60 * 1000;
const maxGapMs = 3 * 60 * 1000;

function metresBetween(a, b) {
  const lat = radians(b.lat - a.lat);
  const lng = radians(b.lng - a.lng);
  const value = Math.sin(lat / 2) ** 2 +
    Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(lng / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(Math.min(1, value)));
}

export function addFix(points, point) {
  if (![point.lat, point.lng, point.accuracy, point.at].every(Number.isFinite) ||
      Math.abs(point.lat) > 90 || Math.abs(point.lng) > 180 ||
      point.accuracy < 0 || point.accuracy > 65) return points;
  const previous = points.at(-1);
  if (previous && point.at <= previous.at) return points;
  const elapsed = previous ? point.at - previous.at : 0;
  if (previous?.segment === point.segment && elapsed < maxGapMs) {
    const distance = metresBetween(previous, point);
    if (elapsed < 10000 ||
        distance < Math.max(12, point.accuracy, previous.accuracy) ||
        distance > elapsed * 0.05) return points;
  }
  return [...points, point];
}

export function activeBreak(shift) {
  return (shift?.breaks || []).find(entry => !entry.end);
}

export function shiftAction(previous, rep, action, now) {
  const shift = previous.shifts.find(entry => entry.rep === rep && !entry.out);
  const visiting = previous.visits.some(visit => visit.rep === rep && !visit.end);
  if (action === 'in' || action === 'in-with-gps') {
    if (shift) return previous;
    return { ...previous, shifts: [...previous.shifts, {
      id: crypto.randomUUID(), rep, in: now, gps: action === 'in-with-gps', breaks: [], points: [],
    }] };
  }
  if (!shift || visiting) return previous;
  const pause = activeBreak(shift);
  if (action === 'break-start' && pause || action === 'break-end' && !pause) return previous;
  if (!['out', 'break-start', 'break-end'].includes(action)) return previous;
  const breaks = action === 'break-start'
    ? [...(shift.breaks || []), { start: now }]
    : (shift.breaks || []).map(entry => entry.end ? entry : { ...entry, end: now });
  const next = action === 'out' ? { ...shift, out: now, breaks } : { ...shift, breaks };
  return { ...previous, shifts: previous.shifts.map(entry => entry.id === shift.id ? next : entry) };
}

export function shiftsOnDate(shifts, date, now) {
  const start = Date.parse(date + 'T00:00:00+05:30');
  const end = start + dayMs;
  return shifts.filter(shift => Date.parse(shift.in) < end &&
    (shift.out ? Date.parse(shift.out) : now) >= start);
}

export function shiftSummary(shifts, date, now) {
  const start = Date.parse(date + 'T00:00:00+05:30');
  const end = start + dayMs;
  let workMs = 0;
  let breakMs = 0;
  let distance = 0;
  const paths = [];
  const timeline = [];
  const time = value => typeof value === 'number' ? value : Date.parse(value);
  const onDay = value => time(value) >= start && time(value) < end;
  const duration = (from, to) => Math.max(0, Math.min(time(to), end) - Math.max(time(from), start));
  for (const shift of shiftsOnDate(shifts, date, now)) {
    workMs += duration(shift.in, shift.out || now);
    if (onDay(shift.in)) timeline.push({ at: shift.in, label: 'Clocked in' });
    if (shift.out && onDay(shift.out)) timeline.push({ at: shift.out, label: 'Clocked out' });
    for (const pause of shift.breaks || []) {
      breakMs += duration(pause.start, pause.end || shift.out || now);
      if (onDay(pause.start)) timeline.push({ at: pause.start, label: 'Break started' });
      if (pause.end && onDay(pause.end)) timeline.push({ at: pause.end, label: 'Break ended' });
    }
    let previous;
    let path;
    for (const point of (shift.points || []).filter(point => onDay(point.at))) {
      if (!previous || point.segment !== previous.segment || point.at - previous.at >= maxGapMs) {
        path = [];
        paths.push(path);
      } else {
        distance += metresBetween(previous, point);
      }
      path.push(point);
      previous = point;
    }
  }
  return { workMs: Math.max(0, workMs - breakMs), breakMs, distance, paths, timeline,
    lastFix: paths.at(-1)?.at(-1) };
}

export function formatDuration(ms) {
  const minutes = Math.floor(ms / 60000);
  return Math.floor(minutes / 60) + 'h ' + minutes % 60 + 'm';
}

export function formatDistance(summary) {
  return summary.paths.some(path => path.length > 1)
    ? (summary.distance / 1000).toFixed(2) + ' km' : '—';
}
