import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, Clock3, LocateFixed, MapPin, Navigation } from 'lucide-react';
import FieldMap from './FieldMap.jsx';
import { captureLocation, fieldDate, fieldTime, googleDirectionsUrl, googleLocationUrl, icpCategory, salonKey, visitOutcomes, visitStats } from './field-data.js';
import { activeBreak, formatDistance, formatDuration, shiftAction, shiftsOnDate, shiftSummary } from './shift-route.js';
import { deleteVisitPhoto, readVisitPhoto, saveVisitPhoto } from './visit-photo.js';
import './field.css';

const followupOutcomes = ['Decision-maker unavailable', 'Spoke to decision-maker', 'Demo booked', 'Needs time', 'Too busy to approach'];
const visitStages = {
  travelling: 'Travelling to salon',
  'pre-planning': 'Pre-planning outside',
  entering: 'About to enter',
};
const emptyProfile = { chairs: '', rating: '', reviews: '', software: '' };

function Metrics({ items }) {
  return <div className="field-metrics">
    {items.map(([label, value]) => <div key={label}><span>{label}</span><strong>{value}</strong></div>)}
  </div>;
}

function VisitProof({ id }) {
  const [src, setSrc] = useState(null);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    let active = true;
    let url;
    readVisitPhoto(id).then(blob => {
      if (!active) return;
      if (!blob) setUnavailable(true);
      else {
        url = URL.createObjectURL(blob);
        setSrc(url);
      }
    }).catch(() => { if (active) setUnavailable(true); });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id]);
  if (unavailable) return <p className="field-muted">Photo proof is unavailable in this browser.</p>;
  return src ? <img className="field-proof" src={src} alt="Photo attached to the salon visit"/>
    : <p className="field-muted">Loading photo…</p>;
}

export function SalesField({ rep, today, now, field, salons, saveField, navigate, gpsStatus, isHome }) {
  const [shiftConfirmation, setShiftConfirmation] = useState(null);
  const shiftDialog = useRef(null);
  const [selectedSalon, setSelectedSalon] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [outcome, setOutcome] = useState('');
  const [profileOpen, setProfileOpen] = useState(false);
  const [recordRoute, setRecordRoute] = useState(false);
  const [showCheckIn, setShowCheckIn] = useState(false);
  const [endRequestedAt, setEndRequestedAt] = useState('');
  const [historyDate, setHistoryDate] = useState('');
  const [selectedPin, setSelectedPin] = useState('');
  const checkInHeading = useRef(null);
  const wrapUpHeading = useRef(null);
  const visitAction = useRef(null);
  const returnToMap = useRef(false);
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
  const viewDate = historyDate || today;
  const daily = historyDate ? shiftSummary(repShifts, viewDate, now) : summary;
  const mapPaths = useMemo(() => shiftSummary(
    field.shifts.filter(entry => entry.rep === rep), viewDate, Date.now(),
  ).paths, [field.shifts, rep, viewDate]);
  const mapVisits = useMemo(() => field.visits.filter(visit =>
    visit.rep === rep && fieldDate(visit.start) === viewDate,
  ).sort((a, b) => a.start.localeCompare(b.start)), [field.visits, rep, viewDate]);
  const mapPins = useMemo(() => {
    if (historyDate) return mapVisits;
    const visited = new Set(mapVisits.map(visit => visit.salonId));
    const pending = salons.filter(salon => salon.assigned === rep && !visited.has(String(salon.id)))
      .flatMap(salon => {
        const checkIn = field.visits.findLast(visit => visit.salonId === String(salon.id) && visit.point);
        return checkIn ? [{ id: 'stop-' + salon.id, name: salon.name, point: checkIn.point, planned: true }] : [];
      });
    return [...mapVisits, ...pending];
  }, [historyDate, mapVisits, salons, field.visits, rep]);
  const mapStop = assigned.find(salon => 'stop-' + salon.id === selectedPin);
  const mapVisit = mapVisits.find(visit => visit.id === selectedPin);
  const previousVisits = activeVisit ? field.visits.filter(visit =>
    visit.salonId === activeVisit.salonId && visit.id !== activeVisit.id && visit.end,
  ).sort((a, b) => b.end.localeCompare(a.end)) : [];
  const due = Object.entries(field.followups).filter(([id, visit]) =>
    assigned.some(salon => String(salon.id) === id) && visit.nextDate <= today,
  );
  useEffect(() => {
    if (showCheckIn && !onBreak) checkInHeading.current?.focus();
    if (endRequestedAt) wrapUpHeading.current?.focus();
  }, [showCheckIn, onBreak, endRequestedAt]);
  useEffect(() => {
    if (busy || !returnToMap.current) return;
    returnToMap.current = false;
    visitAction.current?.focus();
  }, [busy]);

  function changeShift(action) {
    setError('');
    if (activeVisit) {
      setError('Finish the active visit before changing your shift status.');
      return;
    }
    const now = new Date().toISOString();
    return saveField(previous => shiftAction(previous, rep, action, now));
  }
  useEffect(() => {
    if (shiftConfirmation && !shiftDialog.current.open) shiftDialog.current.showModal();
  }, [shiftConfirmation]);

  function toggleShift() {
    if (activeVisit) return changeShift('out');
    setError('');
    setShiftConfirmation({ action: shift ? 'out' : 'in', shiftId: shift?.id });
  }
  function confirmShift() {
    const request = shiftConfirmation;
    if (!request) return;
    shiftDialog.current.close();
    setShiftConfirmation(null);
    if (request.shiftId !== shift?.id) {
      setError('Your shift status changed. Please try again.');
      return;
    }
    if (request.action === 'out') {
      if (changeShift('out') && !isHome) {
        setShowCheckIn(false);
        setHistoryDate(today);
      }
    } else if (changeShift(recordRoute ? 'in-with-gps' : 'in')) {
      setHistoryDate('');
      if (isHome) navigate('My Visits');
    }
  }
  function openCheckIn(salon) {
    setError('');
    setSelectedSalon(salon ? String(salon.id) : '');
    setShowCheckIn(true);
  }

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
            city: current.city, area: current.area, start, point, stage: 'travelling', travelStart: start,
          }],
        };
      });
      if (recorded) {
        setSelectedSalon('');
        setOutcome('');
        setProfileOpen(false);
        setShowCheckIn(false);
        returnToMap.current = true;
      }
    } catch {
      setError('Location capture failed. Try again or turn off location capture.');
    } finally {
      setBusy(false);
    }
  }

  function updateActiveVisit(changes) {
    if (!activeVisit || busy) return;
    saveField(previous => ({
      ...previous,
      visits: previous.visits.map(visit => visit.id === activeVisit.id && !visit.end ? { ...visit, ...changes } : visit),
    }));
  }

  async function finishVisit(event) {
    event.preventDefault();
    if (busy || !activeVisit || !endRequestedAt || !visitOutcomes.includes(outcome)) return;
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
    const file = data.get('proof');
    const photoId = file?.size ? crypto.randomUUID() : '';
    const result = {
      ...activeVisit, end: endRequestedAt, outcome, photoId,
      contact: String(data.get('contact') || '').trim(),
      contactRole: String(data.get('contactRole') || ''),
      decisionMaker: String(data.get('decisionMaker') || ''),
      leadTemperature: String(data.get('leadTemperature') || ''),
      nextPurpose: String(data.get('nextPurpose') || ''),
      note: String(data.get('note') || '').trim(), nextDate, nextAction,
    };
    setBusy(true);
    try {
      if (photoId) await saveVisitPhoto(photoId, file);
      const saved = saveField(previous => {
        if (!previous.visits.some(visit => visit.id === activeVisit.id && !visit.end)) return previous;
        return {
          ...previous,
          visits: previous.visits.map(visit => visit.id === result.id ? result : visit),
          profiles: profile ? { ...previous.profiles, [result.salonId]: profile } : previous.profiles,
          followups: nextDate ? { ...previous.followups, [result.salonId]: result } : previous.followups,
        };
      });
      if (!saved) {
        if (photoId) await deleteVisitPhoto(photoId).catch(() => {});
        return;
      }
      setError('');
      setOutcome('');
      setProfileOpen(false);
      setEndRequestedAt('');
      setSelectedPin(result.id);
      returnToMap.current = true;
    } catch (error) {
      setError(error.message || 'The visit could not be saved. Try again.');
    } finally {
      setBusy(false);
    }
  }

  const existingProfile = field.profiles[activeVisit?.salonId] || emptyProfile;
  const visitSalon = salons.find(salon => String(salon.id) === activeVisit?.salonId);
  const previousContact = field.visits.findLast(visit => visit.salonId === activeVisit?.salonId && visit.contact)?.contact;
  return <section className="field-work" aria-label="Your field work">
    <dialog ref={shiftDialog} aria-labelledby="shift-confirm-title" aria-describedby="shift-confirm-description"
      onClose={() => setShiftConfirmation(null)}
      style={{ border: '1px solid #dce9e4', borderRadius: 12, padding: 24, width: 'min(440px, calc(100vw - 32px))', maxHeight: '90vh', overflowY: 'auto', color: '#143c36' }}>
      {shiftConfirmation && <div style={{ display: 'grid', gap: 18 }}>
        <Clock3 size={24} aria-hidden="true"/>
        <h2 id="shift-confirm-title">{shiftConfirmation.action === 'in' ? 'Start your field day?' : 'Finish your field day?'}</h2>
        <p id="shift-confirm-description">{shiftConfirmation.action === 'in'
          ? 'Your attendance starts only after you confirm clock in.'
          : 'Confirm clock out to finish your shift and save it to Track History.'}</p>
        {shiftConfirmation.action === 'out' ? <>
          <Metrics items={[[ 'Distance', formatDistance(summary) ], [ 'Work time', formatDuration(summary.workMs) ], [ 'Break time', formatDuration(summary.breakMs) ]]}/>
          <p className="field-muted">Location tracking will stop. Any ongoing break will end.</p>
        </> : <label className="field-check">
          <input type="checkbox" checked={recordRoute} onChange={event => setRecordRoute(event.target.checked)}/>
          Record my work route. GPS pauses during breaks and when this page is hidden.
        </label>}
        <div className="field-actions">
          <button autoFocus className="btn secondary" type="button" onClick={() => shiftDialog.current.close()}>
            {shiftConfirmation.action === 'in' ? 'Cancel' : 'Keep working'}
          </button>
          <button className="btn primary" type="button" onClick={confirmShift}>
            {shiftConfirmation.action === 'in' ? 'Confirm clock in' : 'Confirm clock out'}
          </button>
        </div>
      </div>}
    </dialog>
    {isHome && <div className="field-hero">
      <div><small>UNQUE FIELD SALES</small><h1>{onBreak ? 'On break' : shift ? 'On duty' : lastShift ? 'Clocked out' : 'Ready to start?'}</h1>
        <p>{rep} · {shift ? 'In at ' + fieldTime(shift.in) : lastShift ? 'Out at ' + fieldTime(lastShift.out) : 'Clock in to log your first visit.'}</p></div>
      <button className="btn" type="button" onClick={toggleShift} disabled={busy}>
        <Clock3 size={17}/> {shift ? 'Clock out' : 'Clock in'}
      </button>
    </div>}
    {!isHome && <section className="field-console" aria-label="Map and shift controls">
      <header className="field-console-header">
        <div><small>UNQUE FIELD SALES</small><h1>{historyDate ? 'Track history' : 'Field map'}</h1></div>
        <button className="btn secondary" type="button" onClick={() => {
          setHistoryDate(historyDate ? '' : today);
          setSelectedPin('');
        }} disabled={busy || Boolean(endRequestedAt) || showCheckIn}>
          <CalendarDays size={17}/> {historyDate ? 'Back to field map' : 'Track history'}
        </button>
      </header>
      {historyDate && <label className="field-history-date">Activity date
        <input type="date" value={historyDate} max={today} onChange={event => {
          if (event.target.value) setHistoryDate(event.target.value);
          setSelectedPin('');
        }}/>
      </label>}
      <FieldMap visits={mapPins} paths={mapPaths} onSelect={setSelectedPin}/>
      <div className="field-console-controls">
        <Metrics items={[[ 'Recorded distance', formatDistance(daily) ], [ 'Work time', formatDuration(daily.workMs) ], [ 'Break time', formatDuration(daily.breakMs) ]]}/>
        {!historyDate && <>
          <div className="field-console-status">
            <strong>{activeVisit ? 'At ' + activeVisit.name : onBreak ? 'On break' : shift ? 'On duty' : 'Clocked out'}</strong>
            {shift && <p className="field-muted" role="status">{gpsStatus}</p>}
          </div>
          {mapStop && <p className="field-muted">{mapStop.name} · <a className="field-link" href={googleDirectionsUrl(mapStop)} target="_blank" rel="noreferrer">Directions</a></p>}
          <div className="field-actions">
            {activeVisit ? <button ref={visitAction} className="btn primary" type="button" disabled={busy || Boolean(endRequestedAt)} onClick={() => {
              setError('');
              setEndRequestedAt(new Date().toISOString());
            }}>End visit</button>
              : shift && !onBreak && <button ref={visitAction} className="btn primary" type="button" disabled={busy || showCheckIn} onClick={() => openCheckIn(mapStop)}>
                <LocateFixed size={16}/> Mark visit
              </button>}
            {shift && !activeVisit && <button className="btn secondary" type="button" disabled={busy}
              onClick={() => changeShift(onBreak ? 'break-end' : 'break-start')}>{onBreak ? 'End break' : 'Start break'}</button>}
            <button className="btn secondary" type="button" onClick={toggleShift} disabled={busy}>
              <Clock3 size={16}/> {shift ? 'Clock out' : 'Clock in'}
            </button>
          </div>
          {shift && !onBreak && <p className="field-muted">Numbered pins are recorded visits. Green pins marked + are assigned stops with a prior check-in.</p>}
        </>}
      </div>
    </section>}
    {!historyDate && !shift && <label className="field-check">
      <input type="checkbox" checked={recordRoute} onChange={event => setRecordRoute(event.target.checked)}/>
      Record my work route during this shift. GPS pauses during breaks and when this page is hidden.
    </label>}
    {isHome && shift && <div className="field-actions">
      <button className="btn secondary" type="button" disabled={busy} onClick={() => changeShift(onBreak ? 'break-end' : 'break-start')}>
        {onBreak ? 'End break' : 'Start break'}
      </button>
      <span className="field-muted" role="status">{gpsStatus}</span>
    </div>}
    {isHome && <Metrics items={[[ 'Work time', formatDuration(summary.workMs) ], [ 'Break time', formatDuration(summary.breakMs) ], [ 'Recorded distance', formatDistance(summary) ]]}/>}
    <p className="field-muted">Pilot demo · Records stay in this browser. Use test data.</p>
    {error && !endRequestedAt && !showCheckIn && <p role="alert">{error}</p>}
    {isHome && <Metrics items={[[ 'Salons visited today', stats.stops ], [ 'Owner conversations', stats.conversations ], [ 'Demos booked', stats.demos ]]}/>}
    {isHome && <div className="field-actions">
      <button className="btn primary" onClick={() => navigate('My Visits')}><MapPin size={17}/> Open field map</button>
      <button className="btn secondary" onClick={() => navigate('Follow-ups')}><CalendarDays size={17}/> Follow-ups</button>
    </div>}
    {!historyDate && !showCheckIn && !activeVisit && <section className="field-surface">
      <h2>Assigned salon stops</h2>
      {destinations.length ? <ul className="field-timeline">{destinations.map(salon =>
        <li className="field-stop field-destination" key={salon.id}>
          <div><strong>{salon.name}</strong><div className="field-muted">{[salon.area, salon.city].filter(Boolean).join(', ')}</div></div>
          <div className="field-actions"><a className="field-link" href={googleDirectionsUrl(salon)} target="_blank" rel="noreferrer">Directions</a>
            {!isHome && shift && !onBreak && <button className="btn secondary" type="button" onClick={() => openCheckIn(salon)}>Mark visit</button>}</div>
        </li>)}</ul> : <p className="field-muted">No assigned stops left for today.</p>}
    </section>}
    {isHome && due.length > 0 && <section className="field-surface">
      <h2>Due follow-ups</h2>
      <ul className="field-timeline">{due.map(([id, visit]) =>
        <li key={id}>{visit.name} · {visit.nextAction} · {visit.nextDate}</li>)}</ul>
    </section>}
    {!isHome && !historyDate && onBreak && <p className="field-muted">End your break to start a salon visit.</p>}
    {!isHome && !historyDate && showCheckIn && shift && !onBreak && !activeVisit && <section className="field-surface">
      <h2 tabIndex={-1} ref={checkInHeading}>Check in at a salon</h2>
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
        <div className="field-check"><input id="field-gps" name="withLocation" type="checkbox" defaultChecked={Boolean(shift.gps)}/>
          <label htmlFor="field-gps">Capture my location for this check-in</label></div>
        {error && <p role="alert">{error}</p>}
        <div className="field-actions">
          <button className="btn primary" type="submit"><LocateFixed size={16}/> {busy ? 'Checking location…' : 'Start visit'}</button>
          <button className="btn secondary" type="button" onClick={() => setShowCheckIn(false)}>Cancel</button>
        </div>
      </fieldset></form>
    </section>}
    {!isHome && !historyDate && activeVisit && <section className="field-surface">
      <h2 tabIndex={-1} ref={wrapUpHeading}>{endRequestedAt ? 'Visit wrap-up' : activeVisit.name}</h2>
      {endRequestedAt && <strong>{activeVisit.name}</strong>}
      <p className="field-muted">{visitStages[activeVisit.stage] || 'Visit in progress'} · Started {fieldTime(activeVisit.start)} · {activeVisit.point
        ? 'Location recorded (±' + Math.round(activeVisit.point.accuracy) + ' m)' : 'No location recorded'}</p>
      {!endRequestedAt && previousVisits.length > 0 && <div className="field-history-card">
        <strong>Previous salon history</strong>
        <p>{previousVisits[0].outcome || 'Visit completed'} · {fieldDate(previousVisits[0].end)}{previousVisits[0].nextAction ? ' · ' + previousVisits[0].nextAction : ''}</p>
      </div>}
      {!endRequestedAt && activeVisit.stage === 'travelling' && <div className="field-detail">
        <p>Start pre-planning only after you have parked safely near the salon.</p>
        <button className="btn primary" type="button" onClick={() => updateActiveVisit({ stage: 'pre-planning', arrivedAt: new Date().toISOString() })}>Arrived · begin pre-planning</button>
      </div>}
      {!endRequestedAt && activeVisit.stage === 'pre-planning' && <form className="form field-detail" onSubmit={event => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        updateActiveVisit({
          prePlanning: {
            rating: String(data.get('rating') || ''), reviews: String(data.get('reviews') || ''),
            rush: String(data.get('rush') || ''), observation: String(data.get('observation') || '').trim(),
          },
        });
      }}><fieldset disabled={busy}>
        <strong>Outside the salon</strong>
        <p className="field-muted">All observations are optional. Record only what you can see safely before entering.</p>
        <div className="form-grid">
          <label>Google rating<input name="rating" type="number" min="0" max="5" step="0.1" defaultValue={activeVisit.prePlanning?.rating || ''}/></label>
          <label>Google review count<input name="reviews" type="number" min="0" defaultValue={activeVisit.prePlanning?.reviews || ''}/></label>
          <label>Salon rush<select name="rush" defaultValue={activeVisit.prePlanning?.rush || ''}><option value="">Not observed</option><option>Quiet</option><option>Moderate</option><option>Very busy</option></select></label>
        </div>
        <label>Initial observation<input name="observation" maxLength={240} defaultValue={activeVisit.prePlanning?.observation || ''} placeholder="Size, signage, services, or anything useful"/></label>
        <div className="field-actions"><button className="btn secondary" type="submit">Save pre-planning</button><button className="btn primary" type="button" onClick={() => updateActiveVisit({ stage: 'entering', enteredAt: new Date().toISOString() })}>About to get in</button><button className="btn secondary" type="button" onClick={() => setEndRequestedAt(new Date().toISOString())}>Cannot approach</button></div>
      </fieldset></form>}
      {!endRequestedAt && activeVisit.stage === 'entering' && <div className="field-detail">
        <p>Capture detailed salon qualification in the existing form while you speak to the salon. Finish the visit after you step outside.</p>
        <button className="btn primary" type="button" onClick={() => setEndRequestedAt(new Date().toISOString())}>Step out and wrap up</button>
      </div>}
      {endRequestedAt && <form className="form field-detail" onSubmit={finishVisit}><fieldset disabled={busy}>
        <label>Contact name (optional)<input name="contact" defaultValue={previousContact || visitSalon?.owner || ''} maxLength={100}/></label>
        <div className="form-grid">
          <label>Contact role<select name="contactRole" defaultValue={activeVisit.contactRole || ''}><option value="">Unknown</option><option>Receptionist</option><option>Manager</option><option>Owner</option><option>Stylist</option><option>Other</option></select></label>
          <label>Decision-maker status<select name="decisionMaker" defaultValue={activeVisit.decisionMaker || ''}><option value="">Not known</option><option>Present and attentive</option><option>Present but busy</option><option>Not present</option><option>Called away</option></select></label>
        </div>
        <label>Visit outcome<select required value={outcome} onChange={event => setOutcome(event.target.value)}>
          <option value="">Choose outcome</option>
          {visitOutcomes.map(value => <option key={value}>{value}</option>)}
        </select></label>
        {followupOutcomes.includes(outcome) && <div className="form-grid">
          <label>Next action<input name="nextAction" required maxLength={140}/></label>
          <label>Follow-up date<input name="nextDate" type="date" required min={today}/></label>
          <label>Purpose of next contact<select name="nextPurpose" required defaultValue=""><option value="" disabled>Choose purpose</option><option>Decision-maker discussion</option><option>Demo</option><option>Trial</option><option>Training</option><option>Payment follow-up</option><option>Revisit</option><option>Call follow-up</option></select></label>
        </div>}
        <label>Lead temperature<select name="leadTemperature" defaultValue={activeVisit.leadTemperature || ''}><option value="">Not rated</option><option>Hot</option><option>Warm</option><option>Cold</option></select></label>
        <label>Visit note (optional)<input name="note" maxLength={300}/></label>
        <label>Photo proof (optional)<input name="proof" type="file" accept="image/jpeg,image/png,image/webp"/></label>
        <small className="field-muted">One JPEG, PNG or WebP up to 12 MB. Use a sample image.</small>
        <div className="field-check"><input id="field-profile" type="checkbox" checked={profileOpen} onChange={event => setProfileOpen(event.target.checked)}/>
          <label htmlFor="field-profile">{existingProfile === emptyProfile ? 'Profile this salon for ICP' : 'Update the saved salon profile'}</label></div>
        {profileOpen && <fieldset><legend>Salon profile</legend><div className="form-grid">
          <label>Chair count<input name="chairs" type="number" defaultValue={existingProfile.chairs} min="0" max="500" required/></label>
          <label>Google rating (0–5)<input name="rating" type="number" defaultValue={existingProfile.rating} min="0" max="5" step="0.1" required/></label>
          <label>Google review count<input name="reviews" type="number" defaultValue={existingProfile.reviews} min="0" required/></label>
          <label>Current software or system<input name="software" defaultValue={existingProfile.software} maxLength={100}/></label>
        </div></fieldset>}
        {error && <p role="alert">{error}</p>}
        <div className="field-actions">
          <button type="submit" className="btn primary">{busy ? 'Saving…' : 'Save visit'}</button>
          <button type="button" className="btn secondary" onClick={() => {
            setEndRequestedAt(''); setError('');
          }}>Keep visit open</button>
        </div>
      </fieldset></form>}
    </section>}
    {!isHome && <section className="field-surface">
      <h2>Day timeline</h2>
      <DayTimeline visits={mapVisits} day={daily} selected={selectedPin} onSelect={setSelectedPin}/>
      {mapVisit && <VisitDetails visit={mapVisit}/>}
    </section>}
  </section>;
}

function DayTimeline({ visits, day, selected, onSelect }) {
  const numbers = new Map(visits.filter(visit => visit.point).map((visit, index) => [visit.id, index + 1]));
  const items = [...visits.map(visit => ({ visit, at: visit.start })), ...(day?.timeline || [])]
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  if (!items.length) return <p className="field-muted">No activity recorded on this date.</p>;
  return <ul className="field-timeline">{items.map(({ visit, label, at }) => visit
    ? <li key={visit.id}><button type="button" className="field-stop" aria-pressed={selected === visit.id} onClick={() => onSelect(visit.id)}>
      <strong>{numbers.has(visit.id) ? numbers.get(visit.id) + '. ' : ''}{visit.name}</strong> {fieldTime(at)} · {visit.outcome || 'In progress'}
    </button></li>
    : <li className="field-stop" key={label + at}><strong>{label}</strong> {fieldTime(at)}</li>)}</ul>;
}

function VisitDetails({ visit }) {
  return <div className="field-detail">
    <strong>{visit.name}</strong>
    <p>{visit.area || visit.city} · {visit.outcome || 'In progress'}
      {visit.end && ' · ' + formatDuration(Date.parse(visit.end) - Date.parse(visit.start)) + ' on site'}</p>
    {visit.stage && !visit.end && <p>Stage · {visitStages[visit.stage] || visit.stage}</p>}
    {visit.prePlanning && <p>Pre-planning · {[
      visit.prePlanning.rating && visit.prePlanning.rating + ' ★',
      visit.prePlanning.reviews && visit.prePlanning.reviews + ' reviews',
      visit.prePlanning.rush,
    ].filter(Boolean).join(' · ') || 'No observations recorded'}{visit.prePlanning.observation ? ' · ' + visit.prePlanning.observation : ''}</p>}
    {visit.contact && <p>Contact · {visit.contact}</p>}
    {visit.contactRole && <p>Role · {visit.contactRole}</p>}
    {visit.decisionMaker && <p>Decision-maker · {visit.decisionMaker}</p>}
    {visit.leadTemperature && <p>Lead temperature · {visit.leadTemperature}</p>}
    {visit.note && <p>{visit.note}</p>}
    {visit.nextDate && <p>{visit.nextDate} · {visit.nextPurpose ? visit.nextPurpose + ' · ' : ''}{visit.nextAction}</p>}
    {visit.photoId && <VisitProof key={visit.photoId} id={visit.photoId}/>}
    {visit.point && <a className="field-link" target="_blank" rel="noreferrer" href={googleLocationUrl(visit.point)}>
      <Navigation size={14}/> Open in Google Maps (±{Math.round(visit.point.accuracy)} m)
    </a>}
  </div>;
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
        <DayTimeline visits={visits} day={day} selected={selectedVisit} onSelect={setSelectedVisit}/>
        {currentVisit && <VisitDetails visit={currentVisit}/>}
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
