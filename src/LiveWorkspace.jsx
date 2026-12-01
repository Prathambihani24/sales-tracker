import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createApi } from './live-api.js';
import './live.css';
import CampaignWorkspace from './CampaignWorkspace.jsx';

const outcomes = ['Salon closed', 'Too busy to approach', 'Decision-maker unavailable', 'Spoke to decision-maker', 'Demo booked', 'Needs time', 'Not interested'];
const purposes = ['Decision-maker discussion', 'Demo', 'Trial', 'Training', 'Payment follow-up', 'Revisit', 'Call follow-up'];
const roles = ['Unknown', 'Receptionist', 'Manager', 'Owner', 'Stylist', 'Other'];
const decisionStates = ['Not known', 'Present and attentive', 'Present but busy', 'Not present', 'Called away'];
const when = value => value ? new Date(value).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : 'Not recorded';
const formData = form => Object.fromEntries(new FormData(form));
function Select({ name, label, options, required = false, value, onChange }) {
  return <label>{label}<select name={name} required={required} value={value} onChange={onChange}>{options.map(x => <option key={x} value={x}>{x || 'Choose'}</option>)}</select></label>;
}

export default function LiveWorkspace() {
  const [config, setConfig] = useState(null), [user, setUser] = useState(null), [data, setData] = useState(null);
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [selected, setSelected] = useState(null), [history, setHistory] = useState(null);
  const [outcome, setOutcome] = useState(''), [confirm, setConfirm] = useState(null);
  const [view, setView] = useState('overview');
  const googleButton = useRef(null), clockDialog = useRef(null);
  useEffect(() => { if (confirm && clockDialog.current && !clockDialog.current.open) clockDialog.current.showModal(); }, [confirm]);
  const api = useMemo(() => createApi({ onExpired: () => { setUser(null); setData(null); setSelected(null); setHistory(null); } }), []);
  const admin = user?.role === 'admin';
  async function refresh(currentUser = user) {
    const [salons, visits, followups, mine, team, company] = await Promise.all([
      api.request('/salons'), api.request('/visits'), api.request('/follow-ups'), api.request('/dashboard/me'),
      currentUser.role === 'admin' ? api.request('/team') : [], currentUser.role === 'admin' ? api.request('/dashboard/company') : null,
    ]);
    setData({ salons, visits, followups, mine, team, company });
  }
  async function run(action) {
    if (busy) return;
    setBusy(true); setError('');
    try { await action(); } catch (e) { setError(e.message || 'Connection failed. Your work has not been confirmed saved.'); }
    finally { setBusy(false); }
  }
  async function mutate(path, method = 'POST', body = {}) { await api.request(path, method, body); await refresh(); }
  useEffect(() => { api.request('/config').then(setConfig).catch(e => setError(e.message)); }, [api]);
  useEffect(() => {
    if (!config?.ready || user) return;
    let alive = true;
    function render() {
      if (!alive || !window.google?.accounts?.id || !googleButton.current) return;
      window.google.accounts.id.initialize({ client_id: config.googleClientId, callback: ({ credential }) => run(async () => {
        const result = await api.request('/auth/google', 'POST', { credential });
        api.setToken(result.token); setUser(result.user); await refresh(result.user);
      }) });
      window.google.accounts.id.renderButton(googleButton.current, { type: 'standard', theme: 'outline', size: 'large' });
    }
    let script = document.getElementById('unque-google-auth');
    if (!script) { script = document.createElement('script'); script.id = 'unque-google-auth'; script.src = 'https://accounts.google.com/gsi/client'; script.async = true; document.head.appendChild(script); }
    const failed = () => { if (alive) setError('Google sign-in could not load. Check your connection and reload.'); };
    script.addEventListener('load', render); script.addEventListener('error', failed); render();
    return () => { alive = false; script.removeEventListener('load', render); script.removeEventListener('error', failed); };
  }, [config, user]);
  function signout() { api.setToken(''); window.google?.accounts?.id.disableAutoSelect(); setUser(null); setData(null); setSelected(null); setHistory(null); }
  const shift = data?.mine.activeShift, visit = data?.mine.activeVisit;
  const salonName = id => data?.salons.find(s => s._id === id)?.name || 'Salon';
  async function openSalon(salon) { setSelected(salon); setHistory(null); setHistory(await api.request('/salons/' + salon._id)); }
  const needNext = ['Too busy to approach', 'Decision-maker unavailable', 'Spoke to decision-maker', 'Demo booked', 'Needs time'].includes(outcome);
  return <main className="live-shell">
    <header><div><span className="live-brand">UNQUE</span><h1>Sales workspace</h1><p>Company records and field activity</p></div><nav><a href="/demo">Open demo</a>{user && <button onClick={signout}>Sign out</button>}</nav></header>
    {error && <p className="live-error" role="alert">{error}</p>}
    {!user ? <section><h2>Sign in with your UnQue account</h2>
      {!config && !error && <p>Checking workspace configuration…</p>}
      {config && !config.ready && <><p>Company workspace setup is incomplete. Ask the administrator to configure these settings:</p><ul>{config.missing.map(x => <li key={x}>{x}</li>)}</ul><p>Demo login does not provide access to company records.</p></>}
      {config?.ready && <><div ref={googleButton}/><p>Only enabled @unque.me Workspace accounts can sign in.</p></>}
    </section> : <>
      <p>Signed in as {user.name || user.email} · {admin ? 'Administrator' : 'Sales associate'} <button disabled={busy} onClick={() => run(() => refresh())}>Refresh field data</button></p>
      <nav className="crm-nav" aria-label="Sales tracker">{[['overview','Dashboard'],['leads',admin?'Leads':'My leads'],...(admin?[['campaigns','Campaigns / Meta']]:[]),['demos','Upcoming demos'],['followups','Follow-ups'],['field','Field operations']].map(([id,label])=><button key={id} aria-pressed={view===id} onClick={()=>setView(id)}>{label}</button>)}</nav>
      {!data ? <section><p>Loading company records…</p><button disabled={busy} onClick={() => run(() => refresh())}>Retry</button></section> : <fieldset disabled={busy} className="live-content"><legend className="live-sr">Sales workspace controls</legend>
      <CampaignWorkspace key={user.id} api={api} user={user} data={data} view={view} setView={setView} refreshField={refresh} onOffline={salon=>{setView('field');run(()=>openSalon(salon));}}/>
      <div hidden={view!=='field' && view!=='followups'}>
      <div hidden={view!=='field'}>
      <section><h2>{admin ? 'Company overview' : 'My overview'}</h2><div className="live-metrics">
        {Object.entries(admin ? { Salons: data.company.salons, 'Qualified ICP': data.company.icp.qualified, 'Needs profiling': data.company.icp.needsProfiling, 'On duty': data.company.onDuty, 'Completed visits': data.company.completedVisits } : { 'Assigned salons': data.mine.assignedSalons, 'Completed visits': data.mine.completedVisits, 'Pending follow-ups': data.mine.pendingFollowups, Overdue: data.mine.overdueFollowups }).map(([k,v]) => <div key={k}><span>{k}</span><strong>{v}</strong></div>)}
      </div></section>
      <section><h2>My field day</h2><p>{shift ? `Clocked in ${when(shift.start)} · ${shift.mode === 'break' ? 'On break' : 'Working'}` : 'Not clocked in'}</p>
        {!shift ? <button onClick={() => setConfirm('start')}>Clock in</button> : <><button disabled={!!visit} onClick={() => run(() => mutate(`/attendance/${shift._id}/${shift.mode === 'break' ? 'resume' : 'break'}`))}>{shift.mode === 'break' ? 'Resume work' : 'Start break'}</button><button disabled={!!visit} onClick={() => setConfirm('end')}>Clock out</button></>}
        {confirm && <dialog ref={clockDialog} onCancel={() => setConfirm(null)} aria-labelledby="clock-confirm"><h3 id="clock-confirm">{confirm === 'start' ? 'Start your field day?' : 'Finish your field day?'}</h3><p>{confirm === 'start' ? 'Your clock-in time will be recorded.' : 'Your clock-out time will be recorded.'}</p><button onClick={() => setConfirm(null)}>Cancel</button><button onClick={() => run(async () => { await mutate(confirm === 'start' ? '/attendance/start' : `/attendance/${shift._id}/end`); setConfirm(null); })}>Confirm clock {confirm === 'start' ? 'in' : 'out'}</button></dialog>}
        {!visit && shift?.mode === 'working' && <form onSubmit={e => { e.preventDefault(); const x=formData(e.currentTarget); run(() => mutate('/visits/start','POST',x)); }}><label>Assigned salon<select required name="salonId"><option value="">Choose a salon</option>{data.salons.map(s => <option key={s._id} value={s._id}>{s.name} · {s.area}</option>)}</select></label><button>Start travelling</button></form>}
        {visit && <><h3>{salonName(visit.salonId)}</h3><p>Current stage: {visit.stage} · Started {when(visit.start)}</p>
          {visit.stage === 'travelling' && <button onClick={() => run(() => mutate(`/visits/${visit._id}/stage`,'PATCH',{stage:'pre-planning'}))}>Arrived and parked</button>}
          {visit.stage === 'pre-planning' && <form onSubmit={e => { e.preventDefault(); const x=formData(e.currentTarget); const body={stage:'entering',observation:x.observation}; if(x.rating)body.rating=Number(x.rating); if(x.reviews)body.reviews=Number(x.reviews); run(() => mutate(`/visits/${visit._id}/stage`,'PATCH',body)); }}><p>Record optional observations while parked safely.</p><label>Google rating<input name="rating" type="number" min="0" max="5" step="0.1"/></label><label>Google review count<input name="reviews" type="number" min="0"/></label><label>Initial observation<textarea name="observation" maxLength="4000"/></label><button>About to get in</button></form>}
          <details><summary>Finish visit or record unsuccessful attempt</summary><form onSubmit={e => { e.preventDefault(); const x=formData(e.currentTarget); if(x.dueAt)x.dueAt=new Date(x.dueAt).toISOString(); else delete x.dueAt; if(!x.nextAction)delete x.nextAction; if(!x.purpose)delete x.purpose; run(async () => { await mutate(`/visits/${visit._id}/end`,'POST',x); setOutcome(''); }); }}>
            <label>Contact name<input name="contactName" maxLength="200"/></label><Select label="Contact role" name="contactRole" options={roles}/><Select label="Decision-maker status" name="decisionMaker" options={decisionStates}/><Select label="Visit outcome" name="outcome" options={['',...outcomes]} required value={outcome} onChange={e => setOutcome(e.target.value)}/><Select label="Lead temperature" name="leadTemperature" options={['Not rated','Hot','Warm','Cold']}/>
            <label>Visit notes<textarea name="note" maxLength="8000"/></label><label>Next action<input name="nextAction" required={needNext} maxLength="1000"/></label><label>Follow-up date and time<input type="datetime-local" name="dueAt" required={needNext}/></label><Select label="Purpose of next contact" name="purpose" options={['',...purposes]} required={needNext}/><button>Save and finish visit</button>
          </form></details></>}
      </section>
      <section><h2>Salons</h2>{data.salons.length === 0 && <p>No salons assigned yet.</p>}<ul className="live-list">{data.salons.map(s => <li key={s._id}><div><strong>{s.name}</strong><p>{s.area}, {s.city} · {s.icp || 'Needs profiling'}</p></div><button onClick={() => run(() => openSalon(s))}>Open history and profile</button><a href={'https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent([s.name,s.area,s.city].join(', '))} target="_blank" rel="noreferrer">Directions</a></li>)}</ul></section>
      {selected && <section><h2>{selected.name}</h2><button onClick={() => {setSelected(null);setHistory(null);}}>Close details</button>{history && <>
        <form key={history.salon.profileUpdatedAt || selected._id} onSubmit={e => {e.preventDefault();const x=formData(e.currentTarget);for(const k of ['chairs','rating','reviews'])x[k]=x[k]===''?null:Number(x[k]);x.software=x.software||null;run(async()=>{await mutate(`/salons/${selected._id}/profile`,'PATCH',x);await openSalon(selected);});}}>
          <p>Leave unknown facts blank. ICP uses chairs ≥3, rating ≥3.5 and reviews ≥100.</p>{['chairs','rating','reviews'].map(k=><label key={k}>{k}<input name={k} type="number" min="0" max={k==='rating'?5:undefined} step={k==='rating'?'0.1':'1'} defaultValue={history.salon.profile?.[k] ?? ''}/></label>)}<label>Current software<input name="software" maxLength="200" defaultValue={history.salon.profile?.software||''}/></label><button>Save qualification</button>
        </form>
        {admin && <form onSubmit={e=>{e.preventDefault();run(()=>mutate(`/salons/${selected._id}/assignment`,'PATCH',formData(e.currentTarget)));}}><label>Assigned associate<select name="assignedTo" defaultValue={history.salon.assignedTo}>{data.team.filter(u=>u.active).map(u=><option key={u._id} value={u._id}>{u.name||u.email}</option>)}</select></label><button>Save assignment</button></form>}
        <h3>Previous visits</h3>{history.visits.length===0 && <p>No previous visits.</p>}{history.visits.map(v=><article key={v._id}><strong>{v.outcome||v.stage}</strong><p>{when(v.start)} · {v.contactRole||'Contact not recorded'} · {v.decisionMaker||'Status unknown'}</p><p>{v.note}</p>{v.nextAction&&<p>Next: {v.nextAction} · {when(v.dueAt)} · {v.followupStatus}</p>}</article>)}
      </>}</section>}
      </div>
      <section><h2>Pending follow-ups</h2>{!data.followups.length&&<p>No pending follow-ups.</p>}{data.followups.map(v=><article key={v._id}><h3>{salonName(v.salonId)}</h3><p>{v.nextAction} · {v.purpose} · {when(v.dueAt)}</p><form onSubmit={e=>{e.preventDefault();run(()=>mutate(`/follow-ups/${v._id}`,'PATCH',formData(e.currentTarget)));}}><Select label="Resolution" name="status" options={['completed','cancelled']}/><label>Completion or cancellation note<input name="note" required maxLength="1000"/></label><button>Save resolution</button></form></article>)}</section>
      {admin&&view==='field'&&<section><h2>Team and lead setup</h2><h3>Enable a company account</h3><form onSubmit={e=>{e.preventDefault();run(()=>mutate('/team','POST',formData(e.currentTarget)));}}><label>Name<input name="name" required/></label><label>UnQue email<input name="email" type="email" required/></label><Select label="Role" name="role" options={['sales','admin']}/><button>Enable account</button></form><h3>Add and assign a salon</h3><form onSubmit={e=>{e.preventDefault();run(()=>mutate('/salons','POST',formData(e.currentTarget)));}}>{['name','city','area'].map(k=><label key={k}>{k}<input name={k} required/></label>)}<label>Assign to<select name="assignedTo" required><option value="">Choose associate</option>{data.team.filter(u=>u.active).map(u=><option key={u._id} value={u._id}>{u.name||u.email}</option>)}</select></label><button>Create salon</button></form></section>}
      </div>
      </fieldset>}
    </>}
  </main>;
}
