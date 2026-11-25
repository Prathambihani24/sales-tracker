import React, { useMemo, useState } from 'react';
import { CalendarDays, Clock3, LocateFixed, MapPin, Navigation, Plus } from 'lucide-react';
import FieldMap from './FieldMap.jsx';
import { captureLocation, fieldDate, fieldTime, googleDirectionsUrl, googleLocationUrl, icpCategory, salonKey, visitOutcomes, visitStats } from './field-data.js';
import { activeBreak, formatDistance, formatDuration, shiftAction, shiftsOnDate, shiftSummary } from './shift-route.js';
import './field.css';

const followupOutcomes = ['Owner unavailable', 'Spoke to owner', 'Demo booked'];
const emptyProfile = { chairs: '', rating: '', reviews: '', software: '' };

function Metrics({ items }) {
  return <div className="field-metrics">
    {items.map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}
  </div>;
}

export function SalesField({ rep, today, now, field, salons, saveField, navigate, gpsStatus, isHome }) {
  const [selectedSalon, setSelectedSalon] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [outcome, setOutcome] = useState('');
  const [profileOpen, setProfileOpen] = useState(false);
  const [recordRoute, setRecordRoute] = useState(false);
  const [showStopsMap, setShowStopsMap] = useState(false);
  const [selectedStop, setSelectedStop] = useState('');
  const repShifts = field.shifts.filter(entry => entry.rep === rep);
  const shift = repShifts.find(entry => !entry.out);
  const todayShifts = shiftsOnDate(repShifts, today, now);
  const summary = shiftSummary(todayShifts, today, now);
  const onBreak = activeBreak(shift);
  const lastShift = todayShifts.at(-1);
  const activeVisit = field.visits.find(visit => visit.rep === rep && !visit.end);
  const visitsToday = field.visits.filter(visit => visit.rep === rep && visit.end && fieldDate(visit.start) === today);
  const stats = visitStats(visitsToday);
  const assigned = salons.filter(salon => salon.assigned === rep);
  const selectedDestination = assigned.find(salon => String(salon.id) === selectedSalon);
  const destinations = assigned.filter(salon =>
    !visitsToday.some(visit => visit.salonId === String(salon.id)));
  const destinationsWithPins = destinations.flatMap(salon => {
    const checkIn = field.visits.findLast(visit => visit.salonId === String(salon.id) && visit.point);
    return checkIn ? [{ id: String(salon.id), name: salon.name, point: checkIn.point }] : [];
  });
  const mapStop = destinations.find(salon => String(salon.id) === selectedStop);
  const due = Object.entries(field.followups).filter(([id, visit]) =>
    assigned.some(salon => String(salon.id) === id) && visit.nextDate <= today,
  );

  function changeShift(action) {
    setError('');
    if (activeVisit) {
      setError('Finish the active visit before changing your shift status.');
      return;
    }
    const now = new Date().toISOString();
    saveField(previous => shiftAction(previous, rep, action, now));
  }
  const toggleShift = () => changeShift(shift ? 'out' : recordRoute ? 'in-with-gps' : 'in');

  async function startVisit(event) {
    event.preventDefault();
    if (busy || activeVisit || !shift || onBreak) return;
    setError('');
    const input = new FormData(event.currentTarget);
    const salon = assigned.find(entry => String(entry.id) === selectedSalon);
    const draft = salon || {
      name: String(input.get('name') || '').trim(),
      city: String(input.get('city') || '').trim(),
      area: String(input.get('area') || '').trim(),
    };
    if ((!salon && selectedSalon !== 'walk-in') || !draft.name || !draft.city) {
      setError('Choose an assigned salon or enter the walk-in name and city.');
      return;
    }
    setBusy(true);
    const start = new Date().toISOString();
    try {
      const point = input.get('withLocation') ? await captureLocation() : null;
      const recorded = saveField(previous => {
        const currentShift = previous.shifts.find(entry => entry.id === shift.id);
        if (previous.visits.some(visit => visit.rep === rep && !visit.end) ||
            !currentShift || currentShift.out || activeBreak(currentShift)) return previous;
        // shortcut: match a walk-in by name, city and area until a stable salon directory exists.
        const matches = [...salons, ...Object.values(previous.leads)];
        const existing = salon || matches.find(entry => salonKey(entry) === salonKey(draft));
        const current = existing || { ...draft, id: crypto.randomUUID(), assigned: rep, stage: 'New Lead' };
        return {
          ...previous,
          leads: existing ? previous.leads : { ...previous.leads, [current.id]: current },
          visits: [...previous.visits, {
            id: crypto.randomUUID(), salonId: String(current.id), rep, name: current.name,
            city: current.city, area: current.area, start, point,
          }],
        };
      });
      if (recorded) {
        setSelectedSalon('');
        setOutcome('');
        setProfileOpen(false);
      }
    } catch {
      setError('Location capture failed. Try again or turn off location capture.');
    } finally {
      setBusy(false);
    }
  }

  function finishVisit(event) {
    event.preventDefault();
    if (!activeVisit || !visitOutcomes.includes(outcome)) return;
    const data = new FormData(event.currentTarget);
    const nextDate = String(data.get('nextDate') || '');
    const nextAction = String(data.get('nextAction') || '').trim();
    if (followupOutcomes.includes(outcome) && (!nextDate || !nextAction)) {
      setError('Enter a date and next action for the follow-up.');
      return;
    }
    const profile = profileOpen ? {
      chairs: Number(data.get('chairs')),
      rating: Number(data.get('rating')),
      reviews: Number(data.get('reviews')),
      software: String(data.get('software') || ''),
    } : null;
    const end = new Date().toISOString();
    const result = {
      ...activeVisit, end, outcome,
      note: String(data.get('note') || '').trim(), nextDate, nextAction,
    };
    if (saveField(previous => {
      if (!previous.visits.some(visit => visit.id === activeVisit.id && !visit.end)) return previous;
      return {
        ...previous,
        visits: previous.visits.map(visit => visit.id === result.id ? result : visit),
        profiles: profile ? { ...previous.profiles, [result.salonId]: profile } : previous.profiles,
        followups: nextDate ? { ...previous.followups, [result.salonId]: result } : previous.followups,
      };
    })) {
      setError('');
      setOutcome('');
      setProfileOpen(false);
    }
  }

  const existingProfile = field.profiles[activeVisit?.salonId] || emptyProfile;
  return <section className="field-work" aria-label="Your field work">
    {isHome && <div className="field-hero">
      <div><small>UNQUE FIELD SALES</small><h1>{onBreak ? 'On break' : shift ? 'On duty' : lastShift ? 'Clocked out' : 'Ready to start?'}</h1>
        <p>{rep} · {shift ? 'In at ' + fieldTime(shift.in) : lastShift ? 'Out at ' + fieldTime(lastShift.out) : 'Clock in to log your first visit.'}</p></div>
      <button className="btn" type="button" onClick={toggleShift} disabled={busy}>
        <Clock3 size={17}/> {shift ? 'Clock out' : 'Clock in'}
      </button>
    </div>}
    {!isHome && <div className="field-actions">
      <button className="btn secondary" type="button" onClick={toggleShift} disabled={busy}>
        <Clock3 size={17}/> {shift ? 'Clock out' : 'Clock in'}
      </button>
      <span className="field-muted">{onBreak ? 'Break started ' + fieldTime(onBreak.start) : shift ? 'On duty since ' + fieldTime(shift.in) : 'Clock in to start a visit.'}</span>
    </div>}
    {!shift && <label className="field-check">
      <input type="checkbox" checked={recordRoute} onChange={event => setRecordRoute(event.target.checked)}/>
      Record my work route during this shift. GPS pauses during breaks and when this page is hidden.
    </label>}
    {shift && <div className="field-actions">
      <button className="btn secondary" type="button" disabled={busy} onClick={() => changeShift(onBreak ? 'break-end' : 'break-start')}>
        {onBreak ? 'End break' : 'Start break'}
      </button>
      <span className="field-muted" role="status">{gpsStatus}</span>
    </div>}
    <Metrics items={[[ 'Work time', formatDuration(summary.workMs) ], [ 'Break time', formatDuration(summary.breakMs) ], [ 'Recorded distance', formatDistance(summary) ]]}/>
    <p className="field-muted">Pilot demo · Records stay in this browser. Use test data.</p>
    {error && <p role="alert">{error}</p>}
    {isHome && <Metrics items={[[ 'Salons visited today', stats.stops ], [ 'Owner conversations', stats.conversations ], [ 'Demos booked', stats.demos ]]}/>}
    {isHome && <div className="field-actions">
      <button className="btn primary" onClick={() => navigate('My Visits')}><MapPin size={17}/> {activeVisit ? 'Resume active visit' : 'Log salon visit'}</button>
      <button className="btn secondary" onClick={() => navigate('Follow-ups')}><CalendarDays size={17}/> Follow-ups</button>
    </div>}
    {isHome && <section className="field-surface">
      <h2>Assigned salon stops</h2>
      {destinations.length > 0 && <div className="field-detail">
        <div><button type="button" className="btn secondary" aria-expanded={showStopsMap} onClick={() => setShowStopsMap(open => !open)}>
          <MapPin size={16}/> {showStopsMap ? 'Hide map' : 'Show stops on map'}
        </button></div>
        {showStopsMap && <>
          <FieldMap visits={destinationsWithPins} onSelect={setSelectedStop}/>
          <p className="field-muted">Pins use previous check-in locations. Directions are available for every assigned stop.</p>
          {mapStop && <a className="field-link" href={googleDirectionsUrl(mapStop)} target="_blank" rel="noreferrer">
            Directions to {mapStop.name}
          </a>}
        </>}
      </div>}
      {destinations.length ? <ul className="field-timeline">{destinations.map(salon =>
        <li className="field-stop field-destination" key={salon.id}>
          <div><strong>{salon.name}</strong><div className="field-muted">{[salon.area, salon.city].filter(Boolean).join(', ')}</div></div>
          <a className="field-link" href={googleDirectionsUrl(salon)} target="_blank" rel="noreferrer">Directions</a>
        </li>)}</ul> : <p className="field-muted">No assigned stops left for today.</p>}
    </section>}
    {isHome && due.length > 0 && <section className="field-surface">
      <h2>Due follow-ups</h2>
      <ul className="field-timeline">{due.map(([id, visit]) =>
        <li key={id}>{visit.name} · {visit.nextAction} · {visit.nextDate}</li>)}</ul>
    </section>}
    {!isHome && onBreak && <p className="field-muted">End your break to start a salon visit.</p>}
    {!isHome && shift && !onBreak && !activeVisit && <section className="field-surface">
      <h2>Check in at a salon</h2>
      <form className="form" onSubmit={startVisit}><fieldset disabled={busy}>
        <label>Salon<select required value={selectedSalon} onChange={event => setSelectedSalon(event.target.value)}>
          <option value="">Choose a salon</option>
          {assigned.map(salon => <option value={salon.id} key={salon.id}>{salon.name} · {salon.area || salon.city}</option>)}
          <option value="walk-in">Add a walk-in</option>
        </select></label>
        {selectedDestination && <a className="field-link" href={googleDirectionsUrl(selectedDestination)} target="_blank" rel="noreferrer">
          Get directions to {selectedDestination.name}
        </a>}
        {selectedSalon === 'walk-in' && <>
          <label>Salon name<input name="name" required maxLength={100}/></label>
          <div className="form-grid">
            <label>City<input name="city" required maxLength={60}/></label>
            <label>Neighbourhood<input name="area" maxLength={70}/></label>
          </div>
        </>}
        <div className="field-check"><input id="field-gps" name="withLocation" type="checkbox"/>
          <label htmlFor="field-gps">Capture my location for this check-in</label></div>
        <button className="btn primary" type="submit"><LocateFixed size={16}/> {busy ? 'Checking location…' : 'Start visit'}</button>
      </fieldset></form>
    </section>}
    {!isHome && activeVisit && <section className="field-surface">
      <h2>{activeVisit.name}</h2>
      <p className="field-muted">Started {fieldTime(activeVisit.start)} · {activeVisit.point
        ? 'Location recorded (±' + Math.round(activeVisit.point.accuracy) + ' m)' : 'No location recorded'}</p>
      <form className="form field-detail" onSubmit={finishVisit}>
        <label>Visit outcome<select required value={outcome} onChange={event => setOutcome(event.target.value)}>
          <option value="">Choose outcome</option>
          {visitOutcomes.map(value => <option key={value}>{value}</option>)}
        </select></label>
        {followupOutcomes.includes(outcome) && <div className="form-grid">
          <label>Next action<input name="nextAction" required maxLength={140}/></label>
          <label>Follow-up date<input name="nextDate" type="date" required min={today}/></label>
        </div>}
        <label>Visit note (optional)<input name="note" maxLength={300}/></label>
        <div className="field-check"><input id="field-profile" type="checkbox" checked={profileOpen} onChange={event => setProfileOpen(event.target.checked)}/>
          <label htmlFor="field-profile">{existingProfile === emptyProfile ? 'Profile this salon for ICP' : 'Update the saved salon profile'}</label></div>
        {profileOpen && <fieldset><legend>Salon profile</legend><div className="form-grid">
          <label>Chair count<input name="chairs" type="number" defaultValue={existingProfile.chairs} min="0" max="500" required/></label>
          <label>Google rating (0–5)<input name="rating" type="number" defaultValue={existingProfile.rating} min="0" max="5" step="0.1" required/></label>
          <label>Google review count<input name="reviews" type="number" defaultValue={existingProfile.reviews} min="0" required/></label>
          <label>Current software or system<input name="software" defaultValue={existingProfile.software} maxLength={100}/></label>
        </div></fieldset>}
        <div><button type="submit" className="btn primary">Save outcome</button></div>
      </form>
    </section>}
    {!isHome && <section className="field-surface">
      <h2>Today’s visits</h2>
      {visitsToday.length ? <ul className="field-timeline">{visitsToday.toReversed().map(visit =>
        <li key={visit.id} className="field-stop"><strong>{visit.name}</strong> {visit.outcome} · {fieldTime(visit.start)}</li>)}</ul>
        : <p className="field-muted">No completed visits today.</p>}
    </section>}
  </section>;
}

export function FieldAdmin({ field, people, salons, saveField, today, now, showMap, onOpen }) {
  const [date, setDate] = useState(today);
  const [selectedRep, setSelectedRep] = useState('');
  const [selectedVisit, setSelectedVisit] = useState('');
  const shifts = shiftsOnDate(field.shifts, date, now);
  const reps = [...new Set([...people.map(person => person.name), ...shifts.map(shift => shift.rep)])];
  const rep = reps.includes(selectedRep) ? selectedRep : reps[0];
  const visits = useMemo(() => field.visits.filter(visit =>
    visit.rep === rep && fieldDate(visit.start) === date,
  ).sort((a, b) => a.start.localeCompare(b.start)), [field.visits, date, rep]);
  const pinNumbers = new Map(visits.filter(visit => visit.point).map((visit, index) => [visit.id, index + 1]));
  const currentVisit = visits.find(visit => visit.id === selectedVisit);
  const summaries = new Map(reps.map(name => [name, shiftSummary(shifts.filter(shift => shift.rep === name), date, now)]));
  const day = summaries.get(rep);
  const mapPaths = useMemo(() => shiftSummary(
    field.shifts.filter(shift => shift.rep === rep), date, Date.now(),
  ).paths, [field.shifts, date, rep]);
  const onDuty = new Set(shifts.filter(shift => date === today && !shift.out && !activeBreak(shift)).map(shift => shift.rep)).size;
  const profiles = salons.filter(salon => field.profiles[salon.id]);
  const qualified = profiles.filter(salon => icpCategory(field.profiles[salon.id]) === 'Qualified ICP');
  const latestShiftByRep = new Map(shifts.map(shift => [shift.rep, shift]));
  return <section className="field-work" aria-label="Field operations">
    <div className="field-hero">
      <div><small>UNQUE FIELD SALES</small><h1>{showMap ? 'Field map' : 'Today’s active team'}</h1>
        <p>{showMap ? 'Check-ins and visit outcomes by associate.' : 'Attendance, salon coverage and leads ready to assign.'}</p></div>
      {!showMap && <button className="btn" onClick={onOpen}><MapPin size={17}/> Open field map</button>}
    </div>
    {showMap && <div className="field-filters"><label>Activity date
      <input type="date" value={date} max={today} onChange={event => {
        if (event.target.value) setDate(event.target.value);
        setSelectedVisit('');
      }}/></label></div>}
    <Metrics items={[[ 'On duty', onDuty ], [ 'Salons profiled', profiles.length ], [ 'Qualified ICP', qualified.length ]]}/>
    <p className="field-muted">Pilot demo · Shows entries recorded in this browser.</p>
    <div className={showMap ? 'field-layout' : ''}>
      <section className="field-surface"><h2>Associates</h2>
        <div className={showMap ? 'field-people' : 'field-team-grid'}>
        {reps.map(name => {
          const shift = latestShiftByRep.get(name);
          const summary = visitStats(field.visits.filter(visit => visit.rep === name && visit.end && fieldDate(visit.start) === date));
          const details = <><strong>{name}</strong>
            <small>{shift ? 'In ' + fieldTime(shift.in) + (shift.out ? ' · Out ' + fieldTime(shift.out) : activeBreak(shift) && date === today ? ' · On break' : date === today ? ' · On duty' : '') : 'No clock-in'}</small>
            <small>{summary.stops} salons visited · {summary.demos} demos booked</small>
            <small>{formatDistance(summaries.get(name))} recorded · {formatDuration(summaries.get(name).breakMs)} break</small></>;
          return showMap ? <button className="field-person" aria-pressed={rep === name} key={name} onClick={() => {
            setSelectedRep(name); setSelectedVisit('');
          }}>{details}</button> : <div className="field-person" key={name}>{details}</div>;
        })}
        </div>
      </section>
      {showMap && <section className="field-surface">
        <h2>{rep || 'Visit map'}</h2>
        <FieldMap visits={visits} paths={mapPaths} onSelect={setSelectedVisit}/>
        <p className="field-muted">The route shows recorded GPS segments. Numbered pins show salon check-ins.</p>
        {day && <div className="field-detail">
          <Metrics items={[[ 'Work time', formatDuration(day.workMs) ], [ 'Break time', formatDuration(day.breakMs) ], [ 'Recorded distance', formatDistance(day) ]]}/>
          {day.lastFix && <p className="field-muted">Last GPS fix {fieldTime(day.lastFix.at)} · ±{Math.round(day.lastFix.accuracy)} m</p>}
        </div>}
        <ul className="field-timeline">
          {[...visits.map(visit => ({ visit, at: visit.start })), ...(day?.timeline || [])]
            .sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).map(({ visit, label, at }) => visit ? <li key={visit.id}><button className="field-stop"
            aria-pressed={selectedVisit === visit.id} onClick={() => setSelectedVisit(visit.id)}>
            <strong>{pinNumbers.has(visit.id) ? pinNumbers.get(visit.id) + '. ' : ''}{visit.name}</strong> {fieldTime(visit.start)} · {visit.outcome || 'In progress'}
          </button></li> : <li className="field-stop" key={label + at}><strong>{label}</strong> {fieldTime(at)}</li>)}
        </ul>
        {currentVisit && <div className="field-detail">
          <strong>{currentVisit.name}</strong>
          <p>{currentVisit.area || currentVisit.city} · {currentVisit.outcome || 'In progress'}
            {currentVisit.end && ' · ' + formatDuration(Date.parse(currentVisit.end) - Date.parse(currentVisit.start)) + ' on site'}</p>
          {currentVisit.note && <p>{currentVisit.note}</p>}
          {currentVisit.nextDate && <p>{currentVisit.nextDate} · {currentVisit.nextAction}</p>}
          {currentVisit.point && <a className="field-link" target="_blank" rel="noreferrer" href={googleLocationUrl(currentVisit.point)}>
            <Navigation size={14}/> Open in Google Maps (±{Math.round(currentVisit.point.accuracy)} m)
          </a>}
        </div>}
      </section>}
    </div>
    {!showMap && <section className="field-surface">
      <h2>Lead assignment</h2>
      {qualified.length === 0 && <p className="field-muted">Qualified salons appear here after profiling.</p>}
      <ul className="field-timeline">
        {qualified.map(salon => <li key={salon.id} className="field-stop field-detail">
          <strong>{salon.name} · {salon.city}</strong>
          <span>{field.profiles[salon.id].chairs} chairs · {field.profiles[salon.id].rating} ★ · {field.profiles[salon.id].reviews} reviews</span>
          <label className="field-assignment">Assigned to<select className="full-select" value={salon.assigned || ''} onChange={event => {
            const assigned = event.target.value;
            saveField(previous => ({ ...previous, assignments: { ...previous.assignments, [salon.id]: assigned } }));
          }}>
            <option value="">Unassigned</option>
            {reps.map(name => <option key={name}>{name}</option>)}
          </select></label>
        </li>)}
      </ul>
    </section>}
  </section>;
}
